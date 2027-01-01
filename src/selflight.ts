import type { Part } from './build.ts';
import { dirOf } from './build.ts';
import type { Machine } from './drivetrain.ts';
import { dot } from './math.ts';
import { isBooster, isMotor, isNozzle } from './rocketparts.ts';
import type { Rockets, Touch } from './rockets.ts';
import { joined, plumbing, touching } from './rockets.ts';
import type { Input, Sim } from './sim.ts';

/** When a nozzle lights: on its key, or by itself so many seconds after all that burns below it is empty. */
export const LIGHTS_UP = ['On its key', 'By itself, at once', '½ s later', '1 s later', '2 s later'], AFTER = [0, 0, 0.5, 1, 2];
export const selfLit = (p: Part) => isNozzle(p.id) && !!p.auto;

/** What a nozzle that lights by itself waits for: every motor of the stages below it, or beside it when nothing is below; and the Releases in between, which let go first. */
export function beneath(p: Part, parts: Part[], list: Touch[], g: Map<number, number>): { below: Part[]; clips: Part[]; /** they are under it, and not only at its sides */ under: boolean } {
  const of = (q: Part) => g.get(q.uid)!, own = of(p), motors = parts.filter(q => isMotor(q.id)), next = new Map<number, Set<number>>();
  for (const t of list) { const a = of(t.a), b = of(t.b); if (a === undefined || b === undefined || a === b) continue; for (const [x, y] of [[a, b], [b, a]]) { const s = next.get(x); if (s) s.add(y); else next.set(x, new Set([y])); } }
  /** the pieces a motor stands on, also through a Release */
  const seats = (o: Part) => { const s = new Set<number>(); for (const t of list) if (t.a === o && t.mouth) { s.add(of(t.b)); if (t.b.id === 'release') for (const u of list) if (u.a === t.b && u.b !== o) s.add(of(u.b)); } s.delete(of(o)); return s; };
  const stands = new Map(motors.map(o => [o, seats(o)])), up = (from: number, to: number) => motors.some(o => of(o) === to && stands.get(o)!.has(from)), drives = (k: number) => motors.some(o => of(o) === k);
  const seen = new Set<number>([...stands.get(p)!]); let below: Part[]; const under = seen.size > 0;
  if (seen.size) { const todo = [...seen]; for (const k of todo) for (const n of next.get(k) ?? []) if (n !== own && !seen.has(n) && !up(k, n)) { seen.add(n); todo.push(n); } below = motors.filter(o => seen.has(of(o))); }
  else { // it stands on nothing: what burns at its sides then, for a rocket whose middle waits for its boosters
    for (const n of next.get(own) ?? []) { if (up(own, n)) continue; if (drives(n)) seen.add(n); else for (const k of next.get(n) ?? []) if (k !== own && drives(k) && !up(n, k)) { seen.add(n); seen.add(k); } }
    below = motors.filter(o => o !== p && dot(dirOf(o), dirOf(p)) > 0.9 && (seen.has(of(o)) || of(o) === own && isBooster(o.id)));
  }
  const clips = below.length ? parts.filter(r => r.id === 'release' && list.some(t => { if (t.a !== r || t.open) return false; const a = of(r), b = of(t.b); return b === own && seen.has(a) || a === own && seen.has(b) || seen.has(a) && seen.has(b) && list.some(u => u.a === p && u.mouth && u.b === r); })) : []; return { below, clips, under };
}
/** Whether a new nozzle stands on a stage that burns before it: then it lights by itself, as on a solid booster. */
export function standsOnStage(parts: Part[], p: Part) { const all = [...parts, p], list = touching(all), { below, under } = beneath(p, all, list, plumbing(all, list)); return under && below.length > 0; }

interface Wait { below: Part[]; clips: number[]; /** something below has burnt */ ran: boolean; /** seconds to go, once all is empty */ left: number | null; /** it has been lit, by itself or on its key */ open: boolean; /** the driver has taken over a throttle on W */ own: boolean }
/** Nozzles that light by themselves. */
export class SelfLight {
  waits = new Map<number, Wait>(); private m: Machine | null = null; private hangs = new Map<number, Set<number>>(); private sim: Sim;
  constructor(sim: Sim) { this.sim = sim; }
  private together(m: Machine, a: Part, b: Part) { const i = m.bodyOf.get(a.uid)!, j = m.bodyOf.get(b.uid)!; if (i === j) return true; if (this.m !== m) { this.m = m; this.hangs.clear(); } let s = this.hangs.get(i); if (!s) this.hangs.set(i, s = joined(m, i)); return s.has(j); }
  /** Before a step. */
  tick(r: Rockets, H: number) {
    const { sim } = this, m = sim.m!; let list: Touch[] | null = null, g: Map<number, number>;
    for (const { part: p } of r.motors) {
      if (!selfLit(p)) continue; let w = this.waits.get(p.uid); if (!w) { if (!list) { list = touching(m.parts, sim.cuts); g = plumbing(m.parts, list); } const { below, clips } = beneath(p, m.parts, list, g!); this.waits.set(p.uid, w = { below, clips: clips.map(c => c.uid), ran: false, left: null, open: false, own: false }); }
      if (w.open || !w.below.length) continue; w.ran ||= w.below.some(o => r.level.get(o.uid)! > 0); if (!w.ran) continue;
      if (w.left === null) { if (w.below.some(o => !r.gone.has(o.uid) && r.left(o) > 0 && this.together(m, p, o))) continue; w.left = AFTER[p.auto!] ?? 0; sim.releases.free(w.clips); }
      if (w.clips.some(u => sim.releases.waits.has(u))) continue; if (w.left > 1e-6) { w.left -= H; continue; } w.open = true; const c = p.channel; if (c === 'a' || c === 'b' || c === 'c') r.lever[c] = 1;
    }
  }
  /** Where its throttle is, when `key` is what its own key asks for. That key lights it early too, unless it is the key of something below. */
  asked(p: Part, key: number, input: Input) {
    const w = this.waits.get(p.uid); if (!w?.below.length) return key; if (!w.open) { if (p.channel === 'on' || w.below.some(o => o.channel === p.channel)) return 0; if (key > 0.004) w.open = w.own = true; return key; }
    if (p.channel !== 'drive') return key; if (input.drive < 0) w.own = true; return w.own ? key : 1;
  }
}
