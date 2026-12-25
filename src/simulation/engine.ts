import { nextRandom, mix32 } from './random.ts';
import { ENGINE_VERSION, SNAPSHOT_VERSION, SUPPORTED_ENGINE_VERSIONS, PLAYER_IDS, integer, validateConfig, validatePoint } from './types.ts';
import type { Config, LegacyConfig, VersionSixConfig, VersionFiveConfig, VersionFourConfig, VersionTwoConfig, VersionThreeConfig, PlayerId, Point, Snapshot, TargetCommand } from './types.ts';
import { createTerrain, nearestWalkable, buildDistanceField, clearLine } from './terrain.ts';
import { createControlPoints, samplePresence, advanceCapture, restoreControlPoint } from './control.ts';
import type { ControlPoint } from './control.ts';
import { parseMap, scaleZone, spawnCells, zoneCenter } from './custom-map.ts';

// The first four directions are cardinal. The last four are diagonal.
const DX = [1, 0, -1, 0, 1, -1, -1, 1];
const DY = [0, 1, 0, -1, 1, 1, -1, -1];
type AttackOffset = { dx: number; dy: number; distance: number };
// An attack reaches at most one neighboring tile, including diagonals.
const COMBAT_TILE_SHIFT = 3;
const COMBAT_TILE_SIZE = 1 << COMBAT_TILE_SHIFT;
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
  private readonly fields?: Int32Array[];
  private readonly navigationQueue?: Int32Array;
  readonly targets: Point[];
  readonly counts: number[];
  readonly players: readonly PlayerId[];
  private readonly offsets: number[];
  readonly split: number;
  readonly controlPoints: ControlPoint[];
  private readonly nextFree: number[];
  // Diagnostics for the last completed tick. Neither affects future simulation state.
  readonly engaged: number[];
  readonly damageDealt: number[];
  readonly damageReceived: number[];
  private readonly incomingByPlayer?: Uint32Array[];
  tick = 0;
  private randomState: number;
  private readonly proposals: Int32Array;
  private readonly winners: Int32Array;
  private readonly priorities: Uint32Array;
  private readonly incoming: Uint32Array;
  private readonly pressureCache?: Uint8Array[];
  private readonly pressureDelta?: Int16Array;
  private readonly nearWalls?: Uint8Array;
  private readonly combatTileStride: number;
  private readonly combatTiles: Uint8Array;
  private readonly nearbyCombatTeams: Uint8Array;

  constructor(input: Config | VersionSixConfig | VersionFiveConfig | VersionFourConfig | VersionThreeConfig | VersionTwoConfig | LegacyConfig, snapshot?: Snapshot) {
    this.engineVersion = snapshot?.engineVersion ?? ENGINE_VERSION;
    if (!SUPPORTED_ENGINE_VERSIONS.includes(this.engineVersion)) throw new Error('Unsupported engine version');
    if (snapshot && snapshot.version !== this.engineVersion) throw new Error('Unsupported snapshot version');
    const config: Config = { ...input, playerCount: 'playerCount' in input ? input.playerCount : 2, attackRange: 'attackRange' in input ? input.attackRange : 1,
      directional: 'directional' in input ? input.directional : false,
      flankVulnerability: 'flankVulnerability' in input ? input.flankVulnerability : false,
      overflow: 'overflow' in input ? input.overflow : 0,
      map: 'map' in input ? input.map : 'empty',
      controlPoints: 'controlPoints' in input ? input.controlPoints : false,
      populationCap: 'populationCap' in input ? input.populationCap : input.population,
      captureTicks: 'captureTicks' in input ? input.captureTicks : 180,
      productionRate: 'productionRate' in input ? input.productionRate : 120 };
    if (config.map === 'custom') {
      if (this.engineVersion < 8) throw new Error('Custom maps require engine version 8');
      config.customMap = parseMap(config.customMap);
    }
    validateConfig(config);
    if (this.engineVersion < 7 && config.flankVulnerability) throw new Error('Old snapshots cannot use flank vulnerability');
    if (snapshot && this.engineVersion >= 7 && !('flankVulnerability' in input)) throw new Error('Version-seven snapshots require flank vulnerability');
    if (this.engineVersion < 6 && config.overflow !== 0) throw new Error('Old snapshots cannot use overflow');
    if (snapshot && this.engineVersion >= 6 && !('overflow' in input)) throw new Error('Version-six snapshots require overflow');
    if (this.engineVersion < 5 && config.playerCount !== 2) throw new Error('Old snapshots require two players');
    if (snapshot && this.engineVersion >= 5 && !('playerCount' in input)) throw new Error('Version-five snapshots require player count');
    if (this.engineVersion === 1 && (config.attackRange !== 1 || config.directional || config.lateral > 1)) {
      throw new Error('Version-one snapshots cannot use experimental rules');
    }
    if (snapshot?.engineVersion === 2 && (!('attackRange' in input) || !('directional' in input))) {
      throw new Error('Version-two snapshots require experimental rule fields');
    }
    if (this.engineVersion < 3 && config.map !== 'empty') throw new Error('Old snapshots require the empty map');
    if (snapshot?.engineVersion === 3 && !('map' in input)) throw new Error('Version-three snapshots require a map');
    if (this.engineVersion < 4 && config.controlPoints) throw new Error('Old snapshots cannot use control points');
    if (snapshot && this.engineVersion >= 4 && (!('controlPoints' in input) || !('populationCap' in input) ||
      !('captureTicks' in input) || !('productionRate' in input) || !Array.isArray(snapshot.controlPoints))) {
      throw new Error('Version-four snapshots require control point rules and state');
    }
    this.healthScale = this.engineVersion === 1 ? 1 : 4;
    this.maxHealth = config.health * this.healthScale;
    this.config = Object.freeze({ ...config });
    const { width, height, population, seed } = config;
    this.players = PLAYER_IDS.slice(0, config.playerCount);
    const initialCounts = this.players.map(player => Math.floor(population / config.playerCount) + Number(player < population % config.playerCount));
    this.offsets = [0];
    for (const count of initialCounts) this.offsets.push(this.offsets[this.offsets.length - 1] + (config.controlPoints ? config.populationCap : count));
    this.split = this.offsets[1];
    // Reserved ID ranges allow production; the live population cap is shared by all players.
    const slots = this.offsets[this.offsets.length - 1];
    this.counts = this.players.map(() => 0);
    this.engaged = this.players.map(() => 0);
    this.damageDealt = this.players.map(() => 0);
    this.damageReceived = this.players.map(() => 0);
    this.nextFree = this.offsets.slice(0, config.playerCount);
    if (config.playerCount === 4) this.incomingByPlayer = this.players.map(() => new Uint32Array(slots));
    this.positions = new Int32Array(slots).fill(-1);
    this.health = new Uint32Array(slots);
    this.occupancy = new Int32Array(width * height).fill(-1);
    this.terrain = createTerrain(config);
    if (config.overflow > 0) {
      this.pressureCache = this.players.map(() => new Uint8Array(width * height));
      this.pressureDelta = new Int16Array((width + 1) * (height + 1));
      if (config.map !== 'empty') {
        this.nearWalls = new Uint8Array(width * height);
        for (let cell = 0; cell < this.terrain.length; cell++) {
          if (!this.terrain[cell]) continue;
          const x = cell % width, y = Math.floor(cell / width);
          for (let ny = Math.max(0, y - 2); ny <= Math.min(height - 1, y + 2); ny++) {
            for (let nx = Math.max(0, x - 2); nx <= Math.min(width - 1, x + 2); nx++) {
              this.nearWalls[ny * width + nx] = 1;
            }
          }
        }
      }
    }
    this.controlPoints = createControlPoints(config, this.terrain);
    if (config.map !== 'empty') {
      this.fields = this.players.map(() => new Int32Array(width * height));
      this.navigationQueue = new Int32Array(width * height);
    }
    this.proposals = new Int32Array(slots).fill(-1);
    this.winners = new Int32Array(width * height).fill(-1);
    this.priorities = new Uint32Array(slots);
    this.incoming = new Uint32Array(slots);
    this.combatTileStride = Math.ceil(width / COMBAT_TILE_SIZE) + 2;
    const paddedTileCount = this.combatTileStride * (Math.ceil(height / COMBAT_TILE_SIZE) + 2);
    this.combatTiles = new Uint8Array(paddedTileCount);
    this.nearbyCombatTeams = new Uint8Array(paddedTileCount);
    this.randomState = seed || 0x6d2b79f5;
    const customMap = config.customMap;
    const zones = customMap ? customMap.spawns.map(zone => scaleZone(zone!, customMap.size)) : undefined;
    this.targets = this.players.map(player => {
      if (zones) return zoneCenter(zones[player]);
      const x = player % 2 === 0 ? Math.floor(width / 4) : width - 1 - Math.floor(width / 4);
      const top = config.playerCount === 2 ? Math.floor(height / 2) : Math.floor(height / 4);
      const y = player < 2 ? top : height - 1 - top;
      return this.resolveTarget({ x, y });
    });
    if (snapshot) {
      this.restore(snapshot);
    } else {
      for (const player of this.players) {
        const start = this.playerStart(player), count = initialCounts[player];
        if (zones) {
          const positions = spawnCells(zones[player], width, count);
          positions.forEach((cell, offset) => {
            const id = start + offset;
            this.positions[id] = cell;
            this.occupancy[cell] = id;
            this.health[id] = this.maxHealth;
          });
          this.counts[player] = positions.length;
          continue;
        }
        const halfWidth = Math.floor(width / 2);
        const areaHeight = config.playerCount === 4 ? Math.floor(height / 2) : height;
        let blockWidth = 1;
        while (blockWidth < halfWidth && blockWidth * blockWidth < count) blockWidth++;
        blockWidth = Math.max(blockWidth, Math.ceil(count / areaHeight));
        const blockHeight = Math.ceil(count / blockWidth);
        if (blockWidth > halfWidth || blockHeight > areaHeight) throw new Error('Too many particles for this spawn region');
        const startX = Math.floor((halfWidth - blockWidth) / 2);
        const startY = Math.floor((areaHeight - blockHeight) / 2);
        const place = (x: number, y: number) => {
          const cell = (player < 2 ? y : height - 1 - y) * width + (player % 2 === 0 ? x : width - 1 - x);
          if (this.terrain[cell] || this.occupancy[cell] !== -1) return;
          const id = start + this.counts[player]++;
          this.positions[id] = cell;
          this.occupancy[cell] = id;
          this.health[id] = this.maxHealth;
        };
        for (let offset = 0; offset < count; offset++) {
          place(startX + offset % blockWidth, startY + Math.floor(offset / blockWidth));
        }
        for (let y = 0; y < areaHeight && this.counts[player] < count; y++) {
          for (let x = 0; x < halfWidth && this.counts[player] < count; x++) place(x, y);
        }
        if (this.counts[player] !== count) throw new Error('Too many particles for this map');
      }
    }
    for (const player of this.players) {
      this.advanceFree(player);
      this.refreshField(player);
    }
    for (const point of this.controlPoints) samplePresence(point, this.occupancy, id => this.playerOf(id));
  }

  playerStart(player: PlayerId): number { return this.offsets[player]; }
  playerEnd(player: PlayerId): number { return this.offsets[player + 1]; }
  get population(): number { return this.counts.reduce((sum, count) => sum + count, 0); }
  get alivePlayers(): PlayerId[] { return this.players.filter(player => this.counts[player] > 0); }
  get finished(): boolean { return this.alivePlayers.length <= 1; }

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

  playerOf(id: number): PlayerId {
    if (id < this.split) return 0;
    if (this.config.playerCount === 2 || id < this.offsets[2]) return 1;
    return id < this.offsets[3] ? 2 : 3;
  }

  step(commands: readonly TargetCommand[] = []): void {
    if (this.tick === 0xffffffff) throw new Error('Tick limit reached');
    const seen = this.players.map(() => false);
    for (const command of commands) {
      integer(command.playerId, 0, this.config.playerCount - 1, 'player');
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
    if (this.controlPoints.length) {
      if (this.engineVersion >= 5) {
        for (const point of this.controlPoints) {
          if (point.owner !== -1 && !this.counts[point.owner]) {
            point.owner = -1; point.credit = 0;
          }
          if (point.challenger !== -1 && !this.counts[point.challenger]) {
            point.challenger = -1; point.progress = 0;
          }
        }
      }
      if (!this.finished) this.updateControlPoints();
    }
    this.tick++;
  }

  /** Reconstruct the allied 5-by-5 neighborhood counts with a rectangular difference grid. */
  private buildPressure(): void {
    const { width, height } = this.config;
    const stride = width + 1;
    const delta = this.pressureDelta!;
    for (const player of this.players) {
      if (!this.counts[player]) continue;
      const cache = this.pressureCache![player];
      delta.fill(0);
      cache.fill(0);
      let minX = width, minY = height, maxX = 0, maxY = 0;
      for (let id = this.playerStart(player), end = this.playerEnd(player); id < end; id++) {
        const cell = this.positions[id];
        if (cell < 0) continue;
        const x = cell % width, y = Math.floor(cell / width);
        const left = Math.max(0, x - 2), right = Math.min(width, x + 3);
        const topY = Math.max(0, y - 2), bottomY = Math.min(height, y + 3);
        const top = topY * stride, bottom = bottomY * stride;
        delta[top + left]++; delta[top + right]--;
        delta[bottom + left]--; delta[bottom + right]++;
        if (left < minX) minX = left;
        if (right > maxX) maxX = right;
        if (topY < minY) minY = topY;
        if (bottomY > maxY) maxY = bottomY;
      }
      for (let y = minY; y < maxY; y++) {
        const row = y * width, deltaRow = y * stride;
        let horizontal = 0;
        for (let x = minX; x < maxX; x++) {
          horizontal += delta[deltaRow + x];
          cache[row + x] = horizontal + (y === minY ? 0 : cache[row + x - width]);
        }
      }
    }
  }

  /** Near walls, correct the rectangular count once using visible allied neighbors. */
  private pressureAt(cell: number, player: PlayerId): number {
    const cache = this.pressureCache![player];
    const cached = cache[cell];
    if (!this.nearWalls?.[cell]) return cached;
    if (cached >= 128) return cached - 128;
    const { width, height } = this.config;
    const x = cell % width, y = Math.floor(cell / width);
    const start = this.playerStart(player), end = this.playerEnd(player);
    let count = 0;
    const minX = Math.max(0, x - 2), maxX = Math.min(width - 1, x + 2);
    for (let ny = Math.max(0, y - 2); ny <= Math.min(height - 1, y + 2); ny++) {
      const row = ny * width;
      for (let nx = minX; nx <= maxX; nx++) {
        const id = this.occupancy[row + nx];
        if (id >= start && id < end && clearLine(this.terrain, width, x, y, nx, ny)) count++;
      }
    }
    cache[cell] = count + 128;
    return count;
  }

  private move(salt: number): void {
    const { width, height, neighbors, lateral, overflow } = this.config;
    const { positions, occupancy, proposals, priorities, winners } = this;
    if (this.pressureCache) this.buildPressure();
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
      let pressure = -1, bestDistance = Number.MAX_SAFE_INTEGER;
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
        if (score < 0) continue;
        if (overflow > 0) {
          if (pressure < 0) {
            pressure = this.pressureAt(cell, player);
            if (pressure >= 6) bestScore = Number.MAX_SAFE_INTEGER;
          }
          if (pressure >= 6) {
            const release = pressure - this.pressureAt(next, player);
            // Eight cost units approximate one axial step on either type of map.
            const travel = field ? 8 * (score - current)
              : Math.trunc(8 * (score - current) / (2 * Math.max(Math.abs(x - target.x), Math.abs(y - target.y)) + 1));
            const cost = travel - overflow * release;
            const usualMove = score <= current + allowance && (lateral !== 0 || score < current);
            if (!usualMove && (release <= 0 || cost >= 0)) continue;
            const tie = distance(nx, ny, target);
            if (cost > bestScore || (cost === bestScore && (score > bestTie || (score === bestTie && tie >= bestDistance)))) continue;
            best = next; bestScore = cost; bestTie = score; bestDistance = tie;
            continue;
          }
        }
        if (lateral === 0 && score >= current) continue;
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

  /** Reject tiles without potential targets before checking exact range and wall visibility. */
  private prepareCombatTiles(): void {
    const { width } = this.config;
    const { combatTiles: tiles, nearbyCombatTeams: nearby, combatTileStride: stride, positions } = this;
    tiles.fill(0);
    for (const player of this.players) {
      const team = 1 << player;
      for (let id = this.playerStart(player), end = this.playerEnd(player); id < end; id++) {
        const cell = positions[id];
        if (cell < 0) continue;
        const row = (Math.floor(cell / width) >> COMBAT_TILE_SHIFT) + 1;
        const column = ((cell % width) >> COMBAT_TILE_SHIFT) + 1;
        tiles[row * stride + column] |= team;
      }
    }
    // Padded rows and columns let the same neighborhood query work at the map edges.
    for (let row = stride; row < tiles.length - stride; row += stride) {
      for (let i = row + 1; i < row + stride - 1; i++) {
        nearby[i] = tiles[i - stride - 1] | tiles[i - stride] | tiles[i - stride + 1] |
          tiles[i - 1] | tiles[i] | tiles[i + 1] |
          tiles[i + stride - 1] | tiles[i + stride] | tiles[i + stride + 1];
      }
    }
  }

  private combat(salt: number): void {
    const { width, height, damage, regeneration, attackRange, directional, flankVulnerability } = this.config;
    const { healthScale, maxHealth, engaged, damageDealt } = this;
    engaged.fill(0); damageDealt.fill(0); this.damageReceived.fill(0);
    if (damage === 0 && regeneration === 0) return;
    const { positions, health, occupancy, incoming } = this;
    const offsets = ATTACK_OFFSETS[attackRange];
    const count = offsets.length;
    this.prepareCombatTiles();
    for (let id = 0; id < positions.length; id++) {
      const cell = positions[id];
      if (cell === -1) continue;
      const x = cell % width, y = Math.floor(cell / width);
      const player = this.playerOf(id);
      const tile = ((y >> COMBAT_TILE_SHIFT) + 1) * this.combatTileStride + (x >> COMBAT_TILE_SHIFT) + 1;
      if ((this.nearbyCombatTeams[tile] & ~(1 << player)) === 0) continue;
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
        let force = damage * bestWeight;
        if (flankVulnerability) {
          const victimCell = positions[enemy];
          const vx = victimCell % width, vy = Math.floor(victimCell / width);
          const victimTarget = this.targets[this.playerOf(enemy)];
          const vulnerability = flankDamageWeight(victimTarget.x - vx, victimTarget.y - vy, x - vx, y - vy);
          force = Math.floor(force * vulnerability / 4);
        }
        incoming[enemy] += force;
        if (this.incomingByPlayer) this.incomingByPlayer[player][enemy] += force;
        engaged[player]++;
      }
    }
    for (let id = 0; id < positions.length; id++) {
      if (positions[id] === -1) continue;
      const remaining = health[id] - incoming[id];
      const receivedDamage = incoming[id] > 0;
      if (receivedDamage) {
        const victim = this.playerOf(id), actual = Math.min(health[id], incoming[id]);
        this.damageReceived[victim] += actual;
        if (this.incomingByPlayer) {
          // Allocate actual health removed proportionally, with cumulative integer rounding in player order.
          let cumulative = 0, credited = 0;
          for (const player of this.players) {
            cumulative += this.incomingByPlayer[player][id];
            this.incomingByPlayer[player][id] = 0;
            const share = Math.floor(actual * cumulative / incoming[id]);
            damageDealt[player] += share - credited;
            credited = share;
          }
        } else damageDealt[1 - victim] += actual;
      }
      incoming[id] = 0;
      if (remaining <= 0) {
        occupancy[positions[id]] = -1;
        positions[id] = -1;
        health[id] = 0;
        const player = this.playerOf(id);
        this.counts[player]--;
        if (this.config.controlPoints) this.nextFree[player] = Math.min(this.nextFree[player], id);
      } else {
        health[id] = Math.min(maxHealth, remaining + (receivedDamage ? 0 : regeneration * healthScale));
      }
    }
  }

  private advanceFree(player: PlayerId): void {
    const end = this.playerEnd(player);
    while (this.nextFree[player] < end && this.positions[this.nextFree[player]] !== -1) this.nextFree[player]++;
  }

  private spawnParticle(player: PlayerId, cell: number): boolean {
    if (this.occupancy[cell] !== -1 || this.terrain[cell] || this.population >= this.config.populationCap) return false;
    const id = this.nextFree[player];
    const end = this.playerEnd(player);
    if (id >= end) return false;
    this.positions[id] = cell;
    this.occupancy[cell] = id;
    this.health[id] = this.maxHealth;
    this.counts[player]++;
    this.advanceFree(player);
    return true;
  }

  private updateControlPoints(): void {
    const points = this.controlPoints;
    for (const point of points) {
      samplePresence(point, this.occupancy, id => this.playerOf(id));
      advanceCapture(point, this.config.captureTicks);
    }
    // Rotate production priority whenever the global cap leaves too few slots for every point.
    for (let i = 0; i < points.length; i++) {
      const point = points[(this.tick + i) % points.length];
      if (point.owner === -1 || point.presence.some((count, player) => player !== point.owner && count > 0)) continue;
      point.credit += this.config.productionRate;
      let remaining = Math.floor(point.credit / 60);
      point.credit %= 60;
      for (const cell of point.cells) {
        if (remaining === 0 || this.population >= this.config.populationCap) break;
        if (this.spawnParticle(point.owner, cell)) remaining--;
      }
    }
  }

  snapshot(): Snapshot {
    const { customMap, ...versionSevenConfig } = this.config;
    const { flankVulnerability, ...versionSixConfig } = versionSevenConfig;
    const { overflow, ...versionFiveConfig } = versionSixConfig;
    const { playerCount, ...versionFourConfig } = versionFiveConfig;
    const { controlPoints, populationCap, captureTicks, productionRate, ...versionThreeConfig } = versionFourConfig;
    const { map, ...versionTwoConfig } = versionThreeConfig;
    const { attackRange, directional, ...legacyConfig } = versionTwoConfig;
    const config = this.engineVersion === 1 ? legacyConfig : this.engineVersion === 2 ? versionTwoConfig
      : this.engineVersion === 3 ? versionThreeConfig : this.engineVersion === 4 ? versionFourConfig
      : this.engineVersion === 5 ? versionFiveConfig : this.engineVersion === 6 ? versionSixConfig
        : this.engineVersion === 7 ? versionSevenConfig : { ...versionSevenConfig, ...(customMap ? { customMap } : {}) };
    const points = this.engineVersion >= 4 ? { controlPoints: this.controlPoints.map(({ owner, challenger, progress, credit }) =>
      ({ owner, challenger, progress, credit })) } : {};
    return { version: this.engineVersion === ENGINE_VERSION ? SNAPSHOT_VERSION : this.engineVersion, engineVersion: this.engineVersion, config,
      tick: this.tick, randomState: this.randomState, targets: this.targets.map(p => ({ ...p })),
      positions: Array.from(this.positions), health: Array.from(this.health), ...points };
  }

  static fromSnapshot(snapshot: Snapshot): Simulation {
    if (!SUPPORTED_ENGINE_VERSIONS.includes(snapshot.engineVersion) ||
      snapshot.version !== snapshot.engineVersion) throw new Error('Unsupported snapshot version');
    return new Simulation(snapshot.config, snapshot);
  }

  private restore(snapshot: Snapshot): void {
    integer(snapshot.tick, 0, 0xffffffff, 'tick');
    integer(snapshot.randomState, 1, 0xffffffff, 'random state');
    if (snapshot.positions.length !== this.positions.length || snapshot.health.length !== this.health.length ||
        snapshot.targets.length !== this.config.playerCount) throw new Error('Invalid snapshot lengths');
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
    if (this.config.controlPoints && this.population > this.config.populationCap) throw new Error('Population cap exceeded');
    if (this.engineVersion >= 4) {
      if (snapshot.controlPoints?.length !== this.controlPoints.length) throw new Error('Invalid control point snapshot length');
      for (let i = 0; i < this.controlPoints.length; i++) restoreControlPoint(this.controlPoints[i], snapshot.controlPoints[i], this.config.captureTicks, this.config.playerCount);
    }
  }

  hash(): string {
    let hash = 0x811c9dc5;
    const word = (value: number) => {
      for (let shift = 0; shift < 32; shift += 8) hash = Math.imul(hash ^ ((value >>> shift) & 255), 0x01000193);
    };
    const c = this.config;
    const ruleFields = this.engineVersion === 1 ? [] : [c.attackRange, Number(c.directional)];
    if (this.engineVersion >= 3) ruleFields.push(c.map === 'custom' ? 2 : Number(c.map === 'obstacles'));
    if (this.engineVersion >= 4) ruleFields.push(Number(c.controlPoints), c.populationCap, c.captureTicks, c.productionRate);
    if (this.engineVersion >= 5) ruleFields.push(c.playerCount);
    if (this.engineVersion >= 6) ruleFields.push(c.overflow);
    if (this.engineVersion >= 7) ruleFields.push(Number(c.flankVulnerability));
    if (c.customMap) {
      const map = c.customMap;
      ruleFields.push(map.version, map.walls.length, ...map.walls, map.spawns.length);
      for (const zone of map.spawns) ruleFields.push(zone!.x, zone!.y, zone!.width, zone!.height);
      ruleFields.push(map.points.length);
      for (const point of map.points) ruleFields.push(point.x, point.y);
    }
    for (const value of [this.engineVersion, this.engineVersion === ENGINE_VERSION ? SNAPSHOT_VERSION : this.engineVersion, c.width, c.height, c.population, c.seed, c.neighbors,
      c.lateral, c.health, c.damage, c.regeneration, ...ruleFields, this.tick, this.randomState,
      ...this.targets.flatMap(target => [target.x, target.y])]) word(value);
    for (let id = 0; id < this.positions.length; id++) { word(this.positions[id]); word(this.health[id]); }
    for (const point of this.controlPoints) {
      word(point.owner); word(point.challenger); word(point.progress); word(point.credit);
    }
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

/** Incoming damage multiplier in quarters, using the defender's target-relative facing. */
export function flankDamageWeight(tx: number, ty: number, dx: number, dy: number): number {
  const facing = attackWeight(tx, ty, dx, dy);
  return facing === 4 ? 4 : facing === 2 ? 6 : 8;
}
