import { describe, expect, it } from 'vitest';
import { Simulation, attackWeight, flankDamageWeight } from '../src/simulation/engine.ts';
import { presetConfig } from '../src/simulation/types.ts';
import type { Config, Point } from '../src/simulation/types.ts';
import { Recorder, Playback, verifyReplay } from '../src/replay.ts';
import { scriptedCommand } from '../src/bots.ts';
import { fingerprint } from '../scripts/scenario.ts';

function fixture(positions: number[], targets: [Point, Point], config: Partial<Config> = {}) {
  const sim = new Simulation({ ...presetConfig(positions.length), width: 7, height: 5, damage: 0, ...config });
  const snapshot = sim.snapshot();
  snapshot.positions = positions;
  snapshot.targets = targets;
  return Simulation.fromSnapshot(snapshot);
}

function invariants(sim: Simulation) {
  const occupied = new Set<number>();
  const counts = [0, 0];
  for (let id = 0; id < sim.positions.length; id++) {
    const position = sim.positions[id];
    if (position === -1) { expect(sim.health[id]).toBe(0); continue; }
    expect(position).toBeGreaterThanOrEqual(0);
    expect(position).toBeLessThan(sim.occupancy.length);
    expect(occupied.has(position)).toBe(false);
    occupied.add(position);
    expect(sim.occupancy[position]).toBe(id);
    expect(sim.health[id]).toBeGreaterThan(0);
    counts[sim.playerOf(id)]++;
  }
  expect(Array.from(sim.occupancy).filter(id => id !== -1)).toHaveLength(occupied.size);
  expect(sim.counts).toEqual(counts);
}

