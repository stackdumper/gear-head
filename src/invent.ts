import type { Part } from './build.ts';
import { compile } from './drivetrain.ts';
import { BODIES } from './inventbodies.ts';
import type { BodyName, Hull, Mood } from './inventbodies.ts';
import { liveryFor } from './inventcolours.ts';
import { NEEDS, clears, nimble, poise, steady, weighDown } from './inventbalance.ts';
import type { Ask, Fitted, ToolId } from './inventtools.ts';
import { ARMS, fit, wishes } from './inventtools.ts';
import { Bench, Luck, Misfit } from './inventkit.ts';
import { kindOfIt } from './inventread.ts';
import type { Layout, Ride } from './inventmoves.ts';
import { LAYOUTS, PULL, bending, legged, tracked, wheeled, winged } from './inventmoves.ts';
import type { Made } from './robotplan.ts';
import { dismiss, enroll } from './robotplan.ts';

/** What one is asked for: its own number, how far out it lives, in what country, the number of its family, and its part in the crew. */
export interface Order { seed: number; level: number; country: number; family: number; role: number }
export const codeOf = (o: Order) => `g${o.seed.toString(36)}.${o.level}${o.country}${o.role}.${o.family.toString(36)}`;
export const orderOf = (code: string): Order | null => { const m = /^g([0-9a-z]+)\.([1-5])([0-8])([0-9])\.([0-9a-z]+)$/.exec(code); return m && { seed: parseInt(m[1], 36), level: +m[2], country: +m[3], role: +m[4], family: parseInt(m[5], 36) }; };
export const isInvented = (kind: string) => orderOf(kind) !== null;

type Way = Layout | 'tracks' | 'half' | 'legs' | 'bends' | 'wings';
export const WAYS: { id: Way; from: number; often: number; least: number; most: number; /** countries where it is seen more often */ suits: number[] }[] = [
  ...LAYOUTS.map(l => ({ ...l, suits: { car: [0, 8], six: [2, 3], eight: [7, 2], bow: [0], stern: [1], drag: [4, 3], roller: [8, 5], dolly: [6] }[l.id] })),
  { id: 'tracks', from: 1, often: 4.4, least: 6, most: 21, suits: [7, 2, 5] }, { id: 'half', from: 2, often: 4, least: 11, most: 17, suits: [7, 3] }, { id: 'legs', from: 2, often: 9, least: 7, most: 13, suits: [7, 5] }, { id: 'bends', from: 1, often: 1.5, least: 9, most: 14, suits: [1, 5] }, { id: 'wings', from: 3, often: 1.5, least: 5, most: 9, suits: [2, 6] },
];
/** How heavy and how long each size is meant to be, and how far out from the middle its hubs may stand. */
const SIZES: { mass: number; long: [number, number]; hub: [number, number] }[] = [{ mass: 30, long: [4, 7], hub: [2, 3] }, { mass: 44, long: [5, 10], hub: [2, 4] }, { mass: 64, long: [7, 14], hub: [2, 4] }, { mass: 94, long: [10, 17], hub: [3, 5] }, { mass: 135, long: [13, 21], hub: [3, 5] }];
const LIKELY = [[5, 4, 0, 0, 0], [2, 4, 3, 0, 0], [0.6, 2, 4, 2, 0], [0.3, 1, 3, 4, 2], [0, 0.6, 2, 4, 4]];
const BODY: Record<BodyName, { often: number; moods: Mood[]; /** sizes */ of: [number, number]; ways?: Way[]; not?: Way[] }> = {
  wedge: { often: 2, moods: ['sharp'], of: [1, 4], not: ['legs', 'bow', 'roller', 'wings', 'tracks', 'half'] }, boiler: { often: 2.8, moods: ['round'], of: [0, 4], not: ['bow', 'wings'] }, keep: { often: 1.4, moods: ['plain', 'sharp'], of: [0, 4], not: ['legs', 'wings', 'drag'] }, van: { often: 2, moods: ['plain', 'round'], of: [0, 4], not: ['legs', 'wings', 'drag'] }, beetle: { often: 1.5, moods: ['round'], of: [0, 4], not: ['wings'] }, cage: { often: 1.9, moods: ['plain', 'sharp'], of: [0, 3], not: ['legs', 'wings'] }, lorry: { often: 2, moods: ['plain', 'round'], of: [1, 4], not: ['wings', 'bow', 'bends', 'legs', 'roller'] },
  needle: { often: 1.5, moods: ['sharp', 'round'], of: [0, 2], ways: ['car', 'drag', 'six', 'dolly'] }, ship: { often: 1.9, moods: ['plain', 'sharp'], of: [1, 4], not: ['legs', 'wings', 'bow', 'roller'] }, bird: { often: 2.6, moods: ['round'], of: [0, 3], not: ['wings', 'bends'] }, fish: { often: 1.6, moods: ['sharp', 'round'], of: [0, 3], not: ['wings', 'bends', 'bow'] }, snail: { often: 1.4, moods: ['round'], of: [0, 3], not: ['wings', 'bends'] }, house: { often: 1.8, moods: ['plain'], of: [1, 4], not: ['wings', 'drag'] }, dome: { often: 1.6, moods: ['round'], of: [0, 4], not: ['wings', 'drag'] },
  rocket: { often: 1.3, moods: ['sharp', 'round'], of: [0, 3], not: ['wings', 'roller', 'bends'] }, golem: { often: 1.6, moods: ['plain', 'sharp'], of: [1, 4], not: ['legs', 'wings', 'drag'] }, cake: { often: 1.1, moods: ['round'], of: [0, 3], not: ['wings', 'drag'] }, head: { often: 1.0, moods: ['plain', 'round'], of: [0, 4], not: ['wings', 'drag'] }, boot: { often: 1, moods: ['round', 'plain'], of: [0, 3], not: ['wings', 'bends', 'drag'] }, light: { often: 0.5, moods: ['plain', 'round'], of: [1, 4], not: ['wings', 'drag'] }, organ: { often: 0.8, moods: ['plain'], of: [1, 4], not: ['wings', 'drag'] }, tank: { often: 1.5, moods: ['plain', 'sharp'], of: [2, 4], ways: ['tracks', 'half', 'six', 'eight'] }, belly: { often: 1, moods: ['round', 'plain', 'sharp'], of: [0, 4], ways: ['wings'] },
};

