import { attackWeight } from './simulation/engine.ts';
import type { Simulation } from './simulation/engine.ts';
import type { Config, PlayerId, Point, TargetCommand } from './simulation/types.ts';

/** Repeated, tick-indexed waypoints used by the experimental opponent. */
export function scriptedCommand(tick: number, config: Config, playerId: PlayerId = 1): TargetCommand | undefined {
  if (tick % 120 !== 0) return;
  const { width, height } = config;
  const waypoints = [[2, 2], [1, 1], [1, 3], [3, 2]];
  const [x, y] = waypoints[Math.floor(tick / 120) % waypoints.length];
  const px = Math.floor(width * x / 4), py = Math.floor(height * y / 4);
  return { tick, playerId, x: playerId % 2 === 0 ? width - 1 - px : px,
    y: playerId >= 2 ? height - 1 - py : py };
}

const DECISION_INTERVAL = 8;

interface SwarmSummary {
  center: Point;
  count: number;
  radius: number;
  spread: number;
}

function squaredDistance(a: Point, b: Point): number {
  const dx = a.x - b.x, dy = a.y - b.y;
  return dx * dx + dy * dy;
}

export function swarmSummary(sim: Simulation, player: PlayerId): SwarmSummary {
  const { width, height } = sim.config;
  const start = sim.playerStart(player);
  const end = sim.playerEnd(player);
  let x = 0, y = 0, count = 0, minX = width, minY = height, maxX = 0, maxY = 0;
  for (let id = start; id < end; id++) {
    const cell = sim.positions[id];
    if (cell < 0) continue;
    const px = cell % width, py = Math.floor(cell / width);
    x += px;
    y += py;
    count++;
    minX = Math.min(minX, px); maxX = Math.max(maxX, px);
    minY = Math.min(minY, py); maxY = Math.max(maxY, py);
  }
  if (!count) return { center: { ...sim.targets[player] }, count: 0, radius: 0, spread: 0 };
  let side = 1;
  while (side * side < count) side++;
  return { center: { x: Math.floor(x / count), y: Math.floor(y / count) }, count,
    radius: Math.max(2, Math.ceil(side / 2)), spread: Math.max(maxX - minX, maxY - minY) };
}

function shifted(point: Point, dx: number, dy: number, distance: number, config: Config): Point {
  const magnitude = Math.max(Math.abs(dx), Math.abs(dy), 1);
  return {
    x: Math.max(0, Math.min(config.width - 1, point.x + Math.trunc(dx * distance / magnitude))),
    y: Math.max(0, Math.min(config.height - 1, point.y + Math.trunc(dy * distance / magnitude))),
  };
}

function nearestOpponent(sim: Simulation, enemy: PlayerId, origin: Point): Point {
  const start = sim.playerStart(enemy);
  const end = sim.playerEnd(enemy);
  let best = sim.targets[enemy], score = Number.MAX_SAFE_INTEGER;
  for (let id = start; id < end; id++) {
    const cell = sim.positions[id];
    if (cell < 0) continue;
    const point = { x: cell % sim.config.width, y: Math.floor(cell / sim.config.width) };
    const distance = squaredDistance(point, origin);
    if (distance < score) { best = point; score = distance; }
  }
  return best;
}

interface Contact {
  x: number;
  y: number;
  offsets: Point[];
}

function sampledContacts(sim: Simulation, player: PlayerId): Contact[] {
  const { width, height, attackRange } = sim.config;
  const start = sim.playerStart(player);
  const end = sim.playerEnd(player);
  const stride = sim.counts[player] > 2_000 ? 4 : 1;
  const first = start + Math.floor(sim.tick / DECISION_INTERVAL) % stride;
  const contacts: Contact[] = [];
  for (let id = first; id < end; id += stride) {
    const cell = sim.positions[id];
    if (cell < 0) continue;
    const x = cell % width, y = Math.floor(cell / width);
    let offsets: Point[] | undefined;
    for (let dy = -attackRange; dy <= attackRange; dy++) {
      for (let dx = -attackRange; dx <= attackRange; dx++) {
        if (dx * dx + dy * dy > attackRange * attackRange || (!dx && !dy)) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const other = sim.occupancy[ny * width + nx];
        if (other >= 0 && sim.playerOf(other) !== player && sim.canAttackFrom(x, y, nx, ny)) (offsets ??= []).push({ x: dx, y: dy });
      }
    }
    if (offsets) contacts.push({ x, y, offsets });
  }
  return contacts;
}

