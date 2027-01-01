import type { V3 } from './math.ts';
import { add, axisOf, cross, dot, mul, sub, mod } from './math.ts';
import type { Build, PartSpec } from './build.ts';
import { axisSign, defOf, dirOf, spec } from './build.ts';
import type { Machine } from './drivetrain.ts';
import type { Hit, Tool } from './placement.ts';
import { PARTS } from './parts.ts';

/**
 * Gears that turn a corner: bevels and the worm screw.
 *
 * Tooth size is the same as on ordinary gears, so everything follows from where the pitch circles touch. Two bevels
 * touch at one point when each sits as far from the crossing of the two shafts as the other one is big. A worm is a
 * gear with a single tooth wound round its axle: half a stud from that axle its thread passes the teeth beside it.
 */
const unit = (a: number): V3 => { const v: V3 = [0, 0, 0]; v[a] = 1; return v; };
const kind = (p: PartSpec) => defOf(p).gear?.kind;
const third = (a: number, b: number) => 3 - a - b;

/** Do two gears on crossing shafts mesh? Two bevels round a corner, or a worm beside an ordinary gear. */
export function meshesAcross(p: PartSpec, q: PartSpec): boolean {
  const g = defOf(p).gear, h = defOf(q).gear, a = axisOf(dirOf(p)), b = axisOf(dirOf(q));
  if (!g || !h || a === b) return false;
  const d = sub(q.pos, p.pos).map(Math.abs), c = third(a, b);
  if (g.kind === 'bevel' && h.kind === 'bevel') return d[c] === 0 && d[a] === h.r && d[b] === g.r;
  return (g.kind === 'worm' && !h.kind || h.kind === 'worm' && !g.kind) && d[a] === 0 && d[b] === 0 && d[c] === g.r + h.r;
}

/** Which way the teeth of p pass q when p turns forwards about its grid axis, along a direction both agree on. */
function passing(p: PartSpec, q: PartSpec): 1 | -1 {
  if (kind(p) === 'worm') return -1; // a right-handed thread, turned forwards, winds back along its own axle
  const a = axisOf(dirOf(p)), b = axisOf(dirOf(q)), towards = sub(q.pos, p.pos); towards[a] = 0;
  return dot(cross(unit(a), towards), unit(kind(q) === 'worm' ? b : third(a, b))) > 0 ? 1 : -1;
}
/** Signed teeth of two crossing gears: p's speed times the first plus q's speed times the second is zero. */
export const crossTeeth = (p: PartSpec, q: PartSpec): [number, number] => [passing(p, q) * defOf(p).gear!.teeth, -passing(q, p) * defOf(q).gear!.teeth];
/** Do the teeth of two crossing gears run past each other the same way, each seen turning about its own local X? */
export const sameWay = (p: PartSpec, q: PartSpec) => passing(p, q) * axisSign(p) === passing(q, p) * axisSign(q);

const BEVELS_ONLY = 'Bevel gears only mesh with other bevels, round a corner', ACROSS = 'A worm only turns gears whose axle crosses its own';
/** Teeth that would touch without being able to mesh. */
export function tangled(p: PartSpec, q: PartSpec): string | null {
  const g = defOf(p).gear, h = defOf(q).gear;
  if (!g || !h || !g.kind && !h.kind) return null;
  const a = axisOf(dirOf(p)), b = axisOf(dirOf(q)), d = sub(q.pos, p.pos), worm = g.kind === 'worm' || h.kind === 'worm';
  if (a === b) return d[a] === 0 && Math.abs(Math.hypot(...d) - g.r - h.r) < 0.1 ? (g.kind === 'bevel' || h.kind === 'bevel' ? BEVELS_ONLY : ACROSS) : null;
  if (!worm || Math.abs(d[third(a, b)]) !== g.r + h.r) return null;
  if (g.kind === h.kind) return d[a] === 0 && d[b] === 0 ? 'Two worms cannot turn each other. Use a gear with one of them' : null;
  const along = g.kind === 'worm' ? a : b, big = g.kind === 'worm' ? h : g;
  return !big.kind && big.r > 1 && Math.abs(d[along]) === 1 && d[along === a ? b : a] === 0 ? 'Line the worm up with the middle of the gear' : null;
}

