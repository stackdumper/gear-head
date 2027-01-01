import { propeller, thinned } from './air.ts';
import { breathOf, gripOf } from './thinair.ts';
import { massOf } from './balance.ts';
import { drawsOn } from './battery.ts';
import { middleOf } from './body.ts';
import type { Part } from './build.ts';
import { cells, defOf, dirOf } from './build.ts';
import { turning } from './direction.ts';
import type { Machine } from './drivetrain.ts';
import { Drive } from './drivetrain.ts';
import { driving, forwardOf } from './freewheel.ts';
import type { V3 } from './math.ts';
import { add, axisOf, clamp, cross, dot, mul, sub } from './math.ts';
import type { Rated } from './power.ts';
import { pull, rated, strongest } from './power.ts';
import { isMotor } from './rocketparts.ts';
import { given, gridOf } from './supply.ts';

/**
 * Which motors lift, and what each of them does to the machine. Nobody has to say so: every motor is followed through whatever shafts,
 * gears and boxes the player built, to the propellers that point up. A motor that also turns wheels, a winch or a turret is left alone.
 * This is worked out once for a machine, and again when something comes off or a gear or clutch changes. Flying with it is in copter.ts.
 */
export const isPilot = (p: { id: string }) => p.id === 'pilot';
/** The pull of gravity; the same as in sim.ts, which reads this file and not the other way round. */
const G = 20;
export interface Rotor { part: Part; node: number; body: number; /** where it sits and the way its shaft lies, on the machine as it was built */ at: V3; axis: V3; /** its speed for one of its motor */ ratio: number; /** points up, so it lifts; others on the same shaft only cost power */ lifts: boolean }
/** Motors that turn together, and all the propellers they drive: one thing that can push harder or less hard by itself. */
export interface Lifter {
  engines: { rated: Rated; node: number; ratio: number; /** a petrol engine only turns this way, along its axis */ only: number; /** power it can count on, when it lives on packs */ power: number }[];
  rotors: Rotor[]; /** which way the first motor has to turn to push up */ way: 1 | -1; /** how heavy everything that turns is for the first motor, and what its bearings take */ inertia: number; rub: number;
  /** the most it can push standing still, and how fast its motor turns then */ most: number; speed: number; /** how thick the air is round it while it flies */ air?: number;
}
export interface Lift { lifters: Lifter[]; /** motors with a propeller that are left alone, and why */ others: { part: Part; why: string }[] }

const middle = (p: Part): V3 => [p.pos[0], p.pos[1] + 0.5, p.pos[2]], along = (p: Part): V3 => { const a: V3 = [0, 0, 0]; a[axisOf(dirOf(p))] = 1; return a; };
/** The push of all its propellers at this speed of the first motor, and the turning force that takes. `winds` is how fast each goes along its own axis. */
export function blow(l: Lifter, w: number, winds?: number[]): { push: number; load: number } {
  let push = 0, load = Math.sign(w) * l.rub; for (let i = 0; i < l.rotors.length; i++) { const r = l.rotors[i], v = w * r.ratio, b = thinned(propeller(defOf(r.part).prop!, r.part.tune, v, winds?.[i] ?? 0), gripOf(l.air ?? 1)); if (r.lifts) push += b.thrust; load += b.stiff * (v - b.free) * r.ratio; } return { push, load };
}
/** What the motors give together at this speed, flat out the way that lifts, counted at the first one. */
export const gives = (l: Lifter, w: number) => l.engines.reduce((s, e) => { const v = Math.abs(w * e.ratio); if (e.only && e.only !== Math.sign(l.way * e.ratio)) return s; return s + Math.min(pull(e.rated, v) * breathOf(e.rated.part, l.air ?? 1), e.power / Math.max(v, 1)) * Math.abs(e.ratio); }, 0);
/** The most it can push while it moves like this, and how fast the motor turns for it. */
export function flatOut(l: Lifter, winds?: number[]): { push: number; speed: number } {
  let lo = 0, hi = Math.min(...l.engines.map(e => rated(e.rated).speed / Math.abs(e.ratio))); for (let i = 0; i < 14; i++) { const w = (lo + hi) / 2; if (gives(l, w) > blow(l, w * l.way, winds).load * l.way) lo = w; else hi = w; } return { push: Math.max(0, blow(l, lo * l.way, winds).push), speed: lo };
}

