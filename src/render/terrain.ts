import { MAP, STRUCTURES } from '../config';
import { BASE_POSITIONS, LANE_PATHS, pathLength, pointAlongPath, smoothPath } from '../sim/map';
import { LANES, type Vec } from '../sim/types';

// The painted map: grass, river, roads, bridges, paved plazas and rocks. All of it is static, so the
// renderer draws it once per resize into an offscreen canvas and this file can afford lots of small shapes.
// Trees and bushes are laid out here too, but drawn every frame by ambient.ts so they can sway.
//
// The look is cartoon-like: flat colours, one highlight, thick dark outlines, soft drop shadows.
// Everything random comes from a fixed seed, so the map looks the same every game and every resize.
// Nothing here affects the game: the river and scenery are decoration only.

const S = MAP.size;
const ROAD_W = MAP.laneWidth;

const GRASS = {
  base: '#7cb950',
  light: 'rgba(160, 214, 104, 0.35)',
  dark: 'rgba(78, 138, 50, 0.30)',
  tuft: '#5a9838',
  border: '#2c3a1c',
};

const ROAD = {
  shoulder: 'rgba(58, 40, 22, 0.16)',
  edge: '#7d5d3a',
  dirt: '#a07b4f',
  worn: '#b08c62',
  light: 'rgba(214, 186, 140, 0.14)',
  dark: 'rgba(96, 68, 40, 0.10)',
  pebble: 'rgba(70, 52, 34, 0.35)',
};

const WATER = {
  outline: '#2f5a3a',
  sand: '#d9c48e',
  water: '#4ea7d8',
  deep: '#3a8fc6',
  shine: 'rgba(235, 250, 255, 0.75)',
};

const WOOD = {
  outline: '#3a2414',
  deck: '#9a6638',
  plank: '#6f4424',
  rail: '#5b371c',
};

const STONE = {
  outline: '#4a4232',
  paving: '#cfc4a6',
  joint: 'rgba(120, 106, 80, 0.55)',
  light: 'rgba(255, 250, 235, 0.35)',
};

const OUTLINE = '#22361a';
const SHADOW = 'rgba(20, 40, 10, 0.22)';

// Layout -------------------------------------------------------------------------------------------

/** Lane paths as drawn (Light's point of view; Dark's are the same roads reversed). */
const ROADS: Vec[][] = LANES.map((lane) => LANE_PATHS[0][lane]);

/** River width, in world units. */
export const RIVER_W = 60;

/**
 * The river runs from the top-left corner to the bottom-right one in a lazy meander. Like the roads it is
 * point-symmetric around the map centre (each control point's mirror is in the list), so neither side gets a nicer view.
 */
export const RIVER: Vec[] = smoothPath(
  [
    { x: -40, y: -20 },
    { x: 150, y: 178 },
    { x: 318, y: 292 },
    { x: 500, y: 500 },
    { x: 682, y: 708 },
    { x: 850, y: 822 },
    { x: 1040, y: 1020 },
  ],
  8,
);

/** Radius of the paved plaza around each Ancient. */
const PLAZA_R = MAP.baseRadius * 0.8;
/** Radius of the paved pad each tower stands on. */
const PAD_R = STRUCTURES.tower.radius + 9;

/** Tower spots, worked out the same way the sim places towers. */
const TOWER_SPOTS: Vec[] = LANE_PATHS.flatMap((lanes) =>
  LANES.flatMap((lane) => {
    const path = lanes[lane];
    const len = pathLength(path);
    return STRUCTURES.towerLanePositions.map((f) => pointAlongPath(path, len * f).point);
  }),
);

// Helpers ------------------------------------------------------------------------------------------

/** Small seeded random number generator (mulberry32), local to the renderer. */
export function randomSource(seed: number): { next: () => number; between: (lo: number, hi: number) => number } {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, between: (lo, hi) => lo + (hi - lo) * next() };
}

function tracePath(ctx: CanvasRenderingContext2D, path: Vec[]): void {
  ctx.beginPath();
  path.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
}

function strokePaths(ctx: CanvasRenderingContext2D, paths: Vec[][], width: number, color: string): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  for (const path of paths) {
    tracePath(ctx, path);
    ctx.stroke();
  }
}

/** Sideways unit vector at point i of a path. */
function sidewaysAt(path: Vec[], i: number): Vec {
  const a = path[Math.max(0, i - 1)];
  const b = path[Math.min(path.length - 1, i + 1)];
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
}

/** Angle of the path's direction at point i. */
function angleAt(path: Vec[], i: number): number {
  const n = sidewaysAt(path, i);
  return Math.atan2(-n.x, n.y);
}

