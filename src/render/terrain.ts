import { MAP } from '../config';
import type { Vec } from '../sim/types';

// Painted ground details for the static background. Drawn once per resize, so it can afford
// lots of small strokes. Uses its own seeded random numbers so the map looks the same every time.

/** Colours of the dirt roads, from the soft outer edge to the worn centre. */
const ROAD = {
  shoulder: 'rgba(58, 40, 22, 0.16)',
  edge: '#7d5d3a',
  dirt: '#a07b4f',
  worn: '#b08c62',
  light: 'rgba(214, 186, 140, 0.14)',
  dark: 'rgba(96, 68, 40, 0.10)',
  pebble: 'rgba(70, 52, 34, 0.35)',
};

/** Small seeded random number generator (mulberry32), local to the renderer. */
function randomSource(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tracePath(ctx: CanvasRenderingContext2D, path: Vec[]): void {
  ctx.beginPath();
  path.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
}

/** Sideways unit vector at waypoint i of a path. */
function sidewaysAt(path: Vec[], i: number): Vec {
  const a = path[Math.max(0, i - 1)];
  const b = path[Math.min(path.length - 1, i + 1)];
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
}

function blob(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, angle: number): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Dirt roads that look walked on: a soft shoulder fading into the ground, a ragged edge,
 * a lighter worn strip down the middle, and smudges and pebbles scattered along the way.
 */
export function drawRoads(ctx: CanvasRenderingContext2D, paths: Vec[][]): void {
  const W = MAP.laneWidth;
  const random = randomSource(7);
  const between = (lo: number, hi: number) => lo + (hi - lo) * random();

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Soft shoulder: a few wide, faint strokes so the road fades into the ground instead of a hard line.
  ctx.strokeStyle = ROAD.shoulder;
  for (const extra of [16, 8]) {
    ctx.lineWidth = W + extra;
    for (const path of paths) {
      tracePath(ctx, path);
      ctx.stroke();
    }
  }

  // 2. Darker rim, then the dirt itself, slightly narrower so the rim shows as an edge.
  for (const [width, color] of [
    [W + 2, ROAD.edge],
    [W - 6, ROAD.dirt],
  ] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    for (const path of paths) {
      tracePath(ctx, path);
      ctx.stroke();
    }
  }

  for (const path of paths) {
    const angleAt = (i: number) => {
      const n = sidewaysAt(path, i);
      return Math.atan2(n.x, -n.y); // along the road
    };

    // 3. Ragged edges: dirt bites out past the rim here and there.
    ctx.fillStyle = ROAD.dirt;
    for (let i = 0; i < path.length; i++) {
      if (random() < 0.75) continue;
      const n = sidewaysAt(path, i);
      const side = random() < 0.5 ? -1 : 1;
      const d = side * (W / 2 - between(2, 6));
      blob(ctx, path[i].x + n.x * d, path[i].y + n.y * d, between(6, 11), between(2, 4), angleAt(i));
    }

    // 4. Worn middle: where most feet go, the dirt is paler. Drawn as overlapping blobs, not a stripe.
    ctx.fillStyle = ROAD.worn;
    ctx.globalAlpha = 0.45;
    for (let i = 0; i < path.length; i++) {
      const n = sidewaysAt(path, i);
      const d = between(-W * 0.12, W * 0.12);
      blob(ctx, path[i].x + n.x * d, path[i].y + n.y * d, between(12, 20), between(W * 0.16, W * 0.24), angleAt(i));
    }
    ctx.globalAlpha = 1;

    // 5. Smudges: light scuffs and darker damp patches, stretched along the road.
    for (let i = 0; i < path.length; i++) {
      if (random() < 0.7) continue;
      const n = sidewaysAt(path, i);
      const d = between(-W * 0.38, W * 0.38);
      ctx.fillStyle = random() < 0.6 ? ROAD.light : ROAD.dark;
      blob(ctx, path[i].x + n.x * d, path[i].y + n.y * d, between(8, 18), between(3, 7), angleAt(i) + between(-0.25, 0.25));
    }

    // 6. Pebbles, mostly toward the edges where they get kicked.
    ctx.fillStyle = ROAD.pebble;
    for (let i = 0; i < path.length; i++) {
      if (random() < 0.85) continue;
      const n = sidewaysAt(path, i);
      const d = (random() < 0.5 ? -1 : 1) * between(W * 0.2, W * 0.46);
      blob(ctx, path[i].x + n.x * d, path[i].y + n.y * d, between(1, 2.4), between(1, 2), 0);
    }
  }
  ctx.restore();
}
