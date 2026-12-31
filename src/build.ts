import type { V3 } from './math.ts';
import { ROTS, add, apply, axisOf, key, mul, signOf } from './math.ts';
import type { PartDef } from './parts.ts';
import { PARTS, called, cellsOf, mirrorRot, sizesOf } from './parts.ts';
import { meshesAcross, tangled } from './angled.ts';
import { chainBlocked, chainEnds, chainOn, hitsChain, isChain } from './chain.ts';
import { hitsShock, isShock, shockBlocked, shockEnds } from './shock.ts';

/** `steer` is for servos; `v`, `x` and `z` are single keys, for clutches. */
export type Channel = 'drive' | 'a' | 'b' | 'c' | 'on' | 'steer' | 'v' | 'x' | 'z';
export type Spin = 'auto' | 'cw' | 'ccw';

export interface Part {
  uid: number; id: string; pos: V3; rot: number; n: number; color: number;
  channel: Channel; spin: Spin;
  /** links only: offset from the end at `pos` to the other one */
  to?: V3;
  /** which step of the part's `tune` setting is chosen */
  tune?: number;
}
export type PartSpec = Omit<Part, 'uid'>;

export const BOUNDS = { x: 14, z: 11, y: 16 };

export const defOf = (p: { id: string }): PartDef => PARTS[p.id];
/** Which way a propeller pushes when it turns forwards about its axle. */
export const bladesOf = (p: { tune?: number }) => (p.tune ? -1 : 1);
export const dirOf = (p: PartSpec): V3 => ROTS[p.rot][0];
export const cells = (p: PartSpec): V3[] => p.to ? [p.pos, add(p.pos, p.to)] : cellsOf(defOf(p), p.n).map(c => add(p.pos, apply(ROTS[p.rot], c)));
export const discRadius = (d: PartDef) => d.gear?.r ?? d.sprocket?.r ?? d.wheel?.r ?? d.prop?.r ?? 0;

export function spec(id: string, pos: V3, rot = 0, extra: Partial<PartSpec> = {}): PartSpec {
  return { id, pos, rot, n: PARTS[id].stretch?.initial ?? 1, color: 0, channel: PARTS[id].channels?.[0] ?? 'drive', spin: 'auto', ...(PARTS[id].tune ? { tune: PARTS[id].tune.initial } : {}), ...extra };
}

export class Build {
  name = 'Untitled machine';
  parts: Part[] = [];
  version = 0;
  solid = new Map<string, Part>();
  axle = new Map<string, Part>();
  spin = new Map<string, Part>();
  private next = 1;
  /** Goes up whenever a different machine comes onto the bench, so undo knows which one a step belongs to. */
  era = 0;
  private eras = 0;
  private past: { s: string; era: number }[] = [];
  private future: { s: string; era: number }[] = [];

  private index() {
    this.solid.clear(); this.axle.clear(); this.spin.clear();
    for (const p of this.parts) { const l = defOf(p).layer; if (l !== 'link') for (const c of cells(p)) this[l].set(key(c), p); }
    this.version++;
  }

  /** Returns null when the part fits, otherwise a friendly reason. */
  blocked(p: PartSpec): string | null {
    const def = defOf(p), cs = cells(p), ax = axisOf(dirOf(p));
    for (const c of cs) {
      if (Math.abs(c[0]) > BOUNDS.x || Math.abs(c[2]) > BOUNDS.z || c[1] > BOUNDS.y) return 'Outside the workbench';
      if (c[1] < 0) return 'Below the workbench';
    }
    if (def.layer === 'link') return isShock(p) ? shockBlocked(this.parts, p) : chainBlocked(this.parts, p);
    const chained = hitsChain(this.parts, p) ?? hitsShock(this.parts, p); if (chained) return chained;
    if (def.layer === 'solid') {
      for (const c of cs) {
        const k = key(c);
        if (this.solid.has(k)) return 'Something is already there';
        const a = this.axle.get(k);
        if (a && defOf(a).bends) return 'A universal joint needs that spot free to bend in';
        if (a && !bearing(p, a)) return def.id === 'beam' ? 'An axle needs to cross the beam, not run along it' : 'An axle is in the way';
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
        if (s && !bearing(s, p)) return s.id === 'beam' ? 'Axles go across beams, not along them' : `The ${called(s.id)} is in the way`;
        for (const g of this.spinning()) if (discHitsAxle(g, c, ax) || (def.bends && key(g.pos) === k)) return `The ${called(g.id)} is in the way`;
      }
      return null;
    }
    const c = cs[0];
    if (this.spin.has(key(c))) return 'Something is already on that spot';
    for (const k of this.solid.keys()) if (discHitsCell(p, parse(k))) return `Not enough room for the ${called(def.id)} to turn`;
    if (defOf(this.axle.get(key(c)) ?? p).bends) return 'Nothing can sit on a universal joint. Use the axle next to it';
    for (const [k, a] of this.axle) if (discHitsAxle(p, parse(k), axisOf(dirOf(a)))) return 'An axle is in the way';
    for (const s of this.spinning()) { const why = tangled(p, s); if (why) return why; }
    for (const s of this.spinning()) if (discsHit(p, s) && !meshesAcross(p, s)) {
      return `Too close to the ${called(s.id)}. Give them more room`;
    }
    return null;
  }

