import { test, expect } from '@playwright/test';
import { fingerprint } from '../../scripts/scenario.ts';

test('engine produces the same hash as Node', async ({ page }) => {
  const expected = fingerprint();
  const expectedLegacy = fingerprint(1);
  const expectedVersionTwo = fingerprint(2);
  const expectedObstacles = fingerprint(3, 'obstacles');
  const expectedControl = fingerprint(4, 'obstacles', true);
  await page.goto('/tests/browser/harness.html');
  const actual = await page.evaluate(async () => {
    const url = '/scripts/scenario.ts';
    const scenario = await import(url);
    return [scenario.fingerprint(), scenario.fingerprint(1), scenario.fingerprint(2), scenario.fingerprint(3, 'obstacles'), scenario.fingerprint(4, 'obstacles', true)];
  });
  expect(actual).toEqual([expected, expectedLegacy, expectedVersionTwo, expectedObstacles, expectedControl]);
});

test('interactive sandbox supports controls and verifies a recorded run', async ({ page, isMobile }, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Swarm Tide' })).toBeVisible();
  const map = page.locator('#map');
  await expect(map).toBeVisible();
  await expect(page.locator('#balance-fill')).toBeVisible();
  await expect(page.locator('#contacts-fill').locator('..')).toBeVisible();
  await expect(page.locator('#damage-fill').locator('..')).toBeVisible();
  if (testInfo.project.name === 'chromium' || isMobile) {
    await page.screenshot({ path: testInfo.outputPath('sandbox.png') });
  }
  if (isMobile) await map.tap({ position: { x: 45, y: 30 } });
  else await map.click({ position: { x: 45, y: 30 } });
  await expect(page.locator('#tick-count')).not.toHaveText('TICK 0');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.locator('#opponent')).toHaveValue('tactical');
  await expect(page.locator('#directional')).toHaveValue('1');
  await expect(page.locator('#lateral')).toHaveValue('2');
  await page.locator('#population').selectOption('1000');
  await page.locator('#map-select').selectOption('obstacles');
  await page.locator('#control-mode').selectOption('1');
  await page.locator('#population-cap').fill('1400');
  await page.locator('#attack-range').selectOption('3');
  await page.locator('#directional').selectOption('1');
  await page.locator('#lateral').selectOption('2');
  await page.locator('#opponent').selectOption('manual');
  await page.locator('#controlled-player').selectOption('1');
  await page.locator('#apply').click();
  await expect(page.locator('#cyan-count')).toHaveText('500');
  await page.locator('#verify').click();
  await expect(page.locator('#replay-message')).toContainText('Verified');
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#export').click();
  const download = await downloadPromise;
  await page.locator('#replay-file').setInputFiles(await download.path());
  await expect(page.locator('#replay-message')).toContainText('Imported replay');
  await expect(page.locator('#attack-range')).toHaveValue('3');
  await expect(page.locator('#map-select')).toHaveValue('obstacles');
  await expect(page.locator('#control-mode')).toHaveValue('1');
  await expect(page.locator('#population-cap')).toHaveValue('1400');
  await expect(page.locator('#directional')).toHaveValue('1');
  await expect(page.locator('#lateral')).toHaveValue('2');
  await page.locator('#verify').click();
  await expect(page.locator('#replay-message')).toContainText('Verified');
  await page.locator('#replay').click();
  await expect(page.locator('#replay-message')).toContainText(/Replay matched|Playing recorded commands/);
});
