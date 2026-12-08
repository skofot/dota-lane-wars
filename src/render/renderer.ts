import { HEROES, MAP, SIM, SPELLS, type HeroId, type SpellId } from '../config';
import { drawUnitShape } from './unitShapes';
import { drawTerrain } from './terrain';
import { drawAncient, drawRubble, drawTower } from './structures';
import { Ambient } from './ambient';
import { Particles } from './particles';
import { isVulnerable } from '../sim/combat';
import { isHeroType } from '../sim/heroes';
import { areaStats } from '../sim/spells';
import { LANE_PATHS, pathLength, pointAlongPath } from '../sim/map';
import { type GameEvent, type GameState, type ActiveSpell, type AreaSource, type LaneId, type Side, type Vec, type Structure, type Unit } from '../sim/types';

// Draws the game state. Reads the state, never changes it.

/**
 * Team colours. Light is blue and Dark is red, so both stand out on the green grass and brown roads.
 * main: units and accents; light: highlights; dark: shading and building trim; creep: the free lane wave;
 * glow: translucent tints. The HUD uses the same colours (--light / --dark in style.css).
 */
export const SIDE_COLORS = [
  { main: '#3f9cf2', light: '#a8d8ff', dark: '#1d4e8c', creep: '#2f74c0', glow: 'rgba(63, 156, 242, 0.35)' }, // Light
  { main: '#e8483b', light: '#ffb0a6', dark: '#7c2019', creep: '#b0352b', glow: 'rgba(232, 72, 59, 0.35)' }, // Dark
] as const;

/** Each spell's own colour, used for its telegraph, aiming circle and impact. */
const SPELL_COLORS: Record<SpellId, string> = {
  lightStrike: '#ffe27a',
  frostField: '#8fd8ff',
  handOfGod: '#8dffa6',
  battleRage: '#ff8a3d',
};

/** Colour of each hero's active ability effect. */
const HERO_ACTIVE_COLORS: Record<HeroId, string> = {
  gorran: '#ffa24d',
  vessa: '#c8ff8a',
  thundershade: '#9fd0ff',
};

/** Colour of an area effect: the spell's own colour, or the casting hero's. */
function areaColor(source: AreaSource): string {
  return source.kind === 'spell' ? SPELL_COLORS[source.spell] : HERO_ACTIVE_COLORS[source.hero];
}

/**
 * Buff rings around units are coloured by where the buff came from: a spell's colour, or for hero
 * abilities ("gorran:ultimate") the hero's colour. Stuns are always yellow.
 */
function buffColor(source: string, stun: boolean): string {
  if (stun) return '#fff27a';
  if (source in SPELL_COLORS) return SPELL_COLORS[source as SpellId];
  const hero = source.split(':')[0];
  return hero in HERO_ACTIVE_COLORS ? HERO_ACTIVE_COLORS[hero as HeroId] : '#ffffff';
}

/** Units are drawn this much larger than their collision radius, so they read at map scale. */
const UNIT_DRAW_SCALE = 1.35;

/** Lane-selection chevrons: distance apart and speed, in world units and world units per second. */
const CHEVRON_SPACING = 46;
const CHEVRON_SPEED = 40;
/** How long an arrow takes to fly, in ms; its impact lands when it arrives. */
const SHOT_MS = 180;
/** Minimum ms between dust puffs from one walking unit. */
const DUST_INTERVAL_MS = 170;


export interface RenderOptions {
  /** 0..1: how far we are between the last sim tick and the next, for smooth movement. */
  alpha: number;
  /** The human player's side and selected lane, highlighted on the map. */
  localSide: Side;
  selectedLane: LaneId;
  /** The spell being aimed and the world point under the cursor, or null when not aiming. */
  aim: { spell: SpellId; x: number; y: number } | null;
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private scale = 1;
  private offsetX = 0;
  private offsetY = 0;
  private background: HTMLCanvasElement | null = null;
  private effects: Effect[] = [];
  private ambient = new Ambient();
  private particles = new Particles();
  /** When each unit last kicked up dust (ms), so walkers puff at a steady pace. */
  private lastDust = new Map<number, number>();
  /** Screen shake from big explosions: strength in world units, fading out by `shakeUntil` (ms). */
  private shake = { strength: 0, start: 0, until: 0 };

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

