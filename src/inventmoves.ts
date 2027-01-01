import { DARK, at, beam, body, both } from './inventkit.ts';
import type { Bench, Luck } from './inventkit.ts';
import { Misfit } from './inventkit.ts';

/**
 * Ways to get about. Each lays a chassis on the bench with everything that drives and steers it, and says where there is room for a body on top.
 * All of them are 3 studs wide in the middle (`z` from -1 to 1), with the wheels to both sides. X is ahead.
 */
export type WheelId = 'wheelS' | 'wheelM' | 'wheelL';
export interface Wheel { x: number; y: number; z: number; r: number; drives: boolean; steers: boolean }
export interface Ride {
  /** how it turns: front wheels, one side faster than the other, a joint in the middle, or as it likes in the air */ turns: 'steers' | 'skids' | 'bends' | 'flies';
  /** first and last stud of the middle part, and the lowest row that is free along all of it */ x0: number; x1: number; deck: number;
  /** the row the chassis itself is in */ y: number;
  /** studs to each side of the middle that are free between the wheels, and out to the edge of the wheels; and the first row above the wheels */ low: number; wide: number; over: number;
  wheels: Wheel[]; /** all that its motors push with, in Newtons, and studs a second flat out */ force: number; pace: number;
  /** a second part in front of or behind a joint, free to be built on */ other?: { x0: number; x1: number; deck: number; low: number }; /** where somebody could drive through under it */ under?: number;
  /** motors and packs that stand open on top and are better left to be seen */ bare?: { x0: number; x1: number; top: number }; /** stands on legs */ tall?: boolean; /** how much of its weight has to stand on the wheels that steer, where the others hold on to the ground more than usual */ holds?: number;
}
/** What is wanted: how many studs long the chassis is, and how heavy the whole thing will be. */
export interface Wish { long: number; mass: number; /** studs from the middle to the hubs */ hub: number; luck: Luck; level: number }

const R = { wheelS: 1, wheelM: 1.8, wheelL: 2.25 } as const, HOME = { wheelS: 0, wheelM: 1, wheelL: 1 } as const;
/** `hub` sits in the wheels, `two` adds a second motor behind each of those. `big` is a large one on each side. `twin` lies along the middle and drives both wheels through a differential, so that they still get round corners: very strong, and half as fast. */
type Motor = 'hub' | 'two' | 'big' | 'twin' | 'none';
const TORQUE: Record<Motor, number> = { hub: 160, two: 360, big: 660, twin: 3000, none: 0 }, SPIN: Record<Motor, number> = { hub: 24, two: 25, big: 27, twin: 10.5, none: 99 };
interface Axle { x: number; wheel: WheelId; motor: Motor; steer?: boolean; /** so many wheels side by side */ many?: number; /** on springs: where some wheels are and others are not, those without carry nearly all of it, and the others neither steer nor pull */ soft?: boolean; /** it steers at both ends, so the wheels in the middle may go round together: then the inner one does not spin in a bend and take all the drive */ even?: boolean }
/** Newtons for each unit of mass: with this much it gets up the hills it is sent over. */
export const PULL = 5.2;
/** The smallest motors that are enough for so much mass, on these axles. `room`: how many studs are free ahead of the last axle, and behind the first. */
function motors(axles: Axle[], mass: number, luck: Luck) {
  const need = mass * PULL, sum = () => axles.reduce((s, a) => s + TORQUE[a.motor] / R[a.wheel], 0), rest = axles.filter(a => !a.steer), last = rest[rest.length - 1], all = mass > 45 || rest.every(a => axles.some(q => q.steer && q.x < a.x)) || luck.is(0.5); for (const a of axles) { a.motor = a.steer && (all || axles.length > 2) ? 'hub' : 'none'; a.soft ||= axles.length > 2; }
  if (all) for (const a of axles) if (a.steer) a.motor = 'hub'; for (const m of ['hub', 'two', 'big'] as const) for (const a of rest) if (sum() < need) a.motor = m; for (const a of axles) if (a.steer && sum() < need) a.motor = 'hub'; if (last && sum() < need) last.motor = 'twin';
  if (!axles.some(a => a.motor !== 'none')) axles[axles.length - 1].motor = 'hub'; if (sum() < need * 0.85) throw new Misfit('too heavy for its motors'); return sum();
}
const packsFor = (axles: Axle[]) => { const hubs = axles.reduce((s, a) => s + (a.motor === 'hub' ? 2 : a.motor === 'two' ? 2 : a.motor === 'twin' ? 21 : 0), 0); return hubs ? Math.min(4, Math.ceil(hubs / 7)) : 0; };

