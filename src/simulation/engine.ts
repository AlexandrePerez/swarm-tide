import { nextRandom, mix32 } from './random.ts';
import { ENGINE_VERSION, SNAPSHOT_VERSION, integer, validateConfig, validatePoint } from './types.ts';
import type { Config, LegacyConfig, VersionTwoConfig, PlayerId, Point, Snapshot, TargetCommand } from './types.ts';
import { createTerrain, nearestWalkable, buildDistanceField, clearLine } from './terrain.ts';

// The first four directions are cardinal. The last four are diagonal.
const DX = [1, 0, -1, 0, 1, -1, -1, 1];
const DY = [0, 1, 0, -1, 1, 1, -1, -1];
type AttackOffset = { dx: number; dy: number; distance: number };
// Preserve the version-one cardinal tie order. Larger radii extend it in a fixed order.
const ATTACK_OFFSETS: AttackOffset[][] = [[], DX.slice(0, 4).map((dx, i) => ({ dx, dy: DY[i], distance: 1 }))];
for (let radius = 2; radius <= 3; radius++) {
  const offsets = [...ATTACK_OFFSETS[radius - 1]];
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const squared = dx * dx + dy * dy;
      if (squared > (radius - 1) * (radius - 1) && squared <= radius * radius) {
        offsets.push({ dx, dy, distance: squared });
      }
    }
  }
  ATTACK_OFFSETS.push(offsets);
}
const distance = (x: number, y: number, target: Point) => {
  const dx = x - target.x, dy = y - target.y;
  return dx * dx + dy * dy;
};

export class Simulation {
  readonly engineVersion: number;
  readonly config: Readonly<Config>;
  readonly positions: Int32Array;
  readonly health: Uint32Array;
  readonly healthScale: number;
  readonly maxHealth: number;
  readonly occupancy: Int32Array;
  readonly terrain: Uint8Array;
  private readonly fields?: [Int32Array, Int32Array];
  private readonly navigationQueue?: Int32Array;
  readonly targets: [Point, Point];
  readonly counts: [number, number];
  readonly split: number;
  // Diagnostics for the last completed tick. Neither affects future simulation state.
  readonly engaged: [number, number] = [0, 0];
  readonly damageDealt: [number, number] = [0, 0];
  tick = 0;
  private randomState: number;
  private readonly proposals: Int32Array;
  private readonly winners: Int32Array;
  private readonly priorities: Uint32Array;
  private readonly incoming: Uint32Array;