    // From here on, draw in world coordinates (nudged while the screen shakes).
    const ms = performance.now();
    const { dx, dy } = this.shakeOffset(ms);
    ctx.setTransform(this.scale, 0, 0, this.scale, this.offsetX + dx * this.scale, this.offsetY + dy * this.scale);

    this.ambient.drawGround(ctx, ms);
    this.ambient.drawPlants(ctx, ms);
    this.drawSelectedLane(opts.localSide, opts.selectedLane);
    for (const s of state.structures) this.drawStructure(s, isVulnerable(state, s));
    // Spell areas lie on the ground under the units; their rim is drawn over them so it stays readable.
    const now = state.tick + opts.alpha;
    for (const sp of state.spells) this.drawSpellArea(sp, now, 'ground');
    for (const u of state.units) this.kickUpDust(u, opts.alpha, ms);
    for (const u of state.units) this.drawUnit(u, opts.alpha);
    for (const sp of state.spells) this.drawSpellArea(sp, now, 'rim');
    this.particles.draw(ctx, ms);
    this.drawEffects(ms);
    if (opts.aim) this.drawAim(opts.aim, opts.localSide);
    for (const s of state.structures) {
      if (s.alive) this.drawHealthBar(s.x, s.y - s.radius - 8, s.radius * 2, s.hp, s.maxHp, s.side);
    }
    for (const u of state.units) {
      const { x, y } = lerpPos(u, opts.alpha);
      const r = u.radius * UNIT_DRAW_SCALE;
      if (isHeroType(u.type)) {
        // Heroes always show their health and level.
        this.drawHealthBar(x, y - r - 12, r * 2.6, u.hp, u.maxHp, u.side);
        this.drawLevelBadge(x + r * 0.95, y + r * 0.85, state.players[u.side].hero.level, u.side);
      } else if (u.hp < u.maxHp) {
        this.drawHealthBar(x, y - r - 7, r * 2.2, u.hp, u.maxHp, u.side);
      }
    }
    this.ambient.drawSky(ctx, ms);
  }

  /** Walking units leave little puffs of dust behind them. */
  private kickUpDust(u: Unit, alpha: number, ms: number): void {
    if (u.x === u.prevX && u.y === u.prevY) return;
    const last = this.lastDust.get(u.id) ?? 0;
    if (ms - last < DUST_INTERVAL_MS) return;
    this.lastDust.set(u.id, ms);
    const { x, y } = lerpPos(u, alpha);
    this.particles.dust(x, y + u.radius * UNIT_DRAW_SCALE * 0.6, ms);
    // Forget units that have been still or gone a while, so the map doesn't grow forever.
    if (this.lastDust.size > 400) {
      for (const [id, t] of this.lastDust) if (ms - t > 2000) this.lastDust.delete(id);
    }
  }

  private startShake(strength: number, ms: number, duration: number): void {
    if (strength < this.shake.strength && ms < this.shake.until) return;
    this.shake = { strength, start: ms, until: ms + duration };
  }

  private shakeOffset(ms: number): { dx: number; dy: number } {
    if (ms >= this.shake.until) return { dx: 0, dy: 0 };
    const fade = (this.shake.until - ms) / (this.shake.until - this.shake.start);
    const s = this.shake.strength * fade;
    return { dx: Math.sin(ms * 0.09) * s, dy: Math.cos(ms * 0.113) * s };
  }

  /** Turns sim events into short-lived visual effects. Call with each tick's events. */
  addEvents(events: GameEvent[], localSide: Side): void {
    const now = performance.now();
    for (const e of events) {
      if (e.type === 'attack') {
        // Arrows fly for SHOT_MS and land with an impact; melee blows land at once.
        if (e.ranged) this.effects.push({ ...e, kind: 'shot', start: now, duration: SHOT_MS });
        this.particles.impact(e.toX, e.toY, SIDE_COLORS[e.side].light, !!e.crit, e.ranged ? now + SHOT_MS : now);
        if (e.crit) this.effects.push({ kind: 'crit', side: e.side, x: e.toX, y: e.toY, start: now, duration: 700 });
      } else if (e.type === 'heroAbility' && e.ability === 'ultimate') {
        this.effects.push({ kind: 'heroUltimate', side: e.side, hero: e.hero, x: e.x, y: e.y, points: e.points, start: now, duration: 1100 });
        this.particles.ring(e.x, e.y, HERO_ACTIVE_COLORS[e.hero], 12, 70, 650, now);
      } else if (e.type === 'heroAbility') {
        this.effects.push({
          kind: 'heroActive', side: e.side, hero: e.hero, x: e.x, y: e.y, dirX: e.dirX, dirY: e.dirY,
          points: e.points, jitter: e.points.map(() => (Math.random() - 0.5) * 16), start: now, duration: 500,
        });
        // Every enemy it struck gets its own impact.
        for (const p of e.points) this.particles.impact(p.x, p.y, HERO_ACTIVE_COLORS[e.hero], false, now);
      } else if (e.type === 'death') {
        const big = e.kind !== 'unit';
        this.particles.poof(e.x, e.y, SIDE_COLORS[e.side].main, big, now);
        if (big) this.startShake(e.kind === 'ancient' ? 9 : 4, now, e.kind === 'ancient' ? 700 : 350);
      } else if (e.type === 'heroLevelUp' && e.at) {
        // Off-map level-ups show only in the hero panel.
        this.effects.push({ kind: 'levelUp', side: e.side, x: e.at.x, y: e.at.y, level: e.level, start: now, duration: 1200 });
      } else if (e.type === 'heroDied') {
        this.particles.poof(e.x, e.y, SIDE_COLORS[e.side].main, true, now);
      } else if (e.type === 'heroSummoned') {
        // Arrives in a flash of team colour.
        this.particles.burst(e.x, e.y, 34, SIDE_COLORS[e.side].light, now);
      } else if (e.type === 'spellLanded') {
        this.effects.push({ kind: 'spell', side: e.side, source: e.source, x: e.x, y: e.y, start: now, duration: 550 });
        this.particles.burst(e.x, e.y, areaStats(e.source).radius, areaColor(e.source), now);
      } else if (e.type === 'bounty' && e.side === localSide) {
        this.effects.push({ kind: 'gold', side: e.side, x: e.x, y: e.y, amount: e.amount, start: now, duration: 900 });
      }
    }
  }

  clearEffects(): void {
    this.effects = [];
    this.particles.clear();
    this.lastDust.clear();
    this.shake.until = 0;
  }

  /** Converts a mouse position (client pixels) to world coordinates. */
  screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    return {
      x: ((clientX - rect.left) * dpr - this.offsetX) / this.scale,
      y: ((clientY - rect.top) * dpr - this.offsetY) / this.scale,
    };
  }

  /** Static parts of the map (see terrain.ts), drawn once to an offscreen canvas. */
  private buildBackground(): HTMLCanvasElement {
    const bg = document.createElement('canvas');
    bg.width = this.canvas.width;
    bg.height = this.canvas.height;
    const ctx = bg.getContext('2d')!;
    ctx.setTransform(this.scale, 0, 0, this.scale, this.offsetX, this.offsetY);
    drawTerrain(ctx);
    return bg;
  }

  private drawSelectedLane(side: Side, lane: LaneId): void {
    const { ctx } = this;
    const path = LANE_PATHS[side][lane];
    const c = SIDE_COLORS[side];
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Faint tint over the whole road.
    ctx.strokeStyle = c.glow;
    ctx.globalAlpha = 0.18;
    ctx.lineWidth = MAP.laneWidth - 10;
    ctx.beginPath();
    path.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
    ctx.globalAlpha = 0.9;

    // Chevrons marching toward the enemy base, kept clear of both plazas.
    const len = pathLength(path);
    const shift = ((performance.now() / 1000) * CHEVRON_SPEED) % CHEVRON_SPACING;
    for (let d = shift + MAP.baseRadius * 0.8; d < len - MAP.baseRadius * 0.8; d += CHEVRON_SPACING) {
      const { point, nextWaypoint } = pointAlongPath(path, d);
      const from = path[nextWaypoint - 1];
      const to = path[nextWaypoint];
      const angle = Math.atan2(to.y - from.y, to.x - from.x);
      ctx.save();
      ctx.translate(point.x, point.y);
      ctx.rotate(angle);
      for (const [width, color] of [
        [7, '#141414'],
        [3.5, c.light],
      ] as const) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(-5, -8);
        ctx.lineTo(4, 0);
        ctx.lineTo(-5, 8);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  private drawStructure(s: Structure, vulnerable: boolean): void {
    const { ctx } = this;
    const c = SIDE_COLORS[s.side];

    if (!s.alive) {
      drawRubble(ctx, s.x, s.y, s.radius, c);
      return;
    }

    if (!vulnerable) {
      // Shield: can't be attacked yet. A dark line under a white one, so it reads on grass and stone.
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.lineDashOffset = -performance.now() / 120;
      for (const [width, color] of [
        [4, 'rgba(20, 30, 50, 0.45)'],
        [2, 'rgba(235, 245, 255, 0.9)'],
      ] as const) {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.radius + 9, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (s.kind === 'ancient') drawAncient(ctx, s.x, s.y, s.radius, c);
    else drawTower(ctx, s.x, s.y, s.radius, c);
  }

  private drawUnit(u: Unit, alpha: number): void {
    const { x, y } = lerpPos(u, alpha);
    if (isHeroType(u.type)) this.drawHeroGlow(u, x, y);
    this.drawBuffRings(u, x, y);
    drawUnitShape(this.ctx, {
      type: u.type,
      x,
      y,
      r: u.radius * UNIT_DRAW_SCALE,
      heading: heading(u),
      // Creeps use the darker team colour so bought units stand out.
      fill: u.type === 'creep' ? SIDE_COLORS[u.side].creep : SIDE_COLORS[u.side].main,
      light: u.type === 'creep' ? undefined : SIDE_COLORS[u.side].light,
      shadow: true,
    });
  }

  /**
   * A spell's area, seen by both players. `now` is in ticks (fractional, for smooth animation).
   * Waiting to land: a tinted area in the caster's colour that fills from the centre as impact
   * approaches, with a rotating dashed rim in the spell's colour.
   * Lingering: the area filled with the spell's colour, fading out in its last moments.
   */
  private drawSpellArea(sp: ActiveSpell, now: number, layer: 'ground' | 'rim'): void {
    if (now >= sp.landTick) {
      this.drawLingeringArea(sp, now, layer);
      return;
    }
    const { ctx } = this;
    const r = areaStats(sp.source).radius;
    const progress = Math.min(1, Math.max(0, (now - sp.castTick) / Math.max(1, sp.landTick - sp.castTick)));
    const color = areaColor(sp.source);

    if (layer === 'ground') {
      ctx.fillStyle = SIDE_COLORS[sp.side].glow;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, r * progress, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      return;
    }
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([10, 7]);
    ctx.lineDashOffset = -performance.now() / 30;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawLingeringArea(sp: ActiveSpell, now: number, layer: 'ground' | 'rim'): void {
    const { ctx } = this;
    const r = areaStats(sp.source).radius;
    const color = areaColor(sp.source);
    const secondsLeft = (sp.endTick - now) / SIM.tickRate;
    const fade = Math.min(1, Math.max(0, secondsLeft / 0.6));

    ctx.save();
    if (layer === 'ground') {
      const grad = ctx.createRadialGradient(sp.x, sp.y, r * 0.2, sp.x, sp.y, r);
      grad.addColorStop(0, color);
      grad.addColorStop(1, SIDE_COLORS[sp.side].glow);
      ctx.globalAlpha = 0.28 * fade;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.globalAlpha = 0.8 * fade;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 5]);
      ctx.lineDashOffset = performance.now() / 60;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** The area under the cursor while aiming a spell. */
  private drawAim(aim: { spell: SpellId; x: number; y: number }, side: Side): void {
    const { ctx } = this;
    const r = SPELLS[aim.spell].radius;
    const color = SPELL_COLORS[aim.spell];
    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(aim.x, aim.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    // Small crosshair in the side colour.
    ctx.strokeStyle = SIDE_COLORS[side].main;
    ctx.beginPath();
    ctx.moveTo(aim.x - 6, aim.y);
    ctx.lineTo(aim.x + 6, aim.y);
    ctx.moveTo(aim.x, aim.y - 6);
    ctx.lineTo(aim.x, aim.y + 6);
    ctx.stroke();
    ctx.restore();
  }

  /** A soft glow in the side's colour under a hero, so it's easy to find on the map. */
  private drawHeroGlow(u: Unit, x: number, y: number): void {
    const { ctx } = this;
    const r = u.radius * UNIT_DRAW_SCALE * 2.1;
    const grad = ctx.createRadialGradient(x, y, r * 0.3, x, y, r);
    grad.addColorStop(0, SIDE_COLORS[u.side].glow);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  /** The hero's level in a small disc next to it. */
  private drawLevelBadge(x: number, y: number, level: number, side: Side): void {
    const { ctx } = this;
    ctx.fillStyle = '#0b0b0b';
    ctx.strokeStyle = SIDE_COLORS[side].main;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 9px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(level), x, y + 0.5);
    ctx.textBaseline = 'alphabetic';
  }

  /** One thin ring per active buff, just outside the unit, in the colour of its source. */
  private drawBuffRings(u: Unit, x: number, y: number): void {
    if (u.buffs.length === 0) return;
    const { ctx } = this;
    const r = u.radius * UNIT_DRAW_SCALE;
    ctx.lineWidth = 2;
    u.buffs.forEach((b, i) => {
      ctx.strokeStyle = buffColor(b.source, b.stun === true);
      ctx.beginPath();
      ctx.arc(x, y, r + 3 + i * 3, 0, Math.PI * 2);
      ctx.stroke();
      if (b.source.endsWith(':ultimate')) {
        // A hero's ultimate buff also gets a pulsing aura, so it reads at a glance.
        const pulse = (Math.sin(performance.now() / 120) + 1) / 2;
        ctx.save();
        ctx.globalAlpha = 0.35 + 0.35 * pulse;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, r + 7 + pulse * 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        ctx.lineWidth = 2;
      }
    });
  }

  private drawEffects(now: number): void {
    const { ctx } = this;
    this.effects = this.effects.filter((fx) => now - fx.start < fx.duration);

    for (const fx of this.effects) {
      const t = (now - fx.start) / fx.duration; // 0 -> 1

      if (fx.kind === 'shot') {
        // An arrow flying from the shooter to where the target stood, on a slight arc.
        const x = fx.fromX + (fx.toX - fx.fromX) * t;
        const y = fx.fromY + (fx.toY - fx.fromY) * t - Math.sin(t * Math.PI) * 10;
        // Point along the direction of travel (the arc's slope).
        const angle = Math.atan2(fx.toY - fx.fromY - Math.cos(t * Math.PI) * 10 * Math.PI, fx.toX - fx.fromX);
        this.drawArrow(x, y, angle, SIDE_COLORS[fx.side].light);
      } else if (fx.kind === 'crit') {
        // "Crit!" popping up in red.
        ctx.globalAlpha = 1 - t * t;
        ctx.fillStyle = '#ff5a4d';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 3;
        ctx.font = `800 ${12 + (1 - t) * 4}px "Segoe UI", sans-serif`;
        ctx.textAlign = 'center';
        const y = fx.y - 14 - t * 16;
        ctx.strokeText('Crit!', fx.x, y);
        ctx.fillText('Crit!', fx.x, y);
        ctx.globalAlpha = 1;
      } else if (fx.kind === 'heroActive') {
        this.drawHeroActive(fx, t);
      } else if (fx.kind === 'heroUltimate') {
        this.drawHeroUltimate(fx, t);
      } else if (fx.kind === 'levelUp') {
        // A golden ring rising out of the hero, and "Level n" floating up.
        ctx.globalAlpha = 1 - t;
        ctx.strokeStyle = '#ffd34d';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, 12 + t * 30, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#ffd34d';
        ctx.strokeStyle = '#000';
        ctx.textAlign = 'center';
        ctx.font = '800 14px "Segoe UI", sans-serif';
        const y = fx.y - 26 - t * 26;
        ctx.strokeText(`Level ${fx.level}`, fx.x, y);
        ctx.fillText(`Level ${fx.level}`, fx.x, y);
        ctx.globalAlpha = 1;
      } else if (fx.kind === 'spell') {
        // Impact: a bright flash filling the area.
        const r = areaStats(fx.source).radius;
        ctx.globalAlpha = 0.55 * (1 - t);
        ctx.fillStyle = areaColor(fx.source);
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        // The ring and sparkles come from the particle burst (see addEvents).
      } else if (fx.kind === 'gold') {
        // "+4" floating up and fading out.
        ctx.globalAlpha = 1 - t * t;
        ctx.fillStyle = '#ffd34d';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 3;
        ctx.textAlign = 'center';
        ctx.font = '800 13px "Segoe UI", sans-serif';
        const y = fx.y - 12 - t * 22;
        ctx.strokeText(`+${fx.amount}`, fx.x, y);
        ctx.fillText(`+${fx.amount}`, fx.x, y);
        ctx.globalAlpha = 1;
      }
    }
  }

  /** A cartoon arrow: dark outline, light shaft, white head. */
  private drawArrow(x: number, y: number, angle: number, color: string): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.lineCap = 'round';
    for (const [w, c] of [
      [4.2, '#141414'],
      [2, color],
    ] as const) {
      ctx.strokeStyle = c;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(-9, 0);
      ctx.lineTo(2, 0);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#141414';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(6, 0);
    ctx.lineTo(0, -3.2);
    ctx.lineTo(0, 3.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  /** The moment a hero's active fires: shockwave (slam), wedge (cone) or lightning (chain). */
  private drawHeroActive(fx: Extract<Effect, { kind: 'heroActive' }>, t: number): void {
    const { ctx } = this;
    const active = HEROES[fx.hero].abilities.active;
    const color = HERO_ACTIVE_COLORS[fx.hero];
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;

    if (active.kind === 'slam') {
      const r = active.radius * (0.3 + 0.7 * Math.min(1, t * 2));
      ctx.globalAlpha = 0.3 * (1 - t);
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1 - t;
      ctx.lineWidth = 5 * (1 - t) + 1;
      ctx.stroke();
    } else if (active.kind === 'cone') {
      const angle = Math.atan2(fx.dirY, fx.dirX);
      const half = ((active.angle / 2) * Math.PI) / 180;
      ctx.globalAlpha = 0.35 * (1 - t);
      ctx.beginPath();
      ctx.moveTo(fx.x, fx.y);
      ctx.arc(fx.x, fx.y, active.range, angle - half, angle + half);
      ctx.closePath();
      ctx.fill();
      // An arrow streak to each unit hit.
      ctx.globalAlpha = 1 - t;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (const p of fx.points) {
        ctx.moveTo(fx.x, fx.y);
        ctx.lineTo(fx.x + (p.x - fx.x) * Math.min(1, t * 3), fx.y + (p.y - fx.y) * Math.min(1, t * 3));
      }
      ctx.stroke();
    } else {
      // Jagged lightning from the hero through every unit hit.
      ctx.globalAlpha = 1 - t;
      ctx.lineWidth = 2.5;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(fx.x, fx.y);
      let from = { x: fx.x, y: fx.y };
      fx.points.forEach((p, i) => {
        const mx = (from.x + p.x) / 2 + fx.jitter[i];
        const my = (from.y + p.y) / 2 - fx.jitter[i];
        ctx.lineTo(mx, my);
        ctx.lineTo(p.x, p.y);
        from = p;
      });
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();
  }

  /** An ultimate going off: a double burst around the hero, its name above, and a bolt to an area target. */
  private drawHeroUltimate(fx: Extract<Effect, { kind: 'heroUltimate' }>, t: number): void {
    const { ctx } = this;
    const color = HERO_ACTIVE_COLORS[fx.hero];
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 1 - t;
    for (const delay of [0, 0.2]) {
      const k = Math.max(0, Math.min(1, (t - delay) * 2));
      if (k === 0) continue;
      ctx.lineWidth = 4 * (1 - k) + 1;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, 14 + k * 55, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const p of fx.points) {
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(fx.x, fx.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
    const name = HEROES[fx.hero].abilities.ultimate.name;
    ctx.globalAlpha = Math.min(1, 2 * (1 - t));
    ctx.fillStyle = color;
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.font = 'bold 15px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    const y = fx.y - 34 - t * 14;
    ctx.strokeText(name, fx.x, y);
    ctx.fillText(name, fx.x, y);
    ctx.restore();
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
  | (EffectTiming & { kind: 'gold'; side: Side; x: number; y: number; amount: number })
  | (EffectTiming & { kind: 'spell'; side: Side; source: AreaSource; x: number; y: number })
  | (EffectTiming & { kind: 'levelUp'; side: Side; x: number; y: number; level: number })
  | (EffectTiming & { kind: 'crit'; side: Side; x: number; y: number })
  | (EffectTiming & { kind: 'heroUltimate'; side: Side; hero: HeroId; x: number; y: number; points: Vec[] })
  | (EffectTiming & {
      kind: 'heroActive';
      side: Side;
      hero: HeroId;
      x: number;
      y: number;
      dirX: number;
      dirY: number;
      points: Vec[];
      /** Random sideways kinks for the lightning, fixed when the effect starts. */
      jitter: number[];
    });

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

