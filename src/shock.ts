import type { V3 } from './math.ts';
import { add, axisOf, dot, eq, key, len, mul, sub } from './math.ts';
import type { Build, Part, PartSpec } from './build.ts';
import { cells, defOf, dirOf, discRadius, halfStuds, midOf, spec } from './build.ts';
import { chainEnds, isChain, nearest, strands, toBox, toStrand } from './chain.ts';
import { compile } from './drivetrain.ts';
import { called } from './parts.ts';
import type { Hit, Ray } from './placement.ts';

/**
 * Shock absorbers. Like a chain, a shock is a part stretched between two places: `pos` is the stud it holds
 * at one end and `to` the offset to the stud at the other. It pushes and damps along that line, nothing else;
 * what the ends may do is up to the hinges (or anything else) the player puts around it.
 */
export const isShock = (p: { id: string }) => p.id === 'shock';
export const SHOCK_MIN = 2, SHOCK_MAX = 7;
/** Push at the length it was built, for each setting. Each step is about 1.6 times the one before. */
export const SHOCK_PUSH = [66, 110, 184, 300, 500];
/** How far the push has already squeezed it at that length. A longer one is softer, as it has more room to move. */
export const shockSag = (length: number) => 0.06 + length * 0.07;
/** How far it can stretch beyond the length at which it stops pushing. */
export const SHOCK_SLACK = 0.15;
/** Damping time: the damper pushes back stiffness * this for each stud per second. */
export const SHOCK_DAMP = 0.18;
/** Squeezing it goes easier than letting it spring back, so a bump is taken up softly and does not throw the machine. */
export const SHOCK_EASY = 0.5;
/** How far a shock of this length can be squeezed from where it was built. */
export const shockTravel = (length: number) => Math.min(3, length * 0.42);

/** The two solid parts a shock holds on to, or null if it cannot work as given. */
export function shockEnds<T extends PartSpec>(s: PartSpec, parts: T[]): [T, T] | null {
  if (!s.to || len(s.to) < SHOCK_MIN || len(s.to) > SHOCK_MAX) return null;
  const at = (c: V3) => parts.find(p => defOf(p).layer === 'solid' && cells(p).some(x => eq(x, c)));
  const a = at(s.pos), b = at(add(s.pos, s.to));
  return a && b && a !== b ? [a, b] : null;
}

type Line = [V3, V3];
/** The visible part, between the studs it holds. */
const line = (s: PartSpec): Line => { const cut = mul(s.to!, 0.55 / len(s.to!)), end = add(s.pos, s.to!); return [add(s.pos, cut), sub(end, cut)]; };
const THICK = 0.1;
/** `held`: studs of this same part that the shock holds on to; it may lean against their neighbours. */
function touches(l: Line, p: PartSpec, gap = THICK, held: V3[] = []): boolean {
  const def = defOf(p), a = axisOf(dirOf(p));
  if (def.layer === 'link') return false;
  if (def.layer === 'spin') {
    const r = discRadius(def), w = def.wheel ? 0.42 + halfStuds(p) : 0.25, mid = midOf(p);
    return nearest(l, x => { const o = sub(x, mid), h = Math.max(0, Math.abs(o[a]) - w); o[a] = 0; return Math.hypot(h, Math.max(0, len(o) - r)); }) < gap;
  }
  const e: V3 = def.layer === 'axle' ? [0.18, 0.18, 0.18] : [0.42, 0.42, 0.42]; if (def.layer === 'axle') e[a] = 0.5;
  return cells(p).some(c => !held.some(h => len(sub(h, c)) < 1.1) && nearest(l, x => toBox(x, c, e)) < gap);
}

