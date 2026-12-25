import { once } from 'node:events';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { WebSocket } from 'ws';
import { startMatchmaking } from '../scripts/matchmaking-server.ts';
import { MATCH_PROTOCOL_VERSION } from '../src/online/protocol.ts';
import type { ClientMessage, ServerMessage } from '../src/online/protocol.ts';
import { ENGINE_VERSION } from '../src/simulation/types.ts';

const origin = 'http://localhost:5173';
let service: Awaited<ReturnType<typeof startMatchmaking>>;
let samples: string[];
beforeEach(async () => {
  samples = [];
  service = await startMatchmaking({ allowedOrigins: [origin], negotiationMs: 200, report: sample => samples.push(sample.route) });
});
afterEach(async () => { await service.close(); });

async function connect() {
  const socket = new WebSocket(`ws://127.0.0.1:${service.port}/match`, { origin });
  const messages: ServerMessage[] = [];
  socket.on('message', data => messages.push(JSON.parse(data.toString())));
  await once(socket, 'open');
  const send = (message: ClientMessage) => socket.send(JSON.stringify(message));
  return { socket, send, messages,
    join: (engine = ENGINE_VERSION) => send({ type: 'join', protocol: MATCH_PROTOCOL_VERSION, engine }) };
}

async function message<T extends ServerMessage['type']>(peer: Awaited<ReturnType<typeof connect>>, type: T, index = 0) {
  const find = () => peer.messages.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type)[index];
  await expect.poll(find, { interval: 5, timeout: 1500 }).toBeDefined();
  return find()!;
}

test('matches a pair, relays its signals and confirms only after both are ready', async () => {
  const a = await connect(), b = await connect(), outsider = await connect();
  a.join();
  await message(a, 'queued');
  b.join();
  outsider.join(ENGINE_VERSION - 1);
  expect((await message(outsider, 'rejected')).reason).toBe('version');
  const start = await message(a, 'matched');
  expect(start.offerer).toBe(true);
  expect(await message(b, 'matched')).toMatchObject({ match: start.match, offerer: false });
  const signal = { type: 'signal', match: start.match,
    signal: { kind: 'description', description: { type: 'offer', sdp: 'test offer' } } } as const;
  a.send({ ...signal, match: '00000000-0000-0000-0000-000000000000' });
  a.send(signal);
  expect(await message(b, 'signal')).toEqual(signal);
  a.send({ type: 'ready', match: start.match, route: 'direct' });
  expect(a.messages.some(entry => entry.type === 'connected')).toBe(false);
  b.send({ type: 'ready', match: start.match, route: 'relay' });
  expect((await message(a, 'connected')).route).toBe('relay');
  expect((await message(b, 'connected')).route).toBe('relay');
  expect(samples).toEqual(['relay']);
});

test('times out a pair, prefers a different opponent and requeues the survivor of a cancellation', async () => {
  const a = await connect(), b = await connect(), c = await connect();
  a.join(); b.join();
  await message(a, 'matched');
  expect((await message(a, 'queued', 1)).reason).toBe('timeout');
  expect((await message(b, 'queued', 1)).reason).toBe('timeout');
  c.join();
  const next = await message(c, 'matched');
  expect((await message(a, 'matched', 1)).match).toBe(next.match);
  expect(b.messages.filter(entry => entry.type === 'matched')).toHaveLength(1);
  c.send({ type: 'cancel' });
  expect((await message(a, 'queued', 2)).reason).toBe('peer-left');
});

test('rejects upgrade requests from an unlisted origin', async () => {
  const socket = new WebSocket(`ws://127.0.0.1:${service.port}/match`, { origin: 'https://other.invalid' });
  const [error] = await once(socket, 'error');
  expect(String(error)).toContain('403');
});
