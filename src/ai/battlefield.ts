import type { Simulation } from '../simulation/engine.ts';
import type { PlayerId, Point } from '../simulation/types.ts';

const TILE = 8;
const REFRESH_INTERVAL = 24;

interface Edge { node: number; width: number }
interface Region { point: Point; edges: Edge[] }
interface HeapEntry { node: number; cost: number }

/** Small deterministic priority queue for strategic route search. */
class RouteQueue {
  private readonly entries: HeapEntry[] = [];

  private before(a: HeapEntry, b: HeapEntry): boolean {
    return a.cost < b.cost || (a.cost === b.cost && a.node < b.node);
  }

  push(entry: HeapEntry): void {
    let index = this.entries.length;
    this.entries.push(entry);
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (!this.before(entry, this.entries[parent])) break;
      this.entries[index] = this.entries[parent];
      index = parent;
    }
    this.entries[index] = entry;
  }

  pop(): HeapEntry | undefined {
    const first = this.entries[0];
    const last = this.entries.pop();
    if (!last || !this.entries.length) return first;
    let index = 0;
    while (2 * index + 1 < this.entries.length) {
      let child = 2 * index + 1;
      if (child + 1 < this.entries.length && this.before(this.entries[child + 1], this.entries[child])) child++;
      if (!this.before(this.entries[child], last)) break;
      this.entries[index] = this.entries[child];
      index = child;
    }
    this.entries[index] = last;
    return first;
  }
}

export interface ArmySummary {
  center: Point;
  region: number;
  count: number;
  strength: number;
  radius: number;
}

export interface Routes {
  origin: number;
  costs: Int32Array;
  previous: Int32Array;
  shortestCosts: Int32Array;
}

const distance = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/** Tile-local connected components preserve every real passage, even when a wall divides one tile. */
export class Battlefield {
  readonly regions: Region[] = [];
  readonly regionAt: Int32Array;
  readonly armies: ArmySummary[] = [];
  private readonly population: Uint32Array[];
  private readonly health: Uint32Array[];
  private readonly influence: Uint32Array[];
  private readonly neighborhoods: Array<Array<{ node: number; weight: number }>>;
  private readonly pointDistances: Int32Array[];
  private readonly sim: Simulation;
  private lastRefresh = -REFRESH_INTERVAL;

