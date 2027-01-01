import type { V3 } from './math.ts';
import { ROTS, add, apply, axisOf, dot, eq, key, len, mul, sub } from './math.ts';
import type { Build, Part, PartSpec } from './build.ts';
import { cells, defOf, dirOf, discRadius, halfStuds, meshes, midOf, spec } from './build.ts';
import type { Machine } from './drivetrain.ts';
import { compile } from './drivetrain.ts';
import type { Hit, Ray } from './placement.ts';
import { GEAR_PITCH, PITCH, called, toothed } from './parts.ts';
import { chainHitsShock } from './shock.ts';
import { chainHitsLink } from './link.ts';

/**
 * Chains. A chain is a part whose `pos` is one toothed wheel and whose `to` is the offset to the other one.
 * Both wheels lie in the plane at right angles to the chain's axis. They are ordinary gears, or the sprockets that
 * chains used to need: those are a little smaller for the same teeth, and keep a chain with shorter links.
 */
export const isChain = (p: { id: string }) => p.id === 'chain';
/** Radius at which the chain runs: proportional to teeth, so the picture agrees with the ratio. */
export const chainRadius = (teeth: number, pitch = PITCH) => (teeth * pitch) / (2 * Math.PI);
export const teethOf = (p: { id: string }) => toothed(p.id)!;
/** How long the links are: they fit gears as soon as there is a gear at either end. */
export const pitchOf = (ends: { id: string }[]) => (ends.every(p => defOf(p).sprocket) ? PITCH : GEAR_PITCH);
const lower = (p: PartSpec) => called(p.id);

/** The two wheels a chain runs over, or null if either is missing. */
export function chainEnds<T extends PartSpec>(chain: PartSpec, parts: T[]): [T, T] | null {
  if (!chain.to) return null;
  const ax = axisOf(dirOf(chain)), far = add(chain.pos, chain.to);
  if (chain.to[ax] !== 0 || !len(chain.to)) return null;
  const at = (c: V3) => parts.find(p => toothed(p.id) && eq(p.pos, c) && axisOf(dirOf(p)) === ax);
  const a = at(chain.pos), b = at(far);
  return a && b ? [a, b] : null;
}

/** "Same speed", or how much slower or faster the second shaft turns. */
export function chainStat(ta: number, tb: number): { big: string; small: string } {
  const f = (x: number) => String(+x.toFixed(2));
  return ta === tb ? { big: 'Same speed', small: `at both ends, ${ta} teeth each` }
    : { big: `${f(Math.max(ta, tb) / Math.min(ta, tb))}:1`, small: `The ${Math.max(ta, tb)}T end turns slower and stronger than the ${Math.min(ta, tb)}T end` };
}

// ---- the shape of the loop -------------------------------------------------------------------
export interface LoopPoint { u: number; v: number; /** outward direction, as an angle */ out: number }
/**
 * An open belt round two circles in a plane, walked anticlockwise (positive rotation about the axis).
 * s = 0 is the point of the first circle at angle `from`, so a shaft angle t moves the chain by t * r1.
 */
export function loop(au: number, av: number, r1: number, bu: number, bv: number, r2: number, from?: number) {
  const d = Math.hypot(bu - au, bv - av) || 1e-6, face = Math.atan2(bv - av, bu - au), g = Math.acos(Math.max(-1, Math.min(1, (r1 - r2) / d)));
  const T = Math.PI * 2, wrap = (x: number) => ((x % T) + T) % T;
  const off = face + g, on = face - g, start = from ?? face + Math.PI; // where the chain lands on and leaves the first circle
  const straight = d * Math.sin(g), a1 = wrap(on - start) * r1, b = 2 * g * r2, a2 = (T - 2 * g) * r1 - a1, length = a1 + 2 * straight + b + a2;
  const at = (s: number): LoopPoint => {
    s = ((s % length) + length) % length;
    if (s < a1) { const t = start + s / r1; return { u: au + Math.cos(t) * r1, v: av + Math.sin(t) * r1, out: t }; }
    s -= a1;
    if (s < straight) { const k = s / straight, c = Math.cos(on), n = Math.sin(on); return { u: au + c * r1 + (bu - au + c * (r2 - r1)) * k, v: av + n * r1 + (bv - av + n * (r2 - r1)) * k, out: on }; }
    s -= straight;
    if (s < b) { const t = on + s / r2; return { u: bu + Math.cos(t) * r2, v: bv + Math.sin(t) * r2, out: t }; }
    s -= b;
    if (s < straight) { const k = s / straight, c = Math.cos(off), n = Math.sin(off); return { u: bu + c * r2 + (au - bu + c * (r1 - r2)) * k, v: bv + n * r2 + (av - bv + n * (r1 - r2)) * k, out: off }; }
    s -= straight;
    const t = off + s / r1; return { u: au + Math.cos(t) * r1, v: av + Math.sin(t) * r1, out: t };
  };
  return { length, at, /** distance along the loop to the outermost point of the second circle */ mid: a1 + straight + b / 2, off, on };
}

