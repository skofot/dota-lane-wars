import {
  ATTRIBUTE_NAMES,
  HERO_RULES,
  HEROES,
  SIM,
  type Attribute,
  type HeroActive,
  type HeroId,
  type HeroPassive,
  type HeroUltimate,
} from '../config';
import { SIDE_COLORS } from '../render/renderer';
import { drawIcon } from '../render/unitShapes';
import { activeCooldownLeft, ultimateCooldownLeft } from '../sim/heroAbilities';
import { abilityCooldownTicks, heroAttributes, heroUnit, levelProgress } from '../sim/heroes';
import { LANE_NAMES, type GameState, type LaneId, type Side } from '../sim/types';
import { bar, keepFocusOnGame, make, setHtml, setText } from './dom';

// The hero parts of the HUD: the player's hero panel (bottom bar) and the enemy hero badge (top bar).

const ATTRIBUTES: readonly Attribute[] = ['str', 'agi', 'int'];
type Slot = 'passive' | 'active' | 'ultimate';
const SLOTS: readonly Slot[] = ['passive', 'active', 'ultimate'];

export interface HeroPanelCallbacks {
  onSummon(): void;
}

/**
 * Portrait, level, XP, HP, attributes, the three abilities and the summon button.
 * Abilities are never cast by the player: the tiles only show what's unlocked and the cooldowns.
 */
export class HeroPanel {
  private heroId: HeroId | null = null;
  private portrait = make('canvas', 'hero-portrait');
  private name = make('span', 'hero-name');
  private level = make('span', 'hero-level');
  private xpFill = make('div', '');
  private hpFill = make('div', '');
  private hpText = make('span', 'hero-hp-text');
  private attrs = new Map<Attribute, HTMLElement>();
  private abilities = new Map<Slot, { tile: HTMLElement; shade: HTMLElement; label: HTMLElement; glyph: HTMLElement }>();
  readonly summon = make('button', 'hero-btn hero-summon');

  constructor(
    private localSide: Side,
    callbacks: HeroPanelCallbacks,
  ) {
    const panel = document.querySelector<HTMLElement>('#hero-panel')!;
    this.portrait.width = this.portrait.height = 40; // real size and art are set in setHero
    this.portrait.style.width = this.portrait.style.height = '40px';

    const info = make('div', 'hero-info');
    const title = make('div', 'hero-title');
    title.append(this.name, this.level);
    const xpBar = bar('hero-xp', this.xpFill);
    const hpBar = bar('hero-hp', this.hpFill);
    hpBar.append(this.hpText);
    const attrRow = make('div', 'hero-attrs');
    for (const a of ATTRIBUTES) {
      const span = make('span', 'hero-attr');
      span.title = ATTRIBUTE_NAMES[a];
      attrRow.append(span);
      this.attrs.set(a, span);
    }
    info.append(title, xpBar, hpBar, attrRow);

    const abilityBox = make('div', 'hero-abilities');
    for (const slot of SLOTS) {
      const tile = make('div', `ability-tile ${slot}`);
      const glyph = make('span', 'ability-glyph');
      const shade = make('div', 'ability-shade');
      const label = make('span', 'ability-label');
      tile.append(glyph, shade, label);
      abilityBox.append(tile);
      this.abilities.set(slot, { tile, shade, label, glyph });
    }

    this.summon.addEventListener('click', () => callbacks.onSummon());
    keepFocusOnGame(this.summon);

    panel.append(this.portrait, info, abilityBox, this.summon);
  }

  /** Call when a game starts: name, portrait, ability tooltips and glyphs. */
  setHero(id: HeroId): void {
    this.heroId = id;
    const h = HEROES[id];
    this.name.textContent = h.name;
    drawIcon(this.portrait, id, 40, 12, SIDE_COLORS[this.localSide].main, SIDE_COLORS[this.localSide].light);
    for (const a of ATTRIBUTES) this.attrs.get(a)!.classList.toggle('primary', a === h.primary);
    for (const slot of SLOTS) {
      const { tile, glyph } = this.abilities.get(slot)!;
      const ability = h.abilities[slot];
      glyph.textContent = ability.name[0];
      tile.title = abilityTooltip(slot, ability);
    }
  }

  update(state: GameState, selectedLane: LaneId): void {
    if (!this.heroId) return;
    const hero = state.players[this.localSide].hero;
    const unit = heroUnit(state, this.localSide);

    setText(this.level, `Lv ${hero.level}`);
    this.xpFill.style.width = `${levelProgress(hero) * 100}%`;
    this.xpFill.parentElement!.title =
      hero.level >= HERO_RULES.maxLevel ? 'Max level' : `XP ${Math.floor(hero.xp)} / ${HERO_RULES.xpToReach[hero.level + 1]}`;
    this.hpFill.style.width = unit ? `${(unit.hp / unit.maxHp) * 100}%` : '0%';
    setText(this.hpText, unit ? `${Math.ceil(unit.hp)} / ${unit.maxHp}` : '');

    const attr = heroAttributes(hero.id, hero.level);
    for (const a of ATTRIBUTES) setText(this.attrs.get(a)!, `${a.toUpperCase()} ${Math.floor(attr[a])}`);

    this.updateAbility('passive', true, 0, 1);
    const activeTotal = abilityCooldownTicks(hero, HEROES[hero.id].abilities.active.cooldown) / SIM.tickRate;
    this.updateAbility('active', hero.level >= HERO_RULES.activeLevel, activeCooldownLeft(state, this.localSide), activeTotal);
    const ultTotal = abilityCooldownTicks(hero, HEROES[hero.id].abilities.ultimate.cooldown) / SIM.tickRate;
    this.updateAbility('ultimate', hero.level >= HERO_RULES.ultimateLevel, ultimateCooldownLeft(state, this.localSide), ultTotal);

    // Summon: on the map / respawning / ready (on the selected lane).
    const waitSeconds = Math.max(0, (hero.readyTick - state.tick) / SIM.tickRate);
    let summonLabel: string;
    if (unit) summonLabel = `On ${LANE_NAMES[unit.lane]}`;
    else if (waitSeconds > 0) summonLabel = `Respawn ${Math.ceil(waitSeconds)}s`;
    else summonLabel = `<kbd>H</kbd> Summon ${LANE_NAMES[selectedLane]}`;
    setHtml(this.summon, summonLabel);
    this.summon.classList.toggle('ready', !unit && waitSeconds === 0);
  }

