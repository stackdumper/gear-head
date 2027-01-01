import { add, cross, mul, qrot, sub } from './math.ts';
import type { V3 } from './math.ts';
import { carries } from './faces.ts';
import type { Sim } from './sim.ts';

/**
 * A crane that stands on its frame instead of on wheels is held up by the physics engine, and that also hands the weight on through the joints without saying so.
 * For slewing rings and rack guides the push is worked out here from what the piece on top gets: whatever keeps it up, when nothing touches it, comes through the joint.
 */
export class Carried {
  private list: { i: number; over: number[]; touched: boolean }[] = [];
  fit(sim: Sim) {
    const m = sim.m!, ties = [...m.joints, ...m.shocks, ...m.links];
    this.list = sim.joints.flatMap(({ j }, i) => {
      if (!carries(j.part)) return []; const over = [j.b];
      for (const b of over) for (const t of ties) if (t !== j) for (const [x, y] of [[t.a, t.b], [t.b, t.a]]) if (x === b && !over.includes(y)) over.push(y);
      return over.includes(j.a) ? [] : [{ i, over, touched: true }];
    });
  }
  /** Adds its part to the push and twist that every joint gave lately. */
  add(sim: Sim, felt: [V3, V3][], every: number, look: boolean) {
    for (const c of this.list) {
      if (look) c.touched = c.over.some(b => this.touches(sim, b)); if (c.touched) continue;
      const js = sim.joints[c.i], a = sim.pose(js.j.a), at = add(a.p, qrot(a.q, js.anchor)), f = felt[c.i];
      for (const b of c.over) { const w = sim.bodies[b].worldCom(), push = mul(sim.hit[b] ?? [0, 0, 0], 1 / every); f[0] = add(f[0], push); f[1] = add(f[1], cross(sub([w.x, w.y, w.z], at), push)); }
    }
  }
  private touches(sim: Sim, body: number): boolean {
    const b = sim.bodies[body]; let is = false;
    for (let i = 0; i < b.numColliders() && !is; i++) { const c = b.collider(i); sim.world.contactPairsWith(c, o => sim.world.contactPair(c, o, man => { is ||= man.numSolverContacts() > 0; })); }
    return is;
  }
}
