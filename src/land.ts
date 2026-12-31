import { clamp, lerp, smooth } from './math.ts';
import { CELLS, CLEAR, EXITS, HEIGHTS, SIZE, STEP, hills, setBeyond } from './world.ts';
export { CLEAR, ROAD_HALF } from './world.ts';

/**
 * The wide land round the meadow, worked out from one number. Pure data, shared by physics, drawing and tests; places are counted from the bench, whatever `frame` says.
 * The same number has to give the same land on every computer, so in here only + - * / and square roots are used: browsers may round sines and powers differently.
 */
export const SEA = -8, REGION = 2000, TILE = 75;
export const KINDS = ['meadow', 'forest', 'mountains', 'desert', 'flats', 'canyons', 'lakes', 'marsh', 'moor'] as const;
export type Kind = typeof KINDS[number];
export const MEADOW = 0, FOREST = 1, MOUNTAINS = 2, DESERT = 3, FLATS = 4, CANYONS = 5, LAKES = 6, MARSH = 7, MOOR = 8;
const MANY = KINDS.length, HALF = SIZE / 2;

let seed = 1; const salt = new Int32Array(64);
/** A number from 0 up to 4294967296 for each whole place. */
export function hash(x: number, z: number, s: number) {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(z, 0x165667b1) ^ salt[s & 63] ^ Math.imul(s, 0x9e3779b1 | 0);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b | 0); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35 | 0); return (h ^ (h >>> 16)) >>> 0;
}
export const chance = (x: number, z: number, s: number) => hash(x, z, s) / 4294967296;
const A = 0.7071067811865476, B1 = 0.9238795325112867, B2 = 0.3826834323650898;
const GX = new Float64Array([1, B1, A, B2, 0, -B2, -A, -B1, -1, -B1, -A, -B2, 0, B2, A, B1]), GZ = new Float64Array([0, B2, A, B1, 1, B1, A, B2, 0, -B2, -A, -B1, -1, -B1, -A, -B2]);
/** Smooth hills and hollows between about -1 and 1. */
export function noise(x: number, z: number, s: number) {
  const ix = Math.floor(x), iz = Math.floor(z), a = x - ix, b = z - iz, u = a * a * a * (a * (a * 6 - 15) + 10), v = b * b * b * (b * (b * 6 - 15) + 10);
  const p = hash(ix, iz, s) >>> 28, q = hash(ix + 1, iz, s) >>> 28, r = hash(ix, iz + 1, s) >>> 28, t = hash(ix + 1, iz + 1, s) >>> 28;
  const n0 = GX[p] * a + GZ[p] * b, n1 = GX[q] * (a - 1) + GZ[q] * b, n2 = GX[r] * a + GZ[r] * (b - 1), n3 = GX[t] * (a - 1) + GZ[t] * (b - 1);
  const m = n0 + (n1 - n0) * u, n = n2 + (n3 - n2) * u; return (m + (n - m) * v) * 1.55;
}
const ridge = (x: number, z: number, s: number) => { const n = noise(x, z, s); return 1 - (n < 0 ? -n : n); };

// ---- regions ------------------------------------------------------------------------------------
/** What lies in the eight directions round the meadow: one of each, shuffled, so everything is within reach in every world. */
const ring = new Int8Array(9), OFTEN = [MEADOW, MEADOW, FOREST, FOREST, MOUNTAINS, MOUNTAINS, MOOR, MOOR, DESERT, FLATS, CANYONS, LAKES, MARSH, DESERT, FLATS, CANYONS];
export function kindOf(i: number, j: number): number {
  if (i >= -1 && i <= 1 && j >= -1 && j <= 1) return ring[(j + 1) * 3 + i + 1];
  return OFTEN[hash(i, j, 1) >>> 28];
}
const centreX = (i: number, j: number) => (i || j ? (i + (chance(i, j, 2) - 0.5) * 0.5) * REGION : 0), centreZ = (i: number, j: number) => (i || j ? (j + (chance(i, j, 3) - 0.5) * 0.5) * REGION : 0);

