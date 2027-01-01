import { balance } from './balance.ts';
import type { Part } from './build.ts';
import { defOf, dirOf } from './build.ts';
import type { Constraint, Machine } from './drivetrain.ts';
import { Drive } from './drivetrain.ts';
import { Flow, Turned } from './flow.ts';
import type { V3 } from './math.ts';
import { axisOf, cross, dot, signOf } from './math.ts';
import { rated } from './power.ts';

/**
 * Freewheels. The yellow side can turn the orange side forwards; when the orange side is faster it runs ahead by itself.
 *
 * "Forwards" is whatever the engine behind the yellow side does to it on W, through all the gears between them and in the gear that
 * is in now. So there is one rule for the player: W always gets through, S never does, and only the arrow says which side is which.
 *
 * On the road each one is in one of two states. While it drives, it is an exact equation between its two shafts, like a gear. While
 * it runs free, the solver has a row for it that can only push one way. It takes hold where both sides turn alike, and lets go where
 * nothing is passed on any more, so there is no jump at either end.
 */
export interface OneWay { part: Part; into: number; out: number; /** nothing is joined to its yellow side, so the machine itself holds that: the other shaft can only turn forwards */ stop: boolean }
type Gears = Map<number, number>;
interface Pusher { part: Part; node: number; sign: number; road: boolean }

/** How much turning force rubs through while it runs free. */
export const RUB = 1;

const known = new WeakMap<Machine, OneWay[]>(), NONE: OneWay[] = [];
export function oneWays(m: Machine): OneWay[] {
  let l = known.get(m); if (!l) known.set(m, l = m.parts.filter(p => defOf(p).oneway).map(part => ({ part, into: m.shaft(part.uid, 0), out: m.shaft(part.uid, 1), stop: m.stops.has(part.uid) }))); return l.length ? l : NONE;
}
/** The direction the driver faces, or along X when nobody drives. */
export const forwardOf = (m: Machine): V3 => { const s = m.parts.find(p => p.id === 'seat'); return s ? dirOf(s) : [1, 0, 0]; };

/**
 * Every shaft that can turn this one (`way` -1), that this one can turn (1), or both together (0), and how fast it goes for one turn of
 * this one. Freewheels and worms pass drive one way only; open clutches count as joined; both sides of a differential turn alike.
 */
export function reached(m: Machine, gears: Gears, from: number, way: -1 | 0 | 1, not?: number): Map<number, number> {
  const out = new Map([[from, 1]]), queue = [from];
  const go = (c: Constraint, n: number, w: number) => {
    const t = c.terms.map(([i, k], j): [number, number] => [i, c.gearbox && j === 1 ? -c.gearbox.ratio(gears.get(c.gearbox.part) ?? 1) : k]), at = t.findIndex(x => x[0] === n); if (at < 0) return;
    if (c.oneway && way && n !== t[way > 0 ? 0 : 1][0]) return; if (c.worm !== undefined && way && (n === m.shaft(c.worm, 0)) !== way > 0) return;
    const [first, ...rest] = t, both = rest.reduce((s, x) => s + x[1], 0), next: [number, number][] = at ? [[first[0], (-both / first[1]) * w]] : rest.map(x => [x[0], (-first[1] / both) * w]);
    for (const [i, v] of next) if (!out.has(i)) { out.set(i, v); queue.push(i); }
  };
  for (let n = queue.shift(); n !== undefined; n = queue.shift()) for (const c of m.constraints) if (!c.still && !(c.oneway && c.clutch === not)) go(c, n, out.get(n)!);
  return out;
}

/** Which way each freewheel drives, about its positive grid axis, in the gears that are in now. */
export function senses(m: Machine, gears: Gears, engines: Pusher[]): Map<number, number> {
  const fwd = forwardOf(m), wheels = m.parts.filter(p => defOf(p).wheel), out = new Map<number, number>();
  const vote = (l: [number, number][]) => { const s = l.reduce((t, x) => t + x[0] * x[1], 0); return Math.sign(s) || Math.sign(l[0]?.[0] ?? 0); };
  const engine = (r: Map<number, number>) => { const on = engines.filter(e => r.has(e.node)), w = on.filter(e => e.part.channel === 'drive'); return vote((w.length ? w : on).map(e => [e.sign * Math.sign(r.get(e.node)!), rated(e).torque])); };
  const road = (r: Map<number, number>) => vote(wheels.filter(p => r.has(m.shaft(p.uid, 0))).map(p => { const a: V3 = [0, 0, 0]; a[axisOf(dirOf(p))] = 1; return [Math.sign(dot(cross(a, [0, 1, 0]), fwd)) * Math.sign(r.get(m.shaft(p.uid, 0))!), 1]; }));
  for (const f of oneWays(m)) out.set(f.part.uid, engine(reached(m, gears, f.into, -1, f.part.uid)) || road(reached(m, gears, f.into, 0, f.part.uid)) || engine(reached(m, gears, f.out, 0, f.part.uid)) || signOf(dirOf(f.part)));
  return out;
}

