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
  laneWidth: 90,
  /** Distance of the edge lanes from the map border. */
  edgeInset: 90,
  /** Radius of each base area (drawn), and where units spawn from. */
  baseRadius: 120,
  /** Units get a random sideways offset within ±this, so they don't walk in single file. */
  laneSpread: 24,
};

export const ECONOMY = {
  startGold: 100,
  startIncome: 10,
  /** Seconds between income payouts. */
  payoutInterval: 10,
};

/** Every unit fills one of four roles. Roles keep their counters at every tier:
 *  melee beats ranged, ranged beats tank, tank beats melee; raiders are fast tower breakers. */
export type UnitRole = 'melee' | 'ranged' | 'tank' | 'raider';
/** Role order in the HUD; hotkeys 1-4 buy these roles from the tier on show. */
export const ROLES: readonly UnitRole[] = ['melee', 'ranged', 'tank', 'raider'];

export type Tier = 1 | 2 | 3;
export const TIERS: readonly Tier[] = [1, 2, 3];

export const TIER_UNLOCKS: Record<Tier, { cost: number; availableAtSeconds: number }> = {
  /** Tier 1 is open from the start. Tiers unlock in order; unlocking gives no income. */
  1: { cost: 0, availableAtSeconds: 0 },
  2: { cost: 200, availableAtSeconds: 180 },
  3: { cost: 450, availableAtSeconds: 420 },
};

export type UnitTypeId =
  | 'grunt' | 'archer' | 'knight' | 'wolf'
  | 'berserker' | 'crossbow' | 'ogre' | 'warg'
  | 'champion' | 'sorcerer' | 'golem' | 'drake'
  | 'creep';

export interface UnitStats {
  name: string;
  /** 1-3 for buyable units, 0 for creeps (never buyable). */
  tier: 0 | Tier;
  role: UnitRole;
  /** One-line description for the HUD card. */
  description: string;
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
  /** Flat damage taken off every hit this unit receives (see COMBAT.minDamageFraction). */
  armor: number;
}

