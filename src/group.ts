import type { V3 } from './math.ts';
import { DIRS, add, axisOf, key } from './math.ts';
import type { Mid, Motion, Part, PartSpec } from './build.ts';
import { BOUNDS, Build, carried, cells, defOf, dirOf, discRadius, meshes, moved, quarter, reflected } from './build.ts';
import { chainEnds, isChain } from './chain.ts';
import { driveEnds, isDriveshaft, pinAxis } from './link.ts';
import { isTrack, retrack, rollersOf, trackEnds } from './track.ts';
import { called } from './parts.ts';
import { stand, staysUp } from './turning.ts';

/**
 * Moving and copying many parts at once, up to the whole machine. A move happens as a whole or not at all, and is judged by
 * the same rules as placing a single part, but only against what is near: parts that move together cannot get in each other's way.
 */
export interface Group {
  /** what was chosen, with every chain and shock absorber that has both ends on it */
  own: Part[];
  /** the same on the other side while Mirror is on; they make the mirrored move */
  twins: Part[];
  /** what stretches between something that moves and something that does not, or moves otherwise */
  loose: Part[];
  stay: Part[]; whole: boolean;
}
const isLink = (p: PartSpec) => defOf(p).layer === 'link';
const far = (p: PartSpec) => add(p.pos, p.to!);
const across = (mid: Mid, v: V3): V3 => { const o: V3 = [...v]; o[mid.axis] = -o[mid.axis] + 0; return o; };
const mirrorCell = (mid: Mid, c: V3): V3 => { const o: V3 = [...c]; o[mid.axis] = 2 * mid.at - o[mid.axis] + 0; return o; };
const cover = (id: string, cs: V3[]) => id + cs.map(key).sort().join(' ');

/** The parts at both ends of a chain, shock absorber, link or drive shaft, by uid. An axle that a drive shaft holds may well run through a beam. */
const holders = (build: Build, l: PartSpec): number[] => isDriveshaft(l) ? driveEnds(l, build.parts)?.map(e => e.part.uid) ?? [-1, -1] : [l.pos, far(l)].map(c => (isChain(l) || isTrack(l) ? build.spin : build.solid).get(key(c))?.uid ?? -1);

/** Every part's partner across the middle; itself when it sits across the middle. */
export function partners(build: Build): Map<number, Part> {
  const at = new Map<string, Part>(), out = new Map<number, Part>(), list = build.parts.filter(p => !isLink(p));
  for (const p of list) at.set(cover(p.id, cells(p)), p);
  for (const p of list) { const q = at.get(cover(p.id, cells(p).map(c => mirrorCell(build.mid, c)))); if (q) out.set(p.uid, q); }
  return out;
}
export function gather(build: Build, uids: Iterable<number>, mirror: boolean): Group {
  const chosen = new Set(uids), own = build.parts.filter(p => chosen.has(p.uid) && !isLink(p)), side = new Map(own.map(p => [p.uid, 1])), whole = own.length > 0 && own.length === build.parts.filter(p => !isLink(p)).length;
  if (mirror && !whole && own.length) { const pair = partners(build); for (const p of own) { const q = pair.get(p.uid); if (q && !side.has(q.uid)) side.set(q.uid, 2); } }
  const g: Group = { own: [], twins: [], loose: [], stay: [], whole };
  for (const p of build.parts) {
    let s = side.get(p.uid) ?? 0;
    if (isLink(p)) { const [a, b] = holders(build, p).map(u => side.get(u) ?? 0); if (a !== b) { g.loose.push(p); continue; } s = a; }
    (s === 1 ? g.own : s ? g.twins : g.stay).push(p);
  }
  return g;
}

