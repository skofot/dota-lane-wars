import './style.css';
import { UNIT_ORDER, type UnitTypeId } from './config';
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
let commands = new CommandQueue();
let state = createGame();
let selectedLane: LaneId = 1;

const hud = new Hud(LOCAL_SIDE, {
  onSelectLane: (lane) => (selectedLane = lane),
  onBuy: (unit) => sendUnit(LOCAL_SIDE, unit),
});

// The map fills whatever space the HUD bars leave.
new ResizeObserver(() => renderer.resize(stage.clientWidth, stage.clientHeight)).observe(stage);

function sendUnit(side: Side, unit: UnitTypeId): void {
  if (state.winner !== null) return;
  commands.schedule(state.tick, { type: 'sendUnit', side, unit, lane: selectedLane });
}

// --- Input -----------------------------------------------------------------

const LANE_KEYS: Record<string, LaneId> = { KeyQ: 0, KeyW: 1, KeyE: 2 };
const UNIT_KEYS: Record<string, UnitTypeId> = Object.fromEntries(UNIT_ORDER.map((id, i) => [`Digit${i + 1}`, id]));

window.addEventListener('keydown', (e) => {
  if (state.winner !== null) {
    if (e.code === 'Enter' || e.code === 'Space') restart();
    return;
  }
  if (e.code in LANE_KEYS) {
    selectedLane = LANE_KEYS[e.code];
  } else if (e.code in UNIT_KEYS) {
    // Debug until the AI exists: Shift sends the unit for the Dark side instead.
    sendUnit(e.shiftKey ? enemyOf(LOCAL_SIDE) : LOCAL_SIDE, UNIT_KEYS[e.code]);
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
  state = createGame();
  commands = new CommandQueue();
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
    step(state, commands.takeDue(state.tick));
    renderer.addEvents(state.events, LOCAL_SIDE);
    for (const e of state.events) {
      if (e.type === 'gameOver') showGameOver(e.winner);
      if (e.type === 'cantAfford' && e.side === LOCAL_SIDE) hud.flashCantAfford(e.unit);
    }
    accumulator -= DT;
    ticks++;
  }
  if (ticks === MAX_TICKS_PER_FRAME) accumulator = 0;

  renderer.render(state, { alpha: accumulator / DT, localSide: LOCAL_SIDE, selectedLane });
  hud.update(state, selectedLane);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