/** The land at one place, filled in by `sample`. Colours are linear, as light adds up. */
export const at = { h: 0, bare: 0, kind: 0, r: 0, g: 0, b: 0, rockR: 0, rockG: 0, rockB: 0, sandy: 0, road: 999, side: 1, /** how far the nearest bridge is, and how high */ span: 999, deck: 0, w: new Float64Array(MANY) };
const near = new Float64Array(9), kinds = new Int8Array(9);
/** How much of each region there is here. */
function regions(x: number, z: number) {
  const u = x + 300 * noise(x / 1150, z / 1150, 4) + 55 * noise(x / 210, z / 210, 5), v = z + 300 * noise(x / 1150, z / 1150, 6) + 55 * noise(x / 210, z / 210, 7), ci = Math.round(u / REGION), cj = Math.round(v / REGION), { w } = at; w.fill(0);
  let least = 1e9, k = 0, sum = 0;
  for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++, k++) { const dx = centreX(i, j) - u, dz = centreZ(i, j) - v, d = Math.sqrt(dx * dx + dz * dz); near[k] = d; kinds[k] = kindOf(i, j); if (d < least) { least = d; at.kind = kinds[k]; } }
  peak = 0; for (k = 0; k < 9; k++) { const t = 1 - (near[k] - least) / 460; if (t <= 0) continue; const q = t * t * (3 - 2 * t); w[kinds[k]] += q; sum += q; if (kinds[k] === MOUNTAINS && near[k] < 760) { const p = 1 - near[k] / 760; peak = Math.max(peak, p * p); } }
  for (k = 0; k < MANY; k++) w[k] /= sum;
}
let peak = 0;
const stair = (t: number) => 0.34 * smooth(0.05, 0.078, t) + 0.3 * smooth(0.125, 0.145, t) + 0.36 * smooth(0.2, 0.226, t);
/** How high the land of one kind lies. Ripples smaller than the grid it is seen on are left out. */
function relief(kind: number, x: number, z: number, cell: number): number {
  const n = (size: number, s: number) => (size > cell * 2.5 ? noise(x / size, z / size, s) : 0);
  switch (kind) {
    case FOREST: return 16 + 26 * n(560, 10) + 12 * n(200, 11) + 2.4 * n(64, 12) + 0.4 * n(21, 13);
    case MOUNTAINS: { const a = ridge(x / 980, z / 980, 14), m = a * a * (0.45 + 0.55 * ridge(x / 390, z / 390, 15)); return 16 + 235 * m + 34 * a * n(150, 16) + m * (13 * n(62, 17) + 3.4 * n(24, 18)) + 0.8 * n(11, 19) + 200 * peak; }
    case DESERT: { // dunes: a long rise on one side, a steep fall on the other
      const t = (x * 0.8 + z * 0.6 + 95 * noise(x / 380, z / 380, 20)) / 165, f = t - Math.floor(t), high = 0.55 + 0.6 * noise(x / 330, z / 330, 21);
      return 9 + 9 * n(800, 22) + 17 * clamp(high, 0.1, 1) * (f < 0.72 ? smooth(0, 0.74, f) : 1 - smooth(0.7, 1, f)) + 0.35 * n(19, 23); }
    case FLATS: return 1.5 + 0.5 * n(600, 24);
    case CANYONS: { const c = noise(x / 700, z / 700, 25), d = c < 0 ? -c : c; return 3 + 1.2 * n(40, 26) + 0.5 * n(12, 27) + (74 + 16 * n(520, 28)) * stair(d + 0.012 * n(60, 29)); }
    case LAKES: { const i = noise(x / 540, z / 540, 30) + 0.1; return -25 + 52 * (i > 0 ? i : i * 0.3) + 9 * n(170, 31) + 1.6 * n(52, 32); }
    case MARSH: return -6.5 + 2.7 * n(120, 33) + 1.3 * n(38, 34) + 0.35 * n(13, 35);
    case MOOR: return 34 + 46 * n(620, 36) + 25 * n(230, 37) + 4.5 * n(76, 38) + 0.6 * n(17, 39);
    default: return 8 + 15 * n(470, 40) + 7 * n(170, 41) + 1.3 * n(50, 42);
  }
}
/** The lie of the land without any roads. */
function bare(x: number, z: number, cell: number): number {
  const far = Math.sqrt(x * x + z * z), out = (Math.max(x < 0 ? -x : x, z < 0 ? -z : z) + far) / 2, mix = smooth(190, 560, out), { w } = at;
  regions(x, z); let h = 0; if (mix > 0) for (let k = 0; k < MANY; k++) if (w[k] > 0) h += w[k] * relief(k, x, z, cell);
  // Rivers wind through the green country and are level with the sea.
  const wet = (1 - w[MOUNTAINS] - w[FLATS]) * smooth(420, 800, out);
  if (wet > 0) { const n = noise(x / 1700, z / 1700, 43), d = n < 0 ? -n : n; if (d < 0.085) { const bed = SEA - 7; h = lerp(h, h > bed ? lerp(bed, h, smooth(0.012, 0.085, d)) : h, wet); } }
  return mix < 1 ? lerp(hills(x, z), h, mix) : h;
}

