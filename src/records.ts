import type { V3 } from './math.ts';
import { clockText } from './course.ts';
import { groundAt } from './world.ts';

/** Lap times belong to machines, so a changed gear shows up as seconds. */
export interface Best { time: number; /** where the machine was, every STEP seconds: x, height above the grass, z */ path: number[] }
export type Records = Record<string, Best>;
export const STEP = 0.25, KEPT = 16;
/** Times to beat, driven round the lane by a careful duck. */
export const PAR: [string, number][] = [['First Buggy', 78], ['First Motorbike', 54], ['Sunday Roadster', 43]];

/** Notes down where a lap went. */
export class Tracker {
  path: number[] = [];
  reset() { this.path = []; }
  add(time: number, p: V3) { while ((this.path.length / 3) * STEP <= time) this.path.push(...[p[0], Math.max(0, p[1] - groundAt(p[0], p[2])), p[2]].map(x => Math.round(x * 10) / 10)); }
}
/** Where the best lap was at this moment, or null once it is over the line. */
export function ghostAt(b: Best, time: number): { p: V3; yaw: number } | null {
  const n = b.path.length / 3, k = time / STEP, i = Math.floor(k), f = k - i; if (time > b.time || i + 1 >= n) return null;
  const at = (j: number, c: number) => b.path[Math.min(n - 1, Math.max(0, j)) * 3 + c], mix = (c: number) => at(i, c) + (at(i + 1, c) - at(i, c)) * f;
  const dx = at(i + 2, 0) - at(i - 1, 0), dz = at(i + 2, 2) - at(i - 1, 2);
  return { p: [mix(0), mix(1), mix(2)], yaw: Math.atan2(-dz, dx) };
}
/** Does the best lap go the same way round as this one? */
export const sameWay = (b: Best, dx: number, dz: number) => b.path.length > 12 && (b.path[9] - b.path[0]) * dx + (b.path[11] - b.path[2]) * dz > 0;

const secs = (t: number) => `${Math.abs(t).toFixed(1)} s`;
/** What to say about a lap, compared with what this machine and the others did before. */
export function verdict(all: Records, name: string, time: number): string {
  const mine = all[name]; if (mine) return time < mine.time ? `${secs(mine.time - time)} faster than before` : `Best with ${name}: ${clockText(mine.time)}`;
  const other = Object.entries(all).filter(([n]) => n !== name).sort((a, b) => a[1].time - b[1].time)[0];
  if (!other) return 'Now change a gear and see what it does to your time';
  return time < other[1].time ? `${secs(other[1].time - time)} faster than ${other[0]}` : `${secs(time - other[1].time)} behind ${other[0]}`;
}
/** Keep a lap if it is this machine's best; the slowest machine makes room when there are too many. */
export function enter(all: Records, name: string, time: number, path: number[]): boolean {
  if (all[name] && all[name].time <= time) return false;
  all[name] = { time: Math.round(time * 100) / 100, path }; const names = Object.keys(all);
  if (names.length > KEPT) delete all[names.filter(n => n !== name).sort((a, b) => all[b].time - all[a].time)[0]];
  return true;
}
/** Your machines and the times to beat, fastest first. */
export const board = (all: Records) => [...Object.entries(all).map(([name, b]) => ({ name, time: b.time, mine: true })), ...PAR.map(([name, time]) => ({ name, time, mine: false }))].sort((a, b) => a.time - b.time);
