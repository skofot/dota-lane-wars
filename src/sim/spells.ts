import { HEROES, SIM, SPELLS, type AreaEffectStats, type SpellEffect, type SpellId } from '../config';
import { length } from './math';
import { magicDamage, unitsInCircle } from './effects';
import { addBuff } from './units';
import type { ActiveSpell, AreaSource, GameState, Side } from './types';

// Area effects: player spells, and hero abilities that work like them (Skyfall).
// A cast puts an ActiveSpell into the state. It lands `delay` seconds later, and if it lingers, keeps
// applying its effect every tick until it ends. Keeping them in the state (not in the renderer) means
// both players see the same telegraph, and a saved or synced game includes them.

/** The area stats behind a source: a player spell, or a hero's area ultimate. */
export function areaStats(source: AreaSource): AreaEffectStats {
  if (source.kind === 'spell') return SPELLS[source.spell];
  const ult = HEROES[source.hero].abilities.ultimate;
  if (ult.kind !== 'area') throw new Error(`${source.hero}'s ultimate is not an area effect`);
  return ult.area;
}

/** Buff source key for an area effect (buffs from the same source refresh instead of stacking). */
function buffSource(source: AreaSource): string {
  return source.kind === 'spell' ? source.spell : `${source.hero}:ultimate`;
}

/** Gold cost of a spell right now. Rises with game time, capped. */
export function spellCost(state: GameState, spell: SpellId): number {
  const { base, perMinute, max } = SPELLS[spell].cost;
  const minutes = Math.floor(state.tick / (SIM.tickRate * 60));
  return Math.min(max, base + perMinute * minutes);
}

/** Seconds until `side` can cast `spell` again (0 if ready). */
export function spellCooldownLeft(state: GameState, side: Side, spell: SpellId): number {
  return Math.max(0, state.players[side].spellReadyTick[spell] - state.tick) / SIM.tickRate;
}

/** Pays for and schedules a player's spell. The command has already been checked (see checkCommand). */
export function castSpell(state: GameState, side: Side, spell: SpellId, x: number, y: number): void {
  const player = state.players[side];
  player.gold -= spellCost(state, spell);
  player.spellReadyTick[spell] = state.tick + ticks(SPELLS[spell].cooldown);
  startArea(state, side, { kind: 'spell', spell }, 1, x, y);
}

/**
 * Starts an area effect at whole-number (x, y). `power` multiplies its damage and healing.
 * Shared by player spells and hero abilities.
 */
export function startArea(state: GameState, side: Side, source: AreaSource, power: number, x: number, y: number): void {
  const stats = areaStats(source);
  const landTick = state.tick + ticks(stats.delay);
  const endTick = landTick + Math.max(1, ticks(stats.lingers));
  state.spells.push({ id: state.nextId++, side, source, power, x, y, castTick: state.tick, landTick, endTick });
  state.events.push({ type: 'spellCast', side, source, x, y, landTick });
}

/**
 * Applies every spell that has landed and isn't over, in cast order, then drops finished ones.
 * A spell's first application is its landing (and gets a 'spellLanded' event).
 */
export function updateSpells(state: GameState): void {
  for (const s of state.spells) {
    if (state.tick < s.landTick) continue;
    const affected = applyEffect(state, s);
    if (state.tick === s.landTick) {
      state.events.push({ type: 'spellLanded', side: s.side, source: s.source, x: s.x, y: s.y, affected });
    }
  }
  state.spells = state.spells.filter((s) => state.tick + 1 < s.endTick);
}

/** Applies a spell's effect once. Returns how many units (and towers) it touched. */
function applyEffect(state: GameState, s: ActiveSpell): number {
  const stats = areaStats(s.source);
  const effect: SpellEffect = stats.effect;
  const inArea = unitsInCircle(state, s.x, s.y, stats.radius);
  let affected = 0;

  switch (effect.kind) {
    case 'damage':
      for (const u of inArea) {
        if (u.side === s.side) continue;
        magicDamage(u, (effect.flat + u.maxHp * effect.maxHpFraction) * s.power);
        affected++;
      }
      break;

    case 'heal':
      for (const u of inArea) {
        if (u.side !== s.side) continue;
        u.hp = Math.min(u.maxHp, u.hp + Math.round((effect.flat + u.maxHp * effect.maxHpFraction) * s.power));
        affected++;
      }
      // Towers only: the Ancient can't be repaired, and destroyed towers stay destroyed.
      for (const t of state.structures) {
        if (t.kind !== 'tower' || !t.alive || t.side !== s.side) continue;
        if (length(t.x - s.x, t.y - s.y) > stats.radius + t.radius) continue;
        t.hp = Math.min(t.maxHp, t.hp + Math.round(t.maxHp * effect.towerFraction));
        affected++;
      }
      break;

    case 'buff': {
      const untilTick = state.tick + ticks(effect.duration);
      for (const u of inArea) {
        if ((effect.targets === 'own') !== (u.side === s.side)) continue;
        addBuff(u, { source: buffSource(s.source), moveSpeed: effect.moveSpeed, attackSpeed: effect.attackSpeed, untilTick });
        affected++;
      }
      break;
    }
  }
  return affected;
}

function ticks(seconds: number): number {
  return Math.round(seconds * SIM.tickRate);
}
