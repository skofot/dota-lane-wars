// Balance report: runs the real sim headless (no browser, no dev server) and prints
//  1. equal-gold fights between every unit type and two mixed armies,
//  2. how much gold of each unit it takes to kill an undefended outer tower,
//  3. AI vs AI games (win split, game length, first tower, units bought),
//  4. heroes in AI vs AI games: every pairing of different heroes, from both sides of the map.
//
// Usage:
//   npm run balance                        current config
//   npm run balance -- try.json            with overrides layered on top of config.ts
//   npm run balance -- try.json --skip-ai  skip the slower AI games (sections 3 and 4)
//   npm run balance -- --heroes-only       only section 4 (add --hero-games=12 for less noise)
//
// An overrides file changes values for this run only, so you can try numbers before editing config.ts:
//   { "units": { "wolf": { "damage": 12 } }, "structures": { "tower": { "hp": 700 } },
//     "economy": { "payoutInterval": 8 }, "combat": { "aggroRange": 120 },
//     "heroes": { "gorran": { "baseHp": 600, "abilities": { "active": { "cooldown": 10 } } } } }

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const args = process.argv.slice(2);
const skipAi = args.includes('--skip-ai');
const heroesOnly = args.includes('--heroes-only');
const overridesPath = args.find((a) => !a.startsWith('--'));

const FIGHT_GOLD = 240; // each side's budget in the fight table
const FIGHT_SEEDS = 12; // fights per matchup and per map side
const AI_GAMES = 16;
const AI_DIFFICULTY = 'normal';
/** Games per ordered pair of different heroes (6 pairings). More = less noise, slower. --hero-games=N */
const HERO_GAMES_PER_PAIRING = Number(args.find((a) => a.startsWith('--hero-games='))?.split('=')[1] ?? 4);
const TICKS_PER_SECOND = 20;

// Load the TypeScript sim through Vite's module loader (no server is started).
const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, logLevel: 'error', server: { middlewareMode: true, hmr: false } });
try {
  const cfg = await vite.ssrLoadModule('/src/config.ts');
  applyOverrides(cfg, overridesPath ? JSON.parse(readFileSync(overridesPath, 'utf8')) : {});
  const { createGame, step } = await vite.ssrLoadModule('/src/sim/sim.ts');
  const { CommandQueue } = await vite.ssrLoadModule('/src/sim/commands.ts');
  const { AiPlayer } = await vite.ssrLoadModule('/src/ai/ai.ts');
  const { UNITS } = cfg;
  // Tier 1 for now; tier-vs-tier comparisons come with the tier balance pass.
  const UNIT_ORDER = cfg.UNITS_BY_TIER[1];

  if (!heroesOnly) {
    printFightTable({ createGame, step, UNITS, UNIT_ORDER });
    printTowerCosts({ createGame, step, UNITS, UNIT_ORDER });
  }
  if (!skipAi) {
    if (!heroesOnly) printAiGames({ createGame, step, CommandQueue, AiPlayer });
    printHeroGames({ createGame, step, CommandQueue, AiPlayer, HERO_ORDER: cfg.HERO_ORDER, HERO_RULES: cfg.HERO_RULES });
  }
} finally {
  await vite.close();
}

/** Mutates the loaded config module, so the sim sees the overridden values. */
function applyOverrides(cfg, ov) {
  for (const [id, values] of Object.entries(ov.units ?? {})) Object.assign(cfg.UNITS[id], values);
  for (const [kind, values] of Object.entries(ov.structures ?? {})) Object.assign(cfg.STRUCTURES[kind], values);
  Object.assign(cfg.ECONOMY, ov.economy ?? {});
  Object.assign(cfg.COMBAT, ov.combat ?? {});
  for (const [id, values] of Object.entries(ov.heroes ?? {})) deepAssign(cfg.HEROES[id], values);
  if (Object.keys(ov).length) console.log('Overrides:', JSON.stringify(ov), '\n');
}

/** Like Object.assign, but merges nested objects (hero attributes and abilities) instead of replacing them. */
function deepAssign(target, values) {
  for (const [key, value] of Object.entries(values)) {
    if (value && typeof value === 'object' && !Array.isArray(value) && target[key]) deepAssign(target[key], value);
    else target[key] = value;
  }
}

/** A game with no creep waves and unlimited gold, for controlled experiments. */
function sandbox(createGame, seed) {
  const s = createGame(seed);
  s.nextWaveTick = Infinity;
  s.players.forEach((p) => (p.gold = 1e9));
  return s;
}

function send(side, unit, lane) {
  return { type: 'sendUnit', side, unit, lane };
}

