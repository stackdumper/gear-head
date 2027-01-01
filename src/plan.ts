import { clamp, lerp, smooth } from './math.ts';
import { HALF, ROUND, onto } from './round.ts';
import { rng } from './world.ts';
import { weave } from './weave.ts';
import type { Weave } from './weave.ts';
import { SORTS } from './styles.ts';
import type { Mark, Sort, Style } from './styles.ts';

/**
 * The plan of a whole world, worked out once from its number and then only looked up by terrain.ts. It goes the way a land comes about:
 * provinces first, sea and land and ranges of mountains; then wind that carries rain over them, and from that which country lies where; then water runs down and cuts the valleys,
 * until every slope fits the water that comes down it; and last rivers, lakes, canyons and landmarks, each where the land has room for it.
 * It is done in small steps, so that whoever asks can do something else in between. Only + - * / and square roots, as in land.ts.
 */
export const SEA = -8, /** the fine grid: heights and rivers */ N = 512, CELL = ROUND / N, /** the wide grid: climate and countries */ W = 128, WIDE = ROUND / W;
const M = N - 1, WM = W - 1;
/** What the wide grid keeps for each of its points. */
export const WARM = 0, WET = 1, HILLS = 2, PLATEAU = 3, DUNE = 4, MESA = 5, CLIFF = 6, RED = 7, ASH = 8, BOG = 9, RANGE = 10, PAN = 11, CRAG = 12, LEDGE = 13, KNOB = 14, FIELDS = 15;
export interface Province { x: number; z: number; /** how much land it is: below 0 it lies under the sea */ lift: number; range: number; sort: Sort; warm: number; wet: number; /** how far it is to the next one, about */ size: number; /** two numbers that tell it from all others; home has 0 and 0 */ i: number; j: number }
export interface Landmark { mark: Mark; x: number; z: number; r: number; high: number; base: number; turn: [number, number]; seed: number }
/** One stretch of river takes this many numbers: where it begins, how far it goes, 1 / length², half width and how it grows, level and how it falls, wet or dry, how deep, and how wide the flat ground beside it is. */
export const STRETCH = 13;
/** How far from a river its valley may reach. */
export const REACH = 170;
export interface Plan {
  world: number; style: Style; weave: Weave; provinces: Province[]; marks: Landmark[]; /** landmarks by squares of 1,200 studs */ about: Landmark[][];
  high: Float32Array; /** how far it is to the next canyon, in widths of it: 0 in the river, 1 at the rim */ rim: Float32Array; wide: Float32Array;
  /** 0, or the number of the lake that this cell belongs to or lies beside */ lake: Uint8Array; /** how many cells it is to that lake */ off: Uint8Array; lakes: number[];
  /** where the water of every cell goes, how much land drains through it (in cells), and how much of it is rain */ to: Int32Array; drain: Float32Array; rain: Float32Array; level: Float32Array; river: Uint8Array;
  rivers: Float32Array; first: Int32Array; list: Uint16Array; /** in bytes */ memory: number;
}
const SEVEN = 7;
/** A direction of length one, from a number that goes from 0 to 8 once round. */
const toward = (t: number): [number, number] => { t -= Math.floor(t / 8) * 8; const s = Math.floor(t / 2), f = t - s * 2 - 1, l = Math.sqrt(1 + f * f), a = 1 / l, b = f / l; return s === 0 ? [a, b] : s === 1 ? [-b, a] : s === 2 ? [-a, -b] : [b, -a]; };
const NX = [1, -1, 0, 0, 1, 1, -1, -1], NZ = [0, 0, 1, -1, 1, -1, 1, -1], far = (x: number, z: number) => Math.sqrt(x * x + z * z);

