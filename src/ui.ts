import type { Switch } from './switches.ts';
import type { Channel, Part, PartSpec, Spin } from './build.ts';
import { ALWAYS, KEY_NAMES, atHand, together } from './controls.ts';
import type { Hint } from './controls.ts';
import { BREAKS, CHAPTERS, ROBOTS, keyPage } from './manual.ts';
import { cap, caps, choice, fact, fold, h, hint, icon, key, lamp, latch, letGo, say, stat, toggle } from './panel.ts';
import type { Icon } from './panel.ts';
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

/** Buttons for turning on every axis, there and back, with the keys that do the same. */
export function turnPad(press: (turn: Turn, back: boolean) => void, can?: Record<Turn, boolean>, which: Turn[] = ['spin', 'tip', 'roll']) {
  const signs: Record<Turn, [Icon, Icon]> = { spin: ['there', 'back'], tip: ['down', 'up'], roll: ['right', 'left'] };
  const b = (t: typeof TURNS[number], back: boolean) => key('', `${back ? t.back : t.there} (${back ? 'Shift and ' : ''}${t.key})`, () => press(t.turn, back), { bare: true, icon: signs[t.turn][Number(back)], off: !!can && !can[t.turn], className: 'w-auto' });
  return h('div', { className: `turns ${which.length === 2 ? 'two' : ''}` }, ...TURNS.filter(t => which.includes(t.turn)).map(t => h('div', {}, h('span', { className: 'lab' }, cap(t.key), t.name), ...(t.turn === 'roll' ? [b(t, true), b(t, false)] : [b(t, false), b(t, true)]))));
}
/** A length with a key for less and one for more. */
const lengthRow = (name: string, now: number, less: [string, string, boolean], more: [string, string, boolean], go: (by: number) => void) => h('div', { className: 'setting flex items-center gap-4' }, h('span', { className: 'lab flex-1' }, name), key(less[0], less[1], () => go(-1), { off: less[2], icon: 'less', bare: true }), h('b', { className: 'val min-w-30 text-center text-sm' }, String(now)), key(more[0], more[1], () => go(1), { off: more[2], icon: 'more', bare: true }));
/** The sizes of a body piece with buttons to change them, and what it is made of. */
export function sizeRows(p: PartSpec, size: (by: number, dim: number) => void, made: [number, (t: number) => void] | false = false): HTMLElement[] {
  return [...dims(p.id).map(d => { const now = sizeOf(p)[d.dim]; return lengthRow(d.name, now, [d.less, `${d.less} (${d.keys}Q)`, now <= d.min], [d.more, `${d.more} (${d.keys}E)`, now >= d.max], by => size(by, d.dim)); }), ...(made ? tuneRow(p.id, ...made) : [])];
}
/** The same wheel with each of the tyres. */
export const tyreRow = (id: string, set: (id: string) => void) => [choice('Tyre', tyresOf(id).map(t => [t, TYRES[PARTS[t].wheel!.tyre].name, TYRES[PARTS[t].wheel!.tyre].says] as const), id, set)];
/** The setting of a part. Names that say two things at once become two settings, and delays stand close together. */
export function tuneRow(id: string, now: number, set: (t: number) => void): HTMLElement[] {
  const { label, names } = PARTS[id].tune!, both = names.length > 3 && names.every((n, i) => n.endsWith(i % 2 ? ', explosive' : ', solid'));
  if (both) return [choice('Charge', names.filter((_, i) => !(i % 2)).map((n, i) => [i, n.split(',')[0]] as const), now >> 1, c => set(c * 2 + (now & 1))), choice('Shell', [[0, 'Solid'], [1, 'Explosive']] as const, now & 1, s => set((now & ~1) + s))];
  if (names.some(n => n.endsWith(' s later'))) return [choice(`${label} after, in seconds`, names.map((n, i) => [i, n === 'At once' ? '0' : n.replace(' s later', ''), n] as const), now, set)];
  return [choice(label, names.map((n, i) => [i, n] as const), now, set)];
}
/** What a part is, in figures and in words. */
export function about(id: string): HTMLElement[] {
  const d = PARTS[id], k = kitOf(id), short = !d ? '' : d.engine ? inShort(id) : d.supply ? `Gives ${hp(d.supply)}   ${d.mass * KG} kg` : d.box ? boxInShort(id) : d.corner ? cornerInShort(id) : '';
  return [...(short ? [h('p', { className: 'mt-4 flex flex-wrap gap-x-12 gap-y-2 font-mono text-tiny leading-small font-semibold' }, ...short.split('   ').map(t => h('span', {}, t)))] : []), h('p', { className: 'says' }, k?.desc ?? d?.desc ?? '')];
}
export const CATS: [Category, string][] = [['frame', 'Frame'], ['body', 'Body shapes'], ['power', 'Engines'], ['electric', 'Electric'], ['drive', 'Shafts & gears'], ['joint', 'Joints'], ['motion', 'Wheels & motion'], ['gun', 'Guns'], ['rocket', 'Rockets'], ['kit', 'Kits']];
/** What a tray holds, in order. `also` are old parts to offer just now, first in the row. */
export const trayOf = (cat: Category, also: string[] = []): { id: string; name: string; desc: string }[] => (cat === 'kit' ? KITS : [...PART_LIST.filter(p => p.cat === cat && also.includes(p.id)), ...PART_LIST.filter(p => p.cat === cat && !p.old && !p.of), ...(cat === 'rocket' ? [PARTS.release] : [])]);
const CHANNELS: [Channel, string, string?][] = [['drive', 'W S'], ['a', 'R F'], ['b', 'T G'], ['c', 'Y H'], ['on', 'Always', 'Always on']];
const SPINS: [Spin, string][] = [['auto', 'Auto'], ['cw', 'One way'], ['ccw', 'Other way']];
const SHOW = EXAMPLES.filter(e => e.show), STARTERS = EXAMPLES.filter(e => !e.show);
const COLOR_NAMES = ['Red', 'Yellow', 'Green', 'Blue', 'Cream', 'Charcoal', 'Orange', 'Lilac'];
/** The keys under the tray: what can be done with what is in hand, or with what is pointed at. */
function trayKeys(tool: string | null): Hint[] {
  const def = tool ? PARTS[tool] : null; if (tool && kitOf(tool)) return [['R', 'turn'], ['Esc', 'put down']];
  return def ? [...(def.layer === 'link' ? [] : [['R T V', 'turn'] as Hint]), ...(def.shape ? dims(def.id).map((d): Hint => [`${d.keys.replace(/[^a-zA-Z]+/g, ' ').trim()} Q E`.trim(), d.name.toLowerCase()]) : def.stretch ? [['Q E', 'length'] as Hint] : sizesOf(def.id).length ? [['Q E', 'size'] as Hint] : swapsOf(def.id).length ? [['Q E', 'swap kind'] as Hint] : []), ['X', 'remove'], ['Esc', 'put down']] : [['G', 'move'], ['F', 'copy'], ['Q E', 'size'], ['X', 'remove'], ['Shift', 'choose several'], ['O', 'close-up']];
}

