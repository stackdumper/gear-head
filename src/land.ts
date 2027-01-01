import { lerp, smooth } from './math.ts';
import { CELLS, CLEAR, HEIGHTS, SIZE, STEP, TILE, setBeyond } from './world.ts';
export { CLEAR, ROAD_HALF, TILE } from './world.ts';
import { bywaysNear } from './byways.ts';
import { lanes } from './lanes.ts';
import type { Lanes } from './lanes.ts';
import { away, here, hollow, inHollow, sideOf } from './park.ts';
import { SEA, plan } from './plan.ts';
import type { Plan } from './plan.ts';
import { levelled, offRange } from './rangeground.ts';
import { crag, onRidge, ridged } from './ridge.ts';
import { lay, paved, setRoads } from './roads.ts';
import { ROUND, onto, turn } from './round.ts';
import { soften } from './soft.ts';
import { DEFAULT, STYLES } from './styles.ts';
import { terrain } from './terrain.ts';
import type { Terrain } from './terrain.ts';
export { BEAM, BEAMS, DECK_HALF, HEAD, LEG, RAIL, SLAB, avenue, head, piece, planks, prepare, roadsIn, solids } from './roads.ts';
export type { Plank, Road } from './roads.ts';
export { SEA };

/**
 * The wide land round the meadow: what plan.ts and terrain.ts make of a number and a style, with the roads, Boggy Hollow, the firing range, Cogbreaker Ridge and soft ground laid into it. Shared by physics, drawing and tests; places are counted from the bench, whatever `frame` says.
 * It comes round again after one trip round the world, along x and along z (round.ts), so anything here may be asked about any place at all, however far out.
 * The same number and style have to give the same land on every computer, so only + - * / and square roots are used: browsers may round sines and powers differently.
 */
export const KINDS = ['meadow', 'forest', 'mountains', 'desert', 'flats', 'canyons', 'lakes', 'marsh', 'moor'] as const;
export type Kind = typeof KINDS[number];
export const MEADOW = 0, FOREST = 1, MOUNTAINS = 2, DESERT = 3, FLATS = 4, CANYONS = 5, /** the soft banks of lakes and rivers */ LAKES = 6, MARSH = 7, MOOR = 8;
const MANY = KINDS.length, HALF = SIZE / 2;

// ---- which world -----------------------------------------------------------------------------------
let id = 0, land: Terrain | null = null; const salt = new Int32Array(64);
/** Worlds are told apart by their number and style together. No world of the time before styles has such a number, so nothing that was kept about one of those is ever taken for one of these. */
const A_STYLE = 1000000;
/** A number that is another one for every world. Whatever is kept about one world goes by this, and whatever was worked out for another one is known by it. */
export const world = () => id;
/** What the player chose: the number, and which of STYLES. */
export const numberOf = () => id % A_STYLE, styleOf = () => Math.floor(id / A_STYLE) - 1;
/** Another world. Its plan is made when something is first asked about it, unless somebody brings one that was made already; see ahead.ts. */
export function setWorld(n: number, style = DEFAULT, made?: { plan: Plan; lanes: Lanes }) {
  const now = (style + 1) * A_STYLE + n; if (now === id && !made) return; id = now; land = null; tiles.clear(); spare.clear(); let s = id; for (let i = 0; i < 64; i++) { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; salt[i] = t ^ (t >>> 14); }
  if (made) take(made.plan, made.lanes);
}
function take(p: Plan, l?: Lanes): Terrain { const t = land = terrain(p); setRoads(l ?? lanes(t), (x, z, cell) => t.sample(x, z, cell, false), () => t.at.water); return t; }
/** Where plans may be had that were made before. The game has none; the tests keep theirs from one run to the next. */
export const shelf: { get: ((n: number, style: number) => { plan: Plan; lanes: Lanes } | null) | null } = { get: null };
/** The land as it was planned, without anything laid into it. */
export const planned = (): Terrain => { if (land) return land; const made = shelf.get?.(numberOf(), styleOf()); return made ? take(made.plan, made.lanes) : take(plan(numberOf(), STYLES[styleOf()])); };

