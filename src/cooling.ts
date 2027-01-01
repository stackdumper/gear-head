import type { Part } from './build.ts';
import { defOf } from './build.ts';
import type { Machine } from './drivetrain.ts';

/** Motors that need the wind of a propeller, and have none on their own shaft now. Filled whenever a machine is worked out; `rated` in power.ts asks. */
export const stifled = new WeakSet<Part>();
/** Looks at every motor that cools itself with its propeller, and says so where there is none. */
export function coolingNotes(m: Machine): Machine['notes'] {
  const out: Machine['notes'] = []; for (const p of m.parts) if (defOf(p).engine?.fan) {
    const { parts } = m.nodes[m.shaft(p.uid, 0)], blown = m.parts.some(q => defOf(q).prop && parts.has(q.uid)); if (blown) { stifled.delete(p); continue; } stifled.add(p);
    if (parts.size > 1) out.push({ uid: p.uid, text: 'It gets hot without a propeller on its own shaft, and holds nearly all of its pull back. An E-motor is the one for wheels and gears' });
  } return out;
}
