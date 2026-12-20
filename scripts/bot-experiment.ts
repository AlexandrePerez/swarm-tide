import { performance } from 'node:perf_hooks';
import { readFileSync } from 'node:fs';
import { Simulation } from '../src/simulation/engine.ts';
import { presetConfig } from '../src/simulation/types.ts';
import type { PlayerId, TargetCommand } from '../src/simulation/types.ts';
import { scriptedCommand, swarmSummary, TacticalBot } from '../src/bots.ts';
import { Playback } from '../src/replay.ts';
import type { Replay } from '../src/replay.ts';
import { percentile } from '../src/metrics.ts';

const config = { ...presetConfig(5_000), health: 20, damage: 1, regeneration: 1,
  attackRange: 2 as const, directional: true, lateral: 2 };
const maxTicks = 1_600;

for (const attack of ['charge', 'pursuit'] as const) {
  for (const opponent of ['patrol', 'tactical'] as const) {
    const sim = new Simulation(config);
    const bot = new TacticalBot(1);
    const decisionTimes: number[] = [];
    let commands = 0;
    while (sim.tick < maxTicks && sim.counts[0] && sim.counts[1]) {
      const inputs: TargetCommand[] = [];
      if (attack === 'charge' && sim.tick === 0) {
        inputs.push({ tick: 0, playerId: 0, x: Math.floor(config.width * 3 / 4), y: Math.floor(config.height / 2) });
      } else if (attack === 'pursuit' && sim.tick % 12 === 0) {
        inputs.push({ tick: sim.tick, playerId: 0, ...swarmSummary(sim, 1).center });
      }
      const start = performance.now();
      const command = opponent === 'patrol' ? scriptedCommand(sim.tick, sim.config) : bot.command(sim);
      decisionTimes.push(performance.now() - start);
      if (command) { inputs.push(command); commands++; }
      sim.step(inputs);
    }
    console.log(JSON.stringify({ attack, opponent, population: config.population, tick: sim.tick, survivors: sim.counts,
      commands, botP95Ms: +percentile(decisionTimes, .95).toFixed(3),
      botMaxMs: +Math.max(...decisionTimes).toFixed(3), hash: sim.hash() }));
  }
}

// Fixed-seed baseline for future opponent versions. Rotate the test policy through every spawn.
for (const playerCount of [2, 4] as const) {
  for (const map of ['empty', 'obstacles'] as const) {
    for (const controlPoints of [false, true]) {
      for (let index = 0; index < playerCount; index++) {
        const testPlayer = index as PlayerId;
        const sim = new Simulation({ ...config, playerCount, map, controlPoints, populationCap: 7000, seed: 314159 });
        const bots = sim.players.map(player => new TacticalBot(player));
        const decisionTimes: number[] = [];
        const tickTimes: number[] = [];
        const territoryTicks = sim.players.map(() => 0);
        while (!sim.finished && sim.tick < maxTicks) {
          const start = performance.now();
          const inputs: TargetCommand[] = [];
          for (const player of sim.alivePlayers) {
            const command = player === testPlayer ? scriptedCommand(sim.tick, sim.config, player) : bots[player].command(sim);
            if (command) inputs.push(command);
          }
          decisionTimes.push(performance.now() - start);
          const before = performance.now();
          sim.step(inputs);
          tickTimes.push(performance.now() - before);
          for (const point of sim.controlPoints) if (point.owner !== -1) territoryTicks[point.owner]++;
        }
        console.log(JSON.stringify({ scenario: 'rotated patrol vs tactical', playerCount, map, controlPoints,
          seed: sim.config.seed, testPlayer, tick: sim.tick, winner: sim.finished ? sim.alivePlayers[0] ?? null : null,
          survivors: sim.counts, territoryTicks, botMedianMs: +percentile(decisionTimes, .5).toFixed(3),
          botP95Ms: +percentile(decisionTimes, .95).toFixed(3), botMaxMs: +Math.max(...decisionTimes).toFixed(3),
          tickP95Ms: +percentile(tickTimes, .95).toFixed(3), hash: sim.hash() }));
      }
    }
  }
}

// An owned replay can be analysed locally without copying it into the repository.
const path = process.argv[2];
if (path) {
  const replay = JSON.parse(readFileSync(path, 'utf8')) as Replay;
  const original = new Playback(replay);
  while (!original.done) original.step();
  console.log(JSON.stringify({ opponent: 'recorded', tick: original.sim.tick, survivors: original.sim.counts,
    hash: original.sim.hash(), verified: original.verify() }));
  if (!original.verify()) throw new Error('Original replay did not verify');
  const sim = Simulation.fromSnapshot(replay.initial);
  const bot = new TacticalBot(1);
  let cursor = 0, commands = 0;
  const decisionTimes: number[] = [];
  while (sim.tick < replay.endTick && !sim.finished && sim.counts[0]) {
    const inputs: TargetCommand[] = [];
    while (replay.commands[cursor]?.tick === sim.tick) {
      const command = replay.commands[cursor++];
      if (command.playerId !== 1) inputs.push(command);
    }
    const start = performance.now();
    const command = bot.command(sim);
    decisionTimes.push(performance.now() - start);
    if (command) { inputs.push(command); commands++; }
    sim.step(inputs);
  }
  console.log(JSON.stringify({ opponent: 'tactical counterfactual', tick: sim.tick, survivors: sim.counts, commands,
    botP95Ms: +percentile(decisionTimes, .95).toFixed(3), botMaxMs: +Math.max(...decisionTimes).toFixed(3), hash: sim.hash() }));
}
