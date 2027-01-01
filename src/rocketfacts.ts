import type { Part } from './build.ts';
import { cells, defOf, dirOf } from './build.ts';
import { BITE, THICK, dragging, panels, strips, trailing } from './air.ts';
import { massOf } from './balance.ts';
import type { Machine } from './drivetrain.ts';
import { compile, pair } from './drivetrain.ts';
import { FASTEST, airAt, bendAt, gripOf, pullAt } from './thinair.ts';
import type { V3 } from './math.ts';
import { ROTS, add, axisOf, cross, dot, key, len, mul, sub } from './math.ts';
import { called } from './parts.ts';
import { heldBy } from './release.ts';
import { NOZZLES, isBooster, isMotor, isNozzle, isTank, isWarhead, wideOf } from './rocketparts.ts';
import { AFTER, beneath, selfLit } from './selflight.ts';
import type { Touch } from './rockets.ts';
import { BELL, BURNS, CROOKED, SWING, SWIRL, TURNS, burnTime, capacity, flying, joined, lightsAfter, middle, mouthOf, plumbing, rubbing, swirlFrom, thirst, thrustOf, touching } from './rockets.ts';

/** What the bench can say about a rocket before it flies: its stages, whether it lifts off, how long it burns, and roughly how high and how far it comes. All of it follows from the same figures as the flight itself. */
/** what a fin drags that lies across the way */ const FLAT = 1.75;
const G = 20, STEP = 0.05, /** seconds of flight that are worked out at most */ LONG = 900, /** the real thing leans every way at once, so on paper the jet is a little more crooked */ WORSE = 1.25, /** push against weight that gets something off the ground well */ EASY = 1.4, /** seconds until somebody has pressed the key of the next stage and its throttle is open */ WAIT = 0.4;
/** The machine as it is once every Release has let go. */
export function letGo(m: Machine): Machine { const open = new Set<string>(); for (const p of m.parts) if (p.id === 'release') { const h = heldBy(m.parts, p); if (h) open.add(pair(p.uid, h.uid)); } return open.size ? compile(m.parts, open) : m; }
/** Whether a Release lets this part go some day. */
export const comesOff = (m: Machine, p: Part) => { const a = letGo(m); return a !== m && !joined(a, a.main).has(a.bodyOf.get(p.uid)!); };

