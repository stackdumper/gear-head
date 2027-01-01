import type { Switch } from './switches.ts';
import type { Channel, Part, PartSpec, Spin } from './build.ts';
import { KEY_NAMES, together } from './controls.ts';
import { defOf } from './build.ts';
import { EXAMPLES } from './examples.ts';
import { PLAYERS } from './players.ts';
import { boxInShort, cornerInShort } from './boxcard.ts';
import { engineCard, inShort } from './enginecard.ts';
import type { Shown } from './gearbox.ts';
import { figures } from './power.ts';
import { KG, SPEED } from './units.ts';
import { hp } from './battery.ts';
import { portraits } from './portraits.ts';
import { clockText } from './course.ts';
import type { Category } from './parts.ts';
import { KITS, kitOf } from './kits.ts';
import { kinOf } from './blocks.ts';
import { TYRES } from './tyres.ts';
import { WHEEL_SIZES, tyresOf } from './wheelparts.ts';
import { dims, sizeOf } from './body.ts';
import { isGun } from './gunparts.ts';
import { LIGHTS_UP } from './selflight.ts';
import { inRocket, isMotor, isNozzle } from './rocketparts.ts';
import { PALETTE, PARTS, PART_LIST, sizesOf, swapsOf, toothed } from './parts.ts';

import type { Turn } from './turning.ts';
import { TURNS } from './turning.ts';

type Child = Node | string | null | undefined | false;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (v !== undefined && v !== false) { if (k in e) (e as unknown as Record<string, unknown>)[k] = v; else e.setAttribute(k, String(v)); }
  e.append(...kids.filter((k): k is Node | string => !!k)); return e;
}
/** Buttons for turning on every axis, there and back, with the keys that do the same. */
export function turnPad(press: (turn: Turn, back: boolean) => void, can?: Record<Turn, boolean>, which: Turn[] = ['spin', 'tip', 'roll']) {
  const b = (t: typeof TURNS[number], back: boolean) => { const title = `${back ? t.back : t.there} (${back ? 'Shift and ' : ''}${t.key})`; return h('button', { className: 'btn', title, 'aria-label': title, disabled: !!can && !can[t.turn], onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); press(t.turn, back); } }, { spin: '↺↻', tip: '▼▲', roll: '▶◀' }[t.turn][Number(back)]); };
  return h('div', { className: 'turns' }, ...TURNS.filter(t => which.includes(t.turn)).map(t => h('div', {}, h('span', {}, h('kbd', {}, t.key), ` ${t.name}`), ...(t.turn === 'roll' ? [b(t, true), b(t, false)] : [b(t, false), b(t, true)]))));
}
/** The sizes of a body piece with buttons to change them, and what it is made of. */
export function sizeRows(p: PartSpec, size: (by: number, dim: number) => void, made: [number, (t: number) => void] | false = false): HTMLElement[] {
  const go = (label: string, title: string, off: boolean, by: number, dim: number) => h('button', { className: 'btn', title, disabled: off, onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); size(by, dim); } }, label);
  return [...dims(p.id).flatMap(d => { const now = sizeOf(p)[d.dim]; return [h('div', { className: 'lab' }, `${d.name}: ${now}`), h('div', { className: 'row' }, go(d.less, `${d.less} (${d.keys}Q)`, now <= d.min, -1, d.dim), go(d.more, `${d.more} (${d.keys}E)`, now >= d.max, 1, d.dim))]; }),
    ...(made ? tuneRow(p.id, ...made) : [])];
}
/** The setting of a part that is still in hand. */
/** The same wheel with each of the tyres. */
export const tyreRow = (id: string, set: (id: string) => void) => [h('div', { className: 'lab' }, 'Tyre'), h('div', { className: 'row flex-wrap' }, ...tyresOf(id).map(t => h('button', { className: `btn${t === id ? ' on' : ''}`, title: TYRES[PARTS[t].wheel!.tyre].says, onclick: () => { if (t !== id) set(t); } }, TYRES[PARTS[t].wheel!.tyre].name)))];
export const tuneRow = (id: string, now: number, set: (t: number) => void) => [h('div', { className: 'lab' }, PARTS[id].tune!.label), h('div', { className: 'row' }, ...PARTS[id].tune!.names.map((n, i) => h('button', { className: `btn${i === now ? ' on' : ''}`, onclick: () => set(i) }, n)))];
const TIP = 'tip pointer-events-none max-w-260 translate-x-16 translate-y-14 rounded-tip bg-ink px-9 py-4 font-semibold text-white [&.bad]:bg-red';
const TAB = 'rounded-t-tab border-2 border-b-0 border-ink bg-page2 px-11 pt-5 pb-4 font-semibold whitespace-nowrap on:relative on:bg-page on:after:absolute on:after:inset-x-0 on:after:-bottom-2 on:after:h-3 on:after:bg-page';
const CHECK = 'relative pl-26 before:absolute before:top-3 before:left-2 before:size-17 before:rounded-bar before:border-2 before:border-ink before:bg-paper [&.done]:before:bg-yellow';
export const CATS: [Category, string][] = [['frame', 'Frame'], ['body', 'Body shapes'], ['power', 'Engines'], ['electric', 'Electric'], ['drive', 'Shafts & gears'], ['joint', 'Joints'], ['motion', 'Wheels & motion'], ['gun', 'Guns'], ['rocket', 'Rockets'], ['kit', 'Kits']];
/** What a tray holds, in order. `also` are old parts to offer just now, first in the row. */
export const trayOf = (cat: Category, also: string[] = []): { id: string; name: string; desc: string }[] => (cat === 'kit' ? KITS : [...PART_LIST.filter(p => p.cat === cat && also.includes(p.id)), ...PART_LIST.filter(p => p.cat === cat && !p.old && !p.of), ...(cat === 'rocket' ? [PARTS.release] : [])]);
const CHANNELS: [Channel, string][] = [['drive', 'W / S'], ['a', 'R / F'], ['b', 'T / G'], ['c', 'Y / H'], ['on', 'Always on']];
const SPINS: [Spin, string][] = [['auto', 'Auto'], ['cw', 'One way'], ['ccw', 'Other way']];
const SHOW = EXAMPLES.filter(e => e.show), STARTERS = EXAMPLES.filter(e => !e.show);
const COLOR_NAMES = ['Red', 'Yellow', 'Green', 'Blue', 'Cream', 'Charcoal', 'Orange', 'Lilac'];