export interface Invention { code: string; order: Order; body: BodyName; way: Way; size: number; ride: Ride; hull: Hull; form: Made; livery: [string, string, string]; mass: number; /** how high its balance point is, and how many tries it took */ high: number; tries: number; whys: string[]; tall: boolean; dips: boolean; /** how hard it is to push over, see inventbalance.ts */ side: number; tools: Fitted[] }
/** Draws one: everything about it that is chosen and not worked out. Throws a Misfit when it does not come together. */
function* draw(o: Order, idea: Luck, luck: Luck, mood: Mood, plain: boolean, slim: number, bare: boolean): Generator<void, Omit<Invention, 'code' | 'order' | 'tries' | 'whys' | 'livery'>> {
  const size = Math.max(0, idea.weigh([0, 1, 2, 3, 4], s => LIKELY[o.level - 1][s]) - (plain ? 1 : 0)), S = SIZES[size], way = idea.weigh(WAYS, w => (plain && w.id !== 'car' && w.id !== 'tracks' || w.from > o.level || w.least > S.long[1] || w.most < S.long[0] || size > 2 && ['bow', 'stern', 'dolly', 'bends', 'wings', 'legs', 'roller'].includes(w.id) && size > 3 || size > 1 && w.id === 'roller' || size > 2 && w.id === 'legs' || size > 0 && w.id === 'dolly' ? 0 : w.often * (w.suits.includes(o.country) ? 2.5 : 1))) , l0 = Math.max(S.long[0], way.least), long = luck.int(l0, Math.max(l0, Math.min(S.long[1], way.most) - slim * 2));
  const body = luck.weigh(Object.keys(BODY) as BodyName[], k => { const q = BODY[k]; return size < q.of[0] || size > q.of[1] || q.ways && !q.ways.includes(way.id) || q.not?.includes(way.id) ? 0 : q.often * (q.moods.includes(mood) ? 2.5 : 1); }); let hub = Math.min(5, luck.int(...S.hub) + (slim > 1 ? 1 : 0)); const wants: ToolId[] = bare ? ['bumper'] : wishes(idea.fork(3), o.level, size, way.id === 'wings', o.role, body), big = wants.includes('cannon'); let mass = S.mass + (big ? 34 : 0), b!: Bench, ride!: Ride, hull!: Hull, tools: Fitted[] = [];
  // Once to see how heavy it gets and how well it stands. If that is not good enough, again: with stronger motors, or with its wheels further out.
  for (let go = 0; go < 4; go++) {
    b = new Bench(); const wish = { long, mass, hub, luck: luck.fork(1), level: o.level }; ride = way.id === 'tracks' ? tracked(b, wish) : way.id === 'half' ? tracked(b, wish, true) : way.id === 'legs' ? legged(b, wish) : way.id === 'bends' ? bending(b, wish) : way.id === 'wings' ? winged(b, wish) : wheeled(b, wish, way.id); yield;
    hull = BODIES[body](b, ride, { luck: luck.fork(2), mood, size: Math.max(0, size - slim - (way.id === 'legs' ? 2 : 0)), level: o.level, gun: big }); yield; tools = yield* arm(b, wants, { luck: luck.fork(4), size, level: o.level, ride, hull }, bare); yield; const { m } = b.weight; if (m > S.mass * (bare ? 2.6 : 1.7) + (big ? 34 : 0) + (way.id === 'legs' ? 30 : 0)) throw new Misfit(`too heavy for its size: ${body}`);
    if (ride.turns === 'flies') { if (m > 42 && mass <= 42) { mass = 43; continue; } if (m > 64) throw new Misfit('too heavy to fly'); break; } const weak = ride.force < m * PULL * 0.92, tips = poise(b, ride).side < NEEDS.side * (ride.turns === 'skids' ? 1.18 : 1); if (!weak && !tips || tips && hub > 5) break; if (weak) { if (mass > m * 1.05) break; mass = m * 1.08; } if (tips) hub++;
  }
  let q = poise(b, ride); if (ride.turns !== 'flies') { q = weighDown(b, ride, size > 1 || way.id === 'stern' || way.id === 'bow' ? 6 : 3); if (!steady(q, ride)) throw new Misfit(q.side < NEEDS.side ? 'would fall on its side' : q.end && q.holds < (ride.holds ?? NEEDS.holds) ? 'too light on the wheels that steer' : 'would fall on its nose or its tail'); if (ride.force < q.mass * (ride.tall ? 3.3 : ride.turns === 'skids' ? 4.6 : ride.turns === 'bends' ? 4 : 4.4)) throw new Misfit('too weak for its weight'); if (nimble(b, ride, q) < NEEDS.nimble * Math.max(1, Math.sqrt(q.mass / 85)) || way.id === 'eight' && q.mass > 200 || way.id === 'six' && (q.mass > 230 || q.mass > 165 && ride.x1 - ride.x0 > 15)) throw new Misfit('would hardly turn'); } const room = ride.turns === 'flies' ? { rolls: 9, brakes: 9 } : clears(b, ride, q); if (room.rolls < 0) throw new Misfit('would plough up the ground'); const { mass: m, high: y } = q, parts = b.parts; yield; whole(parts); yield; const tall = ride.turns !== 'flies' && (q.front < 1.15 || q.side < 1.15 || !!ride.tall); return { body, way: way.id, size, ride, hull, mass: m, high: y, side: q.side, tall, dips: room.brakes < 0.2, tools, form: { parts, face: hull.face, mast: hull.mast, ...(hull.pipes?.length ? { pipes: hull.pipes } : {}), wears: hull.wears } };
}
/** Everything has to hang together, and whatever moves has to be free to: the bench is asked as it would be by a player. */
function whole(parts: Part[]) { const m = compile(parts.filter(p => !['booster', 'warhead', 'bigwarhead'].includes(p.id))), bad = m.notes.find(n => /joined to the|muzzle|no power|Not attached|nothing here uses|separate pieces|sits on|too many/i.test(n.text)); if (m.bodies.length > 1 && m.bodies.length - 1 > m.joints.length || bad) throw new Misfit(bad?.text ?? 'comes in two'); }
/** Puts on what it is to have, and something else where that does not fit. Whoever should have a weapon and gets none is not finished. */
function* arm(b: Bench, wants: ToolId[], a: Ask, bare: boolean): Generator<void, Fitted[]> {
  const out: Fitted[] = []; for (const id of wants) { let f: Fitted | null = null; for (const k of [id, ...(ARMS.includes(id) ? ['rapid', 'sentry'] : a.ride.tall ? ['ball', 'sentry', 'layer'] : ['spikes', 'plough', 'bumper']) as ToolId[]]) { if (k !== id && (a.ride.turns === 'flies' || out.some(o => o.id === k) || (k === 'rapid' || k === 'layer') && a.level < 3 || (k === 'sentry' || k === 'ball') && a.level < 2)) continue; f = fit(b, k, a); yield; if (f) break; } if (f) out.push(f); }
  if (wants.length && !out.length && !bare) throw new Misfit('no room for what it should have'); return out;
}
const made = new Map<string, Invention>();
/** Invents the robot with this code, a little at a time: every `yield` is a good place to stop for now. */
export function* inventing(code: string): Generator<void, Invention> {
  const was = made.get(code); if (was) return was; const order = orderOf(code); if (!order) throw new Error(`No robot is called ${code}`); const kin = new Luck(order.family), mood = kin.of(['round', 'plain', 'sharp'] as const), livery = liveryFor(kin.fork(1), order.country), whys: string[] = [];
  for (let tries = 1; tries < 170; tries++) { try { const d = yield* draw(order, new Luck(Math.imul(order.seed + 1, 0x1f123bb5) ^ Math.imul(Math.floor(tries / 8) + 1, 0x5bd1e995)), new Luck(Math.imul(order.seed + 1, 0x2545f491) ^ Math.imul(tries, 0x6c8e9cf5)), mood, tries > 65, Math.floor((tries % 8) / 2), tries > 97), i: Invention = { ...d, code, order, livery, tries, whys }; made.set(code, i); enroll(code, kindOfIt({ ...i, parts: i.form.parts, level: order.level, luck: new Luck(order.seed * 7 + 3) }), i.form); return i; } catch (e) { if (!(e instanceof Misfit) && !/short|neck/.test(String(e))) throw e; whys.push(String((e as Error).message)); yield; } }
  throw new Error(`${code}: ${whys.join('; ')}`);
}
export const invent = (code: string): Invention => { const g = inventing(code); let r = g.next(); while (!r.done) r = g.next(); return r.value; };
/** As if it had never been thought of. The same code gives the same machine again. */
export const forget = (code: string) => { made.delete(code); dismiss(code); };