function contactStrength(target: Point, contacts: Contact[]): number {
  let score = 0;
  for (const contact of contacts) {
    let best = 0;
    for (const offset of contact.offsets) {
      best = Math.max(best, attackWeight(target.x - contact.x, target.y - contact.y, offset.x, offset.y));
    }
    score += best;
  }
  return score;
}

/** Reactive opponent. Its only output is the same target command available to a human. */
export class TacticalBot {
  readonly player: PlayerId;
  private mode: 'flank' | 'engage' | 'regroup' = 'flank';
  private flankUntil = 84;
  private regroupUntil = 0;
  private nextRegroup = 180;
  private side?: -1 | 1;
  private regroupTarget?: Point;
  private dealt = 0;
  private received = 0;
  private engagedLast = false;
  private lastContactTick = 0;
  private badExchanges = 0;
  private rival?: PlayerId;

  constructor(player: PlayerId = 1) { this.player = player; }

  command(sim: Simulation): TargetCommand | undefined {
    if (!sim.counts[this.player] || sim.finished) return;
    this.dealt += sim.damageDealt[this.player];
    this.received += sim.damageReceived[this.player];
    if (sim.engaged[this.player] || sim.damageReceived[this.player]) {
      this.engagedLast = true;
      this.lastContactTick = sim.tick;
    }
    if (sim.tick % DECISION_INTERVAL !== 0) return;

    const own = swarmSummary(sim, this.player);
    let enemy: PlayerId | undefined, nearest = Number.MAX_SAFE_INTEGER;
    let rival: SwarmSummary | undefined;
    for (const candidate of sim.alivePlayers) {
      if (candidate === this.player) continue;
      const summary = swarmSummary(sim, candidate);
      const score = squaredDistance(own.center, summary.center);
      if (score < nearest) { enemy = candidate; rival = summary; nearest = score; }
    }
    if (enemy === undefined || !rival) return;
    if (this.rival !== enemy) {
      this.side = undefined;
      this.rival = enemy;
    }
    const dx = rival.center.x - own.center.x, dy = rival.center.y - own.center.y;
    const contact = this.engagedLast;
    const losing = this.received * 3 > this.dealt * 4 && this.received > 0;
    this.badExchanges = contact && losing ? this.badExchanges + 1 : 0;
    this.dealt = this.received = 0;
    this.engagedLast = false;

    const close = squaredDistance(own.center, rival.center) <= (own.radius + rival.radius + 12) ** 2;
    const regroupAllowed = sim.config.regeneration > 0 && own.count >= Math.max(500, sim.config.population / 20) &&
      own.count * 3 < rival.count * 2 && sim.tick >= this.nextRegroup && this.badExchanges >= 4;
    if (this.mode !== 'regroup' && regroupAllowed) {
      this.mode = 'regroup';
      this.regroupUntil = sim.tick + 32;
      this.nextRegroup = sim.tick + 240;
      // Move away briefly, choosing the side with more room before returning to combat.
      const away = shifted(own.center, -dx, -dy, Math.ceil(own.radius / 3), sim.config);
      this.regroupTarget = this.chooseSide(away, -dy, dx, own.radius + 16, rival.center, sim.config, true);
    }
    if (this.mode === 'regroup' && sim.tick >= this.regroupUntil) {
      this.mode = 'flank';
      this.flankUntil = sim.tick + 72;
      this.side = undefined;
    }

    let target: Point;
    if (this.mode === 'regroup' && this.regroupTarget) {
      target = this.regroupTarget;
    } else {
      if (contact || close || sim.tick >= this.flankUntil || rival.count < 600) this.mode = 'engage';
      if (this.mode === 'engage' && !contact && !close && sim.tick - this.lastContactTick >= 120 &&
        sim.tick >= this.flankUntil + 120 && rival.count >= 600) {
        this.mode = 'flank';
        this.flankUntil = sim.tick + 72;
        this.side = undefined;
      }
      const objective = !contact && !close ? this.controlObjective(sim, own.center) : undefined;
      if (objective) {
        target = objective;
      } else if (this.mode === 'flank') {
        const headingX = sim.targets[enemy].x - rival.center.x;
        const headingY = sim.targets[enemy].y - rival.center.y;
        const flankX = headingX || headingY ? -headingY : -dy;
        const flankY = headingX || headingY ? headingX : dx;
        target = this.chooseSide(rival.center, flankX, flankY, rival.radius + Math.ceil(own.radius / 2),
          own.center, sim.config);
      } else {
        target = this.engagementTarget(sim, enemy, own, rival, dx, dy, contact);
      }
    }
    target = sim.resolveTarget(target);
    const current = sim.targets[this.player];
    if (current.x === target.x && current.y === target.y) return;
    return { tick: sim.tick, playerId: this.player, ...target };
  }

