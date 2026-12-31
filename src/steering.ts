import type { V3 } from './math.ts';
import { add, axisOf, cross, dot, norm, signOf, sub } from './math.ts';
import type { Machine } from './drivetrain.ts';
import { cells, defOf } from './build.ts';
import { Spd } from './solver.ts';

/**
 * Which way is left? A servo only knows how to turn; what that does to the car depends on what the player
 * built around it. So nudge each servo a little on paper, work out how every piece would move (through any
 * hinges and tie rods), and see which wheels swing round and whether they sit ahead of the others.
 */
export interface Sense { /** servo turn, about its positive grid axis, that answers the first key of its pair */ sign: 1 | -1; /** wheels it swings round */ wheels: Set<number> }

export function steeringSense(m: Machine, forward: V3): Map<number, Sense> {
  const out = new Map<number, Sense>(), servos = m.joints.filter(j => j.kind === 'servo');
  if (!servos.length) return out;
  const size = 6 * m.bodies.length, along = (p: V3) => dot(p, forward);
  const rows: { at: [number, number][]; servo: number }[] = [];
  /** speed of body b's point less that of body a's, along d; or their relative turning about d */
  const point = (a: number, b: number, at: V3, d: V3, w: number) => { const c = cross(at, d), r: [number, number][] = []; for (let i = 0; i < 3; i++) r.push([a * 6 + i, -d[i] * w], [a * 6 + 3 + i, -c[i] * w], [b * 6 + i, d[i] * w], [b * 6 + 3 + i, c[i] * w]); rows.push({ at: r, servo: -1 }); };
  const twist = (a: number, b: number, d: V3, w: number, servo = -1) => { const r: [number, number][] = []; for (let i = 0; i < 3; i++) r.push([a * 6 + 3 + i, -d[i] * w], [b * 6 + 3 + i, d[i] * w]); rows.push({ at: r, servo }); };
  const unit = (i: number): V3 => { const v: V3 = [0, 0, 0]; v[i] = 1; return v; };
  for (const j of m.joints) for (let i = 0; i < 3; i++) {
    const main = i === axisOf(j.about);
    point(j.a, j.b, j.part.pos, unit(i), j.kind === 'slide' && main ? 0.05 : 1);
    // Free joints are given a trace of friction, so that nothing moves unless it has to.
    twist(j.a, j.b, unit(i), !main || j.kind === 'slide' || j.kind === 'servo' ? 1 : j.kind === 'turn' ? 0.03 : 0.003, main && j.kind === 'servo' ? j.part.uid : -1);
  }
  for (const l of m.links) {
    point(l.a, l.b, l.part.pos, norm(l.part.to!), 1); if (!l.pin) continue;
    point(l.a, l.b, add(l.part.pos, l.part.to!), l.pin, 1); for (let i = 0; i < 3; i++) if (!l.pin[i]) twist(l.a, l.b, unit(i), 1);
  }
  for (const s of m.shocks) point(s.a, s.b, s.part.pos, s.part.to!, 0.01);
  const A = new Float64Array(size * size);
  for (const r of rows) for (const [i, x] of r.at) for (const [k, y] of r.at) A[i * size + k] += x * y;
  for (let i = 0; i < size; i++) A[i * size + i] += i >= m.main * 6 && i < m.main * 6 + 6 ? 1e6 : 1e-8; // the main piece stands still
  const solver = new Spd(A, size), wheels = m.parts.filter(p => defOf(p).wheel);
  for (const j of servos) {
    const x = new Float64Array(size);
    for (const r of rows) if (r.servo === j.part.uid) for (const [i, k] of r.at) x[i] += k;
    solver.solve(x);
    const yaw = (uid: number) => x[m.bodyOf.get(uid)! * 6 + 4], turned = wheels.filter(w => Math.abs(yaw(w.uid)) > 0.08), still = wheels.filter(w => !turned.includes(w));
    let push: number;
    if (turned.length) {
      const all = m.bodies[m.main], mid = still.length ? still.reduce((s, w) => s + along(w.pos), 0) / still.length : all.reduce((s, p) => s + along(p.pos), 0) / all.length;
      push = turned.reduce((s, w) => s + yaw(w.uid) * (along(w.pos) - mid), 0);
      if (Math.abs(push) < 0.3) push = turned.reduce((s, w) => s + yaw(w.uid), 0);
    } else if (axisOf(j.about) === 1) push = 1; // not a wheel: the first key turns it left...
    else { const cs = m.bodies[j.b].flatMap(cells), c = cs.reduce(add, [0, 0, 0] as V3); push = cross(j.about, sub(c, [0, 1, 2].map(i => j.part.pos[i] * cs.length) as V3))[1] || signOf(j.dir); } // ...or lifts it
    out.set(j.part.uid, { sign: push < 0 ? -1 : 1, wheels: new Set(turned.map(w => w.uid)) });
  }
  return out;
}
