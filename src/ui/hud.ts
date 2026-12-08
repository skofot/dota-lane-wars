import { ECONOMY, UNIT_ORDER, UNITS, type AiDifficulty, type UnitTypeId } from '../config';
import { secondsToPayout, secondsToWave } from '../sim/sim';
import { enemyOf, LANE_NAMES, LANES, type GameState, type LaneId, type Side, type Structure } from '../sim/types';

// The HTML HUD around the map. Built once from config, then updated every frame.
// It never changes the game; clicks go out through the callbacks, like key presses do.

export interface HudCallbacks {
  onSelectLane(lane: LaneId): void;
  onBuy(unit: UnitTypeId): void;
}

const LANE_KEYS = ['Q', 'W', 'E'];

export class Hud {
  private gold = el('#gold');
  private income = el('#income');
  private payoutBar = el('#payout-bar');
  private payoutText = el('#payout-text');
  private waveText = el('#wave-text');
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

    const unitBox = el('#units');
    UNIT_ORDER.forEach((id, i) => {
      const u = UNITS[id];
      const card = document.createElement('button');
      card.className = 'unit-card';
      card.title = `${u.hp} HP · ${u.damage} dmg every ${u.attackCooldown}s · range ${u.attackRange} · speed ${u.moveSpeed}`;
      card.innerHTML = `
        <div class="unit-top"><kbd>${i + 1}</kbd><span class="unit-icon ${id}"></span><span class="unit-name">${u.name}</span></div>
        <div class="unit-role">${u.role}</div>
        <div class="unit-price"><span class="cost">${u.cost}g</span><span class="bonus">+${u.incomeBonus} income</span></div>`;
      card.addEventListener('click', () => callbacks.onBuy(id));
      keepFocusOnGame(card);
      unitBox.append(card);
      this.unitCards.set(id, card);
    });
  }

  update(state: GameState, selectedLane: LaneId): void {
    const me = state.players[this.localSide];
    this.gold.textContent = String(me.gold);
    this.income.textContent = `+${me.income}`;

    const secs = secondsToPayout(state);
    this.payoutText.textContent = `${Math.ceil(secs)}s`;
    this.payoutBar.style.width = `${(1 - secs / ECONOMY.payoutInterval) * 100}%`;
    this.waveText.textContent = `${Math.ceil(secondsToWave(state))}s`;

    this.laneButtons.forEach((b, lane) => b.classList.toggle('active', lane === selectedLane));
    for (const [id, card] of this.unitCards) card.classList.toggle('disabled', me.gold < UNITS[id].cost);

    this.renderStructures(this.structurePanels[0], state, this.localSide);
    this.renderStructures(this.structurePanels[1], state, enemyOf(this.localSide));
  }

  /** Flashes the gold counter and the card when a buy is refused. */
  flashCantAfford(unit: UnitTypeId): void {
    restartAnimation(this.gold.parentElement!, 'flash');
    restartAnimation(this.unitCards.get(unit)!, 'flash');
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