/** What stays together until a stage is dropped: parts that share their fuel. */
interface Module { parts: Part[]; dry: number; fuel: number; nozzles: Part[]; boosters: Part[] }
export interface Stage { /** everything that flies when it begins */ parts: Part[]; /** and which motors push then */ motors: Part[]; mass: number; thrust: number; burn: number }
export interface Plan {
  stages: Stage[]; /** direction of the push on the bench, and how hard it is at the start */ dir: V3; thrust: number; mass: number; /** thrust against weight */ lifts: number; upright: boolean; rolls: boolean;
  /** where the weight is, a point on the line of the push, and how far that passes the weight by */ at: V3; from: V3; aside: number;
  /** straight up: how high the first stage alone takes it, and all of them; how far at the best angle; its fastest; and how long it could hang still on its nozzles */ high: [number, number]; far: [number, number]; fast: number; hover: number; burn: [number, number];
  /** it leans over on its way up, and how high it would go if it did not */ leans: boolean; straight: number; /** how much more it could carry and still get off the ground well */ spare: number;
}
interface Ahead { mods: Module[]; edges: { a: number; b: number; t: Touch }[]; /** modules that stay on each other for good, by axles, hinges and links too: a number for each */ bound: number[]; /** for a nozzle that lights by itself: the motors it waits for */ waits: Map<Part, Part[]> }
function modules(m: Machine, list = touching(m.parts)): Ahead {
  const g = plumbing(m.parts.filter(p => defOf(p).layer === 'solid'), list), home = new Map<number, number>(); for (const p of m.parts) if (g.has(p.uid)) { const b = m.bodyOf.get(p.uid)!; if (!home.has(b)) home.set(b, g.get(p.uid)!); }
  const at = new Map<number, number>(), mods: Module[] = [], of = (p: Part) => { const k = g.get(p.uid) ?? home.get(m.bodyOf.get(p.uid)!) ?? -1; let i = at.get(k); if (i === undefined) { at.set(k, i = mods.length); mods.push({ parts: [], dry: 0, fuel: 0, nozzles: [], boosters: [] }); } return i; };
  for (const p of m.parts) { const q = mods[of(p)], cap = capacity(p); q.parts.push(p); q.dry += massOf(p) - cap; if (isTank(p.id)) q.fuel += cap; if (isNozzle(p.id)) q.nozzles.push(p); if (isBooster(p.id)) q.boosters.push(p); }
  const edges = list.flatMap(t => { const a = of(t.a), b = of(t.b); return a === b ? [] : [{ a, b, t }]; }), bound = mods.map((_, i) => i); const waits = new Map(m.parts.filter(selfLit).map(p => [p, beneath(p, m.parts.filter(q => g.has(q.uid)), list, g).below])); if (m.bodies.length < 2) return { mods, edges, bound, waits };
  // A car that hangs on a rocket by its axles and springs flies along, unless a Release or a flame lets go of it.
  const cuts = new Set<string>(); for (const t of list) { if (t.mouth) cuts.add(pair(t.a.uid, t.b.uid)); if (t.a.id === 'release' && heldBy(m.parts, t.a) === t.b) cuts.add(pair(t.a.uid, t.b.uid)); } const a = cuts.size ? compile(m.parts, cuts) : m, one = (i: number, j: number) => { const x = bound[i], y = bound[j]; if (x !== y) bound.forEach((v, k) => { if (v === y) bound[k] = x; }); };
  for (const l of a.bodies) for (const p of l) one(of(l[0]), of(p)); for (const l of [...a.joints, ...a.shocks, ...a.links]) { const p = a.bodies[l.a][0], q = a.bodies[l.b][0]; if (!p || !q) continue; const i = of(p), j = of(q); if (i === j) continue; one(i, j); edges.push({ a: i, b: j, t: { a: p, b: q, open: false, mouth: false, front: false } }); } return { mods, edges, bound, waits };
}
const reached = (from: number, on: Set<number>, edges: Ahead['edges']) => { const seen = new Set([from]), todo = [from]; for (const i of todo) for (const e of edges) { const o = e.a === i ? e.b : e.b === i ? e.a : -1; if (o >= 0 && on.has(o) && !seen.has(o)) { seen.add(o); todo.push(o); } } return seen; };

