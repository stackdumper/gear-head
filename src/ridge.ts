import { CLEAR, FLATS, CANYONS, MEADOW, at, waterLevel, roadsIn, sample, world } from './land.ts';
import { clamp, lerp, smooth } from './math.ts';
import { bywayOf } from './byways.ts';
import { here } from './park.ts';
import type { Block, Place } from './places.ts';
import { placesIn } from './places.ts';

/**
 * Cogbreaker Ridge: six obstacles that a strong machine alone does not get past. It is the same in every world, and lies beside a road a good
 * thousand studs from home, where nothing else stands in any of them: between the third landing pad and the fourth, further out than the runaway robot.
 * Places in it are counted as `u` along the road and `v` away from it, heights from its own level. Pure data, shared by physics, drawing, map and tests;
 * like the land it is made with + - * / and square roots only. What moves there is in ridgeworks.ts, and what counts as done in ridgerun.ts.
 */
export const RIDGE = { wide: 330, deep: 335, /** how far from the middle of its road it begins, the nearest that will do */ off: [25, 60, 95] };
const STEP = 2.5, MID = RIDGE.wide / 2, RIM = 40, /** nearest and furthest that any corner may lie from home */ NEAR = 995, FAR = 1480, /** and where there is no room in there, beyond the last pad */ BEYOND = 1645, LAST = 2700;
/** How high the open ground lies between the rocks. */
export const LOW = 2;

/** One obstacle: where to begin and which way, and the spot that has to be reached. */
export interface Trial {
  id: string; name: string; /** the board at the start, and what the slip says */ small: string; ask: string;
  start: { u: number; v: number; h: number; du: number; dv: number }; /** the top that counts, as a box on the map, and its height */ goal: { u0: number; u1: number; v0: number; v1: number; h: number };
  /** it is the load that has to get there, not the machine */ load?: boolean; /** a flag stands here */ flag: [u: number, v: number];
  /** kilograms and horsepower to stay under for the two medals */ light: number; gentle: number;
}
/** How wide the gap of the crack is, from edge to edge, and the gorge under the old bridge. */
export const CRACK = { v0: 102.5, v1: 117.5 }, GORGE = { u: 267.5, half: 9, v0: 95, v1: 135, h: 12 };
const STAIRS = [{ v: 195, h: LOW + 3 }, { v: 217.5, h: LOW + 6.5 }, { v: 240, h: LOW + 10.5 }], SLAB = { v0: 220, v1: 240, h: 25 }, SLOPE = { u0: 127.5, u1: 200, v0: 267.5, mid: 280, v1: 297.5, h: 13, lean: 0.78 };
export const STONE = { u: 165, v: 138, size: [3, 2.2, 3] as [number, number, number], mass: 200, to: { u: 165, v: 203, r: 7, h: 9 } };
export const TRIALS: Trial[] = [
  { id: 'crack', name: 'The Crack', small: '15 studs wide', ask: 'Too wide for a short machine. Be longer, reach across, or take off', start: { u: 62.5, v: 86, h: 13, du: 0, dv: 1 }, goal: { u0: 45, u1: 80, v0: 117.5, v1: 147.5, h: 13.6 }, flag: [75, 142], light: 1600, gentle: 60 },
  { id: 'steps', name: 'Giant Steps', small: 'Ledges of 3, 3½ and 4 studs', ask: 'No wheel rolls up a wall. Lift, climb, pull yourself up, or bring a ramp', start: { u: 62.5, v: 180, h: LOW, du: 0, dv: 1 }, goal: { u0: 45, u1: 80, v0: 240, v1: 267.5, h: LOW + 10.5 }, flag: [75, 262], light: 2200, gentle: 250 },
  { id: 'slant', name: 'The Slant', small: 'A path on a steep side', ask: 'Tracks slide sideways and tall machines tip. Be light, low and wide, or hang on to something', start: { u: 116, v: 276, h: 13, du: 1, dv: 0 }, goal: { u0: 200, u1: 225, v0: 267.5, v1: 292.5, h: 13 }, flag: [220, 288], light: 1000, gentle: 60 },
  { id: 'slab', name: 'The Slab', small: 'Smooth rock, 23 studs up', ask: 'Too slippery for any tyre. A winch and the posts at the top would do it', start: { u: 267.5, v: 203, h: LOW, du: 0, dv: 1 }, goal: { u0: 250, u1: 285, v0: 241, v1: 267.5, h: 25 }, flag: [280, 262], light: 1000, gentle: 60 },
  { id: 'bridge', name: 'The Old Bridge', small: 'Creaks under anything heavy', ask: 'Every plank carries only so much. Be light, or spread the weight', start: { u: 267.5, v: 82, h: 12, du: 0, dv: 1 }, goal: { u0: 250, u1: 285, v0: 137, v1: 165, h: 12 }, flag: [280, 160], light: 800, gentle: 40 },
  { id: 'stone', name: 'The Big Stone', small: 'Five tonnes', ask: 'Bring it up the hill and into the ring. Hook on, and pull with more than your own weight', start: { u: 165, v: 116, h: LOW, du: 0, dv: 1 }, goal: { u0: 158, u1: 172, v0: 196, v1: 210, h: 9 }, load: true, flag: [180, 216], light: 1500, gentle: 60 },
];
/** Worn tracks from the road to every start. */
const PATHS: [number, number][][] = [[[165, -24], [165, 30], [165, 116]], [[165, 40], [148, 62], [122, 75], [80, 75], [66, 80], [62.5, 90]], [[165, 40], [210, 36], [250, 34], [267.5, 44], [267.5, 82]], [[165, 95], [118, 118], [102, 150], [75, 166], [62.5, 190]], [[165, 95], [212, 118], [232, 160], [255, 182], [267.5, 210]], [[118, 118], [116, 170], [116, 232], [116, 276]], [[165, 116], [165, 205]]];

