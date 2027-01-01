import type { V3 } from './math.ts';
import { add, apply, axisOf, cross, dot, eq, key, len, mul, sub, ROTS } from './math.ts';
import type { Build, Mid, Part, PartSpec } from './build.ts';
import { cells, defOf, dirOf, discRadius, halfStuds, midOf, spec } from './build.ts';
import { chainEnds, isChain, nearest, strands, toBox, toStrand } from './chain.ts';
import type { Joint } from './drivetrain.ts';
import { compile } from './drivetrain.ts';
import { called, shaftAt } from './parts.ts';
import type { Hit, Ray } from './placement.ts';
import type { ShockProposal } from './shock.ts';
import { SHOCK_MAX, SHOCK_MIN, proposeShock, studAt } from './shock.ts';

/**
 * Parts stretched between two places at any angle, stored like a shock absorber: `pos` is one end and `to` the way to the other.
 * A link is a solid bar with a pin through a hole at each end. A drive shaft passes turning on between two shafts that need not
 * line up: it bends at both ends and slides in and out, and holds nothing.
 */
export const isLink = (p: { id: string }) => p.id === 'link';
/** A link whose ends are bolted on and never turn: it makes one rigid piece of what it joins; see drivetrain.ts. */
export const FIXED = 2, isFixed = (p: { id: string; tune?: number }) => isLink(p) && p.tune === FIXED;
export const isDriveshaft = (p: { id: string }) => p.id === 'driveshaft';
/** Tied to solid parts like a link, but it only pulls; see works.ts. */
export const isRope = (p: { id: string }) => p.id === 'rope';
export const ROPE_MAX = 30;
export const LINK_MIN = 1.4, LINK_MAX = 12, SHAFT_MIN = 2, SHAFT_MAX = 10;
const THICK = 0.13, ASIDE = 0.6, BEND = 0.5;

// ---- a link's pins ----------------------------------------------------------------------------------
/** The grid axis the pins lie along, or null when the bar slants all three ways and has to swivel. A fixed link lies where one with pins would. */
export function pinAxis(p: PartSpec): 0 | 1 | 2 | null {
  if (!p.to || p.tune && !isFixed(p)) return null;
  const [a] = pinOrder(p); return p.to[a] === 0 ? a : null;
}
/**
 * Which way the pins point and which side of its holes the bar lies on follow from where a link is put. They have to stay as they
 * are when the machine is moved or turned, so a link that would no longer come out the same remembers it: `pin` is the axis plus
 * one, below zero for the side towards the lower end; 4 is upright too, but tries the other level way first when that fails.
 */
