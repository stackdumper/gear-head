/**
 * The building blocks of every panel. A panel is a `plate`, a live display is a `screen`, and what stands on them is made here, so that it looks and
 * behaves the same everywhere: `key` to press, `toggle` for on and off, `steps` for a choice of a few, `slider`, `fact` for a name with its value,
 * `meter` for how much of something, `lamp`, `dial` for a direction, `fold` for what may stay out of the way. How they look is in style.css.
 */
type Child = Node | string | null | undefined | false;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (v !== undefined && v !== false) { if (k in e) (e as unknown as Record<string, unknown>)[k] = v; else e.setAttribute(k, String(v)); }
  e.append(...kids.filter((k): k is Node | string => !!k)); return e;
}

// ---- pictures on keys -----------------------------------------------------------------------------
/** Drawn on a field of 20 by 20 with a line of 1.75, all in the colour of the text beside them. */
const ICONS = {
  help: 'M7.3 7.4a2.8 2.8 0 1 1 3.9 2.6c-.8.4-1.2.9-1.2 1.9M10 14.9v.1', moon: 'M15.8 11.9A6.4 6.4 0 0 1 8.1 4.2a6.4 6.4 0 1 0 7.7 7.7z', sound: 'M3.5 8v4h2.6L10 15.3V4.7L6.1 8zM12.8 7.4a3.7 3.7 0 0 1 0 5.2M15 5.2a6.8 6.8 0 0 1 0 9.6', mute: 'M3.5 8v4h2.6L10 15.3V4.7L6.1 8zM13 8l4 4M17 8l-4 4',
  levels: 'M5 3.5v13M10 3.5v13M15 3.5v13M3.2 12.5h3.6M8.2 6.5h3.6M13.2 10.5h3.6', undo: 'M7.2 4.2L3.8 7.6l3.4 3.4M4 7.6h7.4a4.2 4.2 0 0 1 0 8.4H7.5', redo: 'M12.8 4.2l3.4 3.4-3.4 3.4M16 7.6H8.6a4.2 4.2 0 0 0 0 8.4h3.9',
  line: 'M10 3v14M6.8 6.8L3.6 10l3.2 3.2M13.2 6.8l3.2 3.2-3.2 3.2', close: 'M5 5l10 10M15 5L5 15', erase: 'M7.2 5h9.3v10H7.2L2.8 10zM10 8l4 4M14 8l-4 4', check: 'M4.5 10.5l3.7 3.7 7.3-8.2', more: 'M10 4v12M4 10h12', less: 'M4 10h12',
  there: 'M15.2 6.4A6.3 6.3 0 1 0 16.3 10M15.6 2.9v3.7h-3.7', back: 'M4.8 6.4A6.3 6.3 0 1 1 3.7 10M4.4 2.9v3.7h3.7', up: 'M10 16V4.5M5.2 9.2L10 4.4l4.8 4.8', down: 'M10 4v11.5M5.2 10.8l4.8 4.8 4.8-4.8', left: 'M16 10H4.5M9.2 5.2L4.4 10l4.8 4.8', right: 'M4 10h11.5M10.8 5.2l4.8 4.8-4.8 4.8',
  cog: 'M10 7.3a2.7 2.7 0 1 0 0 5.4 2.7 2.7 0 0 0 0-5.4zM10 2.8v2.4M10 14.8v2.4M2.8 10h2.4M14.8 10h2.4M4.9 4.9l1.7 1.7M13.4 13.4l1.7 1.7M15.1 4.9l-1.7 1.7M6.6 13.4l-1.7 1.7', box: 'M3.5 6.5L10 3.2l6.5 3.3v7L10 16.8l-6.5-3.3zM3.5 6.5L10 9.8l6.5-3.3M10 9.8v7', map: 'M3.5 5.2l4.3-1.7 4.4 1.7 4.3-1.7v11.3l-4.3 1.7-4.4-1.7-4.3 1.7zM7.8 3.5v11.3M12.2 5.2v11.3',
};
export type Icon = keyof typeof ICONS;
export function icon(name: Icon, size = 18): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path'); for (const [k, v] of Object.entries({ viewBox: '0 0 20 20', width: size, height: size, class: 'icon', 'aria-hidden': 'true' })) s.setAttribute(k, String(v)); p.setAttribute('d', ICONS[name]); s.append(p); return s;
}

