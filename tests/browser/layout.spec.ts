import { expect, test } from '@playwright/test';

test('short landscape uses the height for the map and keeps controls within reach', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 290 });
  await page.goto('/');
  const map = page.locator('#map');
  await expect(map).toBeInViewport({ ratio: 1 });
  const arena = (await map.boundingBox())!;
  const scores = (await page.locator('#duel-scoreboard').boundingBox())!;
  expect(arena.height).toBeGreaterThanOrEqual(265);
  expect(arena.width / arena.height).toBeCloseTo(16 / 9, 1);
  expect(scores.x).toBeGreaterThanOrEqual(arena.x + arena.width);
  for (const name of ['Pause', 'Reset', 'Settings']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 });
  }
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Close settings' })).toBeInViewport({ ratio: 1 });
  expect(await map.boundingBox()).toEqual(arena);
  await page.getByRole('button', { name: 'Close settings' }).click();
  await page.setViewportSize({ width: 390, height: 760 });
  await expect(map).toBeInViewport({ ratio: 1 });
  const portrait = (await map.boundingBox())!;
  expect(portrait.width).toBeGreaterThanOrEqual(365);
  expect((await page.locator('#duel-scoreboard').boundingBox())!.y).toBeLessThan(portrait.y);
});
