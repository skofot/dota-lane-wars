import { MAP, UNITS } from '../config';
import { BASE_POSITIONS, LANE_PATHS } from '../sim/map';
import { LANES, type GameState, type LaneId, type Side, type Structure, type Unit } from '../sim/types';

// Draws the game state. Reads the state, never changes it.

export const SIDE_COLORS = [
  { main: '#4fd16b', dark: '#1f5a2c', glow: 'rgba(79, 209, 107, 0.35)' }, // Light
  { main: '#e0483e', dark: '#6a1f1a', glow: 'rgba(224, 72, 62, 0.35)' }, // Dark
] as const;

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
    for (const s of state.structures) this.drawStructure(s);
    for (const u of state.units) this.drawUnit(u, opts.alpha);
    for (const s of state.structures) this.drawHealthBar(s.x, s.y - s.radius - 8, s.radius * 2, s.hp, s.maxHp, s.side);
    for (const u of state.units) {
      const { x, y } = lerpPos(u, opts.alpha);
      const r = UNITS[u.type].radius;
      if (u.hp < u.maxHp) this.drawHealthBar(x, y - r - 6, r * 2.4, u.hp, u.maxHp, u.side);
    }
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
    ctx.save();
    ctx.strokeStyle = SIDE_COLORS[side].glow;
    ctx.lineWidth = MAP.laneWidth + 14;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([22, 14]);
    ctx.lineDashOffset = -performance.now() / 40; // marching toward the enemy
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    path.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
    ctx.restore();
  }

  private drawStructure(s: Structure): void {
    const { ctx } = this;
    const c = SIDE_COLORS[s.side];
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
    const r = UNITS[u.type].radius;
    ctx.fillStyle = SIDE_COLORS[u.side].main;
    ctx.strokeStyle = '#0b0b0b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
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