const alive = (D: Drive, n: number) => D.N[n].some(x => Math.abs(x) > 1e-7);
/**
 * The drivetrain as it is while this engine pushes forwards, or all of them: freewheels that it can drive through are joined, the
 * others are open. Where they would jam because two of them do the same job at different speeds, the first one has it.
 */
export function driving(m: Machine, D: Drive, node?: number): Drive {
  const all = oneWays(m); if (!all.length) return D; const T = D.copy(), engines = m.parts.filter(p => defOf(p).engine).map(p => m.shaft(p.uid, 0));
  const ahead = node === undefined ? null : reached(m, T.gears, node, 1), want = all.filter(f => !f.stop && !T.solid.has(f.part.uid) && (ahead ? ahead.has(f.into) : engines.some(e => reached(m, T.gears, f.into, -1, f.part.uid).has(e))));
  T.loosen(); T.rebuild(); const must = (node === undefined ? engines : [node]).filter(n => alive(T, n)), fine = () => must.every(n => alive(T, n)); if (!want.length) return T;
  for (const f of want) T.clutches.set(f.part.uid, true); T.rebuild(); if (fine()) return T;
  T.loosen(); for (const f of want) { T.clutches.set(f.part.uid, true); T.rebuild(); if (!fine()) T.clutches.set(f.part.uid, false); } T.rebuild(); return T;
}
/** Can the wheels run away from this engine, because everything it drives is behind a freewheel? */
export function runsFree(m: Machine, D: Drive, node: number, ends: number[]): boolean {
  const all = oneWays(m); if (!all.length) return false; const T = D.copy(); T.loosen(); T.rebuild(); const e = T.effect(node), f = driving(m, D, node).effect(node), on = (x: number[]) => ends.some(n => Math.abs(x[n]) > 1e-9); return !on(e) && on(f);
}

/** For what is worked out in the head: tries out which freewheels drive and which run free, until what each passes on and how its sides turn agree with that. `run` gives the turning force from outside on every shaft at the end. */
export function settle<R extends { push: number[] }>(m: Machine, D: Drive, engines: Pusher[], run: (T: Drive) => R): R {
  const all = oneWays(m).filter(f => !D.solid.has(f.part.uid)); if (!all.length) return run(D);
  const T = driving(m, D), way = senses(m, D.gears, engines), nodes = [...new Set(engines.map(e => e.node))].filter(n => alive(T, n)), fine = () => nodes.every(n => alive(T, n)), flow = new Flow(m, true); let r = run(T);
  for (let i = 0; i < 4 + all.length * 3; i++) {
    const w = T.speeds(), t = new Turned(m.nodes.length); t.steps = 1; t.was = t.now = w; r.push.forEach((x, n) => t.add(n, x)); flow.read(t, T, 1); let other = false;
    for (const f of all) {
      const u = f.part.uid, s = way.get(u)!; if (T.clutches.get(u)) { if (flow.torque(u) * s < -0.5) { T.clutches.set(u, false); other = true; } continue; }
      if ((w[f.out] - w[f.into]) * s > -0.05 || f.stop) continue; T.clutches.set(u, true); T.rebuild();
      if (!fine()) for (const g of all) if (g !== f && T.clutches.get(g.part.uid)) { T.clutches.set(g.part.uid, false); T.rebuild(); if (fine()) break; } // two ways to the same shaft: the faster one drives
      if (!fine()) T.clutches.set(u, false); else other = true;
    }
    T.rebuild(); if (!other) break; r = run(T);
  }
  return r;
}

