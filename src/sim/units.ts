import { COMBAT, isHeroType, MAP, UNITS, type HeroId, type UnitTypeId } from '../config';
import {
  edgeDistance,
  isAlive,
  isVulnerable,
  nearestEnemyUnit,
  nearestVulnerableStructure,
  type EntityIndex,
  type Hit,
} from './combat';
import { performAttack } from './attacks';
import { lanePath, laneTarget, pointAlongPath } from './map';
import { randomRange } from './rng';
import type { Buff, CombatStats, Entity, GameState, LaneId, Side, Unit, Vec } from './types';
import { length } from './math';

// Unit behaviour: spawning, picking targets, walking the lane, fighting, and not stacking up.

/**
 * Spawns a unit at the edge of its base, a little way along the lane.
 * `queuePosition` places units of the same wave one behind another instead of on one spot.
 */
export function spawnUnit(state: GameState, side: Side, type: UnitTypeId, lane: LaneId, queuePosition = 0): Unit {
  const u = UNITS[type];
  const stats: CombatStats = {
    damage: u.damage,
    attackRange: u.attackRange,
    attackCooldown: u.attackCooldown,
    moveSpeed: u.moveSpeed,
    armor: u.armor,
    ranged: u.ranged,
    regen: 0,
  };
  return spawnAt(state, side, type, lane, u.hp, u.radius, stats, queuePosition);
}

/** Spawns any unit (heroes too) with the given stats. See spawnUnit. */
export function spawnAt(
  state: GameState,
  side: Side,
  type: UnitTypeId | HeroId,
  lane: LaneId,
  hp: number,
  radius: number,
  stats: CombatStats,
  queuePosition = 0,
): Unit {
  const path = lanePath(side, lane);
  const { point, nextWaypoint } = pointAlongPath(path, MAP.baseRadius * 0.6 - queuePosition * radius * 2.2);
  const offset = randomRange(state, -MAP.laneSpread, MAP.laneSpread);
  // Shift sideways the same way the road runs here (laneTarget with offset 0 is the road centre).
  const centre = laneTarget(side, lane, nextWaypoint, 0);
  const shifted = laneTarget(side, lane, nextWaypoint, offset);
  const x = point.x + shifted.x - centre.x;
  const y = point.y + shifted.y - centre.y;

  const unit: Unit = {
    kind: 'unit',
    id: state.nextId++,
    side,
    type,
    lane,
    x,
    y,
    prevX: x,
    prevY: y,
    hp,
    maxHp: hp,
    radius,
    stats,
    waypoint: nextWaypoint,
    offset,
    targetId: null,
    attackTimer: 0,
    buffs: [],
  };
  state.units.push(unit);
  return unit;
}

/** What a unit decided to do this tick. */
export type UnitPlan = { kind: 'walk' } | { kind: 'approach'; x: number; y: number; distance: number } | { kind: 'stay' };

/**
 * Phase 1 of a unit's tick: pick a target, and attack it if in range, otherwise plan a move.
 * Every unit decides before any unit moves, so all decisions see the same start-of-tick
 * positions and no side gets an edge from where its units are in the list.
 */
export function decideUnit(state: GameState, u: Unit, index: EntityIndex, hits: Hit[], dt: number): UnitPlan {
  const stats = u.stats;
  u.attackTimer = Math.max(0, u.attackTimer - dt);
  if (isStunned(u)) return { kind: 'stay' };

  const target = chooseTarget(state, u, index);
  u.targetId = target ? target.id : null;
  if (!target) return { kind: 'walk' };

  const gap = edgeDistance(u, target);
  if (gap > stats.attackRange) {
    // Close in, stopping as soon as the target is in range.
    return { kind: 'approach', x: target.x, y: target.y, distance: Math.min(moveSpeedOf(u) * dt, gap - stats.attackRange + 0.5) };
  }
  if (u.attackTimer === 0) {
    performAttack(state, u, target, hits);
    u.attackTimer = stats.attackCooldown / attackSpeedOf(u);
  }
  return { kind: 'stay' };
}

/** Phase 2 of a unit's tick: carry out the planned move. */
export function moveUnit(u: Unit, plan: UnitPlan, dt: number): void {
  if (plan.kind === 'walk') walkLane(u, moveSpeedOf(u) * dt);
  else if (plan.kind === 'approach') moveToward(u, plan.x, plan.y, plan.distance);
}

/** Move speed after buffs. */
export function moveSpeedOf(u: Unit): number {
  return u.buffs.reduce((speed, b) => speed * b.moveSpeed, u.stats.moveSpeed);
}

/** Attack speed multiplier from buffs (1 = normal; the attack cooldown is divided by this). */
export function attackSpeedOf(u: Unit): number {
  return u.buffs.reduce((mult, b) => mult * b.attackSpeed, 1);
}

export function isStunned(u: Unit): boolean {
  return u.buffs.some((b) => b.stun);
}

/** Adds a buff, or refreshes the one from the same source (it never stacks with itself). */
export function addBuff(u: Unit, buff: Buff): void {
  const existing = u.buffs.findIndex((b) => b.source === buff.source);
  if (existing === -1) u.buffs.push(buff);
  else u.buffs[existing] = { ...buff, untilTick: Math.max(buff.untilTick, u.buffs[existing].untilTick) };
}

/** Drops buffs that have run out. Called at the start of each tick. */
export function expireBuffs(state: GameState): void {
  for (const u of state.units) {
    if (u.buffs.length > 0) u.buffs = u.buffs.filter((b) => b.untilTick > state.tick);
  }
}

/**
 * Units are the priority: keep fighting the current enemy unit while it stays within leash range,
 * otherwise switch to the nearest enemy unit in aggro range. Only with no enemy units around does
 * the unit go for (or keep hitting) an enemy structure that can currently be attacked.
 * Enemy heroes count as normal units here, except for heroes themselves (see chooseHeroTarget).
 */