type Strand = [V3, V3];
export function strands(ends: [PartSpec, PartSpec]): Strand[] {
  const [a, b] = ends, ax = axisOf(dirOf(a)), u = (ax + 1) % 3, v = (ax + 2) % 3, pitch = pitchOf(ends), ra = chainRadius(teethOf(a), pitch), rb = chainRadius(teethOf(b), pitch);
  const { on, off } = loop(a.pos[u], a.pos[v], ra, b.pos[u], b.pos[v], rb);
  const rim = (p: PartSpec, r: number, t: number): V3 => { const o: V3 = [...p.pos]; o[u] += Math.cos(t) * r; o[v] += Math.sin(t) * r; return o; };
  return [on, off].map((t): Strand => [rim(a, ra, t), rim(b, rb, t)]);
}

// ---- what is in the way ----------------------------------------------------------------------
/** Smallest value of a convex distance along a straight run of chain. */
export function nearest([p, q]: Strand, dist: (x: V3) => number) {
  const d = sub(q, p), f = (t: number) => dist(add(p, mul(d, t)));
  let lo = 0, hi = 1;
  for (let i = 0; i < 28; i++) { const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3; if (f(a) < f(b)) hi = b; else lo = a; }
  return f((lo + hi) / 2);
}
export const toBox = (x: V3, c: V3, e: V3) => Math.hypot(...[0, 1, 2].map(i => Math.max(0, Math.abs(x[i] - c[i]) - e[i])));
export const toStrand = (x: V3, [p, q]: Strand) => { const d = sub(q, p), t = Math.max(0, Math.min(1, dot(sub(x, p), d) / (dot(d, d) || 1))); return len(sub(x, add(p, mul(d, t)))); };

function touches(s: Strand, p: PartSpec): boolean {
  const def = defOf(p), a = axisOf(dirOf(p)), GAP = 0.09;
  if (def.layer === 'link') return false;
  if (def.layer === 'spin') {
    const r = discRadius(def), w = def.wheel ? 0.42 + halfStuds(p) : 0.25, mid = midOf(p);
    return nearest(s, x => { const o = sub(x, mid), h = Math.max(0, Math.abs(o[a]) - w); o[a] = 0; return Math.hypot(h, Math.max(0, len(o) - r)); }) < GAP;
  }
  const e: V3 = def.layer === 'axle' ? [0.18, 0.18, 0.18] : [0.42, 0.42, 0.42]; if (def.layer === 'axle') e[a] = 0.5;
  return cells(p).some(c => nearest(s, x => toBox(x, c, e)) < GAP);
}

