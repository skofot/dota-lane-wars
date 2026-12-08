import { AI, SIM, TIERS, UNITS, UNITS_BY_TIER, type AiDifficulty, type AiLevel, type UnitRole, type UnitTypeId } from '../config';
import type { CommandQueue } from '../sim/commands';
import { isHeroType } from '../sim/heroes';
import { checkCommand } from '../sim/sim';
import { BASE_POSITIONS } from '../sim/map';
import { mulberry32 } from '../sim/rng';
import { enemyOf, LANES, type GameState, type LaneId, type Side } from '../sim/types';
import { length } from '../sim/math';

// A simple rule-based opponent. It plays like a human would: it reads the game state and issues
// commands through the same queue, so it can never do anything a player couldn't.
//
// Each decision:
//  1. Score every lane: defend where enemy units are winning (more so the closer they are to our
//     base, and if our towers there are hurt), push where the enemy's towers are weakest, plus noise.
//  2. Pick units with weighted randomness: fighters when defending, tanks and runners when pushing,
//     and less of whatever it bought last, so it mixes unit types.
//  3. Spend until out of gold, sometimes saving up for a pricier unit instead.
//
// The hero is summoned (checked every tick, after a delay set by difficulty) on the lane that most
// needs defending or is the best push. Its abilities cast themselves, so the AI does nothing else with it.

/** Value of a unit when weighing lane strength. Creeps are free, so they get a fixed value. */
const CREEP_VALUE = 12;
/** Value of a hero when weighing lane strength. */
const HERO_VALUE = 250;
/** Distance from one base to the other, used to measure how far a unit has pushed. */
const BASE_DISTANCE = length(BASE_POSITIONS[1].x - BASE_POSITIONS[0].x, BASE_POSITIONS[1].y - BASE_POSITIONS[0].y);

const BASE_ROLE_WEIGHTS: Record<UnitRole, number> = { melee: 1, ranged: 0.8, tank: 0.7, raider: 0.35 };
/** Units from tiers below the AI's highest still get bought, just less often. */
const LOWER_TIER_WEIGHT = 0.35;

interface LaneInfo {
  lane: LaneId;
  /** > 0 when enemy units in the lane outweigh ours, scaled to roughly 0..2. */
  threat: number;
  /** 0..1: how hurt our towers in this lane are. */
  ourTowerDamage: number;
  /** 0..1: how hurt the enemy's towers in this lane are (1 = both destroyed). */
  enemyTowerDamage: number;
}

export class AiPlayer {
  private level: AiLevel;
  private rngState: number;
  private nextThinkTick = 0;
  private lastRole: UnitRole | null = null;
  /** Tick from which the hero could be summoned, while it waits off the map; null while it's on the map. */
  private heroAvailableSince: number | null = null;

  constructor(
    readonly side: Side,
    readonly difficulty: AiDifficulty = AI.difficulty,
    seed = 0xa1,
  ) {
    this.level = AI.levels[difficulty];
    this.rngState = seed;
  }

  /** Call once per sim tick, before stepping. Schedules commands when it's time to think. */
  update(state: GameState, commands: CommandQueue): void {
    if (state.winner !== null) return;
    this.updateHero(state, commands);
    if (state.tick < this.nextThinkTick) return;
    this.nextThinkTick = state.tick + Math.round(this.level.thinkInterval * SIM.tickRate);
    this.think(state, commands);
  }

  /** Summons the hero once it has been available for `heroSummonDelay` seconds. */
  private updateHero(state: GameState, commands: CommandQueue): void {
    const hero = state.players[this.side].hero;
    if (hero.unitId !== null || state.tick < hero.readyTick) {
      this.heroAvailableSince = null;
      return;
    }
    this.heroAvailableSince ??= state.tick;
    if (state.tick < this.heroAvailableSince + Math.round(this.level.heroSummonDelay * SIM.tickRate)) return;

    const summon = { type: 'summonHero' as const, side: this.side, lane: this.pickHeroLane(state) };
    if (checkCommand(state, summon) === null) commands.schedule(state.tick, summon);
  }