function chooseTarget(state: GameState, u: Unit, index: EntityIndex): Entity | null {
  if (isHeroType(u.type)) return chooseHeroTarget(state, u, index);
  const current = u.targetId !== null ? index.get(u.targetId) : undefined;

  if (current && current.kind === 'unit' && isAlive(current) && edgeDistance(u, current) <= COMBAT.leashRange) {
    return current;
  }
  const enemyUnit = nearestEnemyUnit(state, u, u.side, COMBAT.aggroRange);
  if (enemyUnit) return enemyUnit;

  if (current && current.kind !== 'unit' && isVulnerable(state, current)) return current;
  return nearestVulnerableStructure(state, u, u.side, COMBAT.aggroRange);
}

/**
 * Heroes prefer enemy units, then the enemy hero, then structures. Like other units they keep their
 * current target while it stays within leash range, but drop the enemy hero for a regular unit.
 */
function chooseHeroTarget(state: GameState, u: Unit, index: EntityIndex): Entity | null {
  const current = u.targetId !== null ? index.get(u.targetId) : undefined;
  const regular = (e: Unit) => !isHeroType(e.type);

  if (current && current.kind === 'unit' && regular(current) && isAlive(current) && edgeDistance(u, current) <= COMBAT.leashRange) {
    return current;
  }
  const enemyUnit = nearestEnemyUnit(state, u, u.side, COMBAT.aggroRange, regular);
  if (enemyUnit) return enemyUnit;

  if (current && current.kind === 'unit' && isAlive(current) && edgeDistance(u, current) <= COMBAT.leashRange) {
    return current;
  }
  const enemyHero = nearestEnemyUnit(state, u, u.side, COMBAT.aggroRange);
  if (enemyHero) return enemyHero;

  if (current && current.kind !== 'unit' && isVulnerable(state, current)) return current;
  return nearestVulnerableStructure(state, u, u.side, COMBAT.aggroRange);
}

/** Walks toward the current waypoint, moving on to the next one when it gets there. */
function walkLane(u: Unit, budget: number): void {
  const path = lanePath(u.side, u.lane);
  catchUpWaypoint(u, path);

  while (budget > 0 && u.waypoint < path.length) {
    const { x: tx, y: ty } = laneTarget(u.side, u.lane, u.waypoint, u.offset);
    const dist = length(tx - u.x, ty - u.y);

    if (dist <= budget) {
      u.x = tx;
      u.y = ty;
      budget -= dist;
      u.waypoint++;
    } else {
      moveToward(u, tx, ty, budget);
      budget = 0;
    }
  }
}

/** How many waypoints ahead catchUpWaypoint looks (12 units apart, so about 150 units of road). */
const CATCH_UP_LOOKAHEAD = 12;

/**
 * After a chase or a shove a unit can end up beside or past its waypoint. Waypoints are close together,
 * so re-aim at the waypoint nearest the unit (from its current one on), and move on to the next if the
 * unit is already beyond it along the road. The unit then never walks back to a point it already passed.
 */
function catchUpWaypoint(u: Unit, path: Vec[]): void {
  const last = Math.min(path.length - 1, u.waypoint + CATCH_UP_LOOKAHEAD);
  let nearest = u.waypoint;
  let nearestDist = Infinity;
  for (let i = u.waypoint; i <= last; i++) {
    const p = laneTarget(u.side, u.lane, i, u.offset);
    const d = length(p.x - u.x, p.y - u.y);
    if (d < nearestDist) {
      nearest = i;
      nearestDist = d;
    }
  }
  u.waypoint = nearest;
  if (nearest + 1 < path.length) {
    const a = laneTarget(u.side, u.lane, nearest, u.offset);
    const b = laneTarget(u.side, u.lane, nearest + 1, u.offset);
    const beyond = (u.x - a.x) * (b.x - a.x) + (u.y - a.y) * (b.y - a.y) > 0;
    if (beyond) u.waypoint = nearest + 1;
  }
}

function moveToward(u: Unit, tx: number, ty: number, distance: number): void {
  const dx = tx - u.x;
  const dy = ty - u.y;
  const len = length(dx, dy);
  if (len === 0 || distance <= 0) return;
  const step = Math.min(distance, len);
  u.x += (dx / len) * step;
  u.y += (dy / len) * step;
}

/**
 * Pushes overlapping units apart so crowds spread out instead of stacking on one point.
 * All pushes are worked out first and applied together, so the result doesn't depend on list order.
 * Simple all-pairs check, fine for the unit counts in v1; swap in a spatial grid if it ever gets slow.
 * Units walk over structures (including their own towers, which stand on the lane).
 */
export function separateUnits(units: Unit[]): void {
  const pushX = new Float64Array(units.length);
  const pushY = new Float64Array(units.length);

  for (let i = 0; i < units.length; i++) {
    const a = units[i];
    for (let j = i + 1; j < units.length; j++) {
      const b = units[j];
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let dist = length(dx, dy);
      const overlap = a.radius + b.radius - dist;
      if (overlap <= 0) continue;

      if (dist === 0) {
        // Exactly on top of each other: pick a direction from the ids so the result is deterministic.
        dx = a.id < b.id ? 1 : -1;
        dy = 0;
        dist = 1;
      }
      const push = overlap / 2;
      pushX[i] -= (dx / dist) * push;
      pushY[i] -= (dy / dist) * push;
      pushX[j] += (dx / dist) * push;
      pushY[j] += (dy / dist) * push;
    }
  }
  units.forEach((u, i) => {
    u.x += pushX[i];
    u.y += pushY[i];
  });
}