/** Why a chain cannot run here, in plain words. */
export function chainBlocked(parts: Part[], chain: PartSpec): string | null {
  const ends = chainEnds(chain, parts);
  if (!ends) return 'A chain needs a gear at both ends, facing the same way';
  if (ends.some(e => chainOn(parts, e))) return 'That one already has a chain. Put another gear next to it on the same shaft';
  if (meshes(...ends)) return 'These two gears already turn each other, so they need no chain';
  const run = strands(ends);
  if (chainHitsShock(parts, run)) return 'A shock absorber is in the way of the chain';
  if (chainHitsLink(parts, run)) return 'A link or drive shaft is in the way of the chain';
  for (const p of parts) {
    if (ends.includes(p)) continue;
    if (isChain(p)) { const e = chainEnds(p, parts); if (e && strands(e).some(t => run.some(s => nearest(s, x => toStrand(x, t)) < 0.2))) return 'Another chain is in the way'; } else if (run.some(s => touches(s, p))) return `The ${lower(p)} is in the way of the chain`;
  }
  return null;
}
/** Would this new part sit in the path of a chain that is already there? */
export function hitsChain(parts: Part[], p: PartSpec): string | null {
  for (const c of parts) if (isChain(c)) { const e = chainEnds(c, parts); if (e && strands(e).some(s => touches(s, p))) return 'A chain runs through there'; }
  return null;
}
export const chainOn = (parts: Part[], wheel: PartSpec) => parts.find(c => isChain(c) && axisOf(dirOf(c)) === axisOf(dirOf(wheel)) && cells(c).some(x => eq(x, wheel.pos)));

/** Closest hit of a ray on a chain. */
export function pickChain(parts: Part[], chain: Part, ray: Ray): number | null {
  const ends = chainEnds(chain, parts); if (!ends) return null;
  let best: number | null = null;
  for (const [p, q] of strands(ends)) {
    // closest approach of the two lines, then clamp to the strand
    const d = sub(q, p), w = sub(p, ray.o), b = dot(d, ray.d), D = dot(d, d), R = dot(ray.d, ray.d), den = D * R - b * b;
    const k = den < 1e-6 ? 0 : Math.max(0, Math.min(1, (b * dot(w, ray.d) - R * dot(w, d)) / den)), at = add(p, mul(d, k)), t = dot(sub(at, ray.o), ray.d) / R;
    if (t > 0 && len(sub(at, add(ray.o, mul(ray.d, t)))) < 0.22 && (best === null || t < best)) best = t;
  }
  return best;
}

// ---- connecting two shafts --------------------------------------------------------------------
/** A shaft the player has pointed at, and whereabouts along it. */
export interface Grip { uid: number; shaft: number; near: number }
interface Seat { t: number; cell: V3; cost: number; wheel: Part | null }
interface Shaft { node: number; axis: 0 | 1 | 2; seats: Seat[]; at: V3 }
export interface ChainProposal {
  parts: PartSpec[]; why: string | null; say: string;
  /** the first end, for drawing a chain that follows the cursor */
  start?: { cell: V3; axis: 0 | 1 | 2; teeth: number; rot: number; pitch: number };
}

let memo: { build: Build; version: number; m: Machine } | null = null;
const machineOf = (build: Build) => { if (memo?.build !== build || memo.version !== build.version) memo = { build, version: build.version, m: compile(build.parts) }; return memo.m; };

/** The shaft under the cursor, if there is one. `want` prefers a direction on parts with several shafts. */
export function gripAt(build: Build, hit: Hit | null, want?: number): Grip | null {
  let p = hit?.part; if (!hit || !p) return null;
  if (!defOf(p).shafts.length) p = build.axle.get(key(hit.cell)); // a beam with an axle through this hole
  if (!p) return null;
  const def = defOf(p), R = ROTS[p.rot], near = (a: number) => Math.round(hit.point[a] * 2) / 2;
  if (def.layer !== 'solid') return { uid: p.uid, shaft: 0, near: near(axisOf(dirOf(p))) };
  let best = { score: -Infinity, shaft: 0, near: 0 };
  def.shafts.forEach((s, i) => { for (const v of s.ports) {
    const d = apply(R, v), a = axisOf(d), score = (a === want ? 100 : 0) + 3 * dot(d, hit.normal) + dot(d, sub(hit.point, add(p.pos, apply(R, s.cell))));
    if (score > best.score) best = { score, shaft: def.engine ? 0 : i, near: near(a) };
  } });
  return { uid: p.uid, shaft: best.shaft, near: best.near };
}

