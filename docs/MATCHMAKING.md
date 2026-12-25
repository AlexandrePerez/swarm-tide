# Matchmaking and peer connection prototype

The **Play online** button enters one anonymous public duel queue. The service assigns two compatible browsers, exchanges offers, answers and ICE candidates, and confirms after each browser receives a match-specific greeting on the reliable, ordered WebRTC data channel. The connection test ends at that point. Match rules, synchronized commands and in-match recovery are a separate milestone.

The queue and the 15-second negotiation window live in one Node.js instance. Cancelling or closing a socket removes it. A remaining peer re-enters the queue when its opponent leaves. Timed-out or failed pairs temporarily exclude each other so that other opponents can be selected. A single instance owns the queue. Multiple instances would need shared matchmaking state.

## Local development

Use the repository's Node and pnpm versions. Install with `pnpm install --frozen-lockfile`, start `pnpm dev:matchmaking` in one terminal and `pnpm dev` in another. Open the Vite address in two browser windows and click **Play online** in each. The development client expects `ws://127.0.0.1:8787/match` when opened on that hostname. Use `VITE_MATCHMAKING_URL` to point it at a different endpoint.

## Internet deployment

1. Run `pnpm dev:matchmaking` on a Node 24 host behind a TLS reverse proxy that supports WebSocket upgrades. Point the proxy at `/match` on the listening port. `GET /health` returns the number waiting and aggregate direct, relay, unknown and failed counts. Start with one service instance.
2. Set `MATCH_ORIGINS` to the exact browser origin, such as `https://alexandreperez.github.io`, without a repository path. The default allows Vite on loopback only. Set `MATCH_HOST` if the proxy needs a different bind address. `PORT` defaults to 8787.
3. Configure publicly reachable STUN and TURN endpoints using `MATCH_STUN_URLS` and `MATCH_TURN_URLS` (comma-separated). For coturn, enable `use-auth-secret` and set `static-auth-secret` to the same value as the service-only `MATCH_TURN_SECRET`. The match service issues 15-minute TURN credentials for matched players. Keep the secret in the backend environment. Configure TURN relay port access, quotas and peer restrictions for the public deployment.
4. Set the GitHub Pages Actions variable `MATCHMAKING_URL` to the public `wss://…/match` endpoint and rerun the Pages workflow. The production button appears when configured. The site assets remain static.

The service logs aggregate queue wait per player, negotiation duration, outcome and the observed route for each attempt. A route is recorded as unknown when browser statistics do not identify the selected candidate types. It does not publish or log candidates, network addresses or TURN credentials.

## Validation

Server tests cover the queue, compatibility, signal isolation, cancellation, timeout and origin checks. The browser test opens two pages, queues both and confirms data-channel delivery. CI provides WebKit with a local coturn instance for ICE and also runs a Chromium test with WebRTC forced to use relay candidates. `VITE_MATCH_RELAY_ONLY=1` is read by the development client for this test.

For a field test, open the deployed page on Wi-Fi and on a phone using cellular data. Click once on each device. Record wait time, negotiation time and route from the backend logs. Repeat with a development server in relay-only mode and confirm a relay route. Browser automation measures protocol and relay behavior under controlled conditions. Carrier connectivity and mobile latency require physical devices.

References: [WebRTC peer connections](https://webrtc.org/getting-started/peer-connections), [coturn options and TURN REST credentials](https://github.com/coturn/coturn/wiki/turnserver), [WebRTC statistics](https://w3c.github.io/webrtc-stats/webrtc-stats.html). The added runtime dependency is [ws (MIT)](https://github.com/websockets/ws/blob/master/LICENSE). The TypeScript declarations are [MIT](https://github.com/DefinitelyTyped/DefinitelyTyped/blob/master/LICENSE).