export const UNITS: Record<UnitTypeId, UnitStats> = {
  // --- Tier 1 ---------------------------------------------------------------
  grunt: {
    name: 'Grunt', tier: 1, role: 'melee', description: 'Melee · beats Archers',
    cost: 20, incomeBonus: 2, bounty: 4,
    hp: 120, damage: 12, attackRange: 18, attackCooldown: 1.0, moveSpeed: 45, radius: 9, ranged: false, armor: 0,
  },
  archer: {
    name: 'Archer', tier: 1, role: 'ranged', description: 'Ranged · beats Knights',
    cost: 35, incomeBonus: 4, bounty: 6,
    hp: 90, damage: 16, attackRange: 90, attackCooldown: 1.0, moveSpeed: 42, radius: 8, ranged: true, armor: 0,
  },
  knight: {
    name: 'Knight', tier: 1, role: 'tank', description: 'Tank · beats Grunts',
    cost: 60, incomeBonus: 7, bounty: 10,
    hp: 400, damage: 16, attackRange: 20, attackCooldown: 1.3, moveSpeed: 36, radius: 12, ranged: false, armor: 0,
  },
  wolf: {
    name: 'Wolf', tier: 1, role: 'raider', description: 'Fast tower raider',
    cost: 25, incomeBonus: 3, bounty: 4,
    hp: 95, damage: 13, attackRange: 14, attackCooldown: 0.5, moveSpeed: 85, radius: 7, ranged: false, armor: 0,
  },

  // --- Tier 2: about 30% better per gold than Tier 1, plus armor ------------------
  berserker: {
    name: 'Berserker', tier: 2, role: 'melee', description: 'Melee · beats Crossbows',
    cost: 45, incomeBonus: 5, bounty: 9,
    hp: 228, damage: 23, attackRange: 18, attackCooldown: 1.0, moveSpeed: 45, radius: 10.5, ranged: false, armor: 2,
  },
  crossbow: {
    name: 'Crossbowman', tier: 2, role: 'ranged', description: 'Ranged · beats Ogres',
    cost: 80, incomeBonus: 8, bounty: 14,
    hp: 171, damage: 30, attackRange: 90, attackCooldown: 1.0, moveSpeed: 42, radius: 9.0, ranged: true, armor: 2,
  },
  ogre: {
    name: 'Ogre', tier: 2, role: 'tank', description: 'Tank · beats Berserkers',
    cost: 135, incomeBonus: 14, bounty: 22,
    hp: 730, damage: 29, attackRange: 20, attackCooldown: 1.3, moveSpeed: 36, radius: 14.0, ranged: false, armor: 2,
  },
  warg: {
    name: 'Warg Rider', tier: 2, role: 'raider', description: 'Fast tower raider',
    cost: 55, incomeBonus: 6, bounty: 9,
    hp: 180, damage: 25, attackRange: 14, attackCooldown: 0.5, moveSpeed: 85, radius: 8.0, ranged: false, armor: 2,
  },

  // --- Tier 3: stronger again, heavier armor ----------------------------------------
  champion: {
    name: 'Champion', tier: 3, role: 'melee', description: 'Melee · beats Sorcerers',
    cost: 90, incomeBonus: 9, bounty: 18,
    hp: 372, damage: 37, attackRange: 18, attackCooldown: 1.0, moveSpeed: 45, radius: 11.5, ranged: false, armor: 4.5,
  },
  sorcerer: {
    name: 'Sorcerer', tier: 3, role: 'ranged', description: 'Ranged · beats Golems',
    cost: 160, incomeBonus: 16, bounty: 28,
    hp: 307, damage: 55, attackRange: 90, attackCooldown: 1.0, moveSpeed: 42, radius: 10.5, ranged: true, armor: 4.5,
  },
  golem: {
    name: 'Stone Golem', tier: 3, role: 'tank', description: 'Tank · beats Champions',
    cost: 270, incomeBonus: 27, bounty: 45,
    hp: 1240, damage: 50, attackRange: 20, attackCooldown: 1.3, moveSpeed: 36, radius: 15.5, ranged: false, armor: 4.5,
  },
  drake: {
    name: 'Drake', tier: 3, role: 'raider', description: 'Fast tower raider',
    cost: 110, incomeBonus: 11, bounty: 18,
    hp: 294, damage: 40, attackRange: 14, attackCooldown: 0.5, moveSpeed: 85, radius: 9.0, ranged: false, armor: 4.5,
  },

  // --- Not buyable ---------------------------------------------------------------
  creep: {
    name: 'Creep', tier: 0, role: 'melee', description: 'Free lane wave',
    cost: 0, incomeBonus: 0, bounty: 2,
    hp: 90, damage: 9, attackRange: 16, attackCooldown: 1.0, moveSpeed: 40, radius: 7, ranged: false, armor: 0,
  },
};

/** The buyable unit of a given tier and role. */
export function unitFor(tier: Tier, role: UnitRole): UnitTypeId {
  const id = (Object.keys(UNITS) as UnitTypeId[]).find((k) => UNITS[k].tier === tier && UNITS[k].role === role);
  if (!id) throw new Error(`config: no tier ${tier} ${role} unit`);
  return id;
}

/** Buyable units per tier, in role order (matches hotkeys 1-4). */
export const UNITS_BY_TIER: Record<Tier, UnitTypeId[]> = {
  1: ROLES.map((r) => unitFor(1, r)),
  2: ROLES.map((r) => unitFor(2, r)),
  3: ROLES.map((r) => unitFor(3, r)),
};

export const CREEP_WAVES = {
  /** Seconds between waves. Both sides get a wave on every lane at the same time. */
  interval: 30,
  /** Seconds until the first wave. */
  firstWaveAt: 3,
  /** Units in each lane's wave. */
  composition: ['creep', 'creep', 'creep'] as UnitTypeId[],
};

export const COMBAT = {
  /** Units notice enemies (units or structures) within this distance and go fight them. */
  aggroRange: 110,
  /** A unit gives up chasing an enemy unit that gets further away than this. */
  leashRange: 170,
  /** However much armor a target has, a hit always does at least this fraction of its damage. */
  minDamageFraction: 0.25,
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
  tower: { hp: 650, radius: 18, damage: 60, attackRange: 125, attackCooldown: 1.2 },
  ancient: { hp: 3000, radius: 34, damage: 15, attackRange: 140, attackCooldown: 1.2 },
};

