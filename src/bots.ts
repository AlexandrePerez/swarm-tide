import type { Config, TargetCommand } from './simulation/types.ts';

/** Repeated, tick-indexed waypoints used by the experimental opponent. */
export function scriptedCommand(tick: number, config: Config): TargetCommand | undefined {
  if (tick % 120 !== 0) return;
  const { width, height } = config;
  const waypoints = [[2, 2], [1, 1], [1, 3], [3, 2]];
  const [x, y] = waypoints[Math.floor(tick / 120) % waypoints.length];
  return { tick, playerId: 1, x: Math.floor(width * x / 4), y: Math.floor(height * y / 4) };
}
