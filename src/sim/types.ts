import type { Tier, UnitTypeId } from '../config';
import type { Command } from './commands';

/** 0 = Light (bottom-left), 1 = Dark (top-right). Anything per-player is an array indexed by Side. */
export type Side = 0 | 1;
export const SIDES: readonly Side[] = [0, 1];
export const SIDE_NAMES = ['Light', 'Dark'] as const;

export function enemyOf(side: Side): Side {
  return side === 0 ? 1 : 0;
}

export type LaneId = 0 | 1 | 2;
export const LANES: readonly LaneId[] = [0, 1, 2];
export const LANE_NAMES = ['Top', 'Mid', 'Bot'] as const;

export interface Vec {
  x: number;
  y: number;
}

export interface Unit {
  kind: 'unit';
  id: number;
  side: Side;
  type: UnitTypeId;
  lane: LaneId;
  x: number;
  y: number;
  /** Position at the previous tick; the renderer interpolates between prev and current. */
  prevX: number;
  prevY: number;
  hp: number;
  maxHp: number;
  radius: number;
  /** Index into this side's waypoint list for the lane: the point the unit is walking toward. */
  waypoint: number;
  /** Sideways offset from the lane centre, fixed at spawn. */
  offset: number;
  /** Id of the unit or structure being attacked or chased, or null while walking the lane. */
  targetId: number | null;
  /** Seconds until the unit can attack again. */
  attackTimer: number;
}

export interface Structure {
  kind: 'tower' | 'ancient';
  id: number;
  side: Side;
  /** null for the Ancient. */
  lane: LaneId | null;
  /** 0 = outer, 1 = inner. Unused for the Ancient. */
  tier: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  radius: number;
  /** Destroyed structures stay in the list (drawn as rubble) with alive = false. */
  alive: boolean;
  targetId: number | null;
  attackTimer: number;
}

/** Anything that can be attacked. */
export type Entity = Unit | Structure;

/**
 * Things that happened during a tick. The sim fills `state.events` each tick; the renderer
 * (and later, sound) reads them for effects. Game logic never depends on them.
 */
export type GameEvent =
  | { type: 'attack'; side: Side; ranged: boolean; fromX: number; fromY: number; toX: number; toY: number }
  | { type: 'death'; side: Side; kind: Entity['kind']; x: number; y: number }
  | { type: 'gameOver'; winner: Side }
  /** A unit was bought and sent. */
  | { type: 'unitSent'; side: Side; unit: UnitTypeId }
  /** The sim refused a command; `reason` says why (for HUD feedback). */
  | { type: 'commandRefused'; side: Side; command: Command; reason: RefusalReason }
  | { type: 'tierUnlocked'; side: Side; tier: Tier }
  | { type: 'payout'; side: Side; amount: number }
  | { type: 'creepWave' }
  | { type: 'bounty'; side: Side; amount: number; x: number; y: number };

export type RefusalReason =
  /** Not enough gold. */
  | 'gold'
  /** The unit's tier isn't unlocked yet, or a tier was skipped. */
  | 'locked'
  /** A tier unlock before its minimum game time. */
  | 'tooEarly'
  /** Malformed or impossible (unknown unit, creeps, a tier already owned). */
  | 'invalid';

export interface PlayerState {
  gold: number;
  income: number;
  /** Highest unlocked unit tier. All tiers up to this one can be bought. */
  tier: Tier;
}

export interface GameState {
  tick: number;
  /** Internal state of the seeded RNG; part of the game state so it can be saved/synced. */
  rngState: number;
  nextId: number;
  units: Unit[];
  structures: Structure[];
  /** Indexed by Side. */
  players: PlayerState[];
  /** Tick at which the next income payout happens (for both sides at once). */
  nextPayoutTick: number;
  /** Tick at which the next creep wave spawns (for both sides, on every lane). */
  nextWaveTick: number;
  /** Events from the most recent tick only. */
  events: GameEvent[];
  /** Set when an Ancient falls. The sim stops advancing once this is set. */
  winner: Side | null;
}