/** An axle with its wheels. The middle part is laid round it afterwards. `way`: on which side of it there is room for a motor along the middle. */
function axle(b: Bench, a: Axle, hub: number, out: Wheel[], way: 1 | -1 = 1) {
  const { x, wheel, motor, steer } = a, y = HOME[wheel], r = R[wheel], many = a.many ?? 1; let z = hub;
  if (motor === 'big') { b.must(...both(at('bigmotor', x, y, 1, 'z', { up: 'x' }))); z = 4; b.must(...both(at('spring', x, y, z++, 'z'), ...(many > 1 ? [at('axle', x, y, z, 'z', { n: many })] : []))); }
  else if (motor === 'twin') {
    b.must(a.even ? at('lockdiff', x, y, 0, 'x', { tune: 1, channel: 'x' }) : at('diff', x, y, 0), at('twinmotor', x + way, y, 0, way > 0 ? 'x' : '-x')); z = Math.max(3, hub); b.must(...both(at('axle', x, y, 1, 'z', { n: z - 1 }), at('spring', x, y, z++, 'z'), ...(many > 1 ? [at('axle', x, y, z, 'z', { n: many })] : [])));
  } else {
    if (y === 0) b.must(beam(x, 0, -(hub - 1), 2 * hub - 1, 'z'));
    if (motor === 'two') { z = Math.max(hub, 3); b.must(at('block', x, y, 0, 'x', { n: 1, high: 1, wide: 1, color: 0 })); if (z > 3) b.must(...both(beam(x, y, 1, z - 3, 'z'))); if (a.soft) b.must(...both(at('emotor', x, y, z - 2, 'z'), at('spring', x, y, z++, 'z'), at('hubmotor', x, y, z, 'z'))); else b.must(...both(at('emotor', x, y, z - 2, 'z'), at('hubmotor', x, y, z, 'z'))); z++; }
    else { if (y && hub > 2) b.must(...both(beam(x, y, 2, hub - 2, 'z'))); if (steer) b.must(...both(at('steer', x, y, z++, 'z'))); else if (a.soft && motor === 'hub') b.must(...both(at('spring', x, y, z++, 'z'))); if (motor === 'hub') b.must(...both(at('hubmotor', x, y, z++, 'z'))); else if (!steer) b.must(...both(at('spring', x, y, z++, 'z'))); if (many > 1) b.must(...both(at('axle', x, y, z, 'z', { n: many }))); }
  }
  for (let k = 0; k < many; k++) { b.must(...both(at(wheel, x, y, z + k, 'z'))); } out.push({ x, y, z: z + many - 1, r, drives: motor !== 'none', steers: !!steer }, { x, y, z: -z - many + 1, r, drives: motor !== 'none', steers: !!steer });
}
/** The middle part, round the motors that are there already: batteries behind walls, and blocks for the rest. */
function spine(b: Bench, x0: number, x1: number, y: number, packs: number, color = 0) {
  for (let x = x0; x <= x1;) {
    const open = (q: number) => q <= x1 && [-1, 0, 1].every(z => b.free(q, y, z)); if (!open(x)) { for (const z of [-1, 0, 1]) if (b.free(x, y, z)) b.put(body('block', [x, y, z], [1, 1, 1], color)); x++; continue; }
    if (packs && open(x + 1)) { let n = 1; while (n < packs && open(x + n * 2) && open(x + n * 2 + 1)) n++; for (let k = 0; k < n; k++) b.must(at('battery', x + k * 2, y, 0)); b.must(...both(body('block', [x, y, 1], [n * 2, 1, 1], color))); packs -= n; x += n * 2; continue; }
    let n = 1; while (open(x + n)) n++; b.must(body('block', [x, y, -1], [n, 1, 3], color)); x += n;
  } return packs;
}
const paceOf = (axles: Axle[]) => Math.min(...axles.filter(a => a.motor !== 'none').map(a => SPIN[a.motor] * R[a.wheel])) * 0.92;
/** What is left to be said about a chassis once it stands. */
function ride(b: Bench, axles: Axle[], wheels: Wheel[], x0: number, x1: number, force: number, hub: number, more: Partial<Ride> = {}): Ride {
  const tall = axles.some(a => a.motor === 'twin'), top = Math.max(...wheels.map(w => w.y + 0.5 + w.r)); return { turns: 'steers', x0, x1, y: 1, deck: tall ? 3 : 2, low: hub - 1, wide: Math.max(...wheels.map(w => w.z)), over: Math.ceil(top - 0.05), wheels, force, pace: paceOf(axles), ...more };
}
const gap = (a: WheelId, c: WheelId) => Math.ceil(R[a] + R[c] + 0.15);

