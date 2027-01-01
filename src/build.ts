import type { V3 } from './math.ts';
import { BOUNDS } from './benchsize.ts';
import { fitted, grown, lets, mirroredBody, shapeOf, sizeOf } from './body.ts';
import { ROTS, add, apply, axisOf, eq, key, mul, signOf } from './math.ts';
import type { PartDef } from './parts.ts';
import { PARTS, called, cellsOf, isShift, mirrorRot, sizesOf, swapsOf } from './parts.ts';
import { tyresOf } from './wheelparts.ts';
import { meshesAcross, tangled } from './angled.ts';
import { chainBlocked, chainEnds, chainOn, hitsChain, isChain } from './chain.ts';
import { THICK, hitsTrack, isTrack, retracked, rollersOf, trackBlocked, trackEnds } from './track.ts';
import { hitsShock, isShock, shockBlocked, shockEnds } from './shock.ts';
import { wantsSteady } from './pace.ts';
import { isRack, onRack } from './racks.ts';
import { rebox } from './gearbox.ts';
import { inside, isHollow } from './inbox.ts';
import { isNozzle } from './rocketparts.ts';
import { adrift, freshPin, hitsLink, isDriveshaft, isLink, isRope, keepPin, linkBlocked, pinned } from './link.ts';

/** `steer` is for servos; `v`, `x` and `z` are single keys, for clutches, locks and freewheels. */
export type Channel = 'fire' | 'drive' | 'a' | 'b' | 'c' | 'on' | 'steer' | 'v' | 'x' | 'z';
export type Spin = 'auto' | 'cw' | 'ccw';

export interface Part {
  uid: number; id: string; pos: V3; rot: number; n: number; color: number;
  channel: Channel; spin: Spin;
  /** body pieces only: height and width; `n` is the length */
  high?: number; wide?: number;
  /** links only: offset from the end at `pos` to the other one */
  to?: V3;
  /** which step of the part's `tune` setting is chosen */
  tune?: number;
  /** nozzles only: when it lights, a step of `LIGHTS_UP` in selflight.ts; nothing for on its key */
  auto?: number;
  /** links only: which way the pins point, when that does not follow from where it is (see link.ts) */
  pin?: number;
}
export type PartSpec = Omit<Part, 'uid'>;

export { BOUNDS };
/** Saved machines may lie this far out, from when nothing stopped them. */
const FAR = Math.max(40, BOUNDS.x + 10, BOUNDS.z + 10);

export const defOf = (p: { id: string }): PartDef => PARTS[p.id];
/** Which way a propeller pushes when it turns forwards about its axle. */
export const bladesOf = (p: { tune?: number }) => ((p.tune ?? 0) & 1 ? -1 : 1);
export const dirOf = (p: PartSpec): V3 => ROTS[p.rot][0];
export const cells = (p: PartSpec): V3[] => p.to ? [p.pos, add(p.pos, p.to)] : cellsOf(defOf(p), p.n, p.high, p.wide).map(c => add(p.pos, apply(ROTS[p.rot], c)));
/** Where the middle of a part is that turns on an axle: a broad wheel reaches outwards from its first stud. And how far that middle is from the middle of its outermost stud. */
export const midOf = (p: PartSpec): V3 => { const k = halfStuds(p), d = dirOf(p); return k ? [p.pos[0] + d[0] * k, p.pos[1] + d[1] * k, p.pos[2] + d[2] * k] : p.pos; };
export const halfStuds = (p: { id: string }): number => (defOf(p).wheel ? (defOf(p).cells.length - 1) / 2 : 0);
export const discRadius = (d: PartDef) => d.gear?.r ?? d.sprocket?.r ?? d.wheel?.r ?? d.prop?.r ?? 0;

export function spec(id: string, pos: V3, rot = 0, extra: Partial<PartSpec> = {}): PartSpec {
  const shape = PARTS[id].shape;
  return { id, pos, rot, n: PARTS[id].stretch?.initial ?? 1, ...(shape ? { high: shape.size[0], wide: shape.size[1] } : {}), color: 0, channel: PARTS[id].channels?.[0] ?? 'drive', spin: 'auto', ...(PARTS[id].tune ? { tune: PARTS[id].tune.initial } : {}), ...extra };
}

