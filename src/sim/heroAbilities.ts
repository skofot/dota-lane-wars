import { HERO_RULES, HEROES, isHeroType, SIM, type HeroActive, type HeroUltimate } from '../config';
import { edgeDistance, nearestEnemyUnit } from './combat';
import { enemiesInCircle, enemiesInCone, magicDamage } from './effects';
import { abilityCooldownTicks, abilityPower, heroUnit } from './heroes';
import { length } from './math';
import { startArea } from './spells';
import { addBuff, isStunned } from './units';
import { SIDES, type GameState, type Side, type Unit, type Vec } from './types';

// Hero actives and ultimates: cast automatically when their rule is met (see HeroActive and
// HeroUltimate in config). Both heroes decide from the same snapshot first, then the casts are
// applied, so neither side gets an edge from going first.

interface PlannedCast {
  side: Side;
  hero: Unit;
  active: HeroActive;
  /** Units hit, with the damage each takes (before ability power). */
  victims: { unit: Unit; damage: number }[];
  /** Aim direction (cone), else 0, 0. */
  dirX: number;
  dirY: number;
}

interface PlannedUltimate {
  side: Side;
  hero: Unit;
  ultimate: HeroUltimate;
  /** Where an area ultimate is aimed (whole world units). Unused for self-buffs. */
  x: number;
  y: number;
}

/** Called once per tick, after attacks and spells have landed. */
export function updateHeroAbilities(state: GameState): void {
  const actives = SIDES.map((side) => planActive(state, side));
  const ultimates = SIDES.map((side) => planUltimate(state, side));
  for (const cast of actives) if (cast) applyCast(state, cast);
  for (const cast of ultimates) if (cast) applyUltimate(state, cast);
}

/** Seconds until `side`'s ultimate can be cast again (0 if ready, whether or not it's unlocked). */
export function ultimateCooldownLeft(state: GameState, side: Side): number {
  return Math.max(0, state.players[side].hero.ultimateReadyTick - state.tick) / SIM.tickRate;
}

/** Seconds until `side`'s active can be cast again (0 if ready, whether or not it's unlocked). */
export function activeCooldownLeft(state: GameState, side: Side): number {
  return Math.max(0, state.players[side].hero.activeReadyTick - state.tick) / SIM.tickRate;
}

function planActive(state: GameState, side: Side): PlannedCast | null {
  const heroState = state.players[side].hero;
  const hero = heroUnit(state, side);
  if (!hero || hero.hp <= 0 || isStunned(hero)) return null;
  if (heroState.level < HERO_RULES.activeLevel || state.tick < heroState.activeReadyTick) return null;

  const active = HEROES[heroState.id].abilities.active;
  let victims: PlannedCast['victims'] = [];
  let dirX = 0;
  let dirY = 0;

  switch (active.kind) {
    case 'slam':
      victims = enemiesInCircle(state, side, hero.x, hero.y, active.radius).map((unit) => ({ unit, damage: active.damage }));
      break;

    case 'cone': {
      // Aimed at whatever the hero is attacking (unit or structure).
      const target = hero.targetId !== null ? findEntity(state, hero.targetId) : undefined;
      if (!target) return null;
      const dist = length(target.x - hero.x, target.y - hero.y);
      if (dist === 0) return null;
      dirX = (target.x - hero.x) / dist;
      dirY = (target.y - hero.y) / dist;
      victims = enemiesInCone(state, side, hero.x, hero.y, dirX, dirY, active.range, active.angle).map((unit) => ({
        unit,
        damage: active.damage,
      }));
      break;
    }

    case 'chain': {
      // Starts on the unit the hero is attacking, if it's in range, then jumps to the nearest new enemy.
      const first = hero.targetId !== null ? state.units.find((u) => u.id === hero.targetId) : undefined;
      if (!first || first.hp <= 0 || edgeDistance(hero, first) > hero.stats.attackRange + 30) return null;
      const hit = new Set<Unit>([first]);
      let damage = active.damage;
      victims = [{ unit: first, damage }];
      let last = first;
      while (victims.length < active.targets) {
        const next = nearestEnemyUnit(state, last, side, active.jumpRange, (u) => !hit.has(u));
        if (!next) break;
        damage *= active.falloff;
        victims.push({ unit: next, damage });
        hit.add(next);
        last = next;
      }
      break;
    }
  }

  const hitsHero = active.castOnHero && victims.some((v) => isHeroType(v.unit.type));
  if (victims.length < active.minTargets && !hitsHero) return null;
  return { side, hero, active, victims, dirX, dirY };
}