/** Two to four axles, or a wheel in the middle at one end. */
export type Layout = 'car' | 'six' | 'eight' | 'bow' | 'stern' | 'drag' | 'roller' | 'dolly';
export const LAYOUTS: { id: Layout; from: number; often: number; least: number; most: number }[] = [
  { id: 'car', from: 1, often: 2.6, least: 5, most: 17 }, { id: 'six', from: 1, often: 2, least: 10, most: 20 }, { id: 'eight', from: 2, often: 1.6, least: 14, most: 23 }, { id: 'bow', from: 1, often: 2, least: 4, most: 9 }, { id: 'stern', from: 1, often: 2.6, least: 4, most: 9 }, { id: 'drag', from: 1, often: 1.8, least: 9, most: 17 }, { id: 'roller', from: 2, often: 1.3, least: 9, most: 15 }, { id: 'dolly', from: 1, often: 1.6, least: 4, most: 8 },
];
export function wheeled(b: Bench, w: Wish, layout: Layout): Ride {
  const { luck, mass } = w, L = w.long, x0 = -Math.floor(L / 2), x1 = x0 + L - 1, wheels: Wheel[] = []; let axles: Axle[] = []; const big = mass > 75 || luck.is(0.35), tight = layout === 'six' ? 12 : layout === 'eight' ? 17 : 0, W: WheelId = big && L >= tight - 1 ? 'wheelL' : mass < 32 && luck.is(0.35) ? 'wheelS' : 'wheelM', in0 = L < tight ? 0 : luck.int(0, Math.min(3, Math.floor((L - 5) / 4))), in1 = L < tight ? 0 : luck.int(0, Math.min(2, Math.floor((L - 5) / 4))), set = (...l: [number, WheelId, boolean][]) => { axles = l.map(([x, wheel, steer]) => ({ x, wheel, motor: 'none' as Motor, steer })); };
  if (layout === 'bow' || layout === 'stern') return trike(b, w, layout === 'bow' ? 1 : -1, W === 'wheelS' ? 'wheelM' : W);
  if (layout === 'car') set([x1 - in1, W, true], [x0 + in0, W, false]);
  else if (layout === 'six') { const g = gap(W, W), m = luck.is(0.5) ? x0 + in0 + g : Math.round((x0 + x1) / 2); const ends = mass > 80 || luck.is(0.4); set([x1 - in1, W, true], [ends ? x0 + in0 : x0 + in0 + g, W, ends], [ends ? m : x0 + in0, W, false]);
    if (m - x0 - in0 < g || x1 - in1 - m < g) throw new Misfit('too short for six wheels'); }
  else if (layout === 'eight') { const g = gap(W, W), a = x1 - in1, d = x0, s = luck.is(0.5) ? g : Math.max(g, Math.round((a - d) / 3)); set([a, W, true], [a - s, W, false], [d + s, W, false], [d, W, true]); if (a - d - 2 * s < g) throw new Misfit('too short for eight wheels'); }
  else if (layout === 'drag') { set([x1, luck.is(0.5) ? 'wheelS' : 'wheelM', true], [x0 + luck.int(0, 1), 'wheelL', false]); axles[1].many = luck.is(0.4) ? 2 : 1; }
  else if (layout === 'dolly') { const ahead = luck.is(0.6); set([x1, ahead ? 'wheelL' : 'wheelS', !ahead], [x0, ahead ? 'wheelS' : 'wheelL', ahead]); }
  else return roller(b, w);
  if (axles.length > 2 && axles[0].steer && axles.some(a => a.steer && a !== axles[0])) for (const a of axles) a.even = true; const force = motors(axles, mass, luck); if (axles.length === 2 && axles[1].steer !== axles[0].steer && (axles[0].steer ? axles[0].x < axles[1].x : axles[1].x < axles[0].x) && axles.some(a => !a.steer && a.motor !== 'hub' && a.motor !== 'none')) throw new Misfit('too heavy to be steered from behind'); // the wheels in front cannot both pull hard and hold it in the bend
  const hub = Math.max(w.hub, axles.some(a => a.motor === 'twin' || a.motor === 'big' || a.motor === 'two') ? 3 : 2); for (const a of axles) { const long = a.motor === 'twin', clear = (way: number) => a.x + 3 * way <= x1 && a.x + 3 * way >= x0 && !axles.some(q => q !== a && (q.x - a.x) * way > 0 && (q.x - a.x) * way < 4), way = clear(1) ? 1 : -1; if (long && !clear(way)) throw new Misfit('no room for its motor'); axle(b, a, hub, wheels, way); } spine(b, x0, x1, 1, packsFor(axles)); return ride(b, axles, wheels, x0, x1, force, hub);
}
/** One wheel in the middle, in a fork, at the front (`way` 1) or behind. */
function trike(b: Bench, w: Wish, way: 1 | -1, W: WheelId): Ride {
  const { luck, mass } = w, L = w.long, x0 = -Math.floor(L / 2), x1 = x0 + L - 1, wheels: Wheel[] = [], far = W === 'wheelL' ? 3 : 2, end = way > 0 ? x1 : x0, xw = end + way * (far + 1), main: Axle = { x: way > 0 ? x0 + luck.int(0, L > 6 ? 1 : 0) : x1, wheel: luck.is(0.25) ? 'wheelL' : W, motor: 'none' }, axles = [main];
  const force = motors(axles, mass - 80 / R[W] / PULL, luck) + 80 / R[W], hub = Math.max(w.hub, main.motor === 'hub' ? 2 : 3); if (main.motor === 'twin' && L < 5) throw new Misfit('no room for its motor'); axle(b, main, hub, wheels, way);
  b.must(beam(way > 0 ? end + 1 : end - 1, 1, -1, 1), beam(way > 0 ? end + 1 : end - far, 1, -2, far), at('steer', xw, 1, -2, 'z'), at('hubmotor', xw, 1, -1, 'z'), at(W, xw, 1, 0, 'z')); wheels.push({ x: xw, y: 1, z: 0, r: R[W], drives: true, steers: true }); spine(b, x0, x1, 1, packsFor([...axles, { x: 0, wheel: W, motor: 'hub' }]));
  return ride(b, axles, wheels, x0, x1, force, hub, { pace: Math.min(paceOf(axles), 22 * R[W]) });
}
/** A drum of wheels right across the front, in a fork. It is steered from behind. */
function roller(b: Bench, w: Wish): Ride {
  const { luck, mass } = w, L = w.long, x0 = -Math.floor(L / 2), x1 = x0 + L - 1, wheels: Wheel[] = [], h = luck.int(1, 2), W: WheelId = luck.is(0.7) ? 'wheelL' : 'wheelM', far = W === 'wheelL' ? 3 : 3, xw = x1 + far, hub = Math.max(3, w.hub), rear: Axle = { x: x0 + 1, wheel: 'wheelL', motor: 'hub', steer: true }, axles = [rear];
  if (mass > 66) throw new Misfit('too heavy for a roller'); const force = 160 / R.wheelL + 160 / R[W]; if (force < mass * PULL * 0.8) throw new Misfit('too heavy for a roller');
  for (const a of axles) axle(b, a, hub, wheels);
  b.must(...both(beam(x1, 1, 2, h + 1, 'z'), beam(x1 + 1, 1, h + 2, far), at('hubmotor', xw, 1, h + 1, '-z'), at('axle', xw, 1, 1, 'z', { n: h })), at('axle', xw, 1, 0, 'z', { n: 1 }), ...Array.from({ length: 2 * h + 1 }, (_, k) => at(W, xw, 1, k - h, 'z')));
  for (const z of [-h, h]) wheels.push({ x: xw, y: 1, z, r: R[W], drives: true, steers: false }); spine(b, x0, x1, 1, packsFor([...axles, { x: 0, wheel: W, motor: 'hub' }])); return ride(b, axles, wheels, x0, x1, force, hub, { holds: 0.38, pace: Math.min(22 * R[W], paceOf(axles)) });
}

