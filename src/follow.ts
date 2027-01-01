import type { Part } from './build.ts';
import { cells, defOf, dirOf } from './build.ts';
import type { Machine } from './drivetrain.ts';
import { heaviest, pair } from './drivetrain.ts';
import type { V3 } from './math.ts';
import { add, axisOf, dot, len, mul } from './math.ts';
import { isBooster, isMotor, isNozzle, isTank, isWarhead } from './rocketparts.ts';
import { capacity, thrustOf, touching } from './rockets.ts';
import type { Sim } from './sim.ts';

/**
 * Which piece of a machine the game goes along with: the camera, the readings and the flight log all look at its main body. Whatever is followed stays followed until it comes apart itself,
 * and then the choice is among its own pieces only. Nothing that was lost before can win it back, however heavy it is.
 */

/** Which bodies hang together: a number for each. */
function groups(m: Machine) { const g = m.bodies.map((_, i) => i); for (const s of [...m.joints, ...m.shocks, ...m.links, ...m.ropes]) { const a = g[s.a], b = g[s.b]; if (a !== b) g.forEach((x, i) => { if (x === b) g[i] = a; }); } return g; }

/** One of the pieces to choose from. */
interface Piece { bodies: number[]; parts: Part[]; /** how far it reaches along the way the rocket goes, in every column of studs across that */ columns: Map<string, [number, number]>; /** its middle, across that way */ mid: [number, number]; front: number; nozzle: boolean; motor: boolean; /** a motor with fuel */ live: boolean; /** more than a loose bit */ able: boolean; top: number }

/** The machine is in new pieces: makes the one that is followed from here on its main body. */
export function follow(sim: Sim, m: Machine) {
  const old = sim.m!, whole = sim.whole(), g = groups(m), mine = new Map<number, number[]>(), { rockets } = sim;
  m.bodies.forEach((list, i) => { if (whole[old.bodyOf.get(list[0].uid)!]) { const l = mine.get(g[i]); if (l) l.push(i); else mine.set(g[i], [i]); } });
  const all = [...mine.values()], left = all.filter(l => l.some(i => m.bodies[i].some(p => !rockets.gone.has(p.uid)))), pieces = left.length ? left : all, among = pieces.flat();
  // What goes for any machine: the heaviest piece, where whoever drives counts for a lot.
  const usual = among.includes(m.main) ? m.main : heaviest(m.bodies, m.joints, among), was = old.bodies[old.main], same = m.bodyOf.get(was[0].uid)!, intact = among.includes(same) && m.bodies[same].length === was.length;
  const on = pieces.length > 1 ? choose(sim, m, pieces, usual) : pieces[0]; m.main = intact && on.includes(same) && (pieces.length === 1 || !on.includes(usual)) ? same : on.includes(usual) ? usual : heaviest(m.bodies, m.joints, on);
}

