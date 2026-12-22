import { test, expect } from '@playwright/test';
import { POPULATIONS } from '../../src/simulation/types.ts';

const scenarios = [
  ...POPULATIONS.flatMap(population => ([2, 4] as const).map(playerCount => ({
    population, playerCount, map: 'empty' as const, controlPoints: false,
  }))),
  ...([2, 4] as const).flatMap(playerCount => (['empty', 'obstacles'] as const).flatMap(map =>
    [false, true].filter(controlPoints => map !== 'empty' || controlPoints)
      .map(controlPoints => ({ population: 25000, playerCount, map, controlPoints })))),
];
for (const scenario of scenarios) {
  const { population, playerCount, map, controlPoints } = scenario;
  test(['desktop browser benchmark', population, playerCount, map, controlPoints].join(' - '), async ({ page }) => {
    await page.goto('/tests/browser/harness.html');
    const result = await page.evaluate(async ({ population, playerCount, map, controlPoints }) => {
      const scenarioUrl = '/scripts/scenario.ts', rendererUrl = '/src/renderer.ts', metricsUrl = '/src/metrics.ts';
      const [{ benchmarkSimulation, commandsForTick }, { Renderer }, { percentile }] =
        await Promise.all([import(scenarioUrl), import(rendererUrl), import(metricsUrl)]);
      const sim = benchmarkSimulation(population, 1, playerCount, map, controlPoints);
      const canvas = document.querySelector('canvas')!;
      const renderer = new Renderer(canvas);
      const phaseLength = Math.max(100, Math.floor(sim.config.width / 2));
      const warmupTicks = Math.max(50, Math.floor(sim.config.width / 5));
      // Bring the swarms into contact before measuring the render/tick workload.
      for (let tick = 0; tick < warmupTicks; tick++) sim.step(commandsForTick(sim, phaseLength));
      const times: number[] = [];
      const frameTimes: number[] = [];
      let accumulator = 0, previous = performance.now();
      const start = previous;
      for (let frame = 0; frame < 180; frame++) {
        const now = await new Promise<number>(resolve => requestAnimationFrame(resolve));
        accumulator = Math.min(accumulator + now - previous, 5 * 1000 / 30);
        if (frame >= 30) frameTimes.push(now - previous);
        previous = now;
        while (accumulator >= 1000 / 30) {
          accumulator -= 1000 / 30;
          const commands = commandsForTick(sim, phaseLength);
          const before = performance.now();
          sim.step(commands);
          if (frame >= 30) times.push(performance.now() - before);
        }
        renderer.render(sim);
      }
      const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
      return { population, playerCount, map, controlPoints, userAgent: navigator.userAgent, samples: times.length, warmupTicks, ticks: sim.tick,
        alive: sim.population,
        seconds: (performance.now() - start) / 1000,
        medianMs: percentile(times, .5), p95Ms: percentile(times, .95),
        fps: frameTimes.length * 1000 / frameTimes.reduce((a, b) => a + b, 0),
        heapMiB: memory ? memory.usedJSHeapSize / 1048576 : null, hash: sim.hash() };
    }, scenario);
    // Measure the sandbox's latest pointer-event to tick application interval separately.
    await page.goto('/');
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.locator('#population').selectOption(String(population));
    await page.locator('#player-count').selectOption(String(playerCount));
    await page.locator('#map-select').selectOption(map);
    await page.locator('#control-mode').selectOption(controlPoints ? '1' : '0');
    await page.locator('#overflow').selectOption('0');
    await page.locator('#flank-vulnerability').selectOption('0');
    await page.locator('#population-cap').fill(String(Math.min(100000, Math.floor(population * 1.4))));
    await page.locator('#apply').click();
    await page.locator('#close-settings').click();
    await page.locator('#map').click({ position: { x: 45, y: 30 } });
    await expect(page.locator('#input-delay')).toContainText('ms');
    const inputDelayMs = Number.parseFloat(await page.locator('#input-delay').innerText());
    console.log(JSON.stringify({ ...result, inputDelayMs }));
  });
}