/** A number from 0 up to 4294967296 for each whole place. */
export function hash(x: number, z: number, s: number) {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(z, 0x165667b1) ^ salt[s & 63] ^ Math.imul(s, 0x9e3779b1 | 0);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b | 0); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35 | 0); return (h ^ (h >>> 16)) >>> 0;
}
export const chance = (x: number, z: number, s: number) => hash(x, z, s) / 4294967296;
/** Smooth hills and hollows between about -1 and 1, at a place of the land. `size`, from one to the next, is 150 studs doubled or halved some times: then they come round with it. */
export const wave = (x: number, z: number, size: number, s: number) => planned().plan.weave.noise(x, z, size, s);

// ---- one place --------------------------------------------------------------------------------------
/** The land at one place, filled in by `sample`. Colours are linear, as light adds up. */
export const at = { h: 0, /** the land without any roads */ bare: 0, /** how high water stands here; there is some only where that is more than `h` */ water: SEA, kind: 0, r: 0, g: 0, b: 0, rockR: 0, rockG: 0, rockB: 0, sandy: 0, road: 999, side: 1, /** how far the nearest bridge is, and how high */ span: 999, deck: 0, /** how much of each of `KINDS` there is. This and what follows need `lie`, unless `sample` was asked for colours */ w: new Float64Array(MANY), /** how thick trees stand, and what part of them are pines */ trees: 0, pines: 0, /** how much snow lies, and how much of the ground is ash, and how warm it is */ snow: 0, ash: 0, warm: 0.5, /** how deep the ground is soft here, whether that is sand, and how far off the nearest rough track is; see soft.ts */ soft: 0, sand: 0, way: 999 };
let inside = false;
/** Everything about one place: height, water, roads, colours. `cell` is the size of the grid it will be drawn on. Without `colour` it is a good deal cheaper, and says nothing about the country; `lie` adds that. */
export function sample(x: number, z: number, cell: number, colour = true): number {
  x = onto(x); z = onto(z); inside = x >= -HALF && x <= HALF && z >= -HALF && z <= HALF;
  if (inside && !colour) { at.water = SEA; at.road = at.span = at.way = 999; at.soft = at.sand = 0; crag.on = false; away(); return at.h = at.bare = HEIGHTS[Math.round((x + HALF) / STEP) * (CELLS + 1) + Math.round((z + HALF) / STEP)]; }
  const t = land ?? planned(), beside = inHollow(x, z), crags = onRidge(x, z); if (beside) sideOf(); crag.on = false; const list = colour && cell < 15 ? bywaysNear(x, z) : null;
  if (cell < 40) lay(x, z); const raw = t.sample(x, z, cell, false); let h = raw, water = t.at.water, level = 99; if (x < -100 && x > -700 && z > 60 && z < 700) { h = levelled(x, z, h); level = offRange(x, z); if (h !== raw && level < 20) water = SEA; }
  if (beside) h = hollow(x, z, h); else if (crags) h = ridged(x, z, h); else away(); if (here.mask > 0) water = SEA; at.bare = h;
  if (cell < 40) { h = paved(x, z, h); const keep = at.bare < water + 0.5 ? at.bare : water + 0.5; if (h < keep && at.bare >= water) h = keep; } else at.road = at.span = 999; // a road that is cut into the bank of a river does not let the water out
  if (level < 20 && !inside) h = lerp(at.bare, h, smooth(4, 20, level)); // no bank of a road on the firing range
  if (inside) { h = HEIGHTS[Math.round((x + HALF) / STEP) * (CELLS + 1) + Math.round((z + HALF) / STEP)]; water = SEA; }
  at.h = h; at.water = water; at.soft = at.sand = 0; at.way = 999; if (!colour) return h;
  lie(); t.paint(); const { r, g, b, rockR, rockG, rockB, sandy } = t.at; at.r = r; at.g = g; at.b = b; at.rockR = rockR; at.rockG = rockG; at.rockB = rockB; at.sandy = sandy;
  if (crag.on) { const t = crag.mask; toward(TOPS, t * crag.rock * 0.75); at.rockR += (CRAG[0] - at.rockR) * t; at.rockG += (CRAG[1] - at.rockG) * t; at.rockB += (CRAG[2] - at.rockB) * t; }
  if (!inside) { // mud is dark, and a rough track is worn down to the earth
    const deep = soften(x, z, h, list), worn = (1 - smooth(5, 8.5, at.way)) * (at.road > CLEAR ? 0.75 : 0) * (cell < 25 ? 1 : 0); if (worn > 0) toward(at.sand || at.w[DESERT] > 0.5 ? SHORE : EARTH, worn); if (deep > 0) { const t = smooth(0.05, 0.4, deep); if (at.sand) { toward(LOOSE, t * 0.8); at.sandy = Math.max(at.sandy, t); } else { toward(SLUDGE, t); at.sandy *= 1 - t; } } }
  if (crag.on && crag.slick) { toward(SMOOTH, 1); at.rockR = at.r; at.rockG = at.g; at.rockB = at.b; }
  return h;
}
/** Which country it is at the place that was asked about last: fills in `w`, `kind`, trees, snow and ash. */
export function lie() {
  const { w } = at; if (inside) { w.fill(0); w[MEADOW] = 1; at.kind = MEADOW; at.trees = at.snow = at.ash = 0; at.warm = 0.5; if (!land) return; }
  const t = land!, o = t.at; o.h = at.h; o.water = at.water; t.lie(); if (inside) return; w.set(o.w); let k = 0; for (let i = 1; i < MANY; i++) if (w[i] > w[k]) k = i; at.kind = k; at.trees = o.trees; at.pines = o.pines; at.snow = o.snow; at.ash = o.ash; at.warm = o.warm; if (here.mask > 0) at.trees = Math.max(at.trees, here.mask * 0.3); // something to tie a winch to
}
const part = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)), rgb = (hex: string) => [1, 3, 5].map(i => part(parseInt(hex.slice(i, i + 2), 16) / 255));
const SHORE = rgb('#cdbb8c'), SLUDGE = rgb('#5a4530'), EARTH = rgb('#937751'), LOOSE = rgb('#e2c388'), CRAG = rgb('#a87f5c'), TOPS = rgb('#a99774'), SMOOTH = rgb('#b7a79b');
const toward = (c: number[], t: number) => { at.r += (c[0] - at.r) * t; at.g += (c[1] - at.g) * t; at.b += (c[2] - at.b) * t; };

