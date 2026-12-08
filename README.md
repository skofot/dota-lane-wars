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