/** Why a shock absorber cannot go here, in plain words. */
export function shockBlocked(parts: Part[], s: PartSpec): string | null {
  const far = s.to ? add(s.pos, s.to) : s.pos, d = s.to ? len(s.to) : 0;
  const at = (c: V3) => parts.find(p => defOf(p).layer === 'solid' && cells(p).some(x => eq(x, c)));
  const a = at(s.pos), b = at(far);
  if (!a || !b) return 'A shock absorber needs a beam or box to hold at each end';
  if (a === b) return `Both ends are on the same ${defOf(a).name.toLowerCase()}, so it could never squeeze. Pick another part`;
  if (d < SHOCK_MIN) return 'Too close together. It needs an empty stud in between to squeeze into';
  if (d > SHOCK_MAX) return `Too far apart. A shock absorber reaches ${SHOCK_MAX} studs`;
  if (parts.some(q => isShock(q) && (eq(q.pos, s.pos) && eq(add(q.pos, q.to!), far) || eq(q.pos, far) && eq(add(q.pos, q.to!), s.pos)))) return 'There is already a shock absorber there';
  const l = line(s);
  for (const p of parts) {
    if (isChain(p)) { const e = chainEnds(p, parts); if (e && strands(e).some(t => nearest(l, x => toStrand(x, t)) < 0.35)) return 'A chain is in the way'; }
    else if (touches(l, p, p === a || p === b ? 0.02 : THICK, [s.pos, far])) return `The ${called(p.id)} is in the way`;
  }
  return null;
}
/** Would this new part sit in the way of a shock that is already there? */
export function hitsShock(parts: Part[], p: PartSpec): string | null {
  return parts.some(s => isShock(s) && s.to && touches(line(s), p)) ? 'A shock absorber runs through there' : null;
}
/** Would a chain between these two sprockets run into a shock? */
export const chainHitsShock = (parts: Part[], run: Line[]) => parts.some(s => isShock(s) && s.to && run.some(t => nearest(line(s), x => toStrand(x, t)) < 0.35));

/** Closest hit of a ray on a shock. */
export function pickShock(s: PartSpec, ray: Ray): number | null {
  if (!s.to) return null;
  const [p, q] = line(s), d = sub(q, p), w = sub(p, ray.o), b = dot(d, ray.d), D = dot(d, d), R = dot(ray.d, ray.d), den = D * R - b * b;
  const k = den < 1e-6 ? 0 : Math.max(0, Math.min(1, (b * dot(w, ray.d) - R * dot(w, d)) / den)), at = add(p, mul(d, k)), t = dot(sub(at, ray.o), ray.d) / R;
  return t > 0 && len(sub(at, add(ray.o, mul(ray.d, t)))) < 0.34 ? t - 0.25 / Math.sqrt(R) : null;
}

/** The solid stud under the cursor, seen through an axle that crosses it. */
export const studAt = (build: Build, hit: Hit | null): V3 | null => (hit?.part && build.solid.has(key(hit.cell)) ? hit.cell : null);
export interface ShockProposal { part: PartSpec | null; why: string | null; say: string }
let last: { key: string; build: Build; out: ShockProposal } | null = null;
/** What the shock tool would do here. With no `from`, that is choosing the first end. */
export function proposeShock(build: Build, from: V3 | null, hit: Hit | null): ShockProposal {
  const k = JSON.stringify([build.version, from, hit?.part?.uid, hit?.cell]);
  if (last?.build !== build || last.key !== k) last = { key: k, build, out: work(build, from, hit) };
  return last.out;
}
function work(build: Build, from: V3 | null, hit: Hit | null): ShockProposal {
  const HINT = 'Shock absorbers hold on to beams and boxes', stud = studAt(build, hit);
  if (!from) return { part: null, why: hit?.part && !stud ? HINT : null, say: stud ? 'Click to hold on here' : HINT };
  if (!stud) return { part: null, why: hit?.part ? HINT : null, say: 'Now click where the other end goes' };
  if (eq(stud, from)) return { part: null, why: null, say: 'Now click where the other end goes' };
  const part = spec('shock', from, 0, { to: sub(stud, from) }), why = build.blocked(part);
  if (why) return { part, why, say: why };
  const m = compile([...build.parts, { ...part, uid: -1 }]);
  return { part, why: null, say: m.shocks.length && m.shocks.at(-1)!.part.uid === -1 ? 'Click to fit it here' : 'Click to fit it. Nothing here can move yet: put a hinge between the ends' };
}