/** Finds them. `D` says which gears are in and which clutches are joined. */
export function liftOf(m: Machine, D: Drive, signs?: { part: Part; sign: number }[]): Lift {
  const fans = m.parts.filter(p => defOf(p).prop && !m.nodes[m.shaft(p.uid, 0)].loose), others: Lift['others'] = [], lifters: Lifter[] = []; if (!fans.length) return { lifters, others };
  const T = driving(m, D), busy = new Map<number, string>(); for (const p of m.parts) { const d = defOf(p), n = d.shafts.length ? m.shaft(p.uid, 0) : -1; if (n < 0 || m.nodes[n].loose) continue; if (d.wheel) busy.set(n, 'wheels'); else if (p.id === 'drum') busy.set(n, 'a winch'); }
  for (const j of m.joints) if (j.node >= 0) busy.set(j.node, 'something that moves'); for (const r of m.racks) busy.set(r.node, 'a rack');
  const grid = gridOf(m), users = grid?.users.map(u => ({ ...u, most: strongest({ part: u.part, road: u.part.tune !== 1 }) })) ?? [], taken = new Map<Part, Lifter>(), engines = m.parts.filter(p => defOf(p).engine);
  signs ??= engines.some(p => !defOf(p).engine!.reversible) ? turning(m, D, forwardOf(m), [0, 0, 0]) : [];
  for (const p of engines) {
    const node = m.shaft(p.uid, 0), e = T.effect(node), own = e[node]; if (Math.abs(own) < 1e-12) continue; const by = (n: number) => e[n] / own, on = (n: number) => Math.abs(by(n)) > 1e-6;
    const mine = fans.filter(f => on(m.shaft(f.uid, 0))); if (!mine.some(f => axisOf(dirOf(f)) === 1)) continue;
    const work = [...busy].find(([n]) => on(n)); if (work) { others.push({ part: p, why: `It also turns ${work[1]}, so the Flight controller leaves it alone` }); continue; }
    const reversible = !!defOf(p).engine!.reversible, group = users.find(u => u.part === p)?.group, full: Rated = { part: p, road: p.tune !== 1 };
    const power = group === undefined || !drawsOn(p) ? Infinity : (given(grid!, group) * strongest(full)) / users.reduce((s, u) => s + (u.group === group ? u.most : 0), 0);
    const engine = { rated: full, node, ratio: 1, only: reversible ? 0 : signs.find(s => s.part === p)?.sign ?? 1, power }; if (!power) { others.push({ part: p, why: 'It has no Battery pack to run on' }); continue; }
    const first = [...taken.keys()].find(q => on(m.shaft(q.uid, 0))); if (first) { const l = taken.get(first)!; engine.ratio = 1 / by(l.engines[0].node); l.engines.push(engine); taken.set(p, l); continue; }
    const rotors = mine.map((f): Rotor => { const n = m.shaft(f.uid, 0), axis = along(f); return { part: f, node: n, body: m.bodyOf.get(f.uid)!, at: middle(f), axis, ratio: by(n), lifts: axis[1] === 1 }; });
    const l: Lifter = { engines: [engine], rotors, way: 1, inertia: 1 / own, rub: m.nodes.reduce((s, _, n) => s + 0.35 * Math.abs(by(n)), 0), most: 0, speed: 0 }; lifters.push(l); taken.set(p, l);
  }
  for (const l of lifters) { if (blow(l, 20).push < 0) l.way = -1; const f = flatOut(l); l.most = f.push; l.speed = f.speed; } return { lifters, others };
}

