import * as THREE from 'three';
import type { V3 } from './math.ts';
import { add, dot, eq, sub } from './math.ts';
import type { Motion, Part, PartSpec } from './build.ts';
import { BOUNDS, Build, after, carried, cells, defOf, liftNeeded, moved, standing, undone } from './build.ts';
import { Joins, across, couplings, unfit } from './couplings.ts';
import type { Group } from './group.ts';
import { Carry, about, around, gather, partners, pivotOf } from './group.ts';
import { Double, mirrorMatrix, motionMatrix } from './groupview.ts';
import type { View } from './meshes.ts';
import type { Hit, Ray } from './placement.ts';
import { pick } from './placement.ts';
import type { Turn } from './turning.ts';
import { pinFor, quarterTurns, stand, staysUp, turnOfKey, turnOnce } from './turning.ts';
import { h, key } from './panel.ts';
import type { Icon } from './panel.ts';
import { turnPad } from './ui.ts';

/** What this needs from the rest of the game. */
export interface Around {
  build: Build; bench: THREE.Object3D; mouse: { x: number; y: number; inside: boolean };
  mirror(): boolean; views(): Map<number, View>; ray(): Ray; yaw(): number; tool(): boolean; holding(): boolean;
  /** where a stud is on the screen */ screen(c: V3): [number, number];
  /** the one part that was clicked */ single(): number | null; unselect(): void;
  /** what the booklet is working towards, and that it should go along */ goal(): PartSpec[]; along(m: Motion): void;
  tip(text: string | null, bad?: boolean): void; toast(text: string, small?: string, time?: number): void; sound: { click(): void; pop(): void; nope(): void };
  panel(kids: Node[] | null): void; all(on: boolean): void; /** seen steeply from below, further away is lower on the screen */ flipped(): boolean;
}
interface Hand { move: boolean; uids: number[]; g: Group; q: number; grab: V3; carry: Map<number, Carry>; rest: Build; t: V3; ok: boolean; both: boolean; why: string | null; key: string; hidden: View[]; refit: () => void }

/** Choosing several parts, or all of them, and moving, turning, copying or removing them as one. */
export class Moving {
  private e: Around; private chosen = new Set<number>(); private shown = ''; private mark: Double; private one: Double; private two: Double; private joins: Joins; private box = h('div', { className: 'pointer-events-none rounded-bar border-2 border-marker bg-marker/18', hidden: true }); private away = false;
  private hand: Hand | null = null; private drag: { x: number; y: number; moved: boolean } | null = null; private pivot: { axis: number; at: V3 } | null = null; /** turns made so far, for the way back */ private trail: { q: number; rise: number; who: string; version: number }[] = []; private told = false; private round = 0;
  constructor(root: HTMLElement, e: Around) {
    this.e = e; this.mark = new Double(e.bench, true); this.one = new Double(e.bench, false); this.two = new Double(e.bench, false); this.joins = new Joins(e.bench); this.mark.colour('#ffc22e', 0.55, 0.2, 0.72); root.append(this.box);
  }
  get inHand() { return !!this.hand; }
  get any() { return this.chosen.size > 0; }
  has(uid: number) { return this.chosen.has(uid); }
  /** Mirror was switched on or off. */
  remirror() { this.meanwhile(() => {}); }
  /** Do something to the bench with the hand empty, and take the same things up again. */
  meanwhile(step: () => void) { const s = this.hand; if (!s) { step(); this.show(); return; } this.putDown(); step(); this.hold(s.move, s.uids, s.q, s.grab); this.show(); }
  /** Helpers that do not belong in a picture. */
  get objects(): THREE.Object3D[] { return [this.joins.group, ...this.mark.objects, ...this.one.objects, ...this.two.objects]; }
  private get list() { return this.e.build.parts.filter(p => defOf(p).layer !== 'link'); }

