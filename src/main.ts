import './style.css';
import { CommandQueue } from './sim/commands';
import { createGame, DT, step } from './sim/sim';
import { LANE_NAMES, type LaneId, type Side } from './sim/types';
import { Renderer } from './render/renderer';

// Wires everything together: a fixed-timestep sim loop, input -> commands, and rendering.

const LOCAL_SIDE: Side = 0;
/** Never run more than this many sim ticks per frame (avoids a death spiral after a long pause). */
const MAX_TICKS_PER_FRAME = 10;

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const laneLabel = document.querySelector<HTMLElement>('#lane-label')!;
const unitCountLabel = document.querySelector<HTMLElement>('#unit-count')!;

const renderer = new Renderer(canvas);
const commands = new CommandQueue();
let state = createGame();
let selectedLane: LaneId = 1;

function resize(): void {
  renderer.resize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', resize);
resize();

// --- Input -----------------------------------------------------------------

const LANE_KEYS: Record<string, LaneId> = { KeyQ: 0, KeyW: 1, KeyE: 2 };

window.addEventListener('keydown', (e) => {
  if (e.code in LANE_KEYS) {
    selectedLane = LANE_KEYS[e.code];
    updateHud();
  } else if (e.code === 'Digit1') {
    // Debug for milestone 1: Shift+1 sends a unit for the Dark side, so both directions can be tested.
    const side: Side = e.shiftKey ? 1 : LOCAL_SIDE;
    commands.schedule(state.tick, { type: 'sendUnit', side, unit: 'grunt', lane: selectedLane });
  }
});

function updateHud(): void {
  laneLabel.textContent = LANE_NAMES[selectedLane];
  unitCountLabel.textContent = String(state.units.length);
}

// --- Main loop ---------------------------------------------------------------

let lastTime = performance.now();
let accumulator = 0;

function frame(now: number): void {
  accumulator += (now - lastTime) / 1000;
  lastTime = now;

  let ticks = 0;
  while (accumulator >= DT && ticks < MAX_TICKS_PER_FRAME) {
    step(state, commands.takeDue(state.tick));
    accumulator -= DT;
    ticks++;
  }
  if (ticks === MAX_TICKS_PER_FRAME) accumulator = 0;

  renderer.render(state, { alpha: accumulator / DT, localSide: LOCAL_SIDE, selectedLane });
  updateHud();
  requestAnimationFrame(frame);
}

updateHud();
requestAnimationFrame(frame);
