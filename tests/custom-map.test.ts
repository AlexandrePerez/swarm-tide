import { describe, expect, it } from 'vitest';
import { customMapScenario, fingerprint } from '../scripts/scenario.ts';
import { Playback, Recorder, verifyReplay } from '../src/replay.ts';
import { EDITOR_WIDTH, MAP_SIZES, parseMap, scaleZone, spawnCells } from '../src/simulation/custom-map.ts';
import type { MapSize } from '../src/simulation/custom-map.ts';
import { Simulation } from '../src/simulation/engine.ts';
import { presetConfig } from '../src/simulation/types.ts';

describe('custom maps', () => {
  it('round-trips each size with a fixed map resolution and deterministic starting layout', () => {
    for (const size of Object.keys(MAP_SIZES) as MapSize[]) {
      const { config, positions, targets } = customMapScenario(size);
      const map = config.customMap!;
      expect(parseMap(JSON.parse(JSON.stringify(map)))).toEqual(map);
      const { width, height } = MAP_SIZES[size];
      expect([config.width, config.height]).toEqual([width, height]);
      const second = new Simulation({ ...config, population: 1000 });
      expect(second.terrain.length).toBe(width * height);
      expect(second.targets).toEqual(targets);
      expect(second.positions[0]).toBe(positions[0]);
      expect(second.counts).toEqual([250, 250, 250, 250]);
    }
    expect(spawnCells({ x: 2, y: 1, width: 3, height: 3 }, 10, 5)).toEqual([23, 12, 13, 14, 22]);
  });

  it('rejects invalid files and unreachable, overlapping or undersized layouts', () => {
    const config = customMapScenario('compact').config;
    const map = config.customMap!;
    expect(() => parseMap({ ...map, version: 2 })).toThrow(/version/);
    expect(() => parseMap({ ...map, walls: [2304] })).toThrow(/wall/);
    expect(() => parseMap({ ...map, spawns: [null, ...map.spawns.slice(1)] })).toThrow(/spawn/i);
    expect(() => parseMap({ ...map, spawns: map.spawns.map(() => map.spawns[0]) })).toThrow(/overlap/);
    expect(() => parseMap({ ...map, walls: [map.spawns[0]!.x + EDITOR_WIDTH * map.spawns[0]!.y] })).toThrow(/wall/);
    expect(() => parseMap({ ...map, points: [{ x: 31, y: 4 }] })).toThrow(/control point/i);
    expect(() => parseMap({ ...map, points: Array.from({ length: 9 }, (_, x) => ({ x, y: 0 })) })).toThrow(/control point/i);
    const divided = Array.from({ length: 36 }, (_, y) => y * EDITOR_WIDTH + 31);
    expect(() => parseMap({ ...map, walls: divided })).toThrow(/isolated/);
    expect(() => new Simulation({ ...config, population: 25000, populationCap: 35000 })).toThrow(/fits/);
    expect(() => new Simulation({ ...config, width: 320 })).toThrow(/dimensions/);
  });

  it('blocks corner attacks and routes particles around a painted wall', () => {
    const original = customMapScenario('compact', 1000).config.customMap!;
    const map = { ...original, walls: [17 * EDITOR_WIDTH + 31] };
    const { width, height } = MAP_SIZES.compact;
    const state = new Simulation({ ...presetConfig(4), width, height, map: 'custom', customMap: map, playerCount: 4, attackRange: 3 }).snapshot();
    const wall = scaleZone({ x: 31, y: 17, width: 1, height: 1 }, 'compact');
    const first = { x: wall.x - 1, y: wall.y };
    const enemy = { x: wall.x, y: wall.y - 1 };
    const enemyStart = state.targets[1], enemyCell = state.positions[1];
    state.targets[0] = first;
    state.targets[1] = enemy;
    state.positions[0] = first.y * width + first.x;
    state.positions[1] = enemy.y * width + enemy.x;
    const sim = Simulation.fromSnapshot(state);
    expect(sim.canAttackFrom(first.x, first.y, enemy.x, enemy.y)).toBe(false);
    sim.step();
    expect(sim.damageDealt).toEqual([0, 0, 0, 0]);
    const goal = { x: wall.x + wall.width + 2, y: wall.y };
    state.targets[1] = enemyStart;
    state.positions[1] = enemyCell;
    const route = Simulation.fromSnapshot(state);
    route.step([{ tick: 0, playerId: 0, ...goal }]);
    for (let tick = 0; tick < 40; tick++) route.step();
    expect(route.positions[0]).toBe(goal.y * width + goal.x);
  });

  it('embeds map rules in snapshots and replays and leaves v7 hashes intact', () => {
    const sim = customMapScenario('compact', 1000);
    const map = sim.config.customMap!;
    const renamed = new Simulation({ ...sim.config, customMap: { ...map, name: 'Renamed' } });
    const altered = new Simulation({ ...sim.config, customMap: { ...map, walls: [...map.walls, 1] } });
    expect(renamed.hash()).toBe(sim.hash());
    expect(altered.hash()).not.toBe(sim.hash());
    const recorder = new Recorder(sim);
    const commands = [{ tick: 0, playerId: 0 as const, x: 110, y: 70 }];
    recorder.record(commands);
    sim.step(commands);
    for (let tick = 0; tick < 20; tick++) sim.step();
    const restored = Simulation.fromSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
    expect(restored.snapshot()).toEqual(sim.snapshot());
    const replay = JSON.parse(JSON.stringify(recorder.finish(sim)));
    expect(replay.version).toBe(8);
    expect(new Playback(replay).sim.config.customMap).toEqual(map);
    expect(verifyReplay(replay)).toBe(true);
    expect(fingerprint(7, 'obstacles', true, 4, 2, true)).toBe('4c33f551');
  });
});