/** The line a machine is mirrored across. `axis` is the way across it: 2 (Z) at 0 on an empty bench, and it goes along when the whole machine is moved. */
export interface Mid { axis: 0 | 2; at: number }
/** Turned first, then shifted: where a move takes a part. `q` counts quarter turns about the vertical up to 3; from 4 on it is one of the ways of tipping it over. */
export interface Motion { q: number; t: V3 }

export class Build {
  name = 'Untitled machine';
  parts: Part[] = [];
  version = 0;
  solid = new Map<string, Part>();
  axle = new Map<string, Part>();
  spin = new Map<string, Part>();
  mid: Mid = { axis: 2, at: 0 };
  /** Lowest and highest stud in use. */
  private low = 0; private top = 0;
  /** How far everything has been raised in all, so that the view can follow. */
  raised = 0;
  /** Which move the last step was, for as long as nothing else has changed. */
  private streak: { tag: string; version: number } | null = null;
  private next = 1;
  /** Goes up whenever a different machine comes onto the bench, so undo knows which one a step belongs to. */
  era = 0;
  private eras = 0;
  private past: Moment[] = [];
  private future: Moment[] = [];

  private index() {
    this.solid.clear(); this.axle.clear(); this.spin.clear(); this.low = this.top = 0;
    for (const p of this.parts) { const l = defOf(p).layer; if (l !== 'link') for (const c of cells(p)) { this[l].set(key(c), p); if (c[1] < this.low) this.low = c[1]; else if (c[1] > this.top) this.top = c[1]; } }
    this.version++;
  }

  /** A bench with these parts on it as they are, to ask questions of. */
  static of(parts: Part[]) { const b = new Build(); b.parts = parts; b.next = Math.max(0, ...parts.map(p => p.uid)) + 1; b.index(); return b; }
  /** The same part on the other side of the machine. */
  mirrored = (p: PartSpec): PartSpec => {
    const { axis, at } = this.mid; if (axis === 2) return at ? moved(mirrored(moved(p, { q: 0, t: [0, 0, -at] })), { q: 0, t: [0, 0, at] }) : mirrored(p);
    return moved(mirrored(moved(moved(p, { q: 0, t: [-at, 0, 0] }), { q: 1, t: [0, 0, 0] })), { q: 3, t: [at, 0, 0] });
  };

  /** A link as it would be if it were put here now, with its bar outwards. */
  anew<T extends PartSpec>(p: T): T { return isLink(p) && p.to ? pinned(p, freshPin(p, this.mid)) : p; }
  /** A link that is stretched to somewhere else. Its bar stays outwards, or on the side it had if that was another one. */
  drawn<T extends PartSpec>(was: T, now: T): T { return isLink(was) && this.anew(was).pin !== was.pin ? keepPin(was, now, d => d) : this.anew(now); }

