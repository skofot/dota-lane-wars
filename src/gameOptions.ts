import { AI, HERO_ORDER, HEROES, type AiDifficulty, type HeroId } from './config';
import { enemyOf, type Side } from './sim/types';

// Everything that sets up one match lives in GameOptions. main.ts builds it from the player's choices
// on the pick screen and starts the game with it; nothing else decides game settings.
// (When the game is embedded later, a host page can supply these same choices, e.g. via postMessage.)

export interface GameOptions {
  difficulty: AiDifficulty;
  /** Hero per side, indexed by Side. */
  heroes: readonly HeroId[];
  /** Seed for the sim's RNG: same seed + same commands = same game. */
  seed: number;
  /** Seed for the AI's own decisions (and its hero pick). */
  aiSeed: number;
}

/** What the player chooses before a match. */
export interface PlayerChoices {
  hero: HeroId;
  difficulty: AiDifficulty;
}

/** Turns the player's choices into full options: fresh seeds, and a random hero for the AI. */
export function buildOptions(choices: PlayerChoices, localSide: Side): GameOptions {
  const aiSeed = newSeed();
  const aiHero = HERO_ORDER[(aiSeed >>> 0) % HERO_ORDER.length];
  const heroes: HeroId[] = [];
  heroes[localSide] = choices.hero;
  heroes[enemyOf(localSide)] = aiHero;
  return { difficulty: choices.difficulty, heroes, seed: newSeed(), aiSeed };
}

/** A fresh random seed per game, so games differ. The sim itself never uses Math.random. */
function newSeed(): number {
  return (Math.random() * 2 ** 32) | 0;
}

/**
 * Development shortcuts, read from the URL in dev builds only (`npm run dev`):
 * `?hero=gorran|vessa|thundershade` skips the pick screen, `?ai=easy|normal|hard` preselects the
 * difficulty. Production builds never look at the URL.
 */
export function devOverrides(): Partial<PlayerChoices> {
  if (!import.meta.env.DEV) return {};
  const params = new URLSearchParams(location.search);
  const hero = params.get('hero');
  const ai = params.get('ai');
  return {
    hero: hero && Object.hasOwn(HEROES, hero) ? (hero as HeroId) : undefined,
    difficulty: ai && Object.hasOwn(AI.levels, ai) ? (ai as AiDifficulty) : undefined,
  };
}