// ---- roads --------------------------------------------------------------------------------------
export interface Stop { x: number; z: number; h: number; i: number; j: number; kind: number }
/** A road between two stops: a point every dozen studs, the height it runs at, the height of the land there, and which stretches are bridges (from a point to the next). */
export interface Road { id: string; from: Stop; to: Stop; x: Float64Array; z: Float64Array; h: Float64Array; land: Float64Array; bridge: Uint8Array; bins: number[]; /** steps shared with the tracks of the meadow */ lead: number; box: number[]; /** how near the end of a bridge is, from 1 right there to 0 forty studs off */ shore: Float64Array; planks?: Plank[] }
/** Roads are level a little further out than the railings of a bridge stand, so that both ends of a bridge lie on firm ground. Places were chosen when roads were narrower, and have to stay where they are: `before` still knows that land. */
const BIN = 128, BESIDE = 75, WIDE = CLEAR + 1, WAS = 6.5; let narrow = false;
const stops = new Map<string, Stop>(), roads = new Map<string, Road>(), ready = new Set<number>(), bins = new Map<number, { road: Road; a: number; b: number }[]>();
const binKey = (x: number, z: number) => (x + 0x8000) * 0x10000 + z + 0x8000;
/** Where the roads of a region meet: somewhere low and dry near its middle. */
export function stopOf(i: number, j: number): Stop {
  const id = `${i},${j}`, old = stops.get(id); if (old) return old;
  const x = centreX(i, j), z = centreZ(i, j), kind = kindOf(i, j); let best: Stop | null = null, least = 1e9;
  if (!i && !j) best = { x: 0, z: 0, h: 0, i, j, kind };
  else for (let k = 0; k < 16; k++) { const r = kind === MOUNTAINS ? 420 + (k >> 3) * 130 : 60 + (k >> 3) * 210, u = x + GX[k * 2 & 15] * r, w = z + GZ[k * 2 & 15] * r, h = bare(u, w, 20), cost = h < SEA + 3 ? 500 - h : h; if (cost < least) { least = cost; best = { x: u, z: w, h: Math.max(h, SEA + 4), i, j, kind }; } }
  stops.set(id, best!); return best!;
}
/** The way out straight ahead from the bench runs on without a bend for this many steps, so that whoever just drives forwards is well on the way. */
export const AHEAD = 20;
/** Is this beside that first stretch? Nothing grows there to run into. */
export const avenue = (x: number, z: number) => x > HALF && x < 200 + AHEAD * 12 && z > -23 && z < 23;
const EXIT: Record<string, number> = { '1,0': 0, '0,-1': 1, '-1,0': 2, '0,1': 3 }, STEPS = 9, LANES = 13, SIDEWAYS = 58;
/** Does a road run from this region to the one after it, along x (or along z)? */
const linked = (i: number, j: number, along: boolean) => { const a = !i && !j, b = along ? i === -1 && !j : !i && j === -1; return a || b || chance(i, j, along ? 44 : 45) > 0.16; };
function survey(a: Stop, b: Stop, id: string): Road {
  const home = !a.i && !a.j, exit = home ? EXITS[EXIT[`${b.i},${b.j}`]] : null, on = exit === EXITS[0] ? AHEAD : 0, [ax, az] = exit ? [exit.pts.at(-1)![0] + on * 12, exit.pts.at(-1)![1]] : [a.x, a.z], dx = b.x - ax, dz = b.z - az, long = Math.sqrt(dx * dx + dz * dz), n = Math.max(6, Math.round(long / 115)), nx = -dz / long, nz = dx / long, mid = LANES >> 1;
  // Try a fan of places at each station and keep the easiest way through: not steep, not wet, not crooked.
  const high = new Float64Array((n + 1) * LANES), cost = new Float64Array((n + 1) * LANES).fill(1e9), back = new Int8Array((n + 1) * LANES), px = (s: number, l: number) => ax + (dx * s) / n + nx * (l - mid) * SIDEWAYS, pz = (s: number, l: number) => az + (dz * s) / n + nz * (l - mid) * SIDEWAYS, run = long / n;
  for (let s = 0; s <= n; s++) for (let l = 0; l < LANES; l++) { const off = l > mid ? l - mid : mid - l; if (off <= s && off <= n - s) high[s * LANES + l] = bare(px(s, l), pz(s, l), 30); }
  cost[mid] = 0;
  for (let s = 1; s <= n; s++) for (let l = 0; l < LANES; l++) {
    const off = l > mid ? l - mid : mid - l; if (off > s || off > n - s) continue; const h = high[s * LANES + l], here = (h < SEA + 1 ? 3 : 0) + (h > 90 ? (h - 90) / 70 : 0) + off * 0.03;
    for (let d = -1; d <= 1; d++) { const o = l + d; if (o < 0 || o >= LANES || cost[(s - 1) * LANES + o] > 1e8) continue; const g = (h - high[(s - 1) * LANES + o]) / run / 0.11, c = cost[(s - 1) * LANES + o] + here + g * g + d * d * 0.35; if (c < cost[s * LANES + l]) { cost[s * LANES + l] = c; back[s * LANES + l] = d; } }
  }
  const kx: number[] = [], kz: number[] = []; for (let s = n, l = mid; s >= 0; s--) { kx.unshift(px(s, l)); kz.unshift(pz(s, l)); l += back[s * LANES + l]; }
  const lead = exit ? exit.pts.length - 1 : 0, X: number[] = [], Z: number[] = []; if (exit) for (let i = 0; i < lead; i++) { X.push(exit.pts[i][0]); Z.push(exit.pts[i][1]); }
  for (let i = 0; i < on; i++) { X.push(exit!.pts[lead][0] + i * 12); Z.push(exit!.pts[lead][1]); }
  for (let s = 0; s < n; s++) for (let k = 0; k < STEPS; k++) {
    const t = k / STEPS, p = (v: number[]) => { const p1 = v[s], p2 = v[s + 1], p0 = s ? v[s - 1] : exit ? p1 * 2 - p2 : p1, p3 = s + 2 <= n ? v[s + 2] : p2; return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t); };
    X.push(p(kx)); Z.push(p(kz));
  }
  X.push(b.x); Z.push(b.z);
  const many = X.length, x = Float64Array.from(X), z = Float64Array.from(Z), h = new Float64Array(many), land = new Float64Array(many), bridge = new Uint8Array(many), steep = (k: number) => k === MOUNTAINS || k === MOOR || k === CANYONS, most = (steep(a.kind) || steep(b.kind) ? 0.17 : 0.1) * (run / STEPS);
  for (let i = 0; i < many; i++) { land[i] = bare(x[i], z[i], 8); h[i] = Math.max(land[i], SEA + 5); }
  // Cut through the bumps and fill the dips until nowhere is too steep, then round it off.
  const up = Float64Array.from(h), low = Float64Array.from(h); for (let i = 1; i < many; i++) { up[i] = Math.max(up[i], up[i - 1] - most); low[i] = Math.min(low[i], low[i - 1] + most); } for (let i = many - 2; i >= 0; i--) { up[i] = Math.max(up[i], up[i + 1] - most); low[i] = Math.min(low[i], low[i + 1] + most); }
  const start = exit ? exit.h.at(-1)! : a.h, soft = Float64Array.from(h);
  for (let i = 0; i < many; i++) { let s = 0; for (let k = -7; k <= 7; k++) { const q = clamp(i + k, 0, many - 1); s += up[q] + low[q]; } soft[i] = Math.max(s / 30, SEA + 4); }
  for (let i = 0; i < many; i++) { const a = most * Math.max(0, i - lead), c = most * (many - 1 - i); soft[i] = exit && i <= lead ? exit.h[i] : clamp(clamp(soft[i], start - a, start + a), b.h - c, b.h + c); } // both ends are given
  for (let i = 0; i < many; i++) { const r = Math.min(3, i <= lead ? 0 : i - lead, many - 1 - i); let s = 0; for (let k = -r; k <= r; k++) s += soft[i + k]; h[i] = s / (2 * r + 1); }
  for (let i = lead + 4; i < many - 5; i++) { const deep = Math.min(land[i], land[i + 1]); if (deep < SEA - 0.4 || Math.max(h[i] - land[i], h[i + 1] - land[i + 1]) > 8) bridge[i] = 1; }
  for (let i = lead + 5; i < many - 6; i++) if (!bridge[i] && bridge[i - 1] && (bridge[i + 1] || bridge[i + 2])) bridge[i] = 1; // no single step of bank between two bridges
  const shore = new Float64Array(many); for (let i = 0; i < many; i++) if (bridge[i] !== (i ? bridge[i - 1] : 0)) for (let k = -4; k <= 4; k++) { const q = i + k; if (q >= 0 && q < many) { const u = x[q] - x[i], w = z[q] - z[i]; shore[q] = Math.max(shore[q], 1 - Math.sqrt(u * u + w * w) / 40); } }
  const road: Road = { id, from: a, to: b, x, z, h, land, bridge, bins: [], lead, shore, box: [Math.min(...x), Math.min(...z), Math.max(...x), Math.max(...z)] };
  for (let i = 0; i < many - 1; i++) {
    const x0 = Math.floor((Math.min(x[i], x[i + 1]) - BESIDE) / BIN), x1 = Math.floor((Math.max(x[i], x[i + 1]) + BESIDE) / BIN), z0 = Math.floor((Math.min(z[i], z[i + 1]) - BESIDE) / BIN), z1 = Math.floor((Math.max(z[i], z[i + 1]) + BESIDE) / BIN);
    for (let u = x0; u <= x1; u++) for (let w = z0; w <= z1; w++) { const k = binKey(u, w); let list = bins.get(k); if (!list) bins.set(k, list = []); const e = list.find(q => q.road === road); if (e) e.b = i; else { list.push({ road, a: i, b: i }); list.sort((p, q) => (p.road.id < q.road.id ? -1 : 1)); road.bins.push(k); } }
  }
  return road;
}
/** Every road that may come near a block of land of 500 studs. */
function wanted(bx: number, bz: number): [number, number, boolean][] {
  const x = (bx + 0.5) * 500, z = (bz + 0.5) * 500, ci = Math.round(x / REGION), cj = Math.round(z / REGION), out: [number, number, boolean][] = [];
  for (let i = ci - 2; i <= ci + 1; i++) for (let j = cj - 2; j <= cj + 1; j++) for (const along of [true, false]) {
    if (!linked(i, j, along)) continue; const a = stopOf(i, j), b = along ? stopOf(i + 1, j) : stopOf(i, j + 1), m = 250 + 420;
    if (x > Math.min(a.x, b.x) - m && x < Math.max(a.x, b.x) + m && z > Math.min(a.z, b.z) - m && z < Math.max(a.z, b.z) + m) out.push([i, j, along]);
  }
  return out;
}
function road(i: number, j: number, along: boolean): Road {
  const id = `${i},${j},${along ? 'x' : 'z'}`, old = roads.get(id); if (old) return old;
  const a = stopOf(i, j), b = along ? stopOf(i + 1, j) : stopOf(i, j + 1), r = !b.i && !b.j ? survey(b, a, id) : survey(a, b, id); roads.set(id, r); return r;
}
/** All roads that come within reach of this box. */
export function roadsIn(x0: number, z0: number, x1: number, z1: number): Road[] {
  const out = new Set<Road>(); for (let u = Math.floor(x0 / 500); u <= Math.floor(x1 / 500); u++) for (let w = Math.floor(z0 / 500); w <= Math.floor(z1 / 500); w++) for (const q of wanted(u, w)) { const r = road(...q), [a, b, c, d] = r.box; if (a <= x1 && c >= x0 && b <= z1 && d >= z0) out.add(r); }
  return [...out];
}
const blockKey = (x: number, z: number) => binKey(Math.floor(x / 500), Math.floor(z / 500));
let block = -1;
function lay(x: number, z: number) { const k = blockKey(x, z); if (k === block) return; if (!ready.has(k)) { for (const q of wanted(Math.floor(x / 500), Math.floor(z / 500))) road(...q); ready.add(k); } block = k; }
/** Survey one road ahead of time, so that arriving there costs nothing. Returns whether there was one to do. */
export function prepare(x: number, z: number, reach: number): boolean {
  for (let r = 0; r <= reach; r += 500) for (let u = -r; u <= r; u += 500) for (let w = -r; w <= r; w += 500) {
    if (Math.max(u < 0 ? -u : u, w < 0 ? -w : w) !== r || ready.has(blockKey(x + u, z + w))) continue; const bx = Math.floor((x + u) / 500), bz = Math.floor((z + w) / 500);
    for (const q of wanted(bx, bz)) if (!roads.has(`${q[0]},${q[1]},${q[2] ? 'x' : 'z'}`)) { road(...q); return true; } ready.add(binKey(bx, bz));
  }
  // Forget what lies far behind.
  if (roads.size > 90) { const [id, old] = [...roads].sort((a, b) => aside(b[1], x, z) - aside(a[1], x, z))[0]; roads.delete(id); for (const k of old.bins) { const l = bins.get(k)!.filter(e => e.road !== old); if (l.length) bins.set(k, l); else bins.delete(k); } ready.clear(); block = -1; if (stops.size > 400) stops.clear(); return true; }
  return false;
}
const aside = (r: Road, x: number, z: number) => Math.abs(r.x[r.x.length >> 1] - x) + Math.abs(r.z[r.z.length >> 1] - z);
/** Lays the roads into the land at this place: fills at.road and at.side, and returns the height. */
function paved(x: number, z: number, h: number): number {
  let roof = 1e9; at.road = at.span = 999; const list = bins.get(binKey(Math.floor(x / BIN), Math.floor(z / BIN))); if (!list) return h;
  let keep = 1, sum = 0, all = 0;
  for (const { road: r, a, b } of list) {
    let best = 1e9, high = 0, side = 1, over = 1e9, past = 0, under = 1e9, firm = 0; const X = r.x, Z = r.z;
    for (let i = a; i <= b; i++) {
      const u = X[i + 1] - X[i], w = Z[i + 1] - Z[i], p = x - X[i], q = z - Z[i], raw = (p * u + q * w) / (u * u + w * w), t = raw < 0 ? 0 : raw > 1 ? 1 : raw;
      const e = p - u * t, f = q - w * t, d = e * e + f * f; if (r.bridge[i]) { if (d < over) { over = d; const y = r.h[i] + (r.h[i + 1] - r.h[i]) * t; if (d < at.span * at.span) { at.span = Math.sqrt(d); at.deck = y; } if (!narrow && d < 3600) under = below(y, Math.sqrt(d), Math.min(r.bridge[i - 1] ? 99 : raw * Math.sqrt(u * u + w * w), r.bridge[i + 1] ? 99 : (1 - raw) * Math.sqrt(u * u + w * w))); } } else if (d < best) { best = d; high = r.h[i] + (r.h[i + 1] - r.h[i]) * t; firm = r.shore[i] + (r.shore[i + 1] - r.shore[i]) * t; side = u * q - w * p < 0 ? -1 : 1; past = raw < 0 && r.bridge[i - 1] ? -raw * Math.sqrt(u * u + w * w) : raw > 1 && r.bridge[i + 1] ? (raw - 1) * Math.sqrt(u * u + w * w) : 0; }
    }
    if (under < roof) roof = under;
    if (best > BESIDE * BESIDE) continue; const d = Math.sqrt(best); if (d < at.road) { at.road = d; at.side = side; }
    const gap = h > high ? h - high : high - h, k = narrow ? 1 - smooth(WAS, WAS + 9 + Math.min(gap * 1.8, 58), d) : 1 - smooth(WIDE, WIDE + 9 + Math.min(gap * 1.8, BESIDE - 9.5 - WIDE), past ? d + ((WIDE - WAS) * past) / d : d); keep *= 1 - k; const pull = k * k * (narrow ? 1 : 1 + 400 * firm * firm * (1 - smooth(WIDE - 1, WIDE + 6, d))); sum += pull * high; all += pull; // where a bridge ends its own road has the say, so that no other one makes a step there
  }
  if (all > 0) h = lerp(sum / all, h, keep); return h < roof ? h : roof;
}
/** How high the land may reach at a bridge: up to the road where that runs onto the deck, then falling away under it, and beside it no steeper than a bank. `inn`: how far in from the nearer end. The bank a road ends in reaches no further out under the bridge than it is needed. */
const below = (deck: number, d: number, inn: number) => (inn <= 0 ? 1e9 : deck - Math.min(inn * 0.04, 0.16) - clamp((inn - 5) * 0.5, 0, 2.6) + Math.max(0, d - DECK_HALF - 1.5) * 1.1);
/** The land as it lay while roads were narrow, for choosing where places stand. */
export function before(x: number, z: number): number { narrow = true; const h = sample(x, z, 2.5, false); narrow = false; return h; }

