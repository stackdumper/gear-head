import type { Channel, Part, Spin } from './build.ts';
import { KEY_NAMES } from './controls.ts';
import { defOf } from './build.ts';
import { EXAMPLES } from './examples.ts';
import { portraits } from './portraits.ts';
import { clockText } from './course.ts';
import type { Category } from './parts.ts';
import { KITS, kitOf } from './kits.ts';
import { GEAR_NAMES, PALETTE, PARTS, PART_LIST, sizesOf, toothed } from './parts.ts';

type Child = Node | string | null | undefined | false;
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (v !== undefined && v !== false) { if (k in e) (e as unknown as Record<string, unknown>)[k] = v; else e.setAttribute(k, String(v)); }
  e.append(...kids.filter((k): k is Node | string => !!k)); return e;
}
export const CATS: [Category, string][] = [['frame', 'Frame'], ['power', 'Engines'], ['drive', 'Shafts & gears'], ['joint', 'Joints'], ['motion', 'Wheels & motion'], ['kit', 'Kits']];
/** What a tray holds, in order. `also` are old parts to offer just now, first in the row. */
export const trayOf = (cat: Category, also: string[] = []): { id: string; name: string; desc: string }[] => (cat === 'kit' ? KITS : [...PART_LIST.filter(p => p.cat === cat && also.includes(p.id)), ...PART_LIST.filter(p => p.cat === cat && !p.old)]);
const CHANNELS: [Channel, string][] = [['drive', 'W / S'], ['a', 'R / F'], ['b', 'T / G'], ['c', 'Y / H'], ['on', 'Always on']];
const SPINS: [Spin, string][] = [['auto', 'Auto'], ['cw', 'One way'], ['ccw', 'Other way']];
const SHOW = EXAMPLES.filter(e => e.show), STARTERS = EXAMPLES.filter(e => !e.show);
const COLOR_NAMES = ['Red', 'Yellow', 'Green', 'Blue', 'Cream', 'Charcoal', 'Orange', 'Lilac'];

export interface Hooks {
  pickTool(id: string | null): void; category(c: Category): void; color(c: number): void; mirror(): void; test(): void; undo(): void; redo(): void;
  drive(): void; rename(n: string): void; edit(change: Partial<Pick<Part, 'color' | 'channel' | 'spin' | 'tune'>>): void; remove(): void; carry(move: boolean): void; lengthen(by: number): void; size(id: string): void; focusNote(): void;
  clear(): void; save(as?: string): boolean; open(json: string): void; removeSave(name: string): void; saves(): Record<string, string>; share(): string; unshare(code: string): void;
  sound(): boolean; dusk(): void; found(): { cogs: { hint: string; done: boolean }[]; feats: { name: string; hint: string; done: boolean }[]; laps: { name: string; time: number; mine: boolean }[]; idea: { name: string; text: string } | null; errands: { name: string; done: boolean }[] }; again(): void; follow(name: string, json: string): void;
}

export class UI {
  root = h('div', { className: 'hud' });
  private k: Hooks; private thumbs: Record<string, string>;
  private bin = h('div', { className: 'bin' }); private tabs = h('div', { className: 'tabs' }); private blurb = h('div', { className: 'blurb' }); private sw = h('div', { className: 'swatches' });
  private tray: HTMLElement; private top: HTMLElement; private side = h('div', { className: 'sheet side', hidden: true });
  private tip = h('div', { className: 'tip', hidden: true }); private toastEl = h('div', { className: 'sheet toast', hidden: true, role: 'status' });
  private note = h('button', { className: 'btn note', hidden: true }); private goBtn = h('button', { className: 'btn big' }); private soundBtn: HTMLButtonElement;
  private name: HTMLInputElement; private mirrorBtn: HTMLButtonElement; private testBtn: HTMLButtonElement; private undoBtn: HTMLButtonElement; private redoBtn: HTMLButtonElement;
  private speed = h('div', { className: 'speed' }, '0'); private gears = h('div', { className: 'gears' }); private hints = h('div', { className: 'hints' });
  private dash: HTMLElement; private finds: HTMLButtonElement; private veil: HTMLElement | null = null; private toastTimer = 0; private start = h('div', { className: 'sheet start', hidden: true }); private lap = h('div', { className: 'sheet lap', hidden: true });