// ---- the ground as physics feels it -----------------------------------------------------------------
interface Tile { h: Float32Array; /** how high water stands at every corner, or null where it is dry all over */ water: Float32Array | null }
const N = TILE / STEP + 1, TILES = ROUND / TILE, tiles = new Map<number, Tile>(), tileKey = (x: number, z: number) => (x + 0x8000) * 0x10000 + z + 0x8000;
const spare = new Map<number, Tile>();
/** Whoever has just sampled every corner of this square for something else leaves here what was found, for when the square itself is wanted. */
export function found(i: number, j: number, h: Float32Array, water: Float32Array, wet: boolean) { const k = tileKey(turn(i, TILES), turn(j, TILES)); if (tiles.has(k)) return; if (spare.size >= 40) spare.clear(); spare.set(k, { h, water: wet ? water : null }); }
function store(k: number, t: Tile): Tile { if (tiles.size >= 200) for (const q of [...tiles.keys()].slice(0, 60)) tiles.delete(q); tiles.set(k, t); return t; }
function square(i: number, j: number): Tile {
  i = turn(i, TILES); j = turn(j, TILES); const k = tileKey(i, j), old = tiles.get(k); if (old) return old; const ready = spare.get(k); if (ready) { spare.delete(k); return store(k, ready); }
  const h = new Float32Array(N * N), water = new Float32Array(N * N); let wet = false; for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) { const q = a * N + b; h[q] = sample(i * TILE + a * STEP, j * TILE + b * STEP, STEP, false); water[q] = at.water; if (at.water > h[q]) wet = true; }
  return store(k, { h, water: wet ? water : null });
}
/** The heights of one square of 75 studs, x first as the physics wants them. The meadow is exactly sixteen of these squares, from -2 to 1. */
export const tile = (i: number, j: number): Float32Array => square(i, j).h;
/** In between the corners of a square, split into the same triangles as the drawing and the physics. */
const between = (t: Float32Array, u: number, v: number) => { const a = Math.min(N - 2, Math.floor(u)), b = Math.min(N - 2, Math.floor(v)), f = u - a, g = v - b, k = a * N + b; if (f + g < 1) { const p = t[k]; return p + f * (t[k + N] - p) + g * (t[k + 1] - p); } const s = t[k + N + 1]; return s + (1 - f) * (t[k + 1] - s) + (1 - g) * (t[k + N] - s); };
/** Exact height of the ground anywhere. */
export function landAt(x: number, z: number): number {
  const i = Math.floor(x / TILE), j = Math.floor(z / TILE), t = tiles.get(tileKey(turn(i, TILES), turn(j, TILES))), u = (x - i * TILE) / STEP, v = (z - j * TILE) / STEP; if (t) return between(t.h, u, v); const a = Math.min(N - 2, Math.floor(u)), b = Math.min(N - 2, Math.floor(v)), f = u - a, g = v - b;
  const y = (p: number, q: number) => Math.fround(sample(i * TILE + p * STEP, j * TILE + q * STEP, STEP, false));
  if (f + g < 1) { const p = y(a, b); return p + f * (y(a + 1, b) - p) + g * (y(a, b + 1) - p); }
  const s = y(a + 1, b + 1); return s + (1 - f) * (y(a, b + 1) - s) + (1 - g) * (y(a + 1, b) - s);
}
/** How high water stands at this place, or would stand if the ground were lower: a river or lake nearby has its own level, and everywhere else it is the sea. It is wet where the ground lies below this. */
export function waterLevel(x: number, z: number): number {
  const i = Math.floor(x / TILE), j = Math.floor(z / TILE), t = tiles.get(tileKey(turn(i, TILES), turn(j, TILES))); if (!t) { sample(Math.round(x / STEP) * STEP, Math.round(z / STEP) * STEP, STEP, false); return at.water; }
  return t.water ? between(t.water, (x - i * TILE) / STEP, (z - j * TILE) / STEP) : SEA;
}
/** How high the water stands over the ground here, in the numbers of the world, or null where it is dry. */
export const waterAt = (x: number, z: number): number | null => { const y = waterLevel(x, z); return y > landAt(x, z) ? y : null; };
/** Is there any water on the squares that this box touches? Cheap, for whoever would otherwise have to ask for many spots. */
export function wetNear(x0: number, z0: number, x1: number, z1: number): boolean { for (let i = Math.floor(x0 / TILE); i <= Math.floor(x1 / TILE); i++) for (let j = Math.floor(z0 / TILE); j <= Math.floor(z1 / TILE); j++) if (square(i, j).water) return true; return false; }
/** No ground within `r` of this place is higher: the highest corner of all the squares it touches. Solid ground is never higher than the land, in mud it is lower. */
export function crest(x: number, z: number, r: number): number {
  let high = -Infinity; const a1 = Math.ceil((x + r) / STEP), b1 = Math.ceil((z + r) / STEP);
  for (let a = Math.floor((x - r) / STEP); a <= a1; a++) for (let b = Math.floor((z - r) / STEP); b <= b1; b++) { const i = Math.floor(a / (N - 1)), j = Math.floor(b / (N - 1)), h = tile(i, j)[(a - i * (N - 1)) * N + b - j * (N - 1)]; if (h > high) high = h; }
  return high;
}
setBeyond(landAt); setWorld(1);