// ---- colours ------------------------------------------------------------------------------------
const part = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)), rgb = (hex: string) => [1, 3, 5].map(i => part(parseInt(hex.slice(i, i + 2), 16) / 255));
const TURF = ['#7d9159', '#5c7447', '#8b9068', '#d8b880', '#e3ddcf', '#bd8354', '#7b8f5a', '#6c7146', '#868a55'].map(rgb), ALT = ['#9d9766', '#4c6540', '#75805a', '#cba46c', '#d3ccba', '#a99058', '#909a62', '#5d5b40', '#8c7a68'].map(rgb), ROCK = ['#a0988a', '#8d887c', '#8d8880', '#b98f62', '#b8ae9c', '#a65f3d', '#9b9486', '#7c7666', '#8b8780'].map(rgb), SAND = [0, 0, 0.1, 1, 0.3, 0.65, 0, 0.15, 0];
const SHORE = rgb('#cdbb8c'), BED = rgb('#5d6a55'), SNOW = rgb('#f1f4f6'), CANOPY = rgb('#3d5c37');
/** Everything about one place: height, roads, colours. `cell` is the size of the grid it will be drawn on. */
export function sample(x: number, z: number, cell: number, colour = true): number {
  const inside = x >= -HALF && x <= HALF && z >= -HALF && z <= HALF; let h: number;
  if (inside && !colour) return at.h = HEIGHTS[Math.round((x + HALF) / STEP) * (CELLS + 1) + Math.round((z + HALF) / STEP)];
  h = at.bare = bare(x, z, cell); if (cell < 40) { lay(x, z); h = paved(x, z, h); } else at.road = at.span = 999;
  if (inside) h = HEIGHTS[Math.round((x + HALF) / STEP) * (CELLS + 1) + Math.round((z + HALF) / STEP)];
  at.h = h; if (!colour) return h;
  const { w } = at, patch = smooth(-0.35, 0.45, noise(x / 230, z / 230, 46) + 0.4 * noise(x / 70, z / 70, 47)); let r = 0, g = 0, b = 0, p = 0, q = 0, s = 0, sandy = 0;
  for (let k = 0; k < MANY; k++) if (w[k] > 0) { const t = w[k] * (1 - patch), u = w[k] * patch, T = TURF[k], O = ALT[k], R = ROCK[k]; r += T[0] * t + O[0] * u; g += T[1] * t + O[1] * u; b += T[2] * t + O[2] * u; p += R[0] * w[k]; q += R[1] * w[k]; s += R[2] * w[k]; sandy += SAND[k] * w[k]; }
  const toward = (c: number[], t: number) => { r = lerp(r, c[0], t); g = lerp(g, c[1], t); b = lerp(b, c[2], t); };
  if (cell > 15 && w[FOREST] > 0) toward(CANOPY, w[FOREST] * (cell > 30 ? 0.7 : 0.45)); // from far off a wood is the colour of its leaves
  if (h > 200) { const t = smooth(215, 275, h + 22 * noise(x / 90, z / 90, 48)); toward(SNOW, t); p = lerp(p, 0.42, t * 0.5); q = lerp(q, 0.43, t * 0.5); s = lerp(s, 0.45, t * 0.5); }
  if (h < SEA + 3 && !inside) { const t = 1 - smooth(SEA + 1, SEA + 3, h); toward(SHORE, t * (1 - 0.8 * w[MARSH])); sandy = Math.max(sandy, t * 0.8); if (h < SEA) toward(BED, smooth(0, 5, SEA - h)); }
  at.r = r; at.g = g; at.b = b; at.rockR = p; at.rockG = q; at.rockB = s; at.sandy = sandy; return h;
}