  private controlObjective(sim: Simulation, origin: Point): Point | undefined {
    let best: Point | undefined, bestScore = Number.MAX_SAFE_INTEGER;
    for (const point of sim.controlPoints) {
      const hostile = point.presence.some((count, player) => player !== this.player && count > 0);
      if (point.owner === this.player && !hostile) continue;
      if (point.challenger === this.player && !hostile) return { x: point.x, y: point.y };
      const score = squaredDistance(point, origin);
      if (score < bestScore) { best = { x: point.x, y: point.y }; bestScore = score; }
    }
    return best;
  }

  private chooseSide(center: Point, dx: number, dy: number, distance: number, origin: Point,
    config: Config, farther = false): Point {
    const left = shifted(center, dx, dy, distance, config);
    const right = shifted(center, -dx, -dy, distance, config);
    if (farther) return squaredDistance(left, origin) >= squaredDistance(right, origin) ? left : right;
    if (this.side === undefined) {
      const leftDistance = squaredDistance(left, origin), rightDistance = squaredDistance(right, origin);
      this.side = leftDistance === rightDistance ? (config.seed % 2 ? 1 : -1) : leftDistance < rightDistance ? 1 : -1;
    }
    return this.side === 1 ? left : right;
  }

  private engagementTarget(sim: Simulation, enemy: PlayerId, own: SwarmSummary, rival: SwarmSummary,
    dx: number, dy: number, contact: boolean): Point {
    const center = rival.count < 600 || rival.spread > rival.radius * 5
      ? nearestOpponent(sim, enemy, own.center) : rival.center;
    const pressure = shifted(center, dx, dy, Math.ceil(rival.radius / 2), sim.config);
    if (!sim.config.directional || !contact) return pressure;
    const contacts = sampledContacts(sim, this.player);
    if (!contacts.length) return pressure;
    const offset = Math.max(4, Math.ceil(rival.radius / 2));
    let frontX = 0, frontY = 0;
    for (const fighter of contacts) {
      frontX += fighter.x;
      frontY += fighter.y;
    }
    const front = { x: Math.floor(frontX / contacts.length), y: Math.floor(frontY / contacts.length) };
    const localPressure = shifted(front, front.x - own.center.x, front.y - own.center.y, offset, sim.config);
    const candidates = [pressure, center, shifted(center, -dy, dx, offset, sim.config),
      shifted(center, dy, -dx, offset, sim.config), localPressure];
    // Test alternative orientations around the actual clash, including side and rear contacts.
    // The target stays a single map position; a dense or dispersed front is scored the same way.
    for (const [x, y] of [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]) {
      candidates.push(shifted(front, x, y, Math.max(8, own.radius), sim.config));
    }
    let best = sim.resolveTarget(pressure), bestStrength = contactStrength(best, contacts);
    for (const proposed of candidates.slice(1)) {
      const candidate = sim.resolveTarget(proposed);
      const strength = contactStrength(candidate, contacts);
      if (strength > bestStrength) { best = candidate; bestStrength = strength; }
    }
    return best;
  }
}