function printFightTable({ createGame, step, UNITS, UNIT_ORDER }) {
  const army = (unit, gold) => Array(Math.round(gold / UNITS[unit].cost)).fill(unit);
  const half = FIGHT_GOLD / 2;
  const armies = {
    ...Object.fromEntries(UNIT_ORDER.map((id) => [id, army(id, FIGHT_GOLD)])),
    'grunt+archer': [...army('grunt', half), ...army('archer', half)],
    'knight+archer': [...army('knight', half), ...army('archer', half)],
  };

  // Survivors' value: cost scaled by remaining HP.
  const value = (s, side) => s.units.filter((u) => u.side === side).reduce((sum, u) => sum + UNITS[u.type].cost * (u.hp / u.maxHp), 0);

  // Both armies walk mid in a column and meet halfway, out of tower range. Ends when one side is gone.
  const fight = (a, b, seed) => {
    const s = sandbox(createGame, seed);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      step(s, [...(a[i] ? [send(0, a[i], 1)] : []), ...(b[i] ? [send(1, b[i], 1)] : [])]);
    }
    for (let t = 0; t < 180 * TICKS_PER_SECOND; t++) {
      step(s, []);
      if (!s.units.some((u) => u.side === 0) || !s.units.some((u) => u.side === 1)) break;
    }
    return [value(s, 0), value(s, 1)];
  };

  // Score from the row's view, averaged over seeds and both map sides.
  const score = (a, b) => {
    let total = 0;
    for (let seed = 0; seed < FIGHT_SEEDS; seed++) {
      const [x1, y1] = fight(a, b, seed);
      const [y2, x2] = fight(b, a, seed + 1000);
      total += (x1 - y1 + x2 - y2) / FIGHT_GOLD;
    }
    return total / (2 * FIGHT_SEEDS);
  };

  const names = Object.keys(armies);
  const w = 14;
  console.log(`== Equal-gold fights (${FIGHT_GOLD}g each) ==`);
  console.log('Row vs column. +1.00 = row wins with no losses, -1.00 = row wiped out with no kills.\n');
  console.log(''.padEnd(w) + names.map((n) => n.padStart(w)).join(''));
  for (const a of names) {
    console.log(a.padEnd(w) + names.map((b) => (a === b ? '—' : score(armies[a], armies[b]).toFixed(2)).padStart(w)).join(''));
  }
}

function printTowerCosts({ createGame, step, UNITS, UNIT_ORDER }) {
  console.log('\n== Gold needed to kill an undefended outer tower (mid, units sent one per tick) ==');
  for (const id of UNIT_ORDER) {
    let n = 1;
    for (; n <= 40; n++) {
      const s = sandbox(createGame, 1);
      for (let i = 0; i < n; i++) step(s, [send(0, id, 1)]);
      for (let t = 0; t < 90 * TICKS_PER_SECOND; t++) step(s, []);
      const tower = s.structures.find((x) => x.side === 1 && x.kind === 'tower' && x.lane === 1 && x.tier === 0);
      if (!tower.alive) break;
    }
    console.log(`  ${id.padEnd(8)} ${n > 40 ? 'more than 40 units' : `${n} units = ${n * UNITS[id].cost}g`}`);
  }
}

