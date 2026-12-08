import {
  CREEP_WAVES,
  ECONOMY,
  HERO_ORDER,
  HERO_RULES,
  MAP,
  SIM,
  SPELL_ORDER,
  SPELLS,
  STRUCTURES,
  TIER_UNLOCKS,
  UNITS,
  type HeroId,
  type UnitTypeId,
  type SpellId,
} from '../config';
import { applyHits, buildIndex, edgeDistance, isAlive, nearestEnemyUnit, type EntityIndex, type Hit } from './combat';
import type { Command } from './commands';
import { BASE_POSITIONS, lanePath, pathLength, pointAlongPath } from './map';
import { updateHeroAbilities } from './heroAbilities';
import { awardXp, isHero, onHeroDied, summonHero } from './heroes';
import { castSpell, spellCost, updateSpells } from './spells';
import { decideUnit, expireBuffs, moveUnit, separateUnits, spawnUnit } from './units';
import { enemyOf, LANES, SIDES, type GameState, type LaneId, type RefusalReason, type Side, type Structure } from './types';

const PAYOUT_TICKS = Math.round(ECONOMY.payoutInterval * SIM.tickRate);
const WAVE_TICKS = Math.round(CREEP_WAVES.interval * SIM.tickRate);

/** Seconds per tick. The sim only ever advances by exactly this much. */
export const DT = 1 / SIM.tickRate;

/** `heroes`: each side's hero pick, indexed by Side. */
export function createGame(seed = SIM.seed, heroes: readonly HeroId[] = [HERO_ORDER[0], HERO_ORDER[0]]): GameState {
  const state: GameState = {
    tick: 0,
    rngState: seed,
    nextId: 1,
    units: [],
    structures: [],
    spells: [],
    players: SIDES.map((side) => ({
      gold: ECONOMY.startGold,
      income: ECONOMY.startIncome,
      tier: 1 as const,
      spellReadyTick: Object.fromEntries(SPELL_ORDER.map((id) => [id, 0])) as Record<SpellId, number>,
      // The first summon is free and possible from the start.
      hero: { id: heroes[side], level: 1, xp: 0, unitId: null, readyTick: 0, activeReadyTick: 0, ultimateReadyTick: 0 },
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
 * Order: expire buffs, regen, commands, creep wave, units and structures choose attacks, all hits land together,
 * spells land (or linger), hero abilities, separation, cleanup.
 */
export function step(state: GameState, commands: Command[]): void {
  state.events = [];
  if (state.winner !== null) return;

  expireBuffs(state);
  regenerate(state);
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
  const destroyed = applyHits(state, hits);
  for (const s of destroyed) {
    if (s.kind === 'tower') awardXp(state, enemyOf(s.side), HERO_RULES.towerXp, s.x, s.y);
  }
  updateSpells(state);
  updateHeroAbilities(state);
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
    case 'summonHero':
      summonHero(state, cmd.side, cmd.lane);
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
    case 'summonHero': {
      if (!LANES.includes(cmd.lane) || player.hero.unitId !== null) return 'invalid';
      if (state.tick < player.hero.readyTick) return 'cooldown';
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

/**
 * Removes dead units and pays out for them. Only enemies deal damage, so the enemy side gets the
 * bounty (whether a unit, a tower or a spell got the kill), and its hero gets XP if it's close by.
 */
function removeDeadUnits(state: GameState): void {
  const dead = state.units.filter((u) => u.hp <= 0);
  if (dead.length === 0) return;
  state.units = state.units.filter((u) => u.hp > 0);

  for (const u of dead) {
    state.events.push({ type: 'death', side: u.side, kind: 'unit', x: u.x, y: u.y });
    const killer = enemyOf(u.side);
    if (isHero(u)) {
      onHeroDied(state, u, killer);
      continue;
    }
    const bounty = UNITS[u.type as UnitTypeId].bounty;
    state.players[killer].gold += bounty;
    state.events.push({ type: 'bounty', side: killer, amount: bounty, x: u.x, y: u.y });
    awardXp(state, killer, bounty * HERO_RULES.xpPerBountyGold, u.x, u.y);
  }
}

/** Units with regen (heroes) heal a little every tick, up to max HP. */
function regenerate(state: GameState): void {
  for (const u of state.units) {
    if (u.stats.regen > 0 && u.hp > 0) u.hp = Math.min(u.maxHp, u.hp + u.stats.regen * DT);
  }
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
