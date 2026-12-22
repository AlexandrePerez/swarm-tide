import { describe, expect, it } from 'vitest';
import { TacticalBot } from '../src/bots.ts';
import { Recorder, verifyReplay, Playback } from '../src/replay.ts';
import { Simulation } from '../src/simulation/engine.ts';
import { presetConfig } from '../src/simulation/types.ts';
import type { Config, PlayerId } from '../src/simulation/types.ts';
import { commandsForTick } from '../scripts/scenario.ts';

function four(config: Partial<Config> = {}) {
  return new Simulation({ ...presetConfig(1000), playerCount: 4, ...config });
}

describe('four-player free-for-all', () => {
  it('initializes disjoint symmetric starting zones and divides the total population', () => {
    for (const map of ['empty', 'obstacles'] as const) {
      const sim = four({ map, population: 1003, populationCap: 1003 });
      expect(sim.counts).toEqual([251, 251, 251, 250]);
      const seen = new Set<number>();
      for (const player of sim.players) {
        for (let id = sim.playerStart(player); id < sim.playerEnd(player); id++) {
          const cell = sim.positions[id];
          expect(sim.playerOf(id)).toBe(player);
          expect(sim.terrain[cell]).toBe(0);
          expect(seen.has(cell)).toBe(false);
          expect(cell % sim.config.width < sim.config.width / 2).toBe(player % 2 === 0);
          expect(Math.floor(cell / sim.config.width) < sim.config.height / 2).toBe(player < 2);
          seen.add(cell);
        }
      }
    }
  });

  it('credits simultaneous multi-attacker damage and continues after one elimination', () => {
    const sim = four({ width: 7, height: 5, population: 4, populationCap: 4, damage: 1, health: 2, neighbors: 4 });
    const snapshot = sim.snapshot();
    snapshot.positions = [17, 16, 18, 10];
    snapshot.targets = snapshot.positions.map(cell => ({ x: cell % 7, y: Math.floor(cell / 7) }));
    const battle = Simulation.fromSnapshot(snapshot);
    battle.step();
    expect(battle.counts).toEqual([0, 1, 1, 1]);
    expect(battle.finished).toBe(false);
    expect(battle.engaged).toEqual([1, 1, 1, 1]);
    expect(battle.damageReceived[0]).toBe(8);
    expect(battle.damageDealt[0]).toBe(4);
    expect(battle.damageDealt.slice(1).reduce((a, b) => a + b)).toBe(8);
    expect(battle.population).toBe(3);
  });

  it('attributes amplified flank damage proportionally across multiple opponents', () => {
    const sim = four({ width: 7, height: 5, population: 4, populationCap: 4, damage: 1, health: 2,
      neighbors: 4, flankVulnerability: true });
    const snapshot = sim.snapshot();
    snapshot.positions = [17, 16, 18, 10];
    snapshot.targets = [{ x: 4, y: 2 }, { x: 2, y: 2 }, { x: 4, y: 2 }, { x: 3, y: 1 }];
    const battle = Simulation.fromSnapshot(snapshot);
    battle.step();
    expect(battle.counts).toEqual([0, 1, 1, 1]);
    expect(battle.damageReceived[0]).toBe(8);
    expect(battle.damageDealt).toEqual([4, 3, 2, 3]);
  });

  it('captures, freezes contested progress, produces under a shared cap and neutralizes eliminated owners', () => {
    const sim = four({ width: 48, height: 30, population: 4, populationCap: 8,
      controlPoints: true, captureTicks: 2, productionRate: 60, damage: 0 });
    expect(sim.controlPoints).toHaveLength(4);
    const point = sim.controlPoints[0];
    const snapshot = sim.snapshot();
    const place = (player: PlayerId, cell: number) => {
      const id = sim.playerStart(player);
      snapshot.positions[id] = cell;
      snapshot.targets[player] = { x: cell % sim.config.width, y: Math.floor(cell / sim.config.width) };
    };
    place(2, point.cells[0]);
    place(3, point.cells[1]);
    const contested = Simulation.fromSnapshot(snapshot);
    contested.step();
    expect(contested.controlPoints[0].progress).toBe(0);
    place(3, 29 * 48 + 47);
    const clear = Simulation.fromSnapshot(snapshot);
    clear.step(); clear.step();
    expect(clear.controlPoints[0].owner).toBe(2);
    expect(clear.counts[2]).toBe(2);
    for (let i = 0; i < 10; i++) clear.step();
    expect(clear.population).toBe(8);
    const eliminated = clear.snapshot();
    for (let id = clear.playerStart(2); id < clear.playerEnd(2); id++) {
      eliminated.positions[id] = -1; eliminated.health[id] = 0;
    }
    const restored = Simulation.fromSnapshot(eliminated);
    restored.step();
    expect(restored.controlPoints[0].owner).toBe(-1);
    expect(restored.counts[2]).toBe(0);
    expect(restored.finished).toBe(false);
  });

  it('records and restores four independent commands, including deterministic bots', () => {
    const config = { map: 'obstacles' as const, controlPoints: true, populationCap: 1400, directional: true, flankVulnerability: true, attackRange: 2 as const };
    const a = four(config), b = four(config);
    const recorder = new Recorder(a);
    const botsA = a.players.map(player => new TacticalBot(player));
    const botsB = b.players.map(player => new TacticalBot(player));
    for (let t = 0; t < 180; t++) {
      const commandsA = botsA.flatMap(bot => bot.command(a) ?? []);
      const commandsB = botsB.flatMap(bot => bot.command(b) ?? []);
      expect(commandsA).toEqual(commandsB);
      a.step(commandsA); b.step(commandsB);
      recorder.record(commandsA);
    }
    expect(a.snapshot()).toEqual(b.snapshot());
    const replay = recorder.finish(a);
    expect(replay.version).toBe(7);
    expect(verifyReplay(replay)).toBe(true);
    expect(new Set(replay.commands.map(command => command.playerId))).toEqual(new Set([0, 1, 2, 3]));
    const restored = Simulation.fromSnapshot(a.snapshot());
    for (let t = 0; t < 100; t++) {
      const commands = commandsForTick(a);
      a.step(commands); restored.step(commands);
    }
    expect(a.snapshot()).toEqual(restored.snapshot());
    expect(() => new Playback({ ...replay, commands: [{ tick: 0, playerId: 4, x: 0, y: 0 } as never] })).toThrow();
  });

  it('preserves occupancy and particle count without damage across four-way motion', () => {
    const sim = four({ map: 'obstacles', damage: 0 });
    for (let i = 0; i < 200; i++) sim.step(commandsForTick(sim));
    expect(sim.counts).toEqual([250, 250, 250, 250]);
    const cells = [...sim.positions].filter(cell => cell >= 0);
    expect(new Set(cells).size).toBe(1000);
    for (const [id, cell] of sim.positions.entries()) {
      expect(sim.terrain[cell]).toBe(0);
      expect(sim.occupancy[cell]).toBe(id);
    }
  });
});
