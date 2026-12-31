import type { Machine } from './drivetrain.ts';
import { Drive } from './drivetrain.ts';
import { defOf } from './build.ts';
import type { Turning } from './direction.ts';
import { rated, reach } from './power.ts';
import { feed, powered } from './battery.ts';
import { driving, oneWays, reached, settle } from './freewheel.ts';
import { propeller } from './air.ts';
import { Spd } from './solver.ts';

/** What turned every shaft over the last few steps: added up by the simulation, read once a frame. */
export class Turned {
  steps = 0; was: number[] = []; now: number[] = [];
  /** turning force from outside on each shaft, all together, and without letting pushes and holds cancel */
  net: Float64Array; gross: Float64Array;
  /** differential locks that were still slipping: how hard each turned one side with the other */
  slips = new Map<number, number>();
  constructor(nodes: number) { this.net = new Float64Array(nodes); this.gross = new Float64Array(nodes); }
  add(node: number, t: number) { this.net[node] += t; this.gross[node] += Math.abs(t); }
  slip(uid: number, t: number) { this.slips.set(uid, (this.slips.get(uid) ?? 0) + t); }
  clear() { this.steps = 0; this.slips.clear(); this.net.fill(0); this.gross.fill(0); }
}

/**
 * How much turning force passes through every mesh, chain and shaft. The simulation never needs that, because gears are exact
 * there; it follows from what goes in, what comes out and how the shafts speed up. Where two pairs of gears do the same job
 * they share it.
 */
export class Flow {
  /** the ratios that count now: which constraint it is, and what it does to each shaft */
  rows: { i: number; terms: [number, number][] }[] = [];
  /** turning force that each of those passes on, by term */
  through: number[][] = [];
  /** turning force carried by each shaft */
  carried: Float64Array;
  private m: Machine; private solver: Spd | null = null; private N: unknown = null; private all: boolean;
  /** What passes through freewheels comes from the simulation, like any push from outside; with `all` it is worked out here too. */
  constructor(m: Machine, all = false) { this.m = m; this.all = all; this.carried = new Float64Array(m.nodes.length); }
  private fit(D: Drive) {
    this.N = D.N; this.rows = [];
    this.m.constraints.forEach((c, i) => {
      if (c.clutch !== undefined && (c.oneway && !this.all || !D.clutches.get(c.clutch))) return;
      const terms = c.terms.map(([n, k], t): [number, number] => [n, c.gearbox && t === 1 ? -c.gearbox.ratio(D.gears.get(c.gearbox.part) ?? 1) : k]), big = Math.max(...terms.map(t => Math.abs(t[1]))) || 1;
      this.rows.push({ i, terms: terms.map(([n, k]) => [n, k / big]) });
    });
    const n = this.rows.length, A = new Float64Array(n * n);
    for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) { let s = 0; for (const [a, x] of this.rows[i].terms) for (const [b, y] of this.rows[j].terms) if (a === b) s += x * y; A[i * n + j] = i === j ? s + 1e-7 : s; }
    this.solver = n ? new Spd(A, n) : null;
  }
  /** What a clutch passes on to its second shaft. */
  torque(clutch: number) { const i = this.rows.findIndex(r => this.m.constraints[r.i].clutch === clutch); return this.through[i]?.[1] ?? 0; }
  read(t: Turned, D: Drive, H: number) {
    if (this.N !== D.N) this.fit(D); if (!t.steps) return;
    const { nodes } = this.m, need = nodes.map((n, i) => (n.inertia * (t.now[i] - t.was[i])) / (H * t.steps) - t.net[i] / t.steps), b = new Float64Array(this.rows.map(r => r.terms.reduce((s, [n, k]) => s + need[n] * k, 0)));
    this.solver?.solve(b);
    this.through = this.rows.map((r, i) => r.terms.map(([, k]) => b[i] * k));
    this.carried = t.gross.map((g, i) => g / t.steps + Math.abs((nodes[i].inertia * (t.now[i] - t.was[i])) / (H * t.steps)));
    this.rows.forEach((r, i) => r.terms.forEach(([n], k) => { this.carried[n] += Math.abs(this.through[i][k]); }));
    for (let i = 0; i < this.carried.length; i++) this.carried[i] /= 2; // what comes in goes out again
  }
}