  /** Returns null when the part fits, otherwise a friendly reason. Below the bench is fine as long as the machine can be raised to make room. */
  blocked(p: PartSpec): string | null {
    const def = defOf(p), cs = cells(p), ax = axisOf(dirOf(p));
    for (const c of cs) {
      if (Math.abs(c[0]) > BOUNDS.x || Math.abs(c[2]) > BOUNDS.z || c[1] > BOUNDS.y) return 'Outside the workbench';
      if (Math.max(this.top, c[1]) - Math.min(this.low, c[1]) > BOUNDS.y) return 'No room: that would reach over the top of the workbench';
    }
    if (isLink(p) || isDriveshaft(p) || isRope(p)) return linkBlocked(this.parts, p);
    if (isTrack(p)) return trackBlocked(this.parts, p);
    if (def.layer === 'link') return isShock(p) ? shockBlocked(this.parts, p) : chainBlocked(this.parts, p);
    const chained = hitsChain(this.parts, p) ?? hitsShock(this.parts, p) ?? hitsLink(this.parts, p) ?? hitsTrack(this.parts, p); if (chained) return chained;
    if (def.layer === 'solid') {
      for (const c of cs) {
        const k = key(c);
        if (this.solid.has(k)) return 'Something is already there';
        const a = this.axle.get(k);
        if (a && defOf(a).bends) return 'A universal joint needs that spot free to bend in';
        if (a && isHollow(p)) { const why = inside(p, a); if (why) return why; } else if (a && !bearing(p, a)) return def.id === 'beam' ? 'An axle needs to cross the beam, not run along it' : 'An axle is in the way';
        for (const s of this.spinning()) if (discHitsCell(s, c)) return `The ${called(s.id)} needs room to turn`;
      }
      return null;
    }
    if (def.layer === 'axle') {
      for (const c of cs) {
        const k = key(c);
        if (this.axle.has(k)) return 'There is already an axle there';
        const s = this.solid.get(k);
        if (s && def.bends) return 'It has to bend, so it cannot go inside another part. Put it just beside';
        if (s && isHollow(s)) { const why = inside(s, p); if (why) return why; } else if (s && !bearing(s, p)) return s.id === 'beam' ? 'Axles go across beams, not along them' : `The ${called(s.id)} is in the way`;
        for (const g of this.spinning()) if (discHitsAxle(g, c, ax) || (def.bends && key(g.pos) === k)) return `The ${called(g.id)} is in the way`;
      }
      return null;
    }
    if (cs.some(c => this.spin.has(key(c)))) return 'Something is already on that spot';
    for (const k of this.solid.keys()) if (discHitsCell(p, parse(k))) return `Not enough room for the ${called(def.id)} to turn`;
    if (cs.some(c => defOf(this.axle.get(key(c)) ?? p).bends)) return 'Nothing can sit on a universal joint. Use the axle next to it';
    for (const [k, a] of this.axle) if (discHitsAxle(p, parse(k), axisOf(dirOf(a)))) return 'An axle is in the way';
    for (const s of this.parts) if (defOf(s).layer === 'spin' || defOf(s).gear?.ring) { const why = tangled(p, s); if (why) return why; }
    for (const s of this.spinning()) if (discsHit(p, s) && !meshesAcross(p, s)) {
      return `Too close to the ${called(s.id)}. Give them more room`;
    }
    return null;
  }

  /** Which way a broad wheel on this spot should reach: away from whatever holds its axle, unless there is only room the other way. */
  outward(p: PartSpec): number {
    const d = dirOf(p), a = axisOf(d), back = ROTS.findIndex(r => eq(r[0], mul(d, -1)) && eq(r[1], ROTS[p.rot][1])), far = (s: number) => { for (let i = 1; i < 16; i++) { const c: V3 = [...p.pos]; c[a] += i * s * signOf(d); if (this.solid.has(key(c))) return i; } return 16; };
    const own = far(-1), other = far(1), flip = other < own || other === own && p.pos[a] * signOf(d) < (a === this.mid.axis ? this.mid.at : 0) * signOf(d), first = flip ? back : p.rot, second = flip ? p.rot : back;
    return this.blocked({ ...p, rot: first }) && !this.blocked({ ...p, rot: second }) ? second : first;
  }
  spinning() { return this.parts.filter(p => defOf(p).layer === 'spin'); }

  private now(): Moment { return { s: this.serialize(), era: this.era, raised: this.raised }; }
  /** Raise everything until nothing is below the bench. */
  private settle() { const up = -this.low; if (up <= 0) return; this.parts = this.parts.map(p => shifted(p, [0, up, 0])); this.raised += up; this.index(); }
  /**
   * Put parts of the machine somewhere else, keeping who they are, or add some: one step, without asking whether it fits.
   * Moves with the same `tag` that follow each other count as a single step.
   */
  rework(next: Map<number, PartSpec>, added: PartSpec[] = [], how: { mid?: Mid; up?: number; tag?: string; /** lower everything again by this much, which had been raised to make room */ drop?: number } = {}): Part[] {
    if (how.tag && this.streak?.tag === how.tag && this.streak.version === this.version) this.future = []; else this.remember();
    const fresh = added.map((p): Part => ({ ...p, uid: this.next++ })), was = this.parts;
    this.parts = [...this.parts.map(p => { const q = next.get(p.uid); return q ? { ...q, uid: p.uid } : p; }), ...fresh];
    this.parts = retracked(was, this.parts, next); this.mid = how.mid ?? this.mid; this.raised += how.up ?? 0; if (how.drop) { this.parts = this.parts.map(p => shifted(p, [0, -how.drop!, 0])); this.raised -= how.drop; } this.index(); this.settle();
    if (this.past.at(-1)!.s === this.serialize()) this.past.pop(); // back where it began, so there is nothing to undo
    else if (how.tag) this.streak = { tag: how.tag, version: this.version };
    return fresh.length ? this.parts.slice(-fresh.length) : [];
  }
  private remember() { this.past.push(this.now()); if (this.past.length > 200) this.past.shift(); this.future = []; }