// ---- water on a grid ------------------------------------------------------------------------------
/** A square grid of heights that comes round, and the water on it. */
class Basin {
  n: number; cell: number; h: Float32Array; /** cells that stay as they are, because water ends there */ end: Uint8Array; to: Int32Array; drain: Float32Array; order: Int32Array; jx: Float32Array; jz: Float32Array; count = 0; private head: Int32Array; private next: Int32Array;
  constructor(n: number, w: Weave) {
    const k = n * n; this.n = n; this.cell = ROUND / n; this.h = new Float32Array(k); this.end = new Uint8Array(k); this.to = new Int32Array(k); this.drain = new Float32Array(k); this.order = new Int32Array(k); this.head = new Int32Array(k); this.next = new Int32Array(k); this.jx = new Float32Array(k); this.jz = new Float32Array(k);
    for (let i = 0; i < k; i++) { this.jx[i] = (w.luck(i & (n - 1), (i / n) | 0, 60) - 0.5) * 0.84; this.jz[i] = (w.luck(i & (n - 1), (i / n) | 0, 61) - 0.5) * 0.84; } // no river runs along the rows of a grid
  }
  /** Fills every hollow without a way out up to its rim, so that water can run off from everywhere. Cells are taken lowest first, from slots a quarter of a stud apart. */
  fill() {
    const { n, h, end, next } = this, slots = 8192, top = new Int32Array(slots).fill(-1), seen = new Uint8Array(n * n), low = SEA - 130, slot = (y: number) => clamp(((y - low) * 4) | 0, 0, slots - 1), m = n - 1;
    for (let i = 0; i < n * n; i++) if (end[i]) { seen[i] = 1; const s = slot(h[i]); next[i] = top[s]; top[s] = i; }
    for (let s = 0; s < slots; s++) while (top[s] >= 0) { const i = top[s]; top[s] = next[i]; const x = i & m, z = (i / n) | 0; for (let d = 0; d < 8; d++) { const j = ((z + NZ[d]) & m) * n + ((x + NX[d]) & m); if (seen[j]) continue; seen[j] = 1; if (h[j] < h[i] + 0.03) h[j] = h[i] + 0.03; const q = Math.max(s, slot(h[j])); next[j] = top[q]; top[q] = j; } }
  }
  /** Where the water of each cell runs: down the steepest way. */
  flow() {
    const { n, h, end, to, jx, jz } = this, m = n - 1;
    for (let z = 0, i = 0; z < n; z++) for (let x = 0; x < n; x++, i++) { if (end[i]) { to[i] = i; continue; } let best = 0, k = i; const y = h[i], a = jx[i], b = jz[i];
      for (let d = 0; d < 8; d++) { const j = ((z + NZ[d]) & m) * n + ((x + NX[d]) & m), fall = y - h[j]; if (fall <= 0) continue; const u = NX[d] + jx[j] - a, v = NZ[d] + jz[j] - b, s = (fall * fall) / (u * u + v * v); if (s > best) { best = s; k = j; } } to[i] = k; }
  }
  /** From the mouths up: every cell after the one its water goes to. */
  sort() {
    const { n, to, head, next, order } = this, k = n * n; head.fill(-1); let a = 0, b = 0; for (let i = 0; i < k; i++) { const t = to[i]; if (t === i) order[b++] = i; else { next[i] = head[t]; head[t] = i; } }
    while (a < b) for (let j = head[order[a++]]; j >= 0; j = next[j]) order[b++] = j; this.count = b;
  }
  /** How much comes down through each cell, if `from` says what falls on each, or 1 on all. */
  gather(out: Float32Array, from: Float32Array | null = null) { const { to, order } = this; if (from) out.set(from); else out.fill(1); for (let k = this.count - 1; k >= 0; k--) { const i = order[k], t = to[i]; if (t !== i) out[t] += out[i]; } }
  /** The land as running water would leave it: the more comes down, the gentler the slope. `rise`: how fast the ground is pushed up there, `most`: no steeper than this. */
  cut(rise: Float32Array, most: Float32Array) {
    const { n, h, to, order, drain, jx, jz, cell } = this, m = n - 1, k2 = cell / CELL;
    for (let k = 0; k < this.count; k++) { const i = order[k], t = to[i]; if (t === i) continue; let u = (t & m) - (i & m), v = ((t / n) | 0) - ((i / n) | 0); if (u > 1) u -= n; else if (u < -1) u += n; if (v > 1) v -= n; else if (v < -1) v += n; u += jx[t] - jx[i]; v += jz[t] - jz[i];
      const q = rise[i], s = q / (Math.sqrt(drain[i]) * k2) + (q < 0.04 ? q * 0.1 : 0.004), long = Math.sqrt(u * u + v * v) * cell, low = h[t] < SEA + 2 ? SEA + 2 : h[t]; h[i] = low + Math.max(0.02, (s < most[i] ? s : most[i]) * long); } // even the first step ashore is dry
  }
}
/** Twice as fine, straight in between. */
function finer(a: Float32Array, n: number, out: Float32Array) { const m = n - 1; for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) { const p = a[z * n + x], q = a[z * n + ((x + 1) & m)], r = a[((z + 1) & m) * n + x], s = a[((z + 1) & m) * n + ((x + 1) & m)], k = z * 4 * n + x * 2; out[k] = p; out[k + 1] = (p + q) / 2; out[k + 2 * n] = (p + r) / 2; out[k + 2 * n + 1] = (p + q + r + s) / 4; } }

