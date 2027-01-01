import { KINDS, at, landAt, lie, sample, waterLevel, world } from '../src/land.ts';
import type { Kind } from '../src/land.ts';
import { placesIn } from '../src/places.ts';
import type { Place } from '../src/places.ts';
import { HALF, apart } from '../src/round.ts';

/** Somewhere in the country asked for, off the roads and dry, for tests that need such ground. Nearest to home first. */
const known = new Map<string, [number, number][]>();
export function spotsIn(kind: Kind, much = 0.8, many = 12): [number, number][] {
  const k = `${world()},${kind},${much},${many}`, old = known.get(k); if (old) return old; const n = KINDS.indexOf(kind), out: [number, number][] = [];
  for (let r = 1200; r < HALF - 200 && out.length < many; r += 450) for (let a = -r; a <= r && out.length < many; a += 450) for (const [x, z] of [[a, r], [a, -r], [r, a], [-r, a]]) { sample(x, z, 2.5, false); lie(); if (at.w[n] >= much && at.h > at.water + 3 && at.road > 60 && at.span > 60) { out.push([x, z]); break; } }
  known.set(k, out); return out;
}
/** Open, level, dry ground without a road or a wood, this far and more to all sides, for what needs room. Nearest to home first. */
export function openGround(wide = 180, kind?: Kind, rise = 6): [number, number] {
  const n = kind ? KINDS.indexOf(kind) : -1; let low = 0, high = 0; const fits = (x: number, z: number) => { const h = sample(x, z, 2.5, false); low = Math.min(low, h); high = Math.max(high, h); return high - low < rise && h > at.water + 1 && at.road > 40 && at.span > 40; };
  for (let r = 1200; r < HALF - 400; r += 150) for (let a = -r; a <= r; a += 150) for (const [x, z] of [[a, r], [a, -r], [r, a], [-r, a]]) { low = 1e9; high = -1e9; if (!fits(x, z)) continue; lie(); if (at.trees > 0.05 || n >= 0 && at.w[n] < 0.9) continue;
    let all = true; for (let k = 0; k < 48 && all; k++) { const q = (k % 16) * (Math.PI / 8), d = (wide * (1 + ((k / 16) | 0))) / 3; all = fits(x + Math.cos(q) * d, z + Math.sin(q) * d); } if (all) return [x, z]; }
  throw new Error('no open ground');
}
/** Places within so far of home. */
export const placesNear = (r: number): Place[] => placesIn(-r, -r, r, r).filter(p => apart(0, 0, p.x, p.z) <= r);
/** Open water this deep or more, all round for a while. */
export function waterNear(deep: number, x0 = 0, z0 = 0): [number, number] {
  for (let r = 300; r < HALF; r += 150) for (let a = -r; a <= r; a += 150) for (const [x, z] of [[a, r], [a, -r], [r, a], [-r, a]]) if ([[0, 0], [25, 0], [-25, 0], [0, 25], [0, -25]].every(([u, w]) => waterLevel(x0 + x + u, z0 + z + w) - landAt(x0 + x + u, z0 + z + w) > deep) && (sample(x0 + x, z0 + z, 2.5, false), at.span > 60)) return [x0 + x, z0 + z];
  throw new Error('no water');
}
