import { HERO_RULES, HEROES, isHeroType, SIM, type Attribute, type HeroId } from '../config';
import { length } from './math';
import { spawnAt } from './units';
import type { CombatStats, GameState, HeroState, LaneId, Side, Unit } from './types';

// Heroes: one per player, summoned onto a lane, fighting with the normal unit AI.
// The hero's lasting state (level, XP, respawn timer) is in PlayerState.hero; while it's on the map
// it is also a Unit whose `type` is the hero id.

export { isHeroType };

export function isHero(u: Unit): boolean {
  return isHeroType(u.type);
}

/** Attribute values at a level: base + perLevel for every level above 1. */
export function heroAttributes(id: HeroId, level: number): Record<Attribute, number> {
  const a = HEROES[id].attributes;
  const at = (attr: Attribute) => a[attr].base + a[attr].perLevel * (level - 1);
  return { str: at('str'), agi: at('agi'), int: at('int') };
}

/**
 * A hero's stats at a level. Strength adds HP and regen, agility adds attack speed and armor,
 * and the primary attribute adds attack damage. Intelligence does nothing until abilities exist.
 */
export function heroStatsAt(id: HeroId, level: number): { maxHp: number; stats: CombatStats } {
  const h = HEROES[id];
  const fx = HERO_RULES.attributeEffects;
  const attr = heroAttributes(id, level);
  return {
    maxHp: Math.round(h.baseHp + attr.str * fx.hpPerStr),
    stats: {
      damage: Math.round(h.baseDamage + attr[h.primary] * fx.damagePerPrimary),
      attackRange: h.attackRange,
      attackCooldown: h.baseAttackCooldown / (1 + attr.agi * fx.attackSpeedPerAgi),
      moveSpeed: h.moveSpeed,
      armor: h.baseArmor + attr.agi * fx.armorPerAgi,
      ranged: h.ranged,
      regen: h.baseRegen + attr.str * fx.regenPerStr,
    },
  };
}

/** The hero's unit, if it's on the map. */
export function heroUnit(state: GameState, side: Side): Unit | undefined {
  const id = state.players[side].hero.unitId;
  return id === null ? undefined : state.units.find((u) => u.id === id);
}

/** Puts the hero on a lane at its current level. The command has already been checked. */
export function summonHero(state: GameState, side: Side, lane: LaneId): void {
  const hero = state.players[side].hero;
  const { maxHp, stats } = heroStatsAt(hero.id, hero.level);
  const unit = spawnAt(state, side, hero.id, lane, maxHp, HEROES[hero.id].radius, stats);
  hero.unitId = unit.id;
  state.events.push({ type: 'heroSummoned', side, lane, x: unit.x, y: unit.y });
}

/** A hero unit died: start its respawn timer and pay the killer side its bounty. */
export function onHeroDied(state: GameState, u: Unit, killer: Side): void {
  const hero = state.players[u.side].hero;
  hero.unitId = null;
  hero.readyTick = state.tick + Math.round(respawnSeconds(hero.level) * SIM.tickRate);
  state.events.push({ type: 'heroDied', side: u.side, x: u.x, y: u.y, respawnTick: hero.readyTick });

  const bounty = HERO_RULES.heroBounty.base + HERO_RULES.heroBounty.perLevel * hero.level;
  state.players[killer].gold += bounty;
  state.events.push({ type: 'bounty', side: killer, amount: bounty, x: u.x, y: u.y });
  awardXp(state, killer, HERO_RULES.heroKillXp.base + HERO_RULES.heroKillXp.perLevel * hero.level, u.x, u.y);
}

export function respawnSeconds(level: number): number {
  return HERO_RULES.respawnSeconds.base + HERO_RULES.respawnSeconds.perLevel * level;
}

/**
 * Gives `side`'s hero XP for an enemy that died at (x, y): all of it if the hero is alive on the map
 * within xpRadius, otherwise the xpShareAway part (also while dead or not summoned yet).
 * Levels up as many times as the XP allows.
 */
export function awardXp(state: GameState, side: Side, amount: number, x: number, y: number): void {
  const unit = heroUnit(state, side);
  const near = unit !== undefined && unit.hp > 0 && length(unit.x - x, unit.y - y) <= HERO_RULES.xpRadius;
  const hero = state.players[side].hero;
  hero.xp += near ? amount : amount * HERO_RULES.xpShareAway;
  while (hero.level < HERO_RULES.maxLevel && hero.xp >= HERO_RULES.xpToReach[hero.level + 1]) {
    levelUp(state, side, hero, unit);
  }
}

/**
 * Raises the level. If the hero is on the map its stats are recomputed and it gains the extra max HP;
 * if not, it simply comes back at the new level when summoned.
 */
function levelUp(state: GameState, side: Side, hero: HeroState, unit: Unit | undefined): void {
  hero.level++;
  if (unit) {
    const { maxHp, stats } = heroStatsAt(hero.id, hero.level);
    unit.hp += maxHp - unit.maxHp;
    unit.maxHp = maxHp;
    unit.stats = stats;
  }
  state.events.push({ type: 'heroLevelUp', side, level: hero.level, at: unit ? { x: unit.x, y: unit.y } : null });
}

/** Ability damage multiplier from intelligence (1 = no bonus). */
export function abilityPower(hero: HeroState): number {
  return 1 + heroAttributes(hero.id, hero.level).int * HERO_RULES.attributeEffects.abilityPowerPerInt;
}

/** An ability cooldown in ticks, shortened by intelligence (capped). */
export function abilityCooldownTicks(hero: HeroState, seconds: number): number {
  const fx = HERO_RULES.attributeEffects;
  const reduction = Math.min(fx.maxCooldownReduction, heroAttributes(hero.id, hero.level).int * fx.cooldownReductionPerInt);
  return Math.round(seconds * (1 - reduction) * SIM.tickRate);
}

/** XP progress within the current level, 0..1 (1 at max level). For the HUD. */
export function levelProgress(hero: HeroState): number {
  if (hero.level >= HERO_RULES.maxLevel) return 1;
  const from = HERO_RULES.xpToReach[hero.level];
  const to = HERO_RULES.xpToReach[hero.level + 1];
  return (hero.xp - from) / (to - from);
}
