const FRAME_TICK_BUDGET_MS = 8;
const MAX_PENDING_TICKS = 5;

/** Converts local elapsed time into opportunities to advance complete simulation ticks. */
export class LocalTickScheduler {
  private pendingMs = 0;

  constructor(private readonly now = () => performance.now()) {}

  reset(): void {
    this.pendingMs = 0;
  }

  /** A false return from step stops the batch, for example when the match ends. */
  advanceFrame(elapsedMs: number, intervalMs: number, step: () => boolean): void {
    this.pendingMs = Math.min(this.pendingMs + Math.max(0, elapsedMs), intervalMs * MAX_PENDING_TICKS);
    if (this.pendingMs < intervalMs) return;

    const start = this.now();
    let end = start;
    let longestTick = 0;
    // Always allow the first due tick. An individual tick runs to completion.
    do {
      this.pendingMs -= intervalMs;
      if (!step()) return;
      const time = this.now();
      longestTick = Math.max(longestTick, time - end);
      end = time;
    } while (this.pendingMs >= intervalMs && end - start + longestTick <= FRAME_TICK_BUDGET_MS);
  }
}