/** One moment of the climb: what it weighs and how hard it is pushed, from lighting to the last drop. */
interface Tick { mass: number; thrust: number; stage: number; /** drag along its sides */ rub: number }
/** Burns it on paper. Everything that is free to light does so at the start; an upper stage waits until the one under it is spent and has come off. */
function rehearse({ mods, edges, bound, waits }: Ahead, from: number): { stages: Stage[]; ticks: Tick[] } {
  const drives = (i: number) => mods[i].nozzles.length + mods[i].boosters.length > 0;
  // What holds a rocket by a Release and has no motor of its own is only where it starts from.
  let on = reached(from, new Set(mods.map((_, i) => i).filter(i => bound[i] === bound[from] || drives(i) || !mods[i].parts.some(p => defOf(p).wheel || p.id === 'release'))), edges);
  const fuel = mods.map(q => q.fuel), left = new Map(mods.flatMap(q => q.boosters.map(p => [p.uid, capacity(p)] as [number, number]))), lit = new Set<number>(), stages: Stage[] = [], ticks: Tick[] = [], spent = (i: number) => drives(i) && !(mods[i].nozzles.length && fuel[i] > 0) && !mods[i].boosters.some(p => left.get(p.uid)! > 0); let t = 0, fresh = true, rub = 0;
  const blocked = (p: Part) => edges.some(e => e.t.mouth && e.t.a === p && on.has(e.b)), weigh = () => [...on].reduce((s, i) => s + mods[i].dry + fuel[i] + mods[i].boosters.reduce((x, p) => x + left.get(p.uid)!, 0), 0);
  /** when each nozzle that lights by itself pushes; not before what it waits for is empty and, without a Release, burnt off */ const due = new Map<Part, number>(), home = new Map(mods.flatMap((q, i) => [...q.nozzles, ...q.boosters].map(p => [p, i] as [Part, number]))), holds = (p: Part) => { const l = waits.get(p); if (!l?.length) return false; if (l.some(o => on.has(home.get(o)!) && (isBooster(o.id) ? left.get(o.uid)! > 0 : fuel[home.get(o)!] > 0))) return true; if (!due.has(p)) due.set(p, t + AFTER[p.auto!] + (edges.some(e => e.t.mouth && e.t.a === p && e.t.b.id !== 'release') ? 0.7 * BURNS : 0)); return t < due.get(p)! - 1e-9; };
  for (let n = 0; n < 4000; n++, t += STEP) {
    let thrust = 0; const now: Part[] = [], use: (() => void)[] = [];
    for (const i of on) { const q = mods[i]; let want = 0; for (const p of q.nozzles) if (fuel[i] > 0 && !blocked(p) && !holds(p)) { thrust += thrustOf(p); want += thirst(p) * STEP; now.push(p); } if (want) use.push(() => { fuel[i] = Math.max(0, fuel[i] - want); });
      for (const p of q.boosters) if (left.get(p.uid)! > 0 && (lit.has(p.uid) || !blocked(p) && t >= lightsAfter(p) * +(stages.length < 2))) { lit.add(p.uid); thrust += thrustOf(p); now.push(p); use.push(() => { const x = left.get(p.uid)! - thirst(p) * STEP; left.set(p.uid, x < 1e-6 ? 0 : x); }); } }
    if (!now.length && ![...on].some(i => !spent(i) && drives(i))) break;
    if (fresh && now.length) { stages.push({ parts: [...on].flatMap(i => mods[i].parts), motors: now, mass: weigh(), thrust, burn: 0 }); rub = flying(compile(stages.at(-1)!.parts, new Set(['-'])))[0]?.rub ?? 0; fresh = false;
      if (stages.length > 1 && now.every(p => isNozzle(p.id) && !waits.get(p)?.length && !stages.at(-2)!.motors.includes(p))) for (let k = 0; k < WAIT / STEP; k++) ticks.push({ mass: weigh(), thrust: 0, stage: stages.length - 1, rub }); }
    if (stages.length) { if (now.length) stages.at(-1)!.burn += STEP; ticks.push({ mass: weigh(), thrust, stage: stages.length - 1, rub }); } for (const f of use) f();
    for (const i of [...on]) if (spent(i)) { // it is dropped if something with fuel goes on without it
      const rest = new Set(on); rest.delete(i); let best: Set<number> | null = null, most = 0; const seen = new Set<number>(); for (const k of rest) if (!seen.has(k)) { const g = reached(k, rest, edges); g.forEach(x => seen.add(x)); const f = [...g].filter(x => drives(x) && !spent(x)).length; if (f > most) { most = f; best = g; } }
      if (best) { for (const e of edges) if (e.t.front && e.a === i && isBooster(e.t.b.id)) lit.add(e.t.b.uid); on = best; fresh = true; }
    }
  }
  return { stages, ticks };
}
/** What holds it back, going the way it points: drag that thins out with the air, and that of fins and wings, which goes with their grip. */
interface Drag { body: number; wings: number }
const dragOf = (m: Machine, axis: V3, dir: V3): Drag => { const wings = strips(m, []); return { body: dragging(panels(m), axis).k, wings: trailing(wings) + wings.reduce((t, w) => t + (Math.abs(dot(w.up, dir)) > 0.7 ? BITE * FLAT * w.area : 0), 0) }; };
/** What holds back the piece of a rocket that is followed, nose first: all that thins out like the air, and its fins. In all, not for each unit of its mass. */
export function holdsBack(parts: Part[]): Drag { const p = parts.find(q => isMotor(q.id)), m = compile(parts, new Set(['-'])); if (!p) return dragOf(m, [0, 1, 0], [0, 1, 0]); const { body, wings } = dragOf(m, dirOf(p), dirOf(p)); return { body: body + (flying(m)[0]?.rub ?? 0), wings }; }
/** `d`: for what is left at each stage. */
const holds = (d: Drag[], q: Tick, rub: number, y: number) => { const air = airAt(y), { body, wings } = d[q.stage]; return body * air + wings * gripOf(air) + rub * air; };
/** Flies those ticks at this angle from the ground: how high, how far, how fast. */
function fly(ticks: Tick[], lean: number, drag: Drag[]): { high: number; far: number; fast: number } {
  let x = 0, y = 0, u = 0, v = 0, high = 0, fast = 0; const c = Math.cos(lean), s = Math.sin(lean);
  for (let i = 0; i < LONG / STEP; i++) {
    const q = ticks[Math.min(i, ticks.length - 1)], T = i < ticks.length ? q.thrust : 0, m = Math.max(0.05, q.mass), w = Math.hypot(u, v), k = (holds(drag, q, q.rub, y) * w) / m, b = bendAt(y), rise = v, dx = w > 4 ? u / w : c, dy = w > 4 ? v / w : s;
    u += ((T * dx) / m - u * rise * b) * STEP; v += ((T * dy) / m - G * pullAt(y) + u * u * b) * STEP; const f = Math.min(1 / (1 + k * STEP), FASTEST / (Math.hypot(u, v) || 1)); u *= f; v *= f; if (y <= 0 && v < 0) { if (i >= ticks.length || y < 0) break; v = 0; u = 0; } x += u * STEP; y = Math.max(0, y + v * STEP); high = Math.max(high, y); fast = Math.max(fast, Math.hypot(u, v)); if (i > ticks.length && y <= 0) break;
  }
  return { high, far: x, fast };
}
/** How the air and a crooked jet turn one stage: each grip of the air with its place along the rocket, and where its weight is, dry and as fuel. */
interface Hold { grips: [f: number, x: number, drag?: boolean][]; dry: V3; fuel: V3; turns: number; mouth: number; swings: boolean; /** how much of the crookedness is left where several jets side by side each lean another way */ uneven: number }
const unevenness = (l: Part[]) => { let x = 0, y = 0, all = 0; for (const p of l) { const T = thrustOf(p), a = swirlFrom(p); x += T * Math.cos(a); y += T * Math.sin(a); all += T; } return all ? Math.hypot(x, y) / all : 1; };
function holdOf(s: Stage): Hold | null {
  const a = compile(s.parts, new Set(['-'])), fly = flying(a).find(f => a.bodies[f.body].includes(s.motors[0])); if (!fly) return null; const list = a.bodies[fly.body], x = (v: V3) => dot(v, fly.dir), ax = fly.dir.findIndex(v => v), sum = (w: number, at: number, long: number, wide: number): V3 => [w, w * at, w * (at * at + long * long / 12 + wide * wide / 16)], plus = (p: V3, q: V3) => add(p, q); let dry: V3 = [0, 0, 0], fuel: V3 = [0, 0, 0];
  const burns = new Set(s.motors.filter(p => isBooster(p.id)).map(p => p.uid)), pipes = plumbing(a.parts, touching(a.parts)), drinks = new Set(s.motors.filter(p => isNozzle(p.id)).map(p => pipes.get(p.uid))); for (const p of list) { const c = cells(p).map(v => v[ax]), long = Math.max(...c) - Math.min(...c) + 1, all = massOf(p), f = burns.has(p.uid) || isTank(p.id) && drinks.has(pipes.get(p.uid)) ? capacity(p) : 0, at = x(middle(p)); dry = plus(dry, sum(all - f, at, long, wideOf(p))); fuel = plus(fuel, sum(f, at, long, wideOf(p))); }
  const bells = s.motors.filter(p => list.includes(p)).map((p): Hold['grips'][0] => [BITE * BELL * wideOf(p) ** 2, x(mouthOf(p))]), wings = strips(a, []).filter(w => w.body === fly.body), walls = panels(a).filter(w => w.body === fly.body); let best: Hold | null = null, least = 1e9; const com = (dry[1] + fuel[1]) / (dry[0] + fuel[0]);
  for (let i = 0; i < 3; i++) if (i !== ax) { const grips: Hold['grips'] = [...bells, ...wings.map((w): Hold['grips'][0] => [BITE * w.area * Math.abs(w.up[i]) * 2 * Math.PI * w.share, x(w.at)]), ...walls.filter(w => w.axis === i).map((w): Hold['grips'][0] => [THICK * (w.from[0] + w.from[1]) * 0.5, x(w.at), true] as Hold['grips'][0])], k = grips.reduce((t, [f, at]) => t + f * (com - at), 0); if (k < least) { least = k; best = { grips, dry, fuel, turns: BITE * TURNS * fly.size, mouth: x(mouthOf(s.motors[0])), swings: s.motors.some(p => isNozzle(p.id) && !!p.tune), uneven: unevenness(s.motors.filter(p => list.includes(p))) }; } }
  return best;
}
/** Straight up, as it really goes: a jet that is not quite straight turns it a little, and the air turns it on, or back. How high, and how far it leant over while it still burnt. */
function climb(ticks: Tick[], stiff: (Hold | null)[], drag: Drag[]): { high: number; lean: number } {
  let y = 0, u = 0, v = 0, a = 0, w = 0, high = 0, lean = 0; const DT = STEP / 5, heavy = stiff.map((_, k) => ticks.filter(t => t.stage === k).at(-1)?.mass ?? 0);
  for (let i = 0; i < LONG / DT; i++) {
    const n = Math.floor(i / 5), q = ticks[Math.min(n, ticks.length - 1)], h = stiff[q.stage], T = n < ticks.length ? q.thrust : 0, c = Math.cos(a), s = Math.sin(a), fast = Math.hypot(u, v), air = airAt(y), bite = gripOf(air), along = u * s + v * c, side = u * c - v * s; let N = 0;
    if (h) { const left = Math.min(h.fuel[0], Math.max(0, q.mass - heavy[q.stage])), part = h.fuel[0] ? left / h.fuel[0] : 0, M = h.dry[0] + left, com = (h.dry[1] + part * h.fuel[1]) / M, I = h.dry[2] + part * h.fuel[2] - M * com * com, loose = Math.abs(side) > 0.35 * fast ? 0.4 : 1; let twist = h.swings && T ? Math.max(-T * SWING, Math.min(T * SWING, (-(9 * Math.sin(a) + 5 * w) * I) / Math.max(1, com - h.mouth))) * (com - h.mouth) : T * WORSE * CROOKED * h.uneven * (com - h.mouth) * Math.sin(SWIRL * i * DT); twist -= h.turns * bite * along * side; let damp = 0;
      let hold = 0; for (const [g, x, drag] of h.grips) { const f = g * (drag ? air : bite), r = x - com; N -= loose * f * fast * side; twist -= loose * f * fast * side * r; damp += loose * f * fast * r * r; hold += f; } w = (w + (twist / I) * DT) / (1 + (damp / I + 0.15) * DT); N /= 1 + (loose * hold * fast * DT) / q.mass; }
    a += w * DT; const k = holds(drag, q, h ? q.rub : 0, y) * fast, F = T - k * along / (1 + (k * DT) / q.mass); u += ((F * s + N * c) / q.mass) * DT; v += ((F * c - N * s) / q.mass - G * pullAt(y) + u * u * bendAt(y)) * DT; { const s = Math.hypot(u, v); if (s > FASTEST) { u *= FASTEST / s; v *= FASTEST / s; } } if (y <= 0 && v < 0) { if (T && !high) { v = u = 0; w = a = 0; } else if (i > 50) break; } y = Math.max(0, y + v * DT); high = Math.max(high, y); if (T) lean = Math.max(lean, Math.abs(a)); else if (v < 0) break;
  }
  return { high, lean };
}
const plans = new WeakMap<Machine, Map<number, Plan | null>>();
/** What this machine, or the rocket that this part belongs to, will do. Null without a motor that has something to burn. */
export function planOf(m: Machine, of?: Part): Plan | null { let l = plans.get(m); if (!l) plans.set(m, l = new Map()); const k = of?.uid ?? -1; if (!l.has(k)) l.set(k, work(m, of)); return l.get(k)!; }
function work(m: Machine, of?: Part): Plan | null {
  const motors = m.parts.filter(p => isMotor(p.id)); if (!motors.length) return null; const all = modules(m), has = (i: number) => all.mods[i].boosters.length > 0 || all.mods[i].nozzles.length > 0 && all.mods[i].fuel > 0, size = (i: number) => reached(i, new Set(all.mods.map((_, k) => k).filter(k => has(k))), all.edges).size;
  const from = of ? all.mods.findIndex((q, i) => q.parts.includes(of) && has(i)) : all.mods.map((_, i) => i).filter(has).sort((a, b) => size(b) - size(a) || all.mods[b].dry - all.mods[a].dry)[0] ?? -1; if (from < 0) return null;
  const { stages, ticks } = rehearse(all, from); if (!stages.length) return null; const first = stages[0], list = first.parts;
  let mass = 0, at: V3 = [0, 0, 0]; for (const p of list) { const w = massOf(p); mass += w; at = add(at, mul(middle(p), w)); } at = mul(at, 1 / mass);
  const F = first.motors.reduce((t, p) => add(t, mul(dirOf(p), thrustOf(p))), [0, 0, 0] as V3), thrust = len(F), sum = first.motors.reduce((t, p) => t + thrustOf(p), 0), dir = thrust > 1 ? mul(F, 1 / thrust) : dirOf(first.motors[0]), from0 = mul(first.motors.reduce((t, p) => add(t, mul(mouthOf(p), thrustOf(p))), [0, 0, 0] as V3), 1 / sum), aside = thrust > 1 ? len(cross(sub(from0, at), dir)) : 0;
  const axis: V3 = [0, 0, 0]; { const a = [0, 1, 2].reduce((b, i) => (Math.abs(dir[i]) > Math.abs(dir[b]) ? i : b), 0); axis[a] = Math.sign(dir[a]); } const drag = stages.map((t, k) => dragOf(k ? compile(t.parts, new Set(['-'])) : m, axis, dir)), { body, wings: flat0 } = drag[0], one = ticks.filter(t => t.stage === 0), upright = dir[1] > 0.7, rolls = list.some(p => defOf(p).wheel);
  const part = sum ? thrust / sum : 1, real = (l: Tick[]) => l.map(t => ({ ...t, thrust: t.thrust * part })), up = [one, ticks].map(l => fly(real(l), Math.PI / 2, drag)), far = [one, ticks].map(l => Math.max(...[0.75, 0.9, 1.05, 1.2, 1.35].map(a => fly(real(l), a, drag).far)));
  const stiff = stages.map(holdOf), real1 = (l: Tick[]) => upright ? climb(real(l), stiff, drag) : { high: 0, lean: 0 }, all1 = real1(ticks), leans = aside < 0.45 && all1.lean > 0.35 && all1.high < 0.95 * up[1].high, rise: [number, number] = leans ? [stages.length > 1 ? real1(one).high : all1.high, all1.high] : [up[0].high, up[1].high];
  const drinks = first.motors.filter(p => isNozzle(p.id)), speed = drinks.length ? drinks.reduce((t, p) => t + thrustOf(p), 0) / drinks.reduce((t, p) => t + thirst(p), 0) : 0, tank = all.mods.filter(q => q.nozzles.some(p => drinks.includes(p))).reduce((t, q) => t + q.fuel, 0);
  const flat = real(ticks).reduce((o, t) => { const v = o.v + ((t.thrust - (body + flat0) * o.v * o.v) / t.mass) * STEP; return { v, top: Math.max(o.top, v) }; }, { v: 0, top: 0 }).top;
  return { stages, dir, thrust, mass, lifts: thrust / (mass * G), upright, rolls, at, from: from0, aside, high: rise, leans, straight: up[1].high, spare: upright ? thrust / (EASY * G) - mass : 0, far: [far[0], far[1]], fast: upright ? up[1].fast : flat, hover: upright && thrust > mass * G ? (speed / G) * Math.log(mass / Math.max(0.01, mass - tank)) : 0, burn: [first.burn, stages.reduce((t, s) => t + s.burn, 0)] };
}