/**
 * Spells are gold sinks: they cost gold, give no income, and each has its own cooldown per side.
 * They affect units only, unless the spell says otherwise.
 */
export type SpellId = 'lightStrike' | 'frostField' | 'handOfGod' | 'battleRage';
/** Spell bar order; hotkeys A/S/D/F cast these. */
export const SPELL_ORDER: readonly SpellId[] = ['lightStrike', 'frostField', 'handOfGod', 'battleRage'];

/** What a spell does when it lands. One variant per kind of effect. */
export type SpellEffect =
  /** Damage to enemy units in the area: flat + a share of each unit's max HP. Ignores armor. */
  | { kind: 'damage'; flat: number; maxHpFraction: number }
  /**
   * Heals own units in the area (flat + a share of max HP) and repairs own towers in the area
   * (a share of their max HP). Never the Ancient, never a destroyed tower. Nobody goes over max HP.
   */
  | { kind: 'heal'; flat: number; maxHpFraction: number; towerFraction: number }
  /**
   * A temporary speed change on units in the area. Multipliers: 0.6 = 40% slower, 1.25 = 25% faster.
   * `duration` = seconds it lasts after the unit was last hit by the spell.
   */
  | { kind: 'buff'; targets: 'own' | 'enemy'; moveSpeed: number; attackSpeed: number; duration: number };

/**
 * A circular area effect, telegraphed to both players while it waits to land.
 * Player spells are these; so are area hero abilities (Skyfall).
 */
export interface AreaEffectStats {
  /** Area of effect, in world units. */
  radius: number;
  /** Seconds between the cast and the effect. The area is shown to both players meanwhile. 0 = instant. */
  delay: number;
  /** Seconds the area stays after landing, applying its effect every tick. 0 = a single hit. */
  lingers: number;
  effect: SpellEffect;
}

export interface SpellStats extends AreaEffectStats {
  name: string;
  /** One-line description for the HUD. */
  description: string;
  /** Seconds before the same side can cast this spell again. */
  cooldown: number;
  /** Gold cost rises with game time: base + perMinute * whole minutes played, capped at max. */
  cost: { base: number; perMinute: number; max: number };
}

export const SPELLS: Record<SpellId, SpellStats> = {
  lightStrike: {
    name: 'Light Strike',
    description: 'Delayed blast: damages enemy units in the area',
    radius: 60,
    delay: 1.25,
    lingers: 0,
    cooldown: 30,
    cost: { base: 50, perMinute: 10, max: 150 },
    effect: { kind: 'damage', flat: 60, maxHpFraction: 0.15 },
  },
  frostField: {
    name: 'Frost Field',
    description: 'Icy ground: enemy units in it move and attack slower',
    radius: 80,
    delay: 0,
    lingers: 5,
    cooldown: 25,
    cost: { base: 40, perMinute: 8, max: 120 },
    // Re-applied every tick while a unit stands in the field; wears off half a second after it leaves.
    effect: { kind: 'buff', targets: 'enemy', moveSpeed: 0.6, attackSpeed: 0.7, duration: 0.5 },
  },
  handOfGod: {
    name: 'Hand of God',
    description: 'Heals your units and repairs your towers in the area',
    radius: 80,
    delay: 0,
    lingers: 0,
    cooldown: 40,
    cost: { base: 60, perMinute: 10, max: 180 },
    effect: { kind: 'heal', flat: 60, maxHpFraction: 0.2, towerFraction: 0.2 },
  },
  battleRage: {
    name: 'Battle Rage',
    description: 'Your units in the area attack and move faster for a while',
    radius: 80,
    delay: 0,
    lingers: 0,
    cooldown: 35,
    cost: { base: 50, perMinute: 10, max: 150 },
    effect: { kind: 'buff', targets: 'own', moveSpeed: 1.25, attackSpeed: 1.4, duration: 8 },
  },
};

