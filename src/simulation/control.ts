import type { Config, ControlPointState } from './types.ts';
import { integer } from './types.ts';

export interface ControlPoint extends ControlPointState {
  x: number;
  y: number;
  centerX2: number;
  centerY2: number;
  radius: number;
  cells: number[];
  threshold: number;
  presence: [number, number];
}

/** Three neutral positions, mirrored about the vertical center, accessible on both maps. */
export function createControlPoints(config: Config, terrain: Uint8Array): ControlPoint[] {
  if (!config.controlPoints) return [];
  const { width, height } = config;
  const leftX = Math.floor(width * 3 / 10);
  const lowerY = Math.floor(height * 82 / 100);
  const radius = Math.max(2, Math.floor(height * 45 / 1000));
  const centers = [[2 * leftX, 2 * lowerY], [width - 1, 2 * Math.floor(height * 27 / 100)],
    [2 * (width - 1 - leftX), 2 * lowerY]];
  return centers.map(([centerX2, centerY2]) => {
    const x = Math.floor(centerX2 / 2), y = Math.floor(centerY2 / 2);
    const nearby: Array<{ cell: number; distance: number }> = [];
    for (let py = Math.max(0, y - radius); py <= Math.min(height - 1, y + radius + 1); py++) {
      for (let px = Math.max(0, x - radius); px <= Math.min(width - 1, x + radius + 1); px++) {
        const dx = 2 * px - centerX2, dy = 2 * py - centerY2;
        const distance = dx * dx + dy * dy, cell = py * width + px;
        if (distance <= 4 * radius * radius && !terrain[cell]) nearby.push({ cell, distance });
      }
    }
    const cells = nearby.sort((a, b) => a.distance - b.distance || a.cell - b.cell).map(entry => entry.cell);
    if (!cells.length) throw new Error('Control point has no walkable cells');
    return { x, y, centerX2, centerY2, radius, cells, threshold: Math.max(1, Math.floor(cells.length / 30)),
      owner: -1, challenger: -1, progress: 0, credit: 0, presence: [0, 0] };
  });
}

export function samplePresence(point: ControlPoint, occupancy: Int32Array, split: number): void {
  point.presence[0] = point.presence[1] = 0;
  for (const cell of point.cells) {
    const id = occupancy[cell];
    if (id >= 0) point.presence[id < split ? 0 : 1]++;
  }
}

export function advanceCapture(point: ControlPoint, captureTicks: number): void {
  const [cyan, amber] = point.presence;
  if (cyan > 0 && amber > 0) return; // Freeze progress during a contest.
  const contender = cyan >= point.threshold ? 0 : amber >= point.threshold ? 1 : -1;
  if (contender === -1 || contender === point.owner) {
    point.challenger = -1;
    point.progress = 0;
    return;
  }
  if (point.challenger !== contender) {
    point.challenger = contender;
    point.progress = 0;
  }
  point.progress++;
  if (point.progress >= captureTicks) {
    point.owner = contender;
    point.challenger = -1;
    point.progress = 0;
    point.credit = 0;
  }
}

export function restoreControlPoint(point: ControlPoint, state: ControlPointState, captureTicks: number): void {
  integer(state.owner, -1, 1, 'point owner');
  integer(state.challenger, -1, 1, 'point challenger');
  integer(state.progress, 0, captureTicks - 1, 'point capture progress');
  integer(state.credit, 0, 59, 'point production credit');
  if ((state.progress === 0) !== (state.challenger === -1) ||
      (state.challenger !== -1 && state.challenger === state.owner) ||
      (state.owner === -1 && state.credit !== 0)) throw new Error('Invalid control point state');
  point.owner = state.owner;
  point.challenger = state.challenger;
  point.progress = state.progress;
  point.credit = state.credit;
}