  constructor(input: Config | VersionTwoConfig | LegacyConfig, snapshot?: Snapshot) {
    this.engineVersion = snapshot?.engineVersion ?? ENGINE_VERSION;
    if (![1, 2, ENGINE_VERSION].includes(this.engineVersion)) throw new Error('Unsupported engine version');
    if (snapshot && snapshot.version !== this.engineVersion) throw new Error('Unsupported snapshot version');
    const config: Config = { ...input, attackRange: 'attackRange' in input ? input.attackRange : 1,
      directional: 'directional' in input ? input.directional : false,
      map: 'map' in input ? input.map : 'empty' };
    validateConfig(config);
    if (this.engineVersion === 1 && (config.attackRange !== 1 || config.directional || config.lateral > 1)) {
      throw new Error('Version-one snapshots cannot use experimental rules');
    }
    if (snapshot?.engineVersion === 2 && (!('attackRange' in input) || !('directional' in input))) {
      throw new Error('Version-two snapshots require experimental rule fields');
    }
    if (this.engineVersion < 3 && config.map !== 'empty') throw new Error('Old snapshots require the empty map');
    if (snapshot?.engineVersion === 3 && !('map' in input)) throw new Error('Version-three snapshots require a map');
    this.healthScale = this.engineVersion === 1 ? 1 : 4;
    this.maxHealth = config.health * this.healthScale;
    this.config = Object.freeze({ ...config });
    const { width, height, population, seed } = config;
    this.split = Math.ceil(population / 2);
    this.positions = new Int32Array(population).fill(-1);
    this.health = new Uint32Array(population);
    this.occupancy = new Int32Array(width * height).fill(-1);
    this.terrain = createTerrain(config);
    if (config.map === 'obstacles') {
      this.fields = [new Int32Array(width * height), new Int32Array(width * height)];
      this.navigationQueue = new Int32Array(width * height);
    }
    this.proposals = new Int32Array(population).fill(-1);
    this.winners = new Int32Array(width * height).fill(-1);
    this.priorities = new Uint32Array(population);
    this.incoming = new Uint32Array(population);
    this.randomState = seed || 0x6d2b79f5;
    this.targets = [{ x: Math.floor(width / 4), y: Math.floor(height / 2) },
      { x: width - 1 - Math.floor(width / 4), y: Math.floor(height / 2) }];
    this.targets = this.targets.map(point => this.resolveTarget(point)) as [Point, Point];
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
        const place = (x: number, y: number) => {
          const cell = y * width + (player === 0 ? x : width - 1 - x);
          if (this.terrain[cell] || this.occupancy[cell] !== -1) return;
          const id = start + this.counts[player]++;
          this.positions[id] = cell;
          this.occupancy[cell] = id;
          this.health[id] = this.maxHealth;
        };
        for (let offset = 0; offset < count; offset++) {
          place(startX + offset % blockWidth, startY + Math.floor(offset / blockWidth));
        }
        // Preserve the usual centered spawn, filling any blocked slots symmetrically in the free half.
        for (let y = 0; y < height && this.counts[player] < count; y++) {
          for (let x = 0; x < halfWidth && this.counts[player] < count; x++) place(x, y);
        }
        if (this.counts[player] !== count) throw new Error('Too many particles for this map');
      }
    }
    this.refreshField(0);
    this.refreshField(1);
  }

  resolveTarget(point: Point): Point {
    return nearestWalkable(this.terrain, this.config.width, this.config.height, point);
  }

  canAttackFrom(x: number, y: number, nx: number, ny: number): boolean {
    return this.config.map === 'empty' || clearLine(this.terrain, this.config.width, x, y, nx, ny);
  }

  private refreshField(player: PlayerId): void {
    if (this.fields && this.navigationQueue) {
      buildDistanceField(this.terrain, this.config.width, this.config.height, this.targets[player],
        this.fields[player], this.navigationQueue);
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
    for (const command of commands) {
      const target = this.resolveTarget(command);
      const previous = this.targets[command.playerId];
      if (target.x === previous.x && target.y === previous.y) continue;
      this.targets[command.playerId] = target;
      this.refreshField(command.playerId);
    }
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
      const player = this.playerOf(id);
      const target = this.targets[player];
      const field = this.fields?.[player];
      const current = field ? field[cell] : distance(x, y, target);
      if (current <= 0) continue;
      const priority = mix32(salt ^ id);
      priorities[id] = priority;
      const allowance = field ? (lateral === 2 ? 1 : 0)
        : lateral === 2 ? Math.max(Math.abs(x - target.x), Math.abs(y - target.y)) : lateral;
      let best = -1, bestScore = current + allowance + 1, bestTie = Number.MAX_SAFE_INTEGER;
      const offset = priority % neighbors;
      for (let j = 0; j < neighbors; j++) {
        const d = (offset + j) % neighbors;
        const nx = x + DX[d], ny = y + DY[d];
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const next = ny * width + nx;
        if (occupancy[next] !== -1 || this.terrain[next]) continue;
        // A diagonal must have free terrain on both wings.
        if (field && d >= 4 && (this.terrain[y * width + nx] || this.terrain[ny * width + x])) continue;
        const score = field ? field[next] : distance(nx, ny, target);
        if (score < 0 || (lateral === 0 && score >= current)) continue;
        if (field) {
          const tie = distance(nx, ny, target);
          if (score >= current + allowance + 1 || score > bestScore || (score === bestScore && tie >= bestTie)) continue;
          bestTie = tie;
        } else if (score >= bestScore) continue;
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
    const { width, height, damage, regeneration, attackRange, directional } = this.config;
    const { healthScale, maxHealth, engaged, damageDealt } = this;
    engaged[0] = engaged[1] = damageDealt[0] = damageDealt[1] = 0;
    if (damage === 0 && regeneration === 0) return;
    const { positions, health, occupancy, incoming } = this;
    const offsets = ATTACK_OFFSETS[attackRange];
    const count = offsets.length;
    for (let id = 0; id < positions.length; id++) {
      const cell = positions[id];
      if (cell === -1) continue;
      const x = cell % width, y = Math.floor(cell / width);
      const player = this.playerOf(id);
      const target = this.targets[player];
      const offset = mix32(salt ^ id ^ 0xa5a5a5a5) % count;
      let enemy = -1, bestScore = Number.MAX_SAFE_INTEGER, bestWeight = 0, bestRange = Number.MAX_SAFE_INTEGER;
      for (let j = 0; j < count; j++) {
        const d = offsets[(offset + j) % count];
        const nx = x + d.dx, ny = y + d.dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const other = occupancy[ny * width + nx];
        if (other === -1 || this.playerOf(other) === player || !this.canAttackFrom(x, y, nx, ny)) continue;
        const weight = directional ? attackWeight(target.x - x, target.y - y, d.dx, d.dy) : healthScale;
        const score = distance(nx, ny, target);
        if (weight > bestWeight || (weight === bestWeight &&
          (d.distance < bestRange || (d.distance === bestRange && score < bestScore)))) {
          enemy = other; bestScore = score; bestWeight = weight; bestRange = d.distance;
        }
      }
      if (enemy !== -1 && damage > 0) {
        incoming[enemy] += damage * bestWeight;
        engaged[player]++;
      }
    }
    for (let id = 0; id < positions.length; id++) {
      if (positions[id] === -1) continue;
      const remaining = health[id] - incoming[id];
      const receivedDamage = incoming[id] > 0;
      if (receivedDamage) damageDealt[1 - this.playerOf(id)] += Math.min(health[id], incoming[id]);
      incoming[id] = 0;
      if (remaining <= 0) {
        occupancy[positions[id]] = -1;
        positions[id] = -1;
        health[id] = 0;
        this.counts[this.playerOf(id)]--;
      } else {
        health[id] = Math.min(maxHealth, remaining + (receivedDamage ? 0 : regeneration * healthScale));
      }
    }
  }

  snapshot(): Snapshot {
    const { map, ...versionTwoConfig } = this.config;
    const { attackRange, directional, ...legacyConfig } = versionTwoConfig;
    const config = this.engineVersion === 1 ? legacyConfig : this.engineVersion === 2 ? versionTwoConfig : { ...this.config };
    return { version: this.engineVersion === ENGINE_VERSION ? SNAPSHOT_VERSION : this.engineVersion, engineVersion: this.engineVersion, config,
      tick: this.tick, randomState: this.randomState, targets: this.targets.map(p => ({ ...p })) as [Point, Point],
      positions: Array.from(this.positions), health: Array.from(this.health) };
  }

  static fromSnapshot(snapshot: Snapshot): Simulation {
    if (![1, 2, ENGINE_VERSION].includes(snapshot.engineVersion) ||
      snapshot.version !== snapshot.engineVersion) throw new Error('Unsupported snapshot version');
    return new Simulation(snapshot.config, snapshot);
  }

  private restore(snapshot: Snapshot): void {
    integer(snapshot.tick, 0, 0xffffffff, 'tick');
    integer(snapshot.randomState, 1, 0xffffffff, 'random state');
    if (snapshot.positions.length !== this.positions.length || snapshot.health.length !== this.health.length ||
        snapshot.targets.length !== 2) throw new Error('Invalid snapshot lengths');
    this.tick = snapshot.tick;
    this.randomState = snapshot.randomState;
    snapshot.targets.forEach((point, player) => {
      validatePoint(point, this.config);
      if (this.terrain[point.y * this.config.width + point.x]) throw new Error('Snapshot target is inside a wall');
      this.targets[player] = { ...point };
    });
    for (let id = 0; id < this.positions.length; id++) {
      const cell = snapshot.positions[id], health = snapshot.health[id];
      integer(cell, -1, this.occupancy.length - 1, 'position');
      integer(health, 0, this.maxHealth, 'particle health');
      if ((cell === -1) !== (health === 0) || (cell !== -1 && (this.occupancy[cell] !== -1 || this.terrain[cell]))) throw new Error('Invalid particle occupancy');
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
    const ruleFields = this.engineVersion === 1 ? [] : [c.attackRange, Number(c.directional)];
    if (this.engineVersion >= 3) ruleFields.push(Number(c.map === 'obstacles'));
    for (const value of [this.engineVersion, this.engineVersion === ENGINE_VERSION ? SNAPSHOT_VERSION : this.engineVersion, c.width, c.height, c.population, c.seed, c.neighbors,
      c.lateral, c.health, c.damage, c.regeneration, ...ruleFields, this.tick, this.randomState,
      this.targets[0].x, this.targets[0].y, this.targets[1].x, this.targets[1].y]) word(value);
    for (let id = 0; id < this.positions.length; id++) { word(this.positions[id]); word(this.health[id]); }
    return (hash >>> 0).toString(16).padStart(8, '0');
  }
}

/** Quarter-health units. A fighter at its own target has no preferred direction. */
export function attackWeight(tx: number, ty: number, dx: number, dy: number): number {
  if (tx === 0 && ty === 0) return 4;
  const dot = tx * dx + ty * dy;
  const cross = Math.abs(tx * dy - ty * dx);
  if (dot > 0 && dot >= cross) return 4;
  if (dot >= -cross) return 2;
  return 1;
}