/** The parts next to these: touching, on the same shaft, in mesh, or at the other end of a chain. */
export function around(build: Build, uids: Set<number>): Set<number> {
  const out = new Set(uids), at = new Map<string, Part[]>(), parts = build.parts.filter(p => !isLink(p)), put = (c: V3) => at.get(key(c)) ?? [];
  for (const p of parts) for (const c of cells(p)) at.set(key(c), [...put(c), p]);
  for (const p of parts) if (uids.has(p.uid)) {
    const ax = axisOf(dirOf(p)), solid = defOf(p).layer === 'solid';
    for (const c of cells(p)) { for (const q of put(c)) out.add(q.uid); for (const d of DIRS) if (solid || axisOf(d) === ax) for (const q of put(add(c, d))) if (solid === (defOf(q).layer === 'solid') || !solid || axisOf(dirOf(q)) === axisOf(d)) out.add(q.uid); }
    if (defOf(p).gear) for (const q of parts) if (meshes(p, q)) out.add(q.uid);
  }
  for (const l of build.parts) if (isLink(l)) { const [a, b] = holders(build, l); if (a >= 0 && b >= 0 && (uids.has(a) || uids.has(b))) out.add(a).add(b); }
  return out;
}

/** Parts that keep their places next to each other, with the room each one takes. */
class Block {
  parts: Part[]; room: Float64Array; lo: V3 = [Infinity, Infinity, Infinity]; hi: V3 = [-Infinity, -Infinity, -Infinity];
  /** how far down the lowest rim reaches, as the height of a stud that would reach as far */ rim = Infinity;
  private at: Map<string, number[]> | null = null;
  constructor(parts: Part[]) {
    this.parts = parts; this.room = new Float64Array(parts.length * 6);
    parts.forEach((p, i) => {
      const r = discRadius(defOf(p)), ax = axisOf(dirOf(p)), cs = cells(p), pad = isTrack(p) ? 3 : isChain(p) ? 2.7 : isLink(p) ? 1.1 : 0.65;
      for (let k = 0; k < 3; k++) {
        let lo = Infinity, hi = -Infinity; for (const c of cs) { if (c[k] < lo) lo = c[k]; if (c[k] > hi) hi = c[k]; }
        const e = r && k !== ax ? r + 0.15 : pad; this.room[i * 6 + k] = lo - e; this.room[i * 6 + 3 + k] = hi + e;
        if (!isLink(p)) { this.lo[k] = Math.min(this.lo[k], lo); this.hi[k] = Math.max(this.hi[k], hi); }
      }
      if (!isLink(p)) this.rim = Math.min(this.rim, r && ax !== 1 ? p.pos[1] + 0.5 - r : Infinity);
    });
  }
  /** This part, moved, and whatever has to be there for the rules to make sense of it. */
  take(i: number, to: Set<number>) {
    to.add(i); const p = this.parts[i]; if (!isLink(p)) return;
    if (isTrack(p)) { for (const q of rollersOf(p, this.parts)) to.add(this.parts.indexOf(q)); return; }
    if (!this.at) { this.at = new Map(); this.parts.forEach((q, k) => { if (!isLink(q)) for (const c of cells(q)) { const n = key(c), l = this.at!.get(n); if (l) l.push(k); else this.at!.set(n, [k]); } }); }
    const a = pinAxis(p), ends = [p.pos, far(p)], by = (s: number) => ends.map((c): V3 => { const o: V3 = [...c]; o[a!] += s; return o; }); // what is beside its holes decides on which side the bar of a link lies
    for (const c of a === null ? ends : [...ends, ...by(1), ...by(-1)]) for (const k of this.at.get(key(c)) ?? []) to.add(k);
  }
  put(i: number, t: V3): Part { return moved(this.parts[i], { q: 0, t }); }
}
/** Why `b`, shifted by `tb`, cannot be where it is because of `a`, shifted by `ta`. */
function clash(a: Block, ta: V3, b: Block, tb: V3): string | null {
  const d = [tb[0] - ta[0], tb[1] - ta[1], tb[2] - ta[2]], A = a.room, B = b.room;
  for (let i = 0; i < b.parts.length; i++) {
    const o = i * 6, x0 = B[o] + d[0], y0 = B[o + 1] + d[1], z0 = B[o + 2] + d[2], x1 = B[o + 3] + d[0], y1 = B[o + 4] + d[1], z1 = B[o + 5] + d[2]; let near: Set<number> | null = null;
    for (let j = 0, k = 0; j < a.parts.length; j++, k += 6) if (A[k] < x1 && A[k + 3] > x0 && A[k + 1] < y1 && A[k + 4] > y0 && A[k + 2] < z1 && A[k + 5] > z0) a.take(j, near ??= new Set());
    if (!near) continue;
    const mine = new Set<number>(); b.take(i, mine); mine.delete(i);
    const why = Build.of([...[...near].map(j => a.put(j, ta)), ...[...mine].map(j => b.put(j, tb))]).blocked(b.put(i, tb)); if (why) return why;
  }
  return null;
}