/** Every spot on a shaft that has a gear for a chain or could take one. */
function shaftOf(build: Build, m: Machine, g: Grip): Shaft | null {
  const own = build.parts.find(p => p.uid === g.uid); if (!own) return null;
  const node = m.shaft(own.uid, g.shaft), axis = m.nodes[node].axis as 0 | 1 | 2, seats: Seat[] = [], seen = new Set<number>();
  const add1 = (cell: V3, extra: number) => {
    const t = cell[axis], old = build.spin.get(key(cell)); if (seen.has(t)) return;
    const wheel = old && toothed(old.id) && axisOf(dirOf(old)) === axis ? old : null;
    if (old && (!wheel || chainOn(build.parts, wheel))) return;
    // One that is free is handy. One that already turns a neighbour would have the chain run through its teeth, so sooner beside it.
    seen.add(t); seats.push({ t, cell, wheel, cost: wheel ? (build.parts.some(q => meshes(q, wheel)) ? 1.6 : -0.6) : extra });
  };
  const parts = [...m.nodes[node].parts].map(u => build.parts.find(p => p.uid === u)!);
  for (const p of parts) if (defOf(p).layer !== 'solid') for (const c of cells(p)) if (p.id === 'axle' || toothed(p.id)) add1(c, 0);
  for (const p of parts) { // just beyond the end of an engine, box, axle or wheel
    const def = defOf(p), R = ROTS[p.rot], solid = def.layer === 'solid', all = p.id === 'axle' ? [cells(p)[0], cells(p)[p.n - 1]] : null;
    def.shafts.forEach((s, i) => { if (m.shaft(p.uid, def.engine ? 0 : i) === node) for (const v of s.ports) { const d = apply(R, v), from = all ? all.reduce((a, b) => (dot(b, d) > dot(a, d) ? b : a)) : add(p.pos, apply(R, s.cell)); add1(add(from, d), solid ? 0 : 1.2); } });
  }
  // Pointing straight at a free gear means that gear and no other.
  const fixed = toothed(own.id) && seats.filter(s => s.wheel === own);
  return { node, axis, seats: fixed && fixed.length ? fixed : seats, at: own.pos };
}

const HINT = 'Chains go on axles, engine shafts and gears';
const rotFor = (axis: number) => ROTS.findIndex(r => axisOf(r[0]) === axis && dirSum(r[0]) > 0);
const dirSum = (d: V3) => d[0] + d[1] + d[2];
const SIZES = [40, 24, 16, 8];