type Pin = number;
const LEVEL_FIRST = [0, 2, 1] as const; // so an arm goes up and down
/** Where the pins of a link put here would point: outwards from the middle of the machine. */
export function freshPin(p: PartSpec, mid: Mid = { axis: 2, at: 0 }): Pin {
  const order = mid.axis === 2 ? LEVEL_FIRST : [2, 0, 1] as const, a = order.find(i => p.to![i] === 0) ?? order[0]; if (a === 1) return mid.axis === 2 ? 2 : 4;
  return (a + 1) * (Math.sign(p.pos[a] - (a === mid.axis ? mid.at : 0)) || 1);
}
const pinOf = (p: PartSpec): Pin => { const a = Math.abs(p.pin ?? 0) - 1; return p.pin && (p.to![a === 3 ? 1 : a] === 0 || p.to!.every(x => x)) ? p.pin : freshPin(p); };
/** Every way the pins could point, the likeliest first. */
export function pinOrder(p: PartSpec): (0 | 1 | 2)[] { const n = pinOf(p), a = Math.abs(n) - 1; return a === 3 ? [1, 2, 0] : a === 0 ? [0, 2, 1] : a === 2 ? [2, 0, 1] : [1, 0, 2]; }
/** The same link with its pins this way, written down only when its place does not say so already. */
export function pinned<T extends PartSpec>(p: T, pin: Pin): T { if (p.to!.every(x => x)) pin = Math.abs(pin); const { pin: _, ...q } = p; return (pin === freshPin(p) || pin === Math.abs(freshPin(p)) && p.to!.every(x => x) ? q : { ...q, pin }) as T; }
/** `now` is where a move or a mirror takes `was`; `way` does the same to a direction. */
export function keepPin<T extends PartSpec>(was: PartSpec, now: T, way: (d: V3) => V3): T {
  const n = pinOf(was), [i, j] = pinOrder(was), d: V3 = [0, 0, 0], next: V3 = [0, 0, 0]; d[i] = Math.sign(n); next[i === 1 ? j : 2 - i] = 1;
  const e = way(d), a = axisOf(e); return pinned(now, (a === 1 && axisOf(way(next)) === 2 ? 4 : a + 1) * Math.sign(e[a]));
}
/** Which side of its two holes the bar lies on, along the pins: outwards, unless something is there already. 0 is right between them. */
export function linkSide(p: PartSpec, parts: PartSpec[] = []): number {
  const a = pinAxis(p); if (a === null) return 0;
  const first = Math.sign(pinOf(p)), full = (s: number) => parts.some(q => defOf(q).layer !== 'link' && cells(q).some(c => [p.pos, add(p.pos, p.to!)].some(e => c[a] === e[a] + s && [0, 1, 2].every(i => i === a || c[i] === e[i]))));
  return [first, -first].find(s => !full(s)) ?? 0;
}
type Line = [V3, V3];
/** The bar itself, or the visible part of a drive shaft. */
export function spanLine(p: PartSpec, parts: PartSpec[]): Line {
  const end = add(p.pos, p.to!), a = isLink(p) ? pinAxis(p) : null, side = a === null ? 0 : linkSide(p, parts), off: V3 = [0, 0, 0]; if (a !== null) off[a] = side * ASIDE;
  const cut = side ? [0, 0, 0] as V3 : mul(p.to!, 0.55 / len(p.to!));
  return [add(add(p.pos, cut), off), add(sub(end, cut), off)];
}

// ---- where the ends may go ----------------------------------------------------------------------------
const solidAt = <T extends PartSpec>(parts: T[], c: V3) => parts.find(p => defOf(p).layer === 'solid' && cells(p).some(x => eq(x, c)));
export interface ShaftEnd<T> { part: T; /** which of its shafts */ i: number; axis: 0 | 1 | 2 }
/** The shaft a drive shaft can take hold of in this stud, when it leaves towards `to`: the end of an axle, or the shaft of an engine, differential and so on. */
export function shaftEnd<T extends PartSpec>(parts: T[], c: V3, to: V3 | null): ShaftEnd<T> | null {
  let best: ShaftEnd<T> | null = null, most = -Infinity;
  for (const p of parts) {
    const def = defOf(p), R = ROTS[p.rot]; if (def.layer !== 'axle' && def.layer !== 'solid' || def.bends) continue;
    const on = def.id === 'axle' ? [{ at: 0, d: -1 }, { at: p.n - 1, d: 1 }].filter(e => eq(add(p.pos, mul(dirOf(p), e.at)), c)).map(e => ({ i: 0, ports: [mul(dirOf(p), e.d)] })) : def.shafts.flatMap((s, i) => (eq(add(p.pos, apply(R, s.cell)), c) ? [{ i: shaftAt(def, i), ports: s.ports.map(v => apply(R, v)) }] : []));
    for (const s of on) for (const d of s.ports) { const k = to ? dot(d, to) : 0; if (k > most) { most = k; best = { part: p, i: s.i, axis: axisOf(d) }; } }
  }
  return best && (!to || most > 0) ? best : null;
}
/** What holds each end, or null if it cannot stay on as given. */
export function linkEnds<T extends PartSpec>(p: PartSpec, parts: T[]): [T, T] | null {
  if (!p.to || len(p.to) < LINK_MIN || len(p.to) > (isRope(p) ? ROPE_MAX : LINK_MAX)) return null;
  const a = solidAt(parts, p.pos), b = solidAt(parts, add(p.pos, p.to)); return a && b && a !== b ? [a, b] : null;
}
export function driveEnds<T extends PartSpec>(p: PartSpec, parts: T[]): [ShaftEnd<T>, ShaftEnd<T>] | null {
  if (!p.to || len(p.to) < SHAFT_MIN || len(p.to) > SHAFT_MAX) return null;
  const a = shaftEnd(parts, p.pos, p.to), b = shaftEnd(parts, add(p.pos, p.to), mul(p.to, -1)); return a && b && a.part !== b.part && a.axis === b.axis ? [a, b] : null;
}
/** A link or drive shaft that has lost what it held on to. */
export const adrift = (p: PartSpec, parts: PartSpec[]) => isLink(p) || isRope(p) ? !linkEnds(p, parts) : isDriveshaft(p) && !driveEnds(p, parts);