  // ---- choosing ---------------------------------------------------------------------------------
  choose(uids: Iterable<number>) { this.putDown(); this.e.unselect(); this.chosen = new Set(uids); this.pivot = null; this.told = false; this.round++; this.show(); }
  /** The whole machine. The button lets go again. */
  all(again = false) {
    if (this.hand) this.putDown(); const { list } = this; if (!list.length) { this.e.sound.nope(); this.e.toast('Nothing to move yet', 'Put some parts on the bench first'); return; }
    this.e.sound.pop(); this.choose(again && this.chosen.size === list.length ? [] : list.map(p => p.uid));
  }
  letGo() { this.putDown(); if (this.chosen.size) this.choose([]); }
  private start() { const s = this.e.single(); return new Set(this.chosen.size || s === null || !this.list.some(p => p.uid === s) ? this.chosen : [s]); }
  private toggle(uid: number) {
    const p = this.e.build.parts.find(q => q.uid === uid)!, now = this.start();
    if (defOf(p).layer === 'link') { this.e.toast(`The ${defOf(p).name.toLowerCase()} goes along by itself`, 'Choose the parts at both its ends', 2600); return; }
    const twin = now.has(uid) ? uid : this.e.mirror() ? partners(this.e.build).get(uid)?.uid ?? uid : uid;
    if (now.has(twin)) now.delete(twin); else now.add(uid); this.e.sound.click(); this.choose(now);
  }
  private wider() { this.e.sound.click(); this.choose(around(this.e.build, this.chosen)); }

