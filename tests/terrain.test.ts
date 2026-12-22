import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/simulation/engine.ts';
import { presetConfig, POPULATIONS } from '../src/simulation/types.ts';
import { Recorder, verifyReplay } from '../src/replay.ts';

function fixture(width: number, height: number, positions: [number, number], map: 'empty' | 'obstacles' = 'obstacles') {
  const initial = new Simulation({ ...presetConfig(2), map, width, height, population: 2,
    health: 20, damage: 1, attackRange: 3, regeneration: 0 }).snapshot();
  initial.positions = positions;
  initial.targets = positions.map(cell => ({ x: cell % width, y: Math.floor(cell / width) })) as typeof initial.targets;
  return Simulation.fromSnapshot(initial);
}

describe('obstacle map', () => {
  it('creates symmetrical terrain and balanced unobstructed spawns at every population preset', () => {
    for (const population of POPULATIONS) {
      const sim = new Simulation({ ...presetConfig(population), map: 'obstacles' });
      const { width, height } = sim.config;
      expect(sim.counts).toEqual([population / 2, population / 2]);
      expect(sim.terrain.some(value => value === 1)).toBe(true);
      for (let cell = 0; cell < sim.terrain.length; cell++) {
        const x = cell % width, y = Math.floor(cell / width);
        const value = sim.terrain[cell];
        if (value !== sim.terrain[y * width + width - 1 - x] ||
          value !== sim.terrain[(height - 1 - y) * width + x]) throw new Error('Asymmetric wall');
        if (value && sim.occupancy[cell] !== -1) throw new Error('Spawned inside wall');
      }
    }
  });

  it('routes around the central wall without cutting a corner', () => {
    const width = 32, height = 20;
    const sim = fixture(width, height, [10 * width + 4, 17 * width + 30]);
    const goal = 10 * width + 28;
    for (let tick = 0; tick < 100; tick++) {
      const old = sim.positions[0];
      sim.step(tick === 0 ? [{ tick, playerId: 0, x: 28, y: 10 }] : []);
      const cell = sim.positions[0];
      expect(cell).toBeGreaterThanOrEqual(0);
      expect(sim.terrain[cell]).toBe(0);
      const oldX = old % width, oldY = Math.floor(old / width), x = cell % width, y = Math.floor(cell / width);
      if (x !== oldX && y !== oldY) {
        expect(sim.terrain[oldY * width + x]).toBe(0);
        expect(sim.terrain[y * width + oldX]).toBe(0);
      }
    }
    expect(sim.positions[0]).toBe(goal);
  });

  it('blocks ranged damage across a wall and through a diagonal wall corner', () => {
    const walls = fixture(16, 12, [6 * 16 + 6, 6 * 16 + 9]);
    const flankedWalls = Simulation.fromSnapshot({ ...walls.snapshot(), config: { ...walls.config, flankVulnerability: true } });
    const open = fixture(16, 12, [6 * 16 + 6, 6 * 16 + 9], 'empty');
    expect(walls.canAttackFrom(6, 4, 7, 3)).toBe(false);
    expect(walls.canAttackFrom(6, 6, 9, 6)).toBe(false);
    expect(walls.canAttackFrom(5, 6, 6, 6)).toBe(true);
    walls.step(); open.step(); flankedWalls.step();
    expect(walls.engaged).toEqual([0, 0]);
    expect(walls.damageDealt).toEqual([0, 0]);
    expect(flankedWalls.damageDealt).toEqual([0, 0]);
    expect(open.engaged).toEqual([1, 1]);
    expect(open.damageDealt).toEqual([4, 4]);
  });

  it('snaps wall targets to walkable cells, validates snapshots and replays changed targets', () => {
    const sim = new Simulation({ ...presetConfig(1000), map: 'obstacles', directional: true, attackRange: 2, lateral: 2 });
    const recorder = new Recorder(sim);
    const { width, height } = sim.config;
    const wall = { x: Math.floor(width / 2), y: Math.floor(height / 2) };
    expect(sim.terrain[wall.y * width + wall.x]).toBe(1);
    const snapped = sim.resolveTarget(wall);
    expect(snapped).not.toEqual(wall);
    expect(sim.terrain[snapped.y * width + snapped.x]).toBe(0);
    for (let tick = 0; tick < 200; tick++) {
      const commands = tick % 20 === 0 ? [{ tick, playerId: 0 as const, ...(tick === 0 ? wall :
        { x: (tick * 3) % width, y: (tick * 7) % height }) }] : [];
      sim.step(commands); recorder.record(commands);
      if (tick === 0) expect(sim.targets[0]).toEqual(snapped);
    }
    const restored = Simulation.fromSnapshot(sim.snapshot());
    expect(restored.snapshot()).toEqual(sim.snapshot());
    sim.step(); restored.step();
    expect(restored.hash()).toBe(sim.hash());
    recorder.record([]);
    expect(verifyReplay(recorder.finish(sim))).toBe(true);
    const invalid = sim.snapshot();
    invalid.positions[0] = wall.y * width + wall.x;
    expect(() => Simulation.fromSnapshot(invalid)).toThrow('Invalid particle occupancy');
  });
});
