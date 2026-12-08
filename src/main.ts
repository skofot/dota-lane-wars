import './style.css';
import { AI, TIERS, UNITS_BY_TIER, type AiDifficulty, type Tier, type UnitTypeId } from './config';
import { AiPlayer } from './ai/ai';
import { CommandQueue } from './sim/commands';
import { createGame, DT, step } from './sim/sim';
import { enemyOf, SIDE_NAMES, type LaneId, type Side } from './sim/types';
import { Renderer } from './render/renderer';
import { Hud } from './ui/hud';

// Wires everything together: a fixed-timestep sim loop, input -> commands, rendering and the HUD.

const LOCAL_SIDE: Side = 0;
/** Never run more than this many sim ticks per frame (avoids a death spiral after a long pause). */
const MAX_TICKS_PER_FRAME = 10;

const stage = document.querySelector<HTMLElement>('#stage')!;
const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const gameOver = document.querySelector<HTMLElement>('#game-over')!;
const gameOverTitle = document.querySelector<HTMLElement>('#game-over-title')!;
const gameOverText = document.querySelector<HTMLElement>('#game-over-text')!;
const restartButton = document.querySelector<HTMLButtonElement>('#restart')!;

const renderer = new Renderer(canvas);
/** A fresh seed per game, so games differ. The sim stays deterministic for a given seed. */
const newSeed = () => (Math.random() * 2 ** 32) | 0;

let commands = new CommandQueue();
let state = createGame(newSeed());
let selectedLane: LaneId = 1;
/** Which tier's units the unit bar shows (and hotkeys 1-4 buy from). Always an unlocked tier. */
let shownTier: Tier = 1;

/** Difficulty from the URL (?ai=easy|normal|hard), else the default in config. */
const difficulty: AiDifficulty = (() => {
  const fromUrl = new URLSearchParams(location.search).get('ai');
  return fromUrl && fromUrl in AI.levels ? (fromUrl as AiDifficulty) : AI.difficulty;
})();
let ai = new AiPlayer(enemyOf(LOCAL_SIDE), difficulty, newSeed());

const hud = new Hud(LOCAL_SIDE, difficulty, {
  onSelectLane: (lane) => (selectedLane = lane),
  onBuy: (unit) => sendUnit(LOCAL_SIDE, unit),
  onTierTab: (tier) => selectTier(tier),
});

// The map fills whatever space the HUD bars leave.
new ResizeObserver(() => renderer.resize(stage.clientWidth, stage.clientHeight)).observe(stage);

function sendUnit(side: Side, unit: UnitTypeId): void {
  if (state.winner !== null) return;
  commands.schedule(state.tick, { type: 'sendUnit', side, unit, lane: selectedLane });
}

/** Shows an unlocked tier, or asks the sim to unlock a locked one (the sim checks gold, order and time). */
function selectTier(tier: Tier): void {
  if (tier <= state.players[LOCAL_SIDE].tier) shownTier = tier;
  else if (state.winner === null) commands.schedule(state.tick, { type: 'unlockTier', side: LOCAL_SIDE, tier });
}

/** Tab: show the next unlocked tier, wrapping around. */
function cycleTier(): void {
  const owned = state.players[LOCAL_SIDE].tier;
  shownTier = shownTier >= owned ? 1 : ((shownTier + 1) as Tier);
}

// --- Input -----------------------------------------------------------------

const LANE_KEYS: Record<string, LaneId> = { KeyQ: 0, KeyW: 1, KeyE: 2 };
/** Hotkeys 1-4 pick a role; the unit bought is that role in the tier on show. */
const ROLE_KEYS: Record<string, number> = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3 };
const TIER_KEYS: Record<string, Tier> = Object.fromEntries(TIERS.map((t) => [`Key${'ZXC'[t - 1]}`, t]));

window.addEventListener('keydown', (e) => {
  if (state.winner !== null) {
    if (e.code === 'Enter' || e.code === 'Space') restart();
    return;
  }
  if (e.code in LANE_KEYS) {
    selectedLane = LANE_KEYS[e.code];
  } else if (e.code in ROLE_KEYS) {
    sendUnit(LOCAL_SIDE, UNITS_BY_TIER[shownTier][ROLE_KEYS[e.code]]);
  } else if (e.code in TIER_KEYS) {
    selectTier(TIER_KEYS[e.code]);
  } else if (e.code === 'Tab') {
    e.preventDefault(); // otherwise the browser moves keyboard focus
    cycleTier();
  }
});

// --- Game over ---------------------------------------------------------------

function showGameOver(winner: Side): void {
  const won = winner === LOCAL_SIDE;
  gameOverTitle.textContent = won ? 'Victory' : 'Defeat';
  gameOverTitle.className = won ? 'win' : 'lose';
  gameOverText.textContent = `The ${SIDE_NAMES[enemyOf(winner)]} Ancient has fallen.`;
  gameOver.hidden = false;
}

function restart(): void {
  state = createGame(newSeed());
  commands = new CommandQueue();
  shownTier = 1;
  ai = new AiPlayer(enemyOf(LOCAL_SIDE), difficulty, newSeed());
  renderer.clearEffects();
  gameOver.hidden = true;
}
restartButton.addEventListener('click', restart);

// --- Main loop ---------------------------------------------------------------

let lastTime = performance.now();
let accumulator = 0;

function frame(now: number): void {
  accumulator += (now - lastTime) / 1000;
  lastTime = now;

  let ticks = 0;
  while (accumulator >= DT && ticks < MAX_TICKS_PER_FRAME) {
    ai.update(state, commands);
    step(state, commands.takeDue(state.tick));
    renderer.addEvents(state.events, LOCAL_SIDE);
    for (const e of state.events) {
      if (e.type === 'gameOver') showGameOver(e.winner);
      if (e.type === 'commandRefused' && e.side === LOCAL_SIDE) hud.flashRefused(e.command, e.reason);
      if (e.type === 'tierUnlocked' && e.side === LOCAL_SIDE) shownTier = e.tier;
      if (e.type === 'payout' && e.side === LOCAL_SIDE) hud.pulseGold();
    }
    accumulator -= DT;
    ticks++;
  }
  if (ticks === MAX_TICKS_PER_FRAME) accumulator = 0;

  renderer.render(state, { alpha: accumulator / DT, localSide: LOCAL_SIDE, selectedLane });
  hud.update(state, selectedLane, shownTier);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
