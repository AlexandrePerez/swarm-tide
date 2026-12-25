import type { PlayerCount, Point } from './types.ts';

export const EDITOR_WIDTH = 64;
export const EDITOR_HEIGHT = 36;
export const MAX_MAP_BYTES = 64 * 1024;
export const MAX_MAP_POINTS = 8;
export const MAP_SIZES = {
  compact: { label: 'Compact', width: 224, height: 126, population: 5000 },
  standard: { label: 'Standard', width: 320, height: 180, population: 10000 },
  large: { label: 'Large', width: 480, height: 270, population: 25000 },
  xl: { label: 'XL (experimental)', width: 672, height: 378, population: 25000 },
} as const;
export type MapSize = keyof typeof MAP_SIZES;

/** Rectangles use exclusive right and bottom edges. */
export interface SpawnZone extends Point { width: number; height: number }
export interface MapDefinition {
  readonly format: 'swarm-tide-map';
  readonly version: 1;
  readonly name: string;
  readonly size: MapSize;
  readonly playerCount: PlayerCount;
  readonly walls: readonly number[];
  readonly spawns: readonly (Readonly<SpawnZone> | null)[];
  readonly points: readonly Readonly<Point>[];
}
export interface MapIssue { message: string; cell?: number }

const cells = EDITOR_WIDTH * EDITOR_HEIGHT;
const index = ({ x, y }: Point) => y * EDITOR_WIDTH + x;
const inRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isPoint = (value: unknown): value is Point =>
  object(value) && inRange(value.x, 0, EDITOR_WIDTH - 1) && inRange(value.y, 0, EDITOR_HEIGHT - 1);
const isZone = (value: unknown): value is SpawnZone =>
  isPoint(value) && 'width' in value && 'height' in value &&
  inRange(value.width, 1, EDITOR_WIDTH - value.x) && inRange(value.height, 1, EDITOR_HEIGHT - value.y);

export function newMap(playerCount: PlayerCount = 2): MapDefinition {
  return { format: 'swarm-tide-map', version: 1, name: 'Untitled map', size: 'standard', playerCount,
    walls: [], spawns: Array(playerCount).fill(null), points: [] };
}

export function scaleZone(zone: SpawnZone, size: MapSize): SpawnZone {
  const { width, height } = MAP_SIZES[size];
  const x = Math.floor(zone.x * width / EDITOR_WIDTH);
  const y = Math.floor(zone.y * height / EDITOR_HEIGHT);
  return { x, y, width: Math.floor((zone.x + zone.width) * width / EDITOR_WIDTH) - x,
    height: Math.floor((zone.y + zone.height) * height / EDITOR_HEIGHT) - y };
}

export function scalePoint(point: Point, size: MapSize): Point {
  const cell = scaleZone({ ...point, width: 1, height: 1 }, size);
  return zoneCenter(cell);
}

export function zoneCenter(zone: SpawnZone): Point {
  return { x: zone.x + Math.floor((zone.width - 1) / 2), y: zone.y + Math.floor((zone.height - 1) / 2) };
}

export function spawnCapacity(map: MapDefinition, player: number): number {
  const zone = map.spawns[player];
  if (!zone) return 0;
  const { width, height } = scaleZone(zone, map.size);
  return width * height;
}

export function populationIssue(map: MapDefinition, population: number): MapIssue | undefined {
  for (let player = 0; player < map.playerCount; player++) {
    const count = Math.floor(population / map.playerCount) + Number(player < population % map.playerCount);
    const capacity = spawnCapacity(map, player);
    const zone = map.spawns[player];
    if (count > capacity) return { message: `Spawn ${player + 1} fits ${capacity} of ${count} particles.`,
      cell: zone ? index(zone) : undefined };
  }
}

