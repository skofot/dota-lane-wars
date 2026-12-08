import { ATTRIBUTE_NAMES, HERO_ORDER, HEROES, type Attribute, type HeroId } from '../config';
import { SIDE_COLORS } from '../render/renderer';
import { drawIcon } from '../render/unitShapes';
import { heroStatsAt } from '../sim/heroes';

// The pre-match screen: pick one of the heroes (click a card, or press 1-3).
// Built once from config; shown before each game.

const ATTRIBUTES: readonly Attribute[] = ['str', 'agi', 'int'];

export class HeroPick {
  private overlay = document.querySelector<HTMLElement>('#hero-pick')!;

  constructor(private onPick: (hero: HeroId) => void) {
    const box = this.overlay.querySelector<HTMLElement>('#hero-pick-cards')!;
    HERO_ORDER.forEach((id, i) => box.append(this.buildCard(id, i)));

    window.addEventListener('keydown', (e) => {
      if (!this.visible) return;
      const index = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code);
      if (index >= 0 && index < HERO_ORDER.length) this.onPick(HERO_ORDER[index]);
    });
  }

  get visible(): boolean {
    return !this.overlay.hidden;
  }

  show(): void {
    this.overlay.hidden = false;
  }

  hide(): void {
    this.overlay.hidden = true;
  }

  private buildCard(id: HeroId, index: number): HTMLButtonElement {
    const h = HEROES[id];
    const { maxHp, stats } = heroStatsAt(id, 1);
    const card = document.createElement('button');
    card.className = 'hero-card';

    const attributes = ATTRIBUTES.map((a) => {
      const { base, perLevel } = h.attributes[a];
      const primary = a === h.primary ? ' primary' : '';
      return `<div class="attr${primary}" title="${ATTRIBUTE_NAMES[a]}${primary ? ' (primary: also adds attack damage)' : ''}">
        <span class="attr-name">${a.toUpperCase()}</span><span class="attr-value">${base}</span><span class="attr-gain">+${perLevel}/lvl</span></div>`;
    }).join('');

    const ability = (when: string, a: { name: string; description: string }) =>
      `<li><span class="ability-when">${when}</span> <b>${a.name}</b> – ${a.description}</li>`;

    card.innerHTML = `
      <div class="hero-card-head"><kbd>${index + 1}</kbd><canvas></canvas>
        <div><div class="hero-card-name">${h.name}</div><div class="hero-card-title">${h.title}</div></div></div>
      <div class="hero-card-stats">
        <span>${maxHp} HP</span><span>${stats.damage} dmg</span><span>${stats.attackCooldown.toFixed(2)}s attack</span>
        <span>${stats.armor.toFixed(1)} armor</span><span>range ${stats.attackRange}</span><span>${stats.regen.toFixed(1)} HP/s</span>
      </div>
      <div class="hero-card-attrs">${attributes}</div>
      <ul class="hero-card-abilities">
        ${ability('Passive', h.abilities.passive)}
        ${ability('Lv 3', h.abilities.active)}
        ${ability('Lv 6', h.abilities.ultimate)}
      </ul>`;
    drawIcon(card.querySelector('canvas')!, id, 44, 13, SIDE_COLORS[0].main);
    card.addEventListener('click', () => this.onPick(id));
    return card;
  }
}
