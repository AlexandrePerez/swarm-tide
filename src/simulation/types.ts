import { MAP_SIZES, populationIssue } from './custom-map.ts';
import type { MapDefinition } from './custom-map.ts';

export const ENGINE_VERSION = 8;
export const SNAPSHOT_VERSION = 8;
export const SUPPORTED_ENGINE_VERSIONS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, ENGINE_VERSION];
export const MAX_POPULATION = 100_000;

export type PlayerId = 0 | 1 | 2 | 3;
export type PlayerCount = 2 | 4;
export const PLAYER_IDS = [0, 1, 2, 3] as const;
export type MapId = 'empty' | 'obstacles' | 'custom';
export interface Point { x: number; y: number }
export interface Config {
  playerCount: PlayerCount;
  width: number;
  height: number;
  population: number;
  map: MapId;
  customMap?: MapDefinition;
  seed: number;
  neighbors: 4 | 8;
  lateral: number;
  overflow: number;
  attackRange: 1 | 2 | 3;
  directional: boolean;
  flankVulnerability: boolean;
  health: number;
  damage: number;
  regeneration: number;
  controlPoints: boolean;
  populationCap: number;
  captureTicks: number;
  productionRate: number;
}
export type VersionSevenConfig = Omit<Config, 'customMap' | 'map'> & { map: Exclude<MapId, 'custom'> };
export type VersionSixConfig = Omit<VersionSevenConfig, 'flankVulnerability'>;
export type VersionFiveConfig = Omit<VersionSixConfig, 'overflow'>;
export type VersionFourConfig = Omit<VersionFiveConfig, 'playerCount'>;
export type VersionThreeConfig = Omit<VersionFourConfig, 'controlPoints' | 'populationCap' | 'captureTicks' | 'productionRate'>;
export type VersionTwoConfig = Omit<VersionThreeConfig, 'map'>;
export type LegacyConfig = Omit<VersionTwoConfig, 'attackRange' | 'directional'>;
export interface TargetCommand extends Point { tick: number; playerId: PlayerId }
export type PointOwner = -1 | PlayerId;
export interface ControlPointState {
  owner: PointOwner;
  challenger: PointOwner;
  progress: number;
  credit: number;
}
export interface Snapshot {
  version: number;
  engineVersion: number;
  config: Config | VersionSevenConfig | VersionSixConfig | VersionFiveConfig | VersionFourConfig | VersionThreeConfig | VersionTwoConfig | LegacyConfig;
  tick: number;
  randomState: number;
  targets: Point[];
  positions: number[];
  health: number[];
  controlPoints?: ControlPointState[];
}

export const POPULATIONS = [1000, 5000, 10000, 25000, 50000, 100000] as const;
const WIDTHS = [96, 224, 320, 480, 672, 960];

export function presetConfig(population = 5000): Config {
  const index = POPULATIONS.findIndex(value => value >= population);
  const width = WIDTHS[index < 0 ? WIDTHS.length - 1 : index];
  return { playerCount: 2, width, height: width * 9 / 16, population, map: 'empty', seed: 1, neighbors: 8,
    lateral: 0, overflow: 0, attackRange: 1, directional: false, flankVulnerability: false, health: 12, damage: 1, regeneration: 0,
    controlPoints: false, populationCap: population, captureTicks: 180, productionRate: 120 };
}

export function integer(value: unknown, min: number, max: number, label: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Invalid ${label}: expected an integer in [${min}, ${max}]`);
  }
}

export function validateConfig(config: Config): void {
  integer(config.width, 2, 2048, 'width');
  integer(config.height, 1, 2048, 'height');
  if (config.playerCount !== 2 && config.playerCount !== 4) throw new Error('Invalid player count');
  if (config.playerCount === 4 && config.height < 2) throw new Error('Four-player map is too small');
  integer(config.population, config.playerCount, Math.min(MAX_POPULATION, 2 * Math.floor(config.width / 2) * config.height), 'population');
  if (config.map !== 'empty' && config.map !== 'obstacles' && config.map !== 'custom') throw new Error('Invalid map');
  if (config.map === 'custom') {
    const map = config.customMap;
    if (!map || !Object.hasOwn(MAP_SIZES, map.size)) throw new Error('Missing or invalid custom map');
    const size = MAP_SIZES[map.size];
    if (config.width !== size.width || config.height !== size.height || config.playerCount !== map.playerCount) {
      throw new Error('Custom map dimensions or player count do not match the configuration');
    }
    const issue = populationIssue(map, config.population);
    if (issue) throw new Error(issue.message);
    if (config.controlPoints && map.points.length === 0) throw new Error('The custom map has no control points');
  } else if (config.customMap !== undefined) throw new Error('Unexpected custom map');
  if (config.map === 'obstacles' && (config.width < 16 || config.height < 12)) throw new Error('Obstacle map is too small');
  integer(config.seed, 0, 0xffffffff, 'seed');
  if (config.neighbors !== 4 && config.neighbors !== 8) throw new Error('Invalid neighbors');
  integer(config.lateral, 0, 2, 'lateral allowance');
  integer(config.overflow, 0, 3, 'overflow pressure');
  integer(config.attackRange, 1, 3, 'attack range');
  if (typeof config.directional !== 'boolean') throw new Error('Invalid directional combat flag');
  if (typeof config.flankVulnerability !== 'boolean') throw new Error('Invalid flank vulnerability flag');
  integer(config.health, 1, 65535, 'health');
  integer(config.damage, 0, 65535, 'damage');
  integer(config.regeneration, 0, 65535, 'regeneration');
  if (typeof config.controlPoints !== 'boolean') throw new Error('Invalid control point flag');
  integer(config.populationCap, config.population, MAX_POPULATION, 'population cap');
  integer(config.captureTicks, 1, 3600, 'capture ticks');
  integer(config.productionRate, 0, 6000, 'production rate');
  if (config.controlPoints && (config.width < 16 || config.height < 12)) throw new Error('Control point map is too small');
}

export function validatePoint(point: Point, config: Pick<Config, 'width' | 'height'>): void {
  integer(point.x, 0, config.width - 1, 'target x');
  integer(point.y, 0, config.height - 1, 'target y');
}
