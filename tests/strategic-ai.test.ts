import { describe, expect, it } from 'vitest';
import { Battlefield } from '../src/ai/battlefield.ts';
import { StrategicBot, combatUtility } from '../src/ai/strategic-bot.ts';
import { Simulation } from '../src/simulation/engine.ts';
import { presetConfig } from '../src/simulation/types.ts';
import { Recorder, verifyReplay } from '../src/replay.ts';

describe('strategic AI', () => {
  it('finds a real route around a wall and preserves a walkable target', () => {
    const sim = new Simulation({ ...presetConfig(2), width: 32, height: 20, map: 'obstacles', damage: 0 });
    const snapshot = sim.snapshot();
    snapshot.positions = [10 * 32 + 13, 10 * 32 + 18];
    snapshot.targets = [{ x: 13, y: 10 }, { x: 18, y: 10 }];
    const battle = Simulation.fromSnapshot(snapshot);
    const field = new Battlefield(battle);
    field.refresh();
    const routes = field.routes(0), target = battle.targets[1];
    expect(battle.canAttackFrom(13, 10, 18, 10)).toBe(false);
    expect(routes.costs[field.node(target)]).toBeGreaterThan(8);
    const waypoint = field.waypoint(routes, target);
    expect(battle.terrain[waypoint.y * 32 + waypoint.x]).toBe(0);
    const node = field.node(target);
    let current = node, visited = 0;
    while (current !== routes.origin && visited++ < field.regions.length) {
      const previous = routes.previous[current];
      expect(previous).toBeGreaterThanOrEqual(0);
      expect(field.regions[previous].edges.some(edge => edge.node === current && edge.width > 0)).toBe(true);
      current = previous;
    }
    expect(current).toBe(routes.origin);
  });

  it('keeps capturing an uncontested point instead of abandoning progress', () => {
    const sim = new Simulation({ ...presetConfig(8), map: 'obstacles', controlPoints: true, populationCap: 8, damage: 0 });
    const point = sim.controlPoints[0];
    const snapshot = sim.snapshot();
    snapshot.positions.fill(-1); snapshot.health.fill(0);
    for (let i = 0; i < 4; i++) {
      snapshot.positions[i] = point.cells[i]; snapshot.health[i] = sim.maxHealth;
      const other = sim.playerStart(1) + i;
      snapshot.positions[other] = 3 * sim.config.width + sim.config.width - 6 - i;
      snapshot.health[other] = sim.maxHealth;
    }
    snapshot.controlPoints![0].challenger = 0;
    snapshot.controlPoints![0].progress = 120;
    snapshot.targets[0] = { x: point.x, y: point.y };
    const battle = Simulation.fromSnapshot(snapshot);
    const bot = new StrategicBot(0);
    expect(bot.command(battle)).toBeUndefined();
    for (let tick = 0; tick < 60; tick++) {
      const command = bot.command(battle);
      battle.step(command ? [command] : []);
    }
    expect(battle.controlPoints[0].owner).toBe(0);
  });

  it('avoids a predictable race between same-side rivals in a four-player opening', () => {
    const sim = new Simulation({ ...presetConfig(5000), playerCount: 4, map: 'obstacles', controlPoints: true,
      populationCap: 7000, seed: 314159 });
    const command = new StrategicBot(0).command(sim);
    expect(command).toMatchObject({ playerId: 0, x: sim.controlPoints[2].x, y: sim.controlPoints[2].y });
  });

  it('anticipates an opponent targeting an owned point before presence becomes hostile', () => {
    const sim = new Simulation({ ...presetConfig(8), map: 'obstacles', controlPoints: true, populationCap: 8, damage: 0 });
    const point = sim.controlPoints[0], snapshot = sim.snapshot();
    snapshot.positions.fill(-1); snapshot.health.fill(0);
    for (let i = 0; i < 4; i++) {
      snapshot.positions[i] = point.cells[i]; snapshot.health[i] = sim.maxHealth;
      const enemy = sim.playerStart(1) + i;
      snapshot.positions[enemy] = point.y * sim.config.width + point.x - 12 - i;
      snapshot.health[enemy] = sim.maxHealth;
    }
    snapshot.controlPoints![0].owner = 0;
    snapshot.targets[0] = { x: point.x, y: point.y };
    snapshot.targets[1] = { x: point.x, y: point.y };
    const battle = Simulation.fromSnapshot(snapshot);
    expect(battle.controlPoints[0].presence[1]).toBe(0);
    const command = new StrategicBot(0).command(battle)!;
    expect(command.x).toBeLessThan(point.x);
    expect(Math.abs(command.x - point.x) + Math.abs(command.y - point.y)).toBeLessThan(20);
  });

  it('scores facing an exposed front above turning its back on that front', () => {
    const sim = new Simulation({ ...presetConfig(2), directional: true, flankVulnerability: true });
    sim.targets[1] = { x: 5, y: 10 };
    const contacts = [{ x: 10, y: 10, enemies: [{ dx: 1, dy: 0, owner: 1 as const, incomingWeight: 4 }] }];
    expect(combatUtility(sim, contacts, { x: 20, y: 10 })).toBeGreaterThan(combatUtility(sim, contacts, { x: 0, y: 10 }));
  });

  it('issues deterministic commands, preserves state before a tick and records four-player replays', () => {
    const config = { ...presetConfig(1000), playerCount: 4 as const, map: 'obstacles' as const, controlPoints: true,
      populationCap: 1400, directional: true, flankVulnerability: true, attackRange: 2 as const, lateral: 2, overflow: 2 };
    const a = new Simulation(config), b = new Simulation(config);
    const botsA = a.players.map(player => new StrategicBot(player));
    const botsB = b.players.map(player => new StrategicBot(player));
    const recorder = new Recorder(a);
    let issued = 0;
    for (let tick = 0; tick < 240; tick++) {
      const hash = a.hash();
      const commandsA = botsA.flatMap(bot => bot.command(a) ?? []);
      const commandsB = botsB.flatMap(bot => bot.command(b) ?? []);
      expect(a.hash()).toBe(hash);
      expect(commandsA).toEqual(commandsB);
      for (const command of commandsA) expect(a.terrain[command.y * config.width + command.x]).toBe(0);
      issued += commandsA.length;
      a.step(commandsA); b.step(commandsB); recorder.record(commandsA);
    }
    expect(issued).toBeGreaterThan(4);
    expect(a.snapshot()).toEqual(b.snapshot());
    expect(verifyReplay(recorder.finish(a))).toBe(true);
  });
});
