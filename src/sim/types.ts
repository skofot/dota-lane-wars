import type { HeroId, SpellId, Tier, UnitTypeId } from '../config';

/** Who made an area effect: a player's spell, or a hero ability. */
export type AreaSource = { kind: 'spell'; spell: SpellId } | { kind: 'hero'; hero: HeroId };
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
  /** A unit type, or a hero id for heroes (see isHero). */
  type: UnitTypeId | HeroId;
  lane: LaneId;
  x: number;
  y: number;
  /** Position at the previous tick; the renderer interpolates between prev and current. */
  prevX: number;
  prevY: number;
  hp: number;
  maxHp: number;
  radius: number;
  /** This unit's own combat stats: copied from config at spawn; a hero's are recomputed on level-up. */
  stats: CombatStats;
  /** Index into this side's waypoint list for the lane: the point the unit is walking toward. */
  waypoint: number;
  /** Sideways offset from the lane centre, fixed at spawn. */
  offset: number;
  /** Id of the unit or structure being attacked or chased, or null while walking the lane. */
  targetId: number | null;
  /** Seconds until the unit can attack again. */
  attackTimer: number;
  /** Temporary speed changes (spells now, hero abilities later). Expired ones are removed each tick. */
  buffs: Buff[];
}

/** The stats combat reads. Buffs apply on top (see moveSpeedOf / attackSpeedOf in units.ts). */
export interface CombatStats {
  damage: number;
  /** World units, edge to edge. */
  attackRange: number;
  /** Seconds between attacks. */
  attackCooldown: number;
  /** World units per second. */
  moveSpeed: number;
  armor: number;
  ranged: boolean;
  /** HP per second (heroes only, so far). */
  regen: number;
}

/**
 * A temporary change to how fast a unit moves and attacks. Multipliers: 1 = unchanged.
 * One buff per source: hitting a unit again with the same source refreshes it instead of stacking.
 * Buffs from different sources multiply together.
 */
export interface Buff {
  source: string;
  moveSpeed: number;
  attackSpeed: number;
  /** A stunned unit neither moves nor attacks (its attack timer still counts down). */
  stun?: boolean;
  /** Multiplier on all damage the unit takes (0.6 = 40% less). Default 1. */
  damageTaken?: number;
  /** The buff is gone from this tick on. */
  untilTick: number;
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
  /** `crit`: a critical hit (for a bigger effect). */
  | { type: 'attack'; side: Side; ranged: boolean; fromX: number; fromY: number; toX: number; toY: number; crit?: boolean }
  | { type: 'death'; side: Side; kind: Entity['kind']; x: number; y: number }
  | { type: 'gameOver'; winner: Side }
  /** A unit was bought and sent. */
  | { type: 'unitSent'; side: Side; unit: UnitTypeId }
  /** The sim refused a command; `reason` says why (for HUD feedback). */
  | { type: 'commandRefused'; side: Side; command: Command; reason: RefusalReason }
  | { type: 'tierUnlocked'; side: Side; tier: Tier }
  | { type: 'payout'; side: Side; amount: number }
  | { type: 'creepWave' }
  | { type: 'bounty'; side: Side; amount: number; x: number; y: number }
  /** A spell was cast; it lands at `landTick`. Both players see it (the pending spell is in the state). */
  | { type: 'spellCast'; side: Side; source: AreaSource; x: number; y: number; landTick: number }
  /** A spell landed. `affected` = how many units it hit. */
  | { type: 'spellLanded'; side: Side; source: AreaSource; x: number; y: number; affected: number }
  | { type: 'heroSummoned'; side: Side; lane: LaneId; x: number; y: number }
  /** A hero died. It can be summoned again from `respawnTick`. */
  | { type: 'heroDied'; side: Side; x: number; y: number; respawnTick: number }
  /** `at`: where the hero is, or null if it levelled up while dead or not summoned. */
  | { type: 'heroLevelUp'; side: Side; level: number; at: Vec | null }
  /**
   * A hero cast an ability from (x, y). `points`: where it hit, in order (chain: the jump path).
   * `dirX`/`dirY`: unit vector it was aimed in (cone), else 0.
   */
  | {
      type: 'heroAbility';
      side: Side;
      hero: HeroId;
      ability: 'active' | 'ultimate';
      x: number;
      y: number;
      dirX: number;
      dirY: number;
      points: Vec[];
    };

export type RefusalReason =
  /** Not enough gold. */
  | 'gold'
  /** The unit's tier isn't unlocked yet, or a tier was skipped. */
  | 'locked'
  /** A tier unlock before its minimum game time. */
  | 'tooEarly'
  /** The spell is still on cooldown for this side. */
  | 'cooldown'
  /** Malformed or impossible (unknown unit, creeps, a tier already owned). */
  | 'invalid';

export interface PlayerState {
  gold: number;
  income: number;
  /** Highest unlocked unit tier. All tiers up to this one can be bought. */
  tier: Tier;
  /** Per spell: the tick from which this side can cast it again. */
  spellReadyTick: Record<SpellId, number>;
  hero: HeroState;
}

/** A player's hero across the whole game. Level and XP are kept through deaths. */
export interface HeroState {
  id: HeroId;
  level: number;
  /** Total XP earned (see HERO_RULES.xpToReach). */
  xp: number;
  /** Id of the hero's unit while it is on the map, otherwise null. */
  unitId: number | null;
  /** First tick the hero can be summoned (after a death). */
  readyTick: number;
  /** First tick the active ability / ultimate can be cast again. Keep counting while the hero is dead. */
  activeReadyTick: number;
  ultimateReadyTick: number;
}

/**
 * A cast spell that isn't over yet: waiting to land (tick < landTick), or a lingering area
 * (landTick <= tick < endTick). Coordinates are whole world units.
 */
export interface ActiveSpell {
  id: number;
  side: Side;
  source: AreaSource;
  /** Multiplier on damage and healing (a hero's ability power; 1 for player spells). */
  power: number;
  x: number;
  y: number;
  castTick: number;
  landTick: number;
  /** First tick the spell no longer does anything. landTick + 1 for a single hit. */
  endTick: number;
}

export interface GameState {
  tick: number;
  /** Internal state of the seeded RNG; part of the game state so it can be saved/synced. */
  rngState: number;
  nextId: number;
  units: Unit[];
  structures: Structure[];
  /** Spells cast and not over yet (waiting to land, or lingering), oldest first. */
  spells: ActiveSpell[];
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
