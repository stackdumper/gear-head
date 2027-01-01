import type { Part, PartSpec } from './build.ts';
import { Build, cells, defOf, dirOf, spec } from './build.ts';
import { segments } from './drivetrain.ts';
import type { V3 } from './math.ts';
import { ROTS, add, apply, axisOf, dot, eq, mul, sub } from './math.ts';
import { called, isCorner, isDiff, shaftAt } from './parts.ts';

/**
 * Axles inside boxes. An axle can run right through a T-box, or end inside it, and turns with the shaft it lies on; it needs no collar
 * there. What is inside decides how far it gets: a box that shifts or splits has two shafts in one line, and those must stay apart.
 */
export const isHollow = (p: { id: string }) => defOf(p).layer === 'solid' && defOf(p).cat === 'drive';
interface Bore { /** which of its shafts */ i: number; cell: V3; axis: number; ports: V3[]; shut: boolean }
const bores = (box: PartSpec): Bore[] => { const d = defOf(box), R = ROTS[box.rot]; return d.shafts.map((s, k) => ({ i: shaftAt(d, k), cell: add(box.pos, apply(R, s.cell)), axis: axisOf(apply(R, s.axis)), ports: s.ports.map(v => apply(R, v)), shut: !!s.shut })); };
const way = (axis: number, s: number): V3 => { const v: V3 = [0, 0, 0]; v[axis] = s; return v; };

/** Why this axle cannot lie in this box, or null when it can. */
export function inside(box: PartSpec, axle: PartSpec): string | null {
  const all = bores(box), axis = axisOf(dirOf(axle)), on = cells(axle), own = cells(box), name = called(box.id);
  for (const c of on) if (own.some(o => eq(o, c))) {
    const here = all.filter(b => b.axis === axis && eq(b.cell, c));
    if (!here.length) return `The ${name} is in the way. An axle only fits in line with its shafts`;
    if (here[0].shut) return `The worm inside the ${name} leaves no room for an axle this way. Put one at either end, it turns along`;
    if (here.some(b => b.i !== here[0].i)) return isDiff(box.id) ? 'One axle through both orange sides would lock them together. Put one on each side' : `One axle right through the ${name} would join its two ends. Put one at each end`;
    for (const s of [1, -1]) {
      const d = way(axis, s), next = add(c, d); if (!on.some(o => eq(o, next)) || here.some(b => b.ports.some(p => eq(p, d))) || all.some(b => b.axis === axis && b.i === here[0].i && eq(b.cell, next))) continue;
      return own.some(o => eq(o, next)) ? `One axle right through the ${name} would join its two ends. Push one in at each end` : `That side of the ${name} is closed. A T-box is open on both sides`;
    }
  }
  return null;
}

/** An axle that ends inside a box only reaches out where the box is open, so it joins nothing through a wall or across the gears in between. */
export function openEnds(parts: Part[]): (c: V3, d: V3) => boolean {
  const at = new Map<string, Bore[]>(); for (const p of parts) if (isHollow(p)) for (const b of bores(p)) { const k = String(b.cell.map(x => x + 0)); at.set(k, [...(at.get(k) ?? []), b]); }
  return (c, d) => { const here = at.size ? at.get(String(c.map(x => x + 0)))?.filter(b => b.axis === axisOf(d)) : null; return !here?.length || here.some(b => b.ports.some(p => eq(p, d))); };
}

/** Which openings of a box have an axle in them, and which of its shafts are an axle all through the middle: for drawing it. */
export function filled(box: PartSpec, axles: Map<string, PartSpec>): string {
  const out: string[] = []; if (!isHollow(box)) return '';
  const on = (c: V3, axis: number) => { const a = axles.get(String(c.map(x => x + 0))); return a && !defOf(a).bends && axisOf(dirOf(a)) === axis ? a : null; };
  bores(box).forEach((b, k) => { const a = on(b.cell, b.axis); if (!a) return; if (b.cell.every((x, i) => x === box.pos[i])) out.push(`mid${b.i}`); b.ports.forEach((d, j) => { if (cells(a).some(c => eq(c, add(b.cell, d)))) out.push(`port${k}.${j}`); }); });
  return out.join(' ');
}

/** The box put onto an axle at this stud: first as it is in the hand, or else the first way round that goes. */
export function threaded(build: Build, id: string, at: V3, axle: PartSpec, rots: number[], more: Partial<PartSpec>): PartSpec | null {
  const def = defOf({ id }); if (!isHollow({ id })) return null; let first: PartSpec | null = null;
  for (const rot of rots) for (const s of def.shafts) {
    const p = spec(id, sub(at, apply(ROTS[rot], s.cell)), rot, more); if (axisOf(apply(ROTS[rot], s.axis)) !== axisOf(dirOf(axle)) || inside(p, axle)) continue;
    if (!build.blocked(p)) return p; first ??= p;
  }
  return first;
}