// ---- sharing out ----------------------------------------------------------------------------------------------
/** What one unit of push of a lifter does: upwards, and turning about the three axes. */
export type Column = [up: number, x: number, y: number, z: number];
/**
 * Shares out what is wanted, as well as it can be done: each lifter gives between `lo` and `hi`. Where not everything can be had, the `weigh` say what
 * matters most. What is left open goes to all alike, so spare motors share the work, and when one is lost the others take over without being told.
 */
export function shareOut(cols: Column[], want: Column, lo: number[], hi: number[], weigh: Column): number[] {
  const n = cols.length, x = new Array<number>(n).fill(0), A: number[][] = [], g: number[] = [], mean = clamp(want[0] / (hi.reduce((s, h) => s + Math.max(h, 0), 0) || 1), 0, 1);
  for (let i = 0; i < n; i++) { const r: number[] = []; for (let j = 0; j < n; j++) { let s = 0; for (let k = 0; k < 4; k++) s += weigh[k] * cols[i][k] * cols[j][k]; r.push(s); } A.push(r); }
  let size = 0; for (let i = 0; i < n; i++) size = Math.max(size, A[i][i]); const ease = size * 1e-7 + 1e-15;
  for (let i = 0; i < n; i++) { let s = ease * mean * hi[i]; for (let k = 0; k < 4; k++) s += weigh[k] * cols[i][k] * want[k]; g.push(s); A[i][i] += ease; x[i] = clamp(mean * hi[i], lo[i], hi[i]); }
  // Straight to the best answer, stopping where a lifter meets its end; that one stays there until the others would be better off without it.
  const held = new Array<boolean>(n).fill(false); for (let round = 0; round < 3 * n + 3; round++) {
    const free = x.map((_, i) => i).filter(i => !held[i]), k = free.length, M = free.map(i => [...free.map(j => A[i][j]), g[i] - x.reduce((s, v, j) => s + (held[j] ? A[i][j] * v : 0), 0)]);
    for (let i = 0; i < k; i++) for (let r = i + 1; r < k; r++) { const f = M[r][i] / M[i][i]; if (f) for (let c = i; c <= k; c++) M[r][c] -= f * M[i][c]; } for (let i = k - 1; i >= 0; i--) { for (let c = i + 1; c < k; c++) M[i][k] -= M[i][c] * M[c][k]; M[i][k] /= M[i][i]; }
    let far = 1, stop = -1; free.forEach((i, j) => { const to = M[j][k], d = to - x[i], f = to > hi[i] ? (hi[i] - x[i]) / d : to < lo[i] ? (lo[i] - x[i]) / d : 1; if (f < far) { far = f; stop = i; } }); free.forEach((i, j) => { x[i] = clamp(x[i] + (M[j][k] - x[i]) * far, lo[i], hi[i]); });
    if (stop >= 0) { held[stop] = true; continue; } let worst = ease * size * 1e-3, off = -1; for (let i = 0; i < n; i++) if (held[i] && hi[i] > lo[i]) { const s = (g[i] - A[i].reduce((t, a, j) => t + a * x[j], 0)) * (x[i] >= hi[i] ? -1 : 1); if (s > worst) { worst = s; off = i; } } if (off < 0) break; held[off] = false;
  }
  return x;
}

