import { CREEP_WAVES, ECONOMY, MAP, SIM, SPELL_ORDER, SPELLS, STRUCTURES, TIER_UNLOCKS, UNITS, type SpellId } from '../config';
import { applyHits, buildIndex, edgeDistance, isAlive, nearestEnemyUnit, type EntityIndex, type Hit } from './combat';
import type { Command } from './commands';
import { BASE_POSITIONS, lanePath, pathLength, pointAlongPath } from './map';
import { castSpell, spellCost, updateSpells } from './spells';
import { decideUnit, expireBuffs, moveUnit, separateUnits, spawnUnit } from './units';
import { enemyOf, LANES, SIDES, type GameState, type LaneId, type RefusalReason, type Side, type Structure } from './types';

const PAYOUT_TICKS = Math.round(ECONOMY.payoutInterval * SIM.tickRate);
const WAVE_TICKS = Math.round(CREEP_WAVES.interval * SIM.tickRate);

/** Seconds per tick. The sim only ever advances by exactly this much. */
export const DT = 1 / SIM.tickRate;

export function createGame(seed = SIM.seed): GameState {
  const state: GameState = {
    tick: 0,
    rngState: seed,
    nextId: 1,
    units: [],
    structures: [],
    spells: [],
    players: SIDES.map(() => ({
      gold: ECONOMY.startGold,
      income: ECONOMY.startIncome,
      tier: 1 as const,
      spellReadyTick: Object.fromEntries(SPELL_ORDER.map((id) => [id, 0])) as Record<SpellId, number>,
    })),
    nextPayoutTick: PAYOUT_TICKS,
    nextWaveTick: Math.round(CREEP_WAVES.firstWaveAt * SIM.tickRate),
    events: [],
    winner: null,
  };

  for (const side of SIDES) {
    const base = BASE_POSITIONS[side];
    addStructure(state, side, 'ancient', null, 0, base.x, base.y);

    for (const lane of LANES) {
      const path = lanePath(side, lane);
      const len = pathLength(path);
      STRUCTURES.towerLanePositions.forEach((fraction, tier) => {
        const { point } = pointAlongPath(path, len * fraction);
        addStructure(state, side, 'tower', lane, tier, point.x, point.y);
      });
    }
  }
  return state;
}

/**
 * Advances the game by one tick, applying the given commands first.
 * Order: expire buffs, commands, creep wave, units and structures choose attacks, all hits land together,
 * spells land (or linger), separation, cleanup.
 */
export function step(state: GameState, commands: Command[]): void {
  state.events = [];
  if (state.winner !== null) return;

  expireBuffs(state);
  for (const cmd of commands) applyCommand(state, cmd);
  if (state.tick >= state.nextWaveTick) spawnCreepWave(state);

  const index = buildIndex(state);
  for (const u of state.units) {
    u.prevX = u.x;
    u.prevY = u.y;
  }
  const hits: Hit[] = [];
  // Units first all decide (from the same snapshot), then all move.
  const plans = state.units.map((u) => decideUnit(state, u, index, hits, DT));
  state.units.forEach((u, i) => moveUnit(u, plans[i], DT));
  for (const s of state.structures) {
    if (s.alive) updateStructure(state, s, index, hits);
  }
  applyHits(state, hits);
  updateSpells(state);
  separateUnits(state.units);
  removeDeadUnits(state);
  checkWinner(state);

  state.tick++;
  if (state.tick >= state.nextPayoutTick) payIncome(state);
}

/** Seconds until the next income payout. */
export function secondsToPayout(state: GameState): number {
  return (state.nextPayoutTick - state.tick) / SIM.tickRate;
}

/** Seconds until the next creep wave. */
export function secondsToWave(state: GameState): number {
  return (state.nextWaveTick - state.tick) / SIM.tickRate;
}

function spawnCreepWave(state: GameState): void {
  for (const side of SIDES) {
    for (const lane of LANES) {
      CREEP_WAVES.composition.forEach((type, i) => spawnUnit(state, side, type, lane, i));
    }
  }
  state.nextWaveTick += WAVE_TICKS;
  state.events.push({ type: 'creepWave' });
}

function payIncome(state: GameState): void {
  for (const side of SIDES) {
    const p = state.players[side];
    p.gold += p.income;
    state.events.push({ type: 'payout', side, amount: p.income });
  }
  state.nextPayoutTick += PAYOUT_TICKS;
}

/**
 * Commands are requests: the sim checks each one (gold, tier, timing) so no client can cheat,
 * and reports refusals as events so the HUD can say why.
 */