  /** Would all of these fit, added one after another? Returns the first reason they would not. */
  trial(specs: PartSpec[]): string | null {
    const { parts, version } = this; let why: string | null = null;
    this.parts = [...parts];
    for (const s of specs) { why = this.blocked(s); if (why) break; this.parts.push({ ...s, uid: -1 }); this.index(); }
    this.parts = parts; this.index(); this.version = version;
    return why;
  }

  /** Ask something of the machine as it would be without these parts. */
  without<T>(uids: number[], ask: () => T): T {
    const { parts, version } = this; this.parts = parts.filter(p => !uids.includes(p.uid)); this.index();
    try { return ask(); } finally { this.parts = parts; this.index(); this.version = version; }
  }

  /** Adds everything that fits, as one undo step. */
  place(specs: PartSpec[]): Part[] {
    const before = this.now();
    const added: Part[] = [];
    for (const s of specs) {
      if (this.blocked(s)) continue;
      const p: Part = { ...s, pos: [...s.pos], uid: this.next++ };
      this.parts.push(p); added.push(p); this.index();
    }
    if (!added.length) return added;
    this.past.push(before); this.future = []; this.settle();
    return this.parts.slice(-added.length);
  }
  remove(uids: number[]) {
    if (!uids.length) return;
    this.remember();
    this.parts = retracked(this.parts, this.parts.filter(p => !uids.includes(p.uid)));
    this.parts = this.parts.filter(p => !isChain(p) || chainEnds(p, this.parts)); // a chain comes off with its sprocket
    this.parts = this.parts.filter(p => !isShock(p) || shockEnds(p, this.parts)); // and a shock with whatever it held
    this.parts = this.parts.filter(p => !adrift(p, this.parts)); // links and drive shafts too
    if (!this.parts.length) this.mid = { axis: 2, at: 0 };
    this.index();
  }
  edit(uid: number | number[], change: Partial<Pick<Part, 'color' | 'channel' | 'spin' | 'tune' | 'auto'>>) {
    const list = this.parts.filter(q => [uid].flat().includes(q.uid));
    if (!list.length) return;
    this.remember(); const first = [uid].flat()[0];
    // The other one of a mirrored pair of propellers keeps blades that mirror this one's.
    for (const p of list) Object.assign(p, change, defOf(p).prop && change.tune !== undefined && p.uid !== first ? { tune: change.tune ^ 1 } : {}); this.version++;
  }
  /** Make stretched parts longer or shorter at one end. Returns why not, or null when it is done. */
  resize(list: { uid: number; end: 1 | -1; /** which size of a body piece: length, height or width */ dim?: number }[], by: number): string | null {
    const next = new Map<number, PartSpec>();
    for (const { uid, end, dim } of list) {
      const p = this.parts.find(q => q.uid === uid), s = p && defOf(p).stretch; if (!p || !s) return 'That part has only one length';
      if (shapeOf(p)) { const g = grown(p, dim ?? 0, by, end); if (typeof g === 'string') return g; next.set(uid, g); continue; }
      if (p.n + by < s.min) return 'It cannot be any shorter'; if (p.n + by > s.max) return `${s.max} is the longest there is`;
      next.set(uid, { ...p, n: p.n + by, pos: end > 0 ? p.pos : add(p.pos, mul(dirOf(p), -by)) });
    }
    return this.become(next);
  }
  /** Give parts another size or shape where they are. Returns why not, or null when it is done. */
  become(next: Map<number, PartSpec>): string | null {
    const { parts, version } = this; this.parts = parts.filter(p => !next.has(p.uid)); this.index(); const why = this.trial([...next.values()]); this.parts = parts; this.index(); this.version = version; if (why) return why;
    const after = parts.map(p => ({ ...p, ...next.get(p.uid) }));
    if (after.some(p => isChain(p) && !chainEnds(p, after) || isShock(p) && !shockEnds(p, after) || adrift(p, after))) return 'Something is fastened to that end';
    this.remember(); this.parts = after; this.index(); this.settle(); return null;
  }
  /** Swap gears for another size where they stand, keeping their chains. Returns why not, or null when it is done. */
  regear(uids: number[], id: string): string | null {
    const old = this.parts.filter(p => uids.includes(p.uid)), next = old.map((p): Part => ({ ...p, id }));
    if (!old.length || !old.every(p => sizesOf(p.id).includes(id) || tyresOf(p.id).includes(id))) return 'That part has only one size';
    if (halfStuds({ id })) for (const p of next) { const was = this.parts.find(q => q.uid === p.uid)!; if (!halfStuds(was)) p.rot = this.without(uids, () => this.outward(p)); } // a broad wheel grows away from what holds it
    const chains = this.parts.filter(c => old.some(p => chainOn([c], p)) || isTrack(c) && trackEnds(c, this.parts)?.some(p => old.includes(p)));
    const why = this.without([...uids, ...chains.map(c => c.uid)], () => this.trial([...next, ...chains])); if (why) return why;
    this.remember(); this.parts = this.parts.map(p => next.find(q => q.uid === p.uid) ?? p); this.index(); return null;
  }
  /** Put a T-box, a differential or a locking one in the place of another, one gearbox in the place of another, or a motor in the place of one of the same size, with everything still fastened to it. Returns why not, or null when it is done. */
  exchange(uids: number[], id: string): string | null {
    const old = this.parts.filter(p => uids.includes(p.uid)); if (!old.length || !old.every(p => swapsOf(p.id).includes(id))) return 'Those two do not fit in the same place';
    let next = this.parts; if (isShift(id)) for (const p of old) { const got = p.id === id ? next : rebox(next, p.uid, id, () => this.next++); if (typeof got === 'string') return got; next = got; }
    else next = next.map((p): Part => (old.includes(p) ? { ...spec(id, p.pos, p.rot, { color: p.color, ...(defOf(p).engine ? { channel: p.channel, spin: p.spin, tune: p.tune } : {}) }), uid: p.uid } : p));
    if (next.some(p => adrift(p, next) || isChain(p) && !chainEnds(p, next) || isShock(p) && !shockEnds(p, next))) return 'Something is fastened to it that would come off';
    this.remember(); this.parts = next; this.index(); this.settle(); return null;
  }
  /** Put the line that Mirror copies across somewhere else. Nothing that stands on the bench moves. */
  line(mid: Mid): boolean { if (mid.axis === this.mid.axis && mid.at === this.mid.at) return false; this.remember(); this.mid = { ...mid }; this.version++; return true; }
  clear() { if (this.parts.length) { this.remember(); this.parts = []; this.mid = { axis: 2, at: 0 }; this.index(); } else if (this.mid.at || this.mid.axis !== 2) { this.mid = { axis: 2, at: 0 }; this.version++; } this.era = ++this.eras; }

