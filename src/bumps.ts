import type { V3 } from './math.ts';
import type { Sim } from './sim.ts';
import { GRAVITY } from './sim.ts';

export type BumpKind = 'wood' | 'pin' | 'ball' | 'frame';
export interface Bump { kind: BumpKind; force: number; at: V3 }
type Seen = { p: V3; v: V3 } | null;
/** Listens for things knocking together: whatever changes speed faster than gravity could has hit something. */
export class Bumps {
  private last: Seen[] = []; private body: Seen = null; private air = 0; private fall = 0;
  reset() { this.last = []; this.body = null; this.air = this.fall = 0; }
  update(dt: number, sim: Sim): Bump[] {
    const out: Bump[] = [], held = new Set(sim.grip.holds.map(h => h.prop));
    const jolt = (a: Seen, p: V3, v: V3) => (a && Math.hypot(p[0] - a.p[0], p[1] - a.p[1], p[2] - a.p[2]) < 3 ? Math.hypot(v[0] - a.v[0], v[1] - a.v[1], v[2] - a.v[2]) : 0); // a longer way is a teleport
    sim.props.forEach(({ def, body }, i) => {
      if (!body) return; if (body.isSleeping()) { this.last[i] = { p: [body.translation().x, body.translation().y, body.translation().z], v: [0, 0, 0] }; return; }
      const t = body.translation(), w = body.linvel(), p: V3 = [t.x, t.y, t.z], v: V3 = [w.x, w.y, w.z], force = jolt(this.last[i] ?? null, p, v) - GRAVITY * dt; this.last[i] = { p, v };
      if (force > 0.9 && !held.has(i)) out.push({ kind: def.kind === 'pin' ? 'pin' : def.kind === 'ball' ? 'ball' : 'wood', force, at: p });
    });
    const b = sim.m && sim.bodies[sim.m.main]; if (!b) return out;
    const t = b.translation(), w = b.linvel(), p: V3 = [t.x, t.y, t.z], v: V3 = [w.x, w.y, w.z], force = jolt(this.body, p, v), down = sim.wheels.some(q => q.grounded); this.body = { p, v };
    if (force > 2.5) out.push({ kind: 'frame', force, at: p });
    else if (down && this.air > 0.3 && this.fall > 1.5) out.push({ kind: 'frame', force: this.fall, at: p });
    if (down) this.air = this.fall = 0; else { this.air += dt; this.fall = Math.max(0, -v[1]); }
    return out;
  }
}