// ---- the ground as physics feels it ---------------------------------------------------------------
const N = TILE / STEP + 1, tiles = new Map<number, Float32Array>();
/** The heights of one square of 75 studs, x first as the physics wants them. The meadow is exactly sixteen of these squares, from -2 to 1. */
export function tile(i: number, j: number): Float32Array {
  const k = binKey(i, j), old = tiles.get(k); if (old) return old;
  const t = new Float32Array(N * N); for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) t[a * N + b] = sample(i * TILE + a * STEP, j * TILE + b * STEP, STEP, false);
  if (tiles.size >= 200) for (const q of [...tiles.keys()].slice(0, 60)) tiles.delete(q);
  tiles.set(k, t); return t;
}
/** Exact height of the ground anywhere, split into the same triangles as the drawing and the physics. */
export function landAt(x: number, z: number): number {
  const i = Math.floor(x / TILE), j = Math.floor(z / TILE), t = tiles.get(binKey(i, j)), u = (x - i * TILE) / STEP, v = (z - j * TILE) / STEP, a = Math.min(N - 2, Math.floor(u)), b = Math.min(N - 2, Math.floor(v)), f = u - a, g = v - b;
  const y = (p: number, q: number) => (t ? t[p * N + q] : Math.fround(sample(i * TILE + p * STEP, j * TILE + q * STEP, STEP, false)));
  if (f + g < 1) { const p = y(a, b); return p + f * (y(a + 1, b) - p) + g * (y(a, b + 1) - p); }
  const s = y(a + 1, b + 1); return s + (1 - f) * (y(a, b + 1) - s) + (1 - g) * (y(a + 1, b) - s);
}
setBeyond(landAt);

