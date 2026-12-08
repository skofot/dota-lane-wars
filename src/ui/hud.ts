import {
  ECONOMY,
  HEROES,
  SIM,
  SPELL_ORDER,
  SPELLS,
  TIER_UNLOCKS,
  TIERS,
  UNITS,
  UNITS_BY_TIER,
  type AiDifficulty,
  type HeroId,
  type SpellId,
  type Tier,
  type UnitTypeId,
} from '../config';
import { SIDE_COLORS } from '../render/renderer';
import { drawIcon } from '../render/unitShapes';
import { heroUnit, levelProgress } from '../sim/heroes';
import type { Command } from '../sim/commands';
import { gameSeconds, secondsToPayout, secondsToWave } from '../sim/sim';
import { spellCooldownLeft, spellCost } from '../sim/spells';
import {
  enemyOf,
  LANE_NAMES,
  LANES,
  type GameState,
  type LaneId,
  type RefusalReason,
  type Side,
  type Structure,
} from '../sim/types';

// The HTML HUD around the map. Built once from config, then updated every frame.
// It never changes the game; clicks go out through the callbacks, like key presses do.

export interface HudCallbacks {
  onSelectLane(lane: LaneId): void;
  onBuy(unit: UnitTypeId): void;
  /** A tier tab was clicked: show that tier if unlocked, otherwise try to unlock it. */
  onTierTab(tier: Tier): void;
  /** A spell button was clicked: start (or cancel) targeting it. */
  onSpell(spell: SpellId): void;
  /** The summon button was clicked: summon the hero on the selected lane. */
  onSummon(): void;
}

const LANE_KEYS = ['Q', 'W', 'E'];
export const TIER_KEYS: Record<Tier, string> = { 1: 'Z', 2: 'X', 3: 'C' };
/** Spell hotkeys, in SPELL_ORDER. */
export const SPELL_KEYS = ['A', 'S', 'D', 'F'];

export class Hud {
  private gold = el('#gold');
  private income = el('#income');
  private payoutBar = el('#payout-bar');
  private payoutText = el('#payout-text');
  private waveText = el('#wave-text');
  private clock = el('#clock');
  private tierTabs = new Map<Tier, HTMLButtonElement>();
  private laneButtons: HTMLButtonElement[] = [];
  private unitCards = new Map<UnitTypeId, HTMLButtonElement>();
  private spellCards = new Map<SpellId, HTMLButtonElement>();
  private hero = {
    portrait: document.createElement('canvas'),
    name: document.createElement('span'),
    level: document.createElement('span'),
    xpFill: document.createElement('div'),
    hpFill: document.createElement('div'),
    hpText: document.createElement('span'),
    summon: document.createElement('button'),
  };
  /** One container of structure pips per side: [your side, enemy side]. */
  private structurePanels = [el('#structures-you'), el('#structures-enemy')];
  /** Last HTML written per panel, so the DOM is only touched when something changed. */
  private lastStructureHtml = new Map<HTMLElement, string>();

  constructor(
    private localSide: Side,
    difficulty: AiDifficulty,
    callbacks: HudCallbacks,
  ) {
    el('#difficulty').textContent = difficulty;

    const laneBox = el('#lanes');
    for (const lane of LANES) {
      const b = document.createElement('button');
      b.className = 'lane-btn';
      b.innerHTML = `<kbd>${LANE_KEYS[lane]}</kbd> ${LANE_NAMES[lane]}`;
      b.addEventListener('click', () => callbacks.onSelectLane(lane));
      keepFocusOnGame(b);
      laneBox.append(b);
      this.laneButtons.push(b);
    }

    const tabBox = el('#tier-tabs');
    for (const tier of TIERS) {
      const tab = document.createElement('button');
      tab.className = 'tier-tab';
      tab.addEventListener('click', () => callbacks.onTierTab(tier));
      keepFocusOnGame(tab);
      tabBox.append(tab);
      this.tierTabs.set(tier, tab);
    }

    // Cards for every tier are built once; only the shown tier's cards are visible.
    const unitBox = el('#units');
    for (const tier of TIERS) {
      UNITS_BY_TIER[tier].forEach((id, i) => {
        const u = UNITS[id];
        const card = document.createElement('button');
        card.className = `unit-card tier-${tier}`;
        card.title = `${u.hp} HP · ${u.damage} dmg every ${u.attackCooldown}s · range ${u.attackRange} · speed ${u.moveSpeed}`;
        card.innerHTML = `
          <div class="unit-top"><kbd>${i + 1}</kbd><canvas class="unit-icon"></canvas><span class="unit-name">${u.name}</span></div>
          <div class="unit-role">${u.description}</div>
          <div class="unit-price"><span class="cost">${u.cost}g</span><span class="bonus">+${u.incomeBonus} income</span></div>`;
        drawIcon(card.querySelector('canvas')!, id, 22, 6, SIDE_COLORS[this.localSide].main);
        card.addEventListener('click', () => callbacks.onBuy(id));
        keepFocusOnGame(card);
        unitBox.append(card);
        this.unitCards.set(id, card);
      });
    }

    this.buildHeroPanel(callbacks);

    const spellBox = el('#spells');
    SPELL_ORDER.forEach((id, i) => {
      const sp = SPELLS[id];
      const card = document.createElement('button');
      card.className = 'spell-card';
      card.title = `${sp.description}. Radius ${sp.radius}, lands after ${sp.delay}s, cooldown ${sp.cooldown}s. Gives no income.`;
      card.innerHTML = `
        <div class="spell-top"><kbd>${SPELL_KEYS[i]}</kbd><span class="spell-name">${sp.name}</span></div>
        <div class="spell-price"><span class="cost"></span><span class="spell-cd"></span></div>
        <div class="spell-shade"></div>`;
      card.addEventListener('click', () => callbacks.onSpell(id));
      keepFocusOnGame(card);
      spellBox.append(card);
      this.spellCards.set(id, card);
    });
  }

