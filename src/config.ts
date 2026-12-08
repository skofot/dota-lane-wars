// All balance numbers and tunable values live here.
// Logic files read from this; change values here without touching logic.

export const SIM = {
  /** Simulation ticks per second. The sim always advances in steps of 1 / tickRate seconds. */
  tickRate: 20,
  /** Seed for the sim's random number generator (same seed + same commands = same game). */
  seed: 1337,
};

export const MAP = {
  /** The world is a square of size x size world units. (0,0) is top-left. */
  size: 1000,
  /** Visual width of a lane, in world units. */
  laneWidth: 56,
  /** Distance of the edge lanes from the map border. */
  edgeInset: 90,
  /** Radius of each base area (drawn), and where units spawn from. */
  baseRadius: 120,
  /** Units get a random sideways offset within ±this, so they don't walk in single file. */
  laneSpread: 14,
};

export type UnitTypeId = 'grunt';

export interface UnitStats {
  name: string;
  cost: number;
  incomeBonus: number;
  hp: number;
  damage: number;
  /** World units. */
  attackRange: number;
  /** Seconds between attacks. */
  attackCooldown: number;
  /** World units per second. */
  moveSpeed: number;
  /** Body radius, for drawing and spacing. */
  radius: number;
  /** Ranged units fire a visible projectile; melee units hit directly. */
  ranged: boolean;
}

export const UNITS: Record<UnitTypeId, UnitStats> = {
  grunt: {
    name: 'Grunt',
    cost: 20,
    incomeBonus: 2,
    hp: 120,
    damage: 12,
    attackRange: 18,
    attackCooldown: 1.0,
    moveSpeed: 45,
    radius: 9,
    ranged: false,
  },
};

export const COMBAT = {
  /** Units notice enemies (units or structures) within this distance and go fight them. */
  aggroRange: 110,
  /** A unit gives up chasing an enemy unit that gets further away than this. */
  leashRange: 170,
};

export interface StructureStats {
  hp: number;
  radius: number;
  damage: number;
  attackRange: number;
  /** Seconds between attacks. */
  attackCooldown: number;
}

export const STRUCTURES: {
  towerLanePositions: number[];
  tower: StructureStats;
  ancient: StructureStats;
} = {
  /** Where each side's towers stand, as a fraction (0..1) of the lane's length measured from their own base. */
  towerLanePositions: [0.36, 0.2], // [outer, inner]
  tower: { hp: 800, radius: 18, damage: 40, attackRange: 125, attackCooldown: 1.0 },
  ancient: { hp: 3000, radius: 34, damage: 15, attackRange: 140, attackCooldown: 1.2 },
};
