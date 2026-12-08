import { length } from './math';
import type { GameState, Side, Unit } from './types';

// Area and damage helpers shared by player spells and hero abilities.

/** Living units touching the circle (their body overlaps it, not just their centre inside it). */
export function unitsInCircle(state: GameState, x: number, y: number, radius: number): Unit[] {
  return state.units.filter((u) => u.hp > 0 && length(u.x - x, u.y - y) <= radius + u.radius);
}

/** Living units of the other side touching the circle. */
export function enemiesInCircle(state: GameState, side: Side, x: number, y: number, radius: number): Unit[] {
  return unitsInCircle(state, x, y, radius).filter((u) => u.side !== side);
}

/**
 * Living enemy units inside a cone from (x, y) pointing along the unit vector (dirX, dirY):
 * within `range` and at most angle/2 degrees off the centre line.
 */
export function enemiesInCone(
  state: GameState,
  side: Side,
  x: number,
  y: number,
  dirX: number,
  dirY: number,
  range: number,
  angle: number,
): Unit[] {
  const minCos = Math.cos(((angle / 2) * Math.PI) / 180);
  return state.units.filter((u) => {
    if (u.side === side || u.hp <= 0) return false;
    const dx = u.x - x;
    const dy = u.y - y;
    const dist = length(dx, dy);
    if (dist > range + u.radius) return false;
    if (dist < u.radius) return true; // touching the caster
    return (dx * dirX + dy * dirY) / dist >= minCos;
  });
}

/** Spell and ability damage: ignores armor, but not damage reduction. Rounded so HP stays readable. */
export function magicDamage(u: Unit, amount: number): void {
  u.hp -= Math.round(amount * damageTakenOf(u));
}

/** Multiplier on all damage a unit takes, from buffs (1 = normal). */
export function damageTakenOf(u: Unit): number {
  return u.buffs.reduce((mult, b) => mult * (b.damageTaken ?? 1), 1);
}
