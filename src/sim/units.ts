import { COMBAT, MAP, UNITS, type UnitTypeId } from '../config';
import {
  dealDamage,
  edgeDistance,
  isAlive,
  isVulnerable,
  nearestEnemyUnit,
  nearestVulnerableStructure,
  type EntityIndex,
} from './combat';
import { lanePath, OFFSET_DIR, pointAlongPath } from './map';
import { randomRange } from './rng';
import type { Entity, GameState, LaneId, Side, Unit } from './types';

// Unit behaviour: spawning, picking targets, walking the lane, fighting, and not stacking up.

export function spawnUnit(state: GameState, side: Side, type: UnitTypeId, lane: LaneId): Unit {
  const stats = UNITS[type];
  const path = lanePath(side, lane);
  // Spawn at the edge of the base, a little way along the lane.
  const { point, nextWaypoint } = pointAlongPath(path, MAP.baseRadius * 0.6);
  const offset = randomRange(state, -MAP.laneSpread, MAP.laneSpread);
  const x = point.x + OFFSET_DIR.x * offset;
  const y = point.y + OFFSET_DIR.y * offset;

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
    hp: stats.hp,
    maxHp: stats.hp,
    radius: stats.radius,
    waypoint: nextWaypoint,
    offset,
    targetId: null,
    attackTimer: 0,
  };
  state.units.push(unit);
  return unit;
}

/** One tick of thinking and acting for a unit: fight if there's something to fight, otherwise walk. */
export function updateUnit(state: GameState, u: Unit, index: EntityIndex, dt: number): void {
  const stats = UNITS[u.type];
  u.attackTimer = Math.max(0, u.attackTimer - dt);

  const target = chooseTarget(state, u, index);
  u.targetId = target ? target.id : null;

  if (!target) {
    walkLane(u, stats.moveSpeed * dt);
    return;
  }

  const gap = edgeDistance(u, target);
  if (gap > stats.attackRange) {
    // Close in, stopping as soon as the target is in range.
    moveToward(u, target.x, target.y, Math.min(stats.moveSpeed * dt, gap - stats.attackRange + 0.5));
  } else if (u.attackTimer === 0) {
    dealDamage(state, target, stats.damage);
    u.attackTimer = stats.attackCooldown;
    state.events.push({ type: 'attack', side: u.side, ranged: stats.ranged, fromX: u.x, fromY: u.y, toX: target.x, toY: target.y });
  }
}

/**
 * Units are the priority: keep fighting the current enemy unit while it stays within leash range,
 * otherwise switch to the nearest enemy unit in aggro range. Only with no enemy units around does
 * the unit go for (or keep hitting) an enemy structure that can currently be attacked.
 */
function chooseTarget(state: GameState, u: Unit, index: EntityIndex): Entity | null {
  const current = u.targetId !== null ? index.get(u.targetId) : undefined;

  if (current && current.kind === 'unit' && isAlive(current) && edgeDistance(u, current) <= COMBAT.leashRange) {
    return current;
  }
  const enemyUnit = nearestEnemyUnit(state, u, u.side, COMBAT.aggroRange);
  if (enemyUnit) return enemyUnit;

  if (current && current.kind !== 'unit' && isVulnerable(state, current)) return current;
  return nearestVulnerableStructure(state, u, u.side, COMBAT.aggroRange);
}

/** Walks toward the current waypoint, moving on to the next one when it gets there. */
function walkLane(u: Unit, budget: number): void {
  const path = lanePath(u.side, u.lane);

  while (budget > 0 && u.waypoint < path.length) {
    const wp = path[u.waypoint];
    const tx = wp.x + OFFSET_DIR.x * u.offset;
    const ty = wp.y + OFFSET_DIR.y * u.offset;
    const dist = Math.hypot(tx - u.x, ty - u.y);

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

function moveToward(u: Unit, tx: number, ty: number, distance: number): void {
  const dx = tx - u.x;
  const dy = ty - u.y;
  const len = Math.hypot(dx, dy);
  if (len === 0 || distance <= 0) return;
  const step = Math.min(distance, len);
  u.x += (dx / len) * step;
  u.y += (dy / len) * step;
}

/**
 * Pushes overlapping units apart so crowds spread out instead of stacking on one point.
 * Simple all-pairs check, fine for the unit counts in v1; swap in a spatial grid if it ever gets slow.
 * Units walk over structures (including their own towers, which stand on the lane).
 */
export function separateUnits(units: Unit[]): void {
  for (let i = 0; i < units.length; i++) {
    const a = units[i];
    for (let j = i + 1; j < units.length; j++) {
      const b = units[j];
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let dist = Math.hypot(dx, dy);
      const overlap = a.radius + b.radius - dist;
      if (overlap <= 0) continue;

      if (dist === 0) {
        // Exactly on top of each other: pick a direction from the ids so the result is deterministic.
        dx = (a.id % 2) * 2 - 1;
        dy = 0;
        dist = 1;
      }
      const push = overlap / 2;
      a.x -= (dx / dist) * push;
      a.y -= (dy / dist) * push;
      b.x += (dx / dist) * push;
      b.y += (dy / dist) * push;
    }
  }
}