export function mapIssue(map: MapDefinition): MapIssue | undefined {
  if (!map.name.trim()) return { message: 'Enter a map name.' };
  const grid = new Uint8Array(cells);
  for (const cell of map.walls) grid[cell] = 1;
  for (let player = 0; player < map.playerCount; player++) {
    const zone = map.spawns[player];
    if (!zone) return { message: `Draw a spawn for player ${player + 1}.` };
    for (let y = zone.y; y < zone.y + zone.height; y++) {
      for (let x = zone.x; x < zone.x + zone.width; x++) {
        const cell = y * EDITOR_WIDTH + x;
        if (grid[cell] === 1) return { message: `Spawn ${player + 1} contains a wall.`, cell };
        if (grid[cell] === 2) return { message: 'Spawns overlap.', cell };
        grid[cell] = 2;
      }
    }
  }
  for (const point of map.points) {
    const cell = index(point);
    if (grid[cell] === 1) return { message: 'A control point is inside a wall.', cell };
  }
  const first = grid.findIndex(value => value !== 1);
  const queue = [first];
  grid[first] = 1;
  const enqueue = (cell: number) => {
    if (grid[cell] !== 1) { grid[cell] = 1; queue.push(cell); }
  };
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head];
    if (cell % EDITOR_WIDTH > 0) enqueue(cell - 1);
    if (cell % EDITOR_WIDTH < EDITOR_WIDTH - 1) enqueue(cell + 1);
    if (cell >= EDITOR_WIDTH) enqueue(cell - EDITOR_WIDTH);
    if (cell + EDITOR_WIDTH < cells) enqueue(cell + EDITOR_WIDTH);
  }
  const isolated = grid.findIndex(value => value !== 1);
  if (isolated >= 0) return { message: 'Join the isolated area to the rest of the map.', cell: isolated };
}

/** Validate untrusted files and return an owned, canonical, immutable map. */
export function parseMap(value: unknown): MapDefinition {
  if (!object(value) || value.format !== 'swarm-tide-map' || value.version !== 1) throw new Error('Unsupported map format or version.');
  const { name, size, playerCount, walls, spawns, points } = value;
  if (typeof name !== 'string' || name.trim().length === 0 || name.length > 64) throw new Error('Map name must contain 1–64 characters.');
  if (typeof size !== 'string' || !Object.hasOwn(MAP_SIZES, size)) throw new Error('Unknown map size.');
  if (playerCount !== 2 && playerCount !== 4) throw new Error('A map needs two or four players.');
  if (!Array.isArray(walls) || walls.length > cells || !walls.every(cell => inRange(cell, 0, cells - 1)) ||
      new Set(walls).size !== walls.length) throw new Error('Invalid wall cells.');
  if (!Array.isArray(spawns) || spawns.length !== playerCount || !spawns.every(isZone)) throw new Error('Invalid spawn zones.');
  if (!Array.isArray(points) || points.length > MAX_MAP_POINTS || !points.every(isPoint) ||
      new Set(points.map(index)).size !== points.length) throw new Error('Invalid control points.');
  const map: MapDefinition = { format: 'swarm-tide-map', version: 1, name: name.trim(), size: size as MapSize, playerCount,
    walls: Object.freeze([...walls].sort((a, b) => a - b)),
    spawns: Object.freeze(spawns.map(({ x, y, width, height }) => Object.freeze({ x, y, width, height }))),
    points: Object.freeze([...points].sort((a, b) => index(a) - index(b)).map(({ x, y }) => Object.freeze({ x, y }))) };
  const issue = mapIssue(map);
  if (issue) throw new Error(issue.message);
  return Object.freeze(map);
}

export function spawnCells(zone: SpawnZone, stride: number, count: number): number[] {
  const center = zoneCenter(zone);
  const positions: number[] = [];
  const extent = Math.max(zone.width, zone.height);
  for (let radius = 0; radius < extent && positions.length < count; radius++) {
    const top = center.y - radius, bottom = center.y + radius;
    const left = center.x - radius, right = center.x + radius;
    const push = (x: number, y: number) => {
      if (x >= zone.x && x < zone.x + zone.width && positions.length < count) positions.push(y * stride + x);
    };
    for (let y = Math.max(zone.y, top); y <= Math.min(zone.y + zone.height - 1, bottom); y++) {
      if (y === top || y === bottom) {
        for (let x = Math.max(zone.x, left); x <= Math.min(zone.x + zone.width - 1, right) && positions.length < count; x++) push(x, y);
      } else {
        push(left, y);
        push(right, y);
      }
    }
  }
  return positions;
}
