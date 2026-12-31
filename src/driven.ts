import { defOf } from './build.ts';
import type { Drive } from './drivetrain.ts';
import { driving, oneWays } from './freewheel.ts';
import type { Sim } from './sim.ts';

/** Which wheels and propellers the engines turn, and whether anything still pulls: with all of them held still an engine must be held too. After a chain snaps, what is left behind a differential spins freely, and no push reaches the ground. */
export function driven(sim: Sim): { on: Set<number>; pulls: boolean } {
  const D = sim.drive!, ends = [...sim.wheels.map(w => ({ uid: w.part.uid, node: w.node })), ...sim.m!.parts.filter(p => defOf(p).prop).map(p => ({ uid: p.uid, node: sim.m!.shaft(p.uid, 0) }))], on = new Set<number>(); let pulls = false;
  const span: number[][] = [], left = (row: number[]) => { let r = [...row]; for (const s of span) { const k = r.reduce((t, x, i) => t + x * s[i], 0); r = r.map((x, i) => x - k * s[i]); } return r; }, size = (r: number[]) => Math.hypot(...r);
  for (const e of ends) { const r = left(D.N[e.node]), l = size(r); if (l > 1e-6) span.push(r.map(x => x / l)); }
  if (oneWays(sim.m!).length) return behind(sim, D, ends, on);
  for (const e of sim.engines) { if (e.part.channel !== 'drive') continue; const turns = D.effect(e.node); let any = false; for (const w of ends) if (Math.abs(turns[w.node]) > 1e-6) { on.add(w.uid); any = true; } if (any && size(left(D.N[e.node])) < 1e-4 * (1 + size(D.N[e.node]))) pulls = true; }
  return { on, pulls };
}
/** The same with freewheels in it: each engine by itself, through those that it can drive. */
function behind(sim: Sim, D: Drive, ends: { uid: number; node: number }[], on: Set<number>): { on: Set<number>; pulls: boolean } {
  let pulls = false; const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
  for (const e of sim.engines) {
    if (e.part.channel !== 'drive') continue; const T = driving(sim.m!, D, e.node), turns = T.effect(e.node), mine = ends.filter(w => Math.abs(turns[w.node]) > 1e-6); for (const w of mine) on.add(w.uid); if (!mine.length) continue;
    const span: number[][] = [], left = (row: number[]) => span.reduce((r, s) => { const k = dot(r, s); return r.map((x, i) => x - k * s[i]); }, row); for (const w of ends) { const r = left(T.N[w.node]), l = Math.hypot(...r); if (l > 1e-6) span.push(r.map(x => x / l)); }
    if (Math.hypot(...left(T.N[e.node])) < 1e-4 * (1 + Math.hypot(...T.N[e.node]))) pulls = true;
  }
  return { on, pulls };
}
export const drives = (sim: Sim) => driven(sim).pulls;
/** What that means for the driver, to put after what broke. */
export function lostDrive(was: ReturnType<typeof driven>, now: ReturnType<typeof driven>): string {
  return was.pulls && !now.pulls ? ', and the machine lost its drive' : now.on.size < was.on.size ? ', and some wheels are no longer driven' : '';
}