/** Tracks: with two very large motors across, or small ones in the wheels. They may rise in front, or at both ends. */
export function tracked(b: Bench, w: Wish, half = false): Ride {
  const { luck, mass } = w, heavy = !half && mass > 80, W: WheelId = heavy ? 'wheelM' : luck.of(['wheelM', 'wheelM', 'wheelS'] as const), r = R[W], y = 1, strong = !heavy && mass > 32, hub = heavy || strong ? 3 : Math.max(2, w.hub - 1), zw = heavy ? 4 : hub + 1, wheels: Wheel[] = [], L = Math.max(w.long, half ? 11 : W === 'wheelS' ? 6 : 8), x0 = -Math.floor(L / 2), x1 = x0 + L - 1, from = x0, to = half ? x1 - 6 : x1, broad = !half && luck.is(heavy ? 0.8 : 0.45) ? 1 : 0;
  const rise = half ? 0 : luck.weigh([0, 1, 2, 3] as const, k => [3, 2, 1, heavy ? 1.2 : 0.6][k]), low = y - (W === 'wheelS' ? 0 : 1), list: { x: number; y: number; drives: boolean }[] = []; const span = to - from, n = Math.max(2, Math.min(half ? 2 : 4, 1 + Math.round(span / (r * 2 + 1.6)))); let force = 0;
  // The ends carry the motors and are a little higher, so that it climbs; what is between them stands on the ground.
  for (let k = 0; k < n; k++) { const x = Math.round(from + (span * k) / (n - 1)), end = k === 0 || k === n - 1; list.push({ x, y: n > 2 && !end ? low : y, drives: heavy ? end : true }); } for (let k = 1; k < list.length; k++) if (list[k].x - list[k - 1].x < 2 * r + 0.1) throw new Misfit('no room between the wheels of the track');
  if (rise >= 1 && n > 2) { const up = rise === 3 ? 3 : rise; list[n - 1] = { x: list[n - 1].x + 1, y: y + up, drives: false }; if (rise === 3) list[0] = { ...list[0], x: list[0].x - 1, y: y + 2, drives: false }; list[n - 2].drives = list[n - 2].y === y || !heavy; }
  if (heavy && (rise >= 1 && n > 2)) { const on = list.filter(l => l.y < 2); if (on.length < 2) throw new Misfit('no place for its motors'); for (const l of on) { l.y = y; l.drives = false; } on[0].drives = on[on.length - 1].drives = true; if (on[on.length - 1].x - on[0].x < 4) throw new Misfit('no room for two motors'); }
  for (const [k, l] of list.entries()) {
    if (l.drives && heavy) { const s = k === list.findIndex(q => q.drives) ? 1 : -1; b.must(at('twinmotor', l.x, l.y, -1, 'z')); b.must(at('axle', l.x, l.y, s > 0 ? 2 : -4, 'z', { n: 3 })); for (const q of [1, -1]) if (q === s) b.must(body('block', [l.x, l.y, q > 0 ? 2 : -3], [1, 1, 2], DARK)); else { b.must(body('block', [l.x, l.y, q > 0 ? 2 : -3], [1, 1, 2], DARK), at('axle', l.x, l.y, q > 0 ? 3 : -4, 'z', { n: 2 })); } force += 1500 / r; }
    else if (l.drives && strong && l.y === 1) { b.must(body('block', [l.x, 1, 0], [1, 1, 1], 0), ...both(at('emotor', l.x, 1, 1, 'z'), at('hubmotor', l.x, 1, 3, 'z'))); force += 360 / r; }
    else if (l.drives) { if (l.y === 0) b.must(beam(l.x, 0, -(hub - 1), 2 * hub - 1, 'z')); else if (hub > 2) b.must(...both(beam(l.x, l.y, 2, hub - 2, 'z'))); b.must(...both(at('hubmotor', l.x, l.y, hub, 'z'))); force += 160 / r; }
    else { const lo = Math.min(l.y, 1), hi = Math.max(l.y, 1); b.must(...both(beam(l.x, lo, 2, hi - lo + 1, 'y'), at('axle', l.x, l.y, 2, 'z', { n: zw - 1 }))); }
    b.must(...both(at(W, l.x, l.y, zw, 'z'))); for (const z of [zw, -zw]) wheels.push({ x: l.x, y: l.y, z, r, drives: l.drives, steers: false });
  }
  const a = list[0], c = list[list.length - 1]; b.must(...both(at('track', a.x, a.y, zw, 'z', { to: [c.x - a.x, c.y - a.y, 0], tune: broad }))); const axles: Axle[] = [];
  if (half) { const f: Axle = { x: x1, wheel: luck.is(0.6) ? 'wheelM' : 'wheelL', motor: 'hub', steer: true }; axle(b, f, Math.max(2, hub), wheels); axles.push(f); force += 160 / R[f.wheel]; } if (force < mass * (heavy ? PULL * 0.8 : 6.2)) throw new Misfit('too heavy for its tracks');
  const lo = Math.min(x0, ...list.filter(l => l.y < 3).map(l => l.x)), hi = Math.max(x1, ...list.filter(l => l.y < 3).map(l => l.x)); spine(b, lo, hi, 1, heavy ? 3 : Math.ceil((list.filter(l => l.drives).length * 2 + axles.length * 2) / 7));
  const top = Math.max(...wheels.map(q => q.y + 0.5 + q.r)) + 0.2; return { ...(half ? { holds: 0.5 } : {}), turns: half ? 'steers' : 'skids', x0: lo, x1: hi, y: 1, deck: heavy ? 3 : 2, low: 1, wide: zw + broad, over: Math.ceil(top - 0.02), wheels, force, pace: (heavy ? 20 : 24) * r * 0.9 };
}