  spinning() { return this.parts.filter(p => defOf(p).layer === 'spin'); }

  private now() { return { s: this.serialize(), era: this.era }; }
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
    if (added.length) { this.past.push(before); this.future = []; }
    return added;
  }
  remove(uids: number[]) {
    if (!uids.length) return;
    this.remember();
    this.parts = this.parts.filter(p => !uids.includes(p.uid));
    this.parts = this.parts.filter(p => !isChain(p) || chainEnds(p, this.parts)); // a chain comes off with its sprocket
    this.parts = this.parts.filter(p => !isShock(p) || shockEnds(p, this.parts)); // and a shock with whatever it held
    this.index();
  }
  edit(uid: number | number[], change: Partial<Pick<Part, 'color' | 'channel' | 'spin' | 'tune'>>) {
    const list = this.parts.filter(q => [uid].flat().includes(q.uid));
    if (!list.length) return;
    this.remember(); const first = [uid].flat()[0];
    // The other one of a mirrored pair of propellers keeps blades that mirror this one's.
    for (const p of list) Object.assign(p, change, defOf(p).prop && change.tune !== undefined && p.uid !== first ? { tune: 1 - change.tune } : {}); this.version++;
  }
  /** Make stretched parts longer or shorter at one end. Returns why not, or null when it is done. */
  resize(list: { uid: number; end: 1 | -1 }[], by: number): string | null {
    const next = new Map<number, PartSpec>();
    for (const { uid, end } of list) {
      const p = this.parts.find(q => q.uid === uid), s = p && defOf(p).stretch; if (!p || !s) return 'That part has only one length';
      if (p.n + by < s.min) return 'It cannot be any shorter'; if (p.n + by > s.max) return `${s.max} is the longest there is`;
      next.set(uid, { ...p, n: p.n + by, pos: end > 0 ? p.pos : add(p.pos, mul(dirOf(p), -by)) });
    }
    const { parts, version } = this; this.parts = parts.filter(p => !next.has(p.uid)); this.index(); const why = this.trial([...next.values()]); this.parts = parts; this.index(); this.version = version; if (why) return why;
    const after = parts.map(p => ({ ...p, ...next.get(p.uid) }));
    if (after.some(p => isChain(p) && !chainEnds(p, after) || isShock(p) && !shockEnds(p, after))) return 'Something is fastened to that end';
    this.remember(); this.parts = after; this.index(); return null;
  }
  /** Swap gears for another size where they stand, keeping their chains. Returns why not, or null when it is done. */
  regear(uids: number[], id: string): string | null {
    const old = this.parts.filter(p => uids.includes(p.uid)), next = old.map(p => ({ ...p, id }));
    if (!old.length || !old.every(p => sizesOf(p.id).includes(id))) return 'That part has only one size';
    const chains = this.parts.filter(c => old.some(p => chainOn([c], p)));
    const why = this.without([...uids, ...chains.map(c => c.uid)], () => this.trial([...next, ...chains])); if (why) return why;
    this.remember(); this.parts = this.parts.map(p => next.find(q => q.uid === p.uid) ?? p); this.index(); return null;
  }
  clear() { if (this.parts.length) { this.remember(); this.parts = []; this.index(); } this.era = ++this.eras; }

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
  private go(to?: { s: string; era: number }) { if (!to) return; const { name } = this; this.load(to.s, true); if (to.era === this.era) this.name = name; this.era = to.era; }

  serialize(): string {
    return JSON.stringify({ v: 1, name: this.name, parts: this.parts.map(p => [p.id, ...p.pos, p.rot, p.n, p.color, p.channel, p.spin, ...(p.to ?? []), ...(p.tune === undefined ? [] : [p.tune])]) });
  }
  /** Loads a saved machine. Throws on anything that is not one. */
  load(text: string, keepHistory = false) {
    const d = JSON.parse(text);
    if (d?.v !== 1 || !Array.isArray(d.parts) || d.parts.length > 3000) throw new Error('Not a Gearhead machine');
    const int = (x: unknown, lo: number, hi: number) => {
      if (!Number.isInteger(x) || (x as number) < lo || (x as number) > hi) throw new Error('Not a Gearhead machine');
      return x as number;
    };
    const parts: Part[] = d.parts.map((r: unknown[]) => {
      const def = Object.hasOwn(PARTS, String(r[0])) ? PARTS[String(r[0])] : null;
      if (!def) throw new Error(`Unknown part “${String(r[0]).slice(0, 20)}”`);
      return {
        uid: this.next++, id: def.id, pos: [int(r[1], -40, 40), int(r[2], 0, 40), int(r[3], -40, 40)] as V3, rot: int(r[4], 0, 23),
        n: int(r[5], 1, 15), color: int(r[6], 0, 7),
        channel: ((def.channels ?? ['drive', 'a', 'b', 'c', 'on']).includes(r[7] as Channel) ? r[7] : def.channels?.[0] ?? 'drive') as Channel,
        spin: (['auto', 'cw', 'ccw'].includes(r[8] as string) ? r[8] : 'auto') as Spin,
        ...(def.layer === 'link' ? { to: [int(r[9], -40, 40), int(r[10], -40, 40), int(r[11], -40, 40)] as V3 } : {}),
        ...(def.tune ? { tune: def.prop && r[9] === undefined ? 0 : int(r[def.layer === 'link' ? 12 : 9], 0, def.tune.names.length - 1) } : {}),
      };
    });
    if (parts.some(p => (isChain(p) && !chainEnds(p, parts)) || (isShock(p) && !shockEnds(p, parts)))) throw new Error('Not a Gearhead machine');
    if (!keepHistory) { this.past = []; this.future = []; }
    this.name = String(d.name ?? 'Untitled machine').slice(0, 40);
    this.parts = parts; this.index();
  }
}

