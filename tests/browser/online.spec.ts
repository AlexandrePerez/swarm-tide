import { expect, test } from '@playwright/test';
import { startMatchmaking } from '../../scripts/matchmaking-server.ts';

test('one click per player opens a verified peer data channel', async ({ page: a, context, browserName }) => {
  const relayOnly = process.env.VITE_MATCH_RELAY_ONLY === '1';
  const turnUrl = browserName === 'webkit' || relayOnly ? process.env.MATCH_TEST_TURN_URL : undefined;
  const samples: string[] = [];
  const server = await startMatchmaking({
    port: 8787,
    allowedOrigins: ['http://127.0.0.1:4173'],
    iceServers: () => turnUrl ? [{ urls: turnUrl, username: 'test', credential: 'test-secret' }] : [],
    report: sample => samples.push(sample.route),
  });
  try {
    await a.goto('/');
    const supported = await a.evaluate(() => typeof RTCPeerConnection !== 'undefined');
    if (!supported && browserName !== 'chromium') {
      await a.getByRole('button', { name: 'Play online', exact: true }).click();
      await expect(a.locator('#online-status')).toContainText('does not support peer connections');
      return;
    }
    const b = await context.newPage();
    await b.goto('/');
    await a.getByRole('button', { name: 'Play online', exact: true }).click();
    await expect(a.locator('#online-status')).toContainText('Searching');
    await a.getByRole('button', { name: 'Back to sandbox' }).click();
    await expect(a.locator('#online-dialog')).toBeHidden();
    // WebKit can withhold host candidates in a headless data-only session.
    // Its handshake is exercised with STUN/TURN when a local relay is available.
    if (browserName === 'webkit' && !turnUrl) return;
    await a.getByRole('button', { name: 'Play online', exact: true }).click();
    await b.getByRole('button', { name: 'Play online', exact: true }).click();
    for (const page of [a, b]) {
      await expect(page.locator('#online-status')).toContainText('Connection test complete', { timeout: 20_000 });
    }
    if (relayOnly) expect(samples).toEqual(['relay']);
    else expect(samples).toEqual([expect.stringMatching(turnUrl ? /^(direct|relay|unknown)$/ : /^(direct|unknown)$/)]);
    await b.close();
  } finally { await server.close(); }
});
