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

export const ECONOMY = {
  startGold: 100,
  startIncome: 10,
  /** Seconds between income payouts. */
  payoutInterval: 10,
};

export type UnitTypeId = 'grunt' | 'archer' | 'knight' | 'wolf';

/** Order of units in the HUD; hotkeys 1-4 follow this order. */
export const UNIT_ORDER: readonly UnitTypeId[] = ['grunt', 'archer', 'knight', 'wolf'];

export interface UnitStats {
  name: string;
  /** One-line role description for the HUD. */
  role: string;
  cost: number;
  /** Permanent income gained by whoever sends this unit. */
  incomeBonus: number;
  /** Gold the enemy gets for killing it. */
  bounty: number;
  hp: number;
  damage: number;
  /** World units, edge to edge. */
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
    role: 'Cheap melee',
    cost: 20,
    incomeBonus: 2,
    bounty: 4,
    hp: 120,
    damage: 12,
    attackRange: 18,
    attackCooldown: 1.0,
    moveSpeed: 45,
    radius: 9,
    ranged: false,
  },
  archer: {
    name: 'Archer',
    role: 'Ranged, fragile',
    cost: 35,
    incomeBonus: 4,
    bounty: 6,
    hp: 80,
    damage: 16,
    attackRange: 90,
    attackCooldown: 1.2,
    moveSpeed: 42,
    radius: 8,
    ranged: true,
  },
  knight: {
    name: 'Knight',
    role: 'Tank, soaks towers',
    cost: 60,
    incomeBonus: 7,
    bounty: 10,
    hp: 420,
    damage: 16,
    attackRange: 20,
    attackCooldown: 1.3,
    moveSpeed: 36,
    radius: 12,
    ranged: false,
  },
  wolf: {
    name: 'Wolf',
    role: 'Fast runner',
    cost: 25,
    incomeBonus: 3,
    bounty: 4,
    hp: 75,
    damage: 7,
    attackRange: 14,
    attackCooldown: 0.55,
    moveSpeed: 85,
    radius: 7,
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
