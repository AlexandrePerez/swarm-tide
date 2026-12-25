export const MATCH_PROTOCOL_VERSION = 1;
export const NEGOTIATION_MS = 15_000;

export type Route = 'direct' | 'relay' | 'unknown';
export type Signal =
  | { kind: 'description'; description: { type: 'offer' | 'answer'; sdp: string } }
  | { kind: 'candidate'; candidate: RTCIceCandidateInit };

export type ClientMessage =
  | { type: 'join'; protocol: number; engine: number }
  | { type: 'cancel' }
  | { type: 'signal'; match: string; signal: Signal }
  | { type: 'ready'; match: string; route: Route }
  | { type: 'failed'; match: string };

export type ServerMessage =
  | { type: 'queued'; reason: 'joined' | 'timeout' | 'peer-left' | 'connection-failed' }
  | { type: 'rejected'; reason: 'version' | 'capacity' }
  | { type: 'matched'; match: string; offerer: boolean; iceServers: RTCIceServer[]; waitMs: number }
  | { type: 'signal'; match: string; signal: Signal }
  | { type: 'connected'; match: string; route: Route; negotiationMs: number };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isSignal(value: unknown): value is Signal {
  if (!isRecord(value)) return false;
  if (value.kind === 'description') {
    const description = value.description;
    return isRecord(description) && (description.type === 'offer' || description.type === 'answer') &&
      typeof description.sdp === 'string' && description.sdp.length <= 60_000;
  }
  if (value.kind !== 'candidate' || !isRecord(value.candidate)) return false;
  const c = value.candidate;
  return typeof c.candidate === 'string' && c.candidate.length <= 2_000 &&
    (c.sdpMid == null || typeof c.sdpMid === 'string' && c.sdpMid.length <= 64) &&
    (c.sdpMLineIndex == null || typeof c.sdpMLineIndex === 'number' && Number.isInteger(c.sdpMLineIndex) &&
      c.sdpMLineIndex >= 0 && c.sdpMLineIndex < 16) &&
    (c.usernameFragment == null || typeof c.usernameFragment === 'string' && c.usernameFragment.length <= 256);
}

export function parseClientMessage(text: string): ClientMessage | undefined {
  let value: unknown;
  try { value = JSON.parse(text); } catch { return; }
  if (!isRecord(value)) return;
  if (value.type === 'cancel') return { type: 'cancel' };
  if (value.type === 'join' && typeof value.protocol === 'number' && typeof value.engine === 'number') {
    return { type: 'join', protocol: value.protocol, engine: value.engine };
  }
  const match = value.match;
  if (typeof match !== 'string' || match.length !== 36) return;
  if (value.type === 'failed') return { type: 'failed', match };
  if (value.type === 'ready' && (value.route === 'direct' || value.route === 'relay' || value.route === 'unknown')) {
    return { type: 'ready', match, route: value.route };
  }
  if (value.type === 'signal' && isSignal(value.signal)) return { type: 'signal', match, signal: value.signal };
}