describe('deterministic simulation', () => {
  it('preserves the version-one reference fingerprint', () => {
    expect(fingerprint(1)).toBe('e8d2080f');
  });
  it('preserves the version-two experimental reference fingerprint', () => {
    expect(fingerprint(2)).toBe('cc193de7');
  });
  it('preserves the version-three fingerprints on both maps', () => {
    expect(fingerprint(3, 'empty')).toBe('359660f7');
    expect(fingerprint(3, 'obstacles')).toBe('b6bd4bad');
  });
  it('preserves the version-four fingerprints', () => {
    expect(fingerprint(4, 'empty')).toBe('9a80c0be');
    expect(fingerprint(4, 'obstacles', true)).toBe('a8af4e83');
  });
  it('preserves the version-five duel and four-player fingerprints', () => {
    expect(fingerprint(5)).toBe('4112f8b0');
    expect(fingerprint(5, 'empty', false, 4)).toBe('421670dc');
    expect(fingerprint(5, 'obstacles', true, 4)).toBe('d229238d');
  });
  it('preserves version-six fingerprints with overflow disabled and enabled', () => {
    expect(fingerprint(6)).toBe('b89b01d0');
    expect(fingerprint(6, 'obstacles', true, 4, 2)).toBe('a4b3c1ca');
  });
  it('moves towards the target and respects boundaries with four and eight neighbors', () => {
    for (const neighbors of [4, 8] as const) {
      const sim = fixture([0, 34], [{ x: 2, y: 2 }, { x: 6, y: 4 }], { neighbors });
      sim.step();
      expect(neighbors === 4 ? [1, 7] : [8]).toContain(sim.positions[0]);
      expect(sim.positions[1]).toBe(34);
      for (let t = 0; t < 10; t++) sim.step();
      expect(sim.positions[0]).toBe(16);
      invariants(sim);
    }
  });

  it('resolves simultaneous proposals without overlap and repeats tie-breaking', () => {
    const a = fixture([15, 17], [{ x: 2, y: 2 }, { x: 2, y: 2 }]);
    const b = Simulation.fromSnapshot(a.snapshot());
    a.step(); b.step();
    expect(a.positions).toEqual(b.positions);
    expect([...a.positions].filter(p => p === 16)).toHaveLength(1);
    expect(a.counts).toEqual([1, 1]);
    invariants(a);
  });

  it('does not swap through occupied cells', () => {
    const sim = fixture([15, 16], [{ x: 2, y: 2 }, { x: 1, y: 2 }], { neighbors: 4 });
    sim.step();
    expect([...sim.positions]).toEqual([15, 16]);
  });

  it('allows simultaneous lethal attacks and explicitly destroys particles', () => {
    const sim = fixture([15, 16], [{ x: 1, y: 2 }, { x: 2, y: 2 }], { damage: 3, health: 3 });
    sim.step();
    expect(sim.counts).toEqual([0, 0]);
    expect([...sim.positions]).toEqual([-1, -1]);
    invariants(sim);
  });

  it('finds attack targets across diagonally adjacent combat tiles', () => {
    const sim = fixture([7 * 17 + 7, 8 * 17 + 8], [{ x: 7, y: 7 }, { x: 8, y: 8 }],
      { width: 17, height: 17, damage: 2, attackRange: 2 });
    sim.step();
    expect(sim.engaged).toEqual([1, 1]);
    expect(sim.damageDealt).toEqual([8, 8]);
  });

  it('accumulates local attacks from multiple neighbors and regenerates only undamaged fighters', () => {
    const sim = fixture([7, 9, 8, 34], [{ x: 1, y: 1 }, { x: 6, y: 4 }],
      { neighbors: 4, damage: 2, health: 6, regeneration: 1 });
    const snapshot = sim.snapshot();
    snapshot.targets = [{ x: 1, y: 1 }, { x: 1, y: 1 }];
    snapshot.health[3] = 3 * sim.healthScale;
    // The surrounded defender targets its own cell, so both adjacent attackers can hit it.
    const battle = Simulation.fromSnapshot(snapshot);
    battle.step();
    expect(battle.health[2]).toBe(2 * sim.healthScale);
    expect(battle.health[3]).toBe(4 * sim.healthScale);
    expect(battle.engaged).toEqual([2, 1]);
    expect(battle.damageDealt).toEqual([16, 8]);
    invariants(battle);
  });

  it('conserves particles without damage across a seeded command sequence', () => {
    const sim = new Simulation({ ...presetConfig(1000), damage: 0, lateral: 1 });
    for (let tick = 0; tick < 160; tick++) {
      const command = scriptedCommand(tick, sim.config);
      sim.step(command ? [command] : []);
    }
    expect(sim.counts).toEqual([500, 500]);
    invariants(sim);
  });

  it('restores a snapshot and continues bit-for-bit with identical commands', () => {
    const sim = new Simulation({ ...presetConfig(1000), seed: 0, neighbors: 8 });
    for (let t = 0; t < 100; t++) sim.step([{ tick: t, playerId: 0, x: 48, y: 27 }]);
    const restored = Simulation.fromSnapshot(JSON.parse(JSON.stringify(sim.snapshot())));
    expect(restored.hash()).toBe(sim.hash());
    for (let t = 100; t < 400; t++) { sim.step(); restored.step(); }
    expect(restored.snapshot()).toEqual(sim.snapshot());
  });

  it('replays a 2500-tick run and rejects a tampered hash', () => {
    const sim = new Simulation({ ...presetConfig(1000), seed: 17 });
    const recorder = new Recorder(sim);
    for (let t = 0; t < 2500; t++) {
      const commands = [];
      if (t % 91 === 0) commands.push({ tick: t, playerId: 0 as const, x: (t * 13) % sim.config.width, y: (t * 3) % sim.config.height });
      const bot = scriptedCommand(t, sim.config);
      if (bot) commands.push(bot);
      sim.step(commands); recorder.record(commands);
    }
    const replay = recorder.finish(sim);
    const playback = new Playback(JSON.parse(JSON.stringify(replay)));
    while (!playback.done) playback.step();
    expect(playback.verify()).toBe(true);
    expect(playback.sim.snapshot()).toEqual(sim.snapshot());
    expect(verifyReplay({ ...replay, expectedHash: '00000000' })).toBe(false);
  });

  it('rejects invalid snapshots, duplicate commands and invalid commands atomically', () => {
    const sim = new Simulation(presetConfig(1000));
    const before = sim.hash();
    expect(() => sim.step([{ tick: 0, playerId: 0, x: 0, y: 0 }, { tick: 0, playerId: 0, x: 1, y: 1 }])).toThrow();
    expect(() => sim.step([{ tick: 0, playerId: 1, x: -1, y: 0 }])).toThrow();
    expect(sim.hash()).toBe(before);
    const bad = sim.snapshot();
    bad.positions[1] = bad.positions[0];
    expect(() => Simulation.fromSnapshot(bad)).toThrow();
    expect(() => Simulation.fromSnapshot({ ...sim.snapshot(), engineVersion: 999 })).toThrow();
  });

  it('only attacks within the selected Euclidean radius and counts each fighter once', () => {
    const targets: [Point, Point] = [{ x: 1, y: 2 }, { x: 3, y: 2 }];
    const close = fixture([15, 17], targets, { attackRange: 1, damage: 1 });
    const reach = fixture([15, 17], targets, { attackRange: 2, damage: 1 });
    close.step();
    reach.step();
    expect(close.engaged).toEqual([0, 0]);
    expect(reach.engaged).toEqual([1, 1]);
    expect(reach.damageDealt).toEqual([4, 4]);
    expect([...reach.health]).toEqual([reach.maxHealth - 4, reach.maxHealth - 4]);
  });

  it('applies local directional attack strength without fractional simulation arithmetic', () => {
    expect([attackWeight(5, 0, 1, 0), attackWeight(5, 0, 0, 1), attackWeight(5, 0, -1, 0)]).toEqual([4, 2, 1]);
    expect(attackWeight(0, 0, 1, 0)).toBe(4);
    const battle = fixture([15, 16], [{ x: 6, y: 2 }, { x: 6, y: 2 }],
      { neighbors: 4, attackRange: 2, directional: true, damage: 1, health: 20 });
    battle.step();
    expect([...battle.positions]).toEqual([15, 17]);
    expect([...battle.health]).toEqual([79, 76]);
    expect(battle.damageDealt).toEqual([4, 1]);
  });

  it('applies incoming front, side and rear multipliers independently of attack direction', () => {
    expect([flankDamageWeight(5, 0, 1, 0), flankDamageWeight(5, 0, 0, 1), flankDamageWeight(5, 0, -1, 0)]).toEqual([4, 6, 8]);
    expect(flankDamageWeight(0, 0, 1, 0)).toBe(4);
    const cases = [
      { target: { x: 2, y: 2 }, blocker: 34, received: 4 },
      { target: { x: 3, y: 1 }, blocker: 10, received: 6 },
      { target: { x: 4, y: 2 }, blocker: 18, received: 8 },
    ];
    for (const { target, blocker, received } of cases) {
      const positions = [16, 0, 17, blocker];
      const targets: [Point, Point] = [{ x: 2, y: 2 }, target];
      const config = { neighbors: 4 as const, damage: 1, health: 20 };
      const off = fixture(positions, targets, config);
      const on = fixture(positions, targets, { ...config, flankVulnerability: true });
      off.step(); on.step();
      expect(off.health[2]).toBe(76);
      expect(on.health[2]).toBe(80 - received);
      expect(on.engaged).toEqual(off.engaged);
      expect(on.damageDealt[0]).toBe(received);
    }
  });

  it('combines directional attack strength and rear vulnerability after selecting an enemy', () => {
    const battle = fixture([15, 16], [{ x: 6, y: 2 }, { x: 6, y: 2 }],
      { neighbors: 4, attackRange: 2, directional: true, flankVulnerability: true, damage: 1, health: 20 });
    battle.step();
    expect([...battle.positions]).toEqual([15, 17]);
    expect([...battle.health]).toEqual([79, 72]);
    expect(battle.damageDealt).toEqual([8, 1]);
    expect(battle.engaged).toEqual([1, 1]);
  });

  it('allows wide lateral detours around blocked forward cells without introducing collisions', () => {
    const targets: [Point, Point] = [{ x: 6, y: 3 }, { x: 6, y: 4 }];
    const strict = fixture([16, 17, 23, 34], targets, { neighbors: 4, lateral: 1 });
    const wide = fixture([16, 17, 23, 34], targets, { neighbors: 4, lateral: 2 });
    strict.step();
    wide.step();
    expect(strict.positions[0]).toBe(16);
    expect(wide.positions[0]).toBe(9);
    invariants(wide);
  });

  it('restores current experimental rules and keeps version-one replay compatibility', () => {
    const sim = new Simulation({ ...presetConfig(1000), attackRange: 3, directional: true, flankVulnerability: true, lateral: 2 });
    const recorder = new Recorder(sim);
    for (let t = 0; t < 180; t++) {
      const bot = scriptedCommand(t, sim.config);
      const commands = bot ? [bot] : [];
      sim.step(commands); recorder.record(commands);
    }
    const replay = recorder.finish(sim);
    expect(replay.version).toBe(8);
    expect(verifyReplay(replay)).toBe(true);
    const restored = Simulation.fromSnapshot(sim.snapshot());
    expect(restored.snapshot()).toEqual(sim.snapshot());
    const initial = new Simulation(presetConfig(1000)).snapshot();
    const { playerCount, attackRange, directional, map, controlPoints, populationCap, captureTicks, productionRate, ...legacyConfig } = initial.config as Config;
    const legacy = Simulation.fromSnapshot({ ...initial, version: 1, engineVersion: 1, config: legacyConfig,
      health: initial.health.map(health => health / 4) });
    const oldRecorder = new Recorder(legacy);
    for (let i = 0; i < 10; i++) legacy.step();
    const oldReplay = oldRecorder.finish(legacy);
    expect(oldReplay.version).toBe(1);
    expect(oldReplay.initial.config).not.toHaveProperty('attackRange');
    expect(verifyReplay(oldReplay)).toBe(true);
  });
});
