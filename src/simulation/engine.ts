import { nextRandom, mix32 } from './random.ts';
import { ENGINE_VERSION, SNAPSHOT_VERSION, integer, validateConfig, validatePoint } from './types.ts';
import type { Config, PlayerId, Point, Snapshot, TargetCommand } from './types.ts';

// The first four directions are cardinal. The last four are diagonal.
const DX = [1, 0, -1, 0, 1, -1, -1, 1];
const DY = [0, 1, 0, -1, 1, 1, -1, -1];
const distance = (x: number, y: number, target: Point) => {
  const dx = x - target.x, dy = y - target.y;
  return dx * dx + dy * dy;
};

export class Simulation {
  readonly config: Readonly<Config>;
  readonly positions: Int32Array;
  readonly health: Uint16Array;
  readonly occupancy: Int32Array;
  readonly targets: [Point, Point];
  readonly counts: [number, number];
  readonly split: number;
  tick = 0;
  private randomState: number;
  private readonly proposals: Int32Array;
  private readonly winners: Int32Array;
  private readonly priorities: Uint32Array;
  private readonly incoming: Uint32Array;

  constructor(config: Config, snapshot?: Snapshot) {
    validateConfig(config);
    this.config = Object.freeze({ ...config });
    const { width, height, population, seed, health } = config;
    this.split = Math.ceil(population / 2);
    this.positions = new Int32Array(population).fill(-1);
    this.health = new Uint16Array(population);
    this.occupancy = new Int32Array(width * height).fill(-1);
    this.proposals = new Int32Array(population).fill(-1);
    this.winners = new Int32Array(width * height).fill(-1);
    this.priorities = new Uint32Array(population);
    this.incoming = new Uint32Array(population);
    this.randomState = seed || 0x6d2b79f5;
    this.targets = [{ x: Math.floor(width / 4), y: Math.floor(height / 2) },
      { x: width - 1 - Math.floor(width / 4), y: Math.floor(height / 2) }];
    this.counts = [0, 0];
    if (snapshot) {
      this.restore(snapshot);
    } else {
      for (let player = 0; player < 2; player++) {
        const start = player === 0 ? 0 : this.split;
        const count = player === 0 ? this.split : population - this.split;
        const halfWidth = Math.floor(width / 2);
        let blockWidth = 1;
        while (blockWidth < halfWidth && blockWidth * blockWidth < count) blockWidth++;
        blockWidth = Math.max(blockWidth, Math.ceil(count / height));
        const blockHeight = Math.ceil(count / blockWidth);
        const startX = Math.floor((halfWidth - blockWidth) / 2);
        const startY = Math.floor((height - blockHeight) / 2);
        for (let offset = 0; offset < count; offset++) {
          const x = startX + offset % blockWidth;
          const y = startY + Math.floor(offset / blockWidth);
          const cell = y * width + (player === 0 ? x : width - 1 - x);
          const id = start + offset;
          this.positions[id] = cell;
          this.occupancy[cell] = id;
          this.health[id] = health;
          this.counts[player]++;
        }
      }
    }
  }

  playerOf(id: number): PlayerId { return id < this.split ? 0 : 1; }

  step(commands: readonly TargetCommand[] = []): void {
    if (this.tick === 0xffffffff) throw new Error('Tick limit reached');
    const seen = [false, false];
    for (const command of commands) {
      integer(command.playerId, 0, 1, 'player');
      if (command.tick !== this.tick || seen[command.playerId]) throw new Error('Invalid or duplicate tick command');
      validatePoint(command, this.config);
      seen[command.playerId] = true;
    }
    for (const command of commands) this.targets[command.playerId] = { x: command.x, y: command.y };
    this.randomState = nextRandom(this.randomState);
    this.move(this.randomState);
    this.combat(this.randomState);
    this.tick++;
  }

  private move(salt: number): void {
    const { width, height, neighbors, lateral } = this.config;
    const { positions, occupancy, proposals, priorities, winners } = this;
    for (let id = 0; id < positions.length; id++) {
      const cell = positions[id];
      proposals[id] = -1;
      if (cell === -1) continue;
      const x = cell % width, y = Math.floor(cell / width);
      const target = this.targets[this.playerOf(id)];
      const current = distance(x, y, target);
      if (current === 0) continue;
      const priority = mix32(salt ^ id);
      priorities[id] = priority;
      let best = -1, bestScore = current + lateral + 1;
      const offset = priority % neighbors;
      for (let j = 0; j < neighbors; j++) {
        const d = (offset + j) % neighbors;
        const nx = x + DX[d], ny = y + DY[d];
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const next = ny * width + nx;
        if (occupancy[next] !== -1) continue;
        const score = distance(nx, ny, target);
        // Strict progress by default; optional lateral moves allow equal or +1 squared distance.
        if (score >= bestScore || (lateral === 0 && score >= current)) continue;
        best = next;
        bestScore = score;
      }
      if (best === -1) continue;
      proposals[id] = best;
      const rival = winners[best];
      if (rival === -1 || priority < priorities[rival] || (priority === priorities[rival] && id < rival)) {
        winners[best] = id;
      }
    }
    for (let id = 0; id < positions.length; id++) {
      const dest = proposals[id];
      if (dest !== -1 && winners[dest] === id) {
        occupancy[positions[id]] = -1;
        occupancy[dest] = id;
        positions[id] = dest;
        winners[dest] = -1;
      }
    }
    // Cells occupied at the start were never eligible; each destination had at most one winner.
  }