function blob(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, angle = 0): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
  ctx.fill();
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/** Distance from a point to the nearest point of any of the given point lists. Fine for a one-off background. */
function distanceTo(paths: Vec[][], x: number, y: number): number {
  let best = Infinity;
  for (const path of paths) {
    for (const p of path) {
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < best) best = d;
    }
  }
  return Math.sqrt(best);
}

/** How far a point is from anything that must stay clear of scenery (roads, river, plazas, tower pads). */
export function clearance(x: number, y: number): number {
  const road = distanceTo(ROADS, x, y) - ROAD_W / 2;
  const river = distanceTo([RIVER], x, y) - RIVER_W / 2;
  const plaza = Math.min(...BASE_POSITIONS.map((b) => Math.hypot(b.x - x, b.y - y))) - PLAZA_R;
  return Math.min(road, river, plaza);
}

// Drawing ------------------------------------------------------------------------------------------

/** Draws the whole static map. The context must already be in world coordinates. */
export function drawTerrain(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, S, S);
  ctx.clip();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  drawGrass(ctx);
  drawRoads(ctx);
  // The river cuts through the roads, and bridges carry them back over.
  drawRiver(ctx);
  drawBridges(ctx);
  BASE_POSITIONS.forEach((b) => drawPaving(ctx, b.x, b.y, PLAZA_R, 3));
  TOWER_SPOTS.forEach((t) => drawPaving(ctx, t.x, t.y, PAD_R, 1));
  drawRocks(ctx);
  ctx.restore();

  // Frame around the map.
  ctx.strokeStyle = GRASS.border;
  ctx.lineWidth = 6;
  ctx.strokeRect(0, 0, S, S);
}

/** Bright grass with big soft colour patches, tufts and little flowers. */
function drawGrass(ctx: CanvasRenderingContext2D): void {
  const { next, between } = randomSource(11);
  ctx.fillStyle = GRASS.base;
  ctx.fillRect(0, 0, S, S);

  for (let i = 0; i < 70; i++) {
    ctx.fillStyle = next() < 0.5 ? GRASS.light : GRASS.dark;
    blob(ctx, between(0, S), between(0, S), between(40, 120), between(30, 80), between(0, Math.PI));
  }

  // Tufts: three little blades in a fan.
  ctx.strokeStyle = GRASS.tuft;
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 450; i++) {
    const x = between(0, S);
    const y = between(0, S);
    if (clearance(x, y) < 4) continue;
    const h = between(4, 7);
    ctx.beginPath();
    for (const lean of [-0.5, 0, 0.5]) {
      ctx.moveTo(x, y);
      ctx.lineTo(x + lean * h * 0.8, y - h * (1 - Math.abs(lean) * 0.35));
    }
    ctx.stroke();
  }

  // Flowers in small clusters.
  const petals = ['#fff7e0', '#ffd84a', '#ff9ec4', '#c9a8ff'];
  for (let i = 0; i < 70; i++) {
    const cx = between(0, S);
    const cy = between(0, S);
    if (clearance(cx, cy) < 10) continue;
    ctx.fillStyle = petals[Math.floor(next() * petals.length)];
    for (let k = 0; k < 4; k++) circle(ctx, cx + between(-8, 8), cy + between(-6, 6), between(1.3, 2.2));
  }
}

/** A meandering river: dark outline, sandy banks, water, a deeper channel and a few glints. */
function drawRiver(ctx: CanvasRenderingContext2D): void {
  const { next, between } = randomSource(23);
  strokePaths(ctx, [RIVER], RIVER_W + 10, WATER.outline);
  strokePaths(ctx, [RIVER], RIVER_W + 6, WATER.sand);
  strokePaths(ctx, [RIVER], RIVER_W - 6, WATER.water);
  strokePaths(ctx, [RIVER], RIVER_W * 0.4, WATER.deep);

  // Glints: short pale strokes lying along the current.
  ctx.strokeStyle = WATER.shine;
  ctx.lineWidth = 2;
  for (let i = 2; i < RIVER.length - 2; i += 3) {
    if (next() < 0.4) continue;
    const n = sidewaysAt(RIVER, i);
    const d = between(-RIVER_W * 0.3, RIVER_W * 0.3);
    const x = RIVER[i].x + n.x * d;
    const y = RIVER[i].y + n.y * d;
    const len = between(4, 9);
    ctx.beginPath();
    ctx.moveTo(x + n.y * len, y - n.x * len);
    ctx.lineTo(x - n.y * len, y + n.x * len);
    ctx.stroke();
  }
}

