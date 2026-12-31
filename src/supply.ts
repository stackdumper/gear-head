import type { Part } from './build.ts';
import { defOf } from './build.ts';
import type { Machine } from './drivetrain.ts';

/**
 * Electric power there is against power wanted: nothing but two lists and one sum. Sources give, users want, and those in the same
 * group share. What a source is and what a user does with its share is decided elsewhere; see battery.ts.
 */
export interface Source { part: Part; group: number; /** the most power it can give */ gives: number }
export interface User { part: Part; group: number }
export interface Grid { sources: Source[]; users: User[]; /** which group a part belongs to */ groupOf: (p: Part) => number }

/** Everything that hangs together, by shafts, joints, links or shock absorbers, is one group. */
function groups(m: Machine): number[] {
  const g = m.bodies.map((_, i) => i); for (const s of [...m.joints, ...m.shocks, ...m.links]) { const a = g[s.a], b = g[s.b]; g.forEach((x, i) => { if (x === b) g[i] = a; }); } return g;
}
const known = new WeakMap<Machine, Grid | null>();
/** The sources and users of a machine; null when nothing on it uses electric power from outside itself. Something that breaks off makes another machine, so it counts no longer. */
export function gridOf(m: Machine): Grid | null {
  let g = known.get(m); if (g !== undefined) return g; const users = m.parts.filter(p => defOf(p).engine?.packs); g = null;
  if (users.length) { const all = groups(m), groupOf = (p: Part) => all[m.bodyOf.get(p.uid)!]; g = { groupOf, users: users.map(part => ({ part, group: groupOf(part) })), sources: m.parts.filter(p => defOf(p).supply).map(part => ({ part, group: groupOf(part), gives: defOf(part).supply! })) }; }
  known.set(m, g); return g;
}
export const given = (g: Grid, group: number) => g.sources.reduce((s, x) => (x.group === group ? s + x.gives : s), 0);
/** The part of what it asks for that each user gets, from 0 to 1. `asks` go with `users`. */
export function shares(g: Grid, asks: number[]): number[] {
  const want = new Map<number, number>(); g.users.forEach((u, i) => want.set(u.group, (want.get(u.group) ?? 0) + asks[i]));
  const part = new Map([...want].map(([k, w]) => [k, w > 0 ? Math.min(1, given(g, k) / w) : 1])); return g.users.map(u => part.get(u.group)!);
}