  // ---- the mouse ----------------------------------------------------------------------------------
  /** Shift with the left button chooses parts. Says whether this press is spoken for. */
  down(e: PointerEvent): boolean { if (e.button !== 0 || !e.shiftKey || this.e.tool() || this.hand) return false; this.drag = { x: e.clientX, y: e.clientY, moved: false }; return true; }
  over(e: PointerEvent): boolean {
    const d = this.drag; if (!d) return false; if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) d.moved = true;
    this.box.hidden = !d.moved; Object.assign(this.box.style, { left: `${Math.min(d.x, e.clientX)}px`, top: `${Math.min(d.y, e.clientY)}px`, width: `${Math.abs(e.clientX - d.x)}px`, height: `${Math.abs(e.clientY - d.y)}px` }); return true;
  }
  up(e: PointerEvent): boolean {
    const d = this.drag; if (!d) return false; this.stop();
    if (!d.moved) { const hit = pick(this.e.build, this.e.ray(), false); if (hit?.part) this.toggle(hit.part.uid); return true; }
    const x0 = Math.min(d.x, e.clientX), x1 = Math.max(d.x, e.clientX), y0 = Math.min(d.y, e.clientY), y1 = Math.max(d.y, e.clientY);
    const inside = this.list.filter(p => { const cs = cells(p), [x, y] = this.e.screen(cs.reduce(add, [0, 0, 0] as V3).map(v => v / cs.length) as V3); return x > x0 && x < x1 && y > y0 && y < y1; }).map(p => p.uid), now = this.start();
    if (!inside.length) { this.e.toast('Nothing in the box', 'Draw it round the middle of the parts you want', 2000); return true; }
    const off = inside.every(u => now.has(u)); for (const u of inside) if (off) now.delete(u); else now.add(u); // the same box again lets them go
    this.e.sound.click(); this.choose(now); return true;
  }
  stop() { this.drag = null; this.box.hidden = true; }

  // ---- the keyboard ---------------------------------------------------------------------------------
  key(k: string, e: KeyboardEvent): boolean {
    if (this.hand) {
      if (k === 'escape') this.putDown(); else if (turnOfKey(k)) { if (!e.repeat) this.turnHand(turnOfKey(k)!, e.shiftKey); } else if (k === 'x' || k === 'backspace' || k === 'delete') { const { move } = this.hand; this.putDown(); if (move && !e.repeat) this.remove(); }
      else if (!['g', 'f', 'q', 'e', 'u', 'j'].includes(k)) return false; return true;
    }
    if ((k === 'u' || k === 'j') && !this.e.holding()) { this.nudge([0, k === 'u' ? 1 : -1, 0]); return true; }
    if (!this.chosen.size) return false;
    const way = e.shiftKey ? { w: 'away', arrowup: 'away', s: 'near', arrowdown: 'near', a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right' }[k] : undefined;
    if (way) this.slide(way as Way); else if (k === 'escape') this.letGo(); else if (e.repeat) return ['g', 'f', 'r', 't', 'v', 'x', 'backspace', 'delete', 'q', 'e'].includes(k);
    else if (k === 'g' || k === 'f') this.take(k === 'g', this.pointed()); else if (turnOfKey(k)) this.turn(turnOfKey(k)!, e.shiftKey); else if (k === 'x' || k === 'backspace' || k === 'delete') this.remove();
    else if (k !== 'q' && k !== 'e') return false;
    return true;
  }
  private pointed(): Hit | null { const hit = this.e.mouse.inside ? pick(this.e.build, this.e.ray(), false) : null; return hit?.part && this.chosen.has(hit.part.uid) ? hit : null; }

  // ---- a step at a time -------------------------------------------------------------------------------
  slide(way: Way) {
    // Along the grid, whichever way comes closest to how the bench is being looked at.
    const y = this.e.yaw(), c = Math.cos(y), s = Math.sin(y), near: V3 = Math.abs(c) > Math.abs(s) ? [Math.sign(c), 0, 0] : [0, 0, Math.sign(s)], right: V3 = [near[2], 0, -near[0]]; if (this.e.flipped()) way = way === 'near' ? 'away' : way === 'away' ? 'near' : way;
    this.nudge({ near, away: near.map(v => -v) as V3, right, left: right.map(v => -v) as V3 }[way].map(v => v + 0) as V3);
  }
  nudge(by: V3) { this.shift(0, by); }
  turn(turn: Turn, back = false) {
    const pin = pinFor(turn, this.e.yaw(), back), one = this.chosen.size === 1 ? this.e.build.parts.find(p => this.chosen.has(p.uid)) : undefined;
    if (one && !this.hand) { const cs = cells(one); this.turnPart(one.uid, cs[cs.length >> 1], pin); } else this.shift(quarterTurns(pin), [0, 0, 0]);
  }
  /** Where one part would be after its next turn about this stud, or why there is none. */
  static look(p: Part, cell: V3, pin: V3) { return defOf(p).layer === 'link' ? { why: `The ${defOf(p).name.toLowerCase()} goes along with what is at its ends` } : turnOnce(p, pin, (rot, q) => ({ ...moved(p, { q, t: about(cell, q) }), rot })); }
  /** Turn a part where it is, about one of its studs. The twin does the same, mirrored. Says how far everything was raised for it, or null when it cannot be. */
  turnPart(uid: number, cell: V3, pin: V3): number | null {
    const { build } = this.e, p = build.parts.find(q => q.uid === uid); if (!p) return null; const r = Moving.look(p, cell, pin); if ('why' in r) { this.no('Nothing to turn that way', r.why); return null; }
    const c = new Carry(build, { ...gather(build, [uid], this.e.mirror()), whole: false }, r.q), t = about(cell, r.q), { why } = c.try(t); if (why) { this.no('It cannot turn that way here', why); return null; }
    this.e.sound.click(); return this.step(c, t, `part ${uid}`);
  }
  /** Make a turn. When it takes back the one before, whatever was raised to make room comes down again as well. */
  private step(c: Carry, t: V3, who: string): number {
    const { build } = this.e, { trail } = this, last = trail.at(-1), home = last?.version === build.version && last.who === who && last.q === undone(c.q), was = build.raised, { whole } = c.g, up = whole && c.q < 4 ? t[1] : 0;
    if (whole) this.e.along({ q: c.q, t: c.q < 4 ? [t[0], 0, t[2]] : t });
    if (last && !home && last.version !== build.version) trail.length = 0;
    build.rework(c.next(t), [], { ...(whole ? { mid: c.middle(t), up } : {}), tag: who, drop: home ? last.rise : 0 }); const rise = build.raised - was - up;
    if (home) { trail.pop(); if (trail.length) trail.at(-1)!.version = build.version; } else trail.push({ q: c.q, rise, who, version: build.version }); return rise;
  }
  private shift(q: number, by: V3) {
    if (this.hand) this.putDown(); const { build } = this.e, all = this.list; let uids = this.chosen;
    if (!uids.size) { // nothing chosen: the part that was clicked, or else the whole machine
      const one = this.start(); uids = one.size ? one : new Set(all.map(p => p.uid)); if (!uids.size) { this.no('Nothing to move yet', 'Put some parts on the bench first'); return; }
      if (!this.e.tool()) { this.choose(uids); uids = this.chosen; }
    }
    const g = gather(build, uids, this.e.mirror()), up = by[1]; if (!g.own.length) return;
    // Wheels that hang low hold the machine up. Going up starts from there, or the first step would not show; and going down ends there.
    if (g.whole && up > 0) by = [0, Math.max(1, Math.ceil(liftNeeded(build.parts) + 0.5 - 1e-6)), 0];
    if (g.whole && up < 0 && (standing(build.parts) > -0.5 || g.own.some(p => cells(p).some(c => c[1] < 1)))) { this.no('It already stands on the bench'); return; }
    const c = new Carry(build, g, q), axis = [0, 1, 2].find(i => carried([0, 1, 2].map(k => Number(k === i)) as V3, { q, t: [0, 0, 0] })[i] === 1) ?? 1; if (q && this.pivot?.axis !== axis) this.pivot = null;
    const pivot = q ? (this.pivot ??= { axis, at: pivotOf(g.own, axis as 0 | 1 | 2) }).at : null; let t = pivot ? about(pivot, q) : by;
    if (q > 3 && g.whole) t = [t[0], Math.min(...g.own.filter(p => !p.to).flatMap(cells).map(x => x[1])) - c.one.lo[1], t[2]]; // tipped over, it stands as high as before
    if (q && g.whole && !c.fixed) { // a long machine near the edge comes in far enough to turn
      const fit = this.within(c, t); if (!fit) { this.no('It cannot turn here', 'The machine is too long to lie that way on the bench'); return; } t = fit;
    }
    const before = this.pairs(g), { why } = c.try(t) ; if (why) { this.no(q ? 'It cannot turn here' : 'It cannot go there', why); return; }
    if (!this.goes(g, { q, t })) return;
    const who = `${this.chosen.size ? this.round : 'whole'}`, was = build.raised; let rise = 0; if (q) rise = this.step(c, t, who); else { this.commit(c, t, who); rise = build.raised - was - (g.whole ? t[1] : 0); }
    if (this.pivot) this.pivot.at = add(carried(this.pivot.at, { q, t }), [0, rise, 0]); this.e.sound.click(); this.after(g, q, before);
  }
  private no(text: string, small = '') { this.e.sound.nope(); this.e.toast(text, small, small ? 3200 : 1800); }
  /** The nearest shift to `t` that keeps it on the bench, or null when it is too long. */
  private within(c: Carry, t: V3): V3 | null {
    const out: V3 = [...t]; for (const [i, b] of [[0, BOUNDS.x], [2, BOUNDS.z]]) { const lo = -b - c.one.lo[i], hi = b - c.one.hi[i]; if (lo > hi) return null; out[i] = Math.min(hi, Math.max(lo, t[i])); } return out;
  }
  /** The booklet's machine has to fit as well, or it could never be finished. */
  private goes(g: Group, m: Motion): boolean {
    const up = g.whole && staysUp(this.e.goal(), m.q); if (up) { this.no('It cannot turn that way', `${up}, and one is still in the booklet`); return false; }
    if (!g.whole || this.e.goal().every(p => cells(p).every(c => { const [x, y, z] = carried(c, m); return Math.abs(x) <= BOUNDS.x && Math.abs(z) <= BOUNDS.z && y >= 0 && y <= BOUNDS.y; }))) return true;
    this.no('It cannot go there', 'The parts that are still in the booklet would not fit'); return false;
  }
  private commit(c: Carry, t: V3, tag?: string) {
    const { build } = this.e, { whole } = c.g; if (whole) this.e.along({ q: c.q, t: c.q < 4 ? [t[0], 0, t[2]] : t });
    build.rework(c.next(t), [], { ...(whole ? { mid: c.middle(t), up: c.q < 4 ? t[1] : 0 } : {}), tag });
  }
  /** Parts that had a twin, or were their own. */
  private pairs(g: Group) { if (!this.e.mirror() || g.whole) return 0; const p = partners(this.e.build); return g.own.filter(q => p.has(q.uid)).length; }
  private after(g: Group, q: number, before: number) {
    const driver = g.own.some(p => p.id === 'seat');
    if (q && q < 4 && driver) this.e.toast('Turned', 'Forwards is still where the driver looks', 3200);
    else if (q && q < 4 && g.whole && !this.e.build.parts.some(p => p.id === 'seat')) this.e.toast('Turned', 'The arrow on the deck still points forwards, so another side goes first now. A driver would settle it', 4200);
    else if (before && !this.told && this.pairs(g) < before) { this.told = true; this.e.toast('These parts no longer have a twin', 'Mirror pairs what is the same on both sides of the middle line. Undo puts them back', 4200); }
    else if (g.whole && this.e.mirror() && !this.told && this.away !== this.off()) { this.told = true; this.e.toast('Mirror goes along', 'The yellow line is the middle it mirrors across', 3200); }
  }
  private off() { const { mid } = this.e.build; return this.e.mirror() && (mid.axis !== 2 || mid.at !== 0) && this.e.build.parts.length > 0; }

  remove() {
    const { build } = this.e, g = gather(build, this.chosen, this.e.mirror()), uids = [...g.own, ...g.twins].map(p => p.uid); if (!uids.length) return;
    this.choose([]); build.remove(uids); this.e.sound.pop(); this.e.toast(g.whole ? 'Bench cleared' : `${uids.length} ${uids.length > 1 ? 'parts' : 'part'} removed`, 'Undo brings them back');
  }

  // ---- in hand ------------------------------------------------------------------------------------------
  /** Take the chosen parts, or a copy of them, into the hand. The bench only changes when they are put down. */
  take(move: boolean, at: Hit | null = null) {
    if (!this.chosen.size) return; const uids = [...this.chosen], cs = this.list.filter(p => this.chosen.has(p.uid)).flatMap(cells), low = Math.min(...cs.map(c => c[1])), mid = pivotOf(this.list.filter(p => this.chosen.has(p.uid)));
    const base = cs.filter(c => c[1] === low).sort((a, b) => Math.hypot(a[0] - mid[0], a[2] - mid[2]) - Math.hypot(b[0] - mid[0], b[2] - mid[2]))[0];
    this.hold(move, uids, 0, at && cs.some(c => eq(c, at.cell)) ? at.cell : base); this.e.sound.pop(); this.show();
  }
  private hold(move: boolean, uids: number[], q: number, grab: V3) {
    const { build } = this.e, g = gather(build, uids, this.e.mirror()), views = this.e.views(), of = (l: { uid: number }[]) => l.flatMap(p => views.get(p.uid) ?? []);
    const own = new Set(g.own.map(p => p.uid)), twins = new Set(g.twins.map(p => p.uid)), refit = unfit(views.values(), u => (own.has(u) ? 1 : twins.has(u) ? 2 : 0));
    this.one.take(of(g.own)); if (!move) this.two.take(of(g.own)); else if (g.twins.length) this.two.take(of(g.twins)); else this.two.hide();
    const hidden = move ? of([...g.own, ...g.twins, ...g.loose]) : []; for (const v of hidden) { v.group.removeFromParent(); v.group.visible = false; if (v.head) v.head.visible = false; }
    this.hand = { move, uids, g, q, grab, carry: new Map(), rest: Build.of(move ? g.stay : build.parts), t: [0, 0, 0], ok: true, both: move && g.twins.length > 0, why: null, key: '', hidden, refit }; if (!move) refit(); this.mark.hide();
    this.lay(about(pivotOf(g.own), q));
  }
  private turnHand(turn: Turn, back = false) {
    const s = this.hand!, q = after(s.q, quarterTurns(pinFor(turn, this.e.yaw(), back))); let c = s.carry.get(q); if (!c) s.carry.set(q, c = new Carry(this.e.build, s.g, q, !s.move, this.e.mirror()));
    if (c.fixed) { this.no('It cannot turn that way', c.fixed); return; } s.q = q; s.key = ''; this.e.sound.click();
  }
  /** Let go without changing anything. */
  putDown() {
    const was = this.hand; if (!was) return; this.hand = null; this.one.hide(); this.two.hide(); this.joins.show([]); if (was.move) was.refit(); this.e.tip(null);
    for (const v of was.hidden) { this.e.bench.add(v.group); v.group.visible = true; if (v.head) v.head.visible = true; } this.show();
  }
  private lay(t: V3) {
    const s = this.hand!, c = this.with(), m = { q: s.q, t }, { why, both } = c.try(t); Object.assign(s, { t, ok: !why, why, both });
    const M = motionMatrix(m); this.one.put(M); if (s.move) { if (s.both) this.two.put(motionMatrix(c.other(t))); } else { this.two.put(mirrorMatrix(this.e.build.mid).multiply(M)); this.two.show(both); }
    for (const d of [this.one, this.two]) d.fits(!why);
    if (why || (!s.rest.parts.length && !both)) { this.joins.show([]); return; } // what a click would join
    const one = c.one.parts.map((p, i): Part => ({ ...p, ...c.one.put(i, t), uid: -1 - i })), next = s.move && both ? c.next(t) : null, two = !both ? [] : next ? s.g.twins.map((p, i): Part => ({ ...p, ...next.get(p.uid), uid: -1e6 - i })) : one.map((p, i): Part => ({ ...p, ...this.e.build.mirrored(p), uid: -1e6 - i }));
    this.joins.show(across(couplings([...s.rest.parts, ...one, ...two]), u => (u <= -1e6 ? 2 : u < 0 ? 1 : 0)));
  }
  private with() { const s = this.hand!; let c = s.carry.get(s.q); if (!c) s.carry.set(s.q, c = new Carry(this.e.build, s.g, s.q, !s.move, this.e.mirror())); return c; }
  /** Every frame: keep what is in hand under the cursor. */
  hover() {
    const s = this.hand; if (!s) return; const ray = this.e.ray(), c = this.with(), held = carried(s.grab, { q: s.q, t: [0, 0, 0] });
    if (s.g.whole && s.move) { // slides over the bench at the height it has, and stops at the edges
      const k = (s.grab[1] - ray.o[1]) / ray.d[1], fit = k > 0 && k < 300 && Math.abs(ray.d[1]) > 0.02 ? this.within(c, [Math.round(ray.o[0] + ray.d[0] * k) - held[0], this.foot(c), Math.round(ray.o[2] + ray.d[2] * k) - held[2]]) : null;
      if (fit) { const key = `${s.q} ${fit}`; if (key !== s.key) { s.key = key; this.lay(fit); } }
      else if (!this.within(c, [0, this.foot(c), 0])) { s.ok = false; s.why = 'The machine is too long to lie that way on the bench'; this.one.fits(false); const M = motionMatrix({ q: s.q, t: sub(s.grab, held) }); this.one.put(M); }
    } else {
      const hit = pick(s.rest, ray), key = hit ? `${s.q} ${hit.cell} ${hit.normal} ${!!hit.part}` : s.key; if (hit && key !== s.key) { s.key = key; this.rest(c, held, hit); }
    }
    const say = s.why ?? (s.t[1] + c.one.lo[1] < 0 && !s.g.whole ? 'Click to put it here. The machine moves up to make room' : `Click to put ${s.move ? 'it' : 'a copy'} here. R, T and V turn it`);
    if (this.e.mouse.inside) this.e.tip(say, !!s.why); else this.e.tip(null);
  }
  /** The shift that leaves a whole machine as high as it was, whichever way over it is. */
  private foot(c: Carry) { return Math.min(...c.g.own.filter(p => !p.to).flatMap(cells).map(x => x[1])) - c.one.lo[1]; }
  /** Stand the group on whatever is pointed at: clear of it, or else a little further, or else nestled against it. */
  private rest(c: Carry, held: V3, hit: Hit) {
    const at = sub(add(hit.cell, hit.normal), held), n = hit.normal;
    if (!hit.part) { at[1] = Math.max(-c.one.lo[1], Math.ceil(-0.5 - liftNeeded(this.hand!.rest.parts) - (c.one.rim - 0.5) - 1e-6)); if (!Number.isFinite(at[1])) at[1] = -c.one.lo[1]; this.lay(at.map(v => v + 0) as V3); return; }
    const deep = dot(held, n) - Math.min(...c.one.parts.filter(p => defOf(p).layer !== 'link').flatMap(p => cells(p).map(q => dot(q, n)))), ways = [deep, deep + 1, deep + 2, deep + 3, ...Array.from({ length: deep }, (_, i) => deep - 1 - i)], put = (k: number) => add(at, n.map(v => v * k) as V3);
    this.lay(put(ways.find(k => !c.try(put(k)).why) ?? deep));
  }
  /** A click with something in hand. */
  drop() {
    this.hover(); const s = this.hand; if (!s) return; if (!s.ok) { this.e.sound.nope(); return; }
    const c = this.with(), { t } = s;
    if (s.move) { const before = this.pairs(s.g); if (!this.goes(s.g, { q: s.q, t })) return; this.putDown(); this.commit(c, t); this.pivot = null; this.after(s.g, s.q, before); }
    else this.e.build.rework(new Map(), c.copies(t, s.both));
    this.e.sound.click();
  }

  // ---- keeping up ----------------------------------------------------------------------------------------
  /** Undo and redo bring back parts under new numbers. If it is still the same machine, the same ones stay chosen. */
  through(step: () => boolean): boolean {
    const { build } = this.e, ids = () => build.parts.map(p => p.id).join(), was = ids(), at = build.parts.flatMap((p, i) => (this.chosen.has(p.uid) ? [i] : [])), { size } = this.chosen, did = step();
    if (did && size) this.choose(ids() === was ? at.map(i => build.parts[i].uid) : []); return did;
  }
  /** The machine changed, and has new models. */
  changed() {
    const have = new Set(this.e.build.parts.map(p => p.uid)), left = [...this.chosen].filter(u => have.has(u)); if (left.length !== this.chosen.size) { this.chosen = new Set(left); this.round++; }
    if (this.hand) { const s = this.hand; this.hand = null; if (s.move || !s.uids.every(u => have.has(u))) { this.one.hide(); this.two.hide(); } else { const p = this.e.build.parts.find(q => q.uid === s.g.own[0].uid)!; this.hold(false, s.uids, s.q, add(s.grab, sub(p.pos, s.g.own[0].pos))); } }
    this.show();
  }
  /** Each frame, while engines turn on the bench. */
  spin() { if (this.mark.on) this.mark.follow(); }
  show() {
    const { build } = this.e; this.away = this.off();
    const g = this.chosen.size ? gather(build, this.chosen, this.e.mirror()) : null; this.e.all(!!g?.whole);
    if (!g) { if (this.shown) this.e.panel(null); this.shown = ''; this.mark.hide(); return; }
    if (!this.hand) { const views = this.e.views(); this.mark.take([...g.own, ...g.twins].flatMap(p => views.get(p.uid) ?? [])); }
    this.shown = 'group'; this.e.panel(this.card(g));
  }
  private card(g: Group): Node[] {
    const n = g.own.filter(p => defOf(p).layer !== 'link').length, name = g.whole ? 'Whole machine' : n === 1 ? defOf(g.own[0]).name : `${n} parts`;
    const row = (...k: Node[]) => h('div', { className: 'row mt-9' }, ...k), says = (t: string) => h('p', { className: 'says' }, t);
    if (this.hand) return [h('h2', {}, name), says(this.hand.move ? 'In your hand. Click where it should go.' : 'A copy is in your hand. Click where it should go, as often as you like.'), turnPad((t, back) => this.turnHand(t, back)), row(key('Put it back', 'Let go (Esc)', () => this.putDown(), { cap: 'Esc' }))];
    const at = (pic: Icon, title: string, f: () => void) => key(title, '', f, { bare: true, icon: pic, className: 'min-h-36 w-auto' }), arrow = (way: Way, title: string) => at(({ away: 'up', near: 'down', left: 'left', right: 'right' } as const)[way], `${title} (Shift and ${{ away: 'W', near: 'S', left: 'A', right: 'D' }[way]})`, () => this.slide(way));
    return [h('h2', {}, name), says(g.whole ? 'Everything moves as one, chains and all.' : g.twins.length ? 'Mirror is on, so the other side does the same.' : 'These move as one.'),
      h('div', { className: 'mt-9 grid grid-cols-[1fr_1fr_1fr_4px_70px] gap-4' }, at('there', 'Spin it round (R)', () => this.turn('spin')), arrow('away', 'Away from you'), at('back', 'Spin it back (Shift and R)', () => this.turn('spin', true)), h('i', {}), key('Up', 'Up (U)', () => this.nudge([0, 1, 0]), { cap: 'U', className: 'px-4' }),
        arrow('left', 'Left'), arrow('near', 'Towards you'), arrow('right', 'Right'), h('i', {}), key('Down', 'Down (J)', () => this.nudge([0, -1, 0]), { cap: 'J', className: 'px-4' })),
      turnPad((t, back) => this.turn(t, back), undefined, ['tip', 'roll']),
      row(key('Pick up', 'Carry it with the mouse (G)', () => this.take(true)), key('Copy', 'Take another one like it (F)', () => this.take(false)), key('Remove', 'Take it off (X)', () => this.remove(), { danger: true })),
      row(...(g.whole ? [] : [key('Add what it touches', 'Also choose the parts next to these', () => this.wider()), key('Whole machine', 'Choose everything (⌘A)', () => this.all())]), key('Done', 'Let go (Esc)', () => this.letGo(), { cap: 'Esc' })),
      h('p', { className: 'says mt-9 text-label' }, 'Shift-click adds a part or leaves it out. Shift-drag draws a box round several.')];
  }
}
type Way = 'away' | 'near' | 'left' | 'right';
