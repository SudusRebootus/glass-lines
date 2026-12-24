// Tiny DOM helper and tooltips, in the Sixty Hertz manner. Text always goes in as text nodes.
type Attrs = Record<string, string | number | boolean | EventListener | undefined>;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: (Node | string | null)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids) if (kid !== null) el.append(kid);
  return el;
}
export const money = (v: number) => (v < 0 ? '−' : '') + '$' + Math.abs(Math.round(v)).toLocaleString('en-US');
export const num = (v: number) => Math.round(v).toLocaleString('en-US');
export const hm = (min: number) => { const m = Math.abs(Math.round(min)); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} m` : `${m} m`; };
/** write only on change, so nothing re-lays out needlessly */
export function text(el: HTMLElement, s: string) { if (el.textContent !== s) el.textContent = s; }
export function cls(el: HTMLElement, s: string) { if (el.className !== s) el.className = s; }

export interface Seg<T extends string> { el: HTMLElement; set: (v: T | null) => void }
/** a row of mutually exclusive buttons */
export function seg<T extends string>(label: string, options: [T, string, string?][], onPick: (v: T, all: boolean) => void): Seg<T> {
  const btns = options.map(([v, t, tip]) => h('button', { 'aria-pressed': 'false', 'data-tip': tip, 'data-v': v, onclick: (e: Event) => { e.stopPropagation(); onPick(v, (e as MouseEvent).shiftKey); } }, t));
  let cur: T | null | undefined;
  return {
    el: h('div', { class: 'seg', role: 'group', 'aria-label': label }, ...btns),
    set: (v) => { if (v === cur) return; cur = v; btns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v))); },
  };
}

export function installTooltips() {
  const tip = h('div', { class: 'tooltip', role: 'tooltip', id: 'tip', hidden: true });
  document.body.append(tip);
  let timer = 0, target: HTMLElement | null = null;
  const find = (t: EventTarget | null) => (t as HTMLElement | null)?.closest?.('[data-tip]') as HTMLElement | null;
  const hide = () => { window.clearTimeout(timer); tip.hidden = true; target = null; };
  const show = (el: HTMLElement) => {
    if (!el.isConnected || !el.dataset.tip) return;
    tip.textContent = el.dataset.tip;
    tip.hidden = false;
    const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect();
    const x = Math.max(8, Math.min(window.innerWidth - t.width - 8, r.left + r.width / 2 - t.width / 2));
    let y = r.bottom + 8;
    if (y + t.height > window.innerHeight - 8) y = r.top - t.height - 8;
    tip.style.left = `${x}px`; tip.style.top = `${Math.max(8, y)}px`;
  };
  const over = (e: Event, delay: number) => {
    const el = find(e.target);
    if (el === target) return;
    hide();
    if (el) { target = el; timer = window.setTimeout(() => show(el), delay); }
  };
  document.addEventListener('pointerover', (e) => over(e, 350));
  document.addEventListener('focusin', (e) => { if ((e.target as HTMLElement).matches?.(':focus-visible')) over(e, 350); });
  document.addEventListener('focusout', hide);
  document.addEventListener('pointerdown', (e) => {
    // touch: a tap on an underlined term opens its explanation
    const el = find(e.target);
    hide();
    if (e.pointerType === 'touch' && el && el.tagName !== 'BUTTON') { target = el; timer = window.setTimeout(() => show(el), 30); }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
}