/** High up on legs, with a wheel or two under each. The way through under it is open. */
export function legged(b: Bench, w: Wish): Ride {
  const { luck, mass } = w, high = luck.int(4, 7) + (mass > 70 ? 1 : 0), zp = luck.int(4, 5), L = Math.max(7, Math.min(13, w.long)), x0 = -Math.floor(L / 2), x1 = x0 + L - 1, W: WheelId = luck.of(['wheelM', 'wheelM', 'wheelM', 'wheelL'] as const), wheels: Wheel[] = [], splay = luck.is(0.5), y = high, c0 = luck.is(0.5) ? x0 + 1 : x0 + 2, c1 = x1 - (c0 - x0), packs = 2, need = mass * 4, pods = need * 0.8 > 320 / R[W]; let force = 320 / R[W];
  b.must(...both(at('steer', x1, 1, zp + 1, 'z'), at('hubmotor', x1, 1, zp + 2, 'z'), at(W, x1, 1, zp + 3, 'z')));
  // Behind, where nothing steers, a large motor goes into the foot if it has to be strong.
  if (pods) { b.must(...both(at('bigmotor', x0, 1, zp - 1, 'z', { up: 'x' }), at('axle', x0, 1, zp + 2, 'z', { n: 1 }), at(W, x0, 1, zp + 3, 'z'))); force += 500 / R[W]; } else b.must(...both(at('steer', x0, 1, zp + 1, 'z'), at('hubmotor', x0, 1, zp + 2, 'z'), at(W, x0, 1, zp + 3, 'z')));
  for (const x of [x0, x1]) for (const z of [zp + 3, -zp - 3]) wheels.push({ x, y: 1, z, r: R[W], drives: true, steers: x === x1 || !pods }); if (force < need * 0.8) throw new Misfit('too heavy for its legs');
  const first = pods ? x0 + 2 : x0; b.must(...both(body('block', [first, 1, zp], [x1 - first + 1, 1, 1], 1))); const free = Array.from({ length: x1 - first + 1 }, (_, k) => first + k).filter(x => x !== c0 && x !== c1); for (const x of [free[0], free[free.length - 1]]) b.must(...both(at('ballast', x, 2, zp))); spine(b, x0 + 1, x1 - 1, y, packs);
  if (splay) for (const x of [c0, c1]) b.must(beam(x, y - 1, -2, 5, 'z', 1), ...both(beam(x, 2, zp, 2, 'y', 1), at('link', x, y - 1, 2, 'x', { to: [0, 3 - y, zp - 2], tune: 2, color: 1 }), at('link', x, y - 1, 1, 'x', { to: [0, 4 - y, zp - 1], tune: 2, color: 1 })));
  else for (const x of [c0, c1]) b.must(beam(x, y, 2, zp - 2, 'z', 1), beam(x, y, -zp + 1, zp - 2, 'z', 1), ...both(beam(x, 2, zp, y - 1, 'y', 1)));
  return { turns: 'steers', x0: x0 + 1, x1: x1 - 1, y, deck: y + 1, low: zp, wide: zp, over: y + 1, wheels, force, pace: 22 * R[W], under: zp - 1, tall: true };
}

