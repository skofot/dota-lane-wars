import { COMBAT } from '../config';
import { damageTakenOf } from './effects';
import type { Entity, GameState, Side, Structure, Unit } from './types';
import { length } from './math';

// Shared combat rules: who can be attacked, distances, dealing damage.

/** Gap between the edges of two entities (0 or less means they touch). */
export function edgeDistance(a: Entity, b: Entity): number {
  return length(a.x - b.x, a.y - b.y) - a.radius - b.radius;
}

export function isAlive(e: Entity): boolean {
  return e.kind === 'unit' ? e.hp > 0 : e.alive;
}

/**
 * Structure rules:
 * - Outer towers can always be attacked.
 * - An inner tower can be attacked once the outer tower in its lane is destroyed.
 * - The Ancient can be attacked once both towers in at least one lane are destroyed.
 */
export function isVulnerable(state: GameState, s: Structure): boolean {
  if (!s.alive) return false;
  const towers = state.structures.filter((t) => t.kind === 'tower' && t.side === s.side);

  if (s.kind === 'tower') {
    if (s.tier === 0) return true;
    return !towers.some((t) => t.lane === s.lane && t.tier < s.tier && t.alive);
  }
  return [0, 1, 2].some((lane) => towers.filter((t) => t.lane === lane).every((t) => !t.alive));
}

/** Nearest living enemy unit within `range` (edge-to-edge) of `from`, or null. `accept` can rule units out. */
export function nearestEnemyUnit(
  state: GameState,
  from: Entity,
  side: Side,
  range: number,
  accept: (u: Unit) => boolean = () => true,
): Unit | null {
  let best: Unit | null = null;
  let bestDist = range;
  for (const u of state.units) {
    if (u.side === side || u.hp <= 0 || !accept(u)) continue;
    const d = edgeDistance(from, u);
    if (d <= bestDist) {
      best = u;
      bestDist = d;
    }
  }
  return best;
}

/** Nearest enemy structure that can currently be attacked, within `range` of `from`, or null. */
export function nearestVulnerableStructure(state: GameState, from: Entity, side: Side, range: number): Structure | null {
  let best: Structure | null = null;
  let bestDist = range;
  for (const s of state.structures) {
    if (s.side === side || !s.alive) continue;
    const d = edgeDistance(from, s);
    if (d <= bestDist && isVulnerable(state, s)) {
      best = s;
      bestDist = d;
    }
  }
  return best;
}

/** An attack that has landed this tick but not been applied yet. */
export interface Hit {
  target: Entity;
  amount: number;
}

/**
 * Applies all of a tick's hits at once. Everything attacks first, then all damage lands together,
 * so no side gets an edge from acting earlier in the list (two units can kill each other).
 */
/** Returns the structures destroyed by these hits. */
export function applyHits(state: GameState, hits: Hit[]): Structure[] {
  const destroyed: Structure[] = [];
  for (const { target, amount } of hits) {
    if (target.kind === 'unit') {
      target.hp -= afterArmor(amount, target.stats.armor) * damageTakenOf(target);
      continue;
    }
    // Safety net: invulnerable or already destroyed structures never take damage.
    if (!isVulnerable(state, target)) continue;
    target.hp = Math.max(0, target.hp - amount);
    if (target.hp === 0) {
      target.alive = false;
      destroyed.push(target);
      state.events.push({ type: 'death', side: target.side, kind: target.kind, x: target.x, y: target.y });
    }
  }
  return destroyed;
}

/**
 * Armor takes a flat amount off every hit, but a hit always does at least COMBAT.minDamageFraction of
 * its damage. Many small hits (cheap units) lose much more to armor than a few big ones.
 */
export function afterArmor(amount: number, armor: number): number {
  return Math.max(amount - armor, amount * COMBAT.minDamageFraction);
}

/** Looks up a unit or structure by id. Builds an index once per tick (see sim.step). */
export type EntityIndex = Map<number, Entity>;

export function buildIndex(state: GameState): EntityIndex {
  const index: EntityIndex = new Map();
  for (const u of state.units) index.set(u.id, u);
  for (const s of state.structures) index.set(s.id, s);
  return index;
}
