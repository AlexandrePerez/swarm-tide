export function percentile(samples: number[], fraction: number): number {
  if (!samples.length) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)];
}

export class Metrics {
  private times: number[] = [];
  private frames = 0;
  private damage: [number, number] = [0, 0];
  private windowStart = performance.now();
  fps = 0;
  ticksPerSecond = 0;
  median = 0;
  p95 = 0;
  inputDelay: number | undefined;
  readonly damagePerSecond: [number, number] = [0, 0];

  tick(duration: number, cyanDamage = 0, amberDamage = 0): void {
    this.times.push(duration);
    this.damage[0] += cyanDamage;
    this.damage[1] += amberDamage;
  }
  frame(now: number): boolean {
    this.frames++;
    const elapsed = now - this.windowStart;
    if (elapsed < 1000) return false;
    this.fps = this.frames * 1000 / elapsed;
    this.ticksPerSecond = this.times.length * 1000 / elapsed;
    for (const player of [0, 1] as const) {
      this.damagePerSecond[player] = this.damage[player] * 1000 / elapsed;
      this.damage[player] = 0;
    }
    this.median = percentile(this.times, 0.5);
    this.p95 = percentile(this.times, 0.95);
    this.times = [];
    this.frames = 0;
    this.windowStart = now;
    return true;
  }
}
