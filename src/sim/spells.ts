import { SIM, SPELLS, type SpellId } from '../config';
import { length } from './math';
import type { GameState, PendingSpell, Side, Unit } from './types';

// Spells: a cast puts a PendingSpell into the state; it lands `delay` seconds later.
// Keeping pending spells in the state (not in the renderer) means both players see the same
// telegraph, and a saved or synced game includes spells in flight.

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
  player.spellReadyTick[spell] = state.tick + Math.round(stats.cooldown * SIM.tickRate);

  const landTick = state.tick + Math.round(stats.delay * SIM.tickRate);
  state.spells.push({ id: state.nextId++, side, spell, x, y, castTick: state.tick, landTick });
  state.events.push({ type: 'spellCast', side, spell, x, y, landTick });
}

/** Lands every spell whose time has come, in cast order. */
export function landSpells(state: GameState): void {
  const due = state.spells.filter((s) => s.landTick <= state.tick);
  if (due.length === 0) return;
  state.spells = state.spells.filter((s) => s.landTick > state.tick);
  for (const s of due) landSpell(state, s);
}

function landSpell(state: GameState, s: PendingSpell): void {
  const stats = SPELLS[s.spell];
  const effect = stats.effect;
  let affected = 0;

  switch (effect.kind) {
    case 'damage':
      for (const u of unitsInArea(state, s.x, s.y, stats.radius)) {
        if (u.side === s.side) continue;
        u.hp -= Math.round(effect.flat + u.maxHp * effect.maxHpFraction);
        affected++;
      }
      break;
  }
  state.events.push({ type: 'spellLanded', side: s.side, spell: s.spell, x: s.x, y: s.y, affected });
}

/** Living units touching the circle (their body overlaps it, not just their centre inside it). */
function unitsInArea(state: GameState, x: number, y: number, radius: number): Unit[] {
  return state.units.filter((u) => u.hp > 0 && length(u.x - x, u.y - y) <= radius + u.radius);
}