// ---- on the bench ----------------------------------------------------------------------------------------------
export interface Weighed { mass: number; at: V3; /** how hard it is to turn about each axis of the machine */ turn: V3 }
/** Weight, balance point and how the weight is spread, of everything that hangs together with this piece. */
export function weigh(m: Machine, base: number): Weighed {
  const mine = together(m, base), spots = m.parts.filter(p => mine[m.bodyOf.get(p.uid)!]).flatMap(p => { const cs = defOf(p).shape ? [middleOf(p)] : cells(p), k = massOf(p) / cs.length; return cs.map(c => ({ at: [c[0], c[1] + 0.5, c[2]] as V3, k })); });
  const mass = spots.reduce((s, q) => s + q.k, 0) || 1, at = mul(spots.reduce((s, q) => add(s, mul(q.at, q.k)), [0, 0, 0] as V3), 1 / mass), turn: V3 = [0, 0, 0]; for (const q of spots) { const d = sub(q.at, at); for (let i = 0; i < 3; i++) turn[i] += q.k * (d[(i + 1) % 3] ** 2 + d[(i + 2) % 3] ** 2 + 0.17); } return { mass, at, turn };
}
/** The pieces that hang together with this one. What dangles on a rope is a load and not part of it. */
export function together(m: Machine, base: number): boolean[] { const g = m.bodies.map((_, i) => i); for (const s of [...m.joints, ...m.shocks, ...m.links]) { const a = g[s.a], b = g[s.b]; g.forEach((x, i) => { if (x === b) g[i] = a; }); } return g.map(x => x === g[base]); }
/** What a lifter does to a machine that stands level, when it gives this part of all it can. */
function column(l: Lifter, w: Weighed, part = 0.6): Column {
  const s = l.speed * Math.sqrt(part) * l.way; let push = 0, t: V3 = [0, 0, 0]; for (const r of l.rotors) { const v = s * r.ratio, b = propeller(defOf(r.part).prop!, r.part.tune, v, 0); if (r.lifts) push += b.thrust; t = add(t, sub(cross(sub(r.at, w.at), mul(r.axis, b.thrust)), mul(r.axis, b.stiff * (v - b.free)))); }
  return push > 1e-6 ? [1, t[0] / push, t[1] / push, t[2] / push] : [0, 0, 0, 0];
}
/** The most it carries without tipping over, with all that turns it left alone but its heading. */
function carries(cols: Column[], hi: number[], w: Weighed): number {
  const lo = hi.map(() => 0), arm = Math.sqrt(Math.max(1, (w.turn[0] + w.turn[2]) / (2 * w.mass))), all = hi.reduce((a, b) => a + b, 0); let a = 0, b = all; for (let i = 0; i < 12; i++) { const t = (a + b) / 2, x = shareOut(cols, [t, 0, 0, 0], lo, hi, [1, 1e3 / arm ** 2, 0, 1e3 / arm ** 2]), got = [0, 1, 2, 3].map(k => x.reduce((s, v, j) => s + v * cols[j][k], 0)); if (got[0] > t * 0.985 && Math.hypot(got[1], got[3]) < 0.03 * t * arm + 1e-6) a = t; else b = t; } return a;
}
/** How hard it can turn its nose each way while it hovers level, as turning force; the weaker of the two. */
function swings(cols: Column[], hi: number[], w: Weighed, weight: number): { left: number; right: number } {
  const lo = hi.map(h => h * 0.04), big = weight * 20, arm = w.turn[1] / w.mass, go = (s: number) => { const x = shareOut(cols, [weight, 0, s * big, 0], lo, hi, [30, 30, 0.001 / arm, 30]); return s * x.reduce((t, v, j) => t + v * cols[j][2], 0); }; return { left: go(1), right: go(-1) };
}