  /** `targeting` is the spell being aimed, if any. */
  update(state: GameState, selectedLane: LaneId, shownTier: Tier, targeting: SpellId | null): void {
    const me = state.players[this.localSide];
    const now = gameSeconds(state);
    this.clock.textContent = formatTime(now);
    this.gold.textContent = String(me.gold);
    this.income.textContent = `+${me.income}`;

    const secs = secondsToPayout(state);
    this.payoutText.textContent = `${Math.ceil(secs)}s`;
    this.payoutBar.style.width = `${(1 - secs / ECONOMY.payoutInterval) * 100}%`;
    this.waveText.textContent = `${Math.ceil(secondsToWave(state))}s`;

    this.laneButtons.forEach((b, lane) => b.classList.toggle('active', lane === selectedLane));
    for (const [id, card] of this.unitCards) {
      card.hidden = UNITS[id].tier !== shownTier;
      card.classList.toggle('disabled', me.gold < UNITS[id].cost);
    }
    for (const [tier, tab] of this.tierTabs) this.updateTierTab(tab, tier, me.tier, me.gold, now, shownTier);
    for (const [id, card] of this.spellCards) this.updateSpellCard(card, state, id, targeting === id);
    this.updateHeroPanel(state, selectedLane);

    this.renderStructures(this.structurePanels[0], state, this.localSide);
    this.renderStructures(this.structurePanels[1], state, enemyOf(this.localSide));
  }

  /** Flashes what was refused: the card or tier tab, plus the gold counter if gold was the problem. */
  flashRefused(command: Command, reason: RefusalReason): void {
    if (reason === 'gold') restartAnimation(this.gold.parentElement!, 'flash');
    let target: HTMLElement | undefined;
    switch (command.type) {
      case 'sendUnit':
        target = this.unitCards.get(command.unit);
        break;
      case 'unlockTier':
        target = this.tierTabs.get(command.tier);
        break;
      case 'castSpell':
        target = this.spellCards.get(command.spell);
        break;
      case 'summonHero':
        target = this.hero.summon;
        break;
    }
    if (target) restartAnimation(target, 'flash');
  }

  /**
   * A tab is one of: unlocked (click shows it), next and ready (click unlocks it),
   * or not yet (shows price and when it becomes available).
   */
  private updateTierTab(tab: HTMLButtonElement, tier: Tier, owned: Tier, gold: number, now: number, shown: Tier): void {
    const { cost, availableAtSeconds } = TIER_UNLOCKS[tier];
    const unlocked = tier <= owned;
    const timeOk = now >= availableAtSeconds;
    const isNext = tier === owned + 1;

    let html = `<kbd>${TIER_KEYS[tier]}</kbd> Tier ${tier}`;
    if (!unlocked) {
      html += ` <span class="tier-cost">${cost}g</span>`;
      if (!timeOk) html += ` <span class="tier-time">at ${formatTime(availableAtSeconds)}</span>`;
      else if (isNext) html += ` <span class="tier-unlock">Unlock</span>`;
    }
    if (tab.innerHTML !== html) tab.innerHTML = html;

    tab.classList.toggle('active', tier === shown);
    tab.classList.toggle('locked', !unlocked);
    tab.classList.toggle('ready', !unlocked && isNext && timeOk && gold >= cost);
    tab.title = unlocked
      ? `Show Tier ${tier} units`
      : `Unlock Tier ${tier}: ${cost} gold, from ${formatTime(availableAtSeconds)}` +
        (tier > 1 ? `, after Tier ${tier - 1}` : '') +
        '. Unlocking gives no income.';
  }

  /** Shows the picked hero's name and portrait. Call when a game starts. */
  setHero(id: HeroId): void {
    this.hero.name.textContent = HEROES[id].name;
    drawIcon(this.hero.portrait, id, 40, 12, SIDE_COLORS[this.localSide].main);
  }

