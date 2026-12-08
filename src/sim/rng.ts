import type { GameState } from './types';

// Seeded RNG (mulberry32). The sim must only use this, never Math.random(),
// so the same seed and the same commands always produce the same game.

/** One mulberry32 step: returns a float in [0, 1) and the next internal state. */
export function mulberry32(rngState: number): { value: number; next: number } {
  const next = (rngState + 0x6d2b79f5) | 0;
  let t = Math.imul(next ^ (next >>> 15), next | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return { value: ((t ^ (t >>> 14)) >>> 0) / 4294967296, next };
}

/** Returns a float in [0, 1) and advances the game state's RNG. */
export function random(state: GameState): number {
  const { value, next } = mulberry32(state.rngState);
  state.rngState = next;
  return value;
}

/** Float in [min, max). */
export function randomRange(state: GameState, min: number, max: number): number {
  return min + random(state) * (max - min);
}
