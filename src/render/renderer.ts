import { MAP, UNITS, type UnitRole } from '../config';
import { isVulnerable } from '../sim/combat';
import { BASE_POSITIONS, LANE_PATHS } from '../sim/map';
import { LANES, type GameEvent, type GameState, type LaneId, type Side, type Structure, type Unit } from '../sim/types';

// Draws the game state. Reads the state, never changes it.

export const SIDE_COLORS = [
  { main: '#4fd16b', dark: '#1f5a2c', creep: '#2f8a45', glow: 'rgba(79, 209, 107, 0.35)' }, // Light
  { main: '#e0483e', dark: '#6a1f1a', creep: '#93322b', glow: 'rgba(224, 72, 62, 0.35)' }, // Dark
] as const;

/** Units are drawn this much larger than their collision radius, so they read at map scale. */
const UNIT_DRAW_SCALE = 1.35;

/** How each role is drawn. Placeholder art: swap for sprites later. Tier shows through size (radius in config). */
const ROLE_SHAPES: Record<UnitRole, 'circle' | 'triangle' | 'square' | 'dart'> = {
  melee: 'circle',
  ranged: 'triangle',
  tank: 'square',
  raider: 'dart',
};

export interface RenderOptions {
  /** 0..1: how far we are between the last sim tick and the next, for smooth movement. */
  alpha: number;
  /** The human player's side and selected lane, highlighted on the map. */
  localSide: Side;
  selectedLane: LaneId;
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private scale = 1;
  private offsetX = 0;
  private offsetY = 0;
  private background: HTMLCanvasElement | null = null;
  private effects: Effect[] = [];

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D not supported');
    this.ctx = ctx;
  }

  /** Call when the window size changes. Fits the square map into the canvas. */
  resize(width: number, height: number): void {
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;

    const margin = 16;
    const fit = Math.min(width, height) - margin * 2;
    this.scale = (fit / MAP.size) * dpr;
    this.offsetX = ((width - fit) / 2) * dpr;
    this.offsetY = ((height - fit) / 2) * dpr;
    this.background = null; // rebuild at the new size
  }

  render(state: GameState, opts: RenderOptions): void {
    const { ctx } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#07080b';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    if (!this.background) this.background = this.buildBackground();
    ctx.drawImage(this.background, 0, 0);

    // From here on, draw in world coordinates.
    ctx.setTransform(this.scale, 0, 0, this.scale, this.offsetX, this.offsetY);

    this.drawSelectedLane(opts.localSide, opts.selectedLane);
    for (const s of state.structures) this.drawStructure(s, isVulnerable(state, s));
    for (const u of state.units) this.drawUnit(u, opts.alpha);
    this.drawEffects(performance.now());
    for (const s of state.structures) {
      if (s.alive) this.drawHealthBar(s.x, s.y - s.radius - 8, s.radius * 2, s.hp, s.maxHp, s.side);
    }
    for (const u of state.units) {
      const { x, y } = lerpPos(u, opts.alpha);
      const r = u.radius * UNIT_DRAW_SCALE;
      if (u.hp < u.maxHp) this.drawHealthBar(x, y - r - 7, r * 2.2, u.hp, u.maxHp, u.side);
    }
  }

  /** Turns sim events into short-lived visual effects. Call with each tick's events. */
  addEvents(events: GameEvent[], localSide: Side): void {
    const now = performance.now();
    for (const e of events) {
      if (e.type === 'attack') {
        this.effects.push(e.ranged ? { ...e, kind: 'shot', start: now, duration: 180 } : { ...e, kind: 'hit', start: now, duration: 140 });
      } else if (e.type === 'death') {
        const big = e.kind !== 'unit';
        this.effects.push({ kind: 'death', side: e.side, x: e.x, y: e.y, big, start: now, duration: big ? 900 : 380 });
      } else if (e.type === 'bounty' && e.side === localSide) {
        this.effects.push({ kind: 'gold', side: e.side, x: e.x, y: e.y, amount: e.amount, start: now, duration: 900 });
      }
    }
  }

  clearEffects(): void {
    this.effects = [];
  }

  /** Static parts of the map (ground, river, lanes, bases), drawn once to an offscreen canvas. */
  private buildBackground(): HTMLCanvasElement {
    const bg = document.createElement('canvas');
    bg.width = this.canvas.width;
    bg.height = this.canvas.height;
    const ctx = bg.getContext('2d')!;
    ctx.setTransform(this.scale, 0, 0, this.scale, this.offsetX, this.offsetY);
    const S = MAP.size;

    // Ground: green-tinted at Light's corner, red-tinted at Dark's.
    const ground = ctx.createLinearGradient(0, S, S, 0);
    ground.addColorStop(0, '#16261a');
    ground.addColorStop(0.5, '#15171a');
    ground.addColorStop(1, '#2a1616');
    ctx.fillStyle = ground;
    ctx.fillRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, S, S);
    ctx.clip();

    // River, from top-left to bottom-right.
    ctx.strokeStyle = '#13283a';
    ctx.lineWidth = 70;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(S, S);
    ctx.stroke();

    // Lanes.
    ctx.lineJoin = 'round';
    for (const lane of LANES) {
      const path = LANE_PATHS[0][lane];
      for (const [width, color] of [
        [MAP.laneWidth + 8, '#1d1812'],
        [MAP.laneWidth, '#3a3024'],
      ] as const) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        path.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();
      }
    }

    // Base areas.
    BASE_POSITIONS.forEach((pos, side) => {
      const grad = ctx.createRadialGradient(pos.x, pos.y, 10, pos.x, pos.y, MAP.baseRadius);
      grad.addColorStop(0, SIDE_COLORS[side].glow);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, MAP.baseRadius, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();

    // Map border.
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 4;
    ctx.strokeRect(0, 0, S, S);
    return bg;
  }

  private drawSelectedLane(side: Side, lane: LaneId): void {
    const { ctx } = this;
    const path = LANE_PATHS[side][lane];
    const trace = () => {
      ctx.beginPath();
      path.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    };
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Faint tint over the whole lane.
    ctx.strokeStyle = SIDE_COLORS[side].glow;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = MAP.laneWidth;
    trace();
    ctx.stroke();

    // Bright dashes marching toward the enemy base.
    ctx.globalAlpha = 0.8;
    ctx.strokeStyle = SIDE_COLORS[side].main;
    ctx.lineWidth = 4;
    ctx.lineCap = 'butt';
    ctx.setLineDash([16, 18]);
    ctx.lineDashOffset = -performance.now() / 25;
    trace();
    ctx.stroke();
    ctx.restore();
  }

  private drawStructure(s: Structure, vulnerable: boolean): void {
    const { ctx } = this;
    const c = SIDE_COLORS[s.side];

    if (!s.alive) {
      // Rubble.
      ctx.fillStyle = '#2b2925';
      ctx.strokeStyle = '#0b0b0b';
      ctx.lineWidth = 2;
      polygon(ctx, s.x, s.y, s.radius * 0.8, 5, 0.4);
      ctx.fill();
      ctx.stroke();
      return;
    }

    if (!vulnerable) {
      // Shield: can't be attacked yet.
      ctx.strokeStyle = 'rgba(180, 200, 255, 0.35)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.radius + 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.lineWidth = 3;
    ctx.strokeStyle = '#0b0b0b';
    ctx.fillStyle = c.dark;

    if (s.kind === 'ancient') {
      // Octagon with a bright core.
      polygon(ctx, s.x, s.y, s.radius, 8, Math.PI / 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = c.main;
      polygon(ctx, s.x, s.y, s.radius * 0.45, 4, 0);
      ctx.fill();
    } else {
      // Square tower with a coloured top.
      const r = s.radius;
      ctx.fillRect(s.x - r, s.y - r, r * 2, r * 2);
      ctx.strokeRect(s.x - r, s.y - r, r * 2, r * 2);
      ctx.fillStyle = c.main;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawUnit(u: Unit, alpha: number): void {
    const { ctx } = this;
    const { x, y } = lerpPos(u, alpha);
    const r = u.radius * UNIT_DRAW_SCALE;
    // Creeps use the darker team colour so bought units stand out.
    ctx.fillStyle = u.type === 'creep' ? SIDE_COLORS[u.side].creep : SIDE_COLORS[u.side].main;
    ctx.strokeStyle = '#0b0b0b';
    ctx.lineWidth = 2;
    switch (ROLE_SHAPES[UNITS[u.type].role]) {
      case 'circle':
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        break;
      case 'triangle':
        polygon(ctx, x, y, r * 1.25, 3, -Math.PI / 2);
        break;
      case 'square':
        polygon(ctx, x, y, r * 1.2, 4, Math.PI / 4);
        break;
      case 'dart': {
        const a = heading(u);
        const point = (ang: number, len: number) => [x + Math.cos(a + ang) * len, y + Math.sin(a + ang) * len] as const;
        ctx.beginPath();
        ctx.moveTo(...point(0, r * 1.6));
        ctx.lineTo(...point(2.5, r * 1.1));
        ctx.lineTo(...point(Math.PI, r * 0.35));
        ctx.lineTo(...point(-2.5, r * 1.1));
        ctx.closePath();
        break;
      }
    }
    ctx.fill();
    ctx.stroke();
  }

  private drawEffects(now: number): void {
    const { ctx } = this;
    this.effects = this.effects.filter((fx) => now - fx.start < fx.duration);

    for (const fx of this.effects) {
      const t = (now - fx.start) / fx.duration; // 0 -> 1
      const color = SIDE_COLORS[fx.side].main;

      if (fx.kind === 'shot') {
        // A bolt flying from the shooter to where the target stood.
        const x = fx.fromX + (fx.toX - fx.fromX) * t;
        const y = fx.fromY + (fx.toY - fx.fromY) * t;
        const tail = Math.max(0, t - 0.25);
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.6;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(fx.fromX + (fx.toX - fx.fromX) * tail, fx.fromY + (fx.toY - fx.fromY) * tail);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#fff6d8';
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
      } else if (fx.kind === 'hit') {
        // A quick flash on the target.
        ctx.globalAlpha = 1 - t;
        ctx.fillStyle = '#fff6d8';
        ctx.beginPath();
        ctx.arc(fx.toX, fx.toY, 5 + t * 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      } else if (fx.kind === 'gold') {
        // "+4" floating up and fading out.
        ctx.globalAlpha = 1 - t * t;
        ctx.fillStyle = '#ffd34d';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 3;
        ctx.font = 'bold 13px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        const y = fx.y - 12 - t * 22;
        ctx.strokeText(`+${fx.amount}`, fx.x, y);
        ctx.fillText(`+${fx.amount}`, fx.x, y);
        ctx.globalAlpha = 1;
      } else {
        // An expanding, fading ring.
        ctx.globalAlpha = 1 - t;
        ctx.strokeStyle = color;
        ctx.lineWidth = fx.big ? 5 : 2;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, (fx.big ? 20 : 6) + t * (fx.big ? 70 : 16), 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
  }

  private drawHealthBar(cx: number, y: number, width: number, hp: number, maxHp: number, side: Side): void {
    const { ctx } = this;
    const h = 4;
    const x = cx - width / 2;
    ctx.fillStyle = '#000';
    ctx.fillRect(x - 1, y - 1, width + 2, h + 2);
    ctx.fillStyle = '#3a1010';
    ctx.fillRect(x, y, width, h);
    ctx.fillStyle = SIDE_COLORS[side].main;
    ctx.fillRect(x, y, width * Math.max(0, hp / maxHp), h);
  }
}

interface EffectTiming {
  /** performance.now() when the effect started, in ms. */
  start: number;
  duration: number;
}
type Effect =
  | (EffectTiming & { kind: 'shot'; side: Side; fromX: number; fromY: number; toX: number; toY: number })
  | (EffectTiming & { kind: 'hit'; side: Side; fromX: number; fromY: number; toX: number; toY: number })
  | (EffectTiming & { kind: 'death'; side: Side; x: number; y: number; big: boolean })
  | (EffectTiming & { kind: 'gold'; side: Side; x: number; y: number; amount: number });

/** Direction a unit is moving in; units standing still face the enemy base. */
function heading(u: Unit): number {
  const dx = u.x - u.prevX;
  const dy = u.y - u.prevY;
  if (dx * dx + dy * dy > 1e-4) return Math.atan2(dy, dx);
  return u.side === 0 ? -Math.PI / 4 : (Math.PI * 3) / 4;
}

function lerpPos(u: Unit, alpha: number): { x: number; y: number } {
  return { x: u.prevX + (u.x - u.prevX) * alpha, y: u.prevY + (u.y - u.prevY) * alpha };
}

function polygon(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, sides: number, rotation: number): void {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = rotation + (i / sides) * Math.PI * 2;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}