export interface Facts { lift: Lift; mass: number; /** mass it can carry level, all in all */ carries: number; /** how hard it can turn each way, as turning a second more every second; below zero it cannot stop turning */ turns: number; /** the part of its lift it needs to hover */ needs: number; /** why it does not fly, or does not fly well, in plain words */ says: string; bad: boolean; /** blades that would be better another way: what each propeller should be set to */ blades: Map<number, number>; mirrors: number; trims: number }
const kg = (m: number) => `${(Math.round((m * 25) / 5) * 5).toLocaleString('en-US')} kg`;
const pilotOf = (m: Machine) => m.parts.find(p => isPilot(p));
const sure = new WeakMap<Machine, Facts | null>();
/** All that the bench knows about flying with this machine. Null without a Flight controller. */
export function copterFacts(m: Machine): Facts | null {
  let f = sure.get(m); if (f !== undefined) return f; const p = pilotOf(m); f = p ? work(m, p) : null; sure.set(m, f); return f;
}
function work(m: Machine, pilot: Part): Facts {
  const D = new Drive(m), lift = liftOf(m, D), base = m.bodyOf.get(pilot.uid)!, mine = together(m, base), w = weigh(m, base), { lifters } = lift, now = judge(lifters, w), set = new Map<number, number>();
  for (const l of lifters) if (!l.rotors.some(r => mine[r.body])) return { ...empty(lift, w), says: 'The propellers are not on the same machine as the Flight controller. Join them', bad: true };
  let best = now; if (lifters.length) { const s = settled(lifters, w); for (const [part, tune] of s.tunes) if ((part.tune ?? 0) !== tune) set.set(part.uid, tune); best = set.size ? s.judged : now; }
  const changes = [...set].map(([u, t]) => [m.parts.find(q => q.uid === u)!.tune ?? 0, t]), mirrors = changes.filter(([a, b]) => (a ^ b) & 1).length, trims = changes.filter(([a, b]) => a >> 1 !== b >> 1).length, self = pilot.tune !== 1, used = self ? best : now, spare = used.carries / w.mass;
  const out: Facts = { lift, mass: w.mass, carries: used.carries, turns: used.turns, needs: w.mass / Math.max(1e-6, used.carries), says: '', bad: false, blades: set, mirrors, trims }, n = lifters.length, fans = m.parts.filter(q => defOf(q).prop), up = fans.filter(q => axisOf(dirOf(q)) === 1);
  const no = (says: string) => { out.says = says; out.bad = true; return out; };
  if (!n && !fans.length && m.parts.some(q => isMotor(q.id))) { out.says = 'It turns this rocket where fins no longer can. Above 2,000 studs W, A, S and D move the nose, and it stays where you leave it'; return out; }
  if (!n) return no(lift.others[0]?.why ?? (up.length ? 'No motor turns the propellers that point up yet' : fans.length ? 'No propeller points up. Turn some so that their shafts stand upright, with a Corner box for instance' : 'No propellers yet. Put three or more on the machine, pointing up, each with a motor of its own'));
  if (n < 3) return no(`${n === 1 ? 'One motor drives' : 'Two motors drive'} everything that lifts, so it cannot balance. Give three or more propellers a motor each`);
  const all = lifters.reduce((s, l) => s + (self ? best.most.get(l)! : l.most), 0) / G;
  if (spare < 1.02 && all < w.mass * 1.02) return no(`Too heavy to fly: its propellers lift ${kg(all)} and it weighs ${kg(w.mass)}. ${advice(m, lifters)}`);
  if (spare < 1.02) { const c = lifters.reduce((s, l) => add(s, mul(mid(l), l.most)), [0, 0, 0] as V3).map(x => x / lifters.reduce((s, l) => s + l.most, 0)) as V3, off = sub(w.at, c), fwd = forwardOf(m), ahead = dot(off, fwd), side = dot(off, cross(fwd, [0, 1, 0])), where = Math.abs(ahead) > Math.abs(side) ? ahead > 0 ? 'front' : 'back' : side > 0 ? 'right' : 'left'; return no(`It would tip over: too much of its weight is at the ${where}. Level, its propellers lift ${kg(used.carries)} and it weighs ${kg(w.mass)}. Move weight to the middle, or a propeller to the ${where}`); }
  if (used.turns < 0.02 && !self && best.turns > 0.02) return no('The propellers twist it round, more one way than the other, and it will spin. Mirror the blades of some of them');
  out.says = used.turns < 0.02 ? n === 3 ? 'It flies, but it turns round slowly by itself, as with three propellers the twist cannot quite cancel out. A fourth one cures that' : 'It flies, but it cannot turn its nose: as much twists it one way as the other' : spare < 1.18 ? `It flies, but only just: it lifts ${kg(used.carries)} and weighs ${kg(w.mass)}. Lighter, it would be much livelier` : spare < 1.5 ? 'It flies. Less weight or stronger motors make it livelier' : spare < 2.2 ? 'It flies well' : 'It has lift to spare, for carrying things'; return out;
}
const empty = (lift: Lift, w: Weighed): Facts => ({ lift, mass: w.mass, carries: 0, turns: 0, needs: Infinity, says: '', bad: false, blades: new Map(), mirrors: 0, trims: 0 });
const mid = (l: Lifter): V3 => { const up = l.rotors.filter(r => r.lifts); return mul(up.reduce((s, r) => add(s, r.at), [0, 0, 0] as V3), 1 / (up.length || 1)); };
function advice(m: Machine, l: Lifter[]) {
  const starved = l.some(x => x.engines.some(e => e.power < strongest(e.rated) * 0.7)), idle = m.parts.filter(p => defOf(p).supply).length && !m.parts.some(drawsOn); if (starved) return 'Its motors get too little power: add Battery packs';
  if (idle) return 'Its Battery packs only weigh it down, as these motors do not use them'; if (l.some(x => x.rotors.some(r => r.part.id === 'prop'))) return 'Big propellers lift more'; return 'Use stronger motors, more propellers or fewer parts';
}
/** How hard it can turn while it hovers, as turning a second more every second: leaning the way that is hardest for it, and its nose. */
export function agile(l: Lifter[], w: Weighed): { lean: number; nose: number } {
  const cols = l.map(x => column(x, w)), hi = l.map(x => x.most), lo = hi.map(h => h * 0.05), all = hi.reduce((a, b) => a + b, 0), weight = Math.min(w.mass * G, all * 0.95), arm2 = w.turn[1] / w.mass, far = (k: 1 | 3, s: number) => { const want: Column = [weight, 0, 0, 0], g: Column = [10, 1 / arm2, 0, 1 / arm2]; want[k] = s * weight * 20; g[k] = 1e-3 / arm2; const x = shareOut(cols, want, lo, hi, g); return (s * x.reduce((t, v, j) => t + v * cols[j][k], 0)) / w.turn[k - 1]; }, s = swings(cols, hi, w, weight);
  return { lean: Math.min(far(1, 1), far(1, -1), far(3, 1), far(3, -1)), nose: Math.min(s.left, s.right) / w.turn[1] };
}
interface Judged { carries: number; turns: number; most: Map<Lifter, number> }
function judge(l: Lifter[], w: Weighed): Judged { const cols = l.map(x => column(x, w)), hi = l.map(x => x.most), c = carries(cols, hi, w) / G, s = swings(cols, hi, w, Math.min(w.mass, c * 0.97) * G); return { carries: c, turns: Math.min(s.left, s.right) / w.turn[1], most: new Map(l.map(x => [x, x.most])) }; }

