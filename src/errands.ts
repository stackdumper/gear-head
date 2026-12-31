import type { V3 } from './math.ts';
import type { Sim } from './sim.ts';
import type { Job } from './world.ts';
import { JOBS, PROPS, frame, groundAt } from './world.ts';

/** The order errands are offered in, gentlest first, so the car that brought the picnic can go on helping. Saves know errands by id and JOBS keeps its order, so this is free to change. */
export const OFFER: number[] = ['picnic', 'seeds', 'market', 'birdhouse', 'bench', 'millstone', 'lantern'].map(id => JOBS.findIndex(j => j.id === id));

/** What the player should do next, and where. `place` counts in the order of offering, from 1. */
export interface Goal { job: Job; index: number; place: number; stage: 'collect' | 'bring' | 'letgo'; at: V3; away: boolean }
/** Cargo left lying outside the meadow goes back to where it started, once the machine is this far from it. */
const LEFT = 60;
export type News = { kind: 'delivered' | 'returned' | 'picked'; index: number };

/** Keeps track of errands. No timers and no failing: cargo that gets lost simply goes back to where it started. */
export class Errands {
  done: Set<string>;
  current = 0;
  private rest: number[] = JOBS.map(() => 0);
  private held = -1;
  constructor(saved: unknown = []) {
    this.done = new Set(Array.isArray(saved) ? JOBS.map(j => j.id).filter(id => saved.includes(id)) : []);
    this.current = OFFER.find(i => !this.done.has(JOBS[i].id)) ?? 0;
  }
  get finished() { return this.done.size === JOBS.length; }

  /** A new outing: finished deliveries stand where they were brought, everything else is waiting to be collected. */
  begin(sim: Sim) {
    this.rest = JOBS.map(() => 0); this.held = -1;
    for (const j of JOBS) if (this.done.has(j.id)) this.settle(sim, j);
  }
  private settle(sim: Sim, j: Job) { sim.moveProp(j.prop, [j.to[0], j.to[1] + j.size[1] + 0.02, j.to[2]]); }
  restart(sim: Sim) { this.done.clear(); this.current = 0; for (let i = 0; i < JOBS.length; i++) this.sendHome(sim, i); }
  sendHome(sim: Sim, i: number) { this.rest[i] = 0; sim.moveProp(JOBS[i].prop, PROPS[JOBS[i].prop].pos); }
  /** Look at another errand that still needs doing. */
  next() {
    for (let k = 1; k <= JOBS.length; k++) { const i = OFFER[(OFFER.indexOf(this.current) + k) % OFFER.length]; if (!this.done.has(JOBS[i].id)) { this.current = i; return; } }
  }

  where(sim: Sim, i: number): V3 { const t = sim.props[JOBS[i].prop].body!.translation(); return [t.x, t.y, t.z]; }
  /** Is the cargo above (or on) the spot it should go to? */
  over(sim: Sim, i: number) { const p = this.where(sim, i), j = JOBS[i]; return Math.hypot(p[0] - j.to[0], p[2] - j.to[2]) < j.r && p[1] > j.to[1] && (!j.roof || p[1] < j.to[1] + j.roof); }

  goal(sim: Sim): Goal | null {
    if (this.finished) return null;
    const index = this.current, job = JOBS[index], p = this.where(sim, index), start = PROPS[job.prop].pos, held = sim.grip.holding(job.prop);
    return { job, index, place: OFFER.indexOf(index) + 1, stage: !held ? 'collect' : this.over(sim, index) ? 'letgo' : 'bring', at: held ? job.to : p, away: held || Math.hypot(p[0] - start[0], p[2] - start[2]) > 3 };
  }

  update(dt: number, sim: Sim): News[] {
    const news: News[] = [];
    let held = -1; const m = sim.m && sim.pose(sim.m.main).p, left = (p: V3) => !m || Math.hypot(p[0] - m[0], p[2] - m[2]) > LEFT;
    JOBS.forEach((j, index) => {
      if (sim.grip.holding(j.prop)) { held = index; this.rest[index] = 0; if (!this.done.has(j.id)) this.current = index; return; }
      const b = sim.props[j.prop].body!, p = this.where(sim, index), v = b.linvel();
      if ((frame.x || frame.z) && Math.hypot(p[0], p[2]) < 1500) return; // the machine is very far out, and this still stands in the meadow
      if (Math.hypot(p[0], p[2]) > 143 && left(p) || p[1] < groundAt(p[0], p[2]) - 1.5) {
        if (this.done.has(j.id)) { this.settle(sim, j); return; }
        this.sendHome(sim, index); news.push({ kind: 'returned', index }); return; }
      if (this.done.has(j.id)) return;
      // On its mat or landing, and lying still. Mats lie on a slope, so allow for that.
      const settled = this.over(sim, index) && p[1] < j.to[1] + 2.6 && Math.hypot(v.x, v.y, v.z) < 0.4;
      this.rest[index] = settled ? this.rest[index] + dt : 0;
      if (this.rest[index] > 0.6) { this.done.add(j.id); news.push({ kind: 'delivered', index }); if (this.current === index) this.next(); }
    });
    if (held >= 0 && held !== this.held) news.push({ kind: 'picked', index: held });
    this.held = held;
    return news;
  }
}