/** A group turned by so many quarters, ready to be tried in many places. `t` is always the shift that comes after turning about the origin. */
export class Carry {
  g: Group; q: number; one: Block; two: Block | null = null;
  private build: Build; private stay: Block; private mid: Mid; private copy: boolean; private held: number[][];
  /** Why these can never be turned like this, wherever they go. */ readonly fixed: string | null;
  constructor(build: Build, g: Group, q: number, copy = false, mirror = false) {
    this.build = build; this.held = g.loose.map(l => holders(build, l)); this.g = g; this.q = q; this.copy = copy; this.mid = build.mid;
    const turn = (p: Part, m: Motion): Part => { const o = moved(p, m); return q > 3 && !isLink(p) ? { ...o, rot: stand(defOf(p), o.rot) ?? o.rot } : o; };
    this.fixed = staysUp(g.own, q) ?? (g.whole && !copy && axisOf(quarter(q)[this.mid.axis]) === 1 ? 'Mirror could not follow, because its middle line would lie flat. Tip or roll it the other way' : null);
    this.one = new Block(g.own.map(p => turn(p, { q, t: [0, 0, 0] }))); this.stay = new Block(copy ? build.parts : g.stay);
    if (copy ? mirror : g.twins.length) this.two = new Block(copy ? this.one.parts.map(p => ({ ...build.mirrored(p), uid: p.uid })) : g.twins.map(p => turn(p, this.other([0, 0, 0]))));
  }
  /** The mirror image of this move. */
  other(t: V3): Motion { const f = mirrorCell(this.mid, add(carried(mirrorCell(this.mid, [0, 0, 0]), { q: this.q, t: [0, 0, 0] }), t)); return { q: reflected(this.q, this.mid.axis), t: f }; }