export interface Hooks {
  pickTool(id: string | null): void; category(c: Category): void; color(c: number): void; mirror(): void; test(): void; undo(): void; redo(): void;
  whole(): void; drive(): void; rename(n: string): void; edit(change: Partial<Pick<Part, 'color' | 'channel' | 'spin' | 'tune' | 'auto'>>): void; turn(turn: Turn, back: boolean): void; remove(): void; carry(move: boolean): void; lengthen(by: number, dim?: number): void; size(id: string): void; focusNote(): void;
  clear(): void; save(as?: string): boolean; open(json: string): void; removeSave(name: string): void; saves(): Record<string, string>; share(): string; unshare(code: string): void;
  sound(): boolean; dusk(): void; found(): { cogs: { hint: string; done: boolean }[]; feats: { name: string; hint: string; done: boolean }[]; laps: { name: string; time: number; mine: boolean }[]; orbits: { name: string; text: string }[]; idea: { name: string; text: string } | null; errands: { name: string; done: boolean }[] }; again(): void; switches(): Switch[]; follow(name: string, json: string): void;
}

/** A page over the game: how wide it may be, and what stands beside its name. */
interface Page { wide?: number; head?: Child[] } type Child = Node | string | null | undefined | false;
export class UI {
  root = h('div', { className: 'hud' });
  private k: Hooks; private thumbs: Record<string, string>; private veil: HTMLElement | null = null; private toastTimer = 0; private later = 0; private heldTill = 0;
  /** Slips and cards stand here, under the keys: on the left what to do, on the right what it is. */ readonly sideA = h('div', { className: 'side-a' }); readonly sideB = h('div', { className: 'side-b' });
  // the bench
  private bin = h('div', { className: 'bin' }); private tabs = h('div', { className: 'tabs', role: 'tablist', 'aria-label': 'Parts' }); private sw = h('div', { className: 'flex items-center gap-7', role: 'group', 'aria-label': 'Colour' }); private bench_ = h('div', { className: 'flex flex-1 flex-wrap items-center justify-center gap-x-16 gap-y-3 max-desk:hidden' }); private tray: HTMLElement; private top: HTMLElement; private side = h('div', { className: 'plate panel side scroll max-h-full max-desk:max-h-[42vh]', hidden: true });
  private before = key('Earlier parts', '', () => this.along(-1), { bare: true, icon: 'left', className: 'more-parts before' }); private after = key('More parts', '', () => this.along(1), { bare: true, icon: 'right', className: 'more-parts after' });
  private name: HTMLInputElement; private mirrorBtn: HTMLButtonElement; private testBtn: HTMLButtonElement; private allBtn: HTMLButtonElement; private undoBtn: HTMLButtonElement; private redoBtn: HTMLButtonElement; private note = h('button', { className: 'plate note relative max-w-[min(420px,100vw-24px)] overflow-hidden py-8 pr-12 pl-20 text-left text-sm leading-small font-semibold hover:bg-key', hidden: true }); private start = h('div', { className: 'plate top-[28%] left-1/2 w-340 max-w-[calc(100vw-24px)] -translate-x-1/2 px-16 pt-13 pb-15', hidden: true });
  /** next to Mirror, for the button that moves its line */ readonly lineAt = h('span', { className: 'contents' }); /** for the map */ readonly mapAt = h('span', { className: 'contents' }); /** beside the sound key, for the volumes */ readonly soundAt = h('span', { className: 'contents' }); /** for the readouts */ readonly readAt = h('span', { className: 'contents' });
  /** where the choice of breaking stands: at the bench, while driving, and in the handbook */ readonly benchAt = h('span', { className: 'contents' }); readonly outAt = h('span', { className: 'contents', hidden: true }); choice: (() => HTMLElement) | null = null; /** the choice whether robots are about */ company: (() => HTMLElement) | null = null; /** kinds of robots, and which were beaten */ kinds: (() => { t: string; done: boolean; hint: string }[]) | null = null; /** pictures of those that nobody designed */ met: (() => HTMLElement | null) | null = null;
  // everywhere
  private tip = h('div', { className: 'tip', hidden: true }); private toastEl = h('div', { className: 'screen toast', hidden: true, role: 'status' }); private goBtn = h('button', { type: 'button', className: 'btn main m-0 min-h-43 shrink-0 px-18 text-lg font-bold whitespace-nowrap max-desk:px-12' }); private soundBtn: HTMLButtonElement;
  // out of doors
  private speed = h('b', { className: 'speed' }, '0'); private gears = h('div', { className: 'flex items-center gap-1' }); private dash: HTMLElement; private finds: HTMLButtonElement; private cogs = h('b', { className: 'val' }); private jobs = h('b', { className: 'val' }); private lap = h('div', { className: 'screen lap top-12 left-1/2 flex -translate-x-1/2 items-baseline gap-12 px-16 pt-7 pb-8 text-sm max-desk:top-62', hidden: true });
  /** rows over the speed, for what a machine has on board */ readonly stack = h('div', { className: 'stack' }); /** the way home */ readonly nav = h('div', { className: 'plate strip flex-wrap justify-self-start' });
  private keys: HTMLElement; private list = h('div', { className: 'list' }); private more: HTMLButtonElement; private controls: Hint[] = []; private all = false;