/**
 * Dirt roads that look walked on: a soft shoulder fading into the grass, a ragged edge,
 * a paler worn strip down the middle, and smudges and pebbles scattered along the way.
 */
function drawRoads(ctx: CanvasRenderingContext2D): void {
  const { next, between } = randomSource(7);
  const W = ROAD_W;

  // Soft shoulder: faint wide strokes, so the road fades into the grass instead of a hard line.
  strokePaths(ctx, ROADS, W + 16, ROAD.shoulder);
  strokePaths(ctx, ROADS, W + 8, ROAD.shoulder);
  // Darker rim, then the dirt itself, slightly narrower so the rim shows as an edge.
  strokePaths(ctx, ROADS, W + 2, ROAD.edge);
  strokePaths(ctx, ROADS, W - 6, ROAD.dirt);

  for (const path of ROADS) {
    // Ragged edges: dirt bites out past the rim here and there.
    ctx.fillStyle = ROAD.dirt;
    for (let i = 0; i < path.length; i++) {
      if (next() < 0.75) continue;
      const n = sidewaysAt(path, i);
      const d = (next() < 0.5 ? -1 : 1) * (W / 2 - between(2, 6));
      blob(ctx, path[i].x + n.x * d, path[i].y + n.y * d, between(6, 11), between(2, 4), angleAt(path, i));
    }

    // Worn middle: where most feet go, the dirt is paler. Overlapping blobs, not a stripe.
    ctx.fillStyle = ROAD.worn;
    ctx.globalAlpha = 0.45;
    for (let i = 0; i < path.length; i++) {
      const n = sidewaysAt(path, i);
      const d = between(-W * 0.12, W * 0.12);
      blob(ctx, path[i].x + n.x * d, path[i].y + n.y * d, between(12, 20), between(W * 0.16, W * 0.24), angleAt(path, i));
    }
    ctx.globalAlpha = 1;

    // Smudges: light scuffs and darker damp patches, stretched along the road.
    for (let i = 0; i < path.length; i++) {
      if (next() < 0.7) continue;
      const n = sidewaysAt(path, i);
      const d = between(-W * 0.38, W * 0.38);
      ctx.fillStyle = next() < 0.6 ? ROAD.light : ROAD.dark;
      blob(ctx, path[i].x + n.x * d, path[i].y + n.y * d, between(8, 18), between(3, 7), angleAt(path, i) + between(-0.25, 0.25));
    }

    // Pebbles, mostly toward the edges where they get kicked.
    ctx.fillStyle = ROAD.pebble;
    for (let i = 0; i < path.length; i++) {
      if (next() < 0.85) continue;
      const n = sidewaysAt(path, i);
      const d = (next() < 0.5 ? -1 : 1) * between(W * 0.2, W * 0.46);
      blob(ctx, path[i].x + n.x * d, path[i].y + n.y * d, between(1, 2.4), between(1, 2));
    }
  }
}

/** A wooden plank bridge wherever a road crosses the river. */
function drawBridges(ctx: CanvasRenderingContext2D): void {
  const deckW = ROAD_W - 8;
  for (const path of ROADS) {
    // The stretch of road over the water, plus a little on each bank.
    const wet = path.map((p) => distanceTo([RIVER], p.x, p.y) < RIVER_W / 2 + 6);
    const first = wet.indexOf(true);
    if (first < 0) continue;
    const last = wet.lastIndexOf(true);
    const span = path.slice(Math.max(0, first - 1), Math.min(path.length, last + 2));

    // Shadow on the water, outline, deck. Square ends, like cut planks.
    ctx.lineCap = 'butt';
    ctx.save();
    ctx.translate(3, 5);
    strokePaths(ctx, [span], deckW + 6, 'rgba(10, 40, 60, 0.35)');
    ctx.restore();
    strokePaths(ctx, [span], deckW + 6, WOOD.outline);
    strokePaths(ctx, [span], deckW, WOOD.deck);

    // Planks across the deck.
    ctx.strokeStyle = WOOD.plank;
    ctx.lineWidth = 1.5;
    for (let i = 0; i < span.length - 1; i++) {
      for (const t of [0, 0.5]) {
        const x = span[i].x + (span[i + 1].x - span[i].x) * t;
        const y = span[i].y + (span[i + 1].y - span[i].y) * t;
        const n = sidewaysAt(span, i);
        ctx.beginPath();
        ctx.moveTo(x + n.x * deckW * 0.48, y + n.y * deckW * 0.48);
        ctx.lineTo(x - n.x * deckW * 0.48, y - n.y * deckW * 0.48);
        ctx.stroke();
      }
    }

    // Railings along both edges, with posts.
    for (const sideSign of [-1, 1]) {
      const rail = span.map((p, i) => {
        const n = sidewaysAt(span, i);
        return { x: p.x + n.x * sideSign * (deckW / 2), y: p.y + n.y * sideSign * (deckW / 2) };
      });
      strokePaths(ctx, [rail], 6, WOOD.outline);
      strokePaths(ctx, [rail], 3, WOOD.rail);
      ctx.fillStyle = WOOD.outline;
      for (const p of [rail[0], rail[rail.length - 1], ...rail.filter((_, i) => i % 2 === 1)]) circle(ctx, p.x, p.y, 3.2);
    }
    ctx.lineCap = 'round';
  }
}