export interface Hooks {
  pickTool(id: string | null): void; category(c: Category): void; color(c: number): void; mirror(): void; test(): void; undo(): void; redo(): void;
  whole(): void; drive(): void; rename(n: string): void; edit(change: Partial<Pick<Part, 'color' | 'channel' | 'spin' | 'tune' | 'auto'>>): void; turn(turn: Turn, back: boolean): void; remove(): void; carry(move: boolean): void; lengthen(by: number, dim?: number): void; size(id: string): void; focusNote(): void;
  clear(): void; save(as?: string): boolean; open(json: string): void; removeSave(name: string): void; saves(): Record<string, string>; share(): string; unshare(code: string): void;
  sound(): boolean; dusk(): void; found(): { cogs: { hint: string; done: boolean }[]; feats: { name: string; hint: string; done: boolean }[]; laps: { name: string; time: number; mine: boolean }[]; orbits: { name: string; text: string }[]; idea: { name: string; text: string } | null; errands: { name: string; done: boolean }[] }; again(): void; switches(): Switch[]; follow(name: string, json: string): void;
}

export class UI {
  root = h('div', { className: 'hud' });
  private k: Hooks; private thumbs: Record<string, string>;
  private bin = h('div', { className: 'bin flex gap-6 overflow-x-auto p-9 scrollbar-thin' }); private tabs = h('div', { className: 'tabs flex flex-wrap-reverse gap-x-4 px-12' }); private blurb = h('div', { className: 'blurb flex min-h-52 justify-between gap-14 px-14 pb-9' }); private sw = h('div', { className: 'swatches flex items-center gap-5 pb-4' });
  private tray: HTMLElement; private top: HTMLElement; private side = h('div', { className: 'sheet side top-78 right-14 max-h-[calc(100vh-322px)] w-232 overflow-y-auto px-13 pt-11 pb-13 scrollbar-thin desk:[&.wide]:grid desk:[&.wide]:w-462 desk:[&.wide]:grid-cols-[1fr_1fr] desk:[&.wide]:gap-x-16 max-desk:top-auto max-desk:bottom-230 max-desk:max-h-[50vh]', hidden: true });
  private tip = h('div', { className: TIP, hidden: true }); private toastEl = h('div', { className: 'sheet toast pointer-events-none left-1/2 z-5 -translate-x-1/2 bg-yellow px-18 py-9 text-center text-xl font-bold transition-opacity motion-reduce:transition-none', hidden: true, role: 'status' });
  private note = h('button', { className: 'btn note top-62 left-14 min-h-0 max-w-[min(440px,100vw-28px)] bg-note px-12 py-8 text-left hover:bg-white max-desk:top-auto max-desk:bottom-230', hidden: true }); private goBtn = h('button', { className: 'btn min-h-48 bg-yellow px-20 py-6 text-title font-bold hover:bg-yellow-light' }); private soundBtn: HTMLButtonElement; /** next to it, for the volumes */ readonly soundAt = h('span', { className: 'contents' });
  private name: HTMLInputElement; private mirrorBtn: HTMLButtonElement; /** next to Mirror, for the button that moves its line */ readonly lineAt = h('span', { className: 'contents' }); /** where the choice of breaking stands: at the bench, while driving, and in the help */ readonly benchAt = h('span', { className: 'contents' }); readonly outAt = h('span', { className: 'contents', hidden: true }); choice: (() => HTMLElement) | null = null; /** the choice whether robots are about */ company: (() => HTMLElement) | null = null; /** kinds of robots, and which were beaten */ kinds: (() => { t: string; done: boolean; hint: string }[]) | null = null; /** pictures of those that nobody designed */ met: (() => HTMLElement | null) | null = null; private testBtn: HTMLButtonElement; private allBtn: HTMLButtonElement; private undoBtn: HTMLButtonElement; private redoBtn: HTMLButtonElement;
  private speed = h('div', { className: 'min-w-62 text-right text-speed leading-none font-bold tabular-nums' }, '0'); private gears = h('div', { className: 'flex gap-3' }); private hints = h('div', { className: 'flex flex-wrap gap-x-14 gap-y-6' });
  private dash: HTMLElement; private finds: HTMLButtonElement; private veil: HTMLElement | null = null; private toastTimer = 0; private later = 0; private heldTill = 0; private start = h('div', { className: 'sheet top-[30%] left-1/2 w-330 -translate-x-1/2 bg-paper px-16 pt-13 pb-15', hidden: true }); private lap = h('div', { className: 'sheet top-14 left-1/2 flex -translate-x-1/2 items-baseline gap-11 px-16 py-5 font-semibold max-desk:top-150', hidden: true });

