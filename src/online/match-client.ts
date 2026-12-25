import { ENGINE_VERSION } from '../simulation/types.ts';
import { MATCH_PROTOCOL_VERSION } from './protocol.ts';
import type { ClientMessage, Route, ServerMessage, Signal } from './protocol.ts';

const CHANNEL = 'swarm-tide-handshake';
const WAITING = {
  joined: 'Searching for an opponent…',
  timeout: 'Connection timed out. Searching again…',
  'peer-left': 'Opponent left. Searching again…',
  'connection-failed': 'Connection failed. Searching again…',
};

interface Attempt {
  match: string;
  peer: RTCPeerConnection;
  candidates: RTCIceCandidateInit[];
  channel?: RTCDataChannel;
  sentHello: boolean;
  receivedHello: boolean;
  ready: boolean;
  failed: boolean;
}

async function selectedRoute(peer: RTCPeerConnection): Promise<Route> {
  try {
    const report = await peer.getStats();
    const stats = [...report.values()];
    const selected = stats.find(value => value.type === 'transport' && value.selectedCandidatePairId);
    const pair = selected ? report.get(selected.selectedCandidatePairId)
      : stats.find(value => value.type === 'candidate-pair' && value.nominated && value.state === 'succeeded');
    const local = pair && report.get(pair.localCandidateId)?.candidateType;
    const remote = pair && report.get(pair.remoteCandidateId)?.candidateType;
    return local === 'relay' || remote === 'relay' ? 'relay' : local && remote ? 'direct' : 'unknown';
  } catch { return 'unknown'; }
}

export class MatchClient {
  private socket?: WebSocket;
  private attempt?: Attempt;
  private connected = false;
  private connectTimeout?: ReturnType<typeof setTimeout>;

  constructor(private readonly url: string, private readonly status: (text: string) => void,
    private readonly iceTransportPolicy: RTCIceTransportPolicy = 'all') {}

  start(): void {
    this.stop();
    if (typeof RTCPeerConnection === 'undefined') { this.status('This browser does not support peer connections.'); return; }
    this.status('Connecting to matchmaking…');
    let socket: WebSocket;
    try { socket = new WebSocket(this.url); }
    catch { this.status('Matchmaking address is invalid.'); return; }
    this.socket = socket;
    let work = Promise.resolve();
    socket.onopen = () => {
      if (this.socket !== socket) return;
      clearTimeout(this.connectTimeout);
      this.send({ type: 'join', protocol: MATCH_PROTOCOL_VERSION, engine: ENGINE_VERSION });
    };
    socket.onmessage = event => {
      work = work.then(async () => {
        if (this.socket !== socket) return;
        const message = JSON.parse(String(event.data)) as ServerMessage;
        await this.receive(message);
      }).catch(() => {
        if (this.socket === socket && this.attempt) this.fail(this.attempt);
        else if (this.socket === socket) this.disconnect('Matchmaking could not establish a connection.');
      });
    };
    socket.onclose = () => {
      void work.then(() => {
        if (this.socket !== socket || this.connected) return;
        this.disconnect('Matchmaking disconnected. Close this window and try again.');
      });
    };
    this.connectTimeout = setTimeout(() => {
      if (this.socket === socket && socket.readyState === WebSocket.CONNECTING) this.disconnect('Matchmaking is unavailable.');
    }, 8000);
  }

  stop(): void {
    const socket = this.socket;
    this.send({ type: 'cancel' });
    this.socket = undefined;
    this.connected = false;
    clearTimeout(this.connectTimeout);
    this.clearAttempt();
    socket?.close();
  }

  private disconnect(message: string): void {
    this.stop();
    this.status(message);
  }

