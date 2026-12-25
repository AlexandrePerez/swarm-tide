import type { Simulation } from './simulation/engine.ts';

import { SWARM_COLORS, SWARM_RGB } from './palette.ts';

export class Renderer {
  private readonly pixels: HTMLCanvasElement;
  private readonly pixelContext: CanvasRenderingContext2D;
  private readonly context: CanvasRenderingContext2D;
  private image: ImageData | undefined;
  private lastSimulation?: Simulation;
  private lastTick = -1;
  private lastPixelRatio = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.context = canvas.getContext('2d', { alpha: false })!;
    this.pixels = document.createElement('canvas');
    this.pixelContext = this.pixels.getContext('2d', { alpha: false })!;
  }

  render(sim: Simulation): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const displayWidth = Math.max(1, Math.round(rect.width * dpr));
    const displayHeight = Math.max(1, Math.round(rect.height * dpr));
    const resized = this.canvas.width !== displayWidth || this.canvas.height !== displayHeight;
    if (!resized && this.lastSimulation === sim && this.lastTick === sim.tick && this.lastPixelRatio === dpr) return;
    const { width, height } = sim.config;
    const maxHealth = sim.maxHealth;
    if (!this.image || this.image.width !== width || this.image.height !== height) {
      this.pixels.width = width;
      this.pixels.height = height;
      this.image = this.pixelContext.createImageData(width, height);
    }
    const image = this.image;
    const data = image.data;
    // Uint8ClampedArray writes are independent of machine endianness.
    for (let cell = 0, index = 0; cell < sim.occupancy.length; cell++, index += 4) {
      const id = sim.occupancy[cell];
      if (sim.terrain[cell]) {
        const boundary = cell % width === 0 || cell % width === width - 1 || cell < width || cell >= width * (height - 1) ||
          !sim.terrain[cell - 1] || !sim.terrain[cell + 1] || !sim.terrain[cell - width] || !sim.terrain[cell + width];
        data[index] = boundary ? 102 : 48; data[index + 1] = boundary ? 131 : 67; data[index + 2] = boundary ? 151 : 81;
      } else if (id === -1) {
        data[index] = 9; data[index + 1] = 19; data[index + 2] = 29;
      } else {
        const color = SWARM_RGB[sim.playerOf(id)];
        const brightness = 0.48 + 0.52 * sim.health[id] / maxHealth;
        data[index] = color[0] * brightness;
        data[index + 1] = color[1] * brightness;
        data[index + 2] = color[2] * brightness;
      }
      data[index + 3] = 255;
    }
    this.pixelContext.putImageData(image, 0, 0);
    if (resized) {
      this.canvas.width = displayWidth;
      this.canvas.height = displayHeight;
    }
    const ctx = this.context;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.pixels, 0, 0, displayWidth, displayHeight);
    for (const point of sim.controlPoints) {
      const x = (point.centerX2 / 2 + 0.5) * displayWidth / width;
      const y = (point.centerY2 / 2 + 0.5) * displayHeight / height;
      const rx = point.radius * displayWidth / width, ry = point.radius * displayHeight / height;
      const color = point.owner === -1 ? '#b7c8d3' : SWARM_COLORS[point.owner];
      const contested = point.presence.filter(count => count > 0).length > 1;
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI);
      ctx.fillStyle = '#09131d30';
      ctx.fill();
      ctx.strokeStyle = '#09131d';
      ctx.lineWidth = 4 * dpr;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2 * dpr;
      if (contested) ctx.setLineDash([4 * dpr, 3 * dpr]);
      ctx.stroke();
      ctx.setLineDash([]);
      if (point.progress > 0 && point.challenger !== -1) {
        ctx.beginPath();
        ctx.ellipse(x, y, rx + 3 * dpr, ry + 3 * dpr, 0, -Math.PI / 2,
          -Math.PI / 2 + 2 * Math.PI * point.progress / sim.config.captureTicks);
        ctx.strokeStyle = SWARM_COLORS[point.challenger];
        ctx.lineWidth = 3 * dpr;
        ctx.stroke();
      }
      ctx.fillStyle = color;
      ctx.strokeStyle = '#09131d';
      ctx.lineWidth = 2 * dpr;
      ctx.beginPath();
      ctx.arc(x, y, 3 * dpr, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    sim.targets.forEach((point, player) => {
      if (!sim.counts[player]) return;
      const x = (point.x + 0.5) * displayWidth / width;
      const y = (point.y + 0.5) * displayHeight / height;
      const radius = 8 * dpr;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, 2 * Math.PI);
      ctx.moveTo(x - radius - 4 * dpr, y);
      ctx.lineTo(x + radius + 4 * dpr, y);
      ctx.moveTo(x, y - radius - 4 * dpr);
      ctx.lineTo(x, y + radius + 4 * dpr);
      ctx.strokeStyle = '#09131d';
      ctx.lineWidth = 4 * dpr;
      ctx.stroke();
      ctx.strokeStyle = SWARM_COLORS[player];
      ctx.lineWidth = 1.5 * dpr;
      ctx.stroke();
    });
    this.lastSimulation = sim;
    this.lastTick = sim.tick;
    this.lastPixelRatio = dpr;
  }
}