  constructor(host: HTMLElement, hooks: Hooks, thumbs: Record<string, string>, sound: boolean) {
    this.k = hooks; this.thumbs = thumbs;
    const b = (label: string, title: string, onclick: () => void) => h('button', { className: 'btn', title, onclick }, label);
    this.name = h('input', { className: 'field name w-148 max-[1330px]:w-112 max-desk:w-140', maxLength: 40, 'aria-label': 'Machine name', onchange: () => hooks.rename(this.name.value), onkeydown: (e: KeyboardEvent) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') this.name.blur(); } });
    this.mirrorBtn = b('Mirror', 'Build both sides at once (M). The yellow line on the bench is the middle, and you can drag it', hooks.mirror); this.testBtn = b('Spin test', 'Turn the engines slowly on the bench (Z)', hooks.test);
    this.allBtn = b('Move machine', 'Raise, lower, slide, turn or copy the whole machine (⌘A)', () => { this.allBtn.blur(); hooks.whole(); });
    this.undoBtn = b('Undo', 'Undo (⌘Z)', hooks.undo); this.redoBtn = b('Redo', 'Redo (⇧⌘Z)', hooks.redo);
    this.top = h('div', { className: 'top top-14 left-14 flex max-w-[calc(100vw-506px)] flex-wrap items-center gap-8' }, this.name, b('Garage', 'Examples, saved machines and sharing', () => this.garage()), b('Goals', 'What there is to do in the meadow', () => this.album()), this.allBtn, this.mirrorBtn, this.lineAt, this.testBtn, this.undoBtn, this.redoBtn);
    this.goBtn.onclick = () => hooks.drive();
    this.soundBtn = b(sound ? 'Sound on' : 'Sound off', 'Toggle sound', () => { this.soundBtn.textContent = hooks.sound() ? 'Sound on' : 'Sound off'; });
    const go = h('div', { className: 'go top-14 right-14 flex gap-8' }, h('div', { className: 'row' }, b('?', 'How to play', () => this.help()), b('☾', 'Afternoon or dusk (N)', hooks.dusk), this.soundBtn, this.soundAt), this.goBtn);
    PALETTE.forEach((c, i) => this.sw.append(h('button', { className: 'size-26 rounded-full border-2 border-ink on:shadow-chosen', title: COLOR_NAMES[i], 'aria-label': COLOR_NAMES[i], onclick: () => hooks.color(i), style: `background:${c}` })));
    this.tray = h('div', { className: 'tray bottom-14 left-1/2 w-[min(1110px,100vw-28px)] -translate-x-1/2' }, this.tabs, h('div', { className: 'sheet' }, this.bin, this.blurb));
    this.dash = h('div', { className: 'sheet dash bottom-14 left-1/2 flex max-w-[calc(100vw-28px)] -translate-x-1/2 items-center gap-16 px-18 py-9 max-desk:bottom-62 max-desk:flex-wrap', hidden: true }, this.speed, h('span', { className: '-ml-10 shrink-0 whitespace-nowrap' }, SPEED.name), this.gears, this.hints);
    this.finds = h('button', { className: 'btn bottom-14 left-14 flex items-center gap-7 bg-page px-13 py-6 text-xl font-bold hover:bg-white', hidden: true, title: 'What you have found', onclick: () => this.album() });
    this.note.onclick = () => hooks.focusNote();
    go.querySelector('.row')!.append(this.outAt); this.root.append(this.top, go, this.tray, this.side, this.note, this.tip, this.toastEl, this.dash, this.finds, this.lap, this.start);
    this.start.append(h('h2', { className: 'leading-body' }, 'An empty bench'), h('p', { className: 'mb-10' }, 'Pick any part below and click the bench. The yellow arrow on the deck points forwards. Or start from:'),
      h('div', { className: 'row' }, h('button', { className: 'btn', onclick: () => hooks.pickTool('kit-frame') }, 'A car frame'), h('button', { className: 'btn', onclick: () => hooks.follow(EXAMPLES[0].name, EXAMPLES[0].json()) }, 'Step by step'), h('button', { className: 'btn', onclick: () => this.garage() }, 'The Garage')));
    host.append(this.root);
  }

  tools(cat: Category, tool: string | null, color: number, also: string[] = []) {
    this.tabs.replaceChildren(...CATS.map(([c, l]) => h('button', { className: `${TAB}${c === cat ? ' on' : ''}`, onclick: () => this.k.category(c) }, l)), h('div', { className: 'flex-1' }), this.benchAt, this.sw);
    [...this.sw.children].forEach((e, i) => e.classList.toggle('on', i === color));
    this.bin.replaceChildren(...trayOf(cat, also).map((p, i) => h('button', { className: `part${p.id === tool || tool && PARTS[tool]?.of === p.id ? ' on' : ''}`, title: p.desc, onclick: () => this.k.pickTool(p.id === tool || tool && PARTS[tool]?.of === p.id ? null : p.id) },
      h('i', {}, i < 9 ? String(i + 1) : ''), h('img', { src: this.thumbs[p.id], alt: '' }), p.name.replace('E-m', 'E\u2060-\u2060m'), PARTS[p.id]?.engine ? h('small', {}, `${figures(p.id).hp} hp`) : !!PARTS[p.id]?.supply && h('small', {}, `gives ${hp(PARTS[p.id].supply!)}`))));
    const kit = tool ? kitOf(tool) : undefined, def = tool ? PARTS[tool] : null, keys = h('span', { className: 'whitespace-nowrap max-desk:hidden' });
    for (const [key, what] of kit ? [['R', 'turn'], ['Esc', 'put down']] : def ? [...(def.layer === 'link' ? [] : [['R T V', 'turn']]), ...(def.shape ? dims(def.id).map(d => [`${d.keys}Q E`, d.name.toLowerCase()]) : def.stretch ? [['Q E', 'length']] : sizesOf(def.id).length ? [['Q E', 'size']] : swapsOf(def.id).length ? [['Q E', 'swap kind']] : []), ['X', 'remove'], ['Esc', 'put down']] : [['G', 'move'], ['F', 'copy'], ['Q E', 'size'], ['X', 'remove'], ['Shift', 'drag: choose several'], ['Y H', 'view up, down'], ['O', 'close-up']]) keys.append(h('kbd', {}, key), ` ${what}  `);
    this.blurb.replaceChildren(h('span', {}, def?.engine && h('span', { className: 'font-bold whitespace-pre' }, `${inShort(def.id)}\n`), !!def?.supply && h('span', { className: 'font-bold whitespace-pre' }, `Gives ${hp(def.supply)}   ${def.mass * KG} kg\n`), def?.box && h('span', { className: 'font-bold whitespace-pre' }, `${boxInShort(def.id)}\n`), !!def?.corner && h('span', { className: 'font-bold whitespace-pre' }, `${cornerInShort(def.id)}\n`), kit ? kit.desc : def ? def.desc : cat === 'kit' ? 'Small groups of ordinary parts, placed with one click. Take them apart and change them as you like.' : 'Pick a part to place it, or click a part on the bench to adjust it.'), keys);
  }
  bench(name: string, mirror: boolean, test: boolean, canUndo = false, canRedo = false) {
    this.undoBtn.disabled = !canUndo; this.redoBtn.disabled = !canRedo;
    if (document.activeElement !== this.name) this.name.value = name;
    this.mirrorBtn.classList.toggle('on', mirror); this.testBtn.classList.toggle('on', test);
    this.mirrorBtn.setAttribute('aria-pressed', String(mirror)); this.testBtn.setAttribute('aria-pressed', String(test));
  }
  /** A panel in the place of the one about a single part. */
  panel(kids: Node[]) { this.side.hidden = false; this.side.classList.remove('wide'); this.side.replaceChildren(...kids); }
  whole(on: boolean) { this.allBtn.classList.toggle('on', on); this.allBtn.setAttribute('aria-pressed', String(on)); }
  mode(driving: boolean, empty: boolean, controls: [string, string][]) {
    this.tray.hidden = this.top.hidden = driving; this.dash.hidden = this.finds.hidden = this.outAt.hidden = !driving;
    this.lap.hidden = true; if (driving) { this.start.hidden = true; this.side.hidden = this.tip.hidden = this.note.hidden = true; }
    this.goBtn.replaceChildren(driving ? 'Back to bench' : 'Take it out', h('kbd', { className: 'ml-8 align-[2px] max-desk:hidden' }, 'Space')); this.goBtn.disabled = empty;
    this.hints.replaceChildren(...together(controls).map(({ keys, what }) => h('span', { className: 'whitespace-nowrap' }, ...keys.map((k, i) => h('span', { className: i ? 'ml-6' : '' }, ...k.split(' ').map(x => h('kbd', {}, x)))), ` ${what}`)));
  }
  drive(speed: number, gear: Shown | null, found: number, total: number, more = '') {
    this.speed.textContent = String(Math.round(speed * SPEED.each));
    this.gears.hidden = gear === null;
    const sig = gear ? `${gear.names}|${gear.on}|${gear.low}|${gear.self}` : '', chip = (t: string, on: boolean, wide = false) => h('b', { className: `rounded-key bg-paper py-3 text-center on:bg-ink on:text-white ${wide ? 'px-7' : 'w-25'} ${on ? 'on' : ''}` }, t);
    if (this.gears.dataset.g !== sig) { this.gears.dataset.g = sig; if (gear) { this.gears.title = gear.says; this.gears.replaceChildren(...(gear.self ? [h('span', { className: 'mr-4 self-center font-semibold' }, 'Auto')] : []), ...gear.names.map((g, i) => chip(g, i === gear.on)), ...(gear.low === null ? [] : [h('span', { className: 'w-3' }), chip('Low', gear.low, true)])); } }
    const t = `Golden cogs ${found}/${total}${more}`; if (this.finds.textContent !== t) this.finds.textContent = t;
  }
  /** The lap clock; hidden while no lap is being driven. */
  clock(time: number | null, best: number | null) {
    this.lap.hidden = time === null; if (time === null) return;
    const t = `${clockText(time)}|${best}`; if (this.lap.dataset.t === t) return;
    this.lap.dataset.t = t; this.lap.replaceChildren(h('b', { className: 'min-w-76 text-right text-clock leading-tight tabular-nums' }, clockText(time)), best === null ? 'first lap' : `best ${clockText(best)}`);
  }
  select(p: Part | null, stats: { big: string; small: string }[], card: HTMLElement | null = null) {
    this.side.hidden = !p; if (!p) return;
    const def = defOf(p), kids: Child[] = [h('h2', {}, def.name), h('p', {}, def.desc), def.engine && engineCard(def.id, p.tune !== 1), card, ...stats.map(s => h('div', { className: 'mb-6 rounded-box bg-paper px-9 py-6' }, h('b', { className: 'text-2xl' }, s.big), h('div', {}, s.small)))];
    const pickRow = <T extends string>(label: string, list: [T, string][], now: T, set: (v: T) => void) => [h('div', { className: 'lab' }, label), h('div', { className: 'row' }, ...list.map(([v, l]) => h('button', { className: `btn${v === now ? ' on' : ''}`, onclick: () => set(v) }, l)))];
    const swaps = swapsOf(def.id); if (swaps.length) kids.push(...pickRow('Swap for (Q and E)', swaps.map((id): [string, string] => [id, id === 'lockdiff' ? 'Locking' : PARTS[id].name.replace(/ gearbox| E-motor/, '')]), p.id, id => { if (id !== p.id) this.k.size(id); }));
    const kin = kinOf(def.id); if (kin.length) kids.push(...pickRow('Swap for', kin.map((id): [string, string] => [id, PARTS[id].name]), p.id, id => { if (id !== p.id) this.k.size(id); }));
    if (def.engine) kids.push(...pickRow('Controls', CHANNELS, p.channel, channel => this.k.edit({ channel })), ...pickRow('Turns', SPINS, p.spin, spin => this.k.edit({ spin })));
    if (def.channels) kids.push(...pickRow(def.clutch || def.box ? 'Key' : 'Controls', def.channels.map((c): [Channel, string] => [c, KEY_NAMES[c]]), p.channel, channel => this.k.edit({ channel })));
    if (def.prop) kids.push(...pickRow('Blades', [['0', 'Normal'], ['1', 'Mirrored']], String((p.tune ?? 0) & 1), t => this.k.edit({ tune: ((p.tune ?? 0) & ~1) + +t })), ...pickRow('Pitch', [['6', 'Hover'], ['2', 'Climb'], ['0', 'Normal'], ['4', 'Speed']], String((p.tune ?? 0) & ~1), t => this.k.edit({ tune: +t + ((p.tune ?? 0) & 1) })));
    else if (def.tune) kids.push(...pickRow(def.tune.label, def.tune.names.map((n, i): [string, string] => [String(i), n]), String(p.tune), t => this.k.edit({ tune: +t })));
    if (isNozzle(def.id)) kids.push(...pickRow('Lights', LIGHTS_UP.map((n, i): [string, string] => [String(i), n]), String(p.auto ?? 0), t => this.k.edit({ auto: +t || undefined })), !!p.auto && h('p', { className: 'mt-7 mb-0' }, 'Once all below it is empty. A Release lets go first. Its key still works too.'));
    if (def.joint === 'servo' || def.helm) kids.push(...pickRow<Spin>('Direction', [['auto', 'Auto'], ['ccw', 'Flipped']], p.spin === 'ccw' ? 'ccw' : 'auto', spin => this.k.edit({ spin })), h('p', { className: 'mt-7 mb-0' }, 'Auto works out which way is left, or up.'));
    if (def.flips) kids.push(...pickRow<Spin>('Direction', [['auto', def.id === 'drum' ? 'Auto' : 'Normal'], ['ccw', 'Flipped']], p.spin === 'ccw' ? 'ccw' : 'auto', spin => this.k.edit({ spin })), h('p', { className: 'mt-7 mb-0' }, def.flips));
    if (def.shape) kids.push(...sizeRows(p, (by, dim) => this.k.lengthen(by, dim))); else if (def.stretch) kids.push(h('div', { className: 'lab' }, `Length: ${p.n}`), h('div', { className: 'row' }, h('button', { className: 'btn', title: 'One stud shorter (Q)', disabled: p.n <= def.stretch.min, onclick: () => this.k.lengthen(-1) }, 'Shorter'), h('button', { className: 'btn', title: 'One stud longer (E)', disabled: p.n >= def.stretch.max, onclick: () => this.k.lengthen(1) }, 'Longer')));
    const sizes = sizesOf(def.id); if (sizes.length) kids.push(...pickRow('Size (Q and E)', sizes.map((id): [string, string] => [id, isNozzle(id) ? { smallnozzle: 'Small', nozzle: 'Usual', bignozzle: 'Big' }[id] ?? 'Huge' : PARTS[id].wheel ? WHEEL_SIZES.find(s => s.id === (PARTS[id].of ?? id))!.size : `${toothed(id)}T`]), p.id, id => { if (id !== p.id) this.k.size(id); })); if (def.wheel) kids.push(...tyreRow(p.id, id => this.k.size(id)));
    if (def.paint) kids.push(h('div', { className: 'lab' }, 'Pick a colour below to repaint it.'));
    kids.push(...(def.layer === 'link' ? [] : [turnPad((t, back) => this.k.turn(t, back))]), h('div', { className: 'row mt-8' }, ...(def.layer === 'link' ? [] : [h('button', { className: 'btn', title: 'Pick it up (G)', onclick: () => this.k.carry(true) }, 'Move'), h('button', { className: 'btn', title: 'Take another one like it (F)', onclick: () => this.k.carry(false) }, 'Copy')]), h('button', { className: 'btn', title: 'Take it off (X)', onclick: () => this.k.remove() }, 'Remove')));
    // An engine, a gearbox or a differential has much to say: its figures go on the left and its settings on the right, so that the tray below stays free.
    const all = kids.filter((k): k is Node => !!k), cut = def.engine || def.box || def.id === 'track' || isGun(def.id) || inRocket(def.id) && def.id !== 'nosecone' || def.wheel || swaps.length ? all.findIndex(k => (k as HTMLElement).className === 'lab') : 0; this.side.classList.toggle('wide', !!cut); this.side.replaceChildren(...(cut ? [h('div', {}, ...all.slice(0, cut)), h('div', {}, ...all.slice(cut))] : all));
  }
  hover(text: string | null, x = 0, y = 0, bad = false) {
    this.tip.hidden = !text; if (!text) return;
    if (this.tip.textContent !== text) this.tip.textContent = text;
    this.tip.className = `${TIP}${bad ? ' bad' : ''}`; this.tip.style.left = `${Math.min(x, innerWidth - 280)}px`; this.tip.style.top = `${y}px`;
  }
  notes(text: string | null, more: number) { this.note.hidden = !text; if (text) this.note.textContent = text + (more > 0 ? ` (and ${more} more)` : ''); if (text && innerWidth > 760) this.root.style.setProperty('--under', `${Math.max(134, this.note.offsetTop + this.note.offsetHeight + 11)}px`); }
  /** An empty bench offers a first move. */
  empty(on: boolean) { this.start.hidden = !on; }
  toast(text: string, small = '', time = 2600, more: HTMLElement | null = null) {
    const left = this.heldTill - performance.now(); clearTimeout(this.later); if (left > 0 && !more) { this.later = window.setTimeout(() => this.toast(text, small, time), left); return; } if (more) this.heldTill = performance.now() + 6000; // what broke stays long enough to be read, and the last thing said meanwhile comes after it
    this.toastEl.replaceChildren(text, ...(small ? [h('small', { className: 'block text-base font-medium' }, small)] : []), ...(more ? [more] : [])); this.toastEl.hidden = false; this.toastEl.style.opacity = '1';
    clearTimeout(this.toastTimer); this.toastTimer = window.setTimeout(() => { this.toastEl.style.opacity = '0'; this.toastTimer = window.setTimeout(() => { this.toastEl.hidden = true; }, 320); }, time);
  }
  /** Nothing needs to stay any longer. */
  hush() { this.heldTill = 0; clearTimeout(this.later); }
  /** A camera flash. */
  flash() { const f = h('div', { className: 'pointer-events-none inset-0 bg-white opacity-70 transition-opacity duration-flash' }); this.root.append(f); requestAnimationFrame(() => { f.style.opacity = '0'; }); setTimeout(() => f.remove(), 500); }
  trayHeight() { return this.tray.hidden ? 0 : this.tray.offsetHeight; }
  get busy() { return !!this.veil; }
  close() { this.veil?.remove(); this.veil = null; }
  modal(title: string, ...kids: Child[]) {
    this.close();
    const box = h('div', { className: 'sheet modal max-h-[calc(100vh-32px)] w-[min(660px,100%)] overflow-auto px-20 pt-18 pb-20', role: 'dialog', 'aria-label': title }, h('header', { className: 'flex items-start justify-between gap-12' }, h('h2', {}, title), h('button', { className: 'btn', onclick: () => this.close() }, 'Close')), ...kids);
    this.veil = h('div', { className: 'veil inset-0 grid place-items-center bg-ink/38 p-16', onpointerdown: (e: PointerEvent) => { if (e.target === this.veil) this.close(); } }, box);
    this.root.append(this.veil); box.querySelector('button')?.focus();
  }
  garage() {
    const saves = Object.entries(this.k.saves()), code = h('textarea', { className: 'field h-74 w-full px-9 py-7 text-sm', 'aria-label': 'Machine code', placeholder: 'Paste a machine code here', onkeydown: (e: KeyboardEvent) => { if (e.key !== 'Escape') e.stopPropagation(); } });
    const act = (label: string, f: () => void) => h('button', { className: 'btn', onclick: f }, label);
    const wanted: { img: HTMLImageElement; json: string }[] = [], picture = (json: string) => { const img = h('img', { alt: '' }); wanted.push({ img, json }); return img; };
    const show = (e: { name: string; blurb: string; json: () => string }) => { const json = e.json(); return h('div', { className: 'card' }, h('button', { className: 'open', title: `Put the ${e.name} on the bench`, onclick: () => { this.close(); this.k.open(json); } }, picture(json), h('b', {}, e.name), h('span', {}, e.blurb)), h('button', { className: 'btn', title: 'Build it yourself from an empty bench, one step at a time', onclick: () => { this.close(); this.k.follow(e.name, json); } }, 'Build it step by step')); };
    const drop = (n: string) => { let sure = false; const b = h('button', { className: 'btn', onclick: () => { if (sure) { this.k.removeSave(n); this.garage(); } else { sure = true; b.textContent = 'Really delete?'; } }, onblur: () => { sure = false; b.textContent = 'Delete'; } }, 'Delete'); return b; };
    const row = h('div', { className: 'row' }), saveRow = () => row.replaceChildren(act('Save this machine', () => { if (this.k.save()) { this.garage(); return; }
        let n = 2; const base = this.name.value.replace(/ \d+$/, ''); while (this.k.saves()[`${base} ${n}`]) n++;
        row.replaceChildren(h('span', { className: 'mr-4 self-center font-semibold' }, `There is already a “${this.name.value}”.`), act('Replace it', () => { this.k.save(this.name.value); this.garage(); }), act(`Save as “${base} ${n}”`, () => { this.k.save(`${base} ${n}`); this.garage(); }), act('Cancel', saveRow));
      }), act('Clear the bench', () => { this.close(); this.k.clear(); }), act('Share', () => { share.open = true; share.scrollIntoView({ block: 'nearest' }); }));
    saveRow();
    const share = h('details', { className: 'mt-10 not-open:hidden' }, h('summary', { className: 'mb-5 font-bold' }, 'Share a machine as text'), code, h('div', { className: 'row mt-6' },
        act('Copy code for this machine', () => { code.value = this.k.share(); code.select(); navigator.clipboard?.writeText(code.value).then(() => this.toast('Code copied'), () => this.toast('Select the code and copy it')); }),
        act('Load pasted code', () => { if (code.value.trim()) this.k.unshare(code.value.trim()); })));
    this.modal('Garage', row, share, h('h3', {}, 'Your machines'), saves.length ? h('div', { className: 'grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-8' }, ...saves.map(([n, j]) => h('div', { className: 'card' }, h('button', { className: 'open', onclick: () => { this.close(); this.k.open(j); } }, picture(j), h('b', {}, n)), drop(n)))) : h('p', {}, 'Nothing saved yet. The bench itself is always remembered.'),
      h('h3', {}, 'Showpieces: see what the parts can do'), h('div', { className: 'grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-8' }, ...SHOW.map(show)),
      h('h3', {}, 'Built by players'), h('div', { className: 'grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-8' }, ...PLAYERS.map(show)),
      h('h3', {}, 'Examples to drive and take apart'), h('div', { className: 'grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-8' }, ...STARTERS.map(show)));
    portraits(wanted);
  }
  /** A setting that is on or off. The same one may stand in several places. */
  toggle(name: string, hint: string, on: () => boolean, set: (on: boolean) => void): HTMLButtonElement {
    const e = h('button', { className: 'switch', title: hint, role: 'switch', onclick: () => { set(!on()); e.blur(); document.querySelectorAll<HTMLElement>('.switch').forEach(s => s.dispatchEvent(new Event('look'))); } }, h('span', {}, name), h('i', {})), look = () => e.setAttribute('aria-checked', String(on()));
    e.addEventListener('look', look); look(); return e;
  }
  help() {
    const rows: [string, string][] = [['Click', 'Place a part. Drag to stretch beams, axles and body pieces'], ['Right-click', 'Remove the part under the cursor (or press X)'], ['Drag', 'Look around: right-drag anywhere, or left-drag on empty space. Keep dragging up to look at the machine from below, through the deck'], ['Scroll', 'Zoom'], ['W A S D', 'Move the view on the bench'], ['Y  H', 'Raise or lower the view. Middle-drag, or Shift and right-drag, moves it any way. O looks closely at the part under the cursor or what you chose, and O again shows the whole machine'], ['R', 'Spin round the part in your hand, or the one under the cursor'], ['T', 'Tip it towards you'], ['V', 'Roll it to the right. The arrows round the part show the way. Shift with R, T or V goes back'], ['G  F', 'Move or copy the part under the cursor'], ['⌘A', 'Choose the whole machine, to raise, lower, slide, turn or copy it. On Windows, Ctrl A'], ['Shift', 'Choose several parts: click them, or drag a box round them. Once more leaves them out. Then G, F, X and the turning keys work on all of them'], ['U  J', 'Move up or down what you chose, or the whole machine. Shift with W A S D slides it'], ['Q  E', 'Make a beam, axle or panel shorter or longer, or a gear smaller or bigger, in your hand or under the cursor. They also swap a T-box, a Differential and a Locking differential for one another, one gearbox for another, or the Big E-motor and the Fast one, and everything stays fastened. While driving they change gear'], ['Shift Q  E', 'Make a body piece wider or narrower. With Alt instead of Shift, higher or lower. Q and E alone change its length'], ['1 to 9', 'Pick from the tray. Tab switches trays'], ['M', 'On the move: the map, the way home and the number of this world'], ['I', 'Show or hide the readouts: weight, balance point, engine power, and the speed and torque of any shaft you point at. Click one to pin it while driving'], ['L', 'Show or hide how hard every part is loaded while driving, from pale to dark red'], ['M  Z  N', 'Mirror, spin test, time of day'], ['Yellow line', 'The middle that Mirror copies across. Drag it by an arrow at either end, or press ⇆ next to Mirror to step it, turn it or centre it. What you built stays where it is'], ['Space', 'Take the machine out, or bring it back'], ['P', 'Save a picture'], ['C', 'Out in the meadow: pick up or let go with a magnet'], ['V  X  Z', 'Out in the meadow: join or open a clutch, lock a differential or a freewheel, or put a low range box into Low. Each part has its own key, which you can change'], ['Controller', 'Triggers drive, left stick steers, right stick looks around, D-pad works arms. A magnet, B handbrake, X set down upright, Y next errand. Bumpers shift, press a stick for the clutch, Start goes out and back']];
    this.modal('How it works', h('p', {}, 'New here? Open the Garage and choose “Build it step by step” on any machine.'), h('p', {}, 'Engines have a shaft at each end. Whatever touches a shaft end-to-end turns with it, and a steel collar shows where they are joined. Axles run through beam holes, gears and wheels thread onto axles, and gears mesh when their rims touch.'),
      h('p', {}, 'For a body, open the Body shapes tab. Drag a piece to the size you want. A slope or a corner that you put against the side of a slope takes its height and slant, so a nose or a roof closes neatly. Any slope or curve can be made of glass, for a windscreen or a canopy.'),
      h('p', {}, 'Gears that do not reach each other? Pick the chain, click one gear or shaft, then click the other. Both ends turn the same way. Click a gear to change its size, chained or not.'),
      h('p', {}, 'Wheels come in six sizes, and each takes five tyres: click a wheel to change them. Large ones climb more and sink less, but they are heavy and ask for low gears. Leave room beside a broad one, or it cannot steer far. Road tyres hold on roads, paddles in mud, balloons on sand and rock, and steel rolls for ever. None is good at everything.'),
      h('p', {}, 'For a tank, put wheels one behind the other, pick the track and click one of them: it goes round them all. Drag from one wheel to another for a shorter one. Raise the first and last wheel and it climbs better. Add, move or take away wheels and the track follows. To turn, A and D brake the track on one side, so put a differential between the two, or give each its own motor to turn on the spot.'),
      h('p', {}, 'Gears come in two families: 8T, 24T and 40T join each other, and so do 16T, 32T and 48T. A 16T with a 32T halves the speed. Between the families you need a chain.'),
      h('p', {}, 'To push something in a straight line, put a Rack on a Rack guide and a gear on its teeth. For steering, lay the rack across the car, join its ends to the wheels with links, and turn the gear with a Steering motor. The kit Rack steering has it all.'),
      h('p', {}, 'For a turret or a big crane, bolt a Slewing ring down by its underside, put a Worm screw at its rim with a motor on R and F, and build on its yellow top. Motors and guns up there answer to their own keys, and batteries reach them too. Shafts do not pass through the ring, so put the motor for something on top up there as well.'),
      h('p', {}, 'For a gun, put a Breech on the machine, pointing where it should shoot, and a Cannon barrel on its yellow ring. Enter fires. Click the Breech to choose the charge and the shell, and another key for a second gun. Aim with a Slewing ring, turntables, worm boxes and servos. Big charges kick hard: build heavy and low, or put the gun on a Recoil slide with a shock absorber behind it. A Release lets go of what it holds when you press X, for catapults and trailers. The signs beside the deck lead to the firing range, where K stands everything up again.'),
      h('p', {}, 'To build a drone, point three or more propellers up, each with a motor of its own, and add a Flight controller. R takes off, and it hovers by itself when you let go. W, S, A and D steer, Q and E fly sideways, F lands. Click it on the bench to see what it lifts and weighs. Dragonfly in the Garage shows how.'),
      h('p', {}, 'To fly it by hand like a real racing drone, press 4 for Acro. W and S move the throttle and it stays there, the mouse is the other stick, and A and D turn the nose. Nothing levels itself: that is what makes rolls, flips and loops possible. Angle on 2 levels itself and is the one to learn with, Horizon on 3 does both, and 1 is Hold again. 5 looks out from on board, 6 has the settings, and Esc frees the mouse. On a game controller the left stick is throttle and nose, the right one rolls and pitches, and the shoulder buttons change the way to fly and the view. If you crash on your back, hold W. Swift in the Garage is made for this.'),
      h('p', {}, 'To aim with the mouse, put a Gun sight on the gun or on its turret. While you drive, the gun follows where you look, with the motors you built, and a click fires. The cross is where you look and the ring is where the shell will land. Keys still turn a motor by hand while you hold them. Esc or Tab frees the mouse. Bullseye in the Garage shows how.'),
      h('p', {}, 'For fast fire, put on a Machine gun, which is ready as it is, or an Autocannon with a Light barrel, and hold Enter. A Heavy breech with a Heavy barrel hits hardest of all, and needs a very heavy machine.'),
      h('p', {}, 'For a rocket, look under Rockets. Put a Nozzle on the yellow line of the deck, drag a Fuel tank up from it, put a Nose cone on top and a Fin on each of the four sides at the bottom. Press Space, hold R, and up it goes. F closes the throttle again. It flies without fins too, but then it wobbles and leans over; with them it goes straight, and higher. The panel says how high it will go and how much it can carry. For more, take a Big nozzle and a Wide tank. All the nozzles on one piece share all the fuel on that piece. A Parachute under the nose opens by itself on the way down, or with V.'),
      h('p', {}, 'For a second stage, put another nozzle and another tank on top of the first tank. The new nozzle listens to T and G: press T when the first stage is empty, and its flame burns the old stage off. A Solid booster cannot be stopped once it is lit. A longer one pushes harder and burns a little longer, a thicker one pushes much harder. It lights whatever booster or nozzle sits on its front when it has burnt out. Hold it at the side with a Release on another key and you can drop it. Click a nozzle to let it swivel: then it keeps a rocket or a hovering platform upright.'),
      h('p', {}, 'The air ends at 10,000 studs. To stay up there a rocket has to go round the world, at about 320 studs a second along the ground. Climb until the highest point of your path is above the air, coast up to it, turn the nose level and burn until the lowest point is above the air too. Above 2,000 studs a slip shows your path and says what is missing. Fins do nothing up there: with a Flight controller, W, A, S and D turn the nose, and it stays where you leave it. One lap is 38,400 studs at any height. To come home, turn round and push backwards.'),
      h('p', {}, 'For a missile, put a Release on the machine and point its yellow face the way it should fly, about 40° up, for instance on a servo. Then, in one line on that yellow face: a Solid booster, a beam and a Warhead, with a Fin on each of the four sides right at the back. X lets go and lights it. Nozzles on a car simply make it go: put them on W.'),
      h('p', {}, 'For work, look under Wheels & motion. A Winch pulls a stuck machine out of the mud: U hooks its rope onto what you point at, or onto the nearest strong thing in front of it, R winds in, F lets out, and U lets go. Small trees come down when you pull too hard. A Winch drum does the same with the force of your engine, geared down as far as you like. A Piston pushes with T and pulls back with G, and stays where you leave it; next to a hinge it lifts an arm. A Grabber closes on what it touches with X. For a crane, tie a Rope, from the Joints tab, between a winch and the load.'),
      h('p', {}, 'To build underneath, press Move machine and then Up. If you put something lower than the bench, the machine makes room by itself.'),
      h('p', {}, 'To make suspension, put a wheel on an arm, the arm on a hinge, and a shock absorber between the arm and the frame. A servo at the end of the arm steers it. For more travel, hold the wheel with sloping links instead: two above and two below that meet at an upright beam, and a fifth to keep it straight or to steer it.'),
      h('p', {}, 'Links go on at any angle: click one hole, then another. With Ends on Fixed they never turn, so one bar holds two pieces as one; the next links you place keep the ends you chose last. Across a corner they make a frame stiff. A drive shaft joins two shafts that are not in line, such as an engine in the frame and a wheel on an arm.'),
      h('p', {}, 'A small gear driving a big one gives less speed and more torque. If a car will not climb, gear it down. If it is too slow, gear it up.'),
      h('p', {}, 'Power is torque times speed. Electric and steam engines pull hardest from standstill. Petrol engines need to rev, and a gearbox keeps them where they pull. More power weighs more, and tyres can only hold so much.'),
      h('p', {}, 'Electric motors need no gearbox and no reverse. A Hub motor goes straight on a beam or a steering hub, with the wheel on top of it. The Hub, Fast and Twin-rotor motors run on Battery packs, which go anywhere on the machine and never run flat. All packs feed all motors. With too few, a machine still pulls away hard, but has less power at speed. Click a motor or a pack to see how much there is.'),
      h('p', {}, 'A Freewheel lets engines of different kinds work together. Put one behind the slower motor, arrow away from it: it helps while it can keep up, and when the car goes faster it simply stays behind.'), h('p', {}, 'A gearbox pulls hard in a low gear and goes fast in a high one, in at the yellow end and out where the arrow points. Click one on the bench to see how fast each gear gets you and how much turning force it takes. Too weak a box strips its teeth. Several boxes follow Q and E together, and an automatic shifts by itself.'),
      h('p', {}, 'Parts give way when they carry too much: they creak and blink red first. Long arms bend, so hold them at both ends or put a fixed link across the corner. Small gears carry less than big ones. On the bench everything is whole again. You choose how much they take:'), this.choice?.(),
      this.company && h('p', {}, 'If you like company, let runaway robots roam the land. Nobody sits in them. They travel, race, haul and rest whether you look or not, and none ever comes near the meadow. Close to home they are small and harmless; the further out you go, the bigger and cleverer they get. Look for dust and smoke. The beads on a robot\'s antenna say how tough it is, from one to five. The map (M) remembers where you last saw or heard one. Watch its face: it frowns when it means you, and its eyes flash red before it shoots, so turn or brake then. Every kind has a strong side and a weak one, and most of them see a ram coming. Whoever has just jumped aside is dizzy for a moment, and that is your chance. Beat one and its number plate is yours. When your machine cannot go on, they leave you alone.'), this.company?.(),
      h('p', {}, 'Above some speed the air holds everything back, four times as hard at twice the speed. Slopes and curves at both ends let it slip past, the longer the better, and parts right behind others hide from it. The readouts (I) say whether the air or the gearing sets the top speed.'),
      h('p', {}, 'Wings lift once they move fast enough. Put flaps at the tail and the wingtips and they steer by themselves: R and F climb and dive, A and D bank. Let go to level out and glide down. Slow and nose-high, a wing stalls: drop the nose and gain speed. Long narrow wings glide furthest.'),
      h('div', { className: 'mt-10 mb-12 grid grid-cols-[1fr_1fr] gap-x-28 gap-y-4 max-desk:grid-cols-[1fr]' }, ...this.k.switches().map(([name, hint, on, set]) => h('div', {}, this.toggle(name, hint, on, set), h('small', { className: 'block leading-small' }, hint)))),
      h('dl', { className: 'grid grid-cols-[auto_1fr] items-center gap-x-14 gap-y-6' }, ...rows.flatMap(([k, w]) => [h('dt', { className: 'text-right whitespace-nowrap' }, h('kbd', {}, k)), h('dd', {}, w)])));
  }
  album() {
    const f = this.k.found(), ul = (l: { t: string; done: boolean; hint?: string }[]) => h('ul', { className: 'grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-x-16 gap-y-4' }, ...l.map(x => h('li', { className: `${CHECK}${x.done ? ' done' : ''}` }, x.t, x.hint && !x.done && h('small', { className: 'block leading-small font-medium text-muted' }, x.hint))));
    this.modal('Out in the meadow', f.idea && h('p', { className: 'rounded-btn border-2 border-ink bg-yellow px-12 py-7' }, h('b', {}, `Something to try: ${f.idea.name}`), ` ${f.idea.text}`), h('h3', {}, 'Errands for the neighbours'), ul(f.errands.map(c => ({ t: c.name, done: c.done }))), f.errands.some(c => c.done) && h('button', { className: 'btn mt-6', onclick: () => { this.close(); this.k.again(); } }, 'Do the errands again'), h('h3', {}, 'Golden cogs'), ul(f.cogs.map(c => ({ t: c.hint, done: c.done }))), h('h3', {}, 'Small feats'), ul(f.feats.map(c => ({ t: c.name, hint: c.hint, done: c.done }))), this.kinds && h('h3', {}, 'Runaway robots'), this.kinds && ul(this.kinds()), this.met?.(),
      f.orbits.length > 0 && h('h3', {}, 'Round the world'), f.orbits.length > 0 && h('ul', { className: 'mt-4' }, ...f.orbits.map(o => h('li', { className: 'rounded-tip px-9 py-3 odd:bg-paper' }, h('b', {}, o.name), ` ${o.text}`))),
      h('h3', {}, 'Laps of the lane'), h('p', {}, f.laps.some(l => l.mine) ? 'Each machine keeps its own best time, and a see-through duck drives your best lap again.' : 'Drive through the arch and all the way round. These machines have a time already:'),
      h('ol', { className: 'mt-4' }, ...f.laps.map(l => h('li', { className: `flex items-baseline gap-12 rounded-tip px-9 py-3 ${l.mine ? 'bg-paper font-semibold' : ''}` }, h('b', { className: 'min-w-58 text-right tabular-nums' }, clockText(l.time)), l.name, !l.mine && h('small', { className: 'text-muted' }, 'to beat')))));
  }
}
