import { DESERT, FLATS, LAKES, at as here, chance, roadsIn, sample, wave, world } from './land.ts';
import type { Place } from './places.ts';
import { placesIn } from './places.ts';
import { ridgeSite } from './ridge.ts';
import { clamp, smooth } from './math.ts';
import { ROUND, onto } from './round.ts';
import { CLEAR } from './world.ts';

/**
 * Rough tracks in the wide land: one from the nearest road to each place worth going to, wherever wheels could get there, and up to a landmark if there is a way.
 * They follow the lie of the land, which stays as it is; only the trees make way. Mud holes, or loose sand in the desert, lie across them.
 */
export interface Byway { place: Place; x: number[]; z: number[]; box: [number, number, number, number]; /** how soft it is at each point */ soft: number[]; sand: boolean }
/** Half as wide as the track is drawn, and as what is kept clear beside it. */
export const WORN = 6.5, FREE = 14;
const GAP = 16, SIDE = 14, LANES = 13, /** how far a place may lie from the road, and a landmark, which is worth a longer climb */ NEAR = 900, HIGH = 2000, made = new Map<string, Byway | null>(), blocks = new Map<string, Byway[]>(); let of = -1;
const fresh = () => { if (of !== world()) { made.clear(); blocks.clear(); of = world(); } };

