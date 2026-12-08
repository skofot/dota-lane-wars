// Short-lived cartoon particles: dust kicked up by feet, impact stars and sparks, smoke poofs, debris
// that bounces out of a destroyed building, and shockwave rings. Purely visual: uses Math.random and
// the clock, never the sim. Everything has a dark outline to match the rest of the art.

const OUTLINE = '#141414';
/** Hard cap so a huge fight can't slow the frame down. Oldest particles go first. */
const MAX_PARTICLES = 1200;
/** Pull on debris, in world units per second squared (debris flies in a fake height, z). */
const GRAVITY = 260;

type Kind = 'dust' | 'spark' | 'star' | 'smoke' | 'debris' | 'ring';

interface Particle {
  kind: Kind;
  /** Start time and lifetime, in ms. */
  start: number;
  life: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Height above the ground, for debris; drawn as an upward offset with a shadow below. */
  z: number;
  vz: number;
  size: number;
  spin: number;
  color: string;
}

const rand = (lo: number, hi: number) => lo + (hi - lo) * Math.random();

export class Particles {
  private list: Particle[] = [];

  clear(): void {
    this.list = [];
  }

  private add(p: Omit<Particle, 'start' | 'z' | 'vz' | 'spin'> & Partial<Pick<Particle, 'z' | 'vz' | 'spin'>>, now: number): void {
    if (this.list.length >= MAX_PARTICLES) this.list.shift();
    this.list.push({ z: 0, vz: 0, spin: 0, ...p, start: now });
  }

  /** A little puff of dirt behind a walking unit. */
  dust(x: number, y: number, now: number): void {
    this.add({ kind: 'dust', life: 450, x: x + rand(-3, 3), y: y + rand(-1, 1), vx: rand(-6, 6), vy: rand(-10, -4), size: rand(2.5, 4), color: '' }, now);
  }

  /** A melee blow or arrow landing: a white star that pops, plus a few sparks. Crits are bigger and red-gold. */
  impact(x: number, y: number, color: string, crit: boolean, now: number): void {
    this.add({ kind: 'star', life: crit ? 320 : 200, x, y, vx: 0, vy: 0, size: crit ? 11 : 6.5, spin: rand(0, Math.PI), color: crit ? '#ffd34d' : '#fffbe8' }, now);
    const sparks = crit ? 6 : 3;
    for (let i = 0; i < sparks; i++) {
      const a = rand(0, Math.PI * 2);
      const v = rand(60, crit ? 170 : 120);
      this.add({ kind: 'spark', life: rand(160, 260), x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, size: rand(2.5, 4), color }, now);
    }
  }

  /**
   * Something died: a cartoon poof of smoke, with bits of it flying out in its colour.
   * Big ones (buildings, heroes) also send out a shockwave ring and more, heavier debris.
   */
  poof(x: number, y: number, color: string, big: boolean, now: number): void {
    const puffs = big ? 9 : 4;
    const spread = big ? 22 : 7;
    for (let i = 0; i < puffs; i++) {
      const a = rand(0, Math.PI * 2);
      const d = rand(0, spread);
      this.add({
        kind: 'smoke', life: rand(big ? 600 : 380, big ? 950 : 520),
        x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, vx: Math.cos(a) * rand(10, 30), vy: Math.sin(a) * rand(10, 30) - 12,
        size: rand(big ? 10 : 4.5, big ? 18 : 7.5), color: '',
      }, now);
    }
    const bits = big ? 12 : 4;
    for (let i = 0; i < bits; i++) {
      const a = rand(0, Math.PI * 2);
      const v = rand(30, big ? 110 : 70);
      this.add({
        kind: 'debris', life: rand(500, big ? 1100 : 700), x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.6,
        z: 2, vz: rand(70, big ? 190 : 120), size: rand(big ? 3 : 2, big ? 5.5 : 3.5), spin: rand(-12, 12), color,
      }, now);
    }
    if (big) this.ring(x, y, color, 18, 90, 520, now);
  }

  /** A shockwave ring growing from `from` to `to` radius. */
  ring(x: number, y: number, color: string, from: number, to: number, life: number, now: number): void {
    this.add({ kind: 'ring', life, x, y, vx: from, vy: to, size: 0, color }, now);
  }