function touches(l: Line, p: PartSpec, gap: number, held: V3[]): boolean {
  const def = defOf(p), a = axisOf(dirOf(p)); if (def.layer === 'link') return false;
  if (def.layer === 'spin') {
    const r = discRadius(def), w = def.wheel ? 0.42 + halfStuds(p) : 0.25, mid = midOf(p);
    return nearest(l, x => { const o = sub(x, mid), h = Math.max(0, Math.abs(o[a]) - w); o[a] = 0; return Math.hypot(h, Math.max(0, len(o) - r)); }) < gap;
  }
  const e: V3 = def.layer === 'axle' ? [0.18, 0.18, 0.18] : [0.42, 0.42, 0.42]; if (def.layer === 'axle') e[a] = 0.5;
  return cells(p).some(c => !held.some(h => len(sub(h, c)) < 1.1) && nearest(l, x => toBox(x, c, e)) < gap);
}
const spans = (parts: PartSpec[]) => parts.filter(p => (isLink(p) || isDriveshaft(p) || isRope(p)) && p.to);
const apartOf = (a: Line, b: Line) => nearest(a, x => toStrand(x, b));

/** Why a link or drive shaft cannot go here, in plain words. */
export function linkBlocked(parts: Part[], s: PartSpec): string | null {
  const far = s.to ? add(s.pos, s.to) : s.pos, d = s.to ? len(s.to) : 0;
  if (isLink(s) || isRope(s)) {
    const a = solidAt(parts, s.pos), b = solidAt(parts, far);
    if (!a || !b) return isRope(s) ? 'A rope needs a solid part to tie to at each end' : 'A link needs a beam or box to pin to at each end';
    if (a === b) return `Both ends are on the same ${defOf(a).name.toLowerCase()}. Pick another part`;
    if (d < LINK_MIN) return 'These two already touch, so they hold each other';
    if (d > (isRope(s) ? ROPE_MAX : LINK_MAX)) return isRope(s) ? `Too far apart. A rope reaches ${ROPE_MAX} studs` : `Too far apart. A link reaches ${LINK_MAX} studs`;
  } else {
    const a = shaftEnd(parts, s.pos, s.to ?? null), b = shaftEnd(parts, far, s.to ? mul(s.to, -1) : null);
    if (!a || !b) return 'A drive shaft needs the end of an axle or an engine’s shaft at each end, facing each other';
    if (a.part === b.part) return 'Both ends are on the same shaft';
    if (a.axis !== b.axis) return 'Both shafts have to point the same way. Bevel gears or a corner box turn a corner';
    if (d < SHAFT_MIN) return 'Too close together. It needs some room to bend';
    if (d > SHAFT_MAX) return `Too far apart. A drive shaft reaches ${SHAFT_MAX} studs`;
    if (Math.abs(s.to![a.axis]) < d * BEND) return 'Too sharp a bend. Move the ends further apart, or closer to one line';
  }
  if (parts.some(q => q.id === s.id && q.to && (eq(q.pos, s.pos) && eq(add(q.pos, q.to), far) || eq(q.pos, far) && eq(add(q.pos, q.to), s.pos)))) return `There is already a ${called(s.id)} there`;
  const l = spanLine(s, parts);
  for (const p of parts) {
    if (isChain(p)) { const e = chainEnds(p, parts); if (e && strands(e).some(t => nearest(l, x => toStrand(x, t)) < 0.3)) return 'A chain is in the way'; }
    else if (isDriveshaft(p) && p.to) { if (apartOf(l, spanLine(p, parts)) < 0.25) return 'The drive shaft is in the way'; }
    else if (isRope(s) && isRope(p)) continue; // several may meet on one hook
    else if (isDriveshaft(s) && isLink(p) && p.to) { if (apartOf(l, spanLine(p, parts)) < 0.25) return 'The link is in the way'; }
    else if (touches(l, p, THICK, [s.pos, far])) return `The ${called(p.id)} is in the way`;
  }
  return null;
}
/** Would this new part sit in the way of a link or drive shaft that is already there? */
export function hitsLink(parts: Part[], p: PartSpec): string | null {
  const s = spans(parts).find(s => touches(spanLine(s, parts), p, THICK, [s.pos, add(s.pos, s.to!)])); return s ? `A ${called(s.id)} runs through there` : null;
}
export const chainHitsLink = (parts: Part[], run: Line[]) => spans(parts).some(s => run.some(t => apartOf(spanLine(s, parts), t) < 0.3));