  private updateAbility(slot: Slot, unlocked: boolean, cooldownLeft: number, cooldownTotal: number): void {
    const { tile, shade, label } = this.abilities.get(slot)!;
    tile.classList.toggle('locked', !unlocked);
    tile.classList.toggle('cooling', unlocked && cooldownLeft > 0);
    shade.style.height = unlocked && cooldownTotal > 0 ? `${Math.min(1, cooldownLeft / cooldownTotal) * 100}%` : '0%';
    let text = '';
    if (!unlocked) text = `Lv${slot === 'active' ? HERO_RULES.activeLevel : HERO_RULES.ultimateLevel}`;
    else if (cooldownLeft > 0) text = String(Math.ceil(cooldownLeft));
    setText(label, text);
  }
}

/** Top bar: the enemy hero's portrait, name, level and where it is (or when it's back). */
export class EnemyHeroBadge {
  private portrait = make('canvas', 'enemy-hero-portrait');
  private name = make('span', 'enemy-hero-name');
  private status = make('span', 'enemy-hero-status');

  constructor(private side: Side) {
    const box = document.querySelector<HTMLElement>('#enemy-hero')!;
    const text = make('div', 'enemy-hero-text');
    text.append(this.name, this.status);
    box.append(this.portrait, text);
  }

  setHero(id: HeroId): void {
    drawIcon(this.portrait, id, 26, 7.5, SIDE_COLORS[this.side].main, SIDE_COLORS[this.side].light);
    this.portrait.title = HEROES[id].name;
  }

  update(state: GameState): void {
    const hero = state.players[this.side].hero;
    const unit = heroUnit(state, this.side);
    setText(this.name, `${HEROES[hero.id].name} · Lv ${hero.level}`);
    const wait = Math.max(0, (hero.readyTick - state.tick) / SIM.tickRate);
    let status: string;
    if (unit) status = `On ${LANE_NAMES[unit.lane]} · ${Math.round((unit.hp / unit.maxHp) * 100)}% HP`;
    else if (wait > 0) status = `Dead · back in ${Math.ceil(wait)}s`;
    else status = 'Not on the map';
    setText(this.status, status);
    this.status.classList.toggle('dead', !unit && wait > 0);
  }
}

/** Tooltip text for an ability, with its numbers. Damage numbers are before intelligence. */
function abilityTooltip(slot: Slot, a: HeroPassive | HeroActive | HeroUltimate): string {
  const when = slot === 'passive' ? 'Passive' : slot === 'active' ? `Level ${HERO_RULES.activeLevel}` : `Level ${HERO_RULES.ultimateLevel}`;
  const lines = [`${a.name} (${when}, automatic)`, a.description, details(a)];
  if ('cooldown' in a) {
    lines.push(
      `Casts itself when ${a.minTargets}+ enemies are in reach${a.castOnHero ? ', or the enemy hero is' : ''}. ` +
        `Cooldown ${a.cooldown}s (shorter with intelligence).`,
    );
  }
  return lines.join('\n');
}

function details(a: HeroPassive | HeroActive | HeroUltimate): string {
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  switch (a.kind) {
    case 'cleave':
      return `${pct(a.fraction)} of each hit also strikes enemies within ${a.radius} of the target.`;
    case 'crit':
      return `${pct(a.chance)} chance per attack to deal ${a.multiplier}x damage.`;
    case 'bounce':
      return `Each attack also hits the nearest enemy within ${a.range} of the target for ${pct(a.fraction)}.`;
    case 'slam':
      return `${a.damage} damage and a ${a.stunSeconds}s stun to enemies within ${a.radius}.`;
    case 'cone':
      return `${a.damage} damage to every enemy in a ${a.angle}° cone, ${a.range} long.`;
    case 'chain':
      return `${a.damage} damage, jumping to up to ${a.targets} enemies (${pct(1 - a.falloff)} less per jump).`;
    case 'selfBuff': {
      const parts = [`attack speed x${a.attackSpeed}`];
      if (a.moveSpeed !== 1) parts.push(`move speed x${a.moveSpeed}`);
      if (a.damageTaken !== 1) parts.push(`${pct(1 - a.damageTaken)} less damage taken`);
      return `For ${a.duration}s: ${parts.join(', ')}.`;
    }
    case 'area': {
      const e = a.area.effect;
      const effect = e.kind === 'damage' ? `${e.flat} + ${pct(e.maxHpFraction)} of max HP damage` : 'its effect';
      return `Radius ${a.area.radius} strike, lands after ${a.area.delay}s: ${effect}.`;
    }
  }
}