function applyCast(state: GameState, cast: PlannedCast): void {
  const heroState = state.players[cast.side].hero;
  const power = abilityPower(heroState);
  const stunTicks = cast.active.kind === 'slam' ? Math.round(cast.active.stunSeconds * SIM.tickRate) : 0;

  for (const { unit, damage } of cast.victims) {
    magicDamage(unit, damage * power);
    if (stunTicks > 0) {
      addBuff(unit, { source: `${heroState.id}:active`, moveSpeed: 1, attackSpeed: 1, stun: true, untilTick: state.tick + stunTicks });
    }
  }
  heroState.activeReadyTick = state.tick + abilityCooldownTicks(heroState, cast.active.cooldown);

  const points: Vec[] = cast.victims.map((v) => ({ x: v.unit.x, y: v.unit.y }));
  state.events.push({
    type: 'heroAbility',
    side: cast.side,
    hero: heroState.id,
    ability: 'active',
    x: cast.hero.x,
    y: cast.hero.y,
    dirX: cast.dirX,
    dirY: cast.dirY,
    points,
  });
}

function planUltimate(state: GameState, side: Side): PlannedUltimate | null {
  const heroState = state.players[side].hero;
  const hero = heroUnit(state, side);
  if (!hero || hero.hp <= 0 || isStunned(hero)) return null;
  if (heroState.level < HERO_RULES.ultimateLevel || state.tick < heroState.ultimateReadyTick) return null;

  const ultimate = HEROES[heroState.id].abilities.ultimate;
  const worthIt = (enemies: Unit[]) =>
    enemies.length >= ultimate.minTargets || (ultimate.castOnHero && enemies.some((u) => isHeroType(u.type)));

  if (ultimate.kind === 'selfBuff') {
    const near = enemiesInCircle(state, side, hero.x, hero.y, ultimate.triggerRadius);
    return worthIt(near) ? { side, hero, ultimate, x: hero.x, y: hero.y } : null;
  }

  // Area: centre it on the enemy unit (within cast range) with the most enemies around it.
  // The enemy hero counts extra when the ultimate is meant for heroes. Ties go to the earlier unit.
  const radius = ultimate.area.radius;
  let best: { x: number; y: number; enemies: Unit[]; score: number } | null = null;
  for (const c of state.units) {
    if (c.side === side || c.hp <= 0 || length(c.x - hero.x, c.y - hero.y) > ultimate.castRange) continue;
    const enemies = enemiesInCircle(state, side, c.x, c.y, radius);
    const hasHero = enemies.some((u) => isHeroType(u.type));
    const score = enemies.length + (ultimate.castOnHero && hasHero ? ultimate.minTargets : 0);
    if (!best || score > best.score) best = { x: c.x, y: c.y, enemies, score };
  }
  if (!best || !worthIt(best.enemies)) return null;
  return { side, hero, ultimate, x: Math.round(best.x), y: Math.round(best.y) };
}

function applyUltimate(state: GameState, cast: PlannedUltimate): void {
  const heroState = state.players[cast.side].hero;
  const ult = cast.ultimate;

  if (ult.kind === 'selfBuff') {
    addBuff(cast.hero, {
      source: `${heroState.id}:ultimate`,
      moveSpeed: ult.moveSpeed,
      attackSpeed: ult.attackSpeed,
      damageTaken: ult.damageTaken,
      untilTick: state.tick + Math.round(ult.duration * SIM.tickRate),
    });
  } else {
    startArea(state, cast.side, { kind: 'hero', hero: heroState.id }, abilityPower(heroState), cast.x, cast.y);
  }
  heroState.ultimateReadyTick = state.tick + abilityCooldownTicks(heroState, ult.cooldown);

  state.events.push({
    type: 'heroAbility',
    side: cast.side,
    hero: heroState.id,
    ability: 'ultimate',
    x: cast.hero.x,
    y: cast.hero.y,
    dirX: 0,
    dirY: 0,
    points: ult.kind === 'area' ? [{ x: cast.x, y: cast.y }] : [],
  });
}

function findEntity(state: GameState, id: number) {
  return state.units.find((u) => u.id === id) ?? state.structures.find((s) => s.id === id && s.alive);
}
