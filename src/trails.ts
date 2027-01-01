import type { Gate } from './park.ts';
import { HOLLOW, LANE, TRAILS, gatesOf, inHollow, lineOf, sideOf } from './park.ts';

/** Driving a trail: through the arch, past every mark in turn, to the other arch. Setting the machine upright on the way is fine; the clock runs on. */
/** This far above the ground a machine only passes over, and the slips about what is down there stay away. */
export const passesOver = (up: number) => up > 45;
export type TrailEvent = { kind: 'start' | 'mark' | 'left'; trail: number } | { kind: 'missed'; trail: number; mark: number } | { kind: 'done'; trail: number; time: number } | null;
export interface TrailRecord { time: number; by: string }
export type TrailRecords = Record<string, TrailRecord>;
/** How far off the marked way ends the run, and how far short of a mark still counts as going past it. */
const LOST = 75, REACH = 7;
export class TrailRun {
  /** which trail is being driven */ on: number | null = null; time = 0; /** the mark to pass next */ next = 0; private was: [number, number] | null = null; private gates = TRAILS.map((_, i) => gatesOf(i)); private told = -1;
  /** How many marks there are, without the start: the last is the finish. */
  get many() { return this.on === null ? 0 : this.gates[this.on].length - 1; }
  /** Where to go now, in the hollow's own numbers. */
  get goal(): Gate | null { return this.on === null ? null : this.gates[this.on][this.next]; }
  start(i: number) { return this.gates[i][0]; }
  reset() { this.on = null; this.was = null; this.time = 0; this.next = 0; this.told = -1; }
  /** `x`, `z`: where the machine is, in the world's own numbers. */
  update(dt: number, x: number, z: number): TrailEvent {
    const u = x - HOLLOW.x, v = z * sideOf(), was = this.was; this.was = [u, v]; if (this.on !== null) this.time += dt; if (!was || !inHollow(x, z) && this.on === null) return null;
    const jump = Math.hypot(u - was[0], v - was[1]) > 6, past = (g: Gate) => { const a = (was[0] - g.u) * g.du + (was[1] - g.v) * g.dv, b = (u - g.u) * g.du + (v - g.v) * g.dv, c = Math.abs((v - g.v) * g.du - (u - g.u) * g.dv); return c < LANE + 2 && (a <= 0 && b > 0 || jump && b > 0 && b < REACH); };
    for (let i = 0; i < TRAILS.length; i++) if (!jump && past(this.gates[i][0]) && !(this.on === i && this.next === 1 && this.time < 2)) { this.on = i; this.time = 0; this.next = 1; this.told = -1; return { kind: 'start', trail: i }; }
    if (this.on === null) return null; const trail = this.on, g = this.gates[trail];
    if (past(g[this.next])) { if (this.next === g.length - 1) { const { time } = this; this.on = null; return { kind: 'done', trail, time }; } this.next++; return { kind: 'mark', trail }; }
    for (let k = this.next + 1; k < g.length; k++) if (past(g[k]) && this.told !== this.next) { this.told = this.next; return { kind: 'missed', trail, mark: this.next }; }
    const L = lineOf(trail); let off = 1e9; for (let p = 0; p < L.u.length; p += 4) off = Math.min(off, Math.hypot(L.u[p] - u, L.v[p] - v)); if (off > LOST) { this.on = null; return { kind: 'left', trail }; }
    return null;
  }
}
/** Writes down a time if it is the best so far. Says whether it was. */
export function noteTrail(r: TrailRecords, id: string, by: string, time: number): boolean { if (r[id] && r[id].time <= time) return false; r[id] = { time, by }; return true; }
/** Only what looks like records, whatever was in the browser's drawer. */
export const tidyTrails = (r: unknown): TrailRecords => Object.fromEntries(Object.entries(r && typeof r === 'object' ? r as TrailRecords : {}).filter(([k, v]) => TRAILS.some(t => t.id === k) && v && Number.isFinite(v.time)).map(([k, v]) => [k, { time: v.time, by: String(v.by ?? '') }]));
