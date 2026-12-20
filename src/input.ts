import { PLAYER_IDS } from './simulation/types.ts';
import type { Config, PlayerId, Point, TargetCommand } from './simulation/types.ts';

export class Input {
  private pending: (Point | undefined)[] = PLAYER_IDS.map(() => undefined);
  private queuedAt = PLAYER_IDS.map(() => 0);
  private activePointer: number | undefined;

  constructor(canvas: HTMLCanvasElement, config: () => Config, player: () => PlayerId, enabled: () => boolean) {
    const update = (event: PointerEvent) => {
      if (!enabled()) return;
      const rect = canvas.getBoundingClientRect();
      const { width, height } = config();
      const selected = player();
      this.pending[selected] = {
        x: Math.max(0, Math.min(width - 1, Math.floor((event.clientX - rect.left) / rect.width * width))),
        y: Math.max(0, Math.min(height - 1, Math.floor((event.clientY - rect.top) / rect.height * height))),
      };
      this.queuedAt[selected] = performance.now();
    };
    canvas.addEventListener('pointerdown', event => {
      if (this.activePointer !== undefined || !enabled() || event.button !== 0) return;
      this.activePointer = event.pointerId;
      canvas.setPointerCapture(event.pointerId);
      update(event);
    });
    canvas.addEventListener('pointermove', event => {
      if (this.activePointer === event.pointerId) update(event);
    });
    const end = (event: PointerEvent) => {
      if (this.activePointer === event.pointerId) this.activePointer = undefined;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('lostpointercapture', end);
  }

  consume(tick: number): { commands: TargetCommand[]; delay: number | undefined } {
    const commands: TargetCommand[] = [];
    let delay: number | undefined;
    for (const playerId of PLAYER_IDS) {
      const point = this.pending[playerId];
      if (!point) continue;
      commands.push({ tick, playerId, ...point });
      delay = Math.max(delay ?? 0, performance.now() - this.queuedAt[playerId]);
    }
    this.clear();
    return { commands, delay };
  }

  clear(): void { this.pending.fill(undefined); }
}
