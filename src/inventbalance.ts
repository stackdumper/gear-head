import { massOf } from './balance.ts';
import { cells, defOf } from './build.ts';
import type { Bench } from './inventkit.ts';
import { at, body, both } from './inventkit.ts';
import type { Ride } from './inventmoves.ts';

/** How well something stands on its wheels. All of them are sines or nearly: 1 means it takes as much as its tyres can give. */
export interface Poise { mass: number; /** balance point: how far ahead, and how high over the ground */ x: number; high: number; /** how far it is from the middle between its axles, from -1 to 1 */ off: number; /** how hard it may turn, pull away and brake before it goes over */ side: number; rear: number; front: number; /** how much of it stands on the wheels that steer, from 0 to 1, and on which end those are; -1 when none steer, or at both ends */ holds: number; end: number }
export function poise(b: Bench, r: Ride): Poise {
  const { m, x, y } = b.weight, [aft, fore] = stands(r), half = (at: number) => Math.max(0.3, ...r.wheels.filter(w => Math.abs(w.x - at) < 0.1).map(w => Math.abs(w.z))), t = Math.min(1, Math.max(0, (x - aft) / (fore - aft || 1)));
  const st = r.turns === 'steers' ? r.wheels.filter(w => w.steers) : [], ahead = st.some(w => w.x === fore), astern = st.some(w => w.x === aft), end = ahead === astern ? 0 : ahead ? 1 : -1;
  return { off: 2 * t - 1, holds: end ? (end > 0 ? t : 1 - t) : -1, end, mass: m, x, high: y, side: (half(aft) * (1 - t) + half(fore) * t) / y, rear: (x - aft) / y, front: (fore - x) / y };
}
/** The first and the last of its wheels that stand on the ground: at the ends of a track they are often higher. */
const stands = (r: Ride): [number, number] => { const low = (w: Ride['wheels'][number]) => w.y - w.r, least = Math.min(...r.wheels.map(low)), xs = r.wheels.filter(w => low(w) < least + 0.75).map(w => w.x); return [Math.min(...xs), Math.max(...xs)]; };
/** How much room its nose has over the ground, in studs: while it drives along, and when it brakes hard and dips. A nose that digs in stops everything. */
export function clears(b: Bench, r: Ride, p: Poise): { rolls: number; brakes: number } {
  const [aft, fore] = stands(r), mid = (aft + fore) / 2, feet = Math.min(...r.wheels.map(w => w.y + 0.5 - w.r)), gives = r.turns === 'skids' ? 0.1 : r.wheels.some(w => w.x === fore && w.r < 1.3) ? 0.48 : 0.3, dips = 0.04 + (0.24 * p.high) / (fore - aft || 1); let rolls = 9, brakes = 9;
  for (const q of b.parts) if (defOf(q).layer !== 'link' && !/^wheel|tread/.test(q.id)) for (const c of cells(q)) if (c[0] > fore + 1) { const free = c[1] - 0.5 - feet - gives; rolls = Math.min(rolls, free - 0.045 * (c[0] - mid)); brakes = Math.min(brakes, free - dips * (c[0] - mid)); } return { rolls, brakes };
}
/** How readily it comes round in a bend: what its steering wheels carry, times how far they are from the others, against all the weight that has to be swung round. Those that steer at both ends always do. */
export function nimble(b: Bench, r: Ride, p: Poise): number {
  if (r.turns !== 'steers' || !p.end) return 1; const mid = (steers: boolean) => { const l = r.wheels.filter(w => w.steers === steers); return l.reduce((s, w) => s + w.x, 0) / (l.length || 1); }; let swing = 0; for (const q of b.parts) { const m = massOf(q), cs = cells(q); for (const c of cs) swing += (m * ((c[0] - p.x) ** 2 + c[2] ** 2)) / cs.length; }
  return (p.holds * Math.abs(mid(true) - mid(false)) * p.mass) / swing;
}
/** What is needed to be let out: less for those that go gently, see `tall` in robotplan.ts. */
export const NEEDS = { off: 0.42, tracks: 0.9, nimble: 0.14, side: 1.04, rear: 0.6, front: 0.72, holds: 0.3 };
/** So much push for its weight would throw it over backwards. On plain wheels all of it comes at once; tracks, legs and the half-and-half ones are longer in the back, or slower. */
const pulls = (r: Ride, mass: number) => (r.turns === 'steers' && !r.tall && !r.holds ? Math.min(1.05, (1.4 * r.force) / (mass * 20)) : Math.min(0.85, r.force / (mass * 20)));
/** On tracks it pulls away and stops harder than on wheels. */
const ends = (r: Ride) => (r.turns === 'skids' ? [NEEDS.tracks, NEEDS.tracks] : [NEEDS.rear, NEEDS.front]);
export const steady = (p: Poise, r: Ride) => (r.turns !== 'steers' || Math.abs(p.off) < NEEDS.off) && p.side >= NEEDS.side * (r.turns === 'skids' ? 1.18 : 1) && (!p.end || p.holds >= (r.holds ?? NEEDS.holds)) && p.rear >= Math.max(ends(r)[0], pulls(r, p.mass)) && p.front >= ends(r)[1];
/** Puts weights into the chassis, out of sight, until it stands well: low down, and at the end that is too light. At most so many. Says whether it does. */
export function weighDown(b: Bench, r: Ride, most: number): Poise {
  let p = poise(b, r); for (let n = 0; n < most && !steady(p, r); n++) {
    const light = p.rear < Math.max(ends(r)[0], pulls(r, p.mass)) ? 1 : p.front < ends(r)[1] ? -1 : r.turns === 'steers' && Math.abs(p.off) >= NEEDS.off ? -Math.sign(p.off) : p.end && p.holds < (r.holds ?? NEEDS.holds) ? p.end : 0, to = light > 0 ? 99 : light < 0 ? -99 : p.x, spots = b.parts.filter(q => q.id === 'block' && q.pos[1] === r.y && q.wide === 3 && q.high === 1 && q.color < 3 && q.n >= 1 && Math.abs(q.pos[2]) <= 1); if (!spots.length) break;
    let best = spots[0], x = 0, near = Infinity; for (const q of spots) for (let k = 0; k < q.n; k++) { const d = Math.abs(q.pos[0] + k - to); if (d < near) { near = d; best = q; x = q.pos[0] + k; } }
    const { n: long, pos, color } = best; b.drop(best); if (!b.put(at('ballast', x, r.y, 0), ...both(body('block', [pos[0], r.y, 1], [long, 1, 1], color)), ...(x > pos[0] ? [body('block', [pos[0], r.y, 0], [x - pos[0], 1, 1], color)] : []), ...(x < pos[0] + long - 1 ? [body('block', [x + 1, r.y, 0], [pos[0] + long - 1 - x, 1, 1], color)] : []))) { b.put(body('block', [pos[0], r.y, -1], [long, 1, 3], color)); break; } p = poise(b, r);
  } return p;
}
