import { expect, test } from '@playwright/test';
import { customMapScenario } from '../../scripts/scenario.ts';
import type { StrategicBot as Bot } from '../../src/ai/strategic-bot.ts';
import type { MapSize } from '../../src/simulation/custom-map.ts';

const cases: [MapSize, number][] = [
  ['compact', 10000], ['standard', 10000], ['large', 10000], ['xl', 10000],
  ['large', 25000], ['xl', 25000], ['xl', 50000],
];

for (const [size, population] of cases) {
  test(`custom map benchmark · ${size} · ${population}`, async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto('/tests/browser/harness.html');
    const result = await page.evaluate(async ({ size, population }) => {
      const urls = ['/scripts/scenario.ts', '/src/ai/strategic-bot.ts', '/src/ai/battlefield.ts', '/src/renderer.ts', '/src/metrics.ts'];
      const [{ customMapScenario }, { StrategicBot }, { battlefieldFor }, { Renderer }, { percentile }] =
        await Promise.all(urls.map(url => import(url)));
      const start = performance.now();
      const sim = customMapScenario(size, population);
      battlefieldFor(sim);
      const prepareMs = performance.now() - start;
      const bots: Bot[] = sim.players.slice(1).map((player: number) => new StrategicBot(player));
      const renderer = new Renderer(document.querySelector('canvas')!);
      const step = () => {
        const commands = bots.flatMap(bot => bot.command(sim) ?? []);
        if (sim.tick % 60 === 0) commands.push({ tick: sim.tick, playerId: 0,
          x: Math.floor(sim.config.width * 2 / 3), y: Math.floor(sim.config.height * (sim.tick % 120 === 0 ? 1 : 2) / 3) });
        sim.step(commands);
      };
      for (let tick = 0; tick < 120; tick++) step();
      const tickMs: number[] = [];
      const frameMs: number[] = [];
      const renderMs: number[] = [];
      let accumulator = 0;
      let previous = performance.now();
      for (let frame = 0; frame < 120; frame++) {
        const now = await new Promise<number>(resolve => requestAnimationFrame(resolve));
        if (frame >= 20) frameMs.push(now - previous);
        accumulator = Math.min(accumulator + now - previous, 5 * 1000 / 30);
        previous = now;
        while (accumulator >= 1000 / 30) {
          accumulator -= 1000 / 30;
          const before = performance.now();
          step();
          if (frame >= 20) tickMs.push(performance.now() - before);
        }
        const beforeRender = performance.now();
        renderer.render(sim);
        if (frame >= 20) renderMs.push(performance.now() - beforeRender);
      }
      const seconds = frameMs.reduce((sum, duration) => sum + duration, 0) / 1000;
      return { size, population, prepareMs, samples: tickMs.length, p95Ms: percentile(tickMs, .95),
        renderMedianMs: percentile(renderMs, .5), renderP95Ms: percentile(renderMs, .95),
        fps: frameMs.length / seconds, ticksPerSecond: tickMs.length / seconds, livePopulation: sim.population };
    }, { size, population });

    await page.goto('/');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByLabel('Tick rate').selectOption('30');
    await page.getByRole('button', { name: 'Map editor' }).click();
    await page.locator('#editor-file').setInputFiles({ name: 'bench.map.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(customMapScenario(size, population).config.customMap)) });
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Benchmark passes');
    await page.getByLabel('Particles').selectOption(String(population));
    await page.getByRole('button', { name: 'Playtest' }).click();
    await page.locator('#map').click({ position: { x: 45, y: 30 } });
    await expect(page.locator('#input-delay')).toContainText('ms');
    console.log(JSON.stringify({ ...result, inputMs: Number.parseFloat(await page.locator('#input-delay').innerText()) }));
  });
}