  /** Why the group cannot go there, and whether its mirror image goes along. */
  try(t: V3): { why: string | null; both: boolean } {
    const { one, two, stay } = this, s = across(this.mid, t), no = (why: string) => ({ why, both: !!two && !this.copy }); if (this.fixed) return no(this.fixed);
    const out = (b: Block, d: V3) => b.parts.length > 0 && (b.lo[0] + d[0] < -BOUNDS.x || b.hi[0] + d[0] > BOUNDS.x || b.lo[2] + d[2] < -BOUNDS.z || b.hi[2] + d[2] > BOUNDS.z);
    if (out(one, t)) return no(this.g.whole && !this.copy ? 'That is the edge of the workbench' : 'Outside the workbench');
    const list = [stay.lo[1], one.lo[1] + t[1]], high = Math.max(stay.hi[1], one.hi[1] + t[1]); if (high - Math.min(0, ...list) > BOUNDS.y) return no('No room: that would reach over the top of the workbench');
    let why = clash(stay, [0, 0, 0], one, t); if (why) return no(why);
    let both = !!two;
    if (two) {
      if (this.copy && this.same(t, s)) both = false;
      else {
        why = out(two, s) ? 'Outside the workbench' : clash(stay, [0, 0, 0], two, s) ?? clash(one, t, two, s);
        if (why && this.copy) { both = false; why = null; } else if (why) return no(`On the other side: ${why[0].toLowerCase()}${why.slice(1)}`);
      }
    }
    if (!this.copy && this.g.loose.length) { why = this.strain(t); if (why) return no(why); }
    return { why: null, both };
  }
  /** A copy laid across the middle is its own mirror image. */
  private same(t: V3, s: V3) {
    const a = this.one, b = this.two!; if ([0, 1, 2].some(i => a.lo[i] + t[i] !== b.lo[i] + s[i] || a.hi[i] + t[i] !== b.hi[i] + s[i])) return false;
    const all = (l: Block, d: V3) => new Set(l.parts.filter(p => !isLink(p)).flatMap(p => cells(p).map(c => p.id + key(add(c, d))))), x = all(a, t); return [...all(b, s)].every(k => x.has(k));
  }
  /** Where everything that moves ends up. */
  next(t: V3): Map<number, PartSpec> {
    const out = new Map<number, PartSpec>(), s = across(this.mid, t);
    this.one.parts.forEach((_, i) => { const p = this.one.put(i, t); out.set(p.uid, p); }); this.two?.parts.forEach((_, i) => { const p = this.two!.put(i, s); out.set(p.uid, p); });
    for (const [i, l] of this.g.loose.entries()) {
      const m: Motion = { q: this.q, t }, own = new Set(this.g.own.map(p => p.uid)), twin = new Set(this.g.twins.map(p => p.uid)), turn = { rot: l.rot };
      const [a, b] = [l.pos, far(l)].map((c, k): V3 => { const u = this.held[i][k]; if (own.has(u)) { turn.rot = moved(l, m).rot; return carried(c, m); } return twin.has(u) ? carried(c, this.other(t)) : c; });
      out.set(l.uid, this.build.drawn(l, { ...l, ...turn, pos: a, to: [b[0] - a[0], b[1] - a[1], b[2] - a[2]] }));
    }
    for (const l of this.g.loose) if (isTrack(l)) { const r = retrack(l, this.build.parts, this.build.parts.map(p => ({ ...p, ...out.get(p.uid) }))); if (r) out.set(l.uid, r); }
    return out;
  }
  /** Can what is stretched to the rest of the machine follow? */
  private strain(t: V3): string | null {
    const next = this.next(t), after = this.build.parts.map(p => ({ ...p, ...next.get(p.uid) }));
    for (const l of this.g.loose) {
      const p = after.find(q => q.uid === l.uid)!, rest = after.filter(q => q !== p);
      if (isChain(p) && !chainEnds(p, rest)) return 'A chain to the rest of the machine would not reach. Choose the gears at both its ends, or take it off first';
      if (isTrack(p) && !trackEnds(p, rest)) return 'A track needs two wheels in line. Choose all its wheels, or take it off first';
      const why = Build.of(rest).blocked(p); if (why) return `The ${called(p.id)} to the rest of the machine cannot follow. ${why}`;
    }
    return null;
  }
  /** The new parts for a copy. */
  copies(t: V3, both: boolean): PartSpec[] { const s = across(this.mid, t); return [...this.one.parts.map((_, i) => this.one.put(i, t)), ...(both ? this.two!.parts.map((_, i) => this.two!.put(i, s)) : [])]; }
  /** Where the middle line goes when the whole machine makes this move. */
  middle(t: V3): Mid { const c: V3 = [0, 0, 0]; c[this.mid.axis] = this.mid.at; const axis = axisOf(quarter(this.q)[this.mid.axis]) as 0 | 2; return { axis, at: carried(c, { q: this.q, t })[axis] + 0 }; }
}

/** A point to turn about, on this axis, that keeps everything on the grid: the middle, or as near as can be. */
export function pivotOf(parts: PartSpec[], axis: 0 | 1 | 2 = 1): V3 {
  const cs = parts.filter(p => !isLink(p)).flatMap(cells), o = [0, 1, 2].map(i => (i === axis ? 0 : (Math.min(...cs.map(c => c[i])) + Math.max(...cs.map(c => c[i]))) / 2)) as V3;
  return Number.isInteger(o[0] + o[1] + o[2]) ? o : o.map(Math.floor) as V3;
}
/** The shift that makes a turn go about this point. */
export function about(pivot: V3, q: number): V3 { const c = carried(pivot, { q, t: [0, 0, 0] }); return [pivot[0] - c[0] + 0, pivot[1] - c[1] + 0, pivot[2] - c[2] + 0]; }
