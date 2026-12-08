import { MAP } from '../config';
import type { LaneId, Side, Vec } from './types';
import { length } from './math';

// Map geometry. Everything here is derived from MAP in config.ts and never changes during a game.
//
// Light's base is bottom-left, Dark's base top-right. Lanes are written from Light's point of
// view (Light base -> Dark base); Dark walks the same points in reverse.

const S = MAP.size;
const I = MAP.edgeInset;
/** How much the edge lanes cut their corners. */
const CORNER = 80;

export const BASE_POSITIONS: readonly Vec[] = [
  { x: I, y: S - I }, // Light
  { x: S - I, y: I }, // Dark
];

const LIGHT_LANES: Record<LaneId, Vec[]> = {
  // Top: up the left edge, then right along the top edge.
  0: [BASE_POSITIONS[0], { x: I, y: I + CORNER }, { x: I + CORNER, y: I }, BASE_POSITIONS[1]],
  // Mid: straight diagonal.
  1: [BASE_POSITIONS[0], BASE_POSITIONS[1]],
  // Bot: right along the bottom edge, then up the right edge.
  2: [BASE_POSITIONS[0], { x: S - I - CORNER, y: S - I }, { x: S - I, y: S - I - CORNER }, BASE_POSITIONS[1]],
};

/** Waypoints per side and lane, ordered from that side's base toward the enemy base. */
export const LANE_PATHS: readonly Record<LaneId, Vec[]>[] = [
  LIGHT_LANES,
  {
    0: [...LIGHT_LANES[0]].reverse(),
    1: [...LIGHT_LANES[1]].reverse(),
    2: [...LIGHT_LANES[2]].reverse(),
  },
];

export function lanePath(side: Side, lane: LaneId): Vec[] {
  return LANE_PATHS[side][lane];
}

/**
 * Direction used for a unit's sideways offset. On this map every lane segment is horizontal,
 * vertical or along the (1,-1) diagonal, so shifting along (1,1) moves a unit sideways on all of them.
 */
export const OFFSET_DIR: Vec = { x: Math.SQRT1_2, y: Math.SQRT1_2 };

export function pathLength(path: Vec[]): number {
  let len = 0;
  for (let i = 1; i < path.length; i++) len += length(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
  return len;
}

/** Point at the given distance along a path (clamped to its ends), plus the index of the next waypoint after it. */
export function pointAlongPath(path: Vec[], distance: number): { point: Vec; nextWaypoint: number } {
  let remaining = distance;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const seg = length(b.x - a.x, b.y - a.y);
    if (remaining <= seg) {
      const t = seg === 0 ? 0 : remaining / seg;
      return { point: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, nextWaypoint: i };
    }
    remaining -= seg;
  }
  return { point: { ...path[path.length - 1] }, nextWaypoint: path.length - 1 };
}