  /** Portrait, name, level, XP and HP bars, and the summon button (H). */
  private buildHeroPanel(callbacks: HudCallbacks): void {
    const h = this.hero;
    const panel = el('#hero-panel');
    h.portrait.className = 'hero-portrait';
    h.portrait.width = h.portrait.height = 40; // real size and art are set in setHero
    h.portrait.style.width = h.portrait.style.height = '40px';
    h.name.className = 'hero-name';
    h.level.className = 'hero-level';
    h.hpText.className = 'hero-hp-text';
    h.summon.className = 'hero-summon';
    h.summon.addEventListener('click', () => callbacks.onSummon());
    keepFocusOnGame(h.summon);

    const info = document.createElement('div');
    info.className = 'hero-info';
    const title = document.createElement('div');
    title.className = 'hero-title';
    title.append(h.name, h.level);
    const xpBar = bar('hero-xp', h.xpFill);
    xpBar.title = 'Experience: from enemies dying near your hero';
    const hpBar = bar('hero-hp', h.hpFill);
    hpBar.append(h.hpText);
    info.append(title, xpBar, hpBar);
    panel.append(h.portrait, info, h.summon);
  }

  private updateHeroPanel(state: GameState, selectedLane: LaneId): void {
    const h = this.hero;
    const hero = state.players[this.localSide].hero;
    const unit = heroUnit(state, this.localSide);
    setText(h.level, `Lv ${hero.level}`);
    h.xpFill.style.width = `${levelProgress(hero) * 100}%`;
    h.hpFill.style.width = unit ? `${(unit.hp / unit.maxHp) * 100}%` : '0%';
    setText(h.hpText, unit ? `${Math.ceil(unit.hp)} / ${unit.maxHp}` : '');

    const waitSeconds = Math.max(0, (hero.readyTick - state.tick) / SIM.tickRate);
    let label: string;
    if (unit) label = `On ${LANE_NAMES[unit.lane]}`;
    else if (waitSeconds > 0) label = `Respawn ${Math.ceil(waitSeconds)}s`;
    else label = `<kbd>H</kbd> Summon ${LANE_NAMES[selectedLane]}`;
    if (h.summon.innerHTML !== label) h.summon.innerHTML = label;
    h.summon.classList.toggle('ready', !unit && waitSeconds === 0);
    h.summon.disabled = false; // stays clickable so a refused summon still flashes
  }

  /** Cost (which rises over time), a shade that drains as the cooldown runs out, and the seconds left. */
  private updateSpellCard(card: HTMLButtonElement, state: GameState, id: SpellId, aiming: boolean): void {
    const cost = spellCost(state, id);
    const left = spellCooldownLeft(state, this.localSide, id);
    setText(card.querySelector('.cost')!, `${cost}g`);
    setText(card.querySelector('.spell-cd')!, left > 0 ? `${Math.ceil(left)}s` : 'Ready');
    (card.querySelector('.spell-shade') as HTMLElement).style.height = `${(left / SPELLS[id].cooldown) * 100}%`;
    card.classList.toggle('aiming', aiming);
    card.classList.toggle('cooling', left > 0);
    card.classList.toggle('disabled', state.players[this.localSide].gold < cost);
  }

  /** Pulses the gold counter when income is paid out. */
  pulseGold(): void {
    restartAnimation(this.gold.parentElement!, 'pulse');
  }

  /** Ancient bar, then per lane an outer and inner tower pip whose fill shows remaining HP. */
  private renderStructures(panel: HTMLElement, state: GameState, side: Side): void {
    const mine = state.structures.filter((s) => s.side === side);
    const ancient = mine.find((s) => s.kind === 'ancient')!;
    const towers = (lane: LaneId) => mine.filter((s) => s.kind === 'tower' && s.lane === lane).sort((a, b) => a.tier - b.tier);

    const html =
      `<div class="ancient-bar"><div style="width:${pct(ancient)}%"></div></div>` +
      `<div class="tower-rows">` +
      LANES.map(
        (lane) =>
          `<div class="tower-row"><span>${LANE_NAMES[lane][0]}</span>` +
          towers(lane)
            .map((t) => `<div class="pip${t.alive ? '' : ' dead'}"><div style="height:${pct(t)}%"></div></div>`)
            .join('') +
          `</div>`,
      ).join('') +
      `</div>`;
    if (this.lastStructureHtml.get(panel) === html) return;
    this.lastStructureHtml.set(panel, html);
    panel.innerHTML = html;
  }
}

/** A thin bar: a track with a fill whose width the caller sets. */
function bar(className: string, fill: HTMLElement): HTMLElement {
  const track = document.createElement('div');
  track.className = `hero-bar ${className}`;
  fill.className = 'hero-bar-fill';
  track.append(fill);
  return track;
}

/** Seconds as m:ss. */
function formatTime(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Only touches the DOM when the text actually changes. */
function setText(node: Element, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

function restartAnimation(node: HTMLElement, className: string): void {
  node.classList.remove(className);
  void node.offsetWidth; // forces a reflow so the CSS animation plays again
  node.classList.add(className);
}

/** Stops buttons taking keyboard focus on click, so Space/Enter don't re-trigger the last button clicked. */
function keepFocusOnGame(button: HTMLButtonElement): void {
  button.addEventListener('mousedown', (e) => e.preventDefault());
}

function pct(s: Structure): number {
  return Math.round((s.hp / s.maxHp) * 100);
}

function el(selector: string): HTMLElement {
  const node = document.querySelector<HTMLElement>(selector);
  if (!node) throw new Error(`HUD element ${selector} missing from index.html`);
  return node;
}
