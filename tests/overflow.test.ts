import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/simulation/engine.ts';
import { presetConfig } from '../src/simulation/types.ts';
import { Recorder, verifyReplay } from '../src/replay.ts';
import { commandsForTick } from '../scripts/scenario.ts';

describe('overflow pressure', () => {
  it('lets a crowded particle escape backwards into free space', () => {
    const width = 14, height = 14;
    const config = { ...presetConfig(18), width, height, damage: 0, neighbors: 4 as const, lateral: 2 };
    const snapshot = new Simulation(config).snapshot();
    const allies = [[5, 5], [6, 5], [5, 4], [5, 6], [7, 3], [7, 4], [7, 5], [7, 6], [7, 7]];
    const opponents = Array.from({ length: 9 }, (_, i) => [10 + i % 3, 10 + Math.floor(i / 3)]);
    snapshot.positions = [...allies, ...opponents].map(([x, y]) => y * width + x);
    snapshot.targets = [{ x: 12, y: 5 }, { x: 12, y: 12 }];
    const off = Simulation.fromSnapshot(snapshot);
    const on = Simulation.fromSnapshot({ ...snapshot, config: { ...config, overflow: 2 } });
    off.step(); on.step();
    expect(off.positions[0]).toBe(5 * width + 5);
    expect(on.positions[0]).toBe(5 * width + 4);
  });

  it('preserves ordinary movement when there is no allied crowd', () => {
    const config = { ...presetConfig(2), damage: 0, overflow: 3 };
    const on = new Simulation(config);
    const off = new Simulation({ ...config, overflow: 0 });
    for (let tick = 0; tick < 100; tick++) {
      const commands = commandsForTick(on, 25);
      on.step(commands); off.step(commands);
      expect(on.positions).toEqual(off.positions);
    }
  });

  it('keeps occupancy, wall corners and four-player replays deterministic', () => {
    for (const map of ['empty', 'obstacles'] as const) {
      const config = { ...presetConfig(1000), playerCount: 4 as const, map, overflow: 3, damage: 0, lateral: 2 };
      const a = new Simulation(config), b = new Simulation(config);
      const recorder = new Recorder(a);
      for (let tick = 0; tick < 180; tick++) {
        const commands = commandsForTick(a, 60);
        const previous = a.positions.slice();
        a.step(commands); b.step(commands); recorder.record(commands);
        const occupied = new Set<number>();
        for (const [id, cell] of a.positions.entries()) {
          if (a.occupancy[cell] !== id || a.terrain[cell] || occupied.has(cell)) throw new Error('Invalid occupancy');
          occupied.add(cell);
          const x = cell % config.width, y = Math.floor(cell / config.width);
          const oldX = previous[id] % config.width, oldY = Math.floor(previous[id] / config.width);
          if (map === 'obstacles' && x !== oldX && y !== oldY) {
            if (a.terrain[oldY * config.width + x] || a.terrain[y * config.width + oldX]) throw new Error('Cut a wall corner');
          }
        }
      }
      expect(a.counts).toEqual([250, 250, 250, 250]);
      expect(a.snapshot()).toEqual(b.snapshot());
      expect(verifyReplay(recorder.finish(a))).toBe(true);
      const restored = Simulation.fromSnapshot(a.snapshot());
      restored.step(); a.step();
      expect(restored.snapshot()).toEqual(a.snapshot());
    }
  });
});
