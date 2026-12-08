import { HERO_RULES, HEROES, isHeroType, SIM, type HeroActive } from '../config';
import { edgeDistance, nearestEnemyUnit } from './combat';
import { enemiesInCircle, enemiesInCone, magicDamage } from './effects';
import { abilityCooldownTicks, abilityPower, heroUnit } from './heroes';
import { length } from './math';
import { addBuff, isStunned } from './units';
import { SIDES, type GameState, type Side, type Unit, type Vec } from './types';

// Hero actives: cast automatically when their rule is met (see HeroActive in config).
// Both heroes decide from the same snapshot first, then the casts are applied, so neither side
// gets an edge from going first.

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

/** Called once per tick, after attacks and spells have landed. */
export function updateHeroAbilities(state: GameState): void {
  const casts = SIDES.map((side) => planActive(state, side)).filter((c): c is PlannedCast => c !== null);
  for (const cast of casts) applyCast(state, cast);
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

function findEntity(state: GameState, id: number) {
  return state.units.find((u) => u.id === id) ?? state.structures.find((s) => s.id === id && s.alive);
}