/** A round paved area: stone outline, paving, rings of joints and a few lighter stones. */
function drawPaving(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rings: number): void {
  const { next, between } = randomSource(Math.round(x * 31 + y * 17));
  ctx.fillStyle = SHADOW;
  circle(ctx, x + 2, y + 4, r + 3);
  ctx.fillStyle = STONE.outline;
  circle(ctx, x, y, r + 3);
  ctx.fillStyle = STONE.paving;
  circle(ctx, x, y, r);

  // Joints: rings, and short radial lines between them, offset ring to ring like laid stones.
  ctx.strokeStyle = STONE.joint;
  ctx.lineWidth = 1.2;
  for (let k = 1; k <= rings; k++) {
    const inner = (r * k) / (rings + 1);
    const outer = (r * (k + 1)) / (rings + 1);
    ctx.beginPath();
    ctx.arc(x, y, inner, 0, Math.PI * 2);
    ctx.stroke();
    const stones = Math.max(6, Math.round((Math.PI * 2 * inner) / 18));
    const turn = next() * Math.PI;
    ctx.beginPath();
    for (let s = 0; s < stones; s++) {
      const a = turn + (s / stones) * Math.PI * 2;
      ctx.moveTo(x + Math.cos(a) * inner, y + Math.sin(a) * inner);
      ctx.lineTo(x + Math.cos(a) * outer, y + Math.sin(a) * outer);
    }
    ctx.stroke();
  }

  // A few paler stones.
  ctx.fillStyle = STONE.light;
  for (let k = 0; k < rings * 5; k++) {
    const a = next() * Math.PI * 2;
    const d = between(r * 0.25, r * 0.9);
    circle(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d, between(2, 4));
  }
}

/** A piece of scenery. Trees and bushes carry their leaf clusters as [dx, dy, radius] lobes. */
export interface Prop {
  kind: 'tree' | 'bush' | 'rock';
  x: number;
  y: number;
  r: number;
  seed: number;
  lobes: [number, number, number][];
}

let sceneryCache: Prop[] | null = null;

/** Trees in clumps, bushes and rocks, kept off the roads, river and plazas, sorted back to front. Worked out once. */
export function scenery(): Prop[] {
  if (sceneryCache) return sceneryCache;
  const { next, between } = randomSource(42);
  const props: Prop[] = [];
  const fits = (x: number, y: number, r: number, overlap: number) =>
    clearance(x, y) > r + 4 && props.every((p) => Math.hypot(p.x - x, p.y - y) > (p.r + r) * overlap);
  const add = (kind: Prop['kind'], x: number, y: number, r: number) => {
    const seed = next();
    props.push({ kind, x, y, r, seed, lobes: kind === 'tree' ? treeLobes(r, seed) : kind === 'bush' ? bushLobes(r) : [] });
  };

  // Woods: clumps of trees, with a bush or two at their edges.
  for (let c = 0; c < 60 && props.length < 160; c++) {
    const cx = between(0, S);
    const cy = between(0, S);
    if (clearance(cx, cy) < 30) continue;
    const trees = 3 + Math.floor(next() * 6);
    for (let t = 0; t < trees * 3; t++) {
      const r = between(11, 17);
      const x = cx + between(-48, 48);
      const y = cy + between(-40, 40);
      if (fits(x, y, r, 0.75)) add('tree', x, y, r);
    }
    for (let b = 0; b < 2; b++) {
      const r = between(6, 9);
      const x = cx + between(-60, 60);
      const y = cy + between(-50, 50);
      if (fits(x, y, r, 1)) add('bush', x, y, r);
    }
  }

  // Loose bushes and rocks, a few near the roadsides.
  for (let i = 0; i < 120; i++) {
    const kind = next() < 0.55 ? 'bush' : 'rock';
    const r = kind === 'bush' ? between(6, 10) : between(4, 9);
    const x = between(0, S);
    const y = between(0, S);
    if (fits(x, y, r, 1.1)) add(kind, x, y, r);
  }

  props.sort((a, b) => a.y - b.y);
  sceneryCache = props;
  return props;
}