// ---- the ground, worked out once on the same grid that the physics uses --------------------------
const NU = RIDGE.wide / STEP + 1, NV = RIDGE.deep / STEP + 1;
interface Grid { h: Float32Array; way: Float32Array; mask: Float32Array; slick: Uint8Array; /** bare rock, from 0 to 1 */ rock: Float32Array }
const hash = (x: number, z: number, s: number) => { let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(z, 0x165667b1) ^ Math.imul(s, 0x9e3779b1 | 0); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b | 0); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35 | 0); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const bump = (x: number, z: number, s: number) => { const i = Math.floor(x), j = Math.floor(z), a = x - i, b = z - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b); return lerp(lerp(hash(i, j, s), hash(i + 1, j, s), u), lerp(hash(i, j + 1, s), hash(i + 1, j + 1, s), u), v) * 2 - 1; };
/** How far outside a box this is, below zero inside. */
const outside = (u: number, v: number, u0: number, u1: number, v0: number, v1: number) => { const a = Math.max(u0 - u, u - u1), b = Math.max(v0 - v, v - v1); return a > 0 && b > 0 ? Math.sqrt(a * a + b * b) : Math.max(a, b); };
/** Towers and crags that only stand there: a middle, a size and a height. Their outlines are rough, those of the obstacles are not. */
const CRAGS: [u: number, v: number, r: number, h: number][] = [[36, 205, 8, 19], [34, 228, 9, 24], [37, 252, 8, 21], [50, 281, 10, 23], [74, 282, 9, 18], [89, 206, 8, 17], [90, 230, 7, 22], [89, 254, 8, 19], [240, 232, 7, 22], [241, 256, 9, 34], [295, 232, 7, 25], [294, 257, 9, 38], [267, 279, 12, 35], [248, 281, 9, 27], [286, 282, 8, 30], [150, 306, 10, 25], [180, 307, 11, 33], [206, 304, 8, 21], [128, 303, 8, 19], [30, 130, 8, 14], [300, 120, 9, 17], [33, 78, 6, 9], [298, 66, 6, 10]];
/** The spot that is being worked out: its height, how bare it is, whether it is smooth, and how high it would be without any rocks. Not an object for each: this runs for eighteen thousand of them at once. */
let h = 0, rock = 0, slick = 0, plain = 0;
function up(d: number, top: number, soft = 1.2) { if (d >= soft) return; const k = 1 - clamp(d / soft, 0, 1), y = lerp(plain, top, k); if (y > h) h = y; if (k > rock) rock = k; }
/** A ramp along v between two heights, as wide as a mesa. */
function ramp(u: number, v: number, u0: number, u1: number, v0: number, v1: number, a: number, b: number) { const d = Math.max(u0 - u, u - u1); if (v < v0 || v > v1 || d > 6) return; const y = lerp(lerp(a, b, (v - v0) / (v1 - v0)), plain, clamp(d / 6, 0, 1)); if (y > h) h = y; }
function rise(u: number, v: number) {
  plain = h = LOW + 0.55 * bump(u / 26, v / 26, 1) + 0.25 * bump(u / 9, v / 9, 2); rock = slick = 0;
  // The way up to the crack comes in from the side, so that nobody gets a run at it.
  if (u > 80 && u < 116) { const d = Math.max(64 - v, v - 86), y = lerp(lerp(13, LOW, (u - 80) / 36), plain, clamp(d / 6, 0, 1)); if (d < 6 && y > h) h = y; } up(outside(u, v, 45, 80, 65, CRACK.v0), 13); up(outside(u, v, 45, 80, CRACK.v1, 147.5), 13.6);
  ramp(u, v, 252.5, 282.5, 45, 75, LOW, GORGE.h); up(outside(u, v, 250, 285, 75, GORGE.v0), GORGE.h); up(outside(u, v, 250, 285, GORGE.v1, 165), GORGE.h);
  for (const s of STAIRS) up(outside(u, v, 42.5, 82.5, s.v + STEP, 270), s.h);
  ramp(u, v, 106, 126, 232.5, 267.5, LOW, 13); up(outside(u, v, 105, SLOPE.u0, 267.5, 292.5), 13); up(outside(u, v, SLOPE.u1, 225, 267.5, 292.5), 13);
  if (u > SLOPE.u0 && u < SLOPE.u1 && v >= SLOPE.v0 - 2.5 && v <= SLOPE.v1 + 4) { const y = SLOPE.h + (Math.min(v, SLOPE.v1) - SLOPE.mid) * SLOPE.lean * smooth(0, 17.5, Math.min(u - SLOPE.u0, SLOPE.u1 - u)); if (y > h) h = y; rock = 1; }
  up(outside(u, v, 250, 285, SLAB.v1, 270), SLAB.h); if (u >= 250 && u <= 285 && v > SLAB.v0 && v < SLAB.v1) { h = lerp(LOW, SLAB.h, (v - SLAB.v0) / (SLAB.v1 - SLAB.v0)); rock = slick = 1; }
  { const { to } = STONE, d = outside(u, v, to.u - 20, to.u + 20, 190, 224), side = Math.abs(u - to.u) - 15; if (v > 165 && v < 190 && side < 10) h = Math.max(h, lerp(lerp(LOW, to.h, (v - 165) / 25), plain, smooth(0, 10, side))); else if (d < 9) h = Math.max(h, lerp(to.h, plain, smooth(0, 9, d))); }
  for (const [a, b, r, top] of CRAGS) { const x = u - a, z = v - b; if (x * x + z * z > (r + 4) * (r + 4)) continue; const d = Math.sqrt(x * x + z * z) - r - 1.6 * bump(u / 5, v / 5, 3); if (d > 1.5) continue; up(d, top + 1.5 * bump(u / 6, v / 6, 4), 1.5); if (d > -2.6) h = Math.max(plain, h - 3.4 * smooth(-2.6, -1, d)); } // with a shoulder below the top
}
function make(): Grid {
  const n = NU * NV, g: Grid = { h: new Float32Array(n), way: new Float32Array(n), mask: new Float32Array(n), slick: new Uint8Array(n), rock: new Float32Array(n) };
  // How far the nearest track is: each of them goes only over the squares round it, and 30 studs off it no longer matters.
  const near = new Float32Array(n).fill(99 * 99), REACH = 30; for (const p of PATHS) for (let q = 1; q < p.length; q++) {
    const [a, b] = p[q - 1], x = p[q][0] - a, z = p[q][1] - b, l = x * x + z * z, i1 = Math.min(NU - 1, Math.ceil((Math.max(a, a + x) + REACH) / STEP)), j0 = Math.max(0, Math.floor((Math.min(b, b + z) - REACH) / STEP)), j1 = Math.min(NV - 1, Math.ceil((Math.max(b, b + z) + REACH) / STEP));
    for (let i = Math.max(0, Math.floor((Math.min(a, a + x) - REACH) / STEP)); i <= i1; i++) for (let j = j0; j <= j1; j++) { const u = i * STEP - a, v = j * STEP - b, s = (u * x + v * z) / l, t = s < 0 ? 0 : s > 1 ? 1 : s, e = u - x * t, f = v - z * t, d = e * e + f * f, k = i * NV + j; if (d < near[k]) near[k] = d; }
  }
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
    const u = i * STEP, v = j * STEP, k = i * NV + j; rise(u, v); g.h[k] = h; g.rock[k] = rock; g.slick[k] = slick; g.mask[k] = smooth(0, RIM, Math.min(u, RIDGE.wide - u, RIDGE.deep - v, v));
    const way = Math.sqrt(near[k]);
    // No tree grows on the rocks, in the yard or where anybody has to turn round; the ground there is not worn either, so it counts as just beside a track.
    const open = h > LOW + 1.4 || outside(u, v, 120, 210, 30, 225) < 0 || outside(u, v, 36, 92, 30, 240) < 0 || outside(u, v, 238, 296, 30, 240) < 0 || outside(u, v, 98, 230, 255, 325) < 0; g.way[k] = open ? Math.min(way, 12) : way;
  }
  return g;
}