  /**
   * The lane with the most threat (enemies winning there, or our towers hurt), or the best push
   * (enemy towers already hurt), whichever scores higher. Weaker AIs sometimes just pick at random.
   */
  private pickHeroLane(state: GameState): LaneId {
    const lanes = LANES.map((lane) => this.analyseLane(state, lane));
    if (this.random() >= this.level.smartLaneChance) return lanes[Math.floor(this.random() * lanes.length)].lane;

    const { defendWeight, pushWeight, laneNoise } = this.level;
    let best = lanes[0];
    let bestScore = -Infinity;
    for (const info of lanes) {
      const defend = defendWeight * (Math.max(0, info.threat) + info.ourTowerDamage);
      const push = pushWeight * info.enemyTowerDamage;
      const score = Math.max(defend, push) + laneNoise * this.random();
      if (score > bestScore) {
        best = info;
        bestScore = score;
      }
    }
    return best.lane;
  }

  private think(state: GameState, commands: CommandQueue): void {
    const player = state.players[this.side];
    let gold = player.gold;
    const available = TIERS.filter((t) => t <= player.tier).flatMap((t) => UNITS_BY_TIER[t]);
    const cheapest = Math.min(...available.map((id) => UNITS[id].cost));

    for (let buys = 0; buys < this.level.maxBuysPerThink && gold >= cheapest; buys++) {
      const lane = this.pickLane(state);
      let unit = this.pickUnit(lane, available, player.tier);

      if (UNITS[unit].cost > gold) {
        if (this.random() < this.level.saveChance) return; // save up for it
        unit = this.pickUnit(lane, available.filter((id) => UNITS[id].cost <= gold), player.tier);
      }
      commands.schedule(state.tick, { type: 'sendUnit', side: this.side, unit, lane: lane.lane });
      gold -= UNITS[unit].cost;
      this.lastRole = UNITS[unit].role;
    }
  }

  private pickLane(state: GameState): LaneInfo {
    const lanes = LANES.map((lane) => this.analyseLane(state, lane));
    if (this.random() >= this.level.smartLaneChance) return lanes[Math.floor(this.random() * lanes.length)];

    const { defendWeight, pushWeight, laneNoise } = this.level;
    let best = lanes[0];
    let bestScore = -Infinity;
    for (const info of lanes) {
      const score =
        defendWeight * (Math.max(0, info.threat) + info.ourTowerDamage) +
        pushWeight * info.enemyTowerDamage +
        laneNoise * this.random();
      if (score > bestScore) {
        best = info;
        bestScore = score;
      }
    }
    return best;
  }

  /** Picks one of `options` at random, weighted by what the lane needs and by tier. */
  private pickUnit(lane: LaneInfo, options: UnitTypeId[], topTier: number): UnitTypeId {
    const defending = lane.threat > 0.1;
    const weights = options.map((id) => {
      const { role, tier } = UNITS[id];
      let w = BASE_ROLE_WEIGHTS[role];
      if (defending && (role === 'melee' || role === 'ranged')) w += 0.5;
      if (!defending && (role === 'tank' || role === 'raider')) w += 0.3 + lane.enemyTowerDamage * 0.5;
      if (role === this.lastRole) w *= 0.6;
      if (tier < topTier) w *= LOWER_TIER_WEIGHT;
      return w;
    });

    let roll = this.random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < options.length; i++) {
      roll -= weights[i];
      if (roll <= 0) return options[i];
    }
    return options[options.length - 1];
  }

  private analyseLane(state: GameState, lane: LaneId): LaneInfo {
    const enemy = enemyOf(this.side);
    const home = BASE_POSITIONS[this.side];

    let threat = 0;
    for (const u of state.units) {
      if (u.lane !== lane) continue;
      const value = u.type === 'creep' ? CREEP_VALUE : isHeroType(u.type) ? HERO_VALUE : UNITS[u.type].cost;
      if (u.side === enemy) {
        // Enemies near our base count up to twice as much as ones near theirs.
        const closeness = 1 - Math.min(1, length(u.x - home.x, u.y - home.y) / BASE_DISTANCE);
        threat += value * (1 + closeness);
      } else {
        threat -= value;
      }
    }

    const towerDamage = (side: Side) => {
      const towers = state.structures.filter((s) => s.kind === 'tower' && s.side === side && s.lane === lane);
      return towers.reduce((sum, t) => sum + (1 - t.hp / t.maxHp), 0) / towers.length;
    };

    return {
      lane,
      threat: threat / 150,
      ourTowerDamage: towerDamage(this.side),
      enemyTowerDamage: towerDamage(enemy),
    };
  }

  /** The AI's own seeded RNG, so its choices are reproducible but don't disturb the sim's RNG. */
  private random(): number {
    const { value, next } = mulberry32(this.rngState);
    this.rngState = next;
    return value;
  }
}
