import { performance } from 'node:perf_hooks';
import { readFileSync } from 'node:fs';
import { Simulation } from '../src/simulation/engine.ts';
import { presetConfig } from '../src/simulation/types.ts';
import type { TargetCommand } from '../src/simulation/types.ts';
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
  while (sim.tick < replay.endTick && sim.counts[0] && sim.counts[1]) {
    const inputs: TargetCommand[] = [];
    while (replay.commands[cursor]?.tick === sim.tick) {
      const command = replay.commands[cursor++];
      if (command.playerId === 0) inputs.push(command);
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