// ---- where it lies in this world -----------------------------------------------------------------
/** `x`, `z`: the middle of its edge along the road. `ax`, `az`: which way `v` runs; `u` runs along (az, -ax). `y`: the height that all others are counted from. */
export interface Site { x: number; z: number; ax: number; az: number; y: number }
let of = -1, site: Site | null = null, seeking = false, grid: Grid | null = null;
const toLocal = (s: Site, x: number, z: number): [number, number] => { const a = x - s.x, b = z - s.z; return [MID + a * s.az - b * s.ax, a * s.ax + b * s.az]; };
const fromSite = (s: Site, u: number, v: number): [number, number] => [s.x + (u - MID) * s.az + v * s.ax, s.z - (u - MID) * s.ax + v * s.az];
function find(near: number, most: number): Site | null {
  const wide = most + 400, roads = roadsIn(-wide, -wide, wide, wide), places = placesIn(-wide, -wide, wide, wide), tracks: [number, number, number, number][] = [];
  for (const p of places) { const b = bywayOf(p); if (b) for (let k = 0; k < b.x.length - 1; k += 20) { const q = Math.min(k + 20, b.x.length - 1); tracks.push([b.x[k], b.z[k], b.x[q], b.z[q]]); } }
  const ahead = roads.find(r => r.exit === 0)?.id.split('.')[0];
  // Where each road lies at most, and the road straight on from the bench first: with a good spot known early, most others need no closer look.
  const boxes = roads.map(q => { let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity; for (let n = 0; n < q.x.length; n++) { const x = q.x[n], z = q.z[n]; if (x < a) a = x; if (x > b) b = x; if (z < c) c = z; if (z > d) d = z; } return [a, b, c, d]; }), on = (r: typeof roads[number]) => r.id.split('.')[0] === ahead;
  let best: Site | null = null, least = Infinity;
  for (const r of [...roads.filter(on), ...roads.filter(q => !on(q))]) {
    for (let i = r.first ? r.lead + 4 : 1; i < r.x.length - (r.last ? 4 : 1); i++) {
      const far = Math.sqrt(r.x[i] * r.x[i] + r.z[i] * r.z[i]); if (far < near || far > most - 150 || r.bridge[i] || r.bridge[i - 1] || r.bridge[i + 1]) continue;
      for (let n = 0; n < 12; n++) {
        const k = n & 3, off = RIDGE.off[n >> 2], ax = k === 0 ? 1 : k === 1 ? -1 : 0, az = k === 2 ? 1 : k === 3 ? -1 : 0, s: Site = { x: Math.round((r.x[i] + ax * off) / STEP) * STEP, z: Math.round((r.z[i] + az * off) / STEP) * STEP, ax, az, y: 0 };
        const y = Math.max(r.h[i], waterLevel(r.x[i], r.z[i]) + 4, 1); let cost = far / 60 + off / 8 + (on(r) ? 0 : 25); if (cost >= least) continue;
        let bad = false; for (const u of [0, RIDGE.wide]) for (const v of [0, RIDGE.deep]) { const [x, z] = fromSite(s, u, v), d = Math.sqrt(x * x + z * z); if (d < near || d > most) bad = true; } if (bad) continue;
        const [xa, za] = fromSite(s, 0, 0), [xb, zb] = fromSite(s, RIDGE.wide, RIDGE.deep), more = CLEAR + 4, x0 = Math.min(xa, xb) - more, x1 = Math.max(xa, xb) + more, z0 = Math.min(za, zb) - more, z1 = Math.max(za, zb) + more;
        for (let k = 0; k < roads.length && !bad; k++) { const q = roads[k], b = boxes[k]; if (b[0] > x1 || b[1] < x0 || b[2] > z1 || b[3] < z0) continue; for (let n = 0; n < q.x.length; n++) { const x = q.x[n], z = q.z[n]; if (x < x0 || x > x1 || z < z0 || z > z1) continue; const [u, v] = toLocal(s, x, z); if (outside(u, v, 0, RIDGE.wide, 0, RIDGE.deep) < CLEAR + 4) { bad = true; break; } } } if (bad) continue;
        for (const p of places) { const [u, v] = toLocal(s, p.x, p.z), d = outside(u, v, 0, RIDGE.wide, 0, RIDGE.deep); if (d < (p.clear ? p.clear + 20 : p.kind === FLATS ? 470 : p.kind === CANYONS ? 200 : 60)) { bad = true; break; } } if (bad) continue;
        for (const [x0, z0, x1, z1] of tracks) { for (let n = 0; n <= 4 && !bad; n++) { const [u, v] = toLocal(s, lerp(x0, x1, n / 4), lerp(z0, z1, n / 4)); if (outside(u, v, 0, RIDGE.wide, 0, RIDGE.deep) < 90) bad = true; } } if (bad) continue;
        // Where the land around lies as level as it can, and dry; rather straight on from the bench, and not far.
        for (let a = 0; a <= 4 && cost < least; a++) for (let b = 0; b <= 4; b++) { if (a % 4 && b % 4) continue; const [x, z] = fromSite(s, (a / 4) * RIDGE.wide, (b / 4) * RIDGE.deep), h = sample(x, z, 20, false), d = h > y ? h - y : y - h; cost += d * 0.14 + (at.water > h - 1 ? 200 : 0); }
        if (cost < least) { least = cost; best = { ...s, y }; }
      }
    }
  }
  return best;
}
/** Where somebody may keep what was found. The game does not; the tests do, from one run to the next. */
export const notes: { keep: ((find: () => Site | null) => Site | null) | null } = { keep: null };
/** Where the ridge lies in this world. Null only while that is being worked out, when the land has to be as it is without it, or if there is no room anywhere. */
export function ridgeSite(): Site | null {
  if (of === world()) return site; if (seeking) return null; seeking = true; try { const seek = () => find(NEAR, FAR) ?? find(BEYOND, LAST); site = notes.keep ? notes.keep(seek) : seek(); of = world(); } finally { seeking = false; } return site;
}
/** Works out its ground, which is the same in every world. */
export const readyRidge = () => { grid ??= make(); };
/** Where another thread found it to be, in the world of this number. */
export function ridgeIs(id: number, s: Site | null) { if (id === world()) { site = s; of = id; } }
/** From the numbers of the ridge to those of the world, and back. */
export const fromRidge = (u: number, v: number): [number, number] => fromSite(ridgeSite()!, u, v);
export const toRidge = (x: number, z: number): [number, number] => toLocal(ridgeSite()!, x, z);
/** The turn of something that faces along (du, dv). */
export const ridgeYaw = (du: number, dv: number) => { const { ax, az } = ridgeSite()!; return Math.atan2(du * ax - dv * az, du * az + dv * ax); };
/** Is this on the ridge? Nearly everywhere the distance from home answers that. */
export function onRidge(x: number, z: number, more = 0): boolean {
  const d = x * x + z * z; if (d < (NEAR - more) * (NEAR - more) || d > (LAST + more) * (LAST + more)) return false; const s = ridgeSite(); if (!s) return false; const [u, v] = toLocal(s, x, z); return u > -more && v > -more && u < RIDGE.wide + more && v < RIDGE.deep + more;
}
/** What the ridge makes of the place that was asked about last; `rock` is how bare it is. */
export const crag = { on: false, slick: false, rock: 0, mask: 0 };
/** The height of the land here, given how it would lie without the ridge. Fills in `here` as Boggy Hollow does, so that mud and trees keep away. */
export function ridged(x: number, z: number, h: number): number {
  const g = grid ??= make(), [u, v] = toLocal(site!, x, z), p = clamp(u / STEP, 0, NU - 1), q = clamp(v / STEP, 0, NV - 1), i = Math.min(NU - 2, Math.floor(p)), j = Math.min(NV - 2, Math.floor(q)), a = p - i, b = q - j, k = i * NV + j;
  const mix = (f: Float32Array) => (f[k] * (1 - b) + f[k + 1] * b) * (1 - a) + (f[k + NV] * (1 - b) + f[k + NV + 1] * b) * a;
  here.soft = 0; here.sand = 0; here.way = mix(g.way); here.mask = mix(g.mask); crag.on = true; crag.mask = here.mask; crag.rock = mix(g.rock); crag.slick = g.slick[k] + g.slick[k + 1] + g.slick[k + NV] + g.slick[k + NV + 1] > 2; if (crag.slick) here.way = 5; /* and no grass either */ return lerp(h, site!.y + mix(g.h), here.mask);
}
/** What is left of a tyre's grip on the smooth slab. */
export const SLICK = 0.42; /** And on the rough rock everywhere else, in whatever country the ridge lies. */ export const ROUGH = 1.15;