// ---- keys --------------------------------------------------------------------------------------------
/** A key of the keyboard. */
export const cap = (k: string, className = ''): HTMLElement => h('kbd', { className, ...(k === '⌫' ? { 'aria-label': 'Backspace' } : {}) }, k === '⌫' ? icon('erase', 14) : k);
/** "R T V" as three of them. */
export const caps = (ks: string): HTMLElement => h('span', { className: 'caps' }, ...ks.split(' ').filter(Boolean).map(k => cap(k)));
/** What some keys do, in a list of such. */
export const hint = (keys: string[], what: string): HTMLElement => h('span', { className: 'hint' }, ...keys.map(caps), what);
/** After a click with the mouse the keyboard belongs to the game again; whoever got here with the keyboard stays. */
export const letGo = (e: Event) => { if ((e as MouseEvent).detail) (e.currentTarget as HTMLElement).blur(); };
export interface KeyLook { /** the keyboard key that does the same */ cap?: string; icon?: Icon; /** a picture alone, and the words only for who asks */ bare?: boolean; /** it stays down, with a lamp that says so */ latch?: boolean; /** it takes something away */ danger?: boolean; off?: boolean; className?: string }
/** A key on a panel. */
export function key(label: string, title: string, press: (e: Event) => void, o: KeyLook = {}): HTMLButtonElement {
  return h('button', { type: 'button', className: `btn ${o.bare ? 'bare' : ''} ${o.latch ? 'latch' : ''} ${o.danger ? 'danger' : ''} ${o.className ?? ''}`, title: title || (o.bare ? label : ''), ...(o.bare || !label ? { 'aria-label': title || label } : {}), disabled: !!o.off, ...(o.latch ? { 'aria-pressed': 'false' } : {}), onclick: (e: Event) => { letGo(e); press(e); } }, o.latch && !o.bare && lamp(), o.icon && icon(o.icon), !o.bare && h('span', { className: 'word' }, label), !!o.cap && cap(o.cap));
}
/** Press a key that latches down, or let it come up. */
export function latch(e: HTMLElement, on: boolean) { e.classList.toggle('on', on); e.setAttribute('aria-pressed', String(on)); }

// ---- settings ----------------------------------------------------------------------------------------
/** A choice of a few, side by side and joined. `set` is called for another one than is chosen; the group shows it when `look` is called. */
export function steps<T>(label: string, list: readonly (readonly [T, string, string?])[], now: () => T, set: (v: T) => void): { e: HTMLElement; look: () => void } {
  const keys = list.map(([v, name, title]) => h('button', { type: 'button', className: 'btn', title: title ?? '', onclick: (e: Event) => { letGo(e); if (v === now()) return; set(v); look(); } }, name)), look = () => keys.forEach((b, i) => latch(b, list[i][0] === now())); look(); return { e: h('div', { className: 'steps', role: 'group', 'aria-label': label }, ...keys), look };
}
/** The same with its name above it, for panels that are made anew after every change. */
export const choice = <T>(label: string, list: readonly (readonly [T, string, string?])[], now: T, set: (v: T) => void): HTMLElement => h('div', { className: 'setting' }, h('div', { className: 'lab' }, label), steps(label, list, () => now, set).e);
/** A setting that is on or off. */
export function toggle(name: string, title: string, on: () => boolean, set: (on: boolean) => void): { e: HTMLButtonElement; look: () => void } {
  const e = h('button', { type: 'button', className: 'switch', title, role: 'switch', onclick: (v: Event) => { set(!on()); letGo(v); look(); } }, h('span', {}, name), h('i', {})), look = () => e.setAttribute('aria-checked', String(on())); look(); return { e, look };
}
/** How much of something, by hand. */
export function slider(name: string, title: string, lo: number, hi: number, by: number, get: () => number, set: (x: number) => void, say: (x: number) => string, done?: () => void): HTMLElement {
  const now = h('output', { className: 'val' }), e = h('input', { type: 'range', min: String(lo), max: String(hi), step: String(by), value: String(get()), 'aria-label': name }), look = () => { now.textContent = say(Number(e.value)); e.style.setProperty('--at', `${((Number(e.value) - lo) / (hi - lo)) * 100}%`); };
  e.addEventListener('input', () => { set(Number(e.value)); look(); }); e.addEventListener('change', () => { done?.(); e.blur(); }); look(); return h('label', { className: 'slide', title }, h('span', { className: 'lab' }, name), now, e);
}