function applyCommand(state: GameState, cmd: Command): void {
  const refusal = checkCommand(state, cmd);
  if (refusal) {
    state.events.push({ type: 'commandRefused', side: cmd.side, command: cmd, reason: refusal });
    return;
  }
  const player = state.players[cmd.side];

  switch (cmd.type) {
    case 'sendUnit': {
      const stats = UNITS[cmd.unit];
      player.gold -= stats.cost;
      player.income += stats.incomeBonus;
      spawnUnit(state, cmd.side, cmd.unit, cmd.lane);
      state.events.push({ type: 'unitSent', side: cmd.side, unit: cmd.unit });
      break;
    }
    case 'unlockTier':
      player.gold -= TIER_UNLOCKS[cmd.tier].cost;
      player.tier = cmd.tier;
      state.events.push({ type: 'tierUnlocked', side: cmd.side, tier: cmd.tier });
      break;
    case 'castSpell':
      castSpell(state, cmd.side, cmd.spell, cmd.x, cmd.y);
      break;
  }
}

/** Returns why a command can't be applied right now, or null if it can. */
export function checkCommand(state: GameState, cmd: Command): RefusalReason | null {
  const player = state.players[cmd.side];
  switch (cmd.type) {
    case 'sendUnit': {
      const stats = Object.hasOwn(UNITS, cmd.unit) ? UNITS[cmd.unit] : undefined;
      if (!stats || stats.tier === 0 || !LANES.includes(cmd.lane)) return 'invalid';
      if (stats.tier > player.tier) return 'locked';
      if (player.gold < stats.cost) return 'gold';
      return null;
    }
    case 'unlockTier': {
      const unlock = Object.hasOwn(TIER_UNLOCKS, cmd.tier) ? TIER_UNLOCKS[cmd.tier] : undefined;
      if (!unlock || cmd.tier <= player.tier) return 'invalid';
      if (cmd.tier !== player.tier + 1) return 'locked';
      if (state.tick < unlock.availableAtSeconds * SIM.tickRate) return 'tooEarly';
      if (player.gold < unlock.cost) return 'gold';
      return null;
    }
    case 'castSpell': {
      if (!Object.hasOwn(SPELLS, cmd.spell) || !isMapCoord(cmd.x) || !isMapCoord(cmd.y)) return 'invalid';
      if (state.tick < player.spellReadyTick[cmd.spell]) return 'cooldown';
      if (player.gold < spellCost(state, cmd.spell)) return 'gold';
      return null;
    }
  }
}

/** Spell targets are whole world units inside the map, so every client lands them in the same place. */
function isMapCoord(v: number): boolean {
  return Number.isInteger(v) && v >= 0 && v <= MAP.size;
}

/** Seconds of game time elapsed. */
export function gameSeconds(state: GameState): number {
  return state.tick / SIM.tickRate;
}

/** Towers and the Ancient shoot enemy units only. They stick to one target until it dies or leaves range. */
function updateStructure(state: GameState, s: Structure, index: EntityIndex, hits: Hit[]): void {
  const stats = STRUCTURES[s.kind];
  s.attackTimer = Math.max(0, s.attackTimer - DT);

  const current = s.targetId !== null ? index.get(s.targetId) : undefined;
  const keep = current && isAlive(current) && edgeDistance(s, current) <= stats.attackRange;
  const target = keep ? current : nearestEnemyUnit(state, s, s.side, stats.attackRange);
  s.targetId = target ? target.id : null;

  if (target && s.attackTimer === 0) {
    hits.push({ target, amount: stats.damage });
    s.attackTimer = stats.attackCooldown;
    state.events.push({ type: 'attack', side: s.side, ranged: true, fromX: s.x, fromY: s.y, toX: target.x, toY: target.y });
  }
}

function removeDeadUnits(state: GameState): void {
  state.units = state.units.filter((u) => {
    if (u.hp > 0) return true;
    state.events.push({ type: 'death', side: u.side, kind: 'unit', x: u.x, y: u.y });
    // Only enemies deal damage, so the enemy side gets the bounty (whether a unit or a tower got the kill).
    const killer = enemyOf(u.side);
    const bounty = UNITS[u.type].bounty;
    state.players[killer].gold += bounty;
    state.events.push({ type: 'bounty', side: killer, amount: bounty, x: u.x, y: u.y });
    return false;
  });
}

function checkWinner(state: GameState): void {
  const fallen = state.structures.find((s) => s.kind === 'ancient' && !s.alive);
  if (!fallen) return;
  state.winner = enemyOf(fallen.side);
  state.events.push({ type: 'gameOver', winner: state.winner });
}

function addStructure(
  state: GameState,
  side: Side,
  kind: Structure['kind'],
  lane: LaneId | null,
  tier: number,
  x: number,
  y: number,
): void {
  const stats = STRUCTURES[kind];
  state.structures.push({
    kind,
    id: state.nextId++,
    side,
    lane,
    tier,
    x,
    y,
    hp: stats.hp,
    maxHp: stats.hp,
    radius: stats.radius,
    alive: true,
    targetId: null,
    attackTimer: 0,
  });
}