export const mirrored = (p: PartSpec): PartSpec => {
  const rot = mirrorRot(defOf(p), p.rot);
  const m: PartSpec = { ...p, rot, pos: [p.pos[0], p.pos[1], -p.pos[2]], ...(p.to ? { to: [p.to[0], p.to[1], -p.to[2] + 0] as V3 } : {}) };
  if (defOf(p).prop) m.tune = p.tune ? 0 : 1;
  // A stretched part may have flipped direction, so line its cells up with the reflection.
  const want = new Set(cells(p).map(c => key([c[0], c[1], -c[2]])));
  const have = cells(m);
  if (!have.every(c => want.has(key(c)))) m.pos = add(m.pos, mul(dirOf(m), -(p.n - 1)));
  return m;
};

function parse(k: string): V3 { return k.split(',').map(Number) as V3; }

/** Can this axle turn inside this solid part? */
function bearing(solid: PartSpec, axle: PartSpec) {
  if (solid.id !== 'beam' && solid.id !== 'panel') return false;
  return (solid.id === 'beam' && solid.n === 1) || axisOf(dirOf(solid)) !== axisOf(dirOf(axle));
}
function discHitsCell(disc: PartSpec, c: V3) {
  const a = axisOf(dirOf(disc));
  if (c[a] !== disc.pos[a]) return false;
  let d2 = 0;
  for (let i = 0; i < 3; i++) if (i !== a) d2 += Math.max(0, Math.abs(c[i] - disc.pos[i]) - 0.5) ** 2;
  return Math.sqrt(d2) < discRadius(defOf(disc)) - 0.05;
}
function discHitsAxle(disc: PartSpec, c: V3, axleAxis: number) {
  const a = axisOf(dirOf(disc));
  if (c[a] !== disc.pos[a]) return false;
  const o = [0, 1, 2].filter(i => i !== a);
  const d = Math.hypot(c[o[0]] - disc.pos[o[0]], c[o[1]] - disc.pos[o[1]]);
  if (d === 0) return axleAxis !== a;
  return d < discRadius(defOf(disc)) + (axleAxis === a ? 0.1 : 0.4);
}
function discsHit(p: PartSpec, q: PartSpec) {
  const a = axisOf(dirOf(p)), b = axisOf(dirOf(q)), rp = discRadius(defOf(p)), rq = discRadius(defOf(q));
  const d = [0, 1, 2].map(i => Math.abs(p.pos[i] - q.pos[i]));
  if (a === b) return d[a] === 0 && Math.hypot(...d) < rp + rq - 0.05;
  return [0, 1, 2].every(i => d[i] < (i === a ? 0.45 : rp * 0.8) + (i === b ? 0.45 : rq * 0.8));
}

/** Do two gears mesh? For parallel ones tooth counts are true to scale, so distance alone decides. */
export function meshes(p: PartSpec, q: PartSpec) {
  const g = defOf(p).gear, h = defOf(q).gear;
  if (!g || !h) return false;
  if (g.kind || h.kind) return meshesAcross(p, q);
  const a = axisOf(dirOf(p));
  if (a !== axisOf(dirOf(q)) || p.pos[a] !== q.pos[a]) return false;
  const d = Math.hypot(p.pos[0] - q.pos[0], p.pos[1] - q.pos[1], p.pos[2] - q.pos[2]);
  return Math.abs(d - g.r - h.r) < 0.06;
}
export const axisSign = (p: PartSpec) => signOf(dirOf(p));

/** How far the machine has to be lifted so nothing sinks through the bench. */
export function liftNeeded(parts: PartSpec[]) {
  let low = 0;
  for (const p of parts) {
    const r = discRadius(defOf(p));
    if (r && axisOf(dirOf(p)) !== 1) low = Math.min(low, p.pos[1] + 0.5 - r);
  }
  return -low;
}
