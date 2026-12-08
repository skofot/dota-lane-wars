import './style.css';
import {
  AI,
  HERO_ORDER,
  HEROES,
  MAP,
  SPELL_ORDER,
  TIERS,
  UNITS_BY_TIER,
  type AiDifficulty,
  type HeroId,
  type SpellId,
  type Tier,
  type UnitTypeId,
} from './config';
import { AiPlayer } from './ai/ai';
import { CommandQueue } from './sim/commands';
import { checkCommand, createGame, DT, step } from './sim/sim';
import { enemyOf, SIDE_NAMES, type LaneId, type Side } from './sim/types';
import { Renderer } from './render/renderer';
import { HeroPick } from './ui/heroPick';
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
/** Until the first hero pick, this is an empty game drawn behind the pick screen. */
let state = createGame(newSeed());
/** False while the hero pick screen is up: the sim doesn't advance. */
let playing = false;
let selectedLane: LaneId = 1;
/** Which tier's units the unit bar shows (and hotkeys 1-4 buy from). Always an unlocked tier. */
let shownTier: Tier = 1;
/** The spell being aimed (the next left-click on the map casts it), or null. */
let aiming: SpellId | null = null;
/** Last mouse position over the map, in world coordinates (null when the mouse is off the map). */
let mouseWorld: { x: number; y: number } | null = null;

/** Difficulty from the URL (?ai=easy|normal|hard), else the default in config. */
const difficulty: AiDifficulty = (() => {
  const fromUrl = new URLSearchParams(location.search).get('ai');
  return fromUrl && fromUrl in AI.levels ? (fromUrl as AiDifficulty) : AI.difficulty;
})();
let ai = new AiPlayer(enemyOf(LOCAL_SIDE), difficulty, newSeed());

/** ?hero=gorran|vessa|thundershade skips the pick screen (handy for testing). */
const urlHero: HeroId | null = (() => {
  const fromUrl = new URLSearchParams(location.search).get('hero');
  return fromUrl && Object.hasOwn(HEROES, fromUrl) ? (fromUrl as HeroId) : null;
})();

const hud = new Hud(LOCAL_SIDE, difficulty, {
  onSelectLane: (lane) => (selectedLane = lane),
  onBuy: (unit) => sendUnit(LOCAL_SIDE, unit),
  onTierTab: (tier) => selectTier(tier),
  onSpell: (spell) => toggleAim(spell),
  onSummon: () => summonHero(),
});
const heroPick = new HeroPick((hero) => startGame(hero));

// The map fills whatever space the HUD bars leave.
new ResizeObserver(() => renderer.resize(stage.clientWidth, stage.clientHeight)).observe(stage);

function sendUnit(side: Side, unit: UnitTypeId): void {
  if (state.winner !== null) return;
  commands.schedule(state.tick, { type: 'sendUnit', side, unit, lane: selectedLane });
}

function summonHero(): void {
  if (state.winner !== null) return;
  commands.schedule(state.tick, { type: 'summonHero', side: LOCAL_SIDE, lane: selectedLane });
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

/**
 * Starts aiming a spell, or stops if it's already being aimed. If the spell couldn't be cast anyway
 * (cooldown, gold), it flashes instead: the same check the sim will run, with a placeholder target.
 */
function toggleAim(spell: SpellId): void {
  if (state.winner !== null) return;
  if (aiming === spell) {
    aiming = null;
    return;
  }
  const refusal = checkCommand(state, { type: 'castSpell', side: LOCAL_SIDE, spell, x: 0, y: 0 });
  if (refusal) {
    hud.flashRefused({ type: 'castSpell', side: LOCAL_SIDE, spell, x: 0, y: 0 }, refusal);
    return;
  }
  aiming = spell;
}

/** Casts the aimed spell at a world point. Targets are rounded to whole units inside the map. */
function castAimed(world: { x: number; y: number }): void {
  if (!aiming || state.winner !== null) return;
  const clamp = (v: number) => Math.min(MAP.size, Math.max(0, Math.round(v)));
  commands.schedule(state.tick, { type: 'castSpell', side: LOCAL_SIDE, spell: aiming, x: clamp(world.x), y: clamp(world.y) });
  aiming = null;
}

// --- Input -----------------------------------------------------------------

const LANE_KEYS: Record<string, LaneId> = { KeyQ: 0, KeyW: 1, KeyE: 2 };
/** Hotkeys 1-4 pick a role; the unit bought is that role in the tier on show. */
const ROLE_KEYS: Record<string, number> = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3 };
const TIER_KEYS: Record<string, Tier> = Object.fromEntries(TIERS.map((t) => [`Key${'ZXC'[t - 1]}`, t]));
const SPELL_KEYS: Record<string, SpellId> = Object.fromEntries(SPELL_ORDER.map((id, i) => [`Key${'ASDF'[i]}`, id]));