// ---- the plan ------------------------------------------------------------------------------------
export function plan(world: number, style: Style): Plan { const g = planning(world, style); for (;;) { const s = g.next(); if (s.done) return s.value; } }
/** The same a step at a time. None takes longer than a few thousandths of a second. */
export function* planning(world: number, style: Style): Generator<string, Plan> {
  const w = weave(Math.imul(world, 64) + style.salt), R = rng(Math.imul(world, 64) + style.salt + 977), { noise, heap } = w, G = style.side, isles = style.isles;

  // Provinces. Home is small, with seven others close round it and nine round those, so that whoever drives for a minute is in another country; and then one in every square of a loose grid, larger, for long journeys.
  const P: Province[] = [], found = (x: number, z: number, size: number, i: number, j: number) => P.push({ i, j, x: onto(x), z: onto(z), size, lift: isles ? -0.1 + R() * 0.6 : 0.5 + R() * 0.3, range: 0, sort: 'plains', warm: 0.5, wet: 0.5 });
  found(0, 0, 1700, 0, 0); const turned = R() * 8, flip = R() < 0.5 ? 1 : -1, circle = (many: number, r0: number, r1: number, size: number, j: number) => { const from = R() * 8; for (let k = 0; k < many; k++) { const [u, v] = toward(from + ((k + (R() - 0.5) * 0.4) * 8) / many), r = r0 + (r1 - r0) * R(); found(u * r, v * r, size, k + 1, j); } };
  circle(SEVEN, 1850, 2250, 1800, 100); circle(9, 3700, 4500, 2800, 101); for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) { const g = ROUND / G, x = onto((i + 0.5 + (R() - 0.5) * 0.55) * g), z = onto((j + 0.5 + (R() - 0.5) * 0.55) * g); if (far(x, z) > 6600) found(x, z, g, i + 1, j + 1); }
  const home = P[0], ring = P.slice(1, SEVEN + 1), next = P.slice(SEVEN + 1, SEVEN + 10), close = new Map(P.map(p => [p, P.filter(q => q !== p && far(onto(q.x - p.x), onto(q.z - p.z)) < (p.size + q.size) * 0.68)])), around = (p: Province) => close.get(p)!; home.lift = isles ? 0.45 : 0.7;
  ring.forEach((p, k) => { const s = style.ring[((k * flip + Math.floor(turned)) % SEVEN + SEVEN) % SEVEN]; if (s) { p.sort = s; if (isles) p.lift = 0.42; } else p.lift = -0.5; });
  if (style.sea) { // the sea begins a few minutes from home, and spreads from there
    const sea: Province[] = [next[Math.floor(R() * next.length)]]; for (let t = 0; sea.length < style.sea && t < 2000; t++) { const p = sea[Math.floor(R() * sea.length)], all = around(p), q = all[Math.floor(R() * all.length)]; if (q && q !== home && !ring.includes(q) && !sea.includes(q) && (!next.includes(q) || R() < 0.3)) sea.push(q); } for (const p of sea) p.lift = -0.75;
  }
  // Ranges of mountains run from province to province, never straight back.
  const spine: number[][] = [], taken = new Set<Province>([home, ...ring]); const firsts: Province[] = [];
  style.ranges.forEach((many, r) => {
    const free = P.filter(p => p.lift > -0.5 && !taken.has(p) && (r < style.close) === next.includes(p)); if (!free.length) return; let p = free[Math.floor(R() * free.length)]; if (firsts.length && r < style.close) p = free.reduce((a, b) => { const d = (q: Province) => Math.min(...firsts.map(o => far(q.x - o.x, q.z - o.z))); return d(b) > d(a) ? b : a; }); firsts.push(p); /* the second on the other side of home */ const way = [p]; taken.add(p); p.lift = Math.max(p.lift, 0.35);
    while (way.length < many) { const q = way.at(-2), on = around(p).filter(o => !taken.has(o) && o.lift > -0.5).map(o => { const u = onto(o.x - p.x), v = onto(o.z - p.z), l = far(u, v), a = q ? onto(p.x - q.x) : 0, b = q ? onto(p.z - q.z) : 0; return { o, k: q ? (u * a + v * b) / l / far(a, b) + R() * 0.7 : R() }; }).sort((a, b) => b.k - a.k)[0]; if (!on || (q && on.k < -0.2)) break; p = on.o; way.push(p); taken.add(p); p.lift = Math.max(p.lift, 0.35); }
    for (const p of way) p.range = 1;
    // a point every few hundred studs, and how strong it is there: weaker towards the ends
    const line: [number, number][] = [[way[0].x, way[0].z]]; for (let i = 1; i < way.length; i++) line.push([line[i - 1][0] + onto(way[i].x - way[i - 1].x), line[i - 1][1] + onto(way[i].z - way[i - 1].z)]);
    const a = R() - 0.5, b = R() - 0.5, l = far(a, b) || 1, size = p.size, ext = size * 0.3, first = line[0], last = line.at(-1)!, d0 = line.length > 1 ? [first[0] - line[1][0], first[1] - line[1][1]] : [(a / l) * size, (b / l) * size], d1 = line.length > 1 ? [last[0] - line.at(-2)![0], last[1] - line.at(-2)![1]] : [(-a / l) * size, (-b / l) * size], e0 = far(d0[0], d0[1]), e1 = far(d1[0], d1[1]);
    const ctl = [[first[0] + (d0[0] / e0) * ext, first[1] + (d0[1] / e0) * ext], ...line, [last[0] + (d1[0] / e1) * ext, last[1] + (d1[1] / e1) * ext]], n = (ctl.length - 1) * 14;
    for (let k = 0; k <= n; k++) { const t = k / 14, i = Math.min(ctl.length - 2, Math.floor(t)), f = t - i, c = (q: number) => { const p1 = ctl[i][q], p2 = ctl[i + 1][q], p0 = i ? ctl[i - 1][q] : p1 * 2 - p2, p3 = i + 2 < ctl.length ? ctl[i + 2][q] : p2 * 2 - p1; return 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f * f * f); }, x = c(0), z = c(1); spine.push([x, z, smooth(0, 0.16, Math.min(k, n - k) / n) * (0.82 + 0.3 * noise(x, z, 2400, 1))]); }
  });
  yield 'provinces';

  // On the wide grid: how much of each province there is, land or sea, and the ranges.
  const wide = new Float32Array(W * W * FIELDS), much = new Float32Array(W * W * P.length), land = new Float32Array(W * W), wall = new Float32Array(W * W), blend = isles ? 0.2 : 0.24;
  for (let b = 0, k = 0; b < W; b++) { for (let a = 0; a < W; a++, k++) {
    const x = onto(a * WIDE), z = onto(b * WIDE), r = far(x, z), bend = smooth(700, 4200, r), u = x + bend * (1100 * noise(x, z, 4800, 2) + 700 * noise(x, z, 2400, 7)) + 330 * smooth(600, 1500, r) * noise(x, z, 1200, 3), v = z + bend * (1100 * noise(x, z, 4800, 4) + 700 * noise(x, z, 2400, 11)) + 330 * smooth(600, 1500, r) * noise(x, z, 1200, 5); let least = 1e9, sum = 0, lift = 0, size = 1;
    for (let i = 0; i < P.length; i++) { const d = far(onto(u - P[i].x), onto(v - P[i].z)); much[k * P.length + i] = d; if (d < least) { least = d; size = P[i].size; } }
    for (let i = 0; i < P.length; i++) { const t = Math.max(0, 1 - (much[k * P.length + i] - least) / (blend * size)), q = t * t * (3 - 2 * t); much[k * P.length + i] = q; sum += q; } for (let i = 0; i < P.length; i++) lift += (much[k * P.length + i] /= sum) * P[i].lift;
    if (isles) lift -= 0.95 * smooth(size * 0.24, size * 0.66, least) * smooth(850, 1800, r); // every province is an island of its own, and some hang together
    let m = 0; for (const s of spine) { const d = far(onto(x - s[0]), onto(z - s[1])); if (d < style.broad * 1.6) { const t = 1 - d / (style.broad * (1 + 0.35 * noise(x, z, 2400, 6))); if (t > 0) m = Math.max(m, s[2] * t * (2 - t)); } } wall[k] = m * smooth(1000, 2300, r);
    land[k] = lift + style.ragged * 0.42 * heap(x, z, 4800, 8, 3) + (isles ? 0 : 1.25 * smooth(0.4, 0.85, noise(x, z, 2400, 29) + 0.45 * noise(x, z, 1200, 30) + 0.25 * noise(x, z, 600, 31)) * (1 - smooth(-0.6, -0.3, lift))) + (isles ? 0.75 : 0.35) * wall[k] + (isles ? 0.75 : 1.3) * (1 - smooth(isles ? 800 : 2000, isles ? 1600 : 3800, r * (1 + 0.3 * noise(x, z, 2400, 25) + 0.3 * noise(x, z, 1200, 26))));
  } if (b % 8 === 7) yield 'land'; }

  yield 'land';
  // Warm to one side and cold to the other, and the wind carries rain from the sea, which falls where the land rises.
  const south = R() < 0.5 ? 1 : -1, wind = R() < 0.5 ? 1 : -1, drift = R() < 0.5 ? 1 : 0; let damp = new Float32Array(W * W);
  for (let b = 0; b < W; b++) { let q = 0.6, was = 0; for (let s = 0; s < W * 2; s++) { const a = wind > 0 ? s & WM : (-s) & WM, k = ((b + (drift ? s >> 1 : 0)) & WM) * W + a, sea = land[k] < 0, y = sea ? 0 : 0.12 + wall[k] * 1.1, rise = y - was; was = y; if (sea) { q += (1 - q) * 0.13; damp[k] = q * 0.8; } else { const fall = q * Math.min(0.5, 0.014 + Math.max(0, rise) * 0.55); q -= fall; damp[k] = Math.min(1, q * 0.66 + fall * 5); } } }
  for (let t = 0; t < 3; t++) { const o = new Float32Array(W * W); for (let b = 0; b < W; b++) for (let a = 0; a < W; a++) { let s = 0; for (let d = -1; d <= 1; d++) for (let e = -1; e <= 1; e++) s += damp[((b + d * (t + 1)) & WM) * W + ((a + e) & WM)]; o[b * W + a] = s / 9; } damp = o; }
  { let s = 0, k = 0; for (let i = 0; i < W * W; i++) if (land[i] > 0) { s += damp[i]; k++; } const by = 0.46 - s / Math.max(1, k); for (let i = 0; i < W * W; i++) damp[i] = clamp(0.46 + (damp[i] + by - 0.46) * 1.25, 0.02, 1); } // no world is all desert or all wood
  const heat = new Float32Array(W * W); for (let b = 0, k = 0; b < W; b++) for (let a = 0; a < W; a++, k++) { const t = b / W, u = t < 0.25 ? t * 4 : t < 0.75 ? 2 - t * 4 : t * 4 - 4; heat[k] = 0.5 + 0.28 * south * u * (1.5 - 0.5 * u * u) + 0.14 * noise(onto(a * WIDE), onto(b * WIDE), 4800, 12); }
  // Which country lies where: the driest province gets the driest one, and so on.
  const dry: Province[] = [], n0 = P.length; P.forEach((p, i) => { let s = 0, a = 0, b = 0; for (let k = 0; k < W * W; k += 3) { const q = much[k * n0 + i]; if (land[k] > 0) { s += q; a += q * damp[k]; b += q * heat[k]; } } p.wet = s ? a / s : 0.6; p.warm = s ? b / s : 0.5; if (p !== home && !ring.includes(p) && p.lift > -0.5) dry.push(p); });
  for (const p of dry) p.wet += (R() - 0.5) * 0.3; /* but not so strictly that neighbours are alike */ dry.sort((a, b) => a.wet - b.wet - 0.25 * (a.warm - b.warm)); dry.forEach((p, k) => { p.sort = style.deck[dry.length > 1 ? Math.round((k * (style.deck.length - 1)) / (dry.length - 1)) : 0]; }); home.sort = 'plains';
  yield 'climate';
  const rise0 = new Float32Array(W * W), dips: [number, number, number][] = P.filter(p => p.sort === 'salt').map(p => [p.x, p.z, 900 + R() * 300]);
  for (let k = 0; k < W * W; k++) {
    if (k % 4096 === 4095) yield 'countries'; const o = k * FIELDS, x = onto((k & WM) * WIDE), z = onto(((k / W) | 0) * WIDE), r = far(x, z), near = 1 - smooth(430, 880, r), m = wall[k]; let wet = damp[k], warm = heat[k] + style.warm, rise = 0;
    for (let i = 0; i < n0; i++) { const q = much[k * n0 + i]; if (q < 0.001) continue; const s = SORTS[P[i].sort]; rise += q * s.rise; wide[o + HILLS] += q * s.hills; wide[o + PLATEAU] += q * (s.plateau ?? 0); wide[o + DUNE] += q * (s.dune ?? 0); wide[o + MESA] += q * (s.mesa ?? 0); wide[o + RED] += q * (s.red ?? 0); wide[o + ASH] += q * (s.ash ?? 0); wide[o + BOG] += q * (s.bog ?? 0); wide[o + CLIFF] += q * (s.cliff ?? 0.25); wide[o + PAN] += q * (P[i].sort === 'salt' ? 1 : 0); wide[o + CRAG] += q * (s.crag ?? 0); wide[o + LEDGE] += q * (s.step ?? 0); wide[o + KNOB] += q * (s.knob ?? 0); wet += q * (s.wet - damp[k]) * 0.75; warm += q * (s.warm ?? 0); }
    for (const f of [PLATEAU, DUNE, MESA, ASH, BOG, PAN, CRAG, LEDGE]) wide[o + f] *= (1 - near) * (1 - smooth(0.05, 0.4, m)); wide[o + RED] *= 1 - near;
    wide[o + WARM] = lerp(warm - 0.14 * m, 0.52, near * 0.8); wide[o + WET] = clamp(lerp(wet + style.wet, 0.4 + 0.6 * style.wet, smooth(1900, 900, r) * 0.9), 0, 1); wide[o + RANGE] = m; wide[o + HILLS] *= style.hills * (1 - 0.6 * smooth(0.1, 0.6, m)); wide[o + HILLS] = lerp(wide[o + HILLS], Math.max(isles ? 1.35 : 1, wide[o + HILLS]), smooth(1900, 1100, r)); wide[o + KNOB] = Math.max(wide[o + KNOB], 0.8 * smooth(1900, 1100, r)) * lerp(1, 0.4, near); wide[o + CRAG] = Math.max(wide[o + CRAG], 0.75 * smooth(1900, 1000, r) * (1 - near));
    wide[o + CLIFF] = clamp(wide[o + CLIFF] * 1.6 * smooth(-0.25, 0.45, noise(x, z, 2400, 13)) + 0.5 * smooth(0.1, 0.5, m), 0, 1) * (1 - near);
    rise0[k] = (rise * (1 + 0.5 * noise(x, z, 2400, 14)) * (1 - near) + near * 0.03 + 2.1 * style.tall * m * m * Math.max(0.15, 1 + 0.6 * noise(x, z, 2400, 15) + 0.9 * noise(x, z, 1200, 24)) * (1 - near)) + 0.35 * (1 - smooth(350, 1000, r)); // water runs away from home on all sides
  }
  yield 'countries';

  // Water cuts the land, on finer and finer grids.
  const look = (a: Float32Array, x: number, z: number, step = 1, o = 0) => { const u = (x + ROUND) / WIDE, v = (z + ROUND) / WIDE, i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j, p = (j & WM) * W, q = ((j + 1) & WM) * W, c = i & WM, d = (i + 1) & WM; return lerp(lerp(a[(p + c) * step + o], a[(p + d) * step + o], f), lerp(a[(q + c) * step + o], a[(q + d) * step + o], f), g); };
  let b: Basin | null = null; const shore = new Float32Array(N * N);
  for (const n of [128, 256, 512]) {
    const was: Basin | null = b; b = new Basin(n, w); const { h, end, cell } = b, rise = new Float32Array(n * n), most = new Float32Array(n * n); if (was) finer(was.h, n / 2, h);
    for (let i = 0; i < n * n; i++) {
      const x = onto((i & (n - 1)) * cell), z = onto(((i / n) | 0) * cell); let c = look(land, x, z); if (c < 0.5 && c > -0.5) c += style.ragged * (0.11 * noise(x, z, 600, 16) + (n > 128 ? 0.055 * noise(x, z, 300, 17) + (n > 256 ? 0.028 * noise(x, z, 150, 18) : 0) : 0)) * (c > 0 ? 1 - smooth(0.25, 0.5, c) : 1 - smooth(0.25, 0.5, -c)); if (n === N) shore[i] = c;
      rise[i] = look(rise0, x, z); most[i] = style.steep * (1 + 0.45 * noise(x, z, 1200, 19));
      if (c < 0) { end[i] = 1; h[i] = SEA - 1.5 - Math.min(80, -c * (isles ? 62 : 85) * (1 - 0.5 * Math.min(1, -c * 3)) * 1.4); } else { let salt = 0; for (const d of dips) { const q = far(onto(x - d[0]), onto(z - d[1])) / (d[2] * (1 + 0.35 * noise(x, z, 600, 20))); if (q < 1) salt = 1; } if (salt) { end[i] = 2; h[i] = 9; } else if (!was) h[i] = SEA + 3 + Math.min(1, c) * 60 + 30 * noise(x, z, 2400, 21) + 26 * noise(x, z, 1200, 22) + look(wall, x, z) * (240 + 190 * noise(x, z, 1200, 27) + 110 * noise(x, z, 600, 28)); else h[i] = Math.max(SEA + 1, h[i] + cell * 0.03 * (w.luck(i & (n - 1), (i / n) | 0, 23) - 0.5)); const r = far(x, z); if (r < 1600) h[i] += 190 * (1 - smooth(300, 1600, r)); } // no river finds its way through the meadow
      if (i % 32768 === 32767) yield 'ground';
    }
    b.fill(); yield 'filled';
    for (let k = 0, all = n === 128 ? 14 : n === 256 ? 6 : 4; k < all; k++) { b.flow(); if (n === N) yield 'flow'; b.sort(); b.gather(b.drain); if (n === N) yield 'sort'; b.cut(rise, most); yield 'cut'; }
  }
  const basin = b!, { h, end, to, drain, order } = basin; basin.flow(); yield 'flow'; basin.sort(); basin.gather(drain); yield 'sort';
  const rain = new Float32Array(N * N); for (let i = 0; i < N * N; i++) { if (i % 65536 === 65535) yield 'rain'; rain[i] = end[i] ? 0 : Math.max(0.01, look(wide, onto((i & M) * CELL), onto(((i / N) | 0) * CELL), FIELDS, WET) * 1.5 - 0.3); } { const r = rain.slice(); basin.gather(rain, r); } yield 'rain';
  for (let i = 0; i < N * N; i++) if (!end[i]) { const x = onto((i & M) * CELL), z = onto(((i / N) | 0) * CELL), r = far(x, z); if (r < 3000) h[i] = Math.min(h[i], 5 + Math.max(0, r - 480) * 0.22); }

  // Landmarks stand where hardly any water comes through, far from each other, and the first not far from home.
  const marks: Landmark[] = []; let seed = 0;
  for (const [mark, many, reach, high] of style.marks) for (let k = 0; k < many; k++) {
    const side = k ? -1 : style.near.indexOf(mark), first = side >= 0, wet = mark === 'atoll' || mark === 'stacks'; let best: Landmark | null = null, least = 1e9;
    for (let t = 0; t < 130; t++) {
      const r = reach * (mark === 'atoll' ? 0.5 + R() * 0.8 : 0.8 + 0.4 * R()); let x: number, z: number; if (first) { const [a, b] = toward(turned + (side * 8) / style.near.length + R() * 1.6), d = r + 850 + R() * 1300; x = a * d; z = b * d; } else { x = (R() - 0.5) * ROUND; z = (R() - 0.5) * ROUND; }
      const d = far(x, z); if (d < r + 850) continue; let cost = first ? 0 : d / 9000; for (const o of marks) { const q = far(onto(x - o.x), onto(z - o.z)) - o.r - r; if (q < 900) cost += 50; else if (q < 4500) cost += (4500 - q) / 1500; if (o.mark === mark) cost += Math.max(0, 9000 - q) / 2500; } if (cost > 40) continue;
      let through = 0, sea = 0, low = 1e9, top = -1e9; for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) { if (a * a + b * b > 10) continue; const i = (Math.round((z + b * r * 0.3) / CELL) & M) * N + (Math.round((x + a * r * 0.3) / CELL) & M); if (end[i]) sea++; else through = Math.max(through, drain[i]); low = Math.min(low, h[i]); top = Math.max(top, h[i]); }
      const q = (f: number) => look(wide, x, z, FIELDS, f), here = q(RANGE); cost += wet ? (29 - sea) * 0.5 + (mark === 'atoll' ? Math.max(0, low + 60) * 0 + Math.max(0, top - SEA + 8) * 0.1 : 0) - (mark === 'stacks' && sea < 27 && sea > 15 ? 9 : 0) : sea * (isles && mark !== 'table' ? 0.25 : 0.8) + through / 220 + (top - low) / 260; cost -= mark === 'horn' ? 5 * smooth(0.2, 0.6, here) : 0; cost += mark === 'horn' ? 0 : here * (mark === 'volcano' ? 2 : 5); if (mark === 'table' || mark === 'needles') cost -= 2.5 * q(RED); if (mark === 'volcano') cost -= 3 * q(ASH); cost += 2 * q(PAN) + 3 * q(PLATEAU) * (wet ? 1 : 0.6);
      if (cost < least) { least = cost; const a = R() - 0.5, b = R() - 0.5, l = far(a, b) || 1, i = (Math.round(z / CELL) & M) * N + (Math.round(x / CELL) & M); best = { mark, x, z, r, high: high * (0.85 + 0.3 * R()), base: Math.max(SEA + 6, h[i]), turn: [a / l, b / l], seed: seed++ & 15 }; }
    }
    if (best) marks.push(best); yield 'landmarks';
  }
  const about: Landmark[][] = Array.from({ length: 1024 }, () => []); for (const m of marks) for (let j = 0; j < 32; j++) for (let i = 0; i < 32; i++) if (far(Math.max(0, Math.abs(onto((i + 0.5) * 1200 - m.x)) - 600), Math.max(0, Math.abs(onto((j + 0.5) * 1200 - m.z)) - 600)) < m.r + 60) about[j * 32 + i].push(m);
  const bare = new Uint8Array(N * N); for (const m of marks) { const q = Math.ceil(m.r / CELL); for (let b = -q; b <= q; b++) for (let a = -q; a <= q; a++) if (far(a, b) * CELL < m.r * 0.97) { const i = ((Math.round(m.z / CELL) + b) & M) * N + ((Math.round(m.x / CELL) + a) & M); bare[i] = 1; } }

  // Lakes: a valley with a dam across it, where enough water comes together.
  const lake = new Uint8Array(N * N), off = new Uint8Array(N * N).fill(9), lakes: number[] = [0], donors = new Int32Array(N * N).fill(-1), then = new Int32Array(N * N); for (let i = 0; i < N * N; i++) { const t = to[i]; if (t !== i) { then[i] = donors[t]; donors[t] = i; } }
  for (const d of dips) { lakes.push(10); const r = Math.ceil((d[2] * 1.5) / CELL); for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const i = ((Math.round(d[1] / CELL) + b) & M) * N + ((Math.round(d[0] / CELL) + a) & M); if (end[i] === 2) { lake[i] = lakes.length - 1; off[i] = 0; h[i] = 6.5; } } }
  yield 'lakes';
  let made = 0; for (let t = 0; t < 5000 && made < style.lakes && lakes.length < 250; t++) {
    const o = Math.floor(R() * N * N), x = onto((o & M) * CELL), z = onto(((o / N) | 0) * CELL); if (end[o] || rain[o] < 90 || rain[o] > 6000 || bare[o] || far(x, z) < 950 || lake[o]) continue; const q = (f: number) => look(wide, x, z, FIELDS, f); if (q(PLATEAU) + q(DUNE) + q(MESA) > 0.3) continue; const loch = P.some(p => p.sort === 'lakeland' && far(onto(x - p.x), onto(z - p.z)) < p.size * 0.6); if (!loch && R() < 0.55) continue;
    const L = h[o], rise = 7 + R() * (q(RANGE) > 0.15 ? 34 : 14), most = 14 + Math.floor(R() * R() * 330), set = [o]; let ok = true;
    for (let k = 0; k < set.length && set.length < most; k++) for (let j = donors[set[k]]; j >= 0; j = then[j]) if (h[j] < L + rise && !end[j]) { if (bare[j] || lake[j]) ok = false; set.push(j); } if (!ok || set.length < 12) continue;
    for (const i of set) for (let b = -4; b <= 4; b++) for (let a = -4; a <= 4; a++) { const j = ((((i / N) | 0) + b) & M) * N + ((i + a) & M); if (lake[j] || end[j]) ok = false; } if (!ok) continue;
    const id = lakes.length; lakes.push(L); made++; for (const i of set) { lake[i] = id; off[i] = 0; h[i] = L - 2.5 - 15 * (1 - clamp((h[i] - L) / rise, 0, 1)); }
    if (made % 4 === 0) yield 'lakes';
  }
  // Around each of them rings of higher ground, and the number of the lake that is near.
  for (let d = 1; d <= 4; d++) { const now: [number, number][] = []; for (let i = 0; i < N * N; i++) if (off[i] === d - 1) { const x = i & M, z = (i / N) | 0; for (let e = 0; e < 8; e++) { const j = ((z + NZ[e]) & M) * N + ((x + NX[e]) & M); if (off[j] === 9 && !lake[j]) now.push([j, lake[i]]); } } for (const [j, id] of now) if (off[j] === 9) { off[j] = d; lake[j] = id; if (d < 3 && !end[j] && h[j] < lakes[id] + 3.5) h[j] = lakes[id] + 3.5; } }
  yield 'lakes';

  // Rivers: wherever enough water comes together, and dry beds where it only does after rain.
  const river = new Uint8Array(N * N), level = new Float32Array(N * N), px = new Float32Array(N * N), pz = new Float32Array(N * N), main = new Int32Array(N * N).fill(-1);
  for (let i = 0; i < N * N; i++) { level[i] = end[i] === 1 ? SEA : lake[i] && !off[i] ? lakes[lake[i]] : h[i] - 1; px[i] = basin.jx[i]; pz[i] = basin.jz[i]; }
  for (let k = 0; k < N * N; k++) { const i = order[k], t = to[i]; if (t === i || end[i]) continue; if (!(lake[i] && !off[i])) level[i] = Math.max(Math.min(h[i] - 1, level[i]), level[t] + 0.01); if (bare[i] || (lake[i] && !off[i])) continue; if (rain[i] > 70) river[i] = 2; else if (drain[i] > 110) river[i] = 1; if (river[i] && drain[i] < 420 && look(wide, onto((i & M) * CELL), onto(((i / N) | 0) * CELL), FIELDS, PLATEAU) > 0.12) river[i] = 0; } // up on the red plain there is no bed yet where the canyon has not begun
  for (let i = 0; i < N * N; i++) if (river[i]) { const t = to[i]; if (main[t] < 0 || drain[i] > drain[main[t]]) main[t] = i; }
  yield 'rivers';
  // The water follows the land as it will be seen, which is smoother than the grid: down from the springs it never rises, and it never lies lower than where it ends.
  for (let k = N * N - 1; k >= 0; k--) { const i = order[k], t = to[i]; if (!river[i]) continue; const x = i & M, z = (i / N) | 0; let s = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) s += h[((z + b) & M) * N + ((x + a) & M)] * (a ? 0.125 : 0.75) * (b ? 0.125 : 0.75); s -= 1.5; if (main[i] >= 0) s = Math.min(s, level[main[i]]); for (let j = donors[i]; j >= 0; j = then[j]) if (river[j]) s = Math.min(s, level[j]); level[i] = s; }
  for (let k = 0; k < N * N; k++) { const i = order[k], t = to[i]; if (river[i] && t !== i && level[i] < level[t] + 0.005) level[i] = level[t] + 0.005; }
  yield 'rivers';
  const step = (i: number, t: number, across: boolean) => { let d = across ? ((t / N) | 0) - ((i / N) | 0) : (t & M) - (i & M); if (d > 1) d -= N; else if (d < -1) d += N; return d; };
  for (let r = 0; r < 1; r++) { const ax = px.slice(), az = pz.slice(); for (let i = 0; i < N * N; i++) { const m = main[i], t = to[i]; if (!river[i] || m < 0 || t === i) continue; ax[i] = clamp(px[i] * 0.5 + 0.25 * (px[t] + step(i, t, false) + px[m] + step(i, m, false)), -0.9, 0.9); az[i] = clamp(pz[i] * 0.5 + 0.25 * (pz[t] + step(i, t, true) + pz[m] + step(i, m, true)), -0.9, 0.9); } px.set(ax); pz.set(az); }
  // Each cell gives a bend in two pieces: from half way to the one above to half way to the one below. What comes in from the side runs on until it meets that bend.
  yield 'rivers';
  const parts: number[] = [], half = (k: number) => 2 + 0.43 * Math.sqrt(Math.min(11000, rain[k] + drain[k] * 0.06)), put = (i: number, x0: number, z0: number, x1: number, z1: number, a: number, b: number, l0: number, l1: number, fall: number) => {
    const u = (x1 - x0) * CELL, v = (z1 - z0) * CELL; if (parts.length / STRETCH < 65500) parts.push(onto(((i & M) + x0) * CELL), onto((((i / N) | 0) + z0) * CELL), u, v, 1 / Math.max(1, u * u + v * v), a, b - a, l0, Math.min(0, l1 - l0), river[i] === 2 ? 1 : 0, 0.9 + 0.1 * a, clamp(26 * (1 - fall * 5), 7, 26) + a * 0.5, Math.max(a, b)); };
  for (let i = 0; i < N * N; i++) {
    if (!river[i]) continue; const t = to[i], m = main[i], tx = step(i, t, false) + px[t], tz = step(i, t, true) + pz[t], x = px[i], z = pz[i], last = !river[t], a = half(i), b = last ? a * 1.15 : half(t), fall = (level[i] - level[t]) / CELL, ex = last ? tx : (x + tx) / 2, ez = last ? tz : (z + tz) / 2, le = last ? level[t] : (level[i] + level[t]) / 2, be = last ? b : (a + b) / 2;
    if (m < 0) put(i, x, z, ex, ez, a, be, level[i], le, fall); else { const mx = (step(i, m, false) + px[m] + x) / 2, mz = (step(i, m, true) + pz[m] + z) / 2, q = 0.25, cx = (mx + 2 * x + (x + tx) / 2) * q, cz = (mz + 2 * z + (z + tz) / 2) * q, lm = (level[m] + level[i]) / 2, lc = (lm + 2 * level[i] + (level[i] + level[t]) / 2) * q; put(i, mx, mz, cx, cz, (half(m) + a) / 2, a, lm, lc, fall); put(i, cx, cz, ex, ez, a, be, lc, le, fall); }
    if (!last && main[t] !== i) { const mt = main[t], tt = to[t], ox = step(i, t, false), oz = step(i, t, true), q = 0.125, cx = ox + 0.75 * px[t] + q * (step(t, mt, false) + px[mt] + step(t, tt, false) + px[tt]), cz = oz + 0.75 * pz[t] + q * (step(t, mt, true) + pz[mt] + step(t, tt, true) + pz[tt]); put(i, ex, ez, cx, cz, be, Math.min(half(t), be * 1.2), le, 0.75 * level[t] + q * (level[mt] + level[tt]), fall); }
  }
  const rivers = Float32Array.from(parts), count = rivers.length / STRETCH, first = new Int32Array(N * N + 1); yield 'rivers';
  // Each square knows the rivers that come near it: counted first, then written down.
  const beside = (put: (k: number, r: number) => void) => { for (let r = 0; r < count; r++) { const o = r * STRETCH, x = rivers[o], z = rivers[o + 1], u = rivers[o + 2], v = rivers[o + 3], e = rivers[o + 4], i0 = Math.floor((Math.min(x, x + u) - REACH) / CELL), i1 = Math.floor((Math.max(x, x + u) + REACH) / CELL), j0 = Math.floor((Math.min(z, z + v) - REACH) / CELL), j1 = Math.floor((Math.max(z, z + v) + REACH) / CELL), most = (REACH + CELL * 0.71) ** 2; for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const p = (i + 0.5) * CELL - x, q = (j + 0.5) * CELL - z, t = clamp((p * u + q * v) * e, 0, 1), a = p - u * t, b = q - v * t; if (a * a + b * b < most) put((j & M) * N + (i & M), r); } } };
  beside(k => { first[k + 1]++; }); for (let k = 0; k < N * N; k++) first[k + 1] += first[k]; yield 'rivers'; const list = new Uint16Array(first[N * N]), fillTo = first.slice(0, N * N); beside((k, r) => { list[fillTo[k]++] = r; }); yield 'rivers';

  // Canyons: how far off the next one is, told from cell to cell.
  const rim = new Float32Array(N * N).fill(1.6), from = new Int32Array(N * N).fill(-1), girth = new Float32Array(N * N), depth = new Float32Array(N * N); // near its head a canyon is not deep yet
  for (let i = 0; i < N * N; i++) if (drain[i] > 45 && !end[i] && look(wide, onto((i & M) * CELL), onto(((i / N) | 0) * CELL), FIELDS, PLATEAU) > 0.03) { rim[i] = depth[i] = 0.85 * (1 - smooth(40, 420, drain[i])); from[i] = i; girth[i] = Math.min(560, 90 + 7.5 * Math.sqrt(drain[i])); }
  const ask = (i: number, x: number, z: number, j: number) => { const f = from[j]; if (f < 0 || f === from[i]) return; const a = onto((x - (f & M) - px[f]) * CELL), b = onto((z - ((f / N) | 0) - pz[f]) * CELL), d = depth[f] + far(a, b) / girth[f]; if (d < rim[i]) { rim[i] = d; from[i] = f; } };
  for (let t = 0; t < 2; t++) { for (let i = 0; i < N * N; i++) { const x = i & M, z = (i / N) | 0, u = ((z - 1) & M) * N; ask(i, x, z, z * N + ((x - 1) & M)); ask(i, x, z, u + x); ask(i, x, z, u + ((x - 1) & M)); ask(i, x, z, u + ((x + 1) & M)); } yield 'canyons'; for (let i = N * N - 1; i >= 0; i--) { const x = i & M, z = (i / N) | 0, u = ((z + 1) & M) * N; ask(i, x, z, z * N + ((x + 1) & M)); ask(i, x, z, u + x); ask(i, x, z, u + ((x - 1) & M)); ask(i, x, z, u + ((x + 1) & M)); } yield 'canyons'; }
  const memory = [h, rim, wide, lake, off, rivers, first, list].reduce((n, a) => n + a.byteLength, 0);
  return { world, style, weave: w, provinces: P, marks, about, high: h, rim, wide, lake, off, lakes, to, drain, rain, level, river, rivers, first, list, memory };
}
export { HALF };