// --- Heroes ------------------------------------------------------------------------
// Each player picks one hero before the match. It is summoned onto a lane like a unit, fights with the
// normal unit AI, levels up from kills near it, and keeps its level when it dies and respawns.
// All numbers are rough placeholders for now.

/** Strength -> max HP and HP regen. Agility -> attack speed and armor. Intelligence -> ability power and cooldowns. */
export type Attribute = 'str' | 'agi' | 'int';
export const ATTRIBUTE_NAMES: Record<Attribute, string> = { str: 'Strength', agi: 'Agility', int: 'Intelligence' };

export type HeroId = 'gorran' | 'vessa' | 'thundershade';
/** Pick screen order. */
export const HERO_ORDER: readonly HeroId[] = ['gorran', 'vessa', 'thundershade'];

export interface HeroAbilityInfo {
  name: string;
  description: string;
}

/** Passives work on every attack the hero makes. Their extra hits are attack damage, so armor applies. */
export type HeroPassive = HeroAbilityInfo &
  (
    /** Hits enemy units within `radius` of the target for `fraction` of the attack's damage. */
    | { kind: 'cleave'; fraction: number; radius: number }
    /** `chance` (0..1) per attack to deal `multiplier` x damage. */
    | { kind: 'crit'; chance: number; multiplier: number }
    /** The attack also hits the nearest other enemy unit within `range` of the target, for `fraction` of the damage. */
    | { kind: 'bounce'; fraction: number; range: number }
  );

/**
 * Actives are cast automatically when their rule is met: at least `minTargets` enemy units in the
 * area, or the enemy hero in it if `castOnHero`. Damage ignores armor and grows with intelligence;
 * intelligence also shortens `cooldown` (see HERO_RULES.attributeEffects).
 */
export type HeroActive = HeroAbilityInfo & {
  cooldown: number;
  minTargets: number;
  castOnHero: boolean;
} & (
    /** Damages and stuns enemy units within `radius` of the hero. */
    | { kind: 'slam'; radius: number; damage: number; stunSeconds: number }
    /** Damages enemy units in a cone toward the hero's target: `range` long, `angle` degrees wide. */
    | { kind: 'cone'; range: number; angle: number; damage: number }
    /**
     * Lightning from the hero's target to the nearest enemy unit within `jumpRange` not hit yet, and so on:
     * up to `targets` units. Each jump does `falloff` x the previous jump's damage.
     */
    | { kind: 'chain'; targets: number; jumpRange: number; damage: number; falloff: number }
  );

/**
 * Ultimates are cast automatically like actives: at least `minTargets` enemy units in range, or the
 * enemy hero if `castOnHero`. Intelligence shortens `cooldown` and strengthens area damage.
 */
export type HeroUltimate = HeroAbilityInfo & {
  cooldown: number;
  minTargets: number;
  castOnHero: boolean;
} & (
    /**
     * Buffs the hero for `duration` seconds once enough enemies are within `triggerRadius`.
     * `damageTaken`: multiplier on all damage the hero takes (0.6 = 40% less).
     */
    | { kind: 'selfBuff'; triggerRadius: number; duration: number; attackSpeed: number; moveSpeed: number; damageTaken: number }
    /**
     * A telegraphed area, like a player spell, aimed at the densest group of enemies within `castRange`
     * of the hero. Damage and healing are multiplied by the hero's ability power.
     */
    | { kind: 'area'; castRange: number; area: AreaEffectStats }
  );

export interface HeroStats {
  name: string;
  /** Short role line for the pick screen. */
  title: string;
  /** The primary attribute also adds attack damage (see HERO_RULES.attributeEffects). */
  primary: Attribute;
  ranged: boolean;
  /** Stats before attributes. Attributes add on top (see heroStatsAt in sim/heroes.ts). */
  baseHp: number;
  baseDamage: number;
  baseArmor: number;
  /** HP per second. */
  baseRegen: number;
  /** Seconds between attacks before agility. */
  baseAttackCooldown: number;
  attackRange: number;
  moveSpeed: number;
  radius: number;
  /** Value at level 1 and gain per level. */
  attributes: Record<Attribute, { base: number; perLevel: number }>;
  /** Passive from level 1, active from level 3 (see HERO_RULES.activeLevel), ultimate from level 6. */
  abilities: { passive: HeroPassive; active: HeroActive; ultimate: HeroUltimate };
}