/** In two halves, with a servo between them: it turns by bending in the middle. */
export function bending(b: Bench, w: Wish): Ride {
  const { luck, mass } = w, W: WheelId = mass < 52 && luck.is(0.4) ? 'wheelL' : 'wheelM', back = luck.int(3, 5), fore = luck.int(3, 6), j = -1, hub = Math.max(3, w.hub), wheels: Wheel[] = [], f: Axle = { x: j + 1 + fore, wheel: W, motor: 'none' }, r: Axle = { x: j - back, wheel: W, motor: 'none' }, axles = [f, r], force = motors(axles, mass, luck); if (axles.some(a => a.motor === 'twin')) throw new Misfit('too heavy to bend');
  for (const a of axles) axle(b, a, hub, wheels); const x1 = j + 2 + fore, x0 = j - 1 - back; spine(b, j + 2, x1, 1, 1); spine(b, x0, j - 1, 1, 1); b.must(at('servo', j, 1, 0, 'y', { channel: 'steer', tune: 2 }), beam(j, 2, 0, 3)); 
  b.fill([j + 3, 2, -1], [x1 - j - 2, 1, 3], 0); return { turns: 'bends', x0: j + 3, x1, y: 1, deck: 3, low: hub - 1, wide: Math.max(...wheels.map(q => q.z)), over: 4, wheels, force, pace: paceOf(axles), other: { x0, x1: j - 2, deck: 2, low: hub - 1 } };
}

