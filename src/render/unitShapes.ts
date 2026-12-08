import { HEROES, UNITS, type HeroId, type UnitTypeId } from '../config';

// Placeholder art for units: one silhouette per unit type, drawn with canvas paths.
// Used by the map renderer and by the HUD card icons, so both always match.
// Swap this file for sprites later.

/** Outline colour per tier: dark for Tier 1 (and creeps), silver for Tier 2, gold for Tier 3. */
const TIER_OUTLINE = ['#0b0b0b', '#0b0b0b', '#dfe5ee', '#ffd34d'] as const;
const TIER_LINE_WIDTH = [2, 2, 2.2, 2.6] as const;
/** Heroes get a thick white outline so they stand out from every unit. */
const HERO_OUTLINE = '#ffffff';
const HERO_LINE_WIDTH = 3;

export interface UnitDrawing {
  type: UnitTypeId | HeroId;
  x: number;
  y: number;
  /** Drawn radius (the renderer scales up the collision radius). */
  r: number;
  /** Facing angle in radians, used by the darts. 0 = right. */
  heading: number;
  fill: string;
}

export function drawUnitShape(ctx: CanvasRenderingContext2D, d: UnitDrawing): void {
  const { type, x, y, r, heading, fill } = d;
  const hero = Object.hasOwn(HEROES, type);
  const tier = hero ? 0 : UNITS[type as UnitTypeId].tier;

  ctx.fillStyle = fill;
  ctx.strokeStyle = hero ? HERO_OUTLINE : TIER_OUTLINE[tier];
  ctx.lineWidth = hero ? HERO_LINE_WIDTH : TIER_LINE_WIDTH[tier];
  ctx.lineJoin = 'round';

  ctx.beginPath();
  SILHOUETTES[type](ctx, x, y, r, heading);
  ctx.fill();
  ctx.stroke();

  DETAILS[type]?.(ctx, x, y, r, heading);
}

/** Draws a unit or hero shape into a small HUD canvas (card icons, portraits), sized for the screen's pixel density. */
export function drawIcon(canvas: HTMLCanvasElement, type: UnitTypeId | HeroId, size: number, r: number, fill: string): void {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = canvas.height = Math.round(size * dpr);
  canvas.style.width = canvas.style.height = `${size}px`;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);
  drawUnitShape(ctx, { type, x: size / 2, y: size / 2 + r * 0.25, r, heading: 0, fill });
}

type PathFn = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number, heading: number) => void;

const SILHOUETTES: Record<UnitTypeId | HeroId, PathFn> = {
  // Heroes
  /** Strength: a broad hexagon with two horns. */
  gorran: (ctx, x, y, r) => {
    polygon(ctx, x, y, r * 1.1, 6, Math.PI / 6);
    ctx.moveTo(x - r * 0.75, y - r * 0.6);
    ctx.lineTo(x - r * 1.25, y - r * 1.45);
    ctx.lineTo(x - r * 0.3, y - r * 0.95);
    ctx.closePath();
    ctx.moveTo(x + r * 0.75, y - r * 0.6);
    ctx.lineTo(x + r * 1.25, y - r * 1.45);
    ctx.lineTo(x + r * 0.3, y - r * 0.95);
    ctx.closePath();
  },
  /** Agility: a tall diamond (an arrowhead). */
  vessa: (ctx, x, y, r) => {
    ctx.moveTo(x, y - r * 1.45);
    ctx.lineTo(x + r * 0.95, y);
    ctx.lineTo(x, y + r * 1.2);
    ctx.lineTo(x - r * 0.95, y);
    ctx.closePath();
  },
  /** Intelligence: a six-pointed star. */
  thundershade: (ctx, x, y, r) => star(ctx, x, y, r * 1.35, r * 0.75, 6, -Math.PI / 2),

  // Melee
  grunt: (ctx, x, y, r) => ctx.arc(x, y, r, 0, Math.PI * 2),
  berserker: (ctx, x, y, r) => star(ctx, x, y, r * 1.18, r * 0.92, 8, 0),
  champion: (ctx, x, y, r) => {
    ctx.arc(x, y, r, 0, Math.PI * 2);
    // Crown: three points above the head.
    ctx.moveTo(x - r * 0.75, y - r * 0.55);
    ctx.lineTo(x - r * 0.75, y - r * 1.35);
    ctx.lineTo(x - r * 0.35, y - r * 0.95);
    ctx.lineTo(x, y - r * 1.5);
    ctx.lineTo(x + r * 0.35, y - r * 0.95);
    ctx.lineTo(x + r * 0.75, y - r * 1.35);
    ctx.lineTo(x + r * 0.75, y - r * 0.55);
    ctx.closePath();
  },
  creep: (ctx, x, y, r) => ctx.arc(x, y, r, 0, Math.PI * 2),

  // Ranged
  archer: (ctx, x, y, r) => polygon(ctx, x, y, r * 1.25, 3, -Math.PI / 2),
  crossbow: (ctx, x, y, r) => {
    polygon(ctx, x, y, r * 1.25, 3, -Math.PI / 2);
    // Crossbar.
    ctx.rect(x - r * 1.35, y - r * 0.35, r * 2.7, r * 0.5);
  },
  sorcerer: (ctx, x, y, r) => star(ctx, x, y, r * 1.4, r * 0.62, 5, -Math.PI / 2),

  // Tank
  knight: (ctx, x, y, r) => polygon(ctx, x, y, r * 1.2, 4, Math.PI / 4),
  ogre: (ctx, x, y, r) => polygon(ctx, x, y, r * 1.18, 6, 0),
  golem: (ctx, x, y, r) => polygon(ctx, x, y, r * 1.2, 8, Math.PI / 8),

  // Raider (point the way they run)
  wolf: (ctx, x, y, r, a) => shapeAt(ctx, x, y, a, [[1.6 * r, 0], [-0.9 * r, 0.75 * r], [-0.35 * r, 0], [-0.9 * r, -0.75 * r]]),
  warg: (ctx, x, y, r, a) =>
    shapeAt(ctx, x, y, a, [
      [1.6 * r, 0], [-0.2 * r, 0.9 * r], [0.15 * r, 0.3 * r], [-1.1 * r, 0.9 * r],
      [-0.7 * r, 0], [-1.1 * r, -0.9 * r], [0.15 * r, -0.3 * r], [-0.2 * r, -0.9 * r],
    ]),
  drake: (ctx, x, y, r, a) =>
    shapeAt(ctx, x, y, a, [
      [1.7 * r, 0], [0.3 * r, 0.35 * r], [-0.3 * r, 1.45 * r], [-0.6 * r, 0.3 * r],
      [-1.3 * r, 0.25 * r], [-1.3 * r, -0.25 * r], [-0.6 * r, -0.3 * r], [-0.3 * r, -1.45 * r], [0.3 * r, -0.35 * r],
    ]),
};

