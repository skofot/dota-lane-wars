import { MAP, SIM, STRUCTURES, UNITS } from '../config';
import type { Command } from './commands';
import { BASE_POSITIONS, lanePath, OFFSET_DIR, pathLength, pointAlongPath } from './map';
import { randomRange } from './rng';
import { LANES, SIDES, type GameState, type LaneId, type Side, type Structure, type Unit } from './types';

/** Seconds per tick. The sim only ever advances by exactly this much. */
export const DT = 1 / SIM.tickRate;

export function createGame(seed = SIM.seed): GameState {
  const state: GameState = { tick: 0, rngState: seed, nextId: 1, units: [], structures: [] };

  for (const side of SIDES) {
    const base = BASE_POSITIONS[side];
    addStructure(state, side, 'ancient', null, 0, base.x, base.y);

    for (const lane of LANES) {
      const path = lanePath(side, lane);
      const len = pathLength(path);
      STRUCTURES.towerLanePositions.forEach((fraction, tier) => {
        const { point } = pointAlongPath(path, len * fraction);
        addStructure(state, side, 'tower', lane, tier, point.x, point.y);
      });
    }
  }
  return state;
}

/** Advances the game by one tick, applying the given commands first. */
export function step(state: GameState, commands: Command[]): void {
  for (const cmd of commands) applyCommand(state, cmd);

  for (const u of state.units) {
    u.prevX = u.x;
    u.prevY = u.y;
    moveAlongLane(u);
  }

  state.tick++;
}

function applyCommand(state: GameState, cmd: Command): void {
  switch (cmd.type) {
    case 'sendUnit':
      spawnUnit(state, cmd.side, cmd.unit, cmd.lane);
      break;
  }
}

function spawnUnit(state: GameState, side: Side, type: Unit['type'], lane: LaneId): Unit {
  const stats = UNITS[type];
  const path = lanePath(side, lane);
  // Spawn at the edge of the base, a little way along the lane.
  const { point, nextWaypoint } = pointAlongPath(path, MAP.baseRadius * 0.6);
  const offset = randomRange(state, -MAP.laneSpread, MAP.laneSpread);
  const x = point.x + OFFSET_DIR.x * offset;
  const y = point.y + OFFSET_DIR.y * offset;

  const unit: Unit = {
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
    waypoint: nextWaypoint,
    offset,
  };
  state.units.push(unit);
  return unit;
}

/** Walks the unit toward its current waypoint, moving on to the next one when it gets there. */
function moveAlongLane(u: Unit): void {
  const path = lanePath(u.side, u.lane);
  let budget = UNITS[u.type].moveSpeed * DT;

  while (budget > 0 && u.waypoint < path.length) {
    const wp = path[u.waypoint];
    const tx = wp.x + OFFSET_DIR.x * u.offset;
    const ty = wp.y + OFFSET_DIR.y * u.offset;
    const dx = tx - u.x;
    const dy = ty - u.y;
    const dist = Math.hypot(dx, dy);

    if (dist <= budget) {
      u.x = tx;
      u.y = ty;
      budget -= dist;
      u.waypoint++;
    } else {
      u.x += (dx / dist) * budget;
      u.y += (dy / dist) * budget;
      budget = 0;
    }
  }
}

function addStructure(
  state: GameState,
  side: Side,
  kind: Structure['kind'],
  lane: LaneId | null,
  tier: number,
  x: number,
  y: number,
): void {
  const stats = kind === 'tower' ? STRUCTURES.tower : STRUCTURES.ancient;
  state.structures.push({ id: state.nextId++, side, kind, lane, tier, x, y, hp: stats.hp, maxHp: stats.hp, radius: stats.radius });
}