/** Closest hit of a ray on a link or drive shaft. */
export function pickLink(s: PartSpec, ray: Ray, parts: PartSpec[]): number | null {
  if (!s.to) return null;
  const [p, q] = spanLine(s, parts), d = sub(q, p), w = sub(p, ray.o), b = dot(d, ray.d), D = dot(d, d), R = dot(ray.d, ray.d), den = D * R - b * b;
  const k = den < 1e-6 ? 0 : Math.max(0, Math.min(1, (b * dot(w, ray.d) - R * dot(w, d)) / den)), at = add(p, mul(d, k)), t = dot(sub(at, ray.o), ray.d) / R;
  return t > 0 && len(sub(at, add(ray.o, mul(ray.d, t)))) < 0.28 ? t - 0.2 / Math.sqrt(R) : null;
}

/** How advice begins about a joint or spring that a fixed link holds still. */
export const FROZEN = 'A fixed link';
// ---- how the ends hold ----------------------------------------------------------------------------------
export interface LinkHold { part: Part; a: number; b: number; /** pins hold the piece upright along this axis; null: the bar only keeps the distance */ pin: V3 | null }
/** Rows of a small linear model of how pieces can move, kept independent of each other. */
export class Freedom {
  rows: Float64Array[] = []; size: number;
  constructor(bodies: number) { this.size = bodies * 6; }
  /** What is left of a row that the others do not already say. */
  private rest(r: Float64Array, more: Float64Array[]) { for (let pass = 0; pass < 2; pass++) for (const q of [...this.rows, ...more]) { let s = 0; for (let i = 0; i < r.length; i++) s += q[i] * r[i]; if (s) for (let i = 0; i < r.length; i++) r[i] -= s * q[i]; } let l = 0; for (const x of r) l += x * x; return Math.sqrt(l); }
  fresh(list: Float64Array[]): Float64Array[] { const out: Float64Array[] = []; for (const row of list) { const r = row.slice(), l = this.rest(r, out); if (l > 1e-5) { for (let i = 0; i < r.length; i++) r[i] /= l; out.push(r); } } return out; }
  add(list: Float64Array[]) { this.rows.push(...this.fresh(list)); }
  point(a: number, b: number, at: V3, d: V3) { const r = new Float64Array(this.size), c = cross(at, d); for (let i = 0; i < 3; i++) { r[a * 6 + i] -= d[i]; r[a * 6 + 3 + i] -= c[i]; r[b * 6 + i] += d[i]; r[b * 6 + 3 + i] += c[i]; } return this.unit(r); }
  twist(a: number, b: number, d: V3) { const r = new Float64Array(this.size); for (let i = 0; i < 3; i++) { r[a * 6 + 3 + i] -= d[i]; r[b * 6 + 3 + i] += d[i]; } return this.unit(r); }
  private unit(r: Float64Array) { const l = Math.hypot(...r) || 1; return r.map(x => x / l); }
  /** Can this place on b still move against a? A piece that only spins about the line of its own holes stands still there. */
  sways(a: number, b: number, at: V3) { return this.fresh(X3.map(d => this.point(a, b, at, d))).length > 0; }
  /** The largest movement that b still has against a: which way its middle goes, and how it turns. Null when it is held firm. */
  motion(a: number, b: number, mid: V3): { goes: V3; turns: V3 } | null {
    let best: { goes: V3; turns: V3 } | null = null, most = 1e-3;
    for (const r of X3.flatMap(d => [this.point(a, b, mid, d), this.twist(a, b, d)])) {
      this.rest(r, []); const diff = (o: number): V3 => [0, 1, 2].map(i => r[b * 6 + o + i] - r[a * 6 + o + i]) as V3, turns = diff(3), goes = add(diff(0), cross(turns, mid)), l = len(goes) + 2 * len(turns);
      if (l > most) { most = l; best = { goes: mul(goes, 1 / l), turns: mul(turns, 1 / l) }; }
    }
    return best;
  }
  /** In how many ways b can still move against a, once these rows count as well. */
  loose(a: number, b: number, more: Float64Array[] = []) { const extra = this.fresh(more), was = this.rows; this.rows = [...was, ...extra]; const n = this.fresh(X3.flatMap(d => [this.point(a, b, [0, 0, 0], d), this.twist(a, b, d)])).length; this.rows = was; return n; }
}
const X3: V3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/**
 * A real pin keeps a bar from tipping sideways, which is what lets a single pair of links carry a wheel. But where links close
 * a loop, or a steering rod has to follow a wheel up and down, stiff pins would lock everything up, so there the ends swivel.
 * This works out which is which, so that the player need not: a piece gets pins from the first link that ties it on, if it needs them.
 */
