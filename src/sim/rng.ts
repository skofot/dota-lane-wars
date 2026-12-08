import type { GameState } from './types';

// Seeded RNG (mulberry32). The sim must only use this, never Math.random(),
// so the same seed and the same commands always produce the same game.

/** Returns a float in [0, 1) and advances the state's RNG. */
export function random(state: GameState): number {
  let t = (state.rngState = (state.rngState + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Float in [min, max). */
export function randomRange(state: GameState, min: number, max: number): number {
  return min + random(state) * (max - min);
}
