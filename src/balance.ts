import type { Part, PartSpec } from './build.ts';
import { cells, defOf, midOf } from './build.ts';
import type { V3 } from './math.ts';
import { isTrack, trackMass } from './track.ts';
import { bulk, middleOf } from './body.ts';

/** Chains and shock absorbers weigh nothing in the simulation either. */
export const massOf = (p: PartSpec) => p.id === 'chain' || p.id === 'shock' ? 0 : defOf(p).mass * bulk(p);
export interface Foot { x: number; z: number; load: number; uid?: number }
export interface Balance { mass: number; lift: number; at: V3; feet: Foot[]; /** which way it falls over, as a direction on the ground */ falls: [number, number] | null }

/** Shares the weight among the wheels as if each stood on the same spring. Wheels that would have to pull carry nothing. */
export function share(mass: number, x: number, z: number, feet: { x: number; z: number }[]): { loads: number[]; falls: [number, number] | null } {
  let on = feet.map((_, i) => i); const loads = feet.map(() => 0);
  for (let round = 0; round < 8 && on.length; round++) {
    // load = a + b dx + c dz, seen from the balance point: the loads add up to the weight, and do not tip it either way.
    const s = [0, 0, 0, 0, 0, 0]; for (const i of on) { const u = feet[i].x - x, v = feet[i].z - z; s[0]++; s[1] += u; s[2] += v; s[3] += u * u; s[4] += u * v; s[5] += v * v; }
    const e = 1e-6, A = [[s[0], s[1], s[2]], [s[1], s[3] + e, s[4]], [s[2], s[4], s[5] + e]], det = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]), d = det(A) || 1e-12;
    const [a, b, c] = [0, 1, 2].map(k => det(A.map((r, i) => r.map((v, j) => (j === k ? (i ? 0 : mass) : v)))) / d);
    loads.fill(0); for (const i of on) loads[i] = a + b * (feet[i].x - x) + c * (feet[i].z - z);
    const worst = on.reduce((w, i) => (loads[i] < loads[w] ? i : w), on[0]); if (loads[worst] > -1e-6 * mass) break;
    on = on.filter(i => i !== worst);
  }
  // Whatever still tips it is a balance point outside the wheels.
  const sum = loads.reduce((s, l) => s + l, 0) || 1, u = loads.reduce((s, l, i) => s + l * (feet[i].x - x), 0) / sum, v = loads.reduce((s, l, i) => s + l * (feet[i].z - z), 0) / sum, off = Math.hypot(u, v);
  return { loads, falls: feet.length && off > 0.12 ? [-u / off, -v / off] : null };
}
/** Weight, balance point and what each wheel carries, for a machine standing on the bench. */
export function balance(parts: Part[], loose: (p: Part) => boolean = () => false): Balance {
  let mass = 0, lift = 0; const at: V3 = [0, 0, 0];
  for (const p of parts) { const m = isTrack(p) ? trackMass(p, parts) : massOf(p), cs = defOf(p).shape ? [middleOf(p)] : cells(p); mass += m; lift += defOf(p).lift ?? 0; for (const c of cs) for (let i = 0; i < 3; i++) at[i] += (m * (c[i] + (i === 1 ? 0.5 : 0))) / cs.length; }
  if (mass) for (let i = 0; i < 3; i++) at[i] /= mass;
  const wheels = parts.filter(p => defOf(p).wheel && !loose(p)), low = Math.min(...wheels.map(p => p.pos[1] - defOf(p).wheel!.r)), on = (list: Part[]) => { const f = list.map(p => { const c = midOf(p); return { x: c[0], z: c[2], uid: p.uid }; }); return { feet: f, ...share(mass, at[0], at[2], f) }; };
  let r = on(wheels.filter(p => p.pos[1] - defOf(p).wheel!.r < low + 0.6)); if (r.falls) r = on(wheels); // a plane leans back onto its tail wheel
  const { feet, loads, falls } = r; return { mass, lift, at, feet: feet.map((f, i) => ({ ...f, load: loads[i] })), falls };
}
