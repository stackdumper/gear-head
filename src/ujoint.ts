import type { V3 } from './math.ts';
import { axisOf } from './math.ts';
import type { Part } from './build.ts';
import { defOf } from './build.ts';
import type { Constraint, Joint, Node } from './drivetrain.ts';

/**
 * Universal joints. One sits in a line of shafts where the machine bends, and passes turning on without
 * holding anything: each side still needs something to spin in. There are two ways to use them.
 *   Alone, on the line of the hinge pin or servo it crosses, so its middle stays put while the arm moves.
 *   In pairs, side by side or with an axle floating between them, anywhere. The middle slides a little as the distance changes.
 */
export const isBend = (p: { id: string }) => !!defOf(p).bends;

export interface Bend { part: Part; /** body that carries the shaft on each side; a floating shaft counts as carried by whatever holds its far end */ sides: [number, number]; /** is the shaft on that side a floating one? */ floats: [boolean, boolean] }
/** Axles that hang between two universal joints. */
export interface Floating { parts: Part[]; ends: [Part, Part] }

/** Shafts that nothing holds but a universal joint at each end. Keyed by node. */
export function floating(nodes: Node[], held: (node: number) => boolean, parts: Part[]): Map<number, Floating> {
  const out = new Map<number, Floating>(), by = new Map(parts.map(p => [p.uid, p]));
  nodes.forEach((n, i) => {
    const all = [...n.parts].map(u => by.get(u)!), ends = all.filter(isBend), rest = all.filter(p => !isBend(p));
    if (!held(i) && ends.length === 2 && rest.every(p => p.id === 'axle')) out.set(i, { parts: rest, ends: [ends[0], ends[1]] });
  });
  return out;
}

export const SPLIT = 'Its two sides are on separate pieces. Join those with a hinge or a servo first';
const OFF = 'Its shafts would pull apart here. Put it in line with the hinge pin or the servo, or use two in a row';

/** Why the shafts on the two sides would not stay together, or null when all is well. */
export function pullsApart(at: V3, from: number, to: number, floats: boolean, joints: Joint[], links: { a: number; b: number }[] = []): string | null {
  if (from === to) return null;
  const came = new Map<number, Joint | null>([[from, null]]), queue = [from];
  for (let b = queue.shift(); b !== undefined && !came.has(to); b = queue.shift()) for (const j of joints) {
    const next = j.a === b ? j.b : j.b === b ? j.a : -1;
    if (next >= 0 && !came.has(next)) { came.set(next, j); queue.push(next); }
  }
  if (!came.has(to)) { // links hold pieces together as well, but never keep them turning about one spot
    const near = new Set([from]); for (let n = 0; n < near.size;) { n = near.size; for (const l of [...joints, ...links]) { if (near.has(l.a)) near.add(l.b); if (near.has(l.b)) near.add(l.a); } }
    return !near.has(to) ? SPLIT : floats ? null : 'Its shafts would pull apart here. Use a drive shaft instead';
  }
  if (floats) return null;
  for (let b = to; b !== from;) {
    const j = came.get(b)!, ax = axisOf(j.about);
    if (j.kind === 'slide' || [0, 1, 2].some(i => i !== ax && j.part.pos[i] !== at[i])) return OFF;
    b = j.a === b ? j.b : j.a;
  }
  return null;
}

/**
 * Shaft speeds are measured against whatever carries the shaft. For each shaft that gets its turning only through
 * universal joints, find the body at the other end: that is where the push of the engine is felt, not in the arm.
 */
export function drivenFrom(nodes: Node[], links: [number, number][], constraints: Constraint[], bodies: number[], engines: Set<number>): Map<number, number> {
  const busy = new Set([...engines, ...constraints.flatMap(c => c.terms.map(t => t[0]))]), out = new Map<number, number>();
  nodes.forEach((_, start) => {
    const seen = new Set([start]), queue = [start];
    for (let n = queue.shift(); n !== undefined; n = queue.shift()) {
      if (busy.has(n)) { if (n !== start && bodies[n] !== bodies[start]) out.set(start, bodies[n]); return; }
      for (const [a, b] of links) { const next = a === n ? b : b === n ? a : -1; if (next >= 0 && !seen.has(next)) { seen.add(next); queue.push(next); } }
    }
  });
  return out;
}