/** Bridges carry their road over water and gaps: a plank for every step, in world places. `ends`: where it begins and ends, and which way is across there. Neighbours share their ends, so a deck that bends has neither gaps nor corners sticking out. */
export interface Plank { x: number; y: number; z: number; long: number; yaw: number; pitch: number; first: boolean; last: boolean; k: number; ends: [Joint, Joint]; legs: { x: number; z: number; foot: number; top: number }[] }
interface Joint { x: number; y: number; z: number; u: number; w: number }
/** Half the width of a deck. The railings stand on its edges and leave CLEAR to each side of the middle. */
export const RAIL = { in: CLEAR, out: CLEAR + 0.5, high: 1.6 }, DECK_HALF = RAIL.out + 0.15, SLAB = 0.7;
/** Three beams run along under the deck, and every third plank rests on a pair of legs with a beam across. All in studs from the middle, or down from the deck. */
export const BEAMS = [-9, 0, 9], BEAM = { half: 0.55, down: 2 }, LEG = { off: 9, r: 1.15 }, HEAD = { along: 0.9, out: 10.8, down: 3.3 };
export function planks(r: Road): Plank[] {
  if (r.planks) return r.planks; const { x: X, z: Z, h: H } = r, out: Plank[] = [], joint = (i: number): Joint => {
    const n = (k: number) => { const u = X[k + 1] - X[k], w = Z[k + 1] - Z[k], l = Math.sqrt(u * u + w * w); return [-w / l, u / l]; }, [a, b] = n(i - 1), [c, d] = n(i), k = 1 + a * c + b * d; return { x: X[i], y: H[i] + 0.02, z: Z[i], u: (a + c) / k, w: (b + d) / k };
  };
  for (let i = 0; i < r.bridge.length - 1; i++) if (r.bridge[i]) {
    const u = X[i + 1] - X[i], w = Z[i + 1] - Z[i], v = H[i + 1] - H[i], flat = Math.sqrt(u * u + w * w), x = X[i] + u / 2, y = H[i] + v / 2, z = Z[i] + w / 2, legs: Plank['legs'] = [];
    if (i % 3 === 0) for (const s of [-1, 1]) { const a = x - (w / flat) * LEG.off * s, b = z + (u / flat) * LEG.off * s, foot = sample(a, b, STEP, false), top = y - HEAD.down + 0.1; if (top - foot > 0.4) legs.push({ x: a, z: b, foot: foot - 2.5, top }); }
    out.push({ x, y, z, long: Math.sqrt(flat * flat + v * v), yaw: Math.atan2(-w, u), pitch: Math.atan2(v, flat), first: !r.bridge[i - 1], last: !r.bridge[i + 1], k: i, ends: [joint(i), joint(i + 1)], legs });
  }
  return r.planks = out;
}
/** The eight corners of a piece of bridge that runs along with a plank, counted from its middle: from `a` to `b` across, between `low` and `high` over the deck, and from `s` to `t` of its length. First the four at the bottom. */
export function piece(p: Plank, a: number, b: number, low: number, high: number, s = 0, t = 1): Float32Array {
  const [e, f] = p.ends, out = new Float32Array(24); let n = 0;
  for (const y of [low, high]) for (const [k, q] of [[s, a], [s, b], [t, b], [t, a]]) { out[n++] = lerp(e.x + e.u * q, f.x + f.u * q, k) - p.x; out[n++] = lerp(e.y, f.y, k) + y - p.y; out[n++] = lerp(e.z + e.w * q, f.z + f.w * q, k) - p.z; }
  return out;
}
/** What of a plank can be bumped into, apart from its legs. */
export const solids = (p: Plank): Float32Array[] => [piece(p, -DECK_HALF, DECK_HALF, -SLAB, 0), ...[-1, 1].map(s => piece(p, s * RAIL.in, s * RAIL.out, 0, RAIL.high)), ...BEAMS.map(o => piece(p, o - BEAM.half, o + BEAM.half, -BEAM.down, -SLAB)), ...(p.legs.length ? [head(p)] : [])];
export const head = (p: Plank) => piece(p, -HEAD.out, HEAD.out, -HEAD.down, -BEAM.down, 0.5 - HEAD.along / p.long, 0.5 + HEAD.along / p.long);

/** Which world this is. Everything worked out before is forgotten. */
export function setWorld(n: number) {
  seed = n >>> 0; let s = seed; for (let i = 0; i < 64; i++) { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; salt[i] = t ^ (t >>> 14); }
  const bag = [FOREST, MOUNTAINS, DESERT, FLATS, CANYONS, LAKES, MARSH, MOOR]; for (let i = 7; i > 0; i--) { const j = hash(i, 0, 0) % (i + 1); [bag[i], bag[j]] = [bag[j], bag[i]]; }
  for (let k = 0, b = 0; k < 9; k++) ring[k] = k === 4 ? MEADOW : bag[b++];
  stops.clear(); roads.clear(); ready.clear(); bins.clear(); tiles.clear(); block = -1;
}
export const world = () => seed;
setWorld(1);
