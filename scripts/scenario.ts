import { Simulation } from '../src/simulation/engine.ts';
import { presetConfig } from '../src/simulation/types.ts';
import type { TargetCommand } from '../src/simulation/types.ts';

export function commandsForTick(sim: Simulation, phaseLength = 100): TargetCommand[] {
  if (sim.tick % phaseLength !== 0) return [];
  const { width, height } = sim.config;
  const phase = Math.floor(sim.tick / phaseLength) % 4;
  const points = [
    [[3, 2], [1, 2]],
    [[2, 1], [2, 3]],
    [[1, 2], [3, 2]],
    [[2, 3], [2, 1]],
  ][phase];
  return points.map(([x, y], playerId) => ({ tick: sim.tick, playerId: playerId as 0 | 1,
    x: Math.floor(width * x / 4), y: Math.floor(height * y / 4) }));
}

export function benchmarkSimulation(population: number, damage = 1): Simulation {
  return new Simulation({ ...presetConfig(population), seed: 314159, damage });
}

export function fingerprint(version: 1 | 2 = 2): string {
  const baseline = benchmarkSimulation(5000);
  const initial = baseline.snapshot();
  const { attackRange, directional, ...legacyConfig } = baseline.config;
  const sim = version === 1
    ? Simulation.fromSnapshot({ ...initial, version: 1, engineVersion: 1, config: legacyConfig,
      health: initial.health.map(health => health / baseline.healthScale) })
    : new Simulation({ ...baseline.config, attackRange: 2, directional: true, lateral: 2 });
  for (let t = 0; t < 720; t++) sim.step(commandsForTick(sim));
  return sim.hash();
}