export function holdLinks(list: { part: Part; a: number; b: number }[], joints: Joint[], bodies: number): { holds: LinkHold[]; free: Freedom } {
  const free = new Freedom(bodies), group = Array.from({ length: bodies }, (_, i) => i), tie = (a: number, b: number) => { const g = group[a], h = group[b]; group.forEach((x, i) => { if (x === h) group[i] = g; }); };
  for (const j of joints) {
    const ax = axisOf(j.about), at = j.part.pos; tie(j.a, j.b);
    free.add(X3.flatMap((d, i) => [...(j.kind === 'slide' && i === ax ? [] : [free.point(j.a, j.b, at, d)]), ...(i !== ax || j.kind === 'slide' || j.kind === 'servo' ? [free.twist(j.a, j.b, d)] : [])]));
  }
  for (const l of list) if (l.a !== l.b) free.add([free.point(l.a, l.b, l.part.pos, l.part.to!)]);
  const holds = list.map((l): LinkHold => {
    if (l.a === l.b || l.part.tune || group[l.a] === group[l.b] || free.loose(l.a, l.b) <= 1) { if (!l.part.tune && l.a !== l.b) tie(l.a, l.b); return { ...l, pin: null }; }
    const ways = pinOrder(l.part).filter(x => [0, 1, 2].some(k => k !== x && l.part.to![k])).map(i => X3[i]);
    const rows = (n: V3) => [free.point(l.a, l.b, add(l.part.pos, l.part.to!), n), ...X3.filter(d => !dot(d, n)).map(d => free.twist(l.a, l.b, d))];
    const pin = ways.find(n => free.loose(l.a, l.b, rows(n)) >= 1) ?? null;
    tie(l.a, l.b); if (pin) free.add(rows(pin)); return { ...l, pin };
  });
  return { holds, free };
}