  /** Put another machine on the bench. Undo brings the old one back. */
  swap(text: string) { const before = this.now(), had = this.parts.length; this.load(text, true); if (had) this.past.push(before); this.future = []; this.era = ++this.eras; }

  /** Treat the last two changes as one, so picking a part up and putting it down undoes in one go. */
  joinLast() { if (this.past.length > 1) this.past.pop(); }

  /** Take back the last change as if it never happened: nothing to redo. */
  cancel() { this.go(this.past.pop()); }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  undo() { const s = this.past.pop(); if (s) { this.future.push(this.now()); this.go(s); } return !!s; }
  redo() { const s = this.future.pop(); if (s) { this.past.push(this.now()); this.go(s); } return !!s; }
  /** The name is not part of a step: it only changes when another machine comes back. */
  private go(to?: Moment) { if (!to) return; const { name } = this; this.load(to.s, true); if (to.era === this.era) this.name = name; this.era = to.era; this.raised = to.raised; }

  serialize(): string {
    return JSON.stringify({ v: 1, name: this.name, parts: this.parts.map(p => [p.id, ...p.pos, p.rot, p.n, p.color, p.channel, p.spin, ...(p.to ?? []), ...(p.tune === undefined ? [] : [p.tune]), ...(p.pin ? [p.pin] : []), ...(p.auto ? [p.auto] : []), ...(shapeOf(p) ? sizeOf(p).slice(1) : [])]), ...(this.mid.axis === 2 && !this.mid.at ? {} : { mid: [this.mid.axis, this.mid.at] }) });
  }
  /** Loads a saved machine. Throws on anything that is not one. */
  load(text: string, keepHistory = false) {
    const d = JSON.parse(text);
    if (d?.v !== 1 || !Array.isArray(d.parts) || d.parts.length > 3000) throw new Error('Not a Gearhead machine');
    const int = (x: unknown, lo: number, hi: number) => {
      if (!Number.isInteger(x) || (x as number) < lo || (x as number) > hi) throw new Error('Not a Gearhead machine');
      return x as number;
    };
    const sizes = (id: string, ...s: unknown[]) => { const [n, high, wide] = s.map(x => int(x, 1, 15)), f = fitted(id, [n, high, wide]); if (f[0] !== n || f[1] !== high || f[2] !== wide) throw new Error('Not a Gearhead machine'); return { high, wide }; };
    const parts: Part[] = d.parts.map((r: unknown[]) => {
      const def = Object.hasOwn(PARTS, String(r[0])) ? PARTS[String(r[0])] : null;
      if (!def) throw new Error(`Unknown part “${String(r[0]).slice(0, 20)}”`);
      return {
        uid: this.next++, id: def.id, pos: [int(r[1], -FAR, FAR), int(r[2], 0, BOUNDS.y), int(r[3], -FAR, FAR)] as V3, rot: int(r[4], 0, 23),
        n: int(r[5], 1, 15), color: int(r[6], 0, 7),
        channel: ((def.channels ?? ['drive', 'a', 'b', 'c', 'on']).includes(r[7] as Channel) ? r[7] : def.channels?.[0] ?? 'drive') as Channel,
        spin: (['auto', 'cw', 'ccw'].includes(r[8] as string) ? r[8] : 'auto') as Spin,
        ...(def.layer === 'link' ? { to: [int(r[9], -2 * FAR, 2 * FAR), int(r[10], -2 * FAR, 2 * FAR), int(r[11], -2 * FAR, 2 * FAR)] as V3 } : {}),
        ...(def.tune ? { tune: (def.prop || def.engine) && r[9] === undefined ? 0 : int(r[def.layer === 'link' ? 12 : 9], 0, def.tune.names.length - 1) } : {}),
        ...(isNozzle(def.id) && r[10] ? { auto: int(r[10], 1, 4) } : {}),
        ...(def.shape ? sizes(def.id, r[5], r[def.tune ? 10 : 9], r[def.tune ? 11 : 10]) : {}),
        ...(isLink(def) && r[13] !== undefined ? { pin: int(r[13], -4, 4) || int(null, 0, 0) } : {}),
      };
    });
    if (parts.some(p => (isChain(p) && !chainEnds(p, parts)) || (isShock(p) && !shockEnds(p, parts)) || (isTrack(p) && !trackEnds(p, parts)) || adrift(p, parts))) throw new Error('Not a Gearhead machine');
    // Saved before engines had a setting: work out which ones it is Steady for.
    if (parts.some((p, i) => defOf(p).engine && d.parts[i][9] === undefined)) { const steady = wantsSteady(parts); parts.forEach((p, i) => { if (defOf(p).engine && d.parts[i][9] === undefined && steady.has(p.uid)) p.tune = 1; }); }
    if (!keepHistory) { this.past = []; this.future = []; }
    this.name = String(d.name ?? 'Untitled machine').slice(0, 40);
    const [axis, at] = Array.isArray(d.mid) ? d.mid : [2, 0], good = (axis === 0 || axis === 2) && Number.isInteger(at * 2) && Math.abs(at) <= FAR;
    this.mid = good ? { axis, at } : { axis: 2, at: 0 }; this.parts = parts; this.index();
  }
}
interface Moment { s: string; era: number; raised: number }