  constructor(sim: Simulation) {
    this.sim = sim;
    const { width, height } = sim.config;
    const terrain = sim.terrain;
    this.regionAt = new Int32Array(terrain.length).fill(-1);
    const queue = new Int32Array(TILE * TILE);
    for (let top = 0; top < height; top += TILE) {
      for (let left = 0; left < width; left += TILE) {
        const bottom = Math.min(height, top + TILE), right = Math.min(width, left + TILE);
        for (let y = top; y < bottom; y++) {
          for (let x = left; x < right; x++) {
            const start = y * width + x;
            if (terrain[start] || this.regionAt[start] >= 0) continue;
            const node = this.regions.length;
            let head = 0, tail = 1, representative = start, best = Infinity;
            queue[0] = start;
            this.regionAt[start] = node;
            const enqueue = (cell: number) => {
              if (!terrain[cell] && this.regionAt[cell] < 0) {
                this.regionAt[cell] = node;
                queue[tail++] = cell;
              }
            };
            while (head < tail) {
              const cell = queue[head++], px = cell % width, py = Math.floor(cell / width);
              const score = Math.abs(2 * px - left - right + 1) + Math.abs(2 * py - top - bottom + 1);
              if (score < best || (score === best && cell < representative)) { best = score; representative = cell; }
              if (px > left) enqueue(cell - 1);
              if (px + 1 < right) enqueue(cell + 1);
              if (py > top) enqueue(cell - width);
              if (py + 1 < bottom) enqueue(cell + width);
            }
            this.regions.push({ point: { x: representative % width, y: Math.floor(representative / width) }, edges: [] });
          }
        }
      }
    }
    const borders = this.regions.map(() => new Map<number, number>());
    const connect = (a: number, b: number) => {
      if (a < 0 || b < 0 || a === b) return;
      borders[a].set(b, (borders[a].get(b) ?? 0) + 1);
      borders[b].set(a, (borders[b].get(a) ?? 0) + 1);
    };
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const cell = y * width + x, node = this.regionAt[cell];
        if (x + 1 < width) connect(node, this.regionAt[cell + 1]);
        if (y + 1 < height) connect(node, this.regionAt[cell + width]);
      }
    }
    this.regions.forEach((region, node) => {
      region.edges = [...borders[node]].sort((a, b) => a[0] - b[0]).map(([neighbor, width]) => ({ node: neighbor, width }));
    });
    this.neighborhoods = this.regions.map((region, node) => {
      const nearby = new Map<number, number>([[node, 4]]);
      for (const edge of region.edges) nearby.set(edge.node, 2);
      for (const edge of region.edges) {
        for (const next of this.regions[edge.node].edges) if (!nearby.has(next.node)) nearby.set(next.node, 1);
      }
      return [...nearby].map(([node, weight]) => ({ node, weight }));
    });
    this.population = sim.players.map(() => new Uint32Array(this.regions.length));
    this.health = sim.players.map(() => new Uint32Array(this.regions.length));
    this.influence = sim.players.map(() => new Uint32Array(this.regions.length));
    this.pointDistances = sim.controlPoints.map(point => {
      const distances = new Int32Array(this.regions.length).fill(-1);
      const queue = new Int32Array(this.regions.length);
      const origin = this.node(sim.resolveTarget(point));
      let head = 0, tail = 1;
      queue[0] = origin; distances[origin] = 0;
      while (head < tail) {
        const node = queue[head++];
        for (const edge of this.regions[node].edges) {
          if (distances[edge.node] >= 0) continue;
          distances[edge.node] = distances[node] + TILE;
          queue[tail++] = edge.node;
        }
      }
      return distances;
    });
  }

  node(point: Point): number { return this.regionAt[point.y * this.sim.config.width + point.x]; }

  pointDistance(point: number, region: number): number { return this.pointDistances[point][region]; }

  /** One shared scan per planning interval, regardless of the number of bots. */
  refresh(): void {
    const sim = this.sim;
    if (sim.tick - this.lastRefresh < REFRESH_INTERVAL) return;
    this.lastRefresh = sim.tick;
    const { width } = sim.config;
    for (const player of sim.players) {
      const population = this.population[player], health = this.health[player], influence = this.influence[player];
      population.fill(0); health.fill(0);
      let sumX = 0, sumY = 0, totalHealth = 0;
      for (let id = sim.playerStart(player), end = sim.playerEnd(player); id < end; id++) {
        const cell = sim.positions[id];
        if (cell < 0) continue;
        const node = this.regionAt[cell];
        population[node]++;
        health[node] += sim.health[id];
        totalHealth += sim.health[id];
        sumX += cell % width;
        sumY += Math.floor(cell / width);
      }
      const count = sim.counts[player];
      const center = count ? { x: Math.floor(sumX / count), y: Math.floor(sumY / count) } : sim.targets[player];
      let origin = this.node(sim.resolveTarget(center)), nearest = Infinity;
      for (let node = 0; node < population.length; node++) {
        if (!population[node]) continue;
        const score = distance(center, this.regions[node].point);
        if (score < nearest || (score === nearest && population[node] > population[origin])) { origin = node; nearest = score; }
      }
      let side = 1;
      while (side * side < count) side++;
      this.armies[player] = { center, region: origin, count,
        strength: Math.floor((count * sim.maxHealth + totalHealth) / (2 * sim.maxHealth)), radius: Math.max(2, Math.ceil(side / 2)) };
      for (let node = 0; node < influence.length; node++) {
        let value = 0;
        for (const nearby of this.neighborhoods[node]) {
          value += nearby.weight * (4 * population[nearby.node] + Math.floor(4 * health[nearby.node] / sim.maxHealth));
        }
        influence[node] = value;
      }
    }
  }

  friendly(node: number, player: PlayerId): number { return this.influence[player][node]; }

  hostile(node: number, player: PlayerId): number {
    let strength = 0;
    for (const other of this.sim.players) if (other !== player) strength += this.influence[other][node];
    return strength;
  }

  /** Route cost combines travel, actual portal clearance and local hostile influence. */
  routes(player: PlayerId): Routes {
    const origin = this.armies[player].region;
    const costs = new Int32Array(this.regions.length).fill(-1), previous = new Int32Array(this.regions.length).fill(-1);
    const danger = new Uint8Array(this.regions.length);
    for (let node = 0; node < danger.length; node++) {
      danger[node] = Math.min(24, Math.floor(Math.max(0, this.hostile(node, player) - this.friendly(node, player)) / 96));
    }
    const edgeCost = (edge: Edge) => TILE + Math.max(0, 4 - edge.width) * 3 + danger[edge.node];
    const queue = new RouteQueue();
    costs[origin] = 0; queue.push({ node: origin, cost: 0 });
    for (let current = queue.pop(); current; current = queue.pop()) {
      if (current.cost !== costs[current.node]) continue;
      for (const edge of this.regions[current.node].edges) {
        const cost = current.cost + edgeCost(edge);
        if (costs[edge.node] >= 0 && costs[edge.node] <= cost) continue;
        costs[edge.node] = cost;
        previous[edge.node] = current.node;
        queue.push({ node: edge.node, cost });
      }
    }
    // Measure the cost of the ordinary shortest route. Only impose waypoints when the
    // tactical detour offers a meaningful benefit over the engine's own navigation.
    const shortestCosts = new Int32Array(this.regions.length).fill(-1);
    const breadth = new Int32Array(this.regions.length);
    let head = 0, tail = 1;
    breadth[0] = origin; shortestCosts[origin] = 0;
    while (head < tail) {
      const node = breadth[head++];
      for (const edge of this.regions[node].edges) {
        if (shortestCosts[edge.node] >= 0) continue;
        shortestCosts[edge.node] = shortestCosts[node] + edgeCost(edge);
        breadth[tail++] = edge.node;
      }
    }
    return { origin, costs, previous, shortestCosts };
  }

  /** Convert the selected coarse route to one visible waypoint; the engine supplies particle pathfinding. */
  waypoint(routes: Routes, target: Point, allowNaturalRoute = false): Point {
    const goal = this.node(target), start = this.regions[routes.origin].point;
    if (goal < 0 || routes.costs[goal] < 0) return start;
    if (allowNaturalRoute && routes.shortestCosts[goal] - routes.costs[goal] < TILE * 2) return target;
    const path: number[] = [];
    for (let node = goal; node !== routes.origin; node = routes.previous[node]) path.push(node);
    path.reverse();
    let waypoint = start;
    for (let index = 0; index < path.length; index++) {
      const candidate = index === path.length - 1 ? target : this.regions[path[index]].point;
      const tileDistance = Math.abs(Math.floor(start.x / TILE) - Math.floor(candidate.x / TILE)) +
        Math.abs(Math.floor(start.y / TILE) - Math.floor(candidate.y / TILE));
      // Respect meaningful routing detours even when a straight line is technically walkable.
      if (index + 1 > tileDistance + 2 || !this.sim.canAttackFrom(start.x, start.y, candidate.x, candidate.y)) break;
      waypoint = candidate;
    }
    return waypoint === start && path.length ? this.regions[path[0]].point : goal === routes.origin ? target : waypoint;
  }
}

const battlefields = new WeakMap<Simulation, Battlefield>();

export function battlefieldFor(sim: Simulation): Battlefield {
  let battlefield = battlefields.get(sim);
  if (!battlefield) {
    battlefield = new Battlefield(sim);
    battlefields.set(sim, battlefield);
  }
  battlefield.refresh();
  return battlefield;
}
