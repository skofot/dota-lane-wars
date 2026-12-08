# Lane Wars

Browser lane-pushing game: buy units, send them down a lane, destroy the enemy Ancient.

```
npm install
npm run dev
```

## Layout

- `src/config.ts` – all balance numbers (units, structures, map, tick rate).
- `src/sim/` – deterministic simulation. No DOM, no `Math.random()`, fixed timestep.
  - `commands.ts` – the only way players (human or AI) affect the game.
  - `sim.ts` – `createGame()` and `step(state, commands)`.
  - `map.ts` – lane waypoints, base and tower positions.
- `src/render/` – Canvas drawing; reads state, never writes it.
- `src/main.ts` – game loop, input, HUD wiring.

## Balancing

All numbers live in `src/config.ts`. To see what a change does, run the balance report:

```
npm run balance                        # current config
npm run balance -- try.json            # try values without editing config.ts
npm run balance -- try.json --skip-ai  # skip the slower AI-vs-AI games
```

It runs the real sim headless and prints:

- **Equal-gold fights** between every unit type (and two mixed armies). +1.00 means the row
  wins with no losses, -1.00 means it's wiped out without a kill.
- **Gold needed to take an undefended outer tower** with each unit type.
- **AI vs AI games** (normal difficulty): win split, game length, when the first tower falls,
  and which units the AI bought.

An overrides file layers values on top of `config.ts` for that run only:

```json
{ "units": { "wolf": { "damage": 12 } }, "structures": { "tower": { "hp": 700 } } }
```

`economy` and `combat` sections work the same way.

AI difficulty is tuned in `AI.levels` in the config; pick one in the browser with
`?ai=easy`, `?ai=normal` or `?ai=hard`.
