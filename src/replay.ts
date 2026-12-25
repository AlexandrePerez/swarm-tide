import { Simulation } from './simulation/engine.ts';
import { ENGINE_VERSION, SUPPORTED_ENGINE_VERSIONS, integer, validatePoint } from './simulation/types.ts';
import type { Snapshot, TargetCommand } from './simulation/types.ts';

export const REPLAY_VERSION = 8;
export interface Replay {
  version: number;
  engineVersion: number;
  initial: Snapshot;
  commands: TargetCommand[];
  endTick: number;
  expectedHash: string;
}

export class Recorder {
  private readonly initial: Snapshot;
  private readonly commands: TargetCommand[] = [];

  constructor(sim: Simulation) { this.initial = sim.snapshot(); }

  record(commands: readonly TargetCommand[]): void {
    for (const command of commands) this.commands.push({ ...command });
  }

  finish(sim: Simulation): Replay {
    if (sim.engineVersion !== this.initial.engineVersion) throw new Error('Recorder engine version changed');
    return { version: sim.engineVersion === ENGINE_VERSION ? REPLAY_VERSION : sim.engineVersion, engineVersion: sim.engineVersion, initial: structuredClone(this.initial),
      commands: this.commands.map(command => ({ ...command })), endTick: sim.tick, expectedHash: sim.hash() };
  }
}

export class Playback {
  readonly sim: Simulation;
  readonly replay: Replay;
  private index = 0;

  constructor(replay: Replay) {
    const supported = replay.version === replay.engineVersion && SUPPORTED_ENGINE_VERSIONS.includes(replay.version);
    if (!supported || replay.initial.engineVersion !== replay.engineVersion) throw new Error('Unsupported replay version');
    this.sim = Simulation.fromSnapshot(replay.initial);
    integer(replay.endTick, this.sim.tick, 0xffffffff, 'end tick');
    if (!/^[0-9a-f]{8}$/.test(replay.expectedHash) || !Array.isArray(replay.commands)) throw new Error('Invalid replay');
    let previousTick = -1;
    let players = new Set<number>();
    for (const command of replay.commands) {
      integer(command.tick, this.sim.tick, replay.endTick - 1, 'command tick');
      integer(command.playerId, 0, this.sim.config.playerCount - 1, 'player');
      validatePoint(command, this.sim.config);
      if (command.tick < previousTick) throw new Error('Replay commands out of order');
      if (command.tick !== previousTick) { players = new Set(); previousTick = command.tick; }
      if (players.has(command.playerId)) throw new Error('Duplicate replay command for player');
      players.add(command.playerId);
    }
    this.replay = structuredClone(replay);
  }

  get done(): boolean { return this.sim.tick === this.replay.endTick; }

  step(): void {
    if (this.done) return;
    const commands: TargetCommand[] = [];
    while (this.replay.commands[this.index]?.tick === this.sim.tick) commands.push(this.replay.commands[this.index++]);
    this.sim.step(commands);
  }

  verify(): boolean {
    if (!this.done) throw new Error('Replay has not finished');
    return this.sim.hash() === this.replay.expectedHash;
  }
}

export function verifyReplay(replay: Replay): boolean {
  const playback = new Playback(replay);
  while (!playback.done) playback.step();
  return playback.verify();
}
