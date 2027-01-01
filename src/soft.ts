import { DESERT, FOREST, LAKES, MARSH, MEADOW, MOOR, at, found, lie, sample, tile, wave, world } from './land.ts';
import type { Byway } from './byways.ts';
import { bywayAt, bywaysNear, near } from './byways.ts';
import { here } from './park.ts';
import { smooth } from './math.ts';
import { ROUND, onto, turn } from './round.ts';
import { CLEAR, SIZE, STEP, TILE } from './world.ts';

/**
 * Where the ground is soft, and how deep: Boggy Hollow, hollows that never dry in the green country, most of the marsh, pits of loose sand in the desert,
 * and holes in the rough tracks. What you see is the top of it. The physics lays firm ground that much further down, and src/mire.ts holds up what drives there.
 */
export const HOLD = 3.2; const HOME = SIZE / 2 + 12;
/** How deep it is soft here. Goes by what `sample` and `lie` have just found for this very place, and by `list` for tracks. Fills in `at.soft`, `at.sand` and `at.way`. */
export function soften(x: number, z: number, h: number, list: Byway[] | null): number {
  const X = onto(x), Z = onto(z); at.soft = at.sand = 0; at.way = here.way; if (Math.max(X < 0 ? -X : X, Z < 0 ? -Z : Z) < HOME) return 0; const { w } = at;
  if (list?.length) { bywayAt(list, x, z); if (near.d < at.way) at.way = near.d; }
  const off = Math.min(at.road, at.span + 1) - CLEAR - HOLD; if (off <= 0) return 0; const rim = smooth(0, 6, off); let soft = here.soft, sand = here.soft > 0 ? here.sand : 0;
  if (here.mask < 1 && h > at.water + 0.25) {
    const much = w[MARSH] * 0.72 + w[MOOR] * 0.24 + w[LAKES] * 0.2 + w[FOREST] * 0.17 + w[MEADOW] * 0.13 + w[DESERT] * 0.3;
    if (much > 0.02) { const from = 0.74 - much, n = wave(x, z, 75, 58) * 0.85 + wave(x, z, 18.75, 59) * 0.22; // the wetter the country, the more of it
      if (n > from) { const wild = smooth(from, from + 0.26, n) * (0.95 + 0.8 * w[MARSH] + 0.25 * w[MOOR]) * smooth(0.25, 1.2, h - at.water) * (1 - 0.8 * at.snow) * (1 - here.mask) * smooth(FREE, FREE + 8, here.way); if (wild > soft) { soft = wild; sand = w[DESERT] > 0.5 ? 1 : 0; } } }
    if (list?.length && near.soft > soft) { soft = near.soft * (1 - here.mask); sand = near.sand ? 1 : 0; }
  }
  soft *= rim; if (soft < 0.08) return 0; at.sand = sand; return at.soft = soft;
}
const FREE = 16;

// ---- on the grid of the physics -------------------------------------------------------------------
export interface Soft { /** at every corner, like the heights of `tile` */ deep: Float32Array; sand: Uint8Array }
const N = TILE / STEP + 1, tiles = new Map<number, Soft | null>(); let of = -1;
/** One square of 75 studs, or null when it is firm all over. */
export function softTile(i: number, j: number): Soft | null {
  i = turn(i, ROUND / TILE); j = turn(j, ROUND / TILE); if (of !== world()) { tiles.clear(); of = world(); } const k = (i + 0x8000) * 0x10000 + j + 0x8000, old = tiles.get(k); if (old !== undefined) return old; let any = false;
  const x0 = i * TILE, z0 = j * TILE, deep = new Float32Array(N * N), sand = new Uint8Array(N * N);
  if (Math.max(Math.abs(x0 + TILE / 2), Math.abs(z0 + TILE / 2)) > SIZE / 2) { const high = new Float32Array(N * N), water = new Float32Array(N * N); let wet = false; const list = [...new Set([0, TILE].flatMap(a => [0, TILE].flatMap(b => bywaysNear(x0 + a, z0 + b))))];
    for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) { const x = x0 + a * STEP, z = z0 + b * STEP, h = sample(x, z, STEP, false), k = a * N + b; high[k] = h; water[k] = at.water; if (at.water > high[k]) wet = true; lie(); const d = soften(x, z, h, list); if (d) { any = true; deep[k] = d; sand[k] = at.sand; } } found(i, j, high, water, wet); }
  if (tiles.size >= 260) for (const q of [...tiles.keys()].slice(0, 80)) tiles.delete(q);
  const t = any ? { deep, sand } : null; tiles.set(k, t); return t;
}
/** Firm ground, as the physics lays it: the land less what is soft on top. */
export function bed(i: number, j: number): Float32Array { const t = softTile(i, j), h = tile(i, j); return t ? h.map((y, k) => y - t.deep[k]) : h; }
/** How deep it is soft at this spot, on the same triangles as the ground; `spot.sand` says what of. */
export const spot = { sand: false };
export function softAt(x: number, z: number): number {
  const i = Math.floor(x / TILE), j = Math.floor(z / TILE), t = softTile(i, j); if (!t) return 0; const u = (x - i * TILE) / STEP, v = (z - j * TILE) / STEP, a = Math.min(N - 2, Math.floor(u)), b = Math.min(N - 2, Math.floor(v)), f = u - a, g = v - b, { deep: d } = t, k = a * N + b;
  spot.sand = t.sand[k] > 0 || t.sand[k + 1] > 0 || t.sand[k + N] > 0 || t.sand[k + N + 1] > 0;
  if (f + g < 1) return d[k] + f * (d[k + N] - d[k]) + g * (d[k + 1] - d[k]); const s = d[k + N + 1]; return s + (1 - f) * (d[k + 1] - s) + (1 - g) * (d[k + N] - s);
}
/** Nothing with a trunk grows in mud, or on a trail. Asked by whoever plants, right after `sample` and `lie`. */
export const kept = (x: number, z: number, list: Byway[]) => { const s = soften(x, z, at.h, list); return s > 0.25 || at.way < FREE; };