const upperKey = 'It lights on the same key as the stage under it, and burns itself off at once. Let it light by itself, or give it another key and press that when the first one is empty';
/** Hints about a rocket. None of them keeps it from flying. */
export function rocketNotes(m: Machine, cuts?: Set<string>) {
  if (cuts?.size || !m.parts.some(p => isMotor(p.id) || isTank(p.id))) return; const list = touching(m.parts), all = modules(m, list), say = (uid: number, text: string) => { if (!m.notes.some(n => n.uid === uid && n.text === text)) m.notes.push({ uid, text }); }, of = (p: Part) => all.mods.find(q => q.parts.includes(p))!;
  for (const q of all.mods) { const thirsty = q.nozzles.filter(p => p.channel !== undefined); if (thirsty.length && !q.fuel) say(thirsty[0].uid, 'This nozzle has nothing to burn. Put a Fuel tank anywhere on the same piece'); if (q.fuel && !q.nozzles.length) say(q.parts.find(p => isTank(p.id))!.uid, 'No nozzle drinks from this tank. Put one on the same piece, with its yellow end towards the tank'); }
  const solid = new Map<string, Part>(); for (const p of m.parts) if (defOf(p).layer === 'solid') for (const c of cells(p)) solid.set(key(c), p);
  for (const t of list) {
    if (t.front && isWarhead(t.b.id)) say(t.a.uid, `This booster sets off the ${called(t.b.id)} on it when it has burnt out. Put a beam between them if that is too soon`);
    if (t.front && isTank(t.b.id)) say(t.a.uid, 'This booster burns through at its front, and that sets off the fuel tank on it. Put a block or a nozzle between them');
    if (t.mouth && t.b.id !== 'release') { const down = of(t.b), up = of(t.a), engines = [...down.nozzles, ...down.boosters]; if (down === up || !engines.length) say(t.a.uid, `Its flame blows right against the ${called(t.b.id)}, so it pushes nothing until that is burnt off`); else if (engines.some(p => p.channel === t.a.channel) && !isBooster(t.a.id) && !t.a.auto) say(t.a.uid, upperKey); else if (isBooster(t.a.id) && engines.some(p => p.channel === t.a.channel) && !list.some(o => o.front && o.b === t.a)) say(t.a.uid, upperKey); }
  }
  for (const p of m.parts) if (isMotor(p.id) && !list.some(t => t.a === p && t.mouth)) { const d = dirOf(p), c = sub(mouthOf(p), [0, 0.5, 0]); for (let i = 1; i < 5; i++) { const q = solid.get(key(sub(c, mul(d, i + 0.5)).map(Math.round) as V3)); if (!q) continue; if (q !== p && m.bodyOf.get(q.uid) === m.bodyOf.get(p.uid) && !(defOf(q).air)) say(p.uid, `Its flame blows against the ${called(q.id)}, which takes back much of its push`); break; } }
  for (const [p, l] of all.waits) if (!l.length) say(p.uid, 'Nothing under this nozzle burns before it, so it waits for its key');
  const plan = planOf(m); if (!plan) return; for (const p of plan.stages[0].parts) if (p.id === 'fin' && Math.abs(dot(ROTS[p.rot][1], plan.dir)) > 0.7) say(p.uid, 'This fin lies flat across the way the rocket flies, and brakes it like a wall. Turn it with R, T or V');
  for (const s of plan.stages) steady(s, say, plan.fast, plan.upright && !plan.leans);
}
/** Whether what flies then keeps pointing where it goes. `calm`: it was flown on paper and went straight up, whatever the rule of thumb says about its fins. */
function steady(s: Stage, say: (uid: number, text: string) => void, fast: number, calm: boolean) {
  const a = compile(s.parts, new Set(['-'])), motors = s.motors, p = motors[0]; for (const { body, size } of flying(a)) {
    const list = a.bodies[body]; if (!list.includes(p)) continue; let mass = 0, com: V3 = [0, 0, 0]; for (const q of list) { const w = massOf(q); mass += w; com = add(com, mul(middle(q), w)); } com = mul(com, 1 / mass);
    const F = motors.reduce((t, q) => add(t, mul(dirOf(q), thrustOf(q))), [0, 0, 0] as V3), T = motors.reduce((t, q) => add(t, cross(sub(mouthOf(q), com), mul(dirOf(q), thrustOf(q)))), [0, 0, 0] as V3), all = len(F); if (all < 1) continue; const swings = motors.some(q => isNozzle(q.id) && q.tune);
    if (len(T) / all > (swings ? 0.2 * len(sub(mouthOf(p), com)) : 0.3)) { say(p.uid, 'It pushes past the balance point of this rocket, so it will fly in circles. Put motors, weight and nose in one line'); continue; }
    const wings = strips(a, a.parts.filter(q => defOf(q).air?.steers).map(part => ({ part, pitch: 0, bank: 0, turn: 0, tip: 0 }))), walls = panels(a), fwd = mul(F, 1 / all), ax = axisOf(fwd.map(x => +(Math.abs(x) > 0.7)) as V3), lever = dot(sub(com, mouthOf(p)), fwd); let weak = false, ahead = false;
    // Fins have to turn the nose back much harder than the air turns it aside.
    for (let i = 0; i < 3; i++) if (i !== ax) {
      const turns = BITE * TURNS * size; let k = -turns, fins = 0; for (const s of wings) if (s.body === body) { const f = BITE * s.area * Math.abs(s.up[i]) * 2 * Math.PI * s.share, d = f * dot(sub(com, s.at), fwd); k += d; fins += f; } for (const s of walls) if (s.body === body && s.axis === i) k += THICK * (s.from[0] + s.from[1]) * 0.5 * dot(sub(com, s.at), fwd);
      if (swings) { if (-k * fast * fast * 0.05 > all * SWING * lever) weak = true; continue; }
      if (k < 2 * turns) { weak = true; if (fins > 0.05 && k < -turns) ahead = true; }
    }
    if (weak && (swings || !calm)) say(p.uid, swings ? 'A swivelling nozzle keeps it straight while it is slow. At full speed the air is stronger and turns it round, so add Fins at the back' : ahead ? 'The fins sit too far forward, so this rocket will turn round and tumble. Move them right to the back, or put weight in the nose' : 'Too little keeps this rocket straight, so it will wobble and lean over. Put Fins round its back end, on all four sides' + (isBooster(p.id) ? '' : ', or let its nozzle swivel'));
  }
}
/** What one motor gives by itself. */
export const motorFacts = (p: Part, m: Machine) => { const q = modules(m).mods.find(x => x.parts.includes(p))!; return { thrust: thrustOf(p), burn: isBooster(p.id) ? burnTime(p) : q.fuel / q.nozzles.reduce((t, n) => t + thirst(n), 0), share: q.nozzles.length, fuel: isBooster(p.id) ? capacity(p) : q.fuel, use: thirst(p), speed: NOZZLES[p.id]?.speed ?? thrustOf(p) / thirst(p) }; };
