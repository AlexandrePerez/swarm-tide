import type { Config, Point } from './types.ts';
import { EDITOR_WIDTH, scaleZone } from './custom-map.ts';

/** Symmetric, resolution-independent walls with connected routes above, below and between them. */
export function createTerrain(config: Pick<Config, 'width' | 'height' | 'map' | 'customMap'>): Uint8Array {
  const { width, height, map } = config;
  const terrain = new Uint8Array(width * height);
  if (map === 'empty') return terrain;
  if (map === 'custom' && config.customMap) {
    for (const cell of config.customMap.walls) {
      const zone = scaleZone({ x: cell % EDITOR_WIDTH, y: Math.floor(cell / EDITOR_WIDTH), width: 1, height: 1 }, config.customMap.size);
      for (let y = zone.y; y < zone.y + zone.height; y++) {
        terrain.fill(1, y * width + zone.x, y * width + zone.x + zone.width);
      }
    }
    return terrain;
  }
  for (let y = 0; y < height; y++) {
    const vertical = Math.abs(2 * y + 1 - height) * 100;
    for (let x = 0; x < width; x++) {
      const horizontal = Math.abs(2 * x + 1 - width) * 100;
      const central = horizontal < width * 12 && vertical < height * 34;
      const outer = horizontal < width * 24 && vertical > height * 58 && vertical < height * 80;
      if (central || outer) terrain[y * width + x] = 1;
    }
  }
  return terrain;
}

/** Find the nearest walkable cell by Manhattan distance, with row-major tie breaking. */
export function nearestWalkable(terrain: Uint8Array, width: number, height: number, point: Point): Point {
  if (!terrain[point.y * width + point.x]) return { x: point.x, y: point.y };
  for (let radius = 1; radius <= width + height; radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      const y = point.y + dy;
      if (y < 0 || y >= height) continue;
      const dx = radius - Math.abs(dy);
      const left = point.x - dx, right = point.x + dx;
      if (left >= 0 && !terrain[y * width + left]) return { x: left, y };
      if (right < width && !terrain[y * width + right]) return { x: right, y };
    }
  }
  throw new Error('Map contains no walkable cell');
}

/** Cardinal breadth-first distances shared by every fighter in one swarm. */
export function buildDistanceField(terrain: Uint8Array, width: number, height: number,
  target: Point, field: Int32Array, queue: Int32Array): void {
  field.fill(-1);
  const start = target.y * width + target.x;
  field[start] = 0;
  let head = 0, tail = 1;
  queue[0] = start;
  while (head < tail) {
    const cell = queue[head++];
    const x = cell % width;
    const nextDistance = field[cell] + 1;
    if (x > 0 && !terrain[cell - 1] && field[cell - 1] < 0) {
      field[cell - 1] = nextDistance; queue[tail++] = cell - 1;
    }
    if (x + 1 < width && !terrain[cell + 1] && field[cell + 1] < 0) {
      field[cell + 1] = nextDistance; queue[tail++] = cell + 1;
    }
    if (cell >= width && !terrain[cell - width] && field[cell - width] < 0) {
      field[cell - width] = nextDistance; queue[tail++] = cell - width;
    }
    if (cell + width < width * height && !terrain[cell + width] && field[cell + width] < 0) {
      field[cell + width] = nextDistance; queue[tail++] = cell + width;
    }
  }
}

/** Integer supercover traversal. A wall touched at a corner also blocks the hit. */
export function clearLine(terrain: Uint8Array, width: number, x: number, y: number, endX: number, endY: number): boolean {
  const dx = Math.abs(endX - x), dy = Math.abs(endY - y);
  const sx = Math.sign(endX - x), sy = Math.sign(endY - y);
  let ix = 0, iy = 0;
  if (terrain[y * width + x]) return false;
  while (ix < dx || iy < dy) {
    const crossX = (2 * ix + 1) * dy;
    const crossY = (2 * iy + 1) * dx;
    if (crossX === crossY) {
      if (terrain[y * width + x + sx] || terrain[(y + sy) * width + x]) return false;
      x += sx; y += sy; ix++; iy++;
    } else if (crossX < crossY) {
      x += sx; ix++;
    } else {
      y += sy; iy++;
    }
    if (terrain[y * width + x]) return false;
  }
  return true;
}
