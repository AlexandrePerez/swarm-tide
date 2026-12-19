import { describe, expect, it } from 'vitest';
import { TacticalBot, scriptedCommand, swarmSummary } from '../src/bots.ts';
import { Simulation } from '../src/simulation/engine.ts';
import { presetConfig } from '../src/simulation/types.ts';
import type { TargetCommand } from '../src/simulation/types.ts';
import { Recorder, verifyReplay } from '../src/replay.ts';

const config = { ...presetConfig(1000), attackRange: 2 as const, directional: true,
  lateral: 2, health: 20, regeneration: 1 };

describe('tactical opponent', () => {
  it('uses the public battlefield to flank instead of following the fixed patrol', () => {
    const sim = new Simulation(config);
    const original = sim.hash();
    const command = new TacticalBot(1).command(sim)!;
    expect(command).not.toEqual(scriptedCommand(0, config));
    expect(command).toMatchObject({ tick: 0, playerId: 1 });
    expect(command.x).toBeGreaterThanOrEqual(0);
    expect(command.x).toBeLessThan(config.width);
    expect(command.y).toBeGreaterThanOrEqual(0);
    expect(command.y).toBeLessThan(config.height);
    expect(sim.hash()).toBe(original);
  });

  it('generates the same commands and combat state in identical runs', () => {
    const a = new Simulation(config);
    const b = new Simulation(config);
    const botA = new TacticalBot();
    const botB = new TacticalBot();
    const recorder = new Recorder(a);
    let commands = 0;
    for (let tick = 0; tick < 240; tick++) {
      const rush: TargetCommand[] = tick % 12 === 0
        ? [{ tick, playerId: 0, ...swarmSummary(a, 1).center }] : [];
      const commandA = botA.command(a), commandB = botB.command(b);
      expect(commandA).toEqual(commandB);
      if (commandA) {
        expect(commandA.tick).toBe(tick);
        rush.push(commandA);
        commands++;
      }
      a.step(rush); b.step(rush);
      recorder.record(rush);
    }
    expect(commands).toBeGreaterThan(5);
    expect(a.snapshot()).toEqual(b.snapshot());
    expect(verifyReplay(recorder.finish(a))).toBe(true);
  });

  it('stops issuing commands if either swarm has been defeated', () => {
    const snapshot = new Simulation(config).snapshot();
    const split = config.population / 2;
    for (let id = split; id < config.population; id++) {
      snapshot.positions[id] = -1;
      snapshot.health[id] = 0;
    }
    const sim = Simulation.fromSnapshot(snapshot);
    expect(new TacticalBot(1).command(sim)).toBeUndefined();
    expect(new TacticalBot(0).command(sim)).toBeUndefined();
  });
});
