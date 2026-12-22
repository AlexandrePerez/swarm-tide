import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/simulation/engine.ts';
import { presetConfig } from '../src/simulation/types.ts';
import { Recorder, verifyReplay } from '../src/replay.ts';

function fixture(contested = false, owned = false) {
  const sim = new Simulation({ ...presetConfig(4), width: 48, height: 30, controlPoints: true,
    populationCap: 8, captureTicks: 3, productionRate: 60, damage: 0 });
  const point = sim.controlPoints[0];
  const snapshot = sim.snapshot();
  snapshot.positions.fill(-1); snapshot.health.fill(0);
  const position = (id: number, cell: number) => {
    snapshot.positions[id] = cell; snapshot.health[id] = sim.maxHealth;
  };
  position(0, point.cells[0]); position(1, point.cells[1]);
  position(sim.split, contested ? point.cells[2] : 2 * sim.config.width + 43);
  position(sim.split + 1, contested ? point.cells[3] : 3 * sim.config.width + 43);
  snapshot.targets = [{ x: point.x, y: point.y }, contested ? { x: point.x, y: point.y } : { x: 43, y: 2 }];
  if (owned) snapshot.controlPoints![0].owner = 0;
  return Simulation.fromSnapshot(snapshot);
}

describe('control points', () => {
  it('captures after sustained presence, then produces up to the global cap', () => {
    const sim = fixture();
    expect(sim.controlPoints[0].owner).toBe(-1);
    sim.step(); sim.step();
    expect(sim.controlPoints[0].progress).toBe(2);
    expect(sim.counts).toEqual([2, 2]);
    sim.step();
    expect(sim.controlPoints[0].owner).toBe(0);
    expect(sim.counts).toEqual([3, 2]);
    expect(sim.health[2]).toBe(sim.maxHealth);
    for (let tick = 0; tick < 10; tick++) sim.step();
    expect(sim.counts).toEqual([6, 2]);
    expect(sim.controlPoints[0].owner).toBe(0);
    const cells = [...sim.positions].filter(cell => cell >= 0);
    expect(new Set(cells).size).toBe(cells.length);
  });

  it('freezes capture and suspends production when an opposing swarm contests a point', () => {
    const neutral = fixture(true);
    const snapshot = neutral.snapshot();
    snapshot.controlPoints![0].challenger = 0;
    snapshot.controlPoints![0].progress = 1;
    const disputed = Simulation.fromSnapshot(snapshot);
    for (let i = 0; i < 10; i++) disputed.step();
    expect(disputed.controlPoints[0].owner).toBe(-1);
    expect(disputed.controlPoints[0].progress).toBe(1);
    expect(disputed.counts).toEqual([2, 2]);
    const owned = fixture(true, true);
    for (let i = 0; i < 10; i++) owned.step();
    expect(owned.controlPoints[0].owner).toBe(0);
    expect(owned.counts).toEqual([2, 2]);
  });

  it('keeps an owned point after its swarm leaves, and reuses the lowest vacant fighter ID', () => {
    const sim = fixture(false, true);
    for (let i = 0; i < 4; i++) sim.step();
    expect(sim.counts).toEqual([6, 2]);
    const snapshot = sim.snapshot();
    snapshot.positions[1] = -1;
    snapshot.health[1] = 0;
    const restored = Simulation.fromSnapshot(snapshot);
    restored.step([{ tick: restored.tick, playerId: 0, x: 2, y: 2 }]);
    expect(restored.positions[1]).toBeGreaterThanOrEqual(0);
    expect(restored.controlPoints[0].owner).toBe(0);
    expect(restored.counts).toEqual([6, 2]);
    for (let i = 0; i < 40; i++) restored.step();
    expect(restored.controlPoints[0].owner).toBe(0);
    expect(restored.controlPoints[0].presence[0]).toBe(0);
  });

  it('restores control progress and particle generation exactly and verifies a version-seven replay', () => {
    const sim = fixture();
    const recorder = new Recorder(sim);
    sim.step(); recorder.record([]);
    sim.step(); recorder.record([]);
    const restored = Simulation.fromSnapshot(sim.snapshot());
    for (let i = 0; i < 45; i++) {
      sim.step(); restored.step(); recorder.record([]);
    }
    expect(restored.snapshot()).toEqual(sim.snapshot());
    const replay = recorder.finish(sim);
    expect(replay.version).toBe(7);
    expect(verifyReplay(replay)).toBe(true);
  });

  it('keeps all control-point generation cells outside obstacles', () => {
    const sim = new Simulation({ ...presetConfig(1000), map: 'obstacles', controlPoints: true, populationCap: 1400 });
    expect(sim.controlPoints).toHaveLength(3);
    for (const point of sim.controlPoints) {
      expect(point.cells.length).toBeGreaterThan(0);
      expect(point.cells.every(cell => sim.terrain[cell] === 0)).toBe(true);
    }
  });
});
