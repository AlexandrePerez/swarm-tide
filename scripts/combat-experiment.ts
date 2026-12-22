import { performance } from 'node:perf_hooks';
import { Simulation } from '../src/simulation/engine.ts';
import { presetConfig } from '../src/simulation/types.ts';
import type { Config } from '../src/simulation/types.ts';
import { percentile } from '../src/metrics.ts';
import { commandsForTick } from './scenario.ts';

const population = 25_000;
const warmup = 120;
const samples = 240;
const base: Config = { ...presetConfig(population), health: 20, damage: 1, regeneration: 1 };
const variants: Array<[string, Partial<Config>]> = [
  ['base', {}],
  ['range-2', { attackRange: 2 }],
  ['range-3', { attackRange: 3 }],
  ['directional', { directional: true }],
  ['wide-detours', { lateral: 2 }],
  ['combined', { attackRange: 2, directional: true, lateral: 2 }],
  ['flank-vulnerability', { flankVulnerability: true }],
  ['combined-flank-vulnerability', { attackRange: 2, directional: true, lateral: 2, flankVulnerability: true }],
];

for (const [name, settings] of variants) {
  const sim = new Simulation({ ...base, ...settings });
  const timings: number[] = [];
  let engaged = 0, alive = 0, damage = 0, largeFronts = 0, strengthRatio = 0;
  for (let tick = 0; tick < warmup + samples; tick++) {
    const commands = commandsForTick(sim, 240);
    const start = performance.now();
    sim.step(commands);
    if (tick < warmup) continue;
    timings.push(performance.now() - start);
    engaged += sim.engaged[0] + sim.engaged[1];
    alive += sim.counts[0] + sim.counts[1];
    damage += (sim.damageDealt[0] + sim.damageDealt[1]) / sim.healthScale;
    if (Math.min(...sim.engaged) >= 50 && Math.min(...sim.damageDealt) > 0) {
      largeFronts++;
      strengthRatio += Math.max(...sim.damageDealt) / Math.min(...sim.damageDealt);
    }
  }
  console.log(JSON.stringify({ name, population, health: base.health, warmup, samples, seed: base.seed,
    medianMs: +percentile(timings, .5).toFixed(3), p95Ms: +percentile(timings, .95).toFixed(3),
    engagedPercent: alive ? +(100 * engaged / alive).toFixed(2) : 0,
    meanDamagePerTick: +(damage / samples).toFixed(2),
    largeFronts, meanDamageRatio: largeFronts ? +(strengthRatio / largeFronts).toFixed(3) : null,
    survivors: sim.counts, hash: sim.hash() }));
}
