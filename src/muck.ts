import type { Sim } from './sim.ts';

/** How loud it is when wheels and tracks churn soft ground. What is seen of it is thrown by kickup.ts. */
export class Muck {
  /** Returns how much churning there is to hear, from 0 to 1, and whether it is sand. `way` is 1 when driving forwards. */
  update(sim: Sim | null, way: number): { loud: number; sand: boolean } {
    let loud = 0, sand = false; if (!sim?.mire.near) return { loud, sand };
    const churn = (slip: number, speed: number, deep: number, isSand: boolean) => { const k = Math.min(1, (slip > 1.2 ? slip / 14 : 0) + Math.max(0, speed - 5) / 26) * Math.min(1, deep / 0.35); if (k <= 0) return; loud = Math.max(loud, k); sand = isSand; };
    for (const w of sim.wheels) { const s = sim.mire.state.get(w.part.uid); if (!s || s.z < 0.06 || !w.grounded || w.track) continue; const v = sim.bodies[w.body].linvel(); churn(w.slip, Math.hypot(v.x, v.z), s.z, s.sand); }
    for (const t of sim.treads.list) { if (t.sunk < 0.06 || t.load < 5) continue; const v = sim.bodies[t.frame].linvel(), low = t.stations.filter(q => q.sunk), s = low[way > 0 ? 0 : low.length - 1]; if (s?.sunk) churn(t.slip, Math.hypot(v.x, v.z), t.sunk, s.sunk.sand); }
    return { loud, sand };
  }
}