function make(p: Place): Byway | null {
  if (p.kind === LAKES || p.kind === FLATS || p.village || p.id === '0,0') return null; const most = p.mark ? HIGH : NEAR;
  let x0 = 0, z0 = 0, least = 1e18; for (const r of roadsIn(p.x - most, p.z - most, p.x + most, p.z + most)) { const last = r.x.length - (r.last ? p.mark ? 1 : 8 : 0); for (let k = r.first ? r.lead + 8 : 0; k < last; k++) { const d = (r.x[k] - p.x) ** 2 + (r.z[k] - p.z) ** 2; if (d < least && !r.bridge[k] && !r.bridge[k - 1]) { least = d; x0 = r.x[k]; z0 = r.z[k]; } } }
  const long = Math.sqrt(least) - p.r + 4; if (!(long > 40 && long < most)) return null; const dx = (p.x - x0) / Math.sqrt(least), dz = (p.z - z0) / Math.sqrt(least), n = Math.max(3, Math.round(long / GAP)), run = long / n, mid = LANES >> 1;
  const px = (s: number, l: number) => x0 + dx * run * s - dz * (l - mid) * SIDE, pz = (s: number, l: number) => z0 + dz * run * s + dx * (l - mid) * SIDE;
  const high = new Float64Array((n + 1) * LANES), cost = new Float64Array((n + 1) * LANES).fill(1e9), back = new Int8Array((n + 1) * LANES), wet = new Uint8Array((n + 1) * LANES); cost[mid] = 0;
  for (let s = 0; s <= n; s++) for (let l = 0; l < LANES; l++) if (Math.abs(l - mid) <= Math.min(s, n - s)) { const k = s * LANES + l, x = px(s, l), z = pz(s, l); high[k] = sample(x, z, 10, false); wet[k] = here.water > high[k] - 0.6 ? 1 : 0; }
  for (let s = 1; s <= n; s++) for (let l = 0; l < LANES; l++) { const off = Math.abs(l - mid); if (off > Math.min(s, n - s)) continue; const h = high[s * LANES + l], bad = wet[s * LANES + l] ? 30 : 0;
    for (let d = -1; d <= 1; d++) { const o = l + d; if (o < 0 || o >= LANES || cost[(s - 1) * LANES + o] > 1e8) continue; const g = (h - high[(s - 1) * LANES + o]) / run / 0.16, c = cost[(s - 1) * LANES + o] + bad + g * g + d * d * 0.3 + off * 0.02; if (c < cost[s * LANES + l]) { cost[s * LANES + l] = c; back[s * LANES + l] = d; } } }
  const kx: number[] = [], kz: number[] = []; let last = 0; for (let s = n, l = mid; s >= 0; s--) { const h = high[s * LANES + l]; if (wet[s * LANES + l] || s < n && Math.abs(h - last) / run > 0.55) return null; last = h; kx.unshift(px(s, l)); kz.unshift(pz(s, l)); l += back[s * LANES + l]; } // under water, or too steep to drive
  const x: number[] = [], z: number[] = [], soft: number[] = [], at = (v: number[], k: number) => v[clamp(k, 0, n)];
  for (let s = 0; s < n; s++) for (let k = 0; k < 4; k++) { const t = k / 4, f = (v: number[]) => { const a = at(v, s - 1), b = v[s], c = v[s + 1], d = at(v, s + 2); return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t); }; x.push(f(kx)); z.push(f(kz)); }
  const sign = chance(Math.round(p.x), Math.round(p.z), 60) * 2000; x.push(kx[n]); z.push(kz[n]); x.forEach((_, k) => { const s = (k * run) / 4, ends = smooth(CLEAR + 12, CLEAR + 34, s) * (1 - smooth(long - 26, long - 8, s)); soft.push(p.mark ? 0 : ends * smooth(0.02, 0.4, wave(s + sign, sign, 37.5, 60)) * 1.15); });
  return { place: p, x, z, soft, sand: p.kind === DESERT, box: [Math.min(...x) - 40, Math.min(...z) - 40, Math.max(...x) + 40, Math.max(...z) + 40] };
}
/** The track to a place, if there is one. */
export function bywayOf(p: Place): Byway | null {
  ridgeSite(); fresh(); const u = onto(p.x), w = onto(p.z), k = `${p.id}@${p.x - u},${p.z - w}`; let b = made.get(k);
  if (b === undefined && (u !== p.x || w !== p.z)) { const dx = p.x - u, dz = p.z - w, o = bywayOf({ ...p, x: u, z: w }); made.set(k, b = o && { ...o, place: p, x: o.x.map(v => v + dx), z: o.z.map(v => v + dz), box: [o.box[0] + dx, o.box[1] + dz, o.box[2] + dx, o.box[3] + dz] }); return b; } // the same one again, a trip round further on
  if (b === undefined) { if (made.size > 300) { made.clear(); blocks.clear(); } made.set(k, b = make(p)); } return b;
}
/** Every track that comes near this block of 500 studs. To be asked before `sample`, which it uses itself. */
export function bywaysNear(x: number, z: number): Byway[] {
  fresh(); const u = Math.floor(x / 500), w = Math.floor(z / 500), k = `${u},${w}`; let l = blocks.get(k); if (l) return l; l = []; const x0 = u * 500, z0 = w * 500;
  for (const p of placesIn(x0 - HIGH, z0 - HIGH, x0 + 500 + HIGH, z0 + 500 + HIGH, NEAR)) { const b = bywayOf(p); if (b && b.box[0] < x0 + 500 && b.box[2] > x0 && b.box[1] < z0 + 500 && b.box[3] > z0) l.push(b); }
  if (blocks.size > 300) blocks.clear(); blocks.set(k, l); return l;
}
/** How far the nearest track is, and how soft it is there. */
export const near = { d: 999, soft: 0, sand: false };
export function bywayAt(list: Byway[], x: number, z: number) {
  near.d = 999; near.soft = 0; near.sand = false;
  for (const b of list) { if (x < b.box[0] || x > b.box[2] || z < b.box[1] || z > b.box[3]) continue; let best = 1e9, q = 0, m = 0; for (let k = 0; k < b.x.length - 1; k++) { const u = b.x[k + 1] - b.x[k], w = b.z[k + 1] - b.z[k], t = clamp(((x - b.x[k]) * u + (z - b.z[k]) * w) / (u * u + w * w), 0, 1), e = x - b.x[k] - u * t, f = z - b.z[k] - w * t, d = e * e + f * f; if (d < best) { best = d; q = k; m = t; } }
    const d = Math.sqrt(best); if (d < near.d) { near.d = d; near.soft = (b.soft[q] * (1 - m) + b.soft[q + 1] * m) * (1 - smooth(WORN - 0.5, WORN + 5, d)); near.sand = b.sand; } }
  return near;
}