function printAiGames({ createGame, step, CommandQueue, AiPlayer }) {
  console.log(`\n== AI vs AI (${AI_DIFFICULTY}), ${AI_GAMES} games ==`);
  const minutes = (ticks) => ticks / (60 * TICKS_PER_SECOND);
  const wins = [0, 0, 0];
  const lengths = [];
  const firstTower = [];
  const bought = {};

  for (let i = 0; i < AI_GAMES; i++) {
    const s = createGame(500 + i);
    const queue = new CommandQueue();
    const ais = [new AiPlayer(0, AI_DIFFICULTY, 1 + i), new AiPlayer(1, AI_DIFFICULTY, 99 + i)];
    let towerTick = null;

    while (s.tick < 30 * 60 * TICKS_PER_SECOND && s.winner === null) {
      for (const ai of ais) ai.update(s, queue);
      const commands = queue.takeDue(s.tick);
      for (const c of commands) if (c.type === 'sendUnit') bought[c.unit] = (bought[c.unit] ?? 0) + 1;
      step(s, commands);
      if (towerTick === null && s.events.some((e) => e.type === 'death' && e.kind === 'tower')) towerTick = s.tick;
    }
    wins[s.winner ?? 2]++;
    lengths.push(minutes(s.tick));
    if (towerTick !== null) firstTower.push(minutes(towerTick));
  }

  const avg = (a) => (a.length ? (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : '—');
  console.log(`  Wins: Light ${wins[0]}, Dark ${wins[1]}, unfinished after 30 min ${wins[2]}`);
  console.log(`  Game length: avg ${avg(lengths)} min (shortest ${Math.min(...lengths).toFixed(1)}, longest ${Math.max(...lengths).toFixed(1)})`);
  console.log(`  First tower falls: avg ${avg(firstTower)} min`);
  console.log(`  Units bought: ${Object.entries(bought).map(([k, v]) => `${k} ${v}`).join(', ')}`);
}

/**
 * Plays every pairing of two different heroes, each from both sides of the map, and reports per hero:
 * win rate, level over time, deaths, how long it spent on the map, and how often its abilities fired.
 */
function printHeroGames({ createGame, step, CommandQueue, AiPlayer, HERO_ORDER, HERO_RULES }) {
  const pairings = HERO_ORDER.flatMap((a) => HERO_ORDER.filter((b) => b !== a).map((b) => [a, b]));
  const games = pairings.length * HERO_GAMES_PER_PAIRING;
  console.log(`
== Heroes in AI vs AI (${AI_DIFFICULTY}), ${games} games ==`);
  const minute = 60 * TICKS_PER_SECOND;
  const stats = Object.fromEntries(
    HERO_ORDER.map((id) => [id, { games: 0, wins: 0, deaths: 0, heroKills: 0, actives: 0, ults: 0, onMap: 0, ticks: 0, at5: [], at10: [], end: [], l3: [], l6: [] }]),
  );

  let seed = 0;
  for (const [a, b] of pairings) {
    for (let i = 0; i < HERO_GAMES_PER_PAIRING; i++, seed++) {
      const heroes = [a, b];
      const s = createGame(900 + seed, heroes);
      const queue = new CommandQueue();
      const ais = [new AiPlayer(0, AI_DIFFICULTY, 7 + seed), new AiPlayer(1, AI_DIFFICULTY, 301 + seed)];
      const reached = [{}, {}];

      while (s.tick < 30 * minute && s.winner === null) {
        for (const ai of ais) ai.update(s, queue);
        step(s, queue.takeDue(s.tick));
        for (const side of [0, 1]) {
          const h = s.players[side].hero;
          const st = stats[heroes[side]];
          if (h.unitId !== null) st.onMap++;
          if (s.tick === 5 * minute) st.at5.push(h.level);
          if (s.tick === 10 * minute) st.at10.push(h.level);
          for (const lvl of [HERO_RULES.activeLevel, HERO_RULES.ultimateLevel]) {
            if (h.level >= lvl && reached[side][lvl] === undefined) reached[side][lvl] = s.tick;
          }
        }
        for (const e of s.events) {
          if (e.type === 'heroDied') {
            stats[heroes[e.side]].deaths++;
            stats[heroes[1 - e.side]].heroKills++;
          }
          if (e.type === 'heroAbility') stats[heroes[e.side]][e.ability === 'active' ? 'actives' : 'ults']++;
        }
      }
      for (const side of [0, 1]) {
        const st = stats[heroes[side]];
        st.games++;
        st.ticks += s.tick;
        if (s.winner === side) st.wins++;
        st.end.push(s.players[side].hero.level);
        if (reached[side][HERO_RULES.activeLevel] !== undefined) st.l3.push(reached[side][HERO_RULES.activeLevel] / minute);
        if (reached[side][HERO_RULES.ultimateLevel] !== undefined) st.l6.push(reached[side][HERO_RULES.ultimateLevel] / minute);
      }
    }
  }

  const avg = (arr, digits = 1) => (arr.length ? (arr.reduce((x, y) => x + y, 0) / arr.length).toFixed(digits) : '—');
  const per = (n, g) => (n / g).toFixed(1);
  console.log('  hero          win%  lvl@5m lvl@10m lvl@end  lv3 at  lv6 at  deaths  hero kills  on map  actives  ults   (per game)');
  for (const id of HERO_ORDER) {
    const st = stats[id];
    const cols = [
      `${Math.round((st.wins / st.games) * 100)}%`.padStart(4),
      avg(st.at5).padStart(7),
      avg(st.at10).padStart(7),
      avg(st.end).padStart(7),
      `${avg(st.l3)}m`.padStart(7),
      `${avg(st.l6)}m`.padStart(7),
      per(st.deaths, st.games).padStart(7),
      per(st.heroKills, st.games).padStart(11),
      `${Math.round((st.onMap / st.ticks) * 100)}%`.padStart(7),
      per(st.actives, st.games).padStart(8),
      per(st.ults, st.games).padStart(5),
    ];
    console.log(`  ${id.padEnd(13)} ${cols.join(' ')}`);
  }
}
