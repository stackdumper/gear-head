import type { V3 } from './math.ts';
import { ROTS, add, dot, eq, key, mul, sub } from './math.ts';
import type { Part, PartSpec } from './build.ts';
import { cells, defOf, dirOf } from './build.ts';
import type { Machine } from './drivetrain.ts';
import type { PartDef } from './parts.ts';

/**
 * Which studs of a part hold on to its neighbours, and which only move with its yellow face. Most moving parts have a face of one stud.
 * A rack slides past whatever is beside it and holds on only with its ends and its smooth back. A slewing ring has one as big as itself: whatever stands on it is bolted to one deck, its underside to the frame, and its rim to nothing.
 */
export const isRing = (p: { id: string }) => !!defOf(p).gear?.ring;
/** Moving parts made for heavy loads. A machine with one of these has all its joints solved exactly, so that nothing gives and every load is known. */
export const carries = (p: { id: string }) => isRing(p) || !!defOf(p).glides;
/** How many studs lie between the back of a moving part and its yellow face. */
export const deep = (def: PartDef) => (def.gear?.ring ? 1 : def.cells.length);
/** The studs right in front of the yellow face. */
export const heads = (p: PartSpec): V3[] => { const d = dirOf(p); return isRing(p) ? cells(p).map(c => add(c, d)) : [add(p.pos, mul(d, defOf(p).cells.length))]; };
/** Does this stud of a part hold on to whatever is next to it there, as far as the part itself is concerned? */
export function grips(p: PartSpec, c: V3, at: V3): boolean {
  if (defOf(p).rack) { const d = dot(sub(at, c), ROTS[p.rot][1]); return d < 0 || Math.abs(dot(sub(at, c), dirOf(p))) === 1; }
  if (!defOf(p).joint) return true;
  return isRing(p) ? eq(at, sub(c, dirOf(p))) : !eq(at, heads(p)[0]);
}
/** What stands on the yellow face and has not come off. */
export const ontop = <T extends PartSpec>(p: T, at: Map<string, T>, off: (q: T) => boolean = () => false): T[] => [...new Set(heads(p).flatMap(c => at.get(key(c)) ?? []))].filter(q => q !== p && !off(q));
/** The name of what holds the two halves of a slewing ring together. */
export const bearing = (uid: number) => `ring:${uid}`;

/** What the bench has to say about slewing rings: teeth that ride along with the deck, and nothing to turn it. */
export function ringNotes(m: Machine, touch: (p: Part, q: Part) => boolean): Machine['notes'] {
  const out: Machine['notes'] = [];
  for (const r of m.parts.filter(isRing)) {
    const near = m.parts.filter(q => q !== r && defOf(q).gear && touch(r, q)), rides = near.filter(q => m.bodyOf.get(q.uid) !== m.bodyOf.get(r.uid));
    for (const q of rides) out.push({ uid: q.uid, text: 'It rides along on top of the ring, so it cannot turn it. Hold its axle on the part below the ring' });
    if (!near.length && m.joints.some(j => j.part === r)) out.push({ uid: r.uid, text: 'Nothing turns this ring yet, so it swings freely. Put an 8T gear or a Worm screw at its rim, with its axle held on the part below' });
  }
  return out;
}