function treeLobes(r: number, seed: number): [number, number, number][] {
  const { between } = randomSource(Math.floor(seed * 1e9));
  const lobes: [number, number, number][] = [[0, 0, r * 0.75]];
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + between(-0.4, 0.4);
    lobes.push([Math.cos(a) * r * 0.45, Math.sin(a) * r * 0.4, r * between(0.5, 0.62)]);
  }
  return lobes;
}

function bushLobes(r: number): [number, number, number][] {
  return [
    [-r * 0.4, 0, r * 0.65],
    [r * 0.4, r * 0.05, r * 0.6],
    [0, -r * 0.3, r * 0.6],
  ];
}

/** Rocks never move, so they're part of the static background. Trees and bushes sway: see ambient.ts. */
function drawRocks(ctx: CanvasRenderingContext2D): void {
  for (const p of scenery()) if (p.kind === 'rock') drawRock(ctx, p);
}

const PLANT_COLORS = {
  tree: { body: '#3e8a2f', light: '#58a83f', outline: 2.2 },
  bush: { body: '#4c9a36', light: '#6cbb4c', outline: 2 },
};

/**
 * A tree or bush seen from above: a cloud of round leaf clusters with a highlight, over a soft shadow.
 * `swayX` / `swayY` shift the leaves (not the shadow), so plants can move in the wind.
 */
export function drawPlant(ctx: CanvasRenderingContext2D, p: Prop, swayX = 0, swayY = 0): void {
  if (p.kind === 'rock') return;
  const colors = PLANT_COLORS[p.kind];
  const { r } = p;
  const x = p.x + swayX;
  const y = p.y + swayY;

  ctx.fillStyle = SHADOW;
  if (p.kind === 'tree') blob(ctx, p.x + r * 0.3, p.y + r * 0.45, r * 1.05, r * 0.8);
  else blob(ctx, p.x + 2, p.y + r * 0.5, r * 1.1, r * 0.6);
  ctx.fillStyle = OUTLINE;
  for (const [dx, dy, lr] of p.lobes) circle(ctx, x + dx, y + dy, lr + colors.outline);
  ctx.fillStyle = colors.body;
  for (const [dx, dy, lr] of p.lobes) circle(ctx, x + dx, y + dy, lr);
  ctx.fillStyle = colors.light;
  const shine = p.kind === 'tree' ? 0.62 : 0.5;
  for (const [dx, dy, lr] of p.lobes) circle(ctx, x + dx - lr * 0.18, y + dy - lr * 0.22, lr * shine);

  if (p.kind === 'tree') {
    ctx.fillStyle = 'rgba(190, 240, 140, 0.55)';
    circle(ctx, x - r * 0.3, y - r * 0.35, r * 0.18);
  } else if (p.seed < 0.3) {
    // Berries.
    ctx.fillStyle = '#e0414a';
    circle(ctx, x - r * 0.3, y + r * 0.1, 1.6);
    circle(ctx, x + r * 0.35, y - r * 0.1, 1.6);
    circle(ctx, x, y - r * 0.45, 1.6);
  }
}

/** A grey rock: lumpy outline, flat fill and a lighter top face. */
function drawRock(ctx: CanvasRenderingContext2D, p: Prop): void {
  const { between } = randomSource(Math.floor(p.seed * 1e9));
  const { x, y, r } = p;
  const corners = 7;
  const points: Vec[] = [];
  for (let k = 0; k < corners; k++) {
    const a = (k / corners) * Math.PI * 2;
    const d = r * between(0.8, 1.1);
    points.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d * 0.8 });
  }
  const shape = (scale: number, dx = 0, dy = 0) => {
    ctx.beginPath();
    points.forEach((q, i) => {
      const px = x + (q.x - x) * scale + dx;
      const py = y + (q.y - y) * scale + dy;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
  };
  ctx.fillStyle = SHADOW;
  shape(1.05, 2, 3);
  ctx.fill();
  ctx.fillStyle = '#9ea4a8';
  ctx.strokeStyle = '#3c4044';
  ctx.lineWidth = 2;
  shape(1);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#c6cbce';
  shape(0.55, -r * 0.2, -r * 0.25);
  ctx.fill();
}
