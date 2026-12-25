import { Simulation } from '../src/simulation/engine.ts';
import { presetConfig } from '../src/simulation/types.ts';
import type { TargetCommand, PlayerCount } from '../src/simulation/types.ts';
import { StrategicBot } from '../src/ai/strategic-bot.ts';
import { EDITOR_WIDTH, MAP_SIZES, newMap } from '../src/simulation/custom-map.ts';
import type { MapSize } from '../src/simulation/custom-map.ts';

export function commandsForTick(sim: Simulation, phaseLength = 100): TargetCommand[] {
  if (sim.tick % phaseLength !== 0) return [];
  const { width, height } = sim.config;
  const phase = Math.floor(sim.tick / phaseLength) % 4;
  if (sim.config.playerCount === 4) {
    const corners = [[1, 1], [3, 1], [1, 3], [3, 3]];
    const order = [[3, 2, 1, 0], [1, 3, 0, 2], [0, 1, 2, 3], [2, 0, 3, 1]][phase];
    return sim.players.map(playerId => {
      const [x, y] = corners[order[playerId]];
      return { tick: sim.tick, playerId, x: Math.floor(width * x / 4), y: Math.floor(height * y / 4) };
    });
  }
  const points = [
    [[3, 2], [1, 2]],
    [[2, 1], [2, 3]],
    [[1, 2], [3, 2]],
    [[2, 3], [2, 1]],
  ][phase];
  return points.map(([x, y], playerId) => ({ tick: sim.tick, playerId: playerId as 0 | 1,
    x: Math.floor(width * x / 4), y: Math.floor(height * y / 4) }));
}

export function benchmarkSimulation(population: number, damage = 1, playerCount: PlayerCount = 2, map: 'empty' | 'obstacles' = 'empty', controlPoints = false): Simulation {
  return new Simulation({ ...presetConfig(population), seed: 314159, damage, playerCount, map, controlPoints,
    populationCap: Math.min(100000, Math.floor(population * 1.4)) });
}

export function strategicFingerprint(): { hash: string; commands: TargetCommand[] } {
  const sim = new Simulation({ ...presetConfig(1000), playerCount: 4, map: 'obstacles', controlPoints: true,
    populationCap: 1400, directional: true, flankVulnerability: true, attackRange: 2, lateral: 2, overflow: 2 });
  const bots = sim.players.map(player => new StrategicBot(player));
  const commands: TargetCommand[] = [];
  while (sim.tick < 240 && !sim.finished) {
    const inputs = bots.flatMap(bot => bot.command(sim) ?? []);
    commands.push(...inputs);
    sim.step(inputs);
  }
  return { hash: sim.hash(), commands };
}

export function fingerprint(version: 1 | 2 | 3 | 4 | 5 | 6 | 7 = 7, map: 'empty' | 'obstacles' = 'empty', controlPoints = false,
  playerCount: PlayerCount = 2, overflow = 0, flankVulnerability = false): string {
  const baseline = new Simulation({ ...benchmarkSimulation(5000).config, map: version >= 3 ? map : 'empty' });
  const initial = baseline.snapshot();
  const { flankVulnerability: ignoredFlank, ...versionSixConfig } = baseline.config;
  const { overflow: ignoredOverflow, ...versionFiveConfig } = versionSixConfig;
  const { playerCount: ignoredPlayers, ...versionFourConfig } = versionFiveConfig;
  const { controlPoints: ignoredControl, populationCap, captureTicks, productionRate, ...versionThreeConfig } = versionFourConfig;
  const { map: ignoredMap, ...versionTwoConfig } = versionThreeConfig;
  const { attackRange, directional, ...legacyConfig } = versionTwoConfig;
  const sim = version === 1
    ? Simulation.fromSnapshot({ ...initial, version: 1, engineVersion: 1, config: legacyConfig,
      health: initial.health.map(health => health / baseline.healthScale) })
    : version === 2
      ? Simulation.fromSnapshot({ ...initial, version: 2, engineVersion: 2,
        config: { ...versionTwoConfig, attackRange: 2, directional: true, lateral: 2 } })
      : version === 3
        ? Simulation.fromSnapshot({ ...initial, version: 3, engineVersion: 3,
          config: { ...versionThreeConfig, attackRange: 2, directional: true, lateral: 2 } })
        : (() => {
          const current = new Simulation({ ...baseline.config, map, controlPoints, populationCap: 7000,
            attackRange: 2, directional: true, lateral: 2, playerCount: version === 4 ? 2 : playerCount, overflow: version >= 6 ? overflow : 0,
            flankVulnerability: version === 7 && flankVulnerability });
          const state = current.snapshot();
          if (version === 7) return Simulation.fromSnapshot({ ...state, version: 7, engineVersion: 7 });
          const { flankVulnerability: ignoredVulnerability, ...v6Config } = current.config;
          if (version === 6) return Simulation.fromSnapshot({ ...state, version: 6, engineVersion: 6, config: v6Config });
          const { overflow: ignored, ...config } = v6Config;
          if (version === 5) return Simulation.fromSnapshot({ ...state, version: 5, engineVersion: 5, config });
          const { playerCount: ignoredCount, ...oldConfig } = config;
          return Simulation.fromSnapshot({ ...state, version: 4, engineVersion: 4, config: oldConfig });
        })();
  for (let t = 0; t < 720; t++) sim.step(commandsForTick(sim));
  return sim.hash();
}

export function customMapScenario(size: MapSize = 'standard', population = 10000): Simulation {
  const { width, height } = MAP_SIZES[size];
  const customMap = {
    ...newMap(4), name: 'Benchmark passes', size,
    walls: Array.from({ length: 28 }, (_, y) => y + 4)
      .filter(y => y < 15 || y > 20).map(y => y * EDITOR_WIDTH + 31),
    spawns: [
      { x: 2, y: 1, width: 25, height: 14 }, { x: 37, y: 1, width: 25, height: 14 },
      { x: 2, y: 21, width: 25, height: 14 }, { x: 37, y: 21, width: 25, height: 14 },
    ],
    points: [{ x: 17, y: 18 }, { x: 47, y: 18 }, { x: 32, y: 7 }, { x: 32, y: 28 }],
  };
  return new Simulation({ ...presetConfig(population), width, height, map: 'custom', customMap,
    playerCount: 4, seed: 314159, controlPoints: true, populationCap: Math.round(population * 1.4),
    directional: true, flankVulnerability: true, attackRange: 2, lateral: 2, overflow: 2, health: 20, regeneration: 1 });
}

export function customMapFingerprint(): string {
  const sim = customMapScenario('compact', 1000);
  const bots = sim.players.map(player => new StrategicBot(player));
  for (let tick = 0; tick < 180; tick++) sim.step(bots.flatMap(bot => bot.command(sim) ?? []));
  return sim.hash();
}