let last: { key: string; build: Build; out: ChainProposal } | null = null;
/** What the chain tool would do here. With no `from`, that is choosing the first shaft. */
export function proposeChain(build: Build, from: Grip | null, hit: Hit | null): ChainProposal {
  const k = JSON.stringify([build.version, from, hit?.part?.uid, hit?.cell, hit?.normal, hit?.part ? hit.point.map(x => Math.round(x * 2)) : 0]);
  if (last?.build !== build || last.key !== k) last = { key: k, build, out: work(build, from, hit) };
  return last.out;
}
function work(build: Build, from: Grip | null, hit: Hit | null): ChainProposal {
  const m = machineOf(build), a = from && shaftOf(build, m, from);
  if (!from || !a) {
    const g = gripAt(build, hit), s = g && shaftOf(build, m, g);
    if (!s) return { parts: [], why: hit?.part ? HINT : null, say: HINT };
    const { start, parts, why } = begin(build, s, g);
    return { parts, why, start, say: 'Click to start a chain here' };
  }
  const { start, parts } = begin(build, a, from), g = gripAt(build, hit, a.axis), b = g && shaftOf(build, m, g);
  const no = (why: string): ChainProposal => ({ parts, why, say: '', start });
  if (!b) return { parts, why: null, say: hit?.part ? HINT : 'Now click the shaft to link it to', start }; // just passing over a beam is not a mistake
  if (b.node === a.node) return { parts, why: null, say: 'Now click another shaft to link it to', start };
  if (a.axis !== b.axis) return no('These shafts point different ways. A chain needs two that run side by side');
  if ([0, 1, 2].every(i => i === a.axis || a.at[i] === b.at[i])) return no('These shafts are already in line. An axle can join them');
  if (!a.seats.length || !b.seats.length) return no('There is no free spot for a gear on that shaft. Make the axle longer');
  const pairs = a.seats.flatMap(s => b.seats.filter(q => q.t === s.t).map(q => ({ s, q, cost: s.cost + q.cost + Math.abs(s.t - from.near) + Math.abs(q.t - g!.near) }))).sort((x, y) => x.cost - y.cost);
  if (!pairs.length) return no('These shafts never come level with each other, so the chain would run crooked. Make one axle longer');
  let why: string | null = null;
  for (const { s, q } of pairs) {
    let here: string | null = null;
    const have = s.wheel ?? q.wheel, most = have ? teethOf(have) : 16;
    for (const n of s.wheel && q.wheel ? [most] : SIZES.filter(x => x <= most)) {
      const rot = rotFor(a.axis), make = (x: Seat) => (x.wheel ? [] : [spec(`gear${n}`, x.cell, rot)]);
      const list = [...make(s), ...make(q), spec('chain', s.cell, rot, { to: sub(q.cell, s.cell) })];
      here = build.trial(list) ?? catches(build, list);
      if (here) continue;
      const after = compile([...build.parts, ...list.map((p, i) => ({ ...p, uid: -1 - i }))]), c = after.chains.find(x => x.part.uid < 0);
      if (c?.why && c.apart) { here = c.why; continue; }
      const stat = chainStat(s.wheel ? teethOf(s.wheel) : n, q.wheel ? teethOf(q.wheel) : n);
      const jam = (x: Machine) => x.notes.some(t => t.text.startsWith('Jammed'));
      if (jam(after) && !jam(m)) return { parts: list, why: null, say: 'These shafts already drive each other. With this chain as well, nothing could turn', start };
      return { parts: list, why: null, say: `Click to link: ${stat.big.toLowerCase()}`, start };
    }
    why ??= here;
  }
  return no(why ?? HINT);
}
/** An added gear must not mesh with its neighbours by accident: it would turn them the wrong way, or lock them. */
const catches = (build: Build, list: PartSpec[]) => (list.some(p => !isChain(p) && build.parts.some(q => meshes(p, q))) ? 'A gear here would catch the teeth of the one beside it' : null);
/** Where the first gear goes while only one end is chosen. */
function begin(build: Build, s: Shaft, g: Grip): { start?: ChainProposal['start']; parts: PartSpec[]; why: string | null } {
  let why: string | null = 'There is no free spot for a gear on this shaft';
  const near = [...s.seats].sort((x, y) => x.cost + Math.abs(x.t - g.near) - y.cost - Math.abs(y.t - g.near)), rot = rotFor(s.axis);
  for (const x of near) {
    if (x.wheel) return { start: { cell: x.cell, axis: s.axis, teeth: teethOf(x.wheel), rot, pitch: pitchOf([x.wheel]) }, parts: [], why: null };
    for (const n of [16, 8]) { const p = spec(`gear${n}`, x.cell, rot), no = build.blocked(p) ?? catches(build, [p]); if (!no) return { start: { cell: x.cell, axis: s.axis, teeth: n, rot, pitch: GEAR_PITCH }, parts: [p], why: null }; why = no; }
  }
  return { parts: [], why };
}

/** The same chain and its gears on the other side of the machine, if all of it fits there. */
export function mirrorChain(build: Build, parts: PartSpec[], flip: (p: PartSpec) => PartSpec): PartSpec[] {
  const has = (p: PartSpec, q?: PartSpec) => !!q && q.id === p.id && eq(q.pos, p.pos) && axisOf(dirOf(q)) === axisOf(dirOf(p));
  const twin = parts.map(flip).filter(p => isChain(p) || !(has(p, build.spin.get(key(p.pos))) || parts.some(q => has(p, q))));
  if (!twin.length || build.trial([...parts, ...twin]) || catches(build, twin)) return [];
  const all = [...build.parts, ...[...parts, ...twin].map((p, i) => ({ ...p, uid: -1 - i }))], m = compile(all);
  // No shaft on the far side means nothing for a second chain to drive.
  return all.some(p => p.uid < -parts.length && !isChain(p) && m.nodes[m.shaft(p.uid, 0)].parts.size < 2) ? [] : twin;
}