const FLAT = [[1, 0, 0], [0, 0, -1], [-1, 0, 0], [0, 0, 1]].map(d => ROTS.findIndex(r => eq(r[0], d as V3) && r[1][1] === 1)), QUARTERS = [...FLAT, ...ROTS.map((_, i) => i).filter(i => !FLAT.includes(i))];
export const quarter = (q: number) => ROTS[QUARTERS[q]];
const which = (f: (v: V3) => V3) => QUARTERS.findIndex(i => eq(ROTS[i][0], f([1, 0, 0])) && eq(ROTS[i][1], f([0, 1, 0])));
/** First `a`, then `b`; the way back; and the same turn as it is seen in the mirror. */
export const after = (a: number, b: number) => which(v => apply(quarter(b), apply(quarter(a), v)));
export const undone = (q: number) => QUARTERS.findIndex((_, i) => after(q, i) === 0);
export const reflected = (q: number, axis: 0 | 2) => { const f = (v: V3) => v.map((x, i) => (i === axis ? -x + 0 : x)) as V3; return which(v => f(apply(quarter(q), f(v)))); };
const TURNED = QUARTERS.map(q => ROTS.map(r => ROTS.findIndex(s => [0, 1].every(i => eq(s[i], apply(ROTS[q], r[i]))))));
export const carried = (c: V3, m: Motion): V3 => add(apply(ROTS[QUARTERS[m.q]], c), m.t);
const shifted = <T extends PartSpec>(p: T, by: V3): T => ({ ...p, pos: add(p.pos, by) });
/** The part after a move. An engine told to turn one way about its axle keeps turning that way round, seen from the machine. */
export function moved<T extends PartSpec>(p: T, m: Motion): T {
  const flip = p.spin !== 'auto' && defOf(p).engine && signOf(apply(ROTS[QUARTERS[m.q]], mul(dirOf(p), signOf(dirOf(p))))) < 0;
  const to = { ...p, pos: carried(p.pos, m), rot: TURNED[m.q][p.rot], ...(p.to ? { to: apply(ROTS[QUARTERS[m.q]], p.to) } : {}), ...(flip ? { spin: p.spin === 'cw' ? 'ccw' : 'cw' } : {}) };
  return isLink(p) && p.to ? keepPin(p, to, d => apply(ROTS[QUARTERS[m.q]], d)) : to;
}