// ---- what stands there ----------------------------------------------------------------------------
const STONES = ['#c39a74', '#b58c68', '#cba57f', '#ab8463'], WOOD = '#8a6a48', IRON = '#4d5257', RED = '#c4503f', PALE = '#efe6d3';
/** Posts to hook a rope onto: place, height of the ground and how tall. */
export const POSTS: [u: number, v: number, tall: number][] = [[267.5, 249, 8], [255, 263, 3.4], [275, 265, 3.4], [145, 296, 3], [162.5, 296, 3], [180, 296, 3], [202.5, 290, 3.4], [47, 213.5, 3.4], [78, 213.5, 3.4], [47, 236, 3.4], [78, 236, 3.4], [55, 264, 3.4], [70, 264, 3.4], [165, 223, 3.4], [55, 144, 3.4], [70, 144, 3.4]];
export function ridgePlace(ground: (x: number, z: number) => number): Place | null {
  const s = ridgeSite(); if (!s) return null; const U = MID, V = 70, [x, z] = fromRidge(U, V), y = ground(x, z), yaw = ridgeYaw(1, 0), blocks: Block[] = [], high = (u: number, v: number) => ground(...fromRidge(u, v)) - y;
  // A place turns its blocks by `yaw`, which takes its first axis along u and its third along v.
  const put = (shape: Block['shape'], size: Block['size'], u: number, h: number, v: number, color: string, o: Partial<Block> = {}) => blocks.push({ shape, size, at: [u - U, h, v - V], yaw: 0, pitch: 0, color, ...o });
  // The faces of the giant steps: slabs of rock side by side, upright in front and level on top.
  STAIRS.forEach((t, n) => { const below = n ? STAIRS[n - 1].h : LOW; let u = 42.5; for (let k = 0; u < 82.4; k++) { const w = Math.min(82.5 - u, 5 + hash(k, n, 20) * 5), deep = 3.2 + hash(k, n, 21) * 1.2, top = s.y + t.h - y + 0.04, tall = t.h - below + 2; put('box', [w / 2 - 0.05, tall / 2, deep / 2], u + w / 2, top - tall / 2, t.v + 0.3 * hash(k, n, 22) + deep / 2 - 0.6, STONES[(k + n) % 4]); u += w; } });
  for (const [u, v, tall] of POSTS) { const h = high(u, v); put('cyl', [0.5, tall / 2 + 1, 0], u, h + tall / 2 - 1, v, IRON); put('cyl', [0.75, 0.25, 0], u, h + tall, v, RED); put('cyl', [1.1, 0.4, 0], u, h + 0.1, v, '#8f8a80'); }
  // Two frames carry the ropes of the old bridge.
  for (const v of [GORGE.v0 - 1.5, GORGE.v1 + 1.5]) { for (const k of [-1, 1]) put('box', [0.6, 6, 0.6], GORGE.u + k * (GORGE.half + 2), s.y + GORGE.h - y + 4, v, WOOD); put('box', [GORGE.half + 3.4, 0.5, 0.5], GORGE.u, s.y + GORGE.h - y + 10.5, v, WOOD); }
  // The ring for the stone, painted on boards.
  for (let k = 0; k < 20; k++) { const a = (k / 20) * Math.PI * 2, u = STONE.to.u + Math.cos(a) * STONE.to.r, v = STONE.to.v + Math.sin(a) * STONE.to.r; put('box', [0.35, 0.12, 1.15], u, high(u, v) + 0.1, v, k & 1 ? PALE : RED, { yaw: -a, ghost: true }); }
  // The way in: an arch to drive under, and a tower of logs with a flag to be seen from far along the road.
  for (const k of [-1, 1]) put('cyl', [0.6, 10, 0], U + k * 14.5, high(U + k * 14.5, 6) + 9, 6, WOOD); put('box', [15.5, 1.2, 0.4], U, Math.max(high(U - 14.5, 6), high(U + 14.5, 6)) + 17.8, 6, WOOD);
  const tu = U + 30, tv = 62, g = high(tu, tv); for (const a of [-1, 1]) for (const b of [-1, 1]) put('box', [0.6, 18, 0.6], tu + a * 4, g + 17, tv + b * 4, WOOD); for (const h of [8, 18, 27]) for (const a of [-1, 1]) { put('box', [4.5, 0.4, 0.3], tu, g + h, tv + a * 4, WOOD); put('box', [0.3, 0.4, 4.5], tu + a * 4, g + h, tv, WOOD); }
  put('box', [5.6, 0.5, 5.6], tu, g + 35, tv, '#d8c7a6'); put('cone', [6.5, 2.4, 0], tu, g + 42.5, tv, RED); for (const a of [-1, 1]) for (const b of [-1, 1]) put('box', [0.35, 2.6, 0.35], tu + a * 4.6, g + 38, tv + b * 4.6, WOOD);
  // Boulders at the feet of the rocks.
  for (let k = 0; k < 70; k++) { const u = 30 + hash(k, 1, 30) * 270, v = 120 + hash(k, 2, 30) * 180, r = 0.9 + hash(k, 3, 30) ** 2 * 2.6, h = high(u, v); if (Math.abs(h - (s.y + LOW - y)) > 1.4 || clearOf(u, v) < r + 9) continue; put('ball', [r, 0, 0], u, h + r * 0.25, v, STONES[k % 4], { yaw: k, pitch: k * 2 }); }
  return { id: 'ridge', kind: MEADOW, name: 'Cogbreaker Ridge', ask: 'Six obstacles that strength alone does not get past. Build something for each', x, y, z, r: 40, yaw, flag: [tu - U, g + 45, tv - V], up: -6, pace: 0, blocks };
}
/** How far the nearest track, start or goal is. */
function clearOf(u: number, v: number) { let d = 99; for (const p of PATHS) for (let q = 1; q < p.length; q++) { const [a, b] = p[q - 1], x = p[q][0] - a, z = p[q][1] - b, t = clamp(((u - a) * x + (v - b) * z) / (x * x + z * z), 0, 1); d = Math.min(d, Math.hypot(u - a - x * t, v - b - z * t)); } return d; }
/** The spot on top of an obstacle that counts, if this is one: nobody is set down there. */
export function onTop(x: number, z: number): number { if (!onRidge(x, z)) return -1; const [u, v] = toRidge(x, z); return TRIALS.findIndex(({ goal: g, load }) => !load && outside(u, v, g.u0, g.u1, g.v0, g.v1) < 3); }
/** A board: where its middle is, in the world's own numbers, and which way it looks. */
export interface RidgeBoard { x: number; y: number; z: number; yaw: number; wide: number; text: string; small: string; post: boolean }
export function ridgeBoards(ground: (x: number, z: number) => number): RidgeBoard[] {
  const s = ridgeSite(); if (!s) return []; const [ax, az] = fromRidge(MID, 6), out: RidgeBoard[] = [{ x: ax, y: Math.max(ground(...fromRidge(MID - 14.5, 6)), ground(...fromRidge(MID + 14.5, 6))) + 17.8, z: az, yaw: look(0, -1), wide: 20, text: 'Cogbreaker Ridge', small: 'Strong is not enough here', post: false }];
  for (const { start: q, name, small } of TRIALS) { const [x, z] = fromRidge(q.u + q.du * 5 + q.dv * 14, q.v + q.dv * 5 - q.du * 7.5); out.push({ x, y: ground(x, z) + 5, z, yaw: look(-q.du, -q.dv), wide: 9, text: name, small, post: true }); }
  // Beside the road that leads there: one where it leaves the meadow, and one shortly before the turning.
  const [ex, ez] = fromRidge(MID, 0); let near = 1e9, way: { x: Float64Array; z: Float64Array } | null = null, turn = 0;
  for (const r of roadsIn(ex - 200, ez - 200, ex + 200, ez + 200)) for (let i = 0; i < r.x.length; i++) { const d = Math.hypot(r.x[i] - ex, r.z[i] - ez); if (d < near) { near = d; way = r; turn = i; } } if (!way) return out;
  type Way = NonNullable<typeof way>; const beside = (w: Way, i: number, side: number, small: string) => { const a = w.x[i + 1] - w.x[i], b = w.z[i + 1] - w.z[i], l = Math.hypot(a, b), x = w.x[i] - (b / l) * side, z = w.z[i] + (a / l) * side; out.push({ x, y: ground(x, z) + 5, z, yaw: Math.atan2(-a, -b), wide: 9, text: 'Cogbreaker Ridge', small, post: true }); };
  const back = (from: number, far: number) => { let i = from, d = 0; while (i > 0 && d < far) { d += Math.hypot(way.x[i] - way.x[i - 1], way.z[i] - way.z[i - 1]); i--; } return i; }, long = (w: Way, a: number, b: number) => { let d = 0; for (let i = a; i < b; i++) d += Math.hypot(w.x[i + 1] - w.x[i], w.z[i + 1] - w.z[i]); return d; };
  // That road may have branched off another one: go back along them as far as the meadow.
  let w: Way = way, end = turn, far = 0; for (let n = 0; n < 8 && Math.hypot(w.x[0], w.z[0]) >= 105; n++) { const x = w.x[0], z = w.z[0]; let on: Way | null = null, at = 0, least = 20; far += long(w, 0, end); for (const r of roadsIn(x - 30, z - 30, x + 30, z + 30)) if (r.x[0] !== x || r.z[0] !== z) for (let i = 1; i < r.x.length; i++) { const d = Math.hypot(r.x[i] - x, r.z[i] - z); if (d < least) { least = d; on = r; at = i; } } if (!on) break; w = on; end = at; }
  if (far < 2200 && Math.hypot(w.x[0], w.z[0]) < 105) { let first = 0; while (first < end - 1 && Math.hypot(w.x[first], w.z[first]) < 105) first++; beside(w, first, -17, `${Math.round((far + long(w, first, end)) / 50) * 50} studs along this road`); } beside(way, back(turn, 110), 17, 'Next turning'); return out;
}
/** The turn of a board, whose face is along its third axis. */
const look = (du: number, dv: number) => ridgeYaw(du, dv) + Math.PI / 2;
