import { HEROES, isHeroType } from '../config';
import { nearestEnemyUnit, type Hit } from './combat';
import { enemiesInCircle } from './effects';
import { random } from './rng';
import type { Entity, GameState, Unit } from './types';

// One unit attacking one target: the hit itself, plus a hero's passive (cleave, crit or bounce).
// Passive hits are attack damage, so they go through armor like any other hit.

export function performAttack(state: GameState, u: Unit, target: Entity, hits: Hit[]): void {
  const passive = isHeroType(u.type) ? HEROES[u.type].abilities.passive : null;

  let amount = u.stats.damage;
  let crit = false;
  if (passive?.kind === 'crit' && random(state) < passive.chance) {
    amount *= passive.multiplier;
    crit = true;
  }
  hits.push({ target, amount });
  state.events.push({
    type: 'attack', side: u.side, ranged: u.stats.ranged, fromX: u.x, fromY: u.y, toX: target.x, toY: target.y, crit,
  });

  if (passive?.kind === 'cleave') {
    for (const other of enemiesInCircle(state, u.side, target.x, target.y, passive.radius)) {
      if (other === target) continue;
      hits.push({ target: other, amount: amount * passive.fraction });
      state.events.push({ type: 'attack', side: u.side, ranged: false, fromX: u.x, fromY: u.y, toX: other.x, toY: other.y });
    }
  } else if (passive?.kind === 'bounce') {
    const next = nearestEnemyUnit(state, target, u.side, passive.range, (e) => e !== target);
    if (next) {
      hits.push({ target: next, amount: amount * passive.fraction });
      state.events.push({ type: 'attack', side: u.side, ranged: true, fromX: target.x, fromY: target.y, toX: next.x, toY: next.y });
    }
  }
}
