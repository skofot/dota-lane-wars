import { SIM, SPELLS, type SpellEffect, type SpellId } from '../config';
import { length } from './math';
import { addBuff } from './units';
import type { ActiveSpell, GameState, Side, Unit } from './types';

// Spells: a cast puts an ActiveSpell into the state. It lands `delay` seconds later, and if it
// lingers, keeps applying its effect every tick until it ends. Keeping spells in the state (not in the
// renderer) means both players see the same telegraph, and a saved or synced game includes them.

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

/** Pays for and schedules a spell. The command has already been checked (see checkCommand). */
export function castSpell(state: GameState, side: Side, spell: SpellId, x: number, y: number): void {
  const stats = SPELLS[spell];
  const player = state.players[side];
  player.gold -= spellCost(state, spell);
  player.spellReadyTick[spell] = state.tick + ticks(stats.cooldown);

  const landTick = state.tick + ticks(stats.delay);
  const endTick = landTick + Math.max(1, ticks(stats.lingers));
  state.spells.push({ id: state.nextId++, side, spell, x, y, castTick: state.tick, landTick, endTick });
  state.events.push({ type: 'spellCast', side, spell, x, y, landTick });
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
      state.events.push({ type: 'spellLanded', side: s.side, spell: s.spell, x: s.x, y: s.y, affected });
    }
  }
  state.spells = state.spells.filter((s) => state.tick + 1 < s.endTick);
}

/** Applies a spell's effect once. Returns how many units (and towers) it touched. */
function applyEffect(state: GameState, s: ActiveSpell): number {
  const stats = SPELLS[s.spell];
  const effect: SpellEffect = stats.effect;
  const inArea = unitsInArea(state, s.x, s.y, stats.radius);
  let affected = 0;

  switch (effect.kind) {
    case 'damage':
      for (const u of inArea) {
        if (u.side === s.side) continue;
        u.hp -= Math.round(effect.flat + u.maxHp * effect.maxHpFraction);
        affected++;
      }
      break;

    case 'heal':
      for (const u of inArea) {
        if (u.side !== s.side) continue;
        u.hp = Math.min(u.maxHp, u.hp + Math.round(effect.flat + u.maxHp * effect.maxHpFraction));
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
        addBuff(u, { source: s.spell, moveSpeed: effect.moveSpeed, attackSpeed: effect.attackSpeed, untilTick });
        affected++;
      }
      break;
    }
  }
  return affected;
}

/** Living units touching the circle (their body overlaps it, not just their centre inside it). */
function unitsInArea(state: GameState, x: number, y: number, radius: number): Unit[] {
  return state.units.filter((u) => u.hp > 0 && length(u.x - x, u.y - y) <= radius + u.radius);
}

function ticks(seconds: number): number {
  return Math.round(seconds * SIM.tickRate);
}