export const HEROES: Record<HeroId, HeroStats> = {
  gorran: {
    name: 'Gorran Hellforged',
    title: 'Strength · melee brawler',
    primary: 'str',
    ranged: false,
    baseHp: 600, baseDamage: 20, baseArmor: 2.5, baseRegen: 1,
    baseAttackCooldown: 1.6, attackRange: 20, moveSpeed: 44, radius: 14,
    attributes: { str: { base: 24, perLevel: 3 }, agi: { base: 14, perLevel: 1.5 }, int: { base: 14, perLevel: 1.2 } },
    abilities: {
      passive: {
        name: 'Sweeping Blows', description: 'Part of each hit also strikes enemies around the target.',
        kind: 'cleave', fraction: 0.45, radius: 50,
      },
      active: {
        name: 'Quake Slam', description: 'Slams the ground, stunning nearby enemies.',
        kind: 'slam', radius: 75, damage: 50, stunSeconds: 1.5, cooldown: 14, minTargets: 3, castOnHero: true,
      },
      ultimate: {
        name: 'Hellfire Fury', description: 'Takes less damage and attacks faster for a few seconds.',
        kind: 'selfBuff', triggerRadius: 90, duration: 8, attackSpeed: 1.5, moveSpeed: 1.1, damageTaken: 0.6,
        cooldown: 50, minTargets: 4, castOnHero: true,
      },
    },
  },
  vessa: {
    name: 'Vessa Nightbow',
    title: 'Agility · ranged archer',
    primary: 'agi',
    ranged: true,
    baseHp: 250, baseDamage: 14, baseArmor: 0, baseRegen: 0.5,
    baseAttackCooldown: 1.1, attackRange: 110, moveSpeed: 46, radius: 11,
    attributes: { str: { base: 16, perLevel: 1.8 }, agi: { base: 24, perLevel: 3 }, int: { base: 14, perLevel: 1.4 } },
    abilities: {
      passive: {
        name: 'Keen Eye', description: 'Each shot has a chance to deal critical damage.',
        kind: 'crit', chance: 0.2, multiplier: 2,
      },
      active: {
        name: 'Arrow Fan', description: 'Looses arrows that hit every enemy in a cone ahead.',
        kind: 'cone', range: 170, angle: 50, damage: 70, cooldown: 10, minTargets: 3, castOnHero: true,
      },
      ultimate: {
        name: 'Hail of Arrows', description: 'Attacks much faster for a few seconds.',
        kind: 'selfBuff', triggerRadius: 130, duration: 6, attackSpeed: 2.2, moveSpeed: 1, damageTaken: 1,
        cooldown: 45, minTargets: 4, castOnHero: true,
      },
    },
  },
  thundershade: {
    name: 'Thundershade',
    title: 'Intelligence · ranged caster',
    primary: 'int',
    ranged: true,
    baseHp: 260, baseDamage: 12, baseArmor: 0, baseRegen: 0.5,
    baseAttackCooldown: 1.3, attackRange: 100, moveSpeed: 44, radius: 11,
    attributes: { str: { base: 17, perLevel: 1.8 }, agi: { base: 14, perLevel: 1.4 }, int: { base: 25, perLevel: 3.2 } },
    abilities: {
      passive: {
        name: 'Arcing Bolts', description: 'Attacks jump to one more enemy nearby.',
        kind: 'bounce', fraction: 0.6, range: 90,
      },
      active: {
        name: 'Storm Chain', description: 'Lightning that leaps between several enemies.',
        kind: 'chain', targets: 5, jumpRange: 110, damage: 70, falloff: 0.85, cooldown: 10.5, minTargets: 2, castOnHero: true,
      },
      ultimate: {
        name: 'Skyfall', description: 'Calls down a large, telegraphed strike after a delay.',
        kind: 'area', castRange: 260,
        area: { radius: 100, delay: 1.5, lingers: 0, effect: { kind: 'damage', flat: 140, maxHpFraction: 0.1 } },
        cooldown: 60, minTargets: 4, castOnHero: true,
      },
    },
  },
};

