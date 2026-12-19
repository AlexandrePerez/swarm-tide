import { performance } from 'node:perf_hooks';
import { cpus, platform, release, arch } from 'node:os';
import { POPULATIONS } from '../src/simulation/types.ts';
import { commandsForTick, benchmarkSimulation } from './scenario.ts';
import { percentile } from '../src/metrics.ts';

const warmup = 60;
const samples = 240;
console.log(JSON.stringify({ node: process.version, os: `${platform()} ${release()} ${arch()}`, cpu: cpus()[0]?.model, warmup, samples, seed: 314159 }));
for (const population of POPULATIONS) {
  for (const damage of [0, 1]) {
    const sim = benchmarkSimulation(population, damage);
    const timings: number[] = [];
    for (let i = 0; i < warmup + samples; i++) {
      const commands = commandsForTick(sim, Math.max(100, Math.floor(sim.config.width / 2)));
      const before = performance.now();
      sim.step(commands);
      if (i >= warmup) timings.push(performance.now() - before);
    }
    const memory = process.memoryUsage();
    console.log(JSON.stringify({ population, damage, map: `${sim.config.width}x${sim.config.height}`,
      medianMs: +percentile(timings, .5).toFixed(3), p95Ms: +percentile(timings, .95).toFixed(3),
      alive: sim.counts.reduce((a, b) => a + b), heapMiB: +(memory.heapUsed / 1048576).toFixed(2),
      arrayBuffersMiB: +(memory.arrayBuffers / 1048576).toFixed(2), hash: sim.hash() }));
  }
}