/** A rocket came apart: which piece flies on. That is the one in front, not the one with the most in it. */
function choose(sim: Sim, m: Machine, pieces: number[][], usual: number): number[] {
  const heavy = pieces.find(l => l.includes(usual))!, { rockets } = sim, old = sim.m!, own = pieces.flat().flatMap(i => m.bodies[i]), has = (l: number[], test: (p: Part) => unknown) => l.some(i => m.bodies[i].some(test));
  if (!own.some(p => isMotor(p.id)) || has(heavy, p => defOf(p).wheel || defOf(p).prop || defOf(p).lift)) return heavy; // no rocket, but something that carried one
  const { way, burnt } = heading(sim, own), v = sim.bodies[old.main].linvel(); if (!m.bodies[usual].some(p => isMotor(p.id)) && !(burnt && len([v.x, v.y, v.z]) > 5)) return heavy; // a stand that a missile left
  const some = (test: (p: Part) => unknown) => { const l = pieces.filter(q => has(q, test)); return l.length && l.length < pieces.length ? l : pieces; };
  let from = some(p => p.id === 'seat'); if (from === pieces && Math.abs(way[1]) < 0.7) from = some(p => defOf(p).air?.steers); if (from.length === 1) return from[0]; // where the driver is, or the wings of a plane
  const a = axisOf(way), sign = way[a] < 0 ? -1 : 1, list = from.map(l => look(sim, l, l.flatMap(i => m.bodies[i]), a, sign)), able = list.filter(q => q.able), field = able.length ? able : list;
  const at = new Map(field.flatMap((q, i) => q.parts.map((p): [number, number] => [p.uid, i]))), parted = new Set<string>(), torn = new Set<string>(); // where stages part: at a Release, in the mouth of a nozzle, or on the front of a booster. Anywhere else something broke
  for (const t of touching(own)) { const i = at.get(t.a.uid), k = at.get(t.b.uid); if (i !== undefined && k !== undefined && i !== k) (t.mouth || t.front || t.a.id === 'release' || t.b.id === 'release' ? parted : torn).add(pair(i, k)); }
  const hub = [0, 1].map(k => field.reduce((s, q) => s + q.mid[k], 0) / field.length), off = (q: Piece) => Math.hypot(q.mid[0] - hub[0], q.mid[1] - hub[1]);
  const better = (p: Piece, q: Piece, clean: boolean): number => {
    const live = +p.live - +q.live; if (!clean && live) return live; let ahead = 0; for (const [c, x] of p.columns) { const o = q.columns.get(c); if (o) ahead += x[0] > o[1] ? 1 : o[0] > x[1] ? -1 : 0; } if (ahead) return ahead; // one on top of the other
    const mid = off(q) - off(p); if (Math.abs(mid) > 0.6) return mid; // side by side: the one in the middle, and not those around it
    return +p.nozzle - +q.nozzle || +p.motor - +q.motor || live || p.top - q.top || p.front - q.front || p.parts.length - q.parts.length;
  };
  const wins = field.map((p, i) => field.reduce((n, q, k) => n + (i !== k && better(p, q, parted.has(pair(i, k)) || !torn.has(pair(i, k))) > 0 ? 1 : 0), 0)); return field[wins.indexOf(Math.max(...wins))].bodies;
}
/** The way it has been pushed so far, as it stands on the bench, or else the way it would be. */
function heading(sim: Sim, own: Part[]): { way: V3; burnt: boolean } {
  const { rockets: r } = sim; let did: V3 = [0, 0, 0], would: V3 = [0, 0, 0];
  for (const { part: p } of r.motors) if (own.includes(p)) { would = add(would, mul(dirOf(p), thrustOf(p))); did = add(did, mul(dirOf(p), thrustOf(p) * (1 - r.left(p)))); }
  const burnt = len(did) > 1e-3; return { way: burnt ? did : len(would) > 1e-3 ? would : [0, 1, 0], burnt };
}
function look(sim: Sim, bodies: number[], parts: Part[], a: number, sign: number): Piece {
  const { rockets: r } = sim, [b, c] = [0, 1, 2].filter(i => i !== a), columns: Piece['columns'] = new Map(), mid: [number, number] = [0, 0]; let n = 0, front = -1e9;
  for (const p of parts) if (defOf(p).layer === 'solid' && !defOf(p).air) for (const s of cells(p)) { const k = `${s[b]},${s[c]}`, h = s[a] * sign, o = columns.get(k); columns.set(k, o ? [Math.min(o[0], h), Math.max(o[1], h)] : [h, h]); mid[0] += s[b]; mid[1] += s[c]; n++; front = Math.max(front, h); }
  const nozzle = parts.some(p => isNozzle(p.id)), motor = parts.some(p => isMotor(p.id)), fuel = parts.reduce((t, p) => t + (capacity(p) && !r.gone.has(p.uid) ? r.has(p) : 0), 0), live = fuel > 0.05 && (nozzle || parts.some(p => isBooster(p.id) && r.has(p) > 0.01));
  const top = parts.filter(p => p.id === 'nosecone' || p.id === 'chute' || isWarhead(p.id)).length, bare = parts.filter(p => p.id !== 'nosecone' && p.id !== 'release' && !defOf(p).air).length;
  return { bodies, parts, columns, mid: [mid[0] / (n || 1), mid[1] / (n || 1)], front, nozzle, motor, live, top, able: motor || bare > 2 || parts.some(p => p.id === 'chute' || isTank(p.id) || isWarhead(p.id)) };
}

/** True when what is followed is a rocket: on the piece itself there is a motor, and nothing to roll on. */
export function onRocket(sim: Sim) { const whole = sim.whole(), m = sim.m!; let motor = false; for (let i = 0; i < whole.length; i++) if (whole[i]) for (const p of m.bodies[i]) { if (defOf(p).wheel) return false; motor ||= isMotor(p.id); } return motor; }
/** The motors whose readings matter: on a rocket those of the piece that is followed, and not those of a stage that was dropped. */
export function myMotors(sim: Sim) { const { motors } = sim.rockets; if (sim.bodies.length < 2 || !motors.length || !onRocket(sim)) return motors; const whole = sim.whole(); return motors.filter(q => whole[sim.m!.bodyOf.get(q.part.uid)!]); }

/** What the camera looks at. When that is another piece, or another middle, all at once, it glides over. */
export class Glide {
  private m: Machine | null = null; private at: V3 = [0, 0, 0]; private off: V3 = [0, 0, 0]; private t = 1;
  /** Seconds that it takes. */ static readonly LONG = 1.4;
  reset() { this.m = null; this.off = [0, 0, 0]; this.t = 1; }
  /** The world is counted from another point now. */
  shift(x: number, z: number) { this.at = [this.at[0] + x, this.at[1], this.at[2] + z]; }
  /** `to` is the middle of the piece that is followed, `v` its speed. */
  update(m: Machine, to: V3, v: V3, dt: number): V3 {
    if (this.m && this.m !== m) { this.off = [0, 1, 2].map(i => this.at[i] + v[i] * dt - to[i]) as V3; this.t = 0; } this.m = m; this.t = Math.min(1, this.t + dt / Glide.LONG);
    const k = 1 - this.t * this.t * (3 - 2 * this.t); return this.at = add(to, mul(this.off, k));
  }
}
