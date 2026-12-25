import { createHmac } from 'node:crypto';
import { startMatchmaking } from './matchmaking-server.ts';

const list = (value: string | undefined) => (value ?? '').split(',').map(entry => entry.trim()).filter(Boolean);
const localOrigins = ['http://127.0.0.1:5173', 'http://127.0.0.1:4173', 'http://localhost:5173', 'http://localhost:4173'];
const origins = process.env.MATCH_ORIGINS ? list(process.env.MATCH_ORIGINS) : localOrigins;
const stun = list(process.env.MATCH_STUN_URLS);
const turn = list(process.env.MATCH_TURN_URLS);
const turnSecret = process.env.MATCH_TURN_SECRET;
if (turn.length && !turnSecret) throw new Error('MATCH_TURN_SECRET is required with MATCH_TURN_URLS');

const service = await startMatchmaking({
  host: process.env.MATCH_HOST ?? '127.0.0.1',
  port: Number(process.env.PORT ?? 8787),
  allowedOrigins: origins,
  iceServers(clientId) {
    const servers: RTCIceServer[] = stun.length ? [{ urls: stun }] : [];
    if (turn.length && turnSecret) {
      // Coturn's TURN REST API accepts expiring credentials derived from the shared secret.
      const username = `${Math.floor(Date.now() / 1000) + 900}:${clientId}`;
      const credential = createHmac('sha1', turnSecret).update(username).digest('base64');
      servers.push({ urls: turn, username, credential });
    }
    return servers;
  },
  report: metrics => console.log(JSON.stringify({ event: 'matchmaking', ...metrics })),
});

console.log(`Matchmaking listening on port ${service.port}`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => { void service.close().catch(error => { console.error(error); process.exitCode = 1; }); });
}
