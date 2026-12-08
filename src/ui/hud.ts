import { ECONOMY, TIER_UNLOCKS, TIERS, UNITS, UNITS_BY_TIER, type AiDifficulty, type Tier, type UnitTypeId } from '../config';
import { SIDE_COLORS } from '../render/renderer';
import { drawUnitShape } from '../render/unitShapes';
import type { Command } from '../sim/commands';
import { gameSeconds, secondsToPayout, secondsToWave } from '../sim/sim';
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
}

const LANE_KEYS = ['Q', 'W', 'E'];
export const TIER_KEYS: Record<Tier, string> = { 1: 'Z', 2: 'X', 3: 'C' };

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
        drawIcon(card.querySelector('canvas')!, id);
        card.addEventListener('click', () => callbacks.onBuy(id));
        keepFocusOnGame(card);
        unitBox.append(card);
        this.unitCards.set(id, card);
      });
    }
  }

  update(state: GameState, selectedLane: LaneId, shownTier: Tier): void {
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

    this.renderStructures(this.structurePanels[0], state, this.localSide);
    this.renderStructures(this.structurePanels[1], state, enemyOf(this.localSide));
  }

  /** Flashes what was refused: the card or tier tab, plus the gold counter if gold was the problem. */
  flashRefused(command: Command, reason: RefusalReason): void {
    if (reason === 'gold') restartAnimation(this.gold.parentElement!, 'flash');
    const target = command.type === 'sendUnit' ? this.unitCards.get(command.unit) : this.tierTabs.get(command.tier);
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

/** Draws the unit's map shape into a card icon, so cards and map always match. */
function drawIcon(canvas: HTMLCanvasElement, type: UnitTypeId): void {
  const size = 22;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = canvas.height = size * dpr;
  canvas.style.width = canvas.style.height = `${size}px`;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  drawUnitShape(ctx, { type, x: size / 2, y: size / 2 + 1.5, r: 6, heading: 0, fill: SIDE_COLORS[0].main });
}

/** Seconds as m:ss. */
function formatTime(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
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
