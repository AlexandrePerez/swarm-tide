import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket, WebSocketServer } from 'ws';
import { ENGINE_VERSION } from '../src/simulation/types.ts';
import { MATCH_PROTOCOL_VERSION, NEGOTIATION_MS, parseClientMessage } from '../src/online/protocol.ts';
import type { Route, ServerMessage } from '../src/online/protocol.ts';

const HEARTBEAT_MS = 15_000;
const MAX_SOCKETS = 256;
const MAX_MESSAGES_PER_WINDOW = 140;

interface Client {
  id: string;
  socket: WebSocket;
  lastPong: number;
  windowStart: number;
  messages: number;
  queuedAt?: number;
  match?: Match;
  complete?: boolean;
}

interface Match {
  id: string;
  clients: [Client, Client];
  createdAt: number;
  waits: [number, number];
  ready: Map<Client, Route>;
  timeout?: ReturnType<typeof setTimeout>;
}

interface Options {
  allowedOrigins: readonly string[];
  host?: string;
  port?: number;
  negotiationMs?: number;
  iceServers?: (clientId: string) => RTCIceServer[];
  report?: (sample: { waitMs: [number, number]; negotiationMs: number; route: Route | 'failed'; reason?: string }) => void;
}

export async function startMatchmaking(options: Options) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: false });
  const clients = new Set<Client>();
  const queue = new Set<Client>();
  const exclusions = new Map<string, number>();
  const negotiationMs = options.negotiationMs ?? NEGOTIATION_MS;
  const totals = { direct: 0, relay: 0, unknown: 0, failed: 0 };
  let stopping = false;
  const server = createServer((request, response) => {
    if (request.method !== 'GET' || request.url !== '/health') { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({
      status: 'ok', waiting: queue.size, ...totals,
    }));
  });
  server.on('upgrade', (request, socket, head) => {
    if (stopping || request.url !== '/match' || !request.headers.origin ||
      !options.allowedOrigins.includes(request.headers.origin)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    if (sockets.clients.size >= MAX_SOCKETS) {
      socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(request, socket, head, ws => sockets.emit('connection', ws));
  });

  function send(client: Client, message: ServerMessage): void {
    if (client.socket.readyState === WebSocket.OPEN) client.socket.send(JSON.stringify(message));
  }

  const pairKey = (a: Client, b: Client) => [a.id, b.id].sort().join('/');

  function pairWaiting(): void {
    if (stopping || queue.size < 2) return;
    const now = Date.now();
    for (const [key, until] of exclusions) if (until <= now) exclusions.delete(key);
    for (const first of queue) {
      if (first.socket.readyState !== WebSocket.OPEN) continue;
      const second = [...queue].find(candidate => candidate !== first && candidate.socket.readyState === WebSocket.OPEN &&
        !exclusions.has(pairKey(first, candidate)));
      if (!second) continue;
      const match: Match = { id: randomUUID(), clients: [first, second], createdAt: now,
        waits: [now - first.queuedAt!, now - second.queuedAt!], ready: new Map() };
      match.clients.forEach((client, index) => {
        queue.delete(client);
        client.queuedAt = undefined;
        client.match = match;
        send(client, { type: 'matched', match: match.id, offerer: index === 0,
          iceServers: options.iceServers?.(client.id) ?? [], waitMs: match.waits[index] });
      });
      match.timeout = setTimeout(() => fail(match, 'timeout'), negotiationMs);
    }
  }

  function enqueue(client: Client, reason: Extract<ServerMessage, { type: 'queued' }>['reason']): void {
    client.queuedAt = Date.now();
    queue.add(client);
    send(client, { type: 'queued', reason });
  }

  function finish(match: Match, route: Route | 'failed', reason?: string): number {
    clearTimeout(match.timeout);
    for (const client of match.clients) client.match = undefined;
    const duration = Date.now() - match.createdAt;
    totals[route]++;
    options.report?.({ waitMs: match.waits, negotiationMs: duration, route, reason });
    return duration;
  }

  function fail(match: Match, reason: 'timeout' | 'peer-left' | 'connection-failed', departed?: Client): void {
    finish(match, 'failed', reason);
    if (stopping) return;
    exclusions.set(pairKey(...match.clients), Date.now() + negotiationMs);
    for (const client of match.clients) {
      if (client !== departed && client.socket.readyState === WebSocket.OPEN) enqueue(client, reason);
    }
    pairWaiting();
  }

  function remove(client: Client): void {
    clients.delete(client);
    queue.delete(client);
    if (client.match) fail(client.match, 'peer-left', client);
  }

  sockets.on('connection', (socket: WebSocket) => {
    const now = Date.now();
    const client: Client = { id: randomUUID(), socket, lastPong: now, windowStart: now, messages: 0 };
    clients.add(client);
    const mustJoin = setTimeout(() => socket.close(1008, 'Join required'), 5000);
    socket.on('pong', () => { client.lastPong = Date.now(); });
    socket.on('error', () => socket.terminate());
    socket.on('close', () => { clearTimeout(mustJoin); remove(client); });
    socket.on('message', (raw, binary) => {
      const now = Date.now();
      if (now - client.windowStart >= HEARTBEAT_MS) { client.windowStart = now; client.messages = 0; }
      if (binary || ++client.messages > MAX_MESSAGES_PER_WINDOW) { socket.close(1008, 'Invalid message rate or format'); return; }
      const message = parseClientMessage(raw.toString());
      if (!message) { socket.close(1008, 'Invalid message'); return; }
      if (message.type === 'cancel') { remove(client); socket.close(); return; }
      if (message.type === 'join') {
        clearTimeout(mustJoin);
        if (queue.has(client) || client.match || client.complete) return;
        if (message.protocol !== MATCH_PROTOCOL_VERSION || message.engine !== ENGINE_VERSION) {
          send(client, { type: 'rejected', reason: 'version' });
          socket.close();
          return;
        }
        enqueue(client, 'joined');
        pairWaiting();
        return;
      }
      const match = client.match;
      if (!match || message.match !== match.id) return;
      const offerer = match.clients[0] === client;
      if (message.type === 'signal') {
        if (message.signal.kind === 'description' && message.signal.description.type !== (offerer ? 'offer' : 'answer')) return;
        send(match.clients[offerer ? 1 : 0], message);
      } else if (message.type === 'failed') {
        fail(match, 'connection-failed');
      } else if (message.type === 'ready') {
        match.ready.set(client, message.route);
        if (match.ready.size !== 2) return;
        const routes = [...match.ready.values()];
        const route = routes.includes('relay') ? 'relay' : routes.every(entry => entry === 'direct') ? 'direct' : 'unknown';
        const duration = finish(match, route);
        for (const peer of match.clients) {
          peer.complete = true;
          send(peer, { type: 'connected', match: match.id, route, negotiationMs: duration });
          peer.socket.close();
        }
      }
    });
  });
  const heartbeat = setInterval(() => {
    for (const client of clients) {
      if (Date.now() - client.lastPong > 2 * HEARTBEAT_MS) client.socket.terminate();
      else if (client.socket.readyState === WebSocket.OPEN) client.socket.ping();
    }
  }, HEARTBEAT_MS);
  const retry = setInterval(pairWaiting, 1000);

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(options.port ?? 0, options.host ?? '127.0.0.1', () => {
        server.off('error', reject);
        resolve();
      });
    });
  } catch (error) {
    clearInterval(heartbeat);
    clearInterval(retry);
    sockets.close();
    throw error;
  }
  return {
    port: (server.address() as AddressInfo).port,
    async close() {
      stopping = true;
      clearInterval(heartbeat);
      clearInterval(retry);
      for (const client of clients) client.socket.terminate();
      await new Promise<void>(resolve => sockets.close(() => resolve()));
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    },
  };
}