export type Doing = 'locked' | 'locking' | 'drives' | 'free' | 'rests';
/** What the freewheels of a machine do on the road. */
export class Freewheels {
  list: OneWay[]; /** which way each one drives */ sense = new Map<number, number>(); /** what each passes on, forwards above zero */ torque = new Map<number, number>();
  /** what turned the shafts in this step, to find what goes through those that drive */ own: Turned | null; private flow: Flow; private key = ''; private seen = new Map<number, { now: Doing; next: Doing; since: number }>();
  constructor(m: Machine) { this.m = m; this.list = oneWays(m); this.flow = new Flow(m, true); this.own = this.list.length ? new Turned(m.nodes.length) : null; }
  private m: Machine;
  /** Before a step: which way is forwards, in the gears that are in now. */
  face(D: Drive, engines: Pusher[]) { const k = `${[...D.gears.values()]}|${engines.map(e => e.sign)}`; if (k !== this.key) { this.key = k; this.sense = senses(this.m, D.gears, engines); } }
  /** After a step: `open` has what the rows of those that ran free passed on. Gives back whether one took hold or let go. */
  after(D: Drive, H: number, open: Map<number, number>, closing: Map<number, number>): boolean {
    const { own, flow, list } = this; if (!own) return false; const w = own.now; let changed = false;
    if (list.some(f => D.clutches.get(f.part.uid))) flow.read(own, D, H);
    for (const f of list) {
      const u = f.part.uid, s = this.sense.get(u)!, apart = (w[f.out] - w[f.into]) * s, on = !!D.clutches.get(u), t = on ? flow.torque(u) * s : open.get(u) ?? 0; this.torque.set(u, t);
      if (!on) { if (!closing.has(u) && t > 0.5 && apart < 0.5) { D.clutches.set(u, true); changed = true; } } else if (!D.solid.has(u) && t < -RUB) { D.clutches.set(u, false); changed = true; }
      // For the eye: only what lasts for a moment.
      const now: Doing = D.solid.has(u) ? 'locked' : closing.has(u) ? 'locking' : apart > 0.3 ? 'free' : t > 1 ? 'drives' : 'rests', v = this.seen.get(u); if (!v) this.seen.set(u, { now, next: now, since: 0 }); else if (v.next !== now) { v.next = now; v.since = 0; } else if (v.now !== now && (v.since += H) > 0.1) v.now = now;
    }
    return changed;
  }
  /** Drives, runs free or is locked. */
  does(uid: number): Doing { return this.seen.get(uid)?.now ?? 'rests'; }
}
export const DOING: Record<Doing, string> = { locked: 'Locked', locking: 'Locking', drives: 'Driving', free: 'Running free', rests: 'Resting' };

/** What the bench has to say: only about one that can never pass drive the way it sits, once the machine stands on its wheels or has none. */
export function freewheelNotes(m: Machine): Machine['notes'] {
  const all = oneWays(m); if (!all.length) return []; const gears = new Drive(m).gears, out: Machine['notes'] = [];
  const at = (f: (p: Part) => unknown) => new Set(m.parts.filter(p => defOf(p).shafts.length && f(p)).map(p => m.shaft(p.uid, 0))), engines = at(p => defOf(p).engine), work = at(p => defOf(p).wheel || defOf(p).prop || defOf(p).joint || m.racks.some(k => k.gear === p)), any = (r: Map<number, number>, s: Set<number>) => [...r.keys()].some(n => s.has(n)); if (!engines.size) return out;
  const wheels = m.parts.filter(p => defOf(p).wheel && !m.nodes[m.shaft(p.uid, 0)].loose).length, early = wheels > 0 && (wheels < 3 || !!balance(m.parts, p => !!m.nodes[m.shaft(p.uid, 0)]?.loose).falls);
  for (const f of all) {
    const uid = f.part.uid, say = (text: string) => out.push({ uid, text }), near = reached(m, gears, f.into, -1, uid), far = reached(m, gears, f.out, 0, uid);
    if (f.stop) { if (f.part.tune && any(far, engines)) say('It starts locked with nothing on its yellow side, so it holds the shaft still. Let it start open, and it only stops the shaft from turning back'); continue; }
    if (any(near, engines)) {
      const same = near.get(f.out); if (same !== undefined) { if (same > 0.999) say(`Other gears already turn its orange side ${same > 1.001 ? 'faster than' : 'together with'} its yellow side, so it never has anything to do. Take those gears away, or take this out`); else say('Other gears turn its orange side slower than its yellow side, so the two fight. Take those gears away, or take this out'); }
      else if (!early && m.nodes[f.out].parts.size === 1 && far.size === 1 && work.size) say('Nothing is joined to its orange side, so the drive ends here. Join the shaft to the wheels there');
    } else if (any(far, engines) && any(reached(m, gears, f.into, 0, uid), work)) say('It is the wrong way round: the engine is on its orange side, so the drive never gets through. Turn it round, so that the arrow points away from the engine');
  }
  return out;
}
/** Is there something to drive on this shaft but no engine? Then the orange side belongs there. */
export function wantsOut(m: Machine, uid: number, i: number): boolean {
  const D = new Drive(m), r = reached(m, D.gears, m.shaft(uid, i), 0), on = (f: (p: Part) => unknown) => m.parts.some(p => f(p) && r.has(m.shaft(p.uid, 0))); return !on(p => defOf(p).engine) && on(p => defOf(p).wheel || defOf(p).prop || defOf(p).joint && defOf(p).shafts.length);
}
