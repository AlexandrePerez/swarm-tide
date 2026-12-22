import { performance } from 'node:perf_hooks';
import { Simulation } from '../src/simulation/engine.ts';
import { presetConfig } from '../src/simulation/types.ts';
import { integer } from '../src/simulation/types.ts';
import type { PlayerCount, PlayerId, MapId, TargetCommand } from '../src/simulation/types.ts';
import { TacticalBot, scriptedCommand } from '../src/bots.ts';
import { StrategicBot } from '../src/ai/strategic-bot.ts';
import { percentile } from '../src/metrics.ts';

const quick = process.argv.includes('--quick');
const performanceOnly = process.argv.includes('--performance');
const large = process.argv.includes('--large');
const seed = Number(process.argv.find(arg => arg.startsWith('--seed='))?.slice(7) ?? 314159);
integer(seed, 0, 0xffffffff, 'benchmark seed');

function match(population: number, playerCount: PlayerCount, map: MapId, controlPoints: boolean, trial: PlayerId, performanceRun = false): void {
  const sim = new Simulation({ ...presetConfig(population), playerCount, map, controlPoints, seed,
    populationCap: Math.floor(population * 1.4), health: 20, damage: 1, regeneration: 1,
    attackRange: 2, directional: true, flankVulnerability: true, lateral: 2, overflow: 2 });
  const strategic = sim.players.map(player => new StrategicBot(player));
  const tactical = sim.players.map(player => new TacticalBot(player));
  const strategicTimes: number[] = [], tacticalTimes: number[] = [], tickTimes: number[] = [];
  const territoryTicks = sim.players.map(() => 0);
  const limit = performanceRun ? 360 : 1800;
  while (!sim.finished && sim.tick < limit) {
    const commands: TargetCommand[] = [];
    let strategicTime = 0, tacticalTime = 0;
    for (const player of sim.alivePlayers) {
      const improved = performanceRun ? player !== 0 : player === trial;
      const start = performance.now();
      const command = improved ? strategic[player].command(sim)
        : performanceRun ? scriptedCommand(sim.tick, sim.config, player) : tactical[player].command(sim);
      const elapsed = performance.now() - start;
      if (improved) strategicTime += elapsed;
      else tacticalTime += elapsed;
      if (command) commands.push(command);
    }
    strategicTimes.push(strategicTime); tacticalTimes.push(tacticalTime);
    const before = performance.now();
    sim.step(commands);
    tickTimes.push(performance.now() - before);
    for (const point of sim.controlPoints) if (point.owner !== -1) territoryTicks[point.owner]++;
  }
  const timings = (times: number[]) => ({ mean: +(times.reduce((sum, time) => sum + time, 0) / times.length).toFixed(3),
    p95: +percentile(times, .95).toFixed(3), max: +Math.max(...times).toFixed(3) });
  const strongest = Math.max(...sim.counts);
  let result = 'performance';
  if (!performanceRun) {
    if (sim.population === 0) result = 'draw';
    else if (!sim.counts[trial]) result = 'loss';
    else if (sim.finished) result = 'win';
    else result = sim.counts[trial] === strongest ? 'unfinished-leading' : 'unfinished-trailing';
  }
  console.log(JSON.stringify({ population, playerCount, map, controlPoints, seed, trial, result, tick: sim.tick,
    survivors: sim.counts, territoryTicks, strategicMs: timings(strategicTimes), tacticalMs: timings(tacticalTimes),
    tickP95Ms: +percentile(tickTimes, .95).toFixed(3), hash: sim.hash() }));
}

if (performanceOnly) {
  for (const playerCount of [2, 4] as const) for (const map of ['empty', 'obstacles'] as const) {
    match(25000, playerCount, map, true, 0, true);
  }
} else if (large) {
  for (const playerCount of [2, 4] as const) match(25000, playerCount, 'obstacles', true, 0);
} else {
  for (const playerCount of [2, 4] as const) for (const map of ['empty', 'obstacles'] as const) {
    for (const controlPoints of [false, true]) for (let trial = 0; trial < (quick ? 1 : playerCount); trial++) {
      match(5000, playerCount, map, controlPoints, trial as PlayerId);
    }
  }
}
