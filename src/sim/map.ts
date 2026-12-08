import { MAP } from '../config';
import type { LaneId, Side, Vec } from './types';
import { length } from './math';

// Map geometry. Everything here is derived from MAP in config.ts and never changes during a game.
//
// Light's base is bottom-left, Dark's base top-right. Lanes are written from Light's point of
// view (Light base -> Dark base); Dark walks the same points in reverse.
//
// Each lane is a smooth curve through a few hand-placed control points, sampled into many
// closely spaced waypoints. The map is point-symmetric around its centre, so both sides get
// exactly the same roads: the bottom lane is the top lane turned 180°, and the middle lane is
// its own mirror image.
//
// Only + - * / and Math.sqrt are used here (no sin/cos), so every browser builds identical paths.

const S = MAP.size;
const I = MAP.edgeInset;

export const BASE_POSITIONS: readonly Vec[] = [
  { x: I, y: S - I }, // Light
  { x: S - I, y: I }, // Dark
];

/** Turns a point 180° around the map centre. */
function mirror(p: Vec): Vec {
  return { x: S - p.x, y: S - p.y };
}

/** Top lane: drifts up the left edge in one long, lazy bend, sweeps round the corner, then along the top. */
const TOP_CONTROL: Vec[] = [
  BASE_POSITIONS[0],
  { x: 100, y: 650 },
  { x: 86, y: 380 },
  { x: 118, y: 185 },
  { x: 185, y: 118 },
  { x: 380, y: 86 },
  { x: 650, y: 100 },
  BASE_POSITIONS[1],
];

/** Middle lane: one soft S along the diagonal. Each number is a sideways bend across the diagonal. */
const MID_BENDS = [0, 26, 0, -26, 0];
const MID_CONTROL: Vec[] = MID_BENDS.map((bend, i) => {
  const t = i / (MID_BENDS.length - 1);
  const across = bend * Math.SQRT1_2;
  return {
    x: BASE_POSITIONS[0].x + (BASE_POSITIONS[1].x - BASE_POSITIONS[0].x) * t + across,
    y: BASE_POSITIONS[0].y + (BASE_POSITIONS[1].y - BASE_POSITIONS[0].y) * t + across,
  };
});

/** Bottom lane: the top lane turned 180° (and walked the other way, so it still starts at Light's base). */
const BOT_CONTROL: Vec[] = [...TOP_CONTROL].reverse().map(mirror);

/** Target distance between neighbouring waypoints on a lane, in world units. */
const WAYPOINT_SPACING = 12;
/** Points sampled on each curve piece before spacing them out evenly. */
const SAMPLES_PER_PIECE = 40;

/** Point on a Catmull-Rom curve piece between p1 and p2 (p0 and p3 shape the bend), at t in 0..1. */
function catmullRom(p0: Vec, p1: Vec, p2: Vec, p3: Vec, t: number): Vec {
  const t2 = t * t;
  const t3 = t2 * t;
  const f = (a: number, b: number, c: number, d: number) =>
    0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
  return { x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y) };
}

/**
 * A smooth path through the control points, as evenly spaced points (about `spacing` apart)
 * from the first control point to the last. Even spacing makes a path and its mirror image line up point for point.
 */
export function smoothPath(control: Vec[], spacing = WAYPOINT_SPACING): Vec[] {
  const at = (i: number) => control[Math.max(0, Math.min(control.length - 1, i))];

  // Fine samples along the curve, with the distance travelled to reach each one.
  const fine: Vec[] = [control[0]];
  const travelled: number[] = [0];
  for (let i = 0; i < control.length - 1; i++) {
    for (let s = 1; s <= SAMPLES_PER_PIECE; s++) {
      const p = catmullRom(at(i - 1), at(i), at(i + 1), at(i + 2), s / SAMPLES_PER_PIECE);
      const last = fine[fine.length - 1];
      travelled.push(travelled[travelled.length - 1] + length(p.x - last.x, p.y - last.y));
      fine.push(p);
    }
  }

  // Pick waypoints at equal distances along the fine samples.
  const total = travelled[travelled.length - 1];
  const count = Math.max(1, Math.round(total / spacing));
  const out: Vec[] = [{ ...control[0] }];
  let j = 1;
  for (let k = 1; k < count; k++) {
    const want = (total * k) / count;
    while (travelled[j] < want) j++;
    const a = fine[j - 1];
    const b = fine[j];
    const t = (want - travelled[j - 1]) / (travelled[j] - travelled[j - 1]);
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  out.push({ ...control[control.length - 1] });
  return out;
}

const LIGHT_LANES: Record<LaneId, Vec[]> = {
  0: smoothPath(TOP_CONTROL),
  1: smoothPath(MID_CONTROL),
  2: smoothPath(BOT_CONTROL),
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

/** Unit vector pointing sideways across the road at each waypoint, from the road's direction there. */
function sidewaysAt(path: Vec[]): Vec[] {
  return path.map((_, i) => {
    const a = path[Math.max(0, i - 1)];
    const b = path[Math.min(path.length - 1, i + 1)];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = length(dx, dy) || 1;
    return { x: -dy / len, y: dx / len };
  });
}

const LANE_SIDEWAYS: readonly Record<LaneId, Vec[]>[] = LANE_PATHS.map((lanes) => ({
  0: sidewaysAt(lanes[0]),
  1: sidewaysAt(lanes[1]),
  2: sidewaysAt(lanes[2]),
}));

export function lanePath(side: Side, lane: LaneId): Vec[] {
  return LANE_PATHS[side][lane];
}

/** Where a unit with the given sideways offset walks to for waypoint `index` (offset 0 = road centre). */
export function laneTarget(side: Side, lane: LaneId, index: number, offset: number): Vec {
  const wp = LANE_PATHS[side][lane][index];
  const n = LANE_SIDEWAYS[side][lane][index];
  return { x: wp.x + n.x * offset, y: wp.y + n.y * offset };
}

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
