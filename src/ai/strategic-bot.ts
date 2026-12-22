import { attackWeight, flankDamageWeight } from '../simulation/engine.ts';
import type { Simulation } from '../simulation/engine.ts';
import type { Config, PlayerId, Point, TargetCommand } from '../simulation/types.ts';
import { battlefieldFor } from './battlefield.ts';
import type { ArmySummary, Battlefield, Routes } from './battlefield.ts';

const PLAN_INTERVAL = 24;
const COMBAT_INTERVAL = 8;
const DIRECTIONS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const;
type GoalKind = 'capture' | 'defend' | 'attack' | 'flank' | 'regroup' | 'position';
interface Goal { kind: GoalKind; key: string; target: Point; score: number }
interface Contact { x: number; y: number; enemies: Array<{ dx: number; dy: number; owner: PlayerId; incomingWeight: number }> }

const distance = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

function shifted(point: Point, dx: number, dy: number, amount: number, config: Config): Point {
  const magnitude = Math.max(1, Math.abs(dx), Math.abs(dy));
  return { x: Math.max(0, Math.min(config.width - 1, point.x + Math.trunc(dx * amount / magnitude))),
    y: Math.max(0, Math.min(config.height - 1, point.y + Math.trunc(dy * amount / magnitude))) };
}

/** Rotate the sampled fighter IDs, so the tactical evaluator observes different sections of the front. */
function contactsFor(sim: Simulation, player: PlayerId): Contact[] {
  const { width, height, attackRange } = sim.config;
  const start = sim.playerStart(player), end = sim.playerEnd(player);
  const stride = Math.max(1, Math.ceil(sim.counts[player] / 1800));
  const contacts: Contact[] = [];
  const enemyAttacks = new Map<number, { victim: number; weight: number }>();
  const incomingWeight = (enemy: number, victim: number): number => {
    let attack = enemyAttacks.get(enemy);
    if (!attack) {
      const owner = sim.playerOf(enemy), target = sim.targets[owner], cell = sim.positions[enemy];
      const x = cell % width, y = Math.floor(cell / width);
      let selected = -1, weight = 0, range = Infinity, score = Infinity;
      for (let dy = -attackRange; dy <= attackRange; dy++) {
        for (let dx = -attackRange; dx <= attackRange; dx++) {
          const squared = dx * dx + dy * dy, nx = x + dx, ny = y + dy;
          if (!squared || squared > attackRange * attackRange || nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const other = sim.occupancy[ny * width + nx];
          if (other < 0 || sim.playerOf(other) === owner || !sim.canAttackFrom(x, y, nx, ny)) continue;
          const strength = sim.config.directional ? attackWeight(target.x - x, target.y - y, dx, dy) : 4;
          const proximity = (target.x - nx) ** 2 + (target.y - ny) ** 2;
          if (strength > weight || (strength === weight && (squared < range || (squared === range && proximity < score)))) {
            selected = other; weight = strength; range = squared; score = proximity;
          }
        }
      }
      attack = { victim: selected, weight };
      enemyAttacks.set(enemy, attack);
    }
    return attack.victim === victim ? attack.weight : 0;
  };
  for (let id = start + Math.floor(sim.tick / COMBAT_INTERVAL) % stride; id < end; id += stride) {
    const cell = sim.positions[id];
    if (cell < 0) continue;
    const x = cell % width, y = Math.floor(cell / width);
    let enemies: Contact['enemies'] | undefined;
    for (let dy = -attackRange; dy <= attackRange; dy++) {
      for (let dx = -attackRange; dx <= attackRange; dx++) {
        if ((!dx && !dy) || dx * dx + dy * dy > attackRange * attackRange) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const other = sim.occupancy[ny * width + nx];
        if (other < 0 || sim.playerOf(other) === player || !sim.canAttackFrom(x, y, nx, ny)) continue;
        (enemies ??= []).push({ dx, dy, owner: sim.playerOf(other), incomingWeight: incomingWeight(other, id) });
      }
    }
    if (enemies) contacts.push({ x, y, enemies });
  }
  return contacts;
}

/** Estimate outgoing force and incoming exposure at the sampled contact cells. */
export function combatUtility(sim: Simulation, contacts: readonly Contact[], target: Point): number {
  let utility = 0;
  for (const contact of contacts) {
    let bestAttack = 0, bestWeight = 0, bestRange = Infinity, bestDistance = Infinity, incoming = 0, possibleIncoming = 0;
    for (const enemy of contact.enemies) {
      const { dx, dy, owner } = enemy;
      const ex = contact.x + dx, ey = contact.y + dy, rivalTarget = sim.targets[owner];
      const weight = sim.config.directional ? attackWeight(target.x - contact.x, target.y - contact.y, dx, dy) : 4;
      const range = dx * dx + dy * dy, score = (target.x - ex) ** 2 + (target.y - ey) ** 2;
      const vulnerability = sim.config.flankVulnerability ? flankDamageWeight(rivalTarget.x - ex, rivalTarget.y - ey, -dx, -dy) : 4;
      if (weight > bestWeight || (weight === bestWeight && (range < bestRange || (range === bestRange && score < bestDistance)))) {
        bestAttack = Math.floor(weight * vulnerability / 4);
        bestWeight = weight; bestRange = range; bestDistance = score;
      }
      const ownExposure = sim.config.flankVulnerability ? flankDamageWeight(target.x - contact.x, target.y - contact.y, dx, dy) : 4;
      incoming += Math.floor(enemy.incomingWeight * ownExposure / 4);
      const enemyWeight = sim.config.directional ? attackWeight(rivalTarget.x - ex, rivalTarget.y - ey, -dx, -dy) : 4;
      possibleIncoming = Math.max(possibleIncoming, Math.floor(enemyWeight * ownExposure / 4));
    }
    // Keep an exposure floor: another adjacent fighter may become the selected victim next tick.
    utility += 5 * bestAttack - 4 * Math.max(incoming, possibleIncoming);
  }
  return utility;
}

/** Terrain-aware utility policy using the same single-target commands as a human. */
export class StrategicBot {
  readonly player: PlayerId;
  private goal?: Goal;
  private goalStarted = 0;
  private readonly deferredPoints = new Map<number, number>();
  private repositionUntil = 0;
  private waypoint?: Point;
  private nextPlan = 0;
  private regroupUntil = 0;
  private regroupCooldown = 0;
  private readonly ownedPoints = new Set<number>();
  private readonly capturedAt = new Map<number, number>();
  private dealt = 0;
  private received = 0;
  private badExchanges = 0;

  constructor(player: PlayerId = 1) { this.player = player; }

  command(sim: Simulation): TargetCommand | undefined {
    if (!sim.counts[this.player] || sim.finished) return;
    this.dealt += sim.damageDealt[this.player];
    this.received += sim.damageReceived[this.player];
    const contact = this.dealt > 0 || this.received > 0;
    const tactical = sim.tick % COMBAT_INTERVAL === this.player * 2;
    if (tactical) {
      const losing = this.received > 0 && this.received * 10 > this.dealt * 11;
      this.badExchanges = losing ? this.badExchanges + 1 : Math.max(0, this.badExchanges - 1);
      this.dealt = this.received = 0;
    }
    const plan = !this.goal || sim.tick >= this.nextPlan;
    if (!plan && !tactical) return;
    const battlefield = battlefieldFor(sim);
    const own = battlefield.armies[this.player];
    if (plan) {
      const firstPlan = !this.goal;
      const routes = battlefield.routes(this.player);
      const previous = this.goal;
      this.goal = this.chooseGoal(sim, battlefield, own, routes, contact);
      if (this.goal.key !== previous?.key) {
        this.goalStarted = sim.tick;
        // A newly selected, safer territorial objective can justify leaving an unproductive clash.
        if (previous?.key.startsWith('point/') && this.goal.kind === 'capture' && contact) this.repositionUntil = sim.tick + 32;
      }
      this.waypoint = battlefield.waypoint(routes, this.goal.target, this.goal.kind === 'capture' || this.goal.kind === 'defend');
      this.nextPlan = sim.tick + PLAN_INTERVAL + (firstPlan ? (this.player * 2 - sim.tick % COMBAT_INTERVAL + COMBAT_INTERVAL) % COMBAT_INTERVAL : 0);
    }
    let target = this.waypoint ?? sim.targets[this.player];
    if (contact && (tactical || plan) && this.goal?.kind !== 'regroup' && sim.tick >= this.repositionUntil &&
      (sim.config.directional || sim.config.flankVulnerability)) {
      const contacts = contactsFor(sim, this.player);
      if (contacts.length) target = this.combatTarget(sim, own, target, contacts);
    } else if (!plan) return;
    const current = sim.targets[this.player];
    target = sim.resolveTarget(target);
    if (current.x === target.x && current.y === target.y) return;
    return { tick: sim.tick, playerId: this.player, ...target };
  }

  private chooseGoal(sim: Simulation, battlefield: Battlefield, own: ArmySummary, routes: Routes, contact: boolean): Goal {
    const origin = battlefield.regions[own.region].point;
    const freeForAll = sim.alivePlayers.length > 2;
    const candidates: Goal[] = [];
    const add = (kind: GoalKind, key: string, rawTarget: Point, value: number, caution: number) => {
      const target = sim.resolveTarget(rawTarget), node = battlefield.node(target);
      if (node < 0 || routes.costs[node] < 0) return;
      const hostile = battlefield.hostile(node, this.player), friendly = battlefield.friendly(node, this.player);
      const risk = Math.min(140, Math.floor(Math.max(0, hostile - friendly) / 32));
      const travel = routes.costs[node] + (node === routes.origin ? distance(origin, target) : 0);
      const commitment = this.goal?.key === key ? kind === 'capture' && sim.tick - this.goalStarted < 96 ? 85 : 28 : 0;
      const score = value - Math.floor(travel * 3 / 4) - risk * caution + commitment;
      candidates.push({ kind, key, target, score });
    };

    let nearestRival: ArmySummary | undefined, nearestCost = Infinity;
    for (const rivalId of sim.alivePlayers) {
      if (rivalId === this.player) continue;
      const rival = battlefield.armies[rivalId];
      const travel = routes.costs[rival.region];
      if (travel >= 0 && travel < nearestCost) { nearestRival = rival; nearestCost = travel; }
      const center = battlefield.regions[rival.region].point;
      const dx = center.x - origin.x, dy = center.y - origin.y;
      const relative = Math.trunc((freeForAll ? 150 : 95) * (own.strength - rival.strength) / Math.max(1, own.strength + rival.strength));
      const weakened = rival.count < Math.max(80, sim.config.population / 40) ? (sim.controlPoints.length ? 25 : 70) : 0;
      const heading = sim.targets[rivalId];
      const exposure = sim.config.flankVulnerability ? flankDamageWeight(heading.x - center.x, heading.y - center.y, -dx, -dy) : 4;
      const thirdParty = freeForAll && sim.engaged[rivalId] > 0
        ? Math.min(sim.controlPoints.length ? 30 : 65, Math.floor(Math.max(0, battlefield.hostile(rival.region, rivalId) - battlefield.friendly(rival.region, this.player)) / 24)) : 0;
      const territoryPriority = sim.controlPoints.length && !contact ? 40 : 0;
      const attackValue = 235 + relative + weakened + thirdParty + (exposure - 4) * 9 + (contact ? 30 : 0) - territoryPriority;
      const pressure = shifted(center, dx, dy, Math.max(4, Math.floor(rival.radius / 2)), sim.config);
      add('attack', 'attack/' + rivalId, pressure, attackValue, 0);
      // Approach the sides or rear of an enemy that is oriented toward us.
      const headingX = heading.x - center.x, headingY = heading.y - center.y;
      const flankX = headingX || headingY ? -headingY : -dy;
      const flankY = headingX || headingY ? headingX : dx;
      const separation = rival.radius + Math.max(8, Math.floor(own.radius / 2));
      for (const side of [-1, 1]) {
        const flank = shifted(center, flankX * side, flankY * side, separation, sim.config);
        const flankExposure = sim.config.flankVulnerability ? flankDamageWeight(headingX, headingY, flank.x - center.x, flank.y - center.y) : 4;
        if (distance(flank, center) < separation / 2) continue;
        add('flank', 'flank/' + rivalId + '/' + side, flank,
          228 + relative + weakened + thirdParty + (flankExposure - 4) * 14 + (contact ? -35 : 25) - territoryPriority, 1);
      }
    }

    for (let index = 0; index < sim.controlPoints.length; index++) {
      const point = sim.controlPoints[index];
      if (point.owner === this.player) {
        if (!this.ownedPoints.has(index)) this.capturedAt.set(index, sim.tick);
        this.ownedPoints.add(index);
      } else this.ownedPoints.delete(index);
      const threatened = point.presence.some((count, player) => player !== this.player && count > 0);
      let approaching: ArmySummary | undefined, approachDistance = Infinity;
      if (point.owner === this.player) {
        for (const rivalId of sim.alivePlayers) {
          if (rivalId === this.player) continue;
          const rival = battlefield.armies[rivalId];
          const travel = battlefield.pointDistance(index, rival.region);
          const aimed = distance(sim.targets[rivalId], point) <= point.radius + rival.radius + 8;
          if (travel >= 0 && travel <= own.radius + rival.radius + 64 && (aimed || point.presence[rivalId] >= point.threshold) && travel < approachDistance) {
            approaching = rival; approachDistance = travel;
          }
        }
        if (!approaching && !threatened) {
          if (sim.config.map === 'obstacles' && sim.tick - (this.capturedAt.get(index) ?? -1000) < PLAN_INTERVAL) {
            add('defend', 'point/' + index, point, 680, 0);
          }
          continue;
        }
        if (approaching) {
          const target = shifted(point, approaching.center.x - point.x, approaching.center.y - point.y,
            point.radius + Math.max(6, Math.floor(own.radius / 3)), sim.config);
          const imminent = Math.max(0, 100 - approachDistance);
          const value = 425 + imminent + (point.challenger !== -1 ? 80 : 0);
          add('defend', 'point/' + index, target, value, 0);
          continue;
        }
      }
      const key = 'point/' + index;
      if (this.goal?.key === key && threatened && point.owner !== this.player && point.challenger !== this.player &&
        sim.tick - this.goalStarted >= 120 && (this.deferredPoints.get(index) ?? 0) <= sim.tick) {
        this.deferredPoints.set(index, sim.tick + 144);
      }
      const progress = point.challenger === this.player ? Math.floor(150 * point.progress / sim.config.captureTicks) : 0;
      const commitment = point.challenger === this.player && !threatened ? 90 : 0;
      const production = Math.min(50, Math.floor(sim.config.productionRate / 4));
      const ownerAway = point.owner !== -1 && point.owner !== this.player &&
        distance(sim.targets[point.owner], point) > point.radius + battlefield.armies[point.owner].radius + 12;
      let competition = 0;
      const ownDistance = battlefield.pointDistance(index, own.region);
      for (const rivalId of sim.alivePlayers) {
        if (rivalId === this.player) continue;
        const rival = battlefield.armies[rivalId];
        const rivalDistance = battlefield.pointDistance(index, rival.region);
        if (rivalDistance < 0 || rivalDistance > ownDistance + 24) continue;
        let closest = Infinity;
        for (let other = 0; other < sim.controlPoints.length; other++) {
          if (sim.controlPoints[other].owner === rivalId) continue;
          const travel = battlefield.pointDistance(other, rival.region);
          if (travel >= 0) closest = Math.min(closest, travel);
        }
        const aimed = distance(sim.targets[rivalId], point) <= point.radius + 12;
        if (aimed || (sim.tick < 48 && rivalDistance <= closest + 8) || point.presence[rivalId] > 0) {
          const presentStrength = ownerAway && point.owner === rivalId ? Math.min(rival.strength, 3 * point.presence[rivalId]) : rival.strength;
          competition += Math.max(20, Math.min(135, Math.floor(100 * presentStrength / Math.max(1, own.strength))));
        }
      }
      const rivalTerritory = point.owner === -1 || point.owner === this.player ? 0
        : sim.controlPoints.filter(other => other.owner === point.owner).length;
      const raid = ownerAway ? (sim.config.map === 'obstacles' ? 210 : 140) : 0;
      const raidCommitment = sim.config.map === 'obstacles' && point.owner !== -1 && point.owner !== this.player &&
        this.goal?.key === key && sim.tick - this.goalStarted < 96 && !threatened ? 75 : 0;
      const value = (point.owner === this.player ? 385 : point.owner === -1 ? 370 : 390 + 25 * rivalTerritory) + progress + commitment + production + raid + raidCommitment;
      const contestPenalty = point.owner === this.player || commitment ? 0 : competition;
      const deferred = point.owner === this.player || commitment ? 0 : (this.deferredPoints.get(index) ?? 0) > sim.tick ? 160 : 0;
      add(point.owner === this.player ? 'defend' : 'capture', key, point,
        value - contestPenalty - deferred - (contact ? 35 : 0), 1);
    }

    // At a four-way start on obstructed terrain, a short positioning phase can avoid a premature equal-strength battle.
    if (freeForAll && sim.config.map === 'obstacles' && sim.tick < 96 && !contact) {
      const center = { x: Math.floor(sim.config.width / 2), y: Math.floor(sim.config.height / 2) };
      for (const [dx, dy] of DIRECTIONS) {
        const target = shifted(origin, dx, dy, Math.max(24, own.radius * 2), sim.config);
        const margin = Math.min(target.x, sim.config.width - 1 - target.x, target.y, sim.config.height - 1 - target.y);
        let closest = Infinity;
        for (const rivalId of sim.alivePlayers) {
          if (rivalId !== this.player) closest = Math.min(closest, distance(target, battlefield.armies[rivalId].center));
        }
        const value = (sim.controlPoints.length ? 280 : 335) + Math.min(70, Math.floor(closest / 2)) -
          Math.floor(distance(target, center) / 3) - Math.max(0, own.radius - margin) * 3;
        add('position', 'position/' + dx + '/' + dy, target, value, 2);
      }
    }

    const shouldRegroup = nearestRival && this.badExchanges >= (freeForAll ? 2 : 3) &&
      own.strength * 10 < nearestRival.strength * (freeForAll ? 9 : 8) &&
      sim.tick >= this.regroupCooldown && sim.config.regeneration > 0;
    if (shouldRegroup && nearestRival) {
      this.regroupUntil = sim.tick + 48;
      this.regroupCooldown = sim.tick + 240;
      this.badExchanges = 0;
    }
    if (sim.tick < this.regroupUntil && nearestRival) {
      const enemy = nearestRival.center, dx = origin.x - enemy.x, dy = origin.y - enemy.y;
      const retreatDistance = Math.max(24, own.radius * 2);
      for (const [ox, oy] of [[dx, dy], [dx - dy, dy + dx], [dx + dy, dy - dx]]) {
        const target = shifted(origin, ox, oy, retreatDistance, sim.config);
        if (distance(target, enemy) > distance(origin, enemy)) add('regroup', 'regroup/' + ox + '/' + oy, target, 620, 2);
      }
      for (let index = 0; index < sim.controlPoints.length; index++) {
        const point = sim.controlPoints[index];
        if (point.owner === this.player) add('regroup', 'regroup/point/' + index, point, 590, 2);
      }
    }

    let best = candidates[0];
    for (const candidate of candidates) if (candidate.score > best.score) best = candidate;
    return best ?? { kind: 'attack', key: 'current', target: sim.targets[this.player], score: 0 };
  }

  private combatTarget(sim: Simulation, own: ArmySummary, planned: Point, contacts: Contact[]): Point {
    let x = 0, y = 0, enemyX = 0, enemyY = 0, enemyCount = 0;
    for (const contact of contacts) {
      x += contact.x; y += contact.y;
      for (const enemy of contact.enemies) { enemyX += contact.x + enemy.dx; enemyY += contact.y + enemy.dy; enemyCount++; }
    }
    const front = { x: Math.floor(x / contacts.length), y: Math.floor(y / contacts.length) };
    const enemyFront = { x: Math.floor(enemyX / enemyCount), y: Math.floor(enemyY / enemyCount) };
    const current = sim.targets[this.player];
    const candidates = [planned, this.goal?.target ?? planned, enemyFront,
      shifted(enemyFront, enemyFront.x - own.center.x, enemyFront.y - own.center.y, Math.max(12, own.radius * 2), sim.config),
      shifted(front, front.x - own.center.x, front.y - own.center.y, Math.max(8, own.radius), sim.config)];
    for (const [dx, dy] of DIRECTIONS) {
      candidates.push(shifted(front, dx, dy, Math.max(12, own.radius), sim.config));
    }
    const territorial = this.goal?.kind === 'capture' || this.goal?.kind === 'defend';
    const movementCost = (target: Point) => Math.min(territorial ? 8 : 7, Math.floor(distance(target, planned) / (territorial ? 10 : 12))) * contacts.length;
    let best = current, score = combatUtility(sim, contacts, current) - movementCost(current) + contacts.length;
    const seen = new Set<number>([current.y * sim.config.width + current.x]);
    for (const proposed of candidates) {
      const target = sim.resolveTarget(proposed), cell = target.y * sim.config.width + target.x;
      if (seen.has(cell)) continue;
      seen.add(cell);
      const utility = combatUtility(sim, contacts, target) - movementCost(target);
      if (utility > score) { best = target; score = utility; }
    }
    return best;
  }
}