  private combat(salt: number): void {
    const { width, height, damage, regeneration, health: maxHealth } = this.config;
    if (damage === 0 && regeneration === 0) return;
    const { positions, health, occupancy, incoming } = this;
    for (let id = 0; id < positions.length; id++) {
      const cell = positions[id];
      if (cell === -1) continue;
      const x = cell % width, y = Math.floor(cell / width);
      const player = this.playerOf(id);
      const target = this.targets[player];
      const offset = mix32(salt ^ id ^ 0xa5a5a5a5) % 4;
      let enemy = -1, bestScore = Number.MAX_SAFE_INTEGER;
      for (let j = 0; j < 4; j++) {
        const d = (offset + j) % 4;
        const nx = x + DX[d], ny = y + DY[d];
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const other = occupancy[ny * width + nx];
        if (other === -1 || this.playerOf(other) === player) continue;
        const score = distance(nx, ny, target);
        if (score < bestScore) { enemy = other; bestScore = score; }
      }
      if (enemy !== -1) incoming[enemy] += damage;
    }
    for (let id = 0; id < positions.length; id++) {
      if (positions[id] === -1) continue;
      const remaining = health[id] - incoming[id];
      const receivedDamage = incoming[id] > 0;
      incoming[id] = 0;
      if (remaining <= 0) {
        occupancy[positions[id]] = -1;
        positions[id] = -1;
        health[id] = 0;
        this.counts[this.playerOf(id)]--;
      } else {
        health[id] = Math.min(maxHealth, remaining + (receivedDamage ? 0 : regeneration));
      }
    }
  }

  snapshot(): Snapshot {
    return { version: SNAPSHOT_VERSION, engineVersion: ENGINE_VERSION, config: { ...this.config },
      tick: this.tick, randomState: this.randomState, targets: this.targets.map(p => ({ ...p })) as [Point, Point],
      positions: Array.from(this.positions), health: Array.from(this.health) };
  }

  static fromSnapshot(snapshot: Snapshot): Simulation {
    if (snapshot.version !== SNAPSHOT_VERSION || snapshot.engineVersion !== ENGINE_VERSION) throw new Error('Unsupported snapshot version');
    return new Simulation(snapshot.config, snapshot);
  }

  private restore(snapshot: Snapshot): void {
    integer(snapshot.tick, 0, 0xffffffff, 'tick');
    integer(snapshot.randomState, 1, 0xffffffff, 'random state');
    if (snapshot.positions.length !== this.positions.length || snapshot.health.length !== this.health.length ||
        snapshot.targets.length !== 2) throw new Error('Invalid snapshot lengths');
    this.tick = snapshot.tick;
    this.randomState = snapshot.randomState;
    snapshot.targets.forEach((point, player) => { validatePoint(point, this.config); this.targets[player] = { ...point }; });
    for (let id = 0; id < this.positions.length; id++) {
      const cell = snapshot.positions[id], health = snapshot.health[id];
      integer(cell, -1, this.occupancy.length - 1, 'position');
      integer(health, 0, this.config.health, 'particle health');
      if ((cell === -1) !== (health === 0) || (cell !== -1 && this.occupancy[cell] !== -1)) throw new Error('Invalid particle occupancy');
      this.positions[id] = cell;
      this.health[id] = health;
      if (cell !== -1) { this.occupancy[cell] = id; this.counts[this.playerOf(id)]++; }
    }
  }

  hash(): string {
    let hash = 0x811c9dc5;
    const word = (value: number) => {
      for (let shift = 0; shift < 32; shift += 8) hash = Math.imul(hash ^ ((value >>> shift) & 255), 0x01000193);
    };
    const c = this.config;
    for (const value of [ENGINE_VERSION, SNAPSHOT_VERSION, c.width, c.height, c.population, c.seed, c.neighbors,
      c.lateral, c.health, c.damage, c.regeneration, this.tick, this.randomState,
      this.targets[0].x, this.targets[0].y, this.targets[1].x, this.targets[1].y]) word(value);
    for (let id = 0; id < this.positions.length; id++) { word(this.positions[id]); word(this.health[id]); }
    return (hash >>> 0).toString(16).padStart(8, '0');
  }
}