/** True for a hero's unit type (a unit's `type` is its hero id for heroes). */
export function isHeroType(type: string): type is HeroId {
  return Object.hasOwn(HEROES, type);
}

export const HERO_RULES = {
  maxLevel: 10,
  /** Levels at which the active ability and the ultimate unlock. */
  activeLevel: 3,
  ultimateLevel: 6,
  /** Total XP needed to reach each level, indexed by level (index 0 unused, level 1 = 0 XP). */
  xpToReach: [0, 0, 280, 700, 1260, 1960, 2800, 3780, 4900, 6160, 7560],
  /** A hero gains full XP when an enemy dies within this distance of it, whoever got the kill. */
  xpRadius: 150,
  /**
   * Share of the XP a hero gets for enemies dying anywhere else: farther away, on another lane, or while the
   * hero is dead or not summoned yet. Keeps a hero on a quiet lane (or waiting to respawn) from falling far behind.
   */
  xpShareAway: 0.5,
  /** XP for an enemy unit or creep dying nearby = its gold bounty x this. */
  xpPerBountyGold: 2,
  /** XP for an enemy hero dying nearby. */
  heroKillXp: { base: 60, perLevel: 20 },
  /** XP for an enemy tower destroyed nearby. */
  towerXp: 120,
  /** Gold for the side that kills a hero. */
  heroBounty: { base: 40, perLevel: 15 },
  /** Seconds before a dead hero can be summoned again. */
  respawnSeconds: { base: 8, perLevel: 2 },
  attributeEffects: {
    hpPerStr: 20,
    /** HP per second. */
    regenPerStr: 0.1,
    /** Attack speed +1% per point. */
    attackSpeedPerAgi: 0.01,
    armorPerAgi: 0.15,
    /** Attack damage per point of the hero's primary attribute. */
    damagePerPrimary: 1,
    /** Ability damage +1% per point of intelligence. */
    abilityPowerPerInt: 0.01,
    /** Ability cooldowns -0.5% per point of intelligence, at most maxCooldownReduction. */
    cooldownReductionPerInt: 0.005,
    maxCooldownReduction: 0.4,
  },
};

export type AiDifficulty = 'easy' | 'normal' | 'hard';

export interface AiLevel {
  /** Seconds between AI decisions. Slower = more gold piles up unspent. */
  thinkInterval: number;
  /** Most units bought per decision. */
  maxBuysPerThink: number;
  /** Chance per decision to save up for the unit it wants instead of buying something cheaper. */
  saveChance: number;
  /** Chance a decision uses lane analysis; otherwise the lane is random. */
  smartLaneChance: number;
  /** How much the AI cares about defending lanes where it's losing (vs pushing weak enemy towers). */
  defendWeight: number;
  pushWeight: number;
  /** Random noise added to each lane's score; higher = less predictable. */
  laneNoise: number;
  /** Seconds the AI waits, once its hero can be summoned, before summoning it. */
  heroSummonDelay: number;
}

export const AI: { difficulty: AiDifficulty; levels: Record<AiDifficulty, AiLevel> } = {
  /** Default difficulty. Override in the browser with ?ai=easy|normal|hard. */
  difficulty: 'normal',
  levels: {
    easy: { thinkInterval: 4, maxBuysPerThink: 1, saveChance: 0.1, smartLaneChance: 0.4, defendWeight: 0.6, pushWeight: 0.4, laneNoise: 0.6, heroSummonDelay: 6 },
    normal: { thinkInterval: 2, maxBuysPerThink: 2, saveChance: 0.3, smartLaneChance: 0.75, defendWeight: 1, pushWeight: 0.7, laneNoise: 0.35, heroSummonDelay: 2 },
    hard: { thinkInterval: 1, maxBuysPerThink: 4, saveChance: 0.45, smartLaneChance: 0.95, defendWeight: 1.2, pushWeight: 1, laneNoise: 0.15, heroSummonDelay: 0 },
  },
};