  /** A spell or ability landing: a ring at the edge of its area and sparkles in its colour. */
  burst(x: number, y: number, radius: number, color: string, now: number): void {
    this.ring(x, y, color, radius * 0.6, radius * 1.15, 480, now);
    const count = Math.round(6 + radius / 8);
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2);
      const d = rand(0, radius * 0.8);
      this.add({
        kind: 'spark', life: rand(300, 520), x: x + Math.cos(a) * d, y: y + Math.sin(a) * d,
        vx: Math.cos(a) * rand(20, 60), vy: Math.sin(a) * rand(20, 60) - 20, size: rand(3, 5), color,
      }, now);
    }
  }

  draw(ctx: CanvasRenderingContext2D, now: number): void {
    this.list = this.list.filter((p) => now - p.start < p.life);
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const p of this.list) {
      if (now < p.start) continue; // scheduled for later (an arrow still in flight)
      const age = (now - p.start) / 1000;
      const t = (now - p.start) / p.life; // 0 -> 1
      switch (p.kind) {
        case 'dust':
          ctx.globalAlpha = 0.5 * (1 - t);
          ctx.fillStyle = '#d8bf93';
          circle(ctx, p.x + p.vx * age, p.y + p.vy * age, p.size * (1 + t * 1.2));
          break;
        case 'spark': {
          // Slows down as it flies; drawn as a short outlined streak along its path.
          const ease = 1 - (1 - t) * (1 - t);
          const x = p.x + p.vx * ease * (p.life / 1000) * 0.6;
          const y = p.y + p.vy * ease * (p.life / 1000) * 0.6;
          const len = Math.hypot(p.vx, p.vy) || 1;
          const tail = p.size * (1 - t) + 1;
          ctx.globalAlpha = 1 - t * t;
          for (const [w, c] of [
            [p.size * 0.9 + 1.6, OUTLINE],
            [p.size * 0.9, p.color],
          ] as const) {
            ctx.strokeStyle = c;
            ctx.lineWidth = w;
            ctx.beginPath();
            ctx.moveTo(x - (p.vx / len) * tail, y - (p.vy / len) * tail);
            ctx.lineTo(x, y);
            ctx.stroke();
          }
          break;
        }
        case 'star': {
          // Pops up fast, then shrinks away.
          const scale = t < 0.3 ? t / 0.3 : 1 - (t - 0.3) / 0.7;
          ctx.globalAlpha = 1;
          ctx.fillStyle = p.color;
          ctx.strokeStyle = OUTLINE;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          star(ctx, p.x, p.y, p.size * (0.4 + scale * 0.8), p.size * (0.4 + scale * 0.8) * 0.45, 5, p.spin);
          ctx.fill();
          ctx.stroke();
          break;
        }
        case 'smoke': {
          const r = p.size * (0.7 + t * 0.8);
          const x = p.x + p.vx * age;
          const y = p.y + p.vy * age;
          ctx.globalAlpha = 1 - t * t;
          ctx.fillStyle = OUTLINE;
          circle(ctx, x, y, r + 1.6);
          ctx.fillStyle = '#ece8e0';
          circle(ctx, x, y, r);
          ctx.fillStyle = '#ffffff';
          circle(ctx, x - r * 0.3, y - r * 0.3, r * 0.45);
          break;
        }
        case 'debris': {
          // Flies up and falls back, bouncing once, with a shadow on the ground.
          let z = p.z + p.vz * age - 0.5 * GRAVITY * age * age;
          if (z < 0) z = Math.abs(z) * 0.3;
          const x = p.x + p.vx * age;
          const y = p.y + p.vy * age;
          ctx.globalAlpha = t > 0.75 ? (1 - t) / 0.25 : 1;
          ctx.fillStyle = 'rgba(15, 30, 10, 0.25)';
          circle(ctx, x, y + 1, p.size * 0.8);
          ctx.save();
          ctx.translate(x, y - z);
          ctx.rotate(p.spin * age);
          ctx.fillStyle = p.color;
          ctx.strokeStyle = OUTLINE;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.rect(-p.size / 2, -p.size / 2, p.size, p.size * 0.8);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
          break;
        }
        case 'ring': {
          const r = p.vx + (p.vy - p.vx) * (1 - (1 - t) * (1 - t));
          ctx.globalAlpha = 1 - t;
          for (const [w, c] of [
            [6 * (1 - t) + 3, OUTLINE],
            [4 * (1 - t) + 1.5, p.color],
          ] as const) {
            ctx.strokeStyle = c;
            ctx.lineWidth = w;
            ctx.beginPath();
            ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
            ctx.stroke();
          }
          break;
        }
      }
    }
    ctx.restore();
  }
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0, r), 0, Math.PI * 2);
  ctx.fill();
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, outer: number, inner: number, points: number, rotation: number): void {
  for (let i = 0; i < points * 2; i++) {
    const a = rotation + (i / (points * 2)) * Math.PI * 2;
    const len = i % 2 === 0 ? outer : inner;
    if (i === 0) ctx.moveTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    else ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
  }
  ctx.closePath();
}
