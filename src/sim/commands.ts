import type { SpellId, Tier, UnitTypeId } from '../config';
import type { LaneId, Side } from './types';

// Players (human or AI) never change the game state directly. They issue commands, which the
// sim applies at the start of a specific tick. This keeps the sim deterministic and is what
// lockstep multiplayer and replays will be built on: everyone runs the same commands on the same ticks.

export type Command =
  | { type: 'sendUnit'; side: Side; unit: UnitTypeId; lane: LaneId }
  /** Unlocks the next unit tier. Tiers unlock in order, after a minimum game time, for gold. */
  | { type: 'unlockTier'; side: Side; tier: Tier }
  /** Casts a spell centred on (x, y). Coordinates must be whole numbers inside the map, so every client agrees. */
  | { type: 'castSpell'; side: Side; spell: SpellId; x: number; y: number }
  /** Puts the hero onto a lane. Only while it's off the map and its respawn time has passed. */
  | { type: 'summonHero'; side: Side; lane: LaneId };

export interface ScheduledCommand {
  /** The tick at whose start the command is applied. */
  tick: number;
  command: Command;
}

/** Collects commands until the sim reaches their tick. */
export class CommandQueue {
  private pending: ScheduledCommand[] = [];

  schedule(tick: number, command: Command): void {
    this.pending.push({ tick, command });
  }

  /** Removes and returns all commands due at or before `tick`, in the order they were scheduled. */
  takeDue(tick: number): Command[] {
    const due: Command[] = [];
    const rest: ScheduledCommand[] = [];
    for (const sc of this.pending) {
      if (sc.tick <= tick) due.push(sc.command);
      else rest.push(sc);
    }
    this.pending = rest;
    return due;
  }
}
