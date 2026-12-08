import { polygon } from './unitShapes';

// Cartoon buildings, seen from above with a hint of height: each stands on a darker front face,
// with a soft shadow, thick dark outlines and the team colour on top.

export interface TeamColors {
  main: string;
  light: string;
  dark: string;
  glow: string;
}

const OUTLINE = '#141414';
const STONE = { top: '#b3ab9a', front: '#7d7566', merlon: '#cfc8b8', inner: '#968e7e' };
const SHADOW = 'rgba(15, 30, 10, 0.3)';
/** Towers are drawn a bit larger than their collision radius, so they read as buildings. */
const TOWER_DRAW_SCALE = 1.15;

function fillAndOutline(ctx: CanvasRenderingContext2D, fill: string, width = 3): void {
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = width;
  ctx.stroke();
}

function roundedSquare(ctx: CanvasRenderingContext2D, x: number, y: number, half: number, corner: number): void {
  ctx.beginPath();
  ctx.roundRect(x - half, y - half, half * 2, half * 2, corner);
}

/** A squat stone tower: front wall, battlements round the top, and a team-coloured dome in the middle. */
export function drawTower(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, c: TeamColors): void {
  const r = radius * TOWER_DRAW_SCALE;
  const lift = r * 0.4; // how much taller the top sits than the ground
  ctx.save();
  ctx.lineJoin = 'round';

  ctx.fillStyle = SHADOW;
  ctx.beginPath();
  ctx.ellipse(x + r * 0.25, y + r * 0.85, r * 1.25, r * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();

  // Front wall, then the top.
  roundedSquare(ctx, x, y, r, r * 0.25);
  fillAndOutline(ctx, STONE.front);
  roundedSquare(ctx, x, y - lift, r, r * 0.25);
  fillAndOutline(ctx, STONE.top);

  // Battlements: blocks on the corners and edge middles.
  const m = r * 0.32;
  for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) {
    const bx = x + dx * (r - m * 0.75);
    const by = y - lift + dy * (r - m * 0.75);
    ctx.beginPath();
    ctx.rect(bx - m / 2, by - m / 2, m, m);
    fillAndOutline(ctx, STONE.merlon, 1.6);
  }

  // Team dome with a shine.
  ctx.beginPath();
  ctx.arc(x, y - lift, r * 0.48, 0, Math.PI * 2);
  fillAndOutline(ctx, c.main, 2.4);
  ctx.fillStyle = c.light;
  ctx.beginPath();
  ctx.ellipse(x - r * 0.17, y - lift - r * 0.17, r * 0.18, r * 0.11, -0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** The Ancient: an octagonal stone keep holding a big faceted crystal in the team colour. */
export function drawAncient(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, c: TeamColors): void {
  const lift = r * 0.22;
  ctx.save();
  ctx.lineJoin = 'round';

  ctx.fillStyle = SHADOW;
  ctx.beginPath();
  ctx.ellipse(x + r * 0.2, y + r * 0.7, r * 1.15, r * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  polygon(ctx, x, y, r, 8, Math.PI / 8);
  fillAndOutline(ctx, STONE.front, 3.5);
  ctx.beginPath();
  polygon(ctx, x, y - lift, r, 8, Math.PI / 8);
  fillAndOutline(ctx, STONE.top, 3.5);
  ctx.beginPath();
  polygon(ctx, x, y - lift, r * 0.72, 8, Math.PI / 8);
  fillAndOutline(ctx, STONE.inner, 2);

  // Soft glow behind the crystal.
  const cy = y - lift - r * 0.15;
  const glow = ctx.createRadialGradient(x, cy, r * 0.1, x, cy, r * 0.75);
  glow.addColorStop(0, c.glow);
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, cy, r * 0.75, 0, Math.PI * 2);
  ctx.fill();

  // Crystal: a tall diamond with a dark right half and a bright left facet.
  const top = { x, y: cy - r * 0.62 };
  const right = { x: x + r * 0.36, y: cy };
  const bottom = { x, y: cy + r * 0.45 };
  const left = { x: x - r * 0.36, y: cy };
  const diamond = () => {
    ctx.beginPath();
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(right.x, right.y);
    ctx.lineTo(bottom.x, bottom.y);
    ctx.lineTo(left.x, left.y);
    ctx.closePath();
  };
  diamond();
  ctx.fillStyle = c.main;
  ctx.fill();
  ctx.fillStyle = c.dark;
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.moveTo(top.x, top.y);
  ctx.lineTo(right.x, right.y);
  ctx.lineTo(bottom.x, bottom.y);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = c.light;
  ctx.beginPath();
  ctx.moveTo(top.x, top.y + r * 0.12);
  ctx.lineTo(left.x + r * 0.12, left.y);
  ctx.lineTo(x - r * 0.04, cy - r * 0.05);
  ctx.closePath();
  ctx.fill();
  diamond();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();
}

/** What's left of a destroyed building: a heap of grey stones with a few shards of team colour. */
export function drawRubble(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, c: TeamColors): void {
  const r = radius * 1.3;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.fillStyle = SHADOW;
  ctx.beginPath();
  ctx.ellipse(x + r * 0.15, y + r * 0.35, r * 0.95, r * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();
  const stones: [number, number, number, number, string][] = [
    [-0.45, 0.1, 0.38, 0.3, STONE.front],
    [0.4, 0.15, 0.34, 1.1, STONE.top],
    [0, -0.2, 0.42, 2.2, STONE.top],
    [-0.15, 0.35, 0.28, 0.7, STONE.merlon],
    [0.3, -0.35, 0.2, 1.7, c.dark],
    [-0.4, -0.3, 0.18, 0.4, c.main],
  ];
  for (const [dx, dy, size, turn, fill] of stones) {
    ctx.beginPath();
    polygon(ctx, x + dx * r, y + dy * r, size * r, 5, turn);
    fillAndOutline(ctx, fill, 2);
  }
  ctx.restore();
}
