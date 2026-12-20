import { performance } from 'node:perf_hooks';
import { Simulation } from '../src/simulation/engine.ts';
import { presetConfig } from '../src/simulation/types.ts';
import { percentile } from '../src/metrics.ts';
import { commandsForTick } from './scenario.ts';

const ticks = 300;
const warmup = 30;
const seed = 314159;

// Measure a fixed cross-arena manoeuvre without damage or births changing the workload.
const movementPopulations = process.argv.includes('--combat-only') ? [] : [5000, 25000];
for (const population of movementPopulations) {
  for (const playerCount of [2, 4] as const) {
    for (const map of ['empty', 'obstacles'] as const) {
      for (const overflow of [0, 1, 2, 3]) {
        const sim = new Simulation({ ...presetConfig(population), playerCount, map, overflow, seed, lateral: 2, damage: 0 });
        const { width, height } = sim.config;
        const commands = sim.players.map(playerId => ({ tick: 0, playerId,
          x: width - 1 - sim.targets[playerId].x, y: sim.targets[playerId].y }));
        const previous = sim.positions.slice();
        const times: number[] = [];
        let moved = 0, crossed = 0, crossingSamples = 0, finalAcross = 0;
        let spread = 0, goalDistance = 0;
        for (let tick = 0; tick < ticks; tick++) {
          const before = performance.now();
          sim.step(tick === 0 ? commands : []);
          if (tick >= warmup) times.push(performance.now() - before);
          if (tick >= warmup) {
            for (let id = 0; id < sim.positions.length; id++) if (sim.positions[id] !== previous[id]) moved++;
          }
          previous.set(sim.positions);
          if ((tick + 1) % 30 !== 0) continue;
          finalAcross = 0;
          let totalSpan = 0, totalDistance = 0;
          for (const player of sim.players) {
            const rows = new Uint32Array(height);
            const target = sim.targets[player];
            for (let id = sim.playerStart(player); id < sim.playerEnd(player); id++) {
              const cell = sim.positions[id], x = cell % width, y = Math.floor(cell / width);
              if ((x >= width / 2) === (player % 2 === 0)) finalAcross++;
              rows[y]++;
              totalDistance += Math.abs(x - target.x) + Math.abs(y - target.y);
            }
            let cumulative = 0, lower = 0, upper = height - 1;
            for (let y = 0; y < height; y++) {
              cumulative += rows[y];
              if (cumulative < sim.counts[player] * .1) lower = y + 1;
              if (cumulative >= sim.counts[player] * .9) { upper = y; break; }
            }
            totalSpan += upper - lower + 1;
          }
          crossed += finalAcross;
          spread += totalSpan;
          goalDistance += totalDistance;
          crossingSamples++;
        }
        console.log(JSON.stringify({ population, playerCount, map, overflow, ticks, seed,
          medianMs: +percentile(times, .5).toFixed(3), p95Ms: +percentile(times, .95).toFixed(3),
          movingPercent: +(100 * moved / ((ticks - warmup) * population)).toFixed(1),
          meanAcrossPercent: +(100 * crossed / (crossingSamples * population)).toFixed(1),
          finalAcrossPercent: +(100 * finalAcross / population).toFixed(1),
          meanSpan: +(spread / (crossingSamples * playerCount)).toFixed(1),
          meanGoalDistance: +(goalDistance / (crossingSamples * population)).toFixed(1), hash: sim.hash() }));
      }
    }
  }
}

// Match the sandbox's combat configuration and measure the four-player workload.
for (const map of ['empty', 'obstacles'] as const) {
  for (const overflow of [0, 1, 2, 3]) {
    const sim = new Simulation({ ...presetConfig(25000), playerCount: 4, map, overflow, seed, lateral: 2,
      attackRange: 2, directional: true, health: 20, regeneration: 1, damage: 1, controlPoints: true, populationCap: 35000 });
    const times: number[] = [];
    let engaged = 0, alive = 0, damage = 0;
    for (let tick = 0; tick < ticks; tick++) {
      const commands = commandsForTick(sim);
      const start = performance.now();
      sim.step(commands);
      if (tick >= warmup) {
        times.push(performance.now() - start);
        engaged += sim.engaged.reduce((sum, count) => sum + count, 0);
        alive += sim.population;
        damage += sim.damageDealt.reduce((sum, value) => sum + value, 0) / sim.healthScale;
      }
    }
    console.log(JSON.stringify({ scenario: 'directional combat', population: 25000, playerCount: 4, map, overflow, ticks, seed,
      medianMs: +percentile(times, .5).toFixed(3), p95Ms: +percentile(times, .95).toFixed(3),
      maxMs: +Math.max(...times).toFixed(3), engagedPercent: +(100 * engaged / alive).toFixed(2),
      meanDamage: +(damage / times.length).toFixed(1), survivors: sim.counts, hash: sim.hash() }));
  }
}