/** Pointing at the teeth of one gear with another that would mesh across a corner. Null when this is not such a pair. */
export function proposeAcross(build: Build, tool: Tool, hit: Hit, along: (d: V3) => number): { part: PartSpec; why: string | null } | null {
  const def = PARTS[tool.id], t = def.gear, g = hit.part, h = g && defOf(g).gear;
  if (!t || !h || !t.kind && !h.kind) return null;
  const a = axisOf(dirOf(g!)), off = sub(hit.point, g!.pos), side = Math.sign(off[a]) || 1, deck = h.ring && hit.normal[a] !== 0; off[a] = 0; if (deck) return null; // on top of a slewing ring, not at its rim
  if (!hit.rim && (h.kind === 'worm' || Math.hypot(...off) <= Math.max(0.35, h.r * 0.5))) return null;
  const at = (pos: V3, axis: V3) => spec(tool.id, pos, along(axis), { color: tool.color });
  // The four ways out from this gear, nearest to the cursor first.
  const outs = [0, 1, 2].filter(i => i !== a).flatMap(i => [unit(i), mul(unit(i), -1)]).sort((u, v) => dot(v, off) - dot(u, off));
  if (t.kind === 'bevel' && h.kind === 'bevel') {
    // The new one stands on the side of the gear that was clicked, or on the far side if there is no room. R tries the rest.
    const spots = outs.flatMap(o => [side, -side].map(s => at(add(add(g!.pos, mul(o, h.r)), mul(unit(a), s * t.r)), o)));
    const free = tool.turn ? -1 : spots.slice(0, 2).findIndex(s => !build.blocked(s)), part = spots[Math.max(free, mod(tool.turn, spots.length))];
    return { part, why: build.blocked(part) };
  }
  const o = outs[mod(tool.turn, outs.length)], d = t.r + h.r;
  if (t.kind === 'bevel' || h.kind === 'bevel') return { part: at(add(g!.pos, mul(o, Math.ceil(d))), unit(a)), why: BEVELS_ONLY };
  const part = at(add(g!.pos, mul(o, Math.ceil(d))), t.kind === h.kind ? unit(a) : cross(unit(a), o));
  if (t.kind === h.kind) return { part, why: ACROSS };
  return { part, why: d % 1 ? '16T, 32T and 48T gears never line up with a worm. Use an 8T, 24T or 40T' : build.blocked(part) };
}

/** Every shaft reached from `from` through teeth and chains, without passing through this worm's own thread. */
function reach(m: Machine, from: number[], worm: number): Set<number> {
  const out = new Set(from), queue = [...from];
  for (let n = queue.pop(); n !== undefined; n = queue.pop()) for (const c of m.constraints)
    if (c.worm !== worm && c.terms.some(t => t[0] === n)) for (const [k] of c.terms) if (!out.has(k)) { out.add(k); queue.push(k); }
  return out;
}
export interface WormLock { uid: number; node: number; beyond: Set<number> }
/** For each worm in mesh: its shaft, and the shafts whose load rests on its thread and so cannot turn it. */
export function wormLocks(m: Machine): WormLock[] {
  const uids = [...new Set(m.constraints.flatMap(c => (c.worm === undefined ? [] : [c.worm])))];
  return uids.flatMap(uid => {
    const node = m.shaft(uid, 0), far = m.constraints.filter(c => c.worm === uid).flatMap(c => c.terms.map(t => t[0])).filter(n => n !== node), beyond = reach(m, far, uid);
    return beyond.has(node) ? [] : [{ uid, node, beyond }];
  });
}
/** Engines that push on a worm from the wrong side, and pairs of bevels that turn one axle both ways at once. */
export function angledNotes(m: Machine): Machine['notes'] {
  const engines = m.parts.filter(p => defOf(p).engine).map(p => m.shaft(p.uid, 0)), bevels = m.parts.filter(p => kind(p) === 'bevel');
  const pairs = bevels.flatMap(g => { const on = bevels.filter(p => meshesAcross(g, p)); return on.flatMap((p, i) => on.slice(0, i).some(q => m.shaft(p.uid, 0) === m.shaft(q.uid, 0) && crossTeeth(p, g)[0] * crossTeeth(p, g)[1] * crossTeeth(q, g)[0] * crossTeeth(q, g)[1] < 0) ? [p.uid] : []); });
  return [...pairs.map(uid => ({ uid, text: 'Two bevels fight over one axle, each turning it the other way. Take one off' })),
    ...wormLocks(m).filter(l => engines.some(n => l.beyond.has(n)) && !engines.some(n => reach(m, [l.node], l.uid).has(n)))
      .map(l => ({ uid: l.uid, text: 'A gear cannot turn a worm. Put the engine on the worm’s own shaft' }))];
}