  constructor(host: HTMLElement, hooks: Hooks, thumbs: Record<string, string>, sound: boolean) {
    this.k = hooks; this.thumbs = thumbs;
    const b = (label: string, title: string, onclick: () => void) => h('button', { className: 'btn', title, onclick }, label);
    this.name = h('input', { className: 'name', maxLength: 40, 'aria-label': 'Machine name', onchange: () => hooks.rename(this.name.value), onkeydown: (e: KeyboardEvent) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') this.name.blur(); } });
    this.mirrorBtn = b('Mirror', 'Build both sides at once (M)', hooks.mirror); this.testBtn = b('Spin test', 'Turn the engines slowly on the bench (Z)', hooks.test);
    this.undoBtn = b('Undo', 'Undo (⌘Z)', hooks.undo); this.redoBtn = b('Redo', 'Redo (⇧⌘Z)', hooks.redo);
    this.top = h('div', { className: 'top' }, this.name, b('Garage', 'Examples, saved machines and sharing', () => this.garage()), b('Goals', 'What there is to do in the meadow', () => this.album()), this.mirrorBtn, this.testBtn, this.undoBtn, this.redoBtn);
    this.goBtn.onclick = () => hooks.drive();
    this.soundBtn = b(sound ? 'Sound on' : 'Sound off', 'Toggle sound', () => { this.soundBtn.textContent = hooks.sound() ? 'Sound on' : 'Sound off'; });
    const go = h('div', { className: 'go' }, h('div', { className: 'row' }, b('?', 'How to play', () => this.help()), b('☾', 'Afternoon or dusk (N)', hooks.dusk), this.soundBtn), this.goBtn);
    PALETTE.forEach((c, i) => this.sw.append(h('button', { title: COLOR_NAMES[i], 'aria-label': COLOR_NAMES[i], onclick: () => hooks.color(i), style: `background:${c}` })));
    this.tray = h('div', { className: 'tray' }, this.tabs, h('div', { className: 'sheet' }, this.bin, this.blurb));
    this.dash = h('div', { className: 'sheet dash', hidden: true }, this.speed, h('span', {}, 'studs/s'), this.gears, this.hints);
    this.finds = h('button', { className: 'btn finds', hidden: true, title: 'What you have found', onclick: () => this.album() });
    this.note.onclick = () => hooks.focusNote();
    this.root.append(this.top, go, this.tray, this.side, this.note, this.tip, this.toastEl, this.dash, this.finds, this.lap, this.start);
    this.start.append(h('h2', {}, 'An empty bench'), h('p', {}, 'Pick any part below and click the bench. The yellow arrow on the deck points forwards. Or start from:'),
      h('div', { className: 'row' }, h('button', { className: 'btn', onclick: () => hooks.pickTool('kit-frame') }, 'A car frame'), h('button', { className: 'btn', onclick: () => hooks.follow(EXAMPLES[0].name, EXAMPLES[0].json()) }, 'Step by step'), h('button', { className: 'btn', onclick: () => this.garage() }, 'The Garage')));
    host.append(this.root);
  }

  tools(cat: Category, tool: string | null, color: number, also: string[] = []) {
    this.tabs.replaceChildren(...CATS.map(([c, l]) => h('button', { className: c === cat ? 'on' : '', onclick: () => this.k.category(c) }, l)), h('div', { className: 'fill' }), this.sw);
    [...this.sw.children].forEach((e, i) => e.classList.toggle('on', i === color));
    this.bin.replaceChildren(...trayOf(cat, also).map((p, i) => h('button', { className: `part${p.id === tool ? ' on' : ''}`, title: p.desc, onclick: () => this.k.pickTool(p.id === tool ? null : p.id) },
      h('i', {}, i < 9 ? String(i + 1) : ''), h('img', { src: this.thumbs[p.id], alt: '' }), p.name)));
    const kit = tool ? kitOf(tool) : undefined, def = tool ? PARTS[tool] : null, keys = h('span', { className: 'keys' });
    for (const [key, what] of kit ? [['R', 'turn'], ['Esc', 'put down']] : def ? [...(def.layer === 'link' ? [] : [['R', 'rotate']]), ...(def.stretch ? [['Q E', 'length']] : sizesOf(def.id).length ? [['Q E', 'size']] : []), ['X', 'remove'], ['Esc', 'put down']] : [['G', 'move'], ['F', 'copy'], ['Q E', 'size'], ['X', 'remove'], ['Tab', 'next tray']]) keys.append(h('kbd', {}, key), ` ${what}  `);
    this.blurb.classList.toggle('tall', cat === 'kit'); this.blurb.replaceChildren(h('span', {}, kit ? kit.desc : def ? def.desc : cat === 'kit' ? 'Small groups of ordinary parts, placed with one click. Take them apart and change them as you like.' : 'Pick a part to place it, or click a part on the bench to adjust it.'), keys);
  }
  bench(name: string, mirror: boolean, test: boolean, canUndo = false, canRedo = false) {
    this.undoBtn.disabled = !canUndo; this.redoBtn.disabled = !canRedo;
    if (document.activeElement !== this.name) this.name.value = name;
    this.mirrorBtn.classList.toggle('on', mirror); this.testBtn.classList.toggle('on', test);
    this.mirrorBtn.setAttribute('aria-pressed', String(mirror)); this.testBtn.setAttribute('aria-pressed', String(test));
  }
  mode(driving: boolean, empty: boolean, controls: [string, string][]) {
    this.tray.hidden = this.top.hidden = driving; this.dash.hidden = this.finds.hidden = !driving;
    this.lap.hidden = true; if (driving) { this.start.hidden = true; this.side.hidden = this.tip.hidden = this.note.hidden = true; }
    this.goBtn.replaceChildren(driving ? 'Back to bench' : 'Take it out', h('kbd', {}, 'Space')); this.goBtn.disabled = empty;
    this.hints.replaceChildren(...controls.map(([k, w]) => h('span', {}, ...k.split(' ').map(x => h('kbd', {}, x)), ` ${w}`)));
  }
  drive(speed: number, gear: number | null, found: number, total: number, more = '') {
    this.speed.textContent = String(Math.round(speed));
    this.gears.hidden = gear === null;
    const sig = String(gear);
    if (this.gears.dataset.g !== sig) { this.gears.dataset.g = sig; this.gears.replaceChildren(...GEAR_NAMES.map((g, i) => h('b', { className: i === gear ? 'on' : '' }, g))); }
    const t = `Golden cogs ${found}/${total}${more}`; if (this.finds.textContent !== t) this.finds.textContent = t;
  }
  /** The lap clock; hidden while no lap is being driven. */
  clock(time: number | null, best: number | null) {
    this.lap.hidden = time === null; if (time === null) return;
    const t = `${clockText(time)}|${best}`; if (this.lap.dataset.t === t) return;
    this.lap.dataset.t = t; this.lap.replaceChildren(h('b', {}, clockText(time)), best === null ? 'first lap' : `best ${clockText(best)}`);
  }
  select(p: Part | null, stats: { big: string; small: string }[]) {
    this.side.hidden = !p; if (!p) return;
    const def = defOf(p), kids: Child[] = [h('h2', {}, def.name), h('p', {}, def.desc), ...stats.map(s => h('div', { className: 'stat' }, h('b', {}, s.big), h('div', {}, s.small)))];
    const pickRow = <T extends string>(label: string, list: [T, string][], now: T, set: (v: T) => void) => [h('div', { className: 'lab' }, label), h('div', { className: 'row' }, ...list.map(([v, l]) => h('button', { className: `btn${v === now ? ' on' : ''}`, onclick: () => set(v) }, l)))];
    if (def.engine) kids.push(...pickRow('Controls', CHANNELS, p.channel, channel => this.k.edit({ channel })), ...pickRow('Turns', SPINS, p.spin, spin => this.k.edit({ spin })));
    if (def.channels) kids.push(...pickRow(def.clutch ? 'Key' : 'Controls', def.channels.map((c): [Channel, string] => [c, KEY_NAMES[c]]), p.channel, channel => this.k.edit({ channel })));
    if (def.tune) kids.push(...pickRow(def.tune.label, def.tune.names.map((n, i): [string, string] => [String(i), n]), String(p.tune), t => this.k.edit({ tune: +t })));
    if (def.joint === 'servo') kids.push(...pickRow<Spin>('Direction', [['auto', 'Auto'], ['ccw', 'Flipped']], p.spin === 'ccw' ? 'ccw' : 'auto', spin => this.k.edit({ spin })), h('p', { style: 'margin:7px 0 0' }, 'Auto works out which way is left, or up.'));
    if (def.stretch) kids.push(h('div', { className: 'lab' }, `Length: ${p.n}`), h('div', { className: 'row' }, h('button', { className: 'btn', title: 'One stud shorter (Q)', disabled: p.n <= def.stretch.min, onclick: () => this.k.lengthen(-1) }, 'Shorter'), h('button', { className: 'btn', title: 'One stud longer (E)', disabled: p.n >= def.stretch.max, onclick: () => this.k.lengthen(1) }, 'Longer')));
    const sizes = sizesOf(def.id); if (sizes.length) kids.push(...pickRow('Size (Q and E)', sizes.map((id): [string, string] => [id, `${toothed(id)}T`]), p.id, id => { if (id !== p.id) this.k.size(id); }));
    if (def.paint) kids.push(h('div', { className: 'lab' }, 'Pick a colour below to repaint it.'));
    kids.push(h('div', { className: 'row', style: 'margin-top:11px' }, ...(def.layer === 'link' ? [] : [h('button', { className: 'btn', title: 'Pick it up (G)', onclick: () => this.k.carry(true) }, 'Move'), h('button', { className: 'btn', title: 'Take another one like it (F)', onclick: () => this.k.carry(false) }, 'Copy')]), h('button', { className: 'btn', title: 'Take it off (X)', onclick: () => this.k.remove() }, 'Remove')));
    this.side.replaceChildren(...kids.filter((k): k is Node => !!k));
  }
  hover(text: string | null, x = 0, y = 0, bad = false) {
    this.tip.hidden = !text; if (!text) return;
    if (this.tip.textContent !== text) this.tip.textContent = text;
    this.tip.className = `tip${bad ? ' bad' : ''}`; this.tip.style.left = `${Math.min(x, innerWidth - 280)}px`; this.tip.style.top = `${y}px`;
  }
  notes(text: string | null, more: number) { this.note.hidden = !text; if (text) this.note.textContent = text + (more > 0 ? ` (and ${more} more)` : ''); }
  /** An empty bench offers a first move. */
  empty(on: boolean) { this.start.hidden = !on; }
  toast(text: string, small = '', time = 2600) {
    this.toastEl.replaceChildren(text, ...(small ? [h('small', {}, small)] : [])); this.toastEl.hidden = false; this.toastEl.style.opacity = '1';
    clearTimeout(this.toastTimer); this.toastTimer = window.setTimeout(() => { this.toastEl.style.opacity = '0'; this.toastTimer = window.setTimeout(() => { this.toastEl.hidden = true; }, 320); }, time);
  }
  /** A camera flash. */
  flash() { const f = h('div', { className: 'flash' }); this.root.append(f); requestAnimationFrame(() => { f.style.opacity = '0'; }); setTimeout(() => f.remove(), 500); }
  trayHeight() { return this.tray.hidden ? 0 : this.tray.offsetHeight; }
  get busy() { return !!this.veil; }
  close() { this.veil?.remove(); this.veil = null; }
  private modal(title: string, ...kids: Child[]) {
    this.close();
    const box = h('div', { className: 'sheet modal', role: 'dialog', 'aria-label': title }, h('header', {}, h('h2', {}, title), h('button', { className: 'btn', onclick: () => this.close() }, 'Close')), ...kids);
    this.veil = h('div', { className: 'veil', onpointerdown: (e: PointerEvent) => { if (e.target === this.veil) this.close(); } }, box);
    this.root.append(this.veil); box.querySelector('button')?.focus();
  }
  garage() {
    const saves = Object.entries(this.k.saves()), code = h('textarea', { 'aria-label': 'Machine code', placeholder: 'Paste a machine code here', onkeydown: (e: KeyboardEvent) => { if (e.key !== 'Escape') e.stopPropagation(); } });
    const act = (label: string, f: () => void) => h('button', { className: 'btn', onclick: f }, label);
    const wanted: { img: HTMLImageElement; json: string }[] = [], picture = (json: string) => { const img = h('img', { alt: '' }); wanted.push({ img, json }); return img; };
    const show = (e: (typeof EXAMPLES)[number]) => { const json = e.json(); return h('div', { className: 'card' }, h('button', { className: 'open', title: `Put the ${e.name} on the bench`, onclick: () => { this.close(); this.k.open(json); } }, picture(json), h('b', {}, e.name), h('span', {}, e.blurb)), h('button', { className: 'btn', title: 'Build it yourself from an empty bench, one step at a time', onclick: () => { this.close(); this.k.follow(e.name, json); } }, 'Build it step by step')); };
    const drop = (n: string) => { let sure = false; const b = h('button', { className: 'btn', onclick: () => { if (sure) { this.k.removeSave(n); this.garage(); } else { sure = true; b.textContent = 'Really delete?'; } }, onblur: () => { sure = false; b.textContent = 'Delete'; } }, 'Delete'); return b; };
    const row = h('div', { className: 'row' }), saveRow = () => row.replaceChildren(act('Save this machine', () => { if (this.k.save()) { this.garage(); return; }
        let n = 2; const base = this.name.value.replace(/ \d+$/, ''); while (this.k.saves()[`${base} ${n}`]) n++;
        row.replaceChildren(h('span', { className: 'ask' }, `There is already a “${this.name.value}”.`), act('Replace it', () => { this.k.save(this.name.value); this.garage(); }), act(`Save as “${base} ${n}”`, () => { this.k.save(`${base} ${n}`); this.garage(); }), act('Cancel', saveRow));
      }), act('Clear the bench', () => { this.close(); this.k.clear(); }), act('Share', () => { share.open = true; share.scrollIntoView({ block: 'nearest' }); }));
    saveRow();
    const share = h('details', { className: 'share' }, h('summary', {}, 'Share a machine as text'), code, h('div', { className: 'row', style: 'margin-top:6px' },
        act('Copy code for this machine', () => { code.value = this.k.share(); code.select(); navigator.clipboard?.writeText(code.value).then(() => this.toast('Code copied'), () => this.toast('Select the code and copy it')); }),
        act('Load pasted code', () => { if (code.value.trim()) this.k.unshare(code.value.trim()); })));
    this.modal('Garage', row, share, h('h3', {}, 'Your machines'), saves.length ? h('div', { className: 'cards' }, ...saves.map(([n, j]) => h('div', { className: 'card' }, h('button', { className: 'open', onclick: () => { this.close(); this.k.open(j); } }, picture(j), h('b', {}, n)), drop(n)))) : h('p', {}, 'Nothing saved yet. The bench itself is always remembered.'),
      h('h3', {}, 'Showpieces: see what the parts can do'), h('div', { className: 'cards show' }, ...SHOW.map(show)),
      h('h3', {}, 'Examples to drive and take apart'), h('div', { className: 'cards' }, ...STARTERS.map(show)));
    portraits(wanted);
  }
  help() {
    const rows: [string, string][] = [['Click', 'Place a part. Drag to stretch beams and axles'], ['Right-click', 'Remove the part under the cursor (or press X)'], ['Drag', 'Look around: right-drag anywhere, or left-drag on empty space'], ['Scroll', 'Zoom'], ['W A S D', 'Move the view on the bench'], ['R', 'Rotate the part in your hand'], ['G  F', 'Move or copy the part under the cursor'], ['Q  E', 'Make a beam, axle or panel shorter or longer, or a gear smaller or bigger, in your hand or under the cursor'], ['1 to 9', 'Pick from the tray. Tab switches trays'], ['M  Z  N', 'Mirror, spin test, time of day'], ['Space', 'Take the machine out, or bring it back'], ['P', 'Save a picture'], ['C', 'Out in the meadow: pick up or let go with a magnet'], ['V', 'Out in the meadow: join or open a clutch (X and Z too, if you choose them)'], ['Controller', 'Triggers drive, left stick steers, right stick looks around, D-pad works arms. A magnet, B handbrake, X set down upright, Y next errand. Bumpers shift, press a stick for the clutch, Start goes out and back']];
    this.modal('How it works', h('p', {}, 'New here? Open the Garage and choose “Build it step by step” on any machine.'), h('p', {}, 'Engines have a shaft at each end. Whatever touches a shaft end-to-end turns with it. Axles run through beam holes, gears and wheels thread onto axles, and gears mesh when their rims touch.'),
      h('p', {}, 'Gears that do not reach each other? Pick the chain, click one gear or shaft, then click the other. Both ends turn the same way. Click a gear to change its size, chained or not.'),
      h('p', {}, 'To make suspension, put a wheel on an arm, the arm on a hinge, and a shock absorber between the arm and the frame. A servo at the end of the arm steers it.'),
      h('p', {}, 'A small gear driving a big one gives less speed and more torque. If a car will not climb, gear it down. If it is too slow, gear it up.'),
      h('p', {}, 'Wings lift once they move fast enough. Put flaps at the tail and the wingtips and they steer by themselves: R and F climb and dive, A and D bank. Let go to level out and glide down.'),
      h('dl', { className: 'help' }, ...rows.flatMap(([k, w]) => [h('dt', {}, h('kbd', {}, k)), h('dd', {}, w)])));
  }
  album() {
    const f = this.k.found(), ul = (l: { t: string; done: boolean; hint?: string }[]) => h('ul', { className: 'checks' }, ...l.map(x => h('li', { className: x.done ? 'done' : '' }, x.t, x.hint && !x.done && h('small', {}, x.hint))));
    this.modal('Out in the meadow', f.idea && h('p', { className: 'idea' }, h('b', {}, `Something to try: ${f.idea.name}`), ` ${f.idea.text}`), h('h3', {}, 'Errands for the neighbours'), ul(f.errands.map(c => ({ t: c.name, done: c.done }))), f.errands.some(c => c.done) && h('button', { className: 'btn', style: 'margin-top:6px', onclick: () => { this.close(); this.k.again(); } }, 'Do the errands again'), h('h3', {}, 'Golden cogs'), ul(f.cogs.map(c => ({ t: c.hint, done: c.done }))), h('h3', {}, 'Small feats'), ul(f.feats.map(c => ({ t: c.name, hint: c.hint, done: c.done }))),
      h('h3', {}, 'Laps of the lane'), h('p', {}, f.laps.some(l => l.mine) ? 'Each machine keeps its own best time, and a see-through duck drives your best lap again.' : 'Drive through the arch and all the way round. These machines have a time already:'),
      h('ol', { className: 'laps' }, ...f.laps.map(l => h('li', { className: l.mine ? 'mine' : '' }, h('b', {}, clockText(l.time)), l.name, !l.mine && h('small', {}, 'to beat')))));
  }
}