/** In the air: four or six propellers on arms, each with a motor of its own. */
export function winged(b: Bench, w: Wish): Ride {
  const { luck } = w, big = w.mass > 42, prop = 'prop', many = big ? 6 : 4, rx = luck.int(4, 6) + (many === 6 ? 1 : 0), rz = luck.int(4, 7), y = 3, L = Math.min(w.long, 2 * rx - 3), x0 = -Math.floor(L / 2), x1 = x0 + L - 1, spots: [number, number][] = many === 6 ? [[rx, 1], [0, 1], [-rx, 1]] : [[rx, 1], [-rx, 1]], tune = 6;
  b.must(body('block', [x0, y, -1], [L, 1, 3], 0)); const style = luck.int(0, 2);
  for (const [k, [x]] of spots.entries()) {
    if (style === 0 || x <= x1 && x >= x0) b.must(beam(x, y - 1, 1 - rz, 2 * rz - 1, 'z', 1));
    if (style && !(x <= x1 && x >= x0)) b.must(...both(beam(x > 0 ? x1 - 1 : x, y - 1, 2, Math.abs(x) - (x > 0 ? x1 - 1 : -x0 - 1) + 1, 'x', 1), beam(x, y - 1, 3, rz - 3, 'z', 1)), ...[beam(x > 0 ? x1 - 1 : x0 + 1, y - 1, -1, 3, 'z')]);
    b.must(...[1, -1].flatMap((s, i) => [at('emotor', x, y - 1, rz * s, 'y'), at(prop, x, y + 1, rz * s, 'y', { tune: tune + ((i + k) % 2) })]));
  }
  if (style === 0) b.must(beam(x1 - 1, y - 1, 0, rx - x1 + 1), beam(1 - rx, y - 1, 0, rx + x0 + 1)); return { turns: 'flies', x0, x1, y, deck: y + 1, low: 2, wide: rz + 1, over: y + 3, wheels: [], force: 0, pace: 26 };
}