export const mirrored = (p: PartSpec): PartSpec => {
  const rot = mirrorRot(defOf(p), p.rot); if (shapeOf(p)) return mirroredBody(p, rot);
  const m: PartSpec = { ...p, rot, pos: [p.pos[0], p.pos[1], -p.pos[2]], ...(p.to ? { to: [p.to[0], p.to[1], -p.to[2] + 0] as V3 } : {}) };
  if (defOf(p).prop) m.tune = (p.tune ?? 0) ^ 1;
  if (isLink(p) && p.to) return keepPin(p, m, d => [d[0], d[1], -d[2] + 0]);
  // A stretched part may have flipped direction, so line its cells up with the reflection.
  const want = new Set(cells(p).map(c => key([c[0], c[1], -c[2]])));
  const have = cells(m);
  if (!have.every(c => want.has(key(c)))) m.pos = add(m.pos, mul(dirOf(m), -(p.n - 1)));
  return m;
};

function parse(k: string): V3 { return k.split(',').map(Number) as V3; }

/** Can this axle turn inside this solid part? */
export function bearing(solid: PartSpec, axle: PartSpec) {
  if (shapeOf(solid)) return lets(solid, axisOf(dirOf(axle)));
  if (solid.id !== 'beam' && solid.id !== 'panel') return false;
  return (solid.id === 'beam' && solid.n === 1) || axisOf(dirOf(solid)) !== axisOf(dirOf(axle));
}
/** Is this stud in none of the planes that the disc turns in? */
const beside = (disc: PartSpec, a: number, c: V3) => { const k = halfStuds(disc); return k ? Math.abs(c[a] - midOf(disc)[a]) > k + 0.01 : c[a] !== disc.pos[a]; };
function discHitsCell(disc: PartSpec, c: V3) {
  const a = axisOf(dirOf(disc));
  if (beside(disc, a, c)) return false;
  let d2 = 0;
  for (let i = 0; i < 3; i++) if (i !== a) d2 += Math.max(0, Math.abs(c[i] - disc.pos[i]) - 0.5) ** 2;
  return Math.sqrt(d2) < discRadius(defOf(disc)) - 0.05;
}
function discHitsAxle(disc: PartSpec, c: V3, axleAxis: number) {
  const a = axisOf(dirOf(disc));
  if (beside(disc, a, c)) return false;
  const o = [0, 1, 2].filter(i => i !== a);
  const d = Math.hypot(c[o[0]] - disc.pos[o[0]], c[o[1]] - disc.pos[o[1]]);
  if (d === 0) return axleAxis !== a;
  return d < discRadius(defOf(disc)) + (axleAxis === a ? 0.1 : 0.4);
}
function discsHit(p: PartSpec, q: PartSpec) {
  const a = axisOf(dirOf(p)), b = axisOf(dirOf(q)), rp = discRadius(defOf(p)), rq = discRadius(defOf(q)), kp = halfStuds(p), kq = halfStuds(q), P = midOf(p), Q = midOf(q);
  const d = [0, 1, 2].map(i => Math.abs(P[i] - Q[i]));
  if (a === b) return d[a] < kp + kq + 0.99 && Math.hypot(...d.filter((_, i) => i !== a)) < rp + rq - 0.05;
  return [0, 1, 2].every(i => d[i] < (i === a ? 0.45 + kp : rp * 0.8) + (i === b ? 0.45 + kq : rq * 0.8));
}

