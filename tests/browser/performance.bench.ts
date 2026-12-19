import { test, expect } from '@playwright/test';
import { POPULATIONS } from '../../src/simulation/types.ts';

for (const population of POPULATIONS) {
  test(`desktop browser benchmark — ${population}`, async ({ page }) => {
    await page.goto('/tests/browser/harness.html');
    const result = await page.evaluate(async population => {
      const scenarioUrl = '/scripts/scenario.ts', rendererUrl = '/src/renderer.ts', metricsUrl = '/src/metrics.ts';
      const [{ benchmarkSimulation, commandsForTick }, { Renderer }, { percentile }] =
        await Promise.all([import(scenarioUrl), import(rendererUrl), import(metricsUrl)]);
      const sim = benchmarkSimulation(population);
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
      return { population, userAgent: navigator.userAgent, samples: times.length, warmupTicks, ticks: sim.tick,
        alive: sim.counts[0] + sim.counts[1],
        seconds: (performance.now() - start) / 1000,
        medianMs: percentile(times, .5), p95Ms: percentile(times, .95),
        fps: frameTimes.length * 1000 / frameTimes.reduce((a, b) => a + b, 0),
        heapMiB: memory ? memory.usedJSHeapSize / 1048576 : null, hash: sim.hash() };
    }, population);
    // Measure the sandbox's latest pointer-event to tick application interval separately.
    await page.goto('/');
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.locator('#population').selectOption(String(population));
    await page.locator('#apply').click();
    await page.locator('#close-settings').click();
    await page.locator('#map').click({ position: { x: 45, y: 30 } });
    await expect(page.locator('#input-delay')).toContainText('ms');
    const inputDelayMs = Number.parseFloat(await page.locator('#input-delay').innerText());
    console.log(JSON.stringify({ ...result, inputDelayMs }));
  });
}