window.addEventListener('keydown', (e) => {
  if (!playing) return; // the pick screen handles its own keys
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
  } else if (e.code in SPELL_KEYS) {
    toggleAim(SPELL_KEYS[e.code]);
  } else if (e.code === 'KeyH') {
    summonHero();
  } else if (e.code === 'Escape') {
    aiming = null;
  } else if (e.code === 'Tab') {
    e.preventDefault(); // otherwise the browser moves keyboard focus
    cycleTier();
  }
});

canvas.addEventListener('mousemove', (e) => (mouseWorld = renderer.screenToWorld(e.clientX, e.clientY)));
canvas.addEventListener('mouseleave', () => (mouseWorld = null));
canvas.addEventListener('mousedown', (e) => {
  if (e.button === 0) castAimed(renderer.screenToWorld(e.clientX, e.clientY));
  else if (e.button === 2) aiming = null;
});
// Right-click cancels aiming; never show the browser menu over the map.
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// --- Game over ---------------------------------------------------------------

function showGameOver(winner: Side): void {
  const won = winner === LOCAL_SIDE;
  gameOverTitle.textContent = won ? 'Victory' : 'Defeat';
  gameOverTitle.className = won ? 'win' : 'lose';
  gameOverText.textContent = `The ${SIDE_NAMES[enemyOf(winner)]} Ancient has fallen.`;
  gameOver.hidden = false;
}

/** Starts a new game with the player's hero. The AI picks its hero at random from its own seed. */
function startGame(hero: HeroId): void {
  const aiSeed = newSeed();
  const aiHero = HERO_ORDER[(aiSeed >>> 0) % HERO_ORDER.length];
  const heroes = LOCAL_SIDE === 0 ? [hero, aiHero] : [aiHero, hero];

  state = createGame(newSeed(), heroes);
  commands = new CommandQueue();
  shownTier = 1;
  aiming = null;
  ai = new AiPlayer(enemyOf(LOCAL_SIDE), difficulty, aiSeed);
  hud.setHeroes(heroes);
  renderer.clearEffects();
  gameOver.hidden = true;
  heroPick.hide();
  playing = true;
}

/** Back to the pick screen (or straight into a new game with ?hero=). */
function restart(): void {
  playing = false;
  gameOver.hidden = true;
  if (urlHero) startGame(urlHero);
  else heroPick.show();
}
restartButton.addEventListener('click', restart);

// --- Main loop ---------------------------------------------------------------

let lastTime = performance.now();
let accumulator = 0;

function frame(now: number): void {
  accumulator += (now - lastTime) / 1000;
  lastTime = now;

  if (!playing) accumulator = 0;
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

  if (aiming) canvas.style.cursor = 'crosshair';
  else canvas.style.cursor = '';
  const aim = aiming && mouseWorld ? { spell: aiming, ...mouseWorld } : null;
  renderer.render(state, { alpha: accumulator / DT, localSide: LOCAL_SIDE, selectedLane, aim });
  hud.update(state, selectedLane, shownTier, aiming);
  requestAnimationFrame(frame);
}

restart();
requestAnimationFrame(frame);
