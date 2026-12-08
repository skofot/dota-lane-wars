import { AI, ATTRIBUTE_NAMES, HERO_ORDER, HEROES, type AiDifficulty, type Attribute, type HeroId } from '../config';
import type { PlayerChoices } from '../gameOptions';
import { SIDE_COLORS } from '../render/renderer';
import { drawIcon } from '../render/unitShapes';
import { heroStatsAt } from '../sim/heroes';
import { keepFocusOnGame } from './dom';

// The pre-match screen: choose the AI difficulty, then pick a hero (click a card, or press 1-3).
// Built once from config; shown before each game.

const ATTRIBUTES: readonly Attribute[] = ['str', 'agi', 'int'];
const DIFFICULTIES = Object.keys(AI.levels) as AiDifficulty[];

export class HeroPick {
  private overlay = document.querySelector<HTMLElement>('#hero-pick')!;
  private difficulty: AiDifficulty;
  private difficultyButtons = new Map<AiDifficulty, HTMLButtonElement>();

  constructor(
    private onPick: (choices: PlayerChoices) => void,
    difficulty: AiDifficulty,
  ) {
    this.difficulty = difficulty;

    const diffBox = this.overlay.querySelector<HTMLElement>('#hero-pick-difficulty')!;
    for (const d of DIFFICULTIES) {
      const b = document.createElement('button');
      b.className = 'difficulty-btn';
      b.textContent = d[0].toUpperCase() + d.slice(1);
      b.addEventListener('click', () => this.setDifficulty(d));
      keepFocusOnGame(b);
      diffBox.append(b);
      this.difficultyButtons.set(d, b);
    }
    this.setDifficulty(difficulty);

    const box = this.overlay.querySelector<HTMLElement>('#hero-pick-cards')!;
    HERO_ORDER.forEach((id, i) => box.append(this.buildCard(id, i)));

    window.addEventListener('keydown', (e) => {
      if (!this.visible) return;
      const index = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code);
      if (index >= 0 && index < HERO_ORDER.length) this.pick(HERO_ORDER[index]);
    });
  }

  get visible(): boolean {
    return !this.overlay.hidden;
  }

  /** Shows the screen; the difficulty stays as last chosen. */
  show(): void {
    this.overlay.hidden = false;
  }

  private setDifficulty(d: AiDifficulty): void {
    this.difficulty = d;
    for (const [key, b] of this.difficultyButtons) b.classList.toggle('active', key === d);
  }

  private pick(hero: HeroId): void {
    this.onPick({ hero, difficulty: this.difficulty });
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
    drawIcon(card.querySelector('canvas')!, id, 44, 13, SIDE_COLORS[0].main, SIDE_COLORS[0].light);
    card.addEventListener('click', () => this.pick(id));
    return card;
  }
}