/** Do two gears mesh, or a gear and a rack? For parallel ones tooth counts are true to scale, so distance alone decides. */
export function meshes(p: PartSpec, q: PartSpec) {
  const g = defOf(p).gear, h = defOf(q).gear;
  if (!g || !h) return (isRack(p) || isRack(q)) && onRack(p, q);
  if (g.kind || h.kind) return meshesAcross(p, q);
  const a = axisOf(dirOf(p));
  if (a !== axisOf(dirOf(q)) || p.pos[a] !== q.pos[a]) return false;
  const d = Math.hypot(p.pos[0] - q.pos[0], p.pos[1] - q.pos[1], p.pos[2] - q.pos[2]);
  return Math.abs(d - g.r - h.r) < 0.06;
}
export const axisSign = (p: PartSpec) => signOf(dirOf(p));

/** A track under a wheel lifts it by its thickness. */
const under = (parts: PartSpec[]) => { const on = new Set(parts.filter(isTrack).flatMap(t => rollersOf(t, parts))); return (p: PartSpec) => (on.has(p) ? THICK : 0); };
/** How far the machine has to be lifted so nothing sinks through the bench. */
export function liftNeeded(parts: PartSpec[]) {
  let low = 0; const track = under(parts);
  for (const p of parts) {
    const r = discRadius(defOf(p));
    if (r && axisOf(dirOf(p)) !== 1) low = Math.min(low, p.pos[1] + 0.5 - r - track(p));
  }
  return -low;
}

/** How far to raise the machine to stand it on the ground: like `liftNeeded`, but a machine that was built up in the air comes down. */
export function standing(parts: PartSpec[]) {
  let low = Infinity; const track = under(parts);
  for (const p of parts) if (defOf(p).layer !== 'link') { const r = discRadius(defOf(p)); low = Math.min(low, r && axisOf(dirOf(p)) !== 1 ? p.pos[1] + 0.5 - r - track(p) : Math.min(...cells(p).map(c => c[1]))); }
  return low === Infinity || low < 0.5 ? liftNeeded(parts) : -low;
}
