// Small DOM helpers shared by the HUD modules.

export function el(selector: string): HTMLElement {
  const node = document.querySelector<HTMLElement>(selector);
  if (!node) throw new Error(`HUD element ${selector} missing from index.html`);
  return node;
}

/** Only touches the DOM when the text actually changes. */
export function setText(node: Element, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

/** Only touches the DOM when the HTML actually changes. */
export function setHtml(node: Element, html: string): void {
  if (node.innerHTML !== html) node.innerHTML = html;
}

/** Seconds as m:ss. */
export function formatTime(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function restartAnimation(node: HTMLElement, className: string): void {
  node.classList.remove(className);
  void node.offsetWidth; // forces a reflow so the CSS animation plays again
  node.classList.add(className);
}

/** Stops buttons taking keyboard focus on click, so Space/Enter don't re-trigger the last button clicked. */
export function keepFocusOnGame(button: HTMLButtonElement): void {
  button.addEventListener('mousedown', (e) => e.preventDefault());
}

/** A thin bar: a track with a fill whose width the caller sets. */
export function bar(className: string, fill: HTMLElement): HTMLElement {
  const track = document.createElement('div');
  track.className = `hero-bar ${className}`;
  fill.className = 'hero-bar-fill';
  track.append(fill);
  return track;
}

/** A new element with a class (and optional text). */
export function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}