const ck = (c: V3) => String(c.map(x => x + 0));
/** The ends of an axle where it is joined to the next shaft by a collar, those at a box first: it may be meant to grow that way. */
export function collared(parts: Part[], axle: Part): (1 | -1)[] {
  const d = dirOf(axle), segs = segments(parts), tips = ([1, -1] as const).map(s => ({ s, c: cells(axle)[s > 0 ? axle.n - 1 : 0], d: mul(d, s) }));
  return tips.flatMap(t => { const next = segs.filter(o => o.part !== axle && eq(o.cell, add(t.c, t.d)) && o.axis === axisOf(d)), own = segs.some(o => o.part === axle && eq(o.cell, t.c) && o.ports.some(p => eq(p, t.d))), lies = segs.some(o => o.part !== axle && eq(o.cell, t.c) && next.some(n => n.part === o.part)); return own && !lies && next.some(o => o.ports.some(p => eq(p, mul(t.d, -1)))) ? [{ s: t.s, box: next.some(o => isHollow(o.part)) }] : []; }).sort((a, b) => Number(b.box) - Number(a.box)).map(t => t.s);
}

/** What would hold where a collar sheared, between the stud `low` and the next one that way. Everything it names has been tried on the bench first, with the same rules as the player's hands. */
export function collarAdvice(parts: Part[], low: V3, d: V3): string {
  const high = add(low, d), axis = axisOf(d), b = Build.of(parts), on = (c: V3) => { const a = b.axle.get(ck(c)); return a && !defOf(a).bends && axisOf(dirOf(a)) === axis ? a : null; }, other = (c: V3) => b.spin.get(ck(c)) ?? b.solid.get(ck(c));
  const la = on(low), ha = on(high), less = 'Gear down after this spot instead of before it, so that less turning force goes through here';
  if (la && ha) {
    const ends = [...cells(la), ...cells(ha)], n = ends.length, from = ends.reduce((m, c) => (c[axis] < m[axis] ? c : m)), pos = dirOf(la)[axis] > 0 ? from : add(from, mul(d, n - 1));
    return n <= defOf(la).stretch!.max && !b.without([la.uid, ha.uid], () => b.blocked({ ...la, pos, n })) ? 'Run one axle through both, or gear down after it instead of before' : less;
  }
  // The nearest axle on either side, if it can grow as far as the other side of this spot.
  const near = ([[low, -1, high], [high, 1, low]] as [V3, 1 | -1, V3][]).flatMap(([from, s, goal]) => { for (let k = 0, c = from; k < 4; k++, c = add(c, mul(d, s))) { const a = on(c); if (a) return [{ a, k: k + 1, end: (dot(dirOf(a), d) * -s > 0 ? 1 : -1) as 1 | -1, goal }]; if (!other(c)) break; } return []; }).sort((p, q) => p.k - q.k);
  for (const { a, k, end, goal } of near) if (!b.resize([{ uid: a.uid, end }], k)) { // this bench is a copy
    const q = other(goal), into = `it runs into the ${q ? called(q.id) : 'next part'} and needs no collar`, was = parts.find(p => p.uid === a.uid)!, free = (c: V3) => !parts.some(p => p !== was && defOf(p).layer !== 'link' && cells(p).some(x => eq(x, c)));
    const shows = cells(was).some((c, i, l) => free(c) || !parts.some(p => defOf(p).layer === 'solid' && cells(p).some(x => eq(x, c))) && [i ? null : -1, i < l.length - 1 ? null : 1].some(s => s && free(add(c, mul(dirOf(was), s)))));
    return shows && collared(parts, was)[0] === end ? `Click the axle and press Longer${k > 1 ? ` ${k > 2 ? `${k} times` : 'twice'}` : ''}: then ${into}` : `Put in an axle that is ${k > 1 ? `${k} studs` : 'one stud'} longer: then ${into}`;
  }
  const pair = [low, high].map(other), box = pair.find(p => p && isCorner(p.id));
  if (!near.length && !b.blocked(spec('axle', low, ROTS.findIndex(r => eq(r[0], d)), { n: 2 }))) { const [p, r] = isHollow(pair[0] ?? { id: 'beam' }) ? [pair[1], pair[0]] : pair; return p && r && p.id !== r.id ? `Push one axle through the ${called(p.id)} and into the ${called(r.id)}: then it needs no collar` : 'Push one axle through both: then they need no collar'; }
  if (box && box.id !== 'heavytee' && cells(box).some(c => { const a = b.axle.get(ck(c)); return a && axisOf(dirOf(a)) !== axis; })) return 'An axle already runs through this box the other way. A Heavy T-box is big enough to take one from every side';
  return less;
}