/**
 * The best blades for what is there. First the pitch that lifts most with these motors on the way up, then which ones to mirror: twist is evened out when as much
 * turns one way as the other, and the machine can turn its nose when those that turn alike do not all sit on one side.
 */
function settled(list: Lifter[], w: Weighed): { tunes: Map<Part, number>; judged: Judged } {
  const climb = (l: Lifter) => flatOut(l, l.rotors.map(r => 5 * (r.lifts ? 1 : 0))).push, dress = (l: Lifter, pitch: number, hand: number): Lifter => {
    // `hand` is which way round its first propeller turns; the others on its shafts follow, and every blade has to push up that way.
    const first = l.rotors.find(r => r.lifts)!, way = (hand * Math.sign(first.ratio)) as 1 | -1, o: Lifter = { ...l, way, rotors: l.rotors.map(r => (r.lifts ? { ...r, part: { ...r.part, tune: pitch * 2 + (way * r.ratio > 0 ? 0 : 1) } } : r)), engines: l.engines.map(e => (e.only && e.rated.part.spin === 'auto' ? { ...e, only: way * Math.sign(e.ratio) } : e)) }, f = flatOut(o); o.most = f.push; o.speed = f.speed; return o;
  };
  const hands = list.map(l => { const r = l.rotors.find(r => r.lifts)!; return Math.sign(l.way * r.ratio) as 1 | -1; }), both = list.map((l, i) => {
    const was = (l.rotors.find(r => r.lifts)!.part.tune ?? 0) >> 1, fits = l.rotors.some(r => defOf(r.part).prop!.grab) ? was : [0, 1, 3].map(k => { const o = dress(l, k, hands[i]); return { k, v: climb(o) * (k === was ? 1.04 : 1) }; }).sort((a, b) => b.v - a.v)[0].k; return ([1, -1] as const).map(h => dress(l, fits, h)) as [Lifter, Lifter];
  });
  // Which way round each should turn: every way is tried on paper, or for very many the best single change again and again.
  const n = list.length, pick = (h: number[]) => h.map((x, i) => both[i][x > 0 ? 0 : 1]), turn = both.map(b => b.map(l => column(l, w))), score = (h: number[]) => { const l = pick(h), cols = h.map((x, i) => turn[i][x > 0 ? 0 : 1]), hi = l.map(x => x.most), s = swings(cols, hi, w, Math.min(w.mass * G, hi.reduce((a, b) => a + b, 0) * 0.9)); return Math.min(s.left, s.right) * (1 - 0.001 * h.filter((x, i) => x !== hands[i]).length); };
  const order = list.map((_, i) => i).sort((a, b) => angle(list[a], w) - angle(list[b], w)); let best: number[] = [...hands], top = score(best) * 1.03 + 1e-6; const tries: number[][] = [1, -1].map(s => { const h = new Array<number>(n); order.forEach((i, k) => { h[i] = k % 2 ? -s : s; }); return h; });
  if (n <= 8) for (let k = 0; k < 2 ** n; k++) tries.push(list.map((_, i) => ((k >> i) & 1 ? 1 : -1))); for (const h of tries) { const s = score(h); if (s > top * 1.002) { top = s; best = h; } }
  if (n > 8) for (let go = true, k = 0; go && k < 3; k++) { go = false; for (let i = 0; i < n; i++) { const h = [...best]; h[i] = -h[i]; const s = score(h); if (s > top * 1.002) { top = s; best = h; go = true; } } }
  const l = pick(best), tunes = new Map<Part, number>(); l.forEach((x, i) => x.rotors.forEach((r, j) => { if (r.lifts) tunes.set(list[i].rotors[j].part, r.part.tune!); })); const judged = judge(l, w); judged.most = new Map(list.map((x, i) => [x, l[i].most])); return { tunes, judged };
}
const angle = (l: Lifter, w: Weighed) => { const d = sub(mid(l), w.at); return Math.atan2(d[2], d[0]); };

/** What the bench says about a machine that will not fly. */
export function copterNotes(m: Machine, cuts?: Set<string>): Machine['notes'] {
  if (cuts?.size) return []; const p = pilotOf(m), f = p && copterFacts(m); if (!p || !f) return []; if (f.bad) return [{ uid: p.uid, text: f.says }];
  const near = f.lift.lifters.length && m.parts.find(q => q !== p && q.channel === p.channel && !f.lift.lifters.some(l => l.engines.some(e => e.rated.part === q)) && !defOf(q).air); return near ? [{ uid: near.uid, text: `It moves on the same keys that fly the machine up and down. Give it other keys, or the Flight controller` }] : [];
}