/** What every shaft can do with the engines flat out and nothing touching the ground: how fast it gets, and how hard it would pull if something held it. */
export function flatOut(m: Machine, D: Drive, all: Turning[]): { speed: number; pull: number }[] {
  const engines = powered(m, all);
  const test = D.copy(), out = settle(m, test, engines, T => spinUp(m, T, engines)); if (!oneWays(m).length) return out.shafts;
  // Held still, a shaft only feels the engines that can drive it.
  const J = driving(m, test), torque = engines.map(e => rated(e).torque * e.sign); return out.shafts.map(({ speed }, n) => { const r = J.respond(n), k = J.N[n].reduce((s, x, i) => s + x * r[i], 0); if (k < 1e-9) return { speed, pull: 0 }; const by = reached(m, test.gears, n, -1); return { speed, pull: Math.abs(engines.reduce((s, e, i) => s + (by.has(e.node) ? torque[i] * J.N[e.node].reduce((a, x, j) => a + x * r[j], 0) : 0), 0) / k) }; });
}
function spinUp(m: Machine, test: Drive, engines: Turning[]): { shafts: { speed: number; pull: number }[]; push: number[] } {
  const { N, Minv, dof } = test, on = m.nodes.map(() => 0); if (!dof || !engines.length) return { shafts: m.nodes.map(() => ({ speed: 0, pull: 0 })), push: on };
  const H = 1 / 30, q = new Array<number>(dof).fill(0), dir = engines.map(e => e.sign);
  const row = (n: number) => { const W = Minv.map(r => r.reduce((s, x, i) => s + x * N[n][i], 0)); return { n, W, k: N[n].reduce((s, x, i) => s + x * W[i], 0) }; }, speed = (n: number) => N[n].reduce((s, x, i) => s + x * q[i], 0);
  const runs = engines.map(e => row(e.node)), rubs = m.nodes.map((_, n) => row(n)), fans = m.parts.filter(p => defOf(p).prop && !m.nodes[m.shaft(p.uid, 0)].loose).map(p => ({ part: p, node: m.shaft(p.uid, 0) }));
  const push = (r: { W: number[] }, l: number) => { for (let i = 0; i < dof; i++) q[i] += r.W[i] * l; };
  for (let t = 0; t < 1500; t++) {
    const before = q.slice(), fed = feed(m, engines, engines.map((e, i) => speed(e.node) * dir[i])); on.fill(0);
    engines.forEach((e, i) => { // implicit: the pull it will have once it has sped up
      const r = runs[i]; if (r.k < 1e-9) return; const p = fed?.[i] ?? rated(e), w = speed(e.node) * dir[i], slope = p.torque / (p.speed * p.fade), g = 1 / (H * slope), l = Math.max(-p.torque * H, Math.min(reach(p, Math.max(0, w)) * H, (p.speed - w) / (r.k + g))); push(r, l * dir[i]); on[e.node] += (l * dir[i]) / H;
    });
    rubs.forEach(r => { if (r.k < 1e-9) return; const most = (0.35 + fans.reduce((s, f) => s + (f.node === r.n ? propeller(defOf(f.part).prop!, f.part.tune, speed(r.n), 0).stiff * Math.abs(speed(r.n)) : 0), 0)) * H, l = -Math.max(-most, Math.min(most, speed(r.n) / r.k)); push(r, l); on[r.n] += l / H; });
    if (t > 30 && q.every((x, i) => Math.abs(x - before[i]) < 1e-5 * (1 + Math.abs(x)))) break;
  }
  test.q = q; return { push: on, shafts: m.nodes.map((_, n) => { const r = rubs[n]; if (r.k < 1e-9) return { speed: 0, pull: 0 }; const t = engines.reduce((s, e, i) => s + rated(e).torque * dir[i] * N[e.node].reduce((a, x, k) => a + x * r.W[k], 0), 0); return { speed: Math.abs(speed(n)), pull: Math.abs(t / r.k) }; }) };
}