// ---- the tools ------------------------------------------------------------------------------------------
/** The stud that a link or drive shaft could take hold of under the cursor. */
export function endAt(build: Build, id: string, hit: Hit | null): V3 | null {
  if (id !== 'driveshaft') return studAt(build, hit);
  if (!hit?.part) return null;
  // Anywhere on an axle means its nearest end.
  if (hit.part.id === 'axle') { const p = hit.part, far = add(p.pos, mul(dirOf(p), p.n - 1)); return len(sub(hit.cell, p.pos)) <= len(sub(hit.cell, far)) ? p.pos : far; }
  if (shaftEnd(build.parts, hit.cell, null)) return hit.cell;
  // On a wheel or gear, take the axle it sits on.
  const on = defOf(hit.part).layer === 'spin' ? build.axle.get(key(hit.part.pos)) : undefined; return on ? endAt(build, id, { ...hit, part: on }) : null;
}
let last: { key: string; build: Build; out: ShockProposal } | null = null;
/** What the link or drive shaft tool would do here. With no `from`, that is choosing the first end. */
export function proposeLink(build: Build, id: string, from: V3 | null, hit: Hit | null, ends = 0): ShockProposal {
  const k = JSON.stringify([build.version, id, from, hit?.part?.uid, hit?.cell, ends]);
  if (last?.build !== build || last.key !== k) last = { key: k, build, out: work(build, id, from, hit, ends) };
  return last.out;
}
function work(build: Build, id: string, from: V3 | null, hit: Hit | null, ends: number): ShockProposal {
  const bar = id === 'link', firm = bar && ends === FIXED, tie = id === 'rope', HINT = tie ? 'Ropes are tied to solid parts, or wound by a Winch' : bar ? 'Links are pinned to beams and boxes' : 'Drive shafts join two axles, or an engine to an axle', stud = endAt(build, id, hit), next = tie ? 'Now click the part for the other end' : bar ? 'Now click the hole for the other end' : 'Now click the shaft at the other end';
  if (!from) return { part: null, why: hit?.part && !stud ? HINT : null, say: stud ? (tie ? 'Click to tie it here' : firm ? 'Click to bolt it on here' : bar ? 'Click to pin it here' : 'Click to join this shaft') : HINT };
  if (!stud) return { part: null, why: hit?.part ? HINT : null, say: next };
  if (eq(stud, from)) return { part: null, why: null, say: next };
  const part = build.anew(spec(id, from, 0, { to: sub(stud, from), ...(bar ? { tune: ends } : {}) })), why = build.blocked(part); if (why) return { part, why, say: why };
  const m = compile([...build.parts, { ...part, uid: -1 }]), note = m.notes.find(n => n.uid === -1); if (note) return { part, why: null, say: `Click to fit it. ${note.text}` };
  if (tie) { const r = m.ropes.find(q => q.part.uid === -1); return { part, why: null, say: r?.reel ? 'Click to tie it. The winch will wind it' : 'Click to tie it' }; }
  if (firm) { const was = new Set(compile(build.parts).notes.map(n => n.uid)), stops = m.notes.find(n => n.text.startsWith(FROZEN) && !was.has(n.uid)), p = stops && build.parts.find(q => q.uid === stops.uid); return { part, why: null, say: p ? `Click to bolt it on. The ${called(p.id)} could not move any more` : 'Click to bolt it on. That makes one firm piece' }; }
  const l = m.links.find(q => q.part.uid === -1); if (!l) return { part, why: null, say: 'Click to fit it here' };
  return { part, why: null, say: l.a === l.b ? 'Click to fit it as a brace' : m.play(l.a, l.b) ? 'Click to pin it. What it holds can still move' : 'Click to pin it. That holds the two pieces firm' };
}
/** The tools that work with two clicks, one for each end. */
export const spanTool = (id: string) => id === 'link' || id === 'driveshaft' || id === 'shock' || id === 'rope';
export const spanReach = (id: string): [number, number] => (id === 'link' ? [LINK_MIN, LINK_MAX] : id === 'rope' ? [LINK_MIN, ROPE_MAX] : id === 'driveshaft' ? [SHAFT_MIN, SHAFT_MAX] : [SHOCK_MIN, SHOCK_MAX]);
export const spanStud = (build: Build, id: string, hit: Hit | null) => (id === 'shock' ? studAt(build, hit) : endAt(build, id, hit));
export const proposeSpan = (build: Build, id: string, from: V3 | null, hit: Hit | null, ends = 0) => (id === 'shock' ? proposeShock(build, from, hit) : proposeLink(build, id, from, hit, ends));
/** Is there still something here for this tool to hold on to? */
export const spanHolds = (build: Build, id: string, at: V3) => (id === 'driveshaft' ? !!shaftEnd(build.parts, at, null) : build.solid.has(key(at)));