  private send(message: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private clearAttempt(): void {
    const old = this.attempt;
    this.attempt = undefined;
    old?.channel?.close();
    old?.peer.close();
  }

  private async receive(message: ServerMessage): Promise<void> {
    switch (message.type) {
      case 'queued':
        this.clearAttempt();
        this.status(WAITING[message.reason]);
        break;
      case 'rejected':
        this.disconnect(message.reason === 'version' ? 'Game version mismatch. Refresh the page to try again.' : 'Matchmaking is busy.');
        break;
      case 'matched':
        await this.begin(message);
        break;
      case 'signal':
        if (this.attempt?.match === message.match && !this.attempt.failed) await this.applySignal(this.attempt, message.signal);
        break;
      case 'connected':
        if (this.attempt?.match !== message.match || this.attempt.channel?.readyState !== 'open') return;
        this.connected = true;
        this.status(message.route === 'relay' ? 'Opponent connected through a relay. Connection test complete.'
          : 'Opponent connected. Connection test complete.');
        break;
    }
  }

  private async begin(message: Extract<ServerMessage, { type: 'matched' }>): Promise<void> {
    this.clearAttempt();
    this.status('Opponent found. Connecting…');
    const peer = new RTCPeerConnection({ iceServers: message.iceServers, iceTransportPolicy: this.iceTransportPolicy });
    const attempt: Attempt = { match: message.match, peer, candidates: [], sentHello: false, receivedHello: false,
      ready: false, failed: false };
    this.attempt = attempt;
    peer.onicecandidate = event => {
      if (this.attempt === attempt && !attempt.failed && event.candidate) {
        this.send({ type: 'signal', match: attempt.match, signal: { kind: 'candidate', candidate: event.candidate.toJSON() } });
      }
    };
    peer.onconnectionstatechange = () => { if (peer.connectionState === 'failed') this.fail(attempt); };
    peer.ondatachannel = event => this.bindChannel(attempt, event.channel);
    if (message.offerer) {
      this.bindChannel(attempt, peer.createDataChannel(CHANNEL));
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      this.sendDescription(attempt, 'offer', offer.sdp);
    }
  }

  private sendDescription(attempt: Attempt, type: 'offer' | 'answer', sdp: string | undefined): void {
    if (this.attempt === attempt && !attempt.failed && sdp) {
      this.send({ type: 'signal', match: attempt.match, signal: { kind: 'description', description: { type, sdp } } });
    }
  }

  private async applySignal(attempt: Attempt, signal: Signal): Promise<void> {
    const peer = attempt.peer;
    if (signal.kind === 'candidate') {
      if (peer.remoteDescription) await peer.addIceCandidate(signal.candidate);
      else if (attempt.candidates.length < 128) attempt.candidates.push(signal.candidate);
      return;
    }
    await peer.setRemoteDescription(signal.description);
    for (const candidate of attempt.candidates.splice(0)) await peer.addIceCandidate(candidate);
    if (signal.description.type !== 'offer') return;
    const answer = await peer.createAnswer();
    await peer.setLocalDescription(answer);
    this.sendDescription(attempt, 'answer', answer.sdp);
  }

  private bindChannel(attempt: Attempt, channel: RTCDataChannel): void {
    if (channel.label !== CHANNEL || attempt.channel || this.attempt !== attempt) { channel.close(); return; }
    attempt.channel = channel;
    const hello = `${CHANNEL}:${attempt.match}`;
    const opened = () => {
      if (attempt.sentHello || this.attempt !== attempt || channel.readyState !== 'open') return;
      channel.send(hello);
      attempt.sentHello = true;
      void this.confirmChannel(attempt);
    };
    channel.onopen = opened;
    channel.onmessage = ({ data }) => {
      if (data !== hello) return;
      attempt.receivedHello = true;
      void this.confirmChannel(attempt);
    };
    channel.onerror = channel.onclose = () => this.fail(attempt);
    opened();
  }

  private async confirmChannel(attempt: Attempt): Promise<void> {
    if (this.attempt !== attempt || attempt.failed || attempt.ready || !attempt.sentHello || !attempt.receivedHello) return;
    attempt.ready = true;
    const route = await selectedRoute(attempt.peer);
    if (this.attempt === attempt && !attempt.failed) this.send({ type: 'ready', match: attempt.match, route });
  }

  private fail(attempt: Attempt): void {
    if (this.attempt !== attempt || attempt.failed) return;
    attempt.failed = true;
    if (this.connected) { this.disconnect('The opponent disconnected.'); return; }
    this.send({ type: 'failed', match: attempt.match });
  }
}
