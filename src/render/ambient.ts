import { MAP } from '../config';
import { clearance, drawPlant, randomSource, RIVER, RIVER_W, scenery } from './terrain';

// Things that move on the map without being part of the game: trees and bushes swaying in the wind,
// sparkles drifting down the river, butterflies, and birds flying over now and then.
// Purely visual and driven by the clock (milliseconds), so it never touches the sim.

const S = MAP.size;

/** Keeps drawing inside the map square (trees at the edge, birds flying in and out). */
function clipToMap(ctx: CanvasRenderingContext2D): void {
  ctx.beginPath();
  ctx.rect(0, 0, S, S);
  ctx.clip();
}

/** Wind: gusts roll across the map from the top-left, so neighbouring trees move together. */
const WIND = {
  /** How far tree tops lean, as a share of their radius. */
  lean: 0.09,
  /** Seconds per gust cycle. */
  period: 5,
  /** How quickly a gust travels across the map (radians of phase per world unit). */
  travel: 0.006,
};

const BUTTERFLY_COUNT = 8;
const BUTTERFLY_COLORS = ['#fff3a0', '#ffffff', '#ffb3d9', '#b9a3ff', '#ffcf6b'];
const SPARKLE_COUNT = 34;
/** A flock crosses the map every this many seconds, taking FLIGHT_SECONDS to do it. */
const FLOCK_EVERY = 16;
const FLIGHT_SECONDS = 7;

interface Butterfly {
  x: number;
  y: number;
  phase: number;
  color: string;
}

export class Ambient {
  private butterflies: Butterfly[] = [];

  constructor() {
    const { next, between } = randomSource(99);
    while (this.butterflies.length < BUTTERFLY_COUNT) {
      const x = between(60, S - 60);
      const y = between(60, S - 60);
      if (clearance(x, y) < 50) continue;
      this.butterflies.push({ x, y, phase: next() * 100, color: BUTTERFLY_COLORS[this.butterflies.length % BUTTERFLY_COLORS.length] });
    }
  }

  /** On the ground, under units: river sparkles. */
  drawGround(ctx: CanvasRenderingContext2D, ms: number): void {
    const t = ms / 1000;
    ctx.save();
    clipToMap(ctx);
    ctx.lineCap = 'round';
    for (let i = 0; i < SPARKLE_COUNT; i++) {
      // Each sparkle drifts downstream, fading in and out, then starts again somewhere else.
      const cycle = 2.2 + (i % 5) * 0.3;
      const age = (t + i * 0.37) % cycle;
      const round = Math.floor((t + i * 0.37) / cycle);
      const { between } = randomSource(i * 7919 + round * 104729);
      const start = between(0, RIVER.length - 12);
      const idx = Math.min(RIVER.length - 2, Math.floor(start + age * 2.5));
      const a = RIVER[idx];
      const b = RIVER[idx + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = -(b.y - a.y) / len;
      const ny = (b.x - a.x) / len;
      const across = between(-RIVER_W * 0.32, RIVER_W * 0.32);
      const x = a.x + nx * across;
      const y = a.y + ny * across;
      const size = 2.5 + 2 * Math.sin((age / cycle) * Math.PI);
      ctx.globalAlpha = Math.sin((age / cycle) * Math.PI) * 0.85;
      ctx.strokeStyle = '#f4fdff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x - ((b.x - a.x) / len) * size, y - ((b.y - a.y) / len) * size);
      ctx.lineTo(x + ((b.x - a.x) / len) * size, y + ((b.y - a.y) / len) * size);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Trees and bushes, leaning with the wind. Drawn after the ground, before units (units stay on the roads). */
  drawPlants(ctx: CanvasRenderingContext2D, ms: number): void {
    const t = ms / 1000;
    ctx.save();
    clipToMap(ctx);
    for (const p of scenery()) {
      if (p.kind === 'rock') continue;
      const gust = Math.sin((t / WIND.period) * Math.PI * 2 - (p.x + p.y) * WIND.travel);
      const flutter = Math.sin(t * 2.3 + p.seed * 40) * 0.35;
      const lean = (gust * 0.75 + flutter) * WIND.lean * p.r * (p.kind === 'tree' ? 1 : 0.6);
      drawPlant(ctx, p, lean, lean * 0.4);
    }
    ctx.restore();
  }

  /** Above everything: butterflies and the odd flock of birds with their shadows. */
  drawSky(ctx: CanvasRenderingContext2D, ms: number): void {
    const t = ms / 1000;
    ctx.save();
    clipToMap(ctx);
    for (const b of this.butterflies) this.drawButterfly(ctx, b, t);
    this.drawFlock(ctx, t);
    ctx.restore();
  }

  private drawButterfly(ctx: CanvasRenderingContext2D, b: Butterfly, t: number): void {
    const p = b.phase;
    const x = b.x + Math.sin(t * 0.45 + p) * 45 + Math.sin(t * 1.3 + p * 2) * 8;
    const y = b.y + Math.sin(t * 0.33 + p * 1.7) * 32 + Math.sin(t * 1.9 + p) * 5;
    const heading = Math.cos(t * 0.45 + p) * 0.6;
    const flap = 0.25 + Math.abs(Math.sin(t * 13 + p * 5)) * 0.75;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(heading);
    ctx.fillStyle = 'rgba(20, 40, 10, 0.18)';
    ctx.beginPath();
    ctx.ellipse(3, 6, 3, 1.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = b.color;
    ctx.strokeStyle = '#2a2a2a';
    ctx.lineWidth = 0.8;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(side * 2.6 * flap, -0.8, 2.8 * flap, 2.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = '#2a2a2a';
    ctx.fillRect(-0.5, -2.5, 1, 4.5);
    ctx.restore();
  }

  /** Every FLOCK_EVERY seconds three birds cross the map in a V, wings beating, shadows trailing on the ground. */
  private drawFlock(ctx: CanvasRenderingContext2D, t: number): void {
    const flight = Math.floor(t / FLOCK_EVERY);
    const progress = (t % FLOCK_EVERY) / FLIGHT_SECONDS;
    if (progress > 1) return;
    const { between } = randomSource(flight * 31337 + 7);
    const angle = between(0, Math.PI * 2);
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    // Cross the whole map through a point near the middle.
    const cx = S / 2 + between(-200, 200);
    const cy = S / 2 + between(-200, 200);
    const reach = S * 0.85;
    const hx = cx + dx * reach * (progress * 2 - 1);
    const hy = cy + dy * reach * (progress * 2 - 1);

    for (const [back, side] of [[0, 0], [1, -1], [1, 1]]) {
      const x = hx - dx * back * 22 - dy * side * 18;
      const y = hy - dy * back * 22 + dx * side * 18;
      const beat = Math.sin(t * 9 + back * 1.3 + side);
      // Shadow far below, then the bird.
      this.drawBird(ctx, x + 26, y + 40, angle, beat, 'rgba(20, 40, 10, 0.2)', null);
      this.drawBird(ctx, x, y, angle, beat, '#f7f3ea', '#2a2a2a');
    }
  }

  private drawBird(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, beat: number, fill: string, outline: string | null): void {
    const span = 9;
    const lift = beat * 4;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(4, 0);
    ctx.quadraticCurveTo(-1, -span * 0.5 - lift, -4, -span);
    ctx.quadraticCurveTo(-2, -2, -5, 0);
    ctx.quadraticCurveTo(-2, 2, -4, span);
    ctx.quadraticCurveTo(-1, span * 0.5 + lift, 4, 0);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (outline) {
      ctx.strokeStyle = outline;
      ctx.lineWidth = 1.2;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    ctx.restore();
  }
}