// ---- what there is to read -----------------------------------------------------------------------------
/** A bar in segments. `part` runs from 0 to 1. */
export function meter(part = 0, className = ''): { e: HTMLElement; bar: HTMLElement } { const bar = h('i', {}); bar.style.width = `${Math.max(0, Math.min(1, part)) * 100}%`; return { e: h('span', { className: `gauge ${className}` }, bar), bar }; }
/** A name with its value, and a bar between them where that helps. */
export const fact = (name: string, value: string, part?: number): HTMLElement => h('div', { className: `fact ${part === undefined ? '' : 'barred'}` }, h('span', { className: 'lab' }, name), part !== undefined && meter(part).e, h('b', { className: 'val' }, value));
/** A few of those together, and what they mean in words. */
export const facts = (says: string, ...lines: Child[]): HTMLElement => h('div', { className: 'facts' }, ...lines, !!says && h('p', { className: 'says' }, says));
/** One thing that matters, large, with a word of explanation. */
export const stat = (big: string, small: string): HTMLElement => h('div', { className: 'facts' }, h('b', { className: 'big' }, big), h('p', { className: 'says' }, small));
export const lamp = (on = false): HTMLElement => h('i', { className: `lamp ${on ? 'on' : ''}`, 'aria-hidden': 'true' });
/** A small compass; turn `needle`. */
export function dial(className = ''): { e: HTMLElement; needle: HTMLElement } { const needle = h('i', { className: 'needle' }); return { e: h('span', { className: `dial ${className}`, 'aria-hidden': 'true' }, needle), needle }; }
/** Towards something `dx`, `dz` away, for a camera that looks along `yaw`. */
export function point(needle: HTMLElement, dx: number, dz: number, yaw: number) { needle.style.transform = `rotate(${Math.atan2(dx * Math.sin(yaw) - dz * Math.cos(yaw), -dx * Math.cos(yaw) - dz * Math.sin(yaw))}rad)`; }
/** Something that may stay shut. Whether it is open is remembered for all with this name, as long as the page is. */
const open = new Map<string, boolean>();
export function fold(name: string, title: string, normal: boolean, ...kids: Child[]): HTMLDetailsElement {
  const e = h('details', { className: 'fold', open: open.get(name) ?? normal }, h('summary', { onclick: letGo }, title), ...kids); e.addEventListener('toggle', () => { if (e.isConnected && e.open !== (open.get(name) ?? normal)) open.set(name, e.open); }); return e;
}
/** The slip that says what to do next: where to, how far, and a few words. Once it has been read it folds to its first line, until it says something else or somebody points at it. */
export class Slip {
  readonly needle: HTMLElement; private dial: HTMLElement; private count = h('span', { className: 'lab whitespace-nowrap' }); private title = h('b', { className: 'block text-base leading-tight' }); private text = h('p', { className: 'text-sm leading-small font-semibold' }); private far = h('b', { className: 'val' }); private clock = h('b', { className: 'val text-lg' }); private told = 0; private line = ''; private head: HTMLElement; readonly e: HTMLElement;
  constructor(...kids: Child[]) {
    const d = dial(); this.dial = d.e; this.needle = d.needle; this.head = h('button', { type: 'button', className: 'head', onclick: (e: Event) => { letGo(e); this.told = this.e.classList.contains('folded') ? performance.now() : -1e6; this.fold(); } }, d.e, h('span', { className: 'min-w-0 flex-1' }, this.title, h('span', { className: 'flex flex-wrap items-baseline gap-x-8' }, this.far, this.count)), this.clock); this.e = h('div', { className: 'plate slip', hidden: true }, this.head, h('div', { className: 'more' }, this.text, ...kids));
  }
  get hidden() { return !!this.e.hidden; } set hidden(x: boolean) { this.e.hidden = x; if (x) this.line = ''; }
  /** `far`: how far it is, or nothing when there is nowhere to go. */
  tell(count: string, title: string, text: string, far: string | null, clock = '') {
    say(this.count, count); say(this.title, title); say(this.text, text); this.dial.hidden = far === null; say(this.far, far ?? ''); this.far.hidden = !far; say(this.clock, clock); this.clock.hidden = !clock; if (this.line !== title + text) { this.line = title + text; this.told = performance.now(); } this.fold();
  }
  private fold() { const f = performance.now() - this.told > 12000; if (this.e.classList.contains('folded') !== f) { this.e.classList.toggle('folded', f); this.head.setAttribute('aria-expanded', String(!f)); } }
}
/** Change the words only when they are other words. */
export const say = (e: HTMLElement, t: string) => { if (e.textContent !== t) e.textContent = t; };
/** Put a card that opens from a key beside that key: below it, or above when it is low on the screen. */
export function hang(card: HTMLElement, from: HTMLElement) {
  const r = from.getBoundingClientRect(), w = card.offsetWidth, tall = card.offsetHeight; card.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 12))}px`; card.style.top = `${r.top > innerHeight / 2 ? Math.max(8, r.top - tall - 12) : r.bottom + 12}px`;
}