/** Extra marks drawn on top of the filled silhouette. */
const DETAILS: Partial<Record<UnitTypeId | HeroId, PathFn>> = {
  gorran: (ctx, x, y, r) => {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    polygon(ctx, x, y, r * 0.5, 6, Math.PI / 6);
    ctx.fill();
  },
  vessa: (ctx, x, y, r) => {
    // A bow across the diamond.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x - r * 0.15, y, r * 0.7, -Math.PI / 2.4, Math.PI / 2.4);
    ctx.moveTo(x - r * 0.15 + Math.cos(Math.PI / 2.4) * r * 0.7, y - Math.sin(Math.PI / 2.4) * r * 0.7);
    ctx.lineTo(x - r * 0.15 + Math.cos(Math.PI / 2.4) * r * 0.7, y + Math.sin(Math.PI / 2.4) * r * 0.7);
    ctx.stroke();
  },
  thundershade: (ctx, x, y, r) => {
    // A lightning bolt.
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(x + r * 0.25, y - r * 0.6);
    ctx.lineTo(x - r * 0.2, y + r * 0.05);
    ctx.lineTo(x + r * 0.2, y + r * 0.05);
    ctx.lineTo(x - r * 0.25, y + r * 0.6);
    ctx.stroke();
  },
  champion: (ctx, x, y, r) => {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath();
    ctx.arc(x, y + r * 0.1, r * 0.4, 0, Math.PI * 2);
    ctx.fill();
  },
  sorcerer: (ctx, x, y, r) => {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.3, 0, Math.PI * 2);
    ctx.fill();
  },
  ogre: (ctx, x, y, r) => {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.beginPath();
    polygon(ctx, x, y, r * 0.55, 6, 0);
    ctx.fill();
  },
  golem: (ctx, x, y, r) => {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fillRect(x - r * 0.5, y - r * 0.5, r, r);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x - r * 0.9, y - r * 0.2);
    ctx.lineTo(x - r * 0.5, y - r * 0.2);
    ctx.moveTo(x + r * 0.5, y + r * 0.3);
    ctx.lineTo(x + r * 0.95, y + r * 0.3);
    ctx.stroke();
  },
};

/** Adds a regular polygon to the current path. */
export function polygon(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, sides: number, rotation: number): void {
  for (let i = 0; i < sides; i++) {
    const a = rotation + (i / sides) * Math.PI * 2;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, outer: number, inner: number, points: number, rotation: number): void {
  for (let i = 0; i < points * 2; i++) {
    const a = rotation + (i / (points * 2)) * Math.PI * 2;
    const len = i % 2 === 0 ? outer : inner;
    const px = x + Math.cos(a) * len;
    const py = y + Math.sin(a) * len;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/** Adds a closed shape given in unit-local coordinates (x forward), rotated to `angle`. */
function shapeAt(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, points: [number, number][]): void {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  points.forEach(([px, py], i) => {
    const wx = x + px * c - py * s;
    const wy = y + px * s + py * c;
    if (i === 0) ctx.moveTo(wx, wy);
    else ctx.lineTo(wx, wy);
  });
  ctx.closePath();
}