  constructor(host: HTMLElement, hooks: Hooks, thumbs: Record<string, string>, sound: boolean) {
    this.k = hooks; this.thumbs = thumbs; const gap = () => h('hr');
    this.name = h('input', { className: 'field name w-150 max-[1200px]:w-116', maxLength: 40, 'aria-label': 'Machine name', onchange: () => hooks.rename(this.name.value), onkeydown: (e: KeyboardEvent) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') this.name.blur(); } });
    this.mirrorBtn = key('Mirror', 'Build both sides at once (M). The yellow line on the bench is the middle, and you can drag it', hooks.mirror, { latch: true }); this.testBtn = key('Spin test', 'Turn the engines slowly on the bench (Z)', hooks.test, { latch: true });
    this.allBtn = key('Move machine', 'Raise, lower, slide, turn or copy the whole machine (⌘A)', hooks.whole); this.undoBtn = key('Undo', 'Undo (⌘Z)', hooks.undo, { bare: true, icon: 'undo' }); this.redoBtn = key('Redo', 'Redo (⇧⌘Z)', hooks.redo, { bare: true, icon: 'redo' });
    this.top = h('div', { className: 'plate strip top' }, this.name, key('Garage', 'Examples, saved machines and sharing', () => this.garage()), key('Goals', 'What there is to do in the meadow', () => this.album()), this.mapAt, gap(), this.allBtn, this.mirrorBtn, this.lineAt, this.testBtn, gap(), this.undoBtn, this.redoBtn);
    this.goBtn.onclick = e => { letGo(e); hooks.drive(); }; const ear = (on: boolean) => { this.soundBtn.replaceChildren(icon(on ? 'sound' : 'mute')); this.soundBtn.title = on ? 'Sound is on' : 'Sound is off'; this.soundBtn.setAttribute('aria-label', 'Sound'); this.soundBtn.setAttribute('aria-pressed', String(on)); };
    this.soundBtn = key('Sound', '', () => ear(hooks.sound()), { bare: true, icon: 'sound' }); ear(sound);
    const go = h('div', { className: 'go' }, h('div', { className: 'plate strip' }, key('Handbook', 'How to play (?)', () => this.help(), { bare: true, icon: 'help' }), key('Time of day', 'Afternoon or dusk (N)', hooks.dusk, { bare: true, icon: 'moon' }), this.soundBtn, this.soundAt, gap(), this.outAt, this.readAt), this.goBtn);
    PALETTE.forEach((c, i) => this.sw.append(h('button', { type: 'button', className: 'swatch', title: COLOR_NAMES[i], 'aria-label': COLOR_NAMES[i], onclick: (e: Event) => { letGo(e); hooks.color(i); }, style: `background:${c}` })));
    this.tray = h('div', { className: 'plate tray' }, this.tabs, h('div', { className: 'relative' }, this.bin, this.before, this.after), h('div', { className: 'foot' }, this.sw, this.bench_, this.benchAt));
    this.finds = h('button', { type: 'button', className: 'btn', onclick: (e: Event) => { letGo(e); this.album(); } }, icon('cog', 17), this.cogs, icon('box', 17), this.jobs); this.nav.append(this.finds);
    this.more = key('All keys', 'Everything this machine can do (?)', () => this.allKeys(), { cap: '?', className: 'min-h-26 px-8 text-xs' }); this.keys = h('div', { className: 'plate keys px-10 pt-8 pb-7' }, this.list, this.more);
    this.stack.append(h('div', { className: 'screen flex items-center gap-10 px-16 pt-8 pb-9 whitespace-nowrap' }, this.speed, h('span', { className: 'text-xs text-label' }, SPEED.name), this.gears)); this.dash = h('div', { className: 'dash', hidden: true }, this.nav, this.stack, this.keys);
    this.bin.addEventListener('scroll', () => this.edges(), { passive: true }); this.bin.addEventListener('wheel', e => { if (!e.deltaX && this.bin.scrollWidth > this.bin.clientWidth) { this.bin.scrollLeft += e.deltaY; e.preventDefault(); } }); addEventListener('resize', () => this.edges());
    this.note.onclick = e => { letGo(e); hooks.focusNote(); };
    this.sideA.append(this.note); this.sideB.append(this.side); this.root.append(this.top, go, this.sideA, this.sideB, this.tray, this.dash, this.lap, this.start, this.toastEl, this.tip);
    this.start.append(h('h2', {}, 'An empty bench'), h('p', { className: 'mt-6 mb-12' }, 'Pick any part below and click the bench. The yellow arrow on the deck points forwards. Or start from:'), h('div', { className: 'row' }, key('A car frame', '', () => hooks.pickTool('kit-frame')), key('Step by step', '', () => hooks.follow(EXAMPLES[0].name, EXAMPLES[0].json())), key('The Garage', '', () => this.garage())));
    host.append(this.root);
  }

  // ---- the bench -------------------------------------------------------------------------------------
  tools(cat: Category, tool: string | null, color: number, also: string[] = []) {
    this.tabs.replaceChildren(...CATS.map(([c, l]) => h('button', { type: 'button', className: `tab ${c === cat ? 'on' : ''}`, role: 'tab', 'aria-selected': String(c === cat), onclick: (e: Event) => { letGo(e); this.k.category(c); } }, l))); [...this.sw.children].forEach((e, i) => latch(e as HTMLElement, i === color));
    const at = this.bin.dataset.cat === cat ? this.bin.scrollLeft : 0, mine = (id: string) => id === tool || !!tool && PARTS[tool]?.of === id; this.bin.dataset.cat = cat;
    this.bin.replaceChildren(...trayOf(cat, also).map((p, i) => h('button', { type: 'button', className: `part ${mine(p.id) ? 'on' : ''}`, title: p.desc, 'aria-pressed': String(mine(p.id)), onclick: (e: Event) => { letGo(e); this.k.pickTool(mine(p.id) ? null : p.id); } },
      i < 9 && h('span', { className: 'no' }, String(i + 1)), h('img', { src: this.thumbs[p.id], alt: '' }), h('span', { className: 'word' }, p.name.replace('E-m', 'E\u2060-\u2060m'), PARTS[p.id]?.engine ? h('small', {}, `${figures(p.id).hp} hp`) : !!PARTS[p.id]?.supply && h('small', {}, `gives ${hp(PARTS[p.id].supply!)}`))))); this.bin.scrollLeft = at; this.edges();
    this.bench_.replaceChildren(...trayKeys(tool).map(([k, what]) => hint([k], what)));
  }
  /** Keys at the ends of a row that is longer than the tray. */
  private edges() { const { bin } = this; this.before.hidden = bin.scrollLeft < 4; this.after.hidden = bin.scrollLeft + bin.clientWidth > bin.scrollWidth - 4; }
  private along(way: number) { this.bin.scrollBy({ left: way * this.bin.clientWidth * 0.7, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
  bench(name: string, mirror: boolean, test: boolean, canUndo = false, canRedo = false) {
    this.undoBtn.disabled = !canUndo; this.redoBtn.disabled = !canRedo; if (document.activeElement !== this.name) this.name.value = name; latch(this.mirrorBtn, mirror); latch(this.testBtn, test);
  }
  /** A panel in the place of the one about a single part. */
  panel(kids: Node[]) { this.side.hidden = false; this.side.replaceChildren(...kids); this.side.scrollTop = 0; }
  whole(on: boolean) { latch(this.allBtn, on); }
  /** The part that was clicked: first what can be set and done, then its figures, and last what it is. */
  select(p: Part | null, stats: { big: string; small: string }[], card: HTMLElement | null = null) {
    this.side.hidden = !p; if (!p) { delete this.side.dataset.of; return; }
    const def = defOf(p), { k } = this, kids: Child[] = [h('h2', {}, def.name)], pick = <T extends string>(label: string, list: readonly (readonly [T, string, string?])[], now: T, set: (v: T) => void) => { kids.push(choice(label, list, now, set)); }, tell = (t: string) => { kids.push(h('p', { className: 'says mt-5 text-label' }, t)); };
    const swaps = swapsOf(def.id); if (swaps.length) pick('Swap for (Q and E)', swaps.map((id): [string, string] => [id, id === 'lockdiff' ? 'Locking' : PARTS[id].name.replace(/ gearbox| E-motor/, '')]), p.id, id => k.size(id));
    const kin = kinOf(def.id); if (kin.length) pick('Swap for', kin.map((id): [string, string] => [id, PARTS[id].name]), p.id, id => k.size(id));
    if (def.engine) { pick('Keys', CHANNELS, p.channel, channel => k.edit({ channel })); pick('Turns', SPINS, p.spin, spin => k.edit({ spin })); }
    if (def.channels) pick(def.clutch || def.box ? 'Key' : 'Keys', def.channels.map((c): [Channel, string, string?] => c === 'on' ? [c, 'Always', KEY_NAMES[c]] : [c, KEY_NAMES[c].replace(' /', '')]), p.channel, channel => k.edit({ channel }));
    if (def.prop) { const t = p.tune ?? 0; pick('Blades', [['0', 'Normal'], ['1', 'Mirrored']], String(t & 1), v => k.edit({ tune: (t & ~1) + +v })); pick('Pitch', [['6', 'Hover'], ['2', 'Climb'], ['0', 'Normal'], ['4', 'Speed']], String(t & ~1), v => k.edit({ tune: +v + (t & 1) })); }
    else if (def.tune) kids.push(...tuneRow(def.id, p.tune ?? 0, tune => k.edit({ tune })));
    if (isNozzle(def.id)) { pick('Lights', LIGHTS_UP.map((n, i): [string, string] => [String(i), n]), String(p.auto ?? 0), t => k.edit({ auto: +t || undefined })); if (p.auto) tell('Once all below it is empty. A Release lets go first. Its key still works too.'); }
    if (def.joint === 'servo' || def.helm) { pick<Spin>('Direction', [['auto', 'Auto'], ['ccw', 'Flipped']], p.spin === 'ccw' ? 'ccw' : 'auto', spin => k.edit({ spin })); tell('Auto works out which way is left, or up.'); }
    if (def.flips) { pick<Spin>('Direction', [['auto', def.id === 'drum' ? 'Auto' : 'Normal'], ['ccw', 'Flipped']], p.spin === 'ccw' ? 'ccw' : 'auto', spin => k.edit({ spin })); tell(def.flips); }
    if (def.shape) kids.push(...sizeRows(p, (by, dim) => k.lengthen(by, dim))); else if (def.stretch) kids.push(lengthRow('Length', p.n, ['Shorter', 'One stud shorter (Q)', p.n <= def.stretch.min], ['Longer', 'One stud longer (E)', p.n >= def.stretch.max], by => k.lengthen(by)));
    const sizes = sizesOf(def.id); if (sizes.length) pick('Size (Q and E)', sizes.map((id): [string, string] => [id, isNozzle(id) ? { smallnozzle: 'Small', nozzle: 'Usual', bignozzle: 'Big' }[id] ?? 'Huge' : PARTS[id].wheel ? WHEEL_SIZES.find(s => s.id === (PARTS[id].of ?? id))!.size : `${toothed(id)}T`]), p.id, id => k.size(id)); if (def.wheel) kids.push(...tyreRow(p.id, id => k.size(id)));
    const link = def.layer === 'link'; if (!link) kids.push(turnPad((t, back) => k.turn(t, back)));
    kids.push(h('div', { className: 'row mt-9' }, ...(link ? [] : [key('Move', 'Pick it up (G)', () => k.carry(true)), key('Copy', 'Take another one like it (F)', () => k.carry(false))]), key('Remove', 'Take it off (X)', () => k.remove(), { danger: true })));
    const figures_ = [def.engine && engineCard(def.id, p.tune !== 1), card, ...stats.map(s => stat(s.big, s.small))].filter(Boolean) as HTMLElement[];
    kids.push(...figures_, fold(figures_.length ? 'about' : 'plain', 'What it is', !figures_.length, h('p', { className: 'says' }, def.desc), def.paint && h('p', { className: 'says mt-5' }, 'Pick a colour below to repaint it.')));
    const at = this.side.dataset.of === String(p.uid) ? this.side.scrollTop : 0; this.side.dataset.of = String(p.uid); this.side.replaceChildren(...kids.filter((x): x is Node => !!x)); this.side.scrollTop = at;
  }
  hover(text: string | null, x = 0, y = 0, bad = false) {
    this.tip.hidden = !text; if (!text) return; say(this.tip, text); this.tip.classList.toggle('bad', bad); this.tip.style.left = `${Math.min(x, innerWidth - 300)}px`; this.tip.style.top = `${y}px`;
  }
  /** What the machine on the bench lacks. A click shows where. */
  notes(text: string | null, more: number) { this.note.hidden = !text; if (text) this.note.replaceChildren(h('i', { className: 'hazard absolute inset-y-0 left-0 w-9' }), text + (more > 0 ? ` (and ${more} more)` : '')); }
  /** An empty bench offers a first move. */
  empty(on: boolean) { this.start.hidden = !on; }
  trayHeight() { return this.tray.hidden ? 0 : this.tray.offsetHeight; }

  // ---- out of doors -----------------------------------------------------------------------------------
  mode(driving: boolean, empty: boolean, controls: Hint[]) {
    this.root.classList.toggle('driving', driving); this.tray.hidden = this.top.hidden = driving; this.dash.hidden = this.outAt.hidden = !driving; this.outAt.style.display = driving ? '' : 'none';
    this.lap.hidden = true; if (driving) this.start.hidden = this.side.hidden = this.tip.hidden = this.note.hidden = true; else { this.all = false; }
    const word = driving ? 'Back to bench' : 'Take it out'; if (this.goBtn.dataset.t !== word) { this.goBtn.dataset.t = word; this.goBtn.replaceChildren(word, cap('Space', 'max-desk:hidden')); } this.goBtn.disabled = empty; this.controls = controls; if (driving) this.legend();
  }
  /** The keys of this machine: the few that matter, or all of them. */
  private legend() {
    const few = atHand(this.controls), list = this.all ? [...together(this.controls), ...ALWAYS.map(([k, what]) => ({ keys: [k], what }))] : few, sig = JSON.stringify(list); this.keys.classList.toggle('all', this.all); this.dash.classList.toggle('asked', this.all); this.more.setAttribute('aria-expanded', String(this.all));
    if (this.list.dataset.k === sig) return; this.list.dataset.k = sig; this.list.replaceChildren(...list.map(({ keys, what }) => hint(keys, what))); this.more.querySelector('.word')!.textContent = this.all ? 'Fewer keys' : 'All keys';
  }
  allKeys() { this.all = !this.all; this.legend(); }
  drive(speed: number, gear: Shown | null, found: [number, number], done: [number, number]) {
    say(this.speed, String(Math.round(speed * SPEED.each)));
    const sig = gear ? `${gear.names}|${gear.on}|${gear.low}|${gear.self}` : '', chip = (t: string, on: boolean) => h('b', { className: `gear ${on ? 'on' : ''}` }, t);
    if (this.gears.dataset.g !== sig) { this.gears.dataset.g = sig; this.gears.hidden = !gear; if (gear) { this.gears.title = gear.says; const many = gear.names.length > 0; this.gears.replaceChildren(h('span', { className: 'mx-4 h-24 w-1 bg-hair' }), ...(gear.self ? [h('span', { className: 'mr-4 text-xs text-label' }, 'Auto')] : []), ...(many ? [cap('Q', 'mr-4')] : []), ...gear.names.map((g, i) => chip(g, i === gear.on)), ...(many ? [cap('E', 'ml-4')] : []), ...(gear.low === null ? [] : [h('span', { className: 'w-6' }), chip('Low', gear.low)])); } }
    say(this.cogs, found.join('/')); say(this.jobs, done.join('/')); const t = `What you have found. Golden cogs: ${found.join(' of ')}. Errands: ${done.join(' of ')}`; if (this.finds.title !== t) { this.finds.title = t; this.finds.setAttribute('aria-label', t); }
  }
  /** The lap clock; hidden while no lap is being driven. */
  clock(time: number | null, best: number | null) {
    this.lap.hidden = time === null; if (time === null) return; const t = `${clockText(time)}|${best}`; if (this.lap.dataset.t === t) return;
    this.lap.dataset.t = t; if (!this.lap.firstChild) this.lap.append(h('b', { className: 'min-w-84 text-right font-mono text-clock leading-none font-semibold tabular-nums' }), h('span', {})); say(this.lap.firstChild as HTMLElement, clockText(time)); say(this.lap.lastChild as HTMLElement, best === null ? 'first lap' : `best ${clockText(best)}`);
  }

  // ---- what is said ------------------------------------------------------------------------------------
  toast(text: string, small = '', time = 2600, more: HTMLElement | null = null) {
    const left = this.heldTill - performance.now(); clearTimeout(this.later); if (left > 0 && !more) { this.later = window.setTimeout(() => this.toast(text, small, time), left); return; } if (more) this.heldTill = performance.now() + 6000; // what broke stays long enough to be read, and the last thing said meanwhile comes after it
    const e = this.toastEl, light = lamp(true); if (more) light.className = 'lamp bad'; e.classList.toggle('broke', !!more); e.replaceChildren(...(more ? [h('i', { className: 'hazard' })] : []), light, h('b', {}, text), ...(small ? [h('small', {}, small)] : []), ...(more ? [h('div', { className: 'ask pointer-events-auto' }, h('p', { className: 'lab mb-4' }, 'How much should parts take?'), more)] : [])); e.hidden = false; e.style.opacity = '1';
    clearTimeout(this.toastTimer); this.toastTimer = window.setTimeout(() => { e.style.opacity = '0'; this.toastTimer = window.setTimeout(() => { e.hidden = true; }, 200); }, time);
  }
  /** Nothing needs to stay any longer. */
  hush() { this.heldTill = 0; clearTimeout(this.later); }
  /** A camera flash. */
  flash() { const f = h('div', { className: 'pointer-events-none inset-0 bg-white opacity-70 transition-opacity duration-flash' }); this.root.append(f); requestAnimationFrame(() => { f.style.opacity = '0'; }); setTimeout(() => f.remove(), 500); }

  // ---- pages over the game -------------------------------------------------------------------------------
  get busy() { return !!this.veil; }
  close() { this.veil?.remove(); this.veil = null; }
  modal(title: string, { wide = 680, head = [] }: Page, ...kids: Child[]) {
    this.close(); const shut = key('Close', 'Close (Esc)', () => this.close(), { bare: true, icon: 'close' }), body = h('div', { className: 'body scroll' }, ...kids), box = h('div', { className: 'plate page', role: 'dialog', 'aria-modal': 'true', 'aria-label': title, style: `max-width:${wide}px` }, h('header', {}, h('h2', { className: 'whitespace-nowrap' }, title), ...head, h('i', { className: 'grille max-desk:hidden' }), h('span', { className: 'ml-auto' }, shut)), body);
    this.veil = h('div', { className: 'veil', onpointerdown: (e: PointerEvent) => { if (e.target === this.veil) this.close(); }, onkeydown: (e: KeyboardEvent) => { // Tab stays on the page
      if (e.key !== 'Tab') return; const all = [...box.querySelectorAll<HTMLElement>('button, input, textarea, summary')].filter(x => x.offsetParent && !(x as HTMLButtonElement).disabled), last = all.at(-1); if (e.shiftKey && document.activeElement === all[0]) { e.preventDefault(); last?.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); all[0]?.focus(); } } }, box);
    this.root.append(this.veil); shut.focus(); return body;
  }
  garage() {
    const saves = Object.entries(this.k.saves()), code = h('textarea', { className: 'field block h-70 w-full resize-none py-7 font-mono text-xs', 'aria-label': 'Machine code', placeholder: 'Paste a machine code here', onkeydown: (e: KeyboardEvent) => { if (e.key !== 'Escape') e.stopPropagation(); } });
    const wanted: { img: HTMLImageElement; json: string }[] = [], picture = (json: string) => { const img = h('img', { alt: '' }); wanted.push({ img, json }); return img; };
    const show = (e: { name: string; blurb: string; json: () => string }) => { const json = e.json(); return h('div', { className: 'card' }, h('button', { type: 'button', className: 'open', title: `Put the ${e.name} on the bench`, onclick: () => { this.close(); this.k.open(json); } }, picture(json), h('b', {}, e.name), h('span', {}, e.blurb)), h('button', { type: 'button', className: 'btn', title: 'Build it yourself from an empty bench, one step at a time', onclick: () => { this.close(); this.k.follow(e.name, json); } }, 'Build it step by step')); };
    const drop = (n: string) => { let sure = false; const look = () => { b.textContent = sure ? 'Really delete?' : 'Delete'; b.classList.toggle('sure', sure); }, b = h('button', { type: 'button', className: 'btn', onclick: () => { if (sure) { this.k.removeSave(n); this.garage(); } else { sure = true; look(); } }, onblur: () => { sure = false; look(); } }, 'Delete'); return b; };
    const row = h('div', { className: 'row tight items-center' }), saveRow = () => row.replaceChildren(key('Save this machine', '', () => { if (this.k.save()) { this.garage(); return; }
        let n = 2; const base = this.name.value.replace(/ \d+$/, ''); while (this.k.saves()[`${base} ${n}`]) n++;
        row.replaceChildren(h('span', { className: 'mr-6 font-semibold' }, `There is already a “${this.name.value}”.`), key('Replace it', '', () => { this.k.save(this.name.value); this.garage(); }, { danger: true }), key(`Save as “${base} ${n}”`, '', () => { this.k.save(`${base} ${n}`); this.garage(); }), key('Cancel', '', saveRow));
      }), key('Share or load a code', 'Share a machine as text, or load one', () => { share.hidden = !share.hidden; if (!share.hidden) code.focus(); }), key('Clear the bench', '', () => { this.close(); this.k.clear(); }, { danger: true }));
    saveRow();
    const share = h('div', { className: 'mt-10', hidden: true }, code, h('div', { className: 'row tight mt-6' },
        key('Copy code for this machine', '', () => { code.value = this.k.share(); code.select(); navigator.clipboard?.writeText(code.value).then(() => this.toast('Code copied'), () => this.toast('Select the code and copy it')); }),
        key('Load pasted code', '', () => { if (code.value.trim()) this.k.unshare(code.value.trim()); })));
    const part = (name: string, short: string, n: number, body: HTMLElement) => ({ short, e: h('section', { className: 'mt-22' }, h('h3', {}, name, h('span', { className: 'badge' }, String(n))), body) }), tiles = (l: HTMLElement[]) => h('div', { className: 'tiles' }, ...l);
    const parts = [part('Your machines', 'Yours', saves.length, saves.length ? tiles(saves.map(([n, j]) => h('div', { className: 'card' }, h('button', { type: 'button', className: 'open', title: `Put the ${n} on the bench`, onclick: () => { this.close(); this.k.open(j); } }, picture(j), h('b', {}, n)), drop(n)))) : h('p', { className: 'text-label' }, 'Nothing saved yet. The bench itself is always remembered.')),
      part('Showpieces: see what the parts can do', 'Showpieces', SHOW.length, tiles(SHOW.map(show))), part('Built by players', 'By players', PLAYERS.length, tiles(PLAYERS.map(show))), part('Examples to drive and take apart', 'Examples', STARTERS.length, tiles(STARTERS.map(show)))];
    this.modal('Garage', { wide: 1040, head: [h('nav', { className: 'flex gap-3 max-desk:hidden', 'aria-label': 'In the Garage' }, ...parts.map(p => key(p.short, '', () => p.e.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), { className: 'text-sm' })))] }, row, share, ...parts.map(p => p.e)); portraits(wanted);
  }
  /** A setting that is on or off. The same one may stand in several places. */
  toggle(name: string, title: string, on: () => boolean, set: (on: boolean) => void): HTMLButtonElement {
    const { e, look } = toggle(name, title, on, v => { set(v); document.querySelectorAll<HTMLElement>('.switch').forEach(s => s.dispatchEvent(new Event('look'))); }); e.addEventListener('look', look); return e;
  }
  /** The handbook, at this page. */
  help(at = 'start') {
    const words = (l: string[]) => l.map(t => h('p', {}, t)), pages: [string, string, () => Child[]][] = [...CHAPTERS.map((c): [string, string, () => Child[]] => [c.id, c.name, () => words(c.says)]), ['breaks', 'When parts break', () => [...words([BREAKS]), h('div', { className: 'mt-12' }, this.choice?.())]], ...(this.company ? [['robots', 'Runaway robots', () => [...words([ROBOTS]), h('div', { className: 'mt-12' }, this.company!())]] as [string, string, () => Child[]]] : []),
      ['settings', 'Settings', () => this.k.switches().map(([name, hint, on, set]) => h('div', { className: 'max-w-460 border-b border-hair pb-10 not-first:mt-8' }, this.toggle(name, hint, on, set), h('p', { className: 'says pr-60 text-label' }, hint)))], ['keys', 'All keys', keyPage]];
    const text = h('article', { className: 'scroll min-h-0 max-w-620 flex-1 px-22 pt-16 pb-24 max-desk:px-12' }), index = h('nav', { className: 'scroll w-196 shrink-0 border-r border-hair px-8 py-10 max-desk:flex max-desk:w-full max-desk:border-r-0 max-desk:border-b', 'aria-label': 'Pages' }, ...pages.map(([id, name], i) => h('button', { type: 'button', className: 'flex min-h-30 w-full items-baseline gap-9 rounded-key px-9 py-6 text-left text-sm leading-tight font-semibold whitespace-nowrap hover:bg-hair/45 on:bg-ink on:text-glow', 'data-page': id, onclick: () => turn(id) }, h('span', { className: 'font-mono text-tiny opacity-75' }, String(i + 1).padStart(2, '0')), name)));
    const turn = (id: string) => { const p = pages.find(q => q[0] === id) ?? pages[0]; for (const b of index.children) latch(b as HTMLElement, (b as HTMLElement).dataset.page === p[0]); text.replaceChildren(...[h('h2', { className: 'mb-12' }, p[1]), ...p[2]()].filter((x): x is HTMLElement => !!x)); text.scrollTop = 0; };
    const body = this.modal('Handbook', { wide: 860 }, index, text); body.className = 'flex h-[640px] min-h-0 max-desk:flex-col'; turn(at);
  }
  album() {
    const f = this.k.found(), ul = (l: { t: string; done: boolean; hint?: string }[]) => h('ul', { className: 'done-list' }, ...l.map(x => h('li', { className: x.done ? 'done' : '' }, h('i', { role: 'img', 'aria-label': x.done ? 'Done' : 'Still to do' }, x.done && icon('check', 13)), h('span', { className: x.done ? 'font-semibold' : '' }, x.t), x.hint && !x.done && h('small', {}, x.hint)))), part = (name: string, l: { t: string; done: boolean; hint?: string }[]) => [h('h3', {}, name, h('span', { className: 'badge' }, `${l.filter(x => x.done).length}/${l.length}`)), ul(l)];
    this.modal('Out in the meadow', { wide: 900 }, f.idea && h('div', { className: 'screen px-14 pt-10 pb-12' }, h('p', { className: 'flex items-center gap-8 text-xs text-label' }, lamp(true), 'Something to try'), h('b', { className: 'mt-3 block text-lg leading-tight' }, f.idea.name), h('p', { className: 'mt-3' }, f.idea.text)),
      ...part('Errands for the neighbours', f.errands.map(c => ({ t: c.name, done: c.done }))), f.errands.some(c => c.done) && h('div', { className: 'mt-10' }, key('Do the errands again', '', () => { this.close(); this.k.again(); })), ...part('Golden cogs', f.cogs.map(c => ({ t: c.hint, done: c.done }))), ...part('Small feats', f.feats.map(c => ({ t: c.name, hint: c.hint, done: c.done }))), ...(this.kinds ? part('Runaway robots', this.kinds()) : []), this.met?.(),
      f.orbits.length > 0 && h('h3', {}, 'Round the world'), ...f.orbits.map(o => h('p', { className: 'border-b border-hair py-5 text-sm' }, h('b', {}, o.name), ` ${o.text}`)),
      h('h3', {}, 'Laps of the lane'), h('p', { className: 'mb-6 text-sm' }, f.laps.some(l => l.mine) ? 'Each machine keeps its own best time, and a see-through duck drives your best lap again.' : 'Drive through the arch and all the way round. These machines have a time already:'),
      h('ol', { className: 'max-w-460' }, ...f.laps.map((l, i) => h('li', { className: 'grid grid-cols-[22px_64px_1fr_auto] items-baseline gap-10 border-b border-hair px-4 py-5 text-sm' }, h('span', { className: 'font-mono text-tiny text-label' }, String(i + 1)), h('b', { className: 'val text-right' }, clockText(l.time)), h('span', { className: l.mine ? 'font-bold' : '' }, l.name), h('span', { className: 'text-label' }, l.mine ? 'yours' : 'to beat')))));
  }
}
