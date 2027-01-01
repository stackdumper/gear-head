import type { Trial } from './ridge.ts';
import { RIDGE, TRIALS } from './ridge.ts';

/**
 * Trying an obstacle of Cogbreaker Ridge: the clock starts when the machine leaves the board, and stops on top. How it gets there is its own business.
 * All places are in the numbers of the ridge: along the road, away from it, and the height over its level.
 */
export type Spot = [u: number, v: number, y: number];
export type RidgeEvent = { kind: 'start' | 'left'; trial: number } | { kind: 'done'; trial: number; /** none if it never stood at the board */ time: number | null } | null;
/** The best so far of every kind, and which machine it was. `kg` and `hp` are the lightest and the weakest that made it. */
export interface RidgeRecord { time?: number; by?: string; kg?: number; kgBy?: string; hp?: number; hpBy?: string }
export type RidgeRecords = Record<string, RidgeRecord>;
/** How near the board a try begins, how far outside the ridge it ends, and how long something has to be on top. */
const SIDE = 12, BEHIND = 14, AHEAD = 5, LOST = 170, HOLD = 0.4;
const inGoal = ({ goal: g }: Trial, [u, v, y]: Spot) => u > g.u0 && u < g.u1 && v > g.v0 && v < g.v1 && y > g.h - 1 && y < g.h + 9;
const atStart = ({ start: s }: Trial, [u, v, y]: Spot) => { const a = (u - s.u) * s.du + (v - s.v) * s.dv, b = Math.abs((v - s.v) * s.du - (u - s.u) * s.dv); return a > -BEHIND && a < AHEAD && b < SIDE && y > s.h - 1 && y < s.h + 6; };
export class RidgeRun {
  /** which obstacle is being tried */ on: number | null = null; time = 0; /** the one that was tried last: that is where K goes */ last: number | null = null; private ready = false; private held = 0; private top: number | null = null;
  reset() { this.on = null; this.time = 0; this.ready = false; this.held = 0; this.top = null; }
  /** The machine was put at the board of this one. */
  begin(i: number) { this.reset(); this.on = this.last = i; this.ready = true; }
  /** Once a frame. `m`: the machine, or null far away from the ridge. `stone`: where that lies, and whether it has been moved. */
  update(dt: number, m: Spot | null, stone: Spot | null, moved = false): RidgeEvent {
    if (!m || Math.abs(m[0] - RIDGE.wide / 2) > RIDGE.wide / 2 + LOST || Math.abs(m[1] - RIDGE.deep / 2) > RIDGE.deep / 2 + LOST) { const was = this.on; this.reset(); return was === null ? null : { kind: 'left', trial: was }; }
    const i = TRIALS.findIndex(t => atStart(t, m));
    // Going back to fetch more rope while the stone is on its way does not turn the clock back.
    if (i >= 0 && !(this.on === i && TRIALS[i].load && moved)) { const fresh = this.on !== i; this.on = this.last = i; this.time = 0; this.ready = true; this.held = 0; this.top = null; if (fresh) return { kind: 'start', trial: i }; } else this.ready = false;
    if (this.on !== null && !this.ready) this.time += dt;
    const k = TRIALS.findIndex(t => { const at = t.load ? stone : m; return !!at && inGoal(t, at); }); if (k < 0) { this.held = 0; this.top = null; return null; }
    if (k === this.top) return null; this.held += dt; if (this.held < HOLD) return null; const time = this.on === k ? this.time - this.held : null; this.top = k; this.held = 0; if (this.on === k) this.on = null; this.last = k; return { kind: 'done', trial: k, time };
  }
}
/** What a try was worth. */
export interface Worth { first: boolean; /** seconds better than before, or null */ faster: number | null; light: boolean; gentle: boolean; /** records that were there before and are beaten */ lighter: boolean; weaker: boolean }
/** Writes down what is better than before. `hp` is null for a machine with rockets, whose power nobody can count. */
export function noteRidge(r: RidgeRecords, t: Trial, by: string, time: number | null, kg: number, hp: number | null): Worth {
  const had = r[t.id], q: RidgeRecord = { ...had }, w: Worth = { first: !had, faster: null, light: kg <= t.light && !(had?.kg! <= t.light), gentle: hp !== null && hp <= t.gentle && !(had?.hp! <= t.gentle), lighter: false, weaker: false };
  if (time !== null && !(q.time! <= time)) { if (q.time !== undefined) w.faster = q.time - time; q.time = time; q.by = by; }
  if (!(q.kg! <= kg)) { w.lighter = q.kg !== undefined; q.kg = kg; q.kgBy = by; } if (hp !== null && !(q.hp! <= hp)) { w.weaker = q.hp !== undefined; q.hp = hp; q.hpBy = by; } r[t.id] = q; return w;
}
export const medals = (t: Trial, r: RidgeRecord | undefined) => ({ done: !!r, light: !!r && r.kg! <= t.light, gentle: !!r && r.hp! <= t.gentle });
/** Only what looks like records, whatever was in the browser's drawer. */
export function tidyRidge(r: unknown): RidgeRecords {
  const out: RidgeRecords = {}; if (!r || typeof r !== 'object') return out;
  for (const t of TRIALS) { const q = (r as Record<string, unknown>)[t.id] as Record<string, unknown> | null | undefined; if (!q || typeof q !== 'object') continue; const n: Record<string, number | string> = {}; for (const [k, who] of [['time', 'by'], ['kg', 'kgBy'], ['hp', 'hpBy']]) { const x = q[k]; if (typeof x === 'number' && Number.isFinite(x) && x >= 0) { n[k] = x; n[who] = String(q[who] ?? ''); } } if (n.kg !== undefined) out[t.id] = n as RidgeRecord; }
  return out;
}
