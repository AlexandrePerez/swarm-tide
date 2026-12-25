import { expect, test } from '@playwright/test';

test('draws, resizes, playtests and reimports a custom map', async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 640, height: 360 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Map editor', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Map editor' });
  const canvas = editor.locator('canvas');
  const tool = editor.getByRole('combobox', { name: 'Tool', exact: true });
  await expect(canvas).toBeInViewport({ ratio: 1 });
  await expect(editor.getByRole('button', { name: 'Playtest' })).toBeDisabled();
  await editor.getByLabel('Name').fill('Crosswind');
  await editor.getByLabel('Size').selectOption('large');

  const point = async (x: number, y: number) => {
    const bounds = (await canvas.boundingBox())!;
    return { x: bounds.width * (x + .5) / 64, y: bounds.height * (y + .5) / 36 };
  };
  for (const [player, startX, endX] of [[0, 3, 21], [1, 42, 60]]) {
    await tool.selectOption(String(player));
    const start = await point(startX, 7), end = await point(endX, 27);
    const bounds = (await canvas.boundingBox())!;
    await page.mouse.move(bounds.x + start.x, bounds.y + start.y);
    await page.mouse.down();
    await page.mouse.move(bounds.x + end.x, bounds.y + end.y, { steps: 4 });
    await page.mouse.up();
  }
  await tool.selectOption('wall');
  const paint = async (x: number, y: number) => {
    const position = await point(x, y);
    if (isMobile) await canvas.tap({ position });
    else await canvas.click({ position });
  };
  await paint(31, 14);
  await editor.getByRole('button', { name: 'Undo' }).click();
  await editor.getByRole('button', { name: 'Redo' }).click();
  await tool.selectOption('point');
  await paint(32, 18);
  await editor.getByLabel('Particles').selectOption('50000');
  await expect(editor.getByRole('status')).toContainText('fits');
  await expect(editor.getByRole('button', { name: 'Playtest' })).toBeDisabled();
  await editor.getByLabel('Particles').selectOption('1000');
  await editor.getByRole('button', { name: 'Playtest' }).click();
  await expect(editor).toBeHidden();
  await expect(page.locator('#cyan-count')).toHaveText('500');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Map', exact: true })).toHaveValue('custom');
  await page.getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(page.locator('#replay-message')).toContainText('Verified');
  await page.getByRole('button', { name: 'Edit map', exact: true }).click();
  await expect(editor.getByLabel('Size')).toHaveValue('large');
  const download = page.waitForEvent('download');
  await editor.getByRole('button', { name: 'Export map' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('crosswind.map.json');
  await editor.getByRole('button', { name: 'Blank map' }).click();
  await expect(editor.getByRole('button', { name: 'Playtest' })).toBeDisabled();
  await editor.locator('#editor-file').setInputFiles((await file.path())!);
  await expect(editor.getByLabel('Name')).toHaveValue('Crosswind');
  await expect(editor.getByRole('button', { name: 'Playtest' })).toBeEnabled();
  await editor.locator('#editor-file').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await expect(editor.getByRole('status')).toContainText('Import failed');
  await expect(editor.getByLabel('Name')).toHaveValue('Crosswind');
});
