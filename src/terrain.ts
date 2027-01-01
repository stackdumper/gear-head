import { clamp, lerp, smooth } from './math.ts';
import { HALF, ROUND, onto, short } from './round.ts';
import { hills } from './world.ts';
import { ribs } from './weave.ts';
import { ASH, BOG, CELL, CLIFF, CRAG, DUNE, FIELDS, HILLS, KNOB, LEDGE, MESA, N, PAN, PLATEAU, RANGE, REACH, RED, SEA, STRETCH, W, WARM, WET, WIDE } from './plan.ts';
import type { Landmark, Plan } from './plan.ts';

/**
 * The land itself, for any spot of a planned world: how high, where the water stands, what country, which colours. The plan gives the lie of the land to within some hundred studs,
 * and here everything smaller is added to it, each kind of ground in its own way: hills, ribs and gullies down the slopes, steps of red rock, dunes, sea cliffs; and last the rivers cut their beds.
 * Everything is looked up at a place that is pushed about a little, so that rivers wind, and the coast and the valleys wind with them.
 */
export const COUNTRIES = ['meadow', 'forest', 'pine wood', 'mountains', 'snow', 'desert', 'salt', 'red rock', 'steppe', 'marsh', 'moor', 'ash', 'shore', 'jungle'] as const;
export const C = { meadow: 0, forest: 1, pines: 2, mountains: 3, snow: 4, desert: 5, salt: 6, red: 7, steppe: 8, marsh: 9, moor: 10, ash: 11, shore: 12, jungle: 13 };
export interface Spot {
  h: number; /** how high water stands here. Where that is more than `h` there is some, elsewhere it only says what the next water would do */ water: number; /** is it a river, a lake or the sea that is nearest */ kind: number; slope: number; warm: number; wet: number;
  /** linear, as light adds up */ r: number; g: number; b: number; rockR: number; rockG: number; rockB: number; sandy: number; /** studs to the edge of the next river, below 0 in it */ bank: number; /** how thick trees stand, from 0 to 1, and what part of them are pines */ trees: number; pines: number; /** how boggy, how much snow lies, and how much of it is ash and cinders */ bog: number; snow: number; ash: number;
  /** how much of each of the nine kinds of country in land.ts this is like, for whatever goes by those */ w: Float64Array;
}
export interface Terrain { plan: Plan; at: Spot; /** Everything about one spot; `cell` is the size of the grid it is for, and what is too small for that is left out. */ sample(x: number, z: number, cell: number, colour?: boolean): number;
  /** What `sample` leaves out without colour, for that same spot: first which country it is, trees and snow, and then the colours. Both go by `at.h` and `at.water`, which somebody may have changed since. */ lie(): void; paint(): void }

const part = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)), rgb = (hex: string) => [1, 3, 5].map(i => part(parseInt(hex.slice(i, i + 2), 16) / 255));
/** Turf by warmth (rows, cold first) and by how wet it is (columns, dry first). */
const TURF = [['#a7a28c', '#8f9377', '#6f7d5c', '#56684a'], ['#b9a878', '#93a065', '#6b8a50', '#4d6e40'], ['#d3b27c', '#b3a562', '#7c9450', '#4a7a3c'], ['#dcb984', '#c9a765', '#8b9a4e', '#3f7838']].map(r => r.map(rgb)), ALT = [['#948f7c', '#7d7f66', '#7c7a58', '#4a5a45'], ['#a8925f', '#a3a46a', '#7f9458', '#577545'], ['#c69a68', '#a88f55', '#95a05a', '#5b8646'], ['#cfa06a', '#b88f54', '#a2a356', '#5c8a42']].map(r => r.map(rgb));
const SNOW = rgb('#f3f6f8'), SHORE = rgb('#dccb9b'), BLACK = rgb('#4b4848'), BED = rgb('#5d6a55'), REEF = rgb('#8fb79c'), PAN_ = rgb('#ece7da'), SAND = rgb('#dfbd86'), DUSTY = rgb('#c98e5e'), SLUDGE = rgb('#5a5138'), CANOPY = rgb('#3b5a35'), SCREE = rgb('#9a948a'), CINDER = rgb('#5d5650'), GRAVEL = rgb('#a59a86'), EMBER = rgb('#8a4a34');
const GREY = rgb('#8f8b86'), PALE = rgb('#b9b09c'), BANDS = ['#a3604a', '#bd7f5a', '#ad6a4c', '#d2a67e', '#96564a', '#c48c64', '#d9ba94', '#a96f55'].map(rgb), LAVA = rgb('#54504f');
/** Three steps up to the rim; `a` and `b` move the lower two, so that benches grow wide and narrow, and two walls may run into one. */
const stair = (t: number, a: number, b: number) => 0.3 * smooth(0.3 + a, 0.37 + a, t) + 0.33 * smooth(0.55 + b, 0.62 + b, t) + 0.37 * smooth(0.8, 0.88, t);

/** How high the side of a valley may be, this far from its floor: a slope one can drive up at first, and a wall where the land is much higher. */
const side = (m: number) => { const t = m / 62, q = t * t * t; return m * (0.24 + 0.0035 * m) + q * q * 110; };
export function terrain(plan: Plan): Terrain {
  const { style, weave: { noise, ribs: rib }, high, rim, wide, lake, off, lakes, rivers, first, list, about } = plan, f = new Float64Array(FIELDS), at: Spot = { h: 0, water: SEA, kind: 0, slope: 0, warm: 0, wet: 0, r: 0, g: 0, b: 0, rockR: 0, rockG: 0, rockB: 0, sandy: 0, bank: 999, trees: 0, pines: 0, bog: 0, snow: 0, ash: 0, w: new Float64Array(9) };
  const M = N - 1, WM = W - 1, tall = style.tall; let h = 0, low = 0, gx = 0, gz = 0, rough = 0, pond = -999, hot = 0, sx = 0, sz = 0, sc = 0, steep = 0, patchy = 0, spotty = 0, scree = 0;

  /** What a landmark makes of the height here. */
  function mark(m: Landmark, px: number, pz: number, n: (size: number, s: number) => number) {
    const x = onto(px - m.x), z = onto(pz - m.z), d = Math.sqrt(x * x + z * z); if (d >= m.r) return; const t = d / m.r, ux = d > 1 ? x / d : 1, uz = d > 1 ? z / d : 0, along = x * m.turn[0] + z * m.turn[1], over = x * m.turn[1] - z * m.turn[0], H = m.high; let y = h, pull = 0;
    switch (m.mark) {
      case 'volcano': { // steep at the top and ever flatter further down; the crater is open on one side, and a lake or cinders lie in it
        pull = 1 - smooth(0.62, 1, t); const k = 1 - t, top = 0.115 * (1 + 0.16 * n(150, 24)), rimH = H * 0.845; let c = H * k * k * (0.55 + 0.6 * k * k) * 1; if (c > rimH * 1 && t < top * 1.5) c = Math.min(c, rimH); c *= 1 + 0.0 * k; const gap = smooth(0.8, 0.95, d > 1 ? along / d : 0) * smooth(top * 0.4, top * 0.9, t);
        y = m.base + c; if (t < top * 1.25) { const rimY = m.base + rimH * (1 - 0.1 * gap) + 7 * n(75, 25), bowl = rimY - H * 0.17 * (1 - smooth(top * 0.45, top, t)); y = Math.min(y, bowl); hot = Math.max(hot, 1 - smooth(top * 0.9, top * 1.2, t)); if (t < top) pond = Math.max(pond, rimY * 0 + m.base + rimH - H * 0.145); }
        const g = (H / m.r) * (2.2 * k * (0.55 + 1.2 * k * k)) * smooth(0.01, 0.1, t); gx = lerp(gx, -ux * g, pull); gz = lerp(gz, -uz * g, pull); rough = Math.max(rough, pull * smooth(0.1, 0.16, t) * 0.9); f[ASH] = Math.max(f[ASH], pull * smooth(0.25, 0.75, k + 0.2 * n(300, 26))); break; }
      case 'caldera': { // an old volcano that fell in: a wide round lake with an island, and a high rim to drive along
        const c = 0.5 * (1 + 0.1 * n(600, 27)), k = t < c ? t / c : 1 - (t - c) / (1 - c); pull = 1 - smooth(0.6, 1, t); const flank = H * k * k * (1.35 - 0.35 * k), wall = H * (smooth(0.72, 1, k) * 0.72 + 0.28 * smooth(0.55, 0.78, k)) - 26 * (1 - smooth(0.35, 0.72, k)); y = m.base + (t < c ? wall : flank);
        if (t < c) { const a = x - m.turn[0] * m.r * 0.14, b = z - m.turn[1] * m.r * 0.14, e = Math.sqrt(a * a + b * b) / (m.r * 0.13); if (e < 1) y += (1 - e) * (1 - e) * 92; pond = Math.max(pond, m.base + 2); } const g = ((H / m.r) / (1 - c)) * 1.9 * k * (t < c ? -0.5 : 1) * (1 - smooth(0.8, 0.97, k)) /* level on the crest, where it turns over */; gx = lerp(gx, -ux * g, pull); gz = lerp(gz, -uz * g, pull); rough = Math.max(rough, pull * 0.8 * smooth(0.5, 0.8, k)); f[ASH] = Math.max(f[ASH], pull * 0.45 * smooth(0.4, 0.9, k)); break; }
      case 'crater': { // struck from the sky: a raised rim, a flat floor to race on, and a hill in the middle
        pull = 1 - smooth(0.78, 1, t); const c = t / 0.66 + 0.05 * n(300, 28), floor = -0.42 * H; y = m.base + (c < 1 ? floor + (H - floor) * smooth(0.66, 1, c) * (0.75 + 0.25 * c) + H * 0.62 * (1 - smooth(0, 0.2, c)) : H * (1 - smooth(1, 1.5, c)) + 5 * n(150, 29) * (1 - smooth(1, 1.4, c))); if (y < SEA + 4) y = SEA + 4; f[HILLS] *= 1 - pull * 0.8; f[RED] = Math.max(f[RED], pull * 0.5 * smooth(0.6, 0.9, c)); gx *= 1 - pull; gz *= 1 - pull; break; }
      case 'table': { // a mountain with a flat top, walls all round, and one long ramp
        const a = Math.max(0, along) / m.r, ramp = along > 0 ? 1 - smooth(0.13, 0.24, Math.abs(over) / m.r) : 0, e = t * (1 + 0.2 * n(600, 30) + 0.09 * n(150, 31) + 0.03 * n(75, 32)); pull = 1 - smooth(0.7, 1, t); const wall = 0.28 * (1 - smooth(0.62, 0.95, e)) + 0.27 * (1 - smooth(0.555, 0.585, e)) + 0.45 * (1 - smooth(0.49, 0.525, e)), way = clamp(1 - (a - 0.08) / 0.84, 0, 1); y = m.base + H * lerp(wall, way, ramp) + 5 * n(300, 33) * wall; f[RED] = Math.max(f[RED], pull * 0.95); f[HILLS] *= 1 - pull; f[PLATEAU] *= 1 - pull; f[MESA] *= 1 - pull; gx *= 1 - pull; gz *= 1 - pull; break; }
      case 'horn': { // one sharp peak of four ridges that stands over everything round it
        const p = along < 0 ? -along : along, q = over < 0 ? -over : over, e = clamp((0.62 * d + 0.5 * (p > q ? p : q) + 30 * n(300, 34)) / m.r, 0, 1), k = 1 - e; pull = 1 - smooth(0.35, 0.95, t); y = Math.max(h, lerp(h, m.base + H * (0.42 * k + 0.58 * k * k * k), pull)) ; const g = (H / m.r) * (0.42 + 1.74 * k * k) * smooth(0, 0.06, t); gx = lerp(gx, -ux * g, pull); gz = lerp(gz, -uz * g, pull); rough = Math.max(rough, pull); pull = 1; break; }
      case 'needles': { // a wood of stone
        const k = 1 - smooth(0.45, 1, t), a = noise(px + m.seed * 2400, pz, 150, 35), b = noise(px, pz, 75, 36), c = a * 0.62 + b * 0.5 + 0.1 * n(37.5, 37); y = h + k * H * (0.55 * smooth(0.2, 0.27, c) + 0.3 * smooth(0.36, 0.42, c) + 0.5 * smooth(0.5, 0.56, c)) * (0.75 + 0.5 * n(300, 38)); pull = 1; f[RED] = Math.max(f[RED], k); f[HILLS] *= 1 - k * 0.8; f[PLATEAU] *= 1 - k; f[MESA] *= 1 - k; f[DUNE] *= 1 - k; break; }
      case 'atoll': { // a ring of sand round a still lagoon, with ways in
        const e = t / (0.66 + 0.1 * n(600, 39)), ring = 1 - Math.min(1, Math.abs(e - 1) / (0.2 + 0.08 * n(300, 40))), land = SEA - 15 + 23 * smooth(0, 0.8, ring) + 9 * n(300, 41) + 3 * n(150, 42); pull = 1 - smooth(0.9, 1, t); y = e < 1 ? Math.max(land, SEA - 5.5 + n(150, 43) * 3) : Math.max(land, lerp(SEA - 7, h, smooth(1, 1.45, e))); f[CLIFF] *= 1 - pull; f[WET] = lerp(f[WET], 0.62, pull); f[WARM] = lerp(f[WARM], 0.9, pull); f[RED] *= 1 - pull; f[HILLS] *= 1 - pull; break; }
      case 'stacks': { // pillars that the sea left standing before the coast
        const k = 1 - smooth(0.5, 1, t), c = noise(px + m.seed * 2400, pz, 150, 44) * 0.75 + 0.35 * noise(px, pz, 75, 45); y = h + k * smooth(0.3, 0.37, c) * (Math.max(0, SEA - h) + H * (0.35 + 0.65 * smooth(0.3, 0.75, c))); pull = 1; rough = Math.max(rough, k * smooth(0.3, 0.4, c) * 0.5); f[HILLS] *= 1 - k; break; }
    }
    h = lerp(h, y, pull);
  }

  /** What only some countries have. Apart from `sample`, which is long enough as it is for whoever has to make it fast. */
  function built(x: number, z: number, px: number, pz: number, dry: number, n: (size: number, s: number) => number) {
    // steps of red rock: a high plain that breaks off at its edges, and canyons cut into it along every river
    if (f[PLATEAU] > 0.02) { const wob = 0.15 * noise(x, z, 600, 1) + 0.07 * n(150, 2) + 0.03 * n(75, 3) + 0.012 * n(37.5, 4), t = f[PLATEAU] + wob * 1.5 * smooth(0.02, 0.2, f[PLATEAU]), edge = 0.5 * smooth(0.24, 0.3, t) + 0.5 * smooth(0.5, 0.58, t); if (edge > 0) {
      const u = (px + ROUND) / CELL, v = (pz + ROUND) / CELL, i = Math.floor(u + 0.5), j = Math.floor(v + 0.5), a = u - i, b = v - j, a0 = 0.5 * (0.5 - a) * (0.5 - a), a2 = 0.5 * (0.5 + a) * (0.5 + a), a1 = 1 - a0 - a2, b0 = 0.5 * (0.5 - b) * (0.5 - b), b2 = 0.5 * (0.5 + b) * (0.5 + b), b1 = 1 - b0 - b2, i0 = (i - 1) & M, i1 = i & M, i2 = (i + 1) & M, j0 = ((j - 1) & M) * N, j1 = (j & M) * N, j2 = ((j + 1) & M) * N;
      const e = (rim[j0 + i0] * a0 + rim[j0 + i1] * a1 + rim[j0 + i2] * a2) * b0 + (rim[j1 + i0] * a0 + rim[j1 + i1] * a1 + rim[j1 + i2] * a2) * b1 + (rim[j2 + i0] * a0 + rim[j2 + i1] * a1 + rim[j2 + i2] * a2) * b2, c = Math.max(0, e + wob), ramp = smooth(0.12, 0.5, noise(x, z, 600, 5)); // in some places the walls have come down, and one can drive up
      h += style.canyon * edge * lerp(stair(c, 0.2 * noise(x, z, 600, 32), 0.28 * noise(x, z, 600, 33)), smooth(0.22, 1.15, c) * 0.98, ramp); } }
    // tables of rock that stand about on a plain
    if (f[MESA] > 0.02) { const a = 0.55 * noise(x, z, 2400, 35) + 0.7 * noise(x, z, 1200, 6) + 0.25 * noise(x, z, 600, 7) + 0.09 * n(150, 8) + 0.04 * n(75, 9), b = noise(x, z, 300, 10) + 0.18 * n(75, 11), k = smooth(0.25, 0.6, f[MESA]), top = 0.3 * smooth(0.16, 0.3, a) + 0.3 * smooth(0.3, 0.325, a) + 0.4 * smooth(0.38, 0.405, a), lone = 0.3 * smooth(0.4, 0.56, b) + 0.6 * smooth(0.56, 0.6, b); h += style.mesa * k * dry * Math.max(top, lone * (1 - smooth(0.1, 0.3, a) * 0.3)); }
    // dunes: a long rise on one side, a steep fall on the other
    if (f[DUNE] > 0.02) { const t = x / 200 + z / 300 + 0.6 * noise(x, z, 600, 12) + 0.16 * n(150, 13), g = t - Math.floor(t), big = 0.55 + 0.65 * noise(x, z, 600, 14), k = smooth(0.1, 0.6, f[DUNE]) * dry; h += k * (19 * clamp(big, 0.1, 1.1) * (g < 0.72 ? smooth(0, 0.74, g) : 1 - smooth(0.7, 1, g)) + 8 * noise(x, z, 1200, 15) + 0.35 * n(18.75, 16)); }
  }
  let level = 0, sort = 0, beside = 999;
  /** The beds and valleys of the rivers that come near here. */
  function banks(px: number, pz: number, cell: number, from: number, until: number) {
      let bed = 1e9, hold = -1e9, lv = SEA, next = 1e9, flows = 0; for (let k = from; k < until; k++) {
        const o = list[k] * STRETCH, ex = px - rivers[o], ez = pz - rivers[o + 1], dx = ex >= HALF ? ex - ROUND : ex < -HALF ? ex + ROUND : ex, dz = ez >= HALF ? ez - ROUND : ez < -HALF ? ez + ROUND : ez, u = rivers[o + 2], v = rivers[o + 3], q = (dx * u + dz * v) * rivers[o + 4], t = q < 0 ? 0 : q > 1 ? 1 : q, a = dx - u * t, b = dz - v * t, d2 = a * a + b * b; if (d2 > REACH * REACH) continue;
        const d = Math.sqrt(d2), runs = rivers[o + 9], hw0 = rivers[o + 5] + rivers[o + 6] * t, hw = runs && cell > 15 && rivers[o + 12] > cell * 0.16 ? Math.max(hw0, cell * 0.62) : hw0, l = rivers[o + 7] + rivers[o + 8] * t, e = d - hw, flat = rivers[o + 11];
        const low = e > 9 ? l - (e - 9) * 0.7 : l; if (e < beside) { beside = e; flows = runs; } if (runs && e < next) { next = e; lv = low; } if (low > hold) hold = low;
        const m = e - flat, y = e < 0 ? l - rivers[o + 10] * (1 - (d / hw) * (d / hw)) + 0.5 * (d / hw) * (d / hw) : l + 0.5 + Math.min(e, flat) * 0.07 + (m > 0 ? side(m) : 0); if (y < bed) bed = y;
      }
      if (hold + 0.5 > h) h = hold + 0.5; if (bed < h) h = bed; if (lv > level) { level = lv; sort = 1; } if (!flows && beside < 0 && level <= h) sort = 3;
  }
  function sample(x: number, z: number, cell: number, colour = true): number {
    x = onto(x); z = onto(z); const n = (size: number, s: number) => (size > cell * 2.2 ? noise(x, z, size, s) : 0), r2 = x * x + z * z; rough = 0; pond = -999; hot = 0;
    // pushed about a little
    const wide1 = noise(x, z, 600, 46), wide2 = noise(x, z, 600, 48), close1 = n(150, 47), n15 = n(150, 52), px = onto(x + 52 * wide1 + 15 * close1), pz = onto(z + 52 * wide2 + 15 * n15); // these are used again further down, each is a tenth of the work here
    { const u = (px + ROUND) / CELL, v = (pz + ROUND) / CELL, i = Math.floor(u + 0.5), j = Math.floor(v + 0.5), a = u - i, b = v - j, a0 = 0.5 * (0.5 - a) * (0.5 - a), a2 = 0.5 * (0.5 + a) * (0.5 + a), a1 = 1 - a0 - a2, b0 = 0.5 * (0.5 - b) * (0.5 - b), b2 = 0.5 * (0.5 + b) * (0.5 + b), b1 = 1 - b0 - b2, i0 = (i - 1) & M, i1 = i & M, i2 = (i + 1) & M, j0 = ((j - 1) & M) * N, j1 = (j & M) * N, j2 = ((j + 1) & M) * N;
      const p = high, r0 = p[j0 + i0] * a0 + p[j0 + i1] * a1 + p[j0 + i2] * a2, r1 = p[j1 + i0] * a0 + p[j1 + i1] * a1 + p[j1 + i2] * a2, r3 = p[j2 + i0] * a0 + p[j2 + i1] * a1 + p[j2 + i2] * a2; h = r0 * b0 + r1 * b1 + r3 * b2; gz = ((r1 - r0) * (0.5 - b) + (r3 - r1) * (0.5 + b)) / CELL;
      gx = (((p[j0 + i1] - p[j0 + i0]) * b0 + (p[j1 + i1] - p[j1 + i0]) * b1 + (p[j2 + i1] - p[j2 + i0]) * b2) * (0.5 - a) + ((p[j0 + i2] - p[j0 + i1]) * b0 + (p[j1 + i2] - p[j1 + i1]) * b1 + (p[j2 + i2] - p[j2 + i1]) * b2) * (0.5 + a)) / CELL;
      const e = (px + 4 * short(px - x) + 2 * ROUND) / WIDE, g = (pz + 4 * short(pz - z) + 2 * ROUND) / WIDE, c = Math.floor(e), d = Math.floor(g), s = e - c, t = g - d, k0 = ((d & WM) * W + (c & WM)) * FIELDS, k1 = ((d & WM) * W + ((c + 1) & WM)) * FIELDS, k2 = (((d + 1) & WM) * W + (c & WM)) * FIELDS, k3 = (((d + 1) & WM) * W + ((c + 1) & WM)) * FIELDS, w0 = (1 - s) * (1 - t), w1 = s * (1 - t), w2 = (1 - s) * t, w3 = s * t; for (let q = 0; q < FIELDS; q++) f[q] = wide[k0 + q] * w0 + wide[k1 + q] * w1 + wide[k2 + q] * w2 + wide[k3 + q] * w3;
    }
    const range = f[RANGE]; rough = smooth(0.08, 0.4, range);
    const marks = about[(Math.floor((pz + ROUND) / 1200) & 31) * 32 + (Math.floor((px + ROUND) / 1200) & 31)]; for (let i = 0; i < marks.length; i++) mark(marks[i], px, pz, n);
    const over = low = h - SEA, dry = smooth(1, 24, over); steep = Math.sqrt(gx * gx + gz * gz);
    // Hills that stand on the floor of the valleys and do not dig into it; ridges of bare rock on them; knolls and gullies as large as a machine; and ledges that run along the slopes, with a way up here and there.
    if (dry > 0) { const much = f[HILLS] * dry, crag = f[CRAG] * dry, knob = f[KNOB] * dry, n3 = n(300, 51), n75 = n(75, 53);
      if (much > 0.01) { const b = 0.68 * noise(x, z, 600, 50) + 0.42 * n3 + 0.1; h += much * (62 * (b > 0 ? b : b * 0.15) + 7 * n15 + 2.5 * n75); }
      if (crag > 0.02) { let c = n(300, 4) + 0.3 * n75; c = 1 - 2.1 * (c < 0 ? -c : c); if (c > 0) { const k = crag * c * c * smooth(-0.35, 0.25, wide1); h += 46 * k; rough = Math.max(rough, 0.8 * smooth(0.1, 0.5, k)); } }
      if (knob > 0.02) { const a = n15 + 0.35 * n75, g = a < 0 ? -a : a, c = close1 + 0.5 * n75; h += knob * (8 * smooth(0.28, 0.56, c) + 9 * smooth(0.56, 0.64, c) - 4.5 * (1 - smooth(0.02, 0.13, g))); }
      const s = f[LEDGE] * dry; if (s > 0.02) { const w = smooth(-0.15, 0.3, wide2 + 0.5 * n3) * s, t = (h + 3 * n75 + 40) / 15, k = Math.floor(t), g = t - k; h += (smooth(0.62, 0.86, g) - g) * 15 * (w < 1 ? w : 1); }
    }
    // ribs and gullies that run down the slopes, the smaller ones off the sides of the larger
    if (steep > 0.12 && dry > 0) {
      const much = smooth(0.12, 0.5, steep) * dry * (0.35 + 0.65 * rough); if (cell < 60) { let l = Math.sqrt(gx * gx + gz * gz), u = gx / l, v = gz / l; const s1 = 150, a1 = much * 21 * (1 + 0.4 * n(300, 55)), q = rib(px, pz, u, v, s1, 56); h += a1 * q; gx -= -v * ribs.slope * a1 * 0.9; gz -= u * ribs.slope * a1 * 0.9;
        if (cell < 30) { l = Math.sqrt(gx * gx + gz * gz) + 1e-6; u = gx / l; v = gz / l; const a2 = much * 8.5, p = rib(px, pz, u, v, 75, 57); h += a2 * p; if (cell < 14) { gx -= -v * ribs.slope * a2 * 0.9; gz -= u * ribs.slope * a2 * 0.9; l = Math.sqrt(gx * gx + gz * gz) + 1e-6; h += much * 3.2 * rib(px, pz, gx / l, gz / l, 37.5, 58); } } }
      if (rough > 0.1) { const c = (rough - 0.1) * 1.1 * smooth(0.3, 0.75, steep) * dry; h += c * (7 * n(75, 59) + 3.4 * n(37.5, 60) + 1.3 * n(18.75, 61)); }
    }
    if (f[PLATEAU] > 0.02 || f[MESA] > 0.02 || f[DUNE] > 0.02) built(x, z, px, pz, dry, n);
    // cliffs along the coast, with a beach here and there; and in some worlds the high ground goes up in steps
    if (f[CLIFF] > 0.05 && over > 0) { const c = smooth(0.12, 0.5, f[CLIFF] + 0.2 * smooth(0.05, 0.25, f[CLIFF]) * wide2); if (c > 0) h += c * style.cliff * (over > 17 ? 1 : smooth(3.5, 11, over + (4 * close1 + 2 * n(75, 19)) * smooth(0, 3, over))) * (1 - 0.75 * smooth(60, 260, over)); }
    if (style.steps && h > 40 && range > 0.02) { const s = 62, t = (h + 16 * noise(x, z, 600, 20) + 5 * n(75, 21)) / s, k = Math.floor(t), g = t - k, much = style.steps * 0.72 * smooth(0.02, 0.15, range) * smooth(40, 90, h) * (1 - smooth(300, 420, h)) * smooth(-0.1, 0.35, noise(x, z, 1200, 22)); h += (smooth(0.5, 0.86, g) - g) * s * much; }
    if (f[BOG] > 0.05 && over > 0) h = lerp(h, SEA + 1.1 + Math.min(over, 40) * 0.09 + 1.9 * n(150, 23) + 1.5 * n(75, 24) + 0.5 * n(37.5, 25), smooth(0.05, 0.6, f[BOG]) * smooth(0, 4, over) * (1 - smooth(25, 60, over)));
    if (f[PAN] > 0.05) h = lerp(h, Math.min(h, 14 + 0.5 * n(600, 26)), smooth(0.25, 0.7, f[PAN]) * (1 - smooth(20, 70, h - 14)));
    if (over > 1.5 && h < SEA + 1.2 && f[BOG] < 0.05) h = SEA + 1.2;

    // water: rivers cut their beds and keep their banks
    let water = SEA, kind = 0, bank = 999; const sq = (Math.floor((pz + ROUND) / CELL) & M) * N + (Math.floor((px + ROUND) / CELL) & M), near = (Math.floor((pz + ROUND) / CELL + 0.5) & M) * N + (Math.floor((px + ROUND) / CELL + 0.5) & M);
    if (pond > -900) { water = pond; kind = 2; }
    const L = lake[near]; let out = 9, stand = SEA; if (L) { const u = (px + ROUND) / CELL, v = (pz + ROUND) / CELL, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, p = (j & M) * N, q = ((j + 1) & M) * N; out = lerp(lerp(off[p + (i & M)], off[p + ((i + 1) & M)], a), lerp(off[q + (i & M)], off[q + ((i + 1) & M)], a), b); stand = lakes[L] - Math.max(0, out - 1.6) * 60;
      if (out > 1) { const rim = stand + 0.6 - 9 * (1 - smooth(1, 1.35, out)); if (h < rim) h = rim; } } // round a lake the ground holds the water in, also in a bog
    const from = first[sq], until = first[sq + 1]; if (from < until) { level = water; sort = kind; beside = bank; banks(px, pz, cell, from, until); water = level; kind = sort; bank = beside; }
    if (L && (stand > water || out < 1)) { water = out < 1 && stand < water ? water : stand; kind = 2; }
    // home: the meadow goes over into it
    if (r2 < 700 * 700) { const mx = x < 0 ? -x : x, mz = z < 0 ? -z : z, out = ((mx > mz ? mx : mz) + Math.sqrt(r2)) / 2, mix = smooth(190, 620, out); if (mix < 1) { h = lerp(hills(x, z), h, mix); if (mix < 0.5) { water = SEA; bank = 999; } } }
    at.h = h; at.water = water; at.kind = kind; at.bank = bank; sx = x; sz = z; sc = cell; if (colour) { lie(); paint(); } return h;
  }

  let r = 0, g = 0, b = 0; const toward = (c: number[], t: number) => { if (t <= 0) return; if (t > 1) t = 1; r += (c[0] - r) * t; g += (c[1] - g) * t; b += (c[2] - b) * t; };
  /** Which country it is. */
  function lie() {
    const x = sx, z = sz, n = (size: number, s: number) => (size > sc * 2.2 ? noise(x, z, size, s) : 0), h = at.h, red = f[RED], ash = f[ASH], w = at.w; patchy = n(300, 27); spotty = n(75, 28);
    const warm = clamp(f[WARM] - Math.max(0, h - 20) / 1000 + 0.05 * patchy, 0, 1), damp = clamp(f[WET] + 0.07 * noise(x, z, 600, 29) + 0.05 * spotty + 0.1 * (1 - smooth(0, 70, at.bank)) * (at.kind && at.kind < 3 ? 1 : 0), 0, 1); at.warm = warm; at.wet = damp; at.slope = steep; at.bog = f[BOG]; at.ash = ash;
    const line = smooth(0.1, 0.24, warm), wood = clamp(smooth(0.5, 0.74, damp) * 1.05 + 0.95 * smooth(0.36, 0.56, damp) * smooth(0.1, 0.4, noise(x, z, 300, 30) + 0.6 * noise(x, z, 1200, 34)), 0, 1) * line * (1 - f[BOG] * 0.8) * (1 - red * 0.85) * (1 - ash * 0.8) * (1 - f[DUNE]) * (1 - f[PAN]) * (1 - smooth(0.7, 1, steep)) * smooth(0.6, 3, h - Math.max(at.water, SEA)) * (1 - 0.92 * smooth(-0.02, 0.22, noise(x, z, 600, 50))); /* the tops are bare, so that there is something to see from them */ at.trees = wood; at.pines = 1 - smooth(0.34, 0.5, warm + 0.1 * patchy);
    const sand = Math.max(smooth(0.2, 0.6, f[DUNE]), 0.9 * (1 - smooth(0.1, 0.26, damp)) * smooth(0.5, 0.7, warm)) * (1 - 0.6 * smooth(0.15, 0.5, f[RANGE])), ground = Math.sqrt(gx * gx + gz * gz); at.sandy = sand;
    const high = f[RANGE] > 0.05 || rough > 0.3 ? 1 : 0; scree = high * Math.max(smooth(0.34, 0.7, ground + 0.12 * spotty), 0.45 * smooth(0.2, 0.6, rough) * (1 - wood) * (1 - damp)) * (1 - 0.5 * wood);
    const snow = at.snow = (1 - smooth(0.1, 0.17, warm + 0.03 * spotty + 0.06 * smooth(0.5, 1, steep))) * (1 - ash * 0.3) * smooth(90, 180, h) * (1 - 0.7 * red) * (1 - 0.85 * smooth(0.55, 0.95, ground + 0.1 * spotty));
    // in the terms of the nine kinds; lakes are the soft ground beside water
    w.fill(0); const mount = clamp(Math.max(scree, high * (1 - smooth(0.25, 0.45, warm)), snow), 0, 1); let left = 1; const give = (k: number, t: number) => { t = clamp(t, 0, 1) * left; w[k] += t; left -= t; }; give(4, f[PAN] * 1.4); give(7, f[BOG]); give(5, Math.max(smooth(0.15, 0.55, red), ash * 0.9)); give(3, sand); give(6, at.kind === 1 ? 0.8 * (1 - smooth(8, 45, at.bank)) : at.kind === 2 ? 0.8 * (1 - smooth(1, 4, h - at.water)) : 0); give(2, mount); give(1, smooth(0.52, 0.74, damp)); give(8, (1 - smooth(0.28, 0.42, warm))); give(3, 0.3 * (1 - smooth(0.1, 0.25, damp))); give(0, 1);
  }
  /** Which colours; only after `lie`. */
  function paint() {
    const x = sx, z = sz, cell = sc, n = (size: number, s: number) => (size > cell * 2.2 ? noise(x, z, size, s) : 0), h = at.h, up = h - SEA, { warm, wet: damp, trees: wood, snow } = at, red = f[RED], ash = f[ASH];
    const u = warm * 3, v = smooth(0.08, 0.92, damp) * 3, i = Math.min(2, u | 0), j = Math.min(2, v | 0), p = u - i, q = v - j, alt = smooth(-0.35, 0.45, patchy + 0.45 * spotty), mix = (T: number[][][], c: number) => lerp(lerp(T[i][j][c], T[i][j + 1][c], q), lerp(T[i + 1][j][c], T[i + 1][j + 1][c], q), p);
    r = lerp(mix(TURF, 0), mix(ALT, 0), alt); g = lerp(mix(TURF, 1), mix(ALT, 1), alt); b = lerp(mix(TURF, 2), mix(ALT, 2), alt);
    const far = cell > 30 ? 0.72 : cell > 15 ? 0.45 : 0; if (far) toward(CANOPY, wood * far);
    const sand = at.sandy; let sandy = sand; toward(SAND, sand * (1 - red * 0.6));
    toward(DUSTY, red * 0.8 * (0.75 + 0.25 * alt)); sandy = Math.max(sandy, red * 0.6); toward(CINDER, ash * 0.88); toward(PAN_, smooth(0.45, 0.8, f[PAN]) * (1 - smooth(15, 24, h))); toward(SLUDGE, f[BOG] * 0.45 * (1 - smooth(1.5, 5, up))); if (hot > 0) toward(EMBER, hot * 0.35);
    // rock: grey in the ranges, pale by the sea, in bands of red, or black
    let a = lerp(GREY[0], PALE[0], smooth(0.1, 0.5, patchy + 0.3 - f[RANGE])), c = lerp(GREY[1], PALE[1], smooth(0.1, 0.5, patchy + 0.3 - f[RANGE])), d = lerp(GREY[2], PALE[2], smooth(0.1, 0.5, patchy + 0.3 - f[RANGE]));
    if (red > 0.02) { const t = (h + 5 * n(150, 31) + 200) / 8.5, k = Math.floor(t), s = smooth(0.35, 0.65, t - k), A = BANDS[(k * 5) & 7], B = BANDS[((k + 1) * 5) & 7]; a = lerp(a, lerp(A[0], B[0], s), red); c = lerp(c, lerp(A[1], B[1], s), red); d = lerp(d, lerp(A[2], B[2], s), red); } if (ash > 0.02) { a = lerp(a, LAVA[0], ash); c = lerp(c, LAVA[1], ash); d = lerp(d, LAVA[2], ash); }
    if (scree > 0) { r = lerp(r, lerp(SCREE[0], a, 0.5), scree * 0.8); g = lerp(g, lerp(SCREE[1], c, 0.5), scree * 0.8); b = lerp(b, lerp(SCREE[2], d, 0.5), scree * 0.8); }
    if (snow > 0) { toward(SNOW, snow); a = lerp(a, 0.52, snow * 0.45); c = lerp(c, 0.55, snow * 0.45); d = lerp(d, 0.6, snow * 0.45); }
    if (at.kind === 3) { toward(GRAVEL, 0.75); sandy = Math.max(sandy, 0.7); }
    // by the water
    const y = h - at.water; if (at.kind && at.kind < 3 && at.bank < 7) toward(GRAVEL, (1 - smooth(0, 7, at.bank)) * 0.7 * (1 - f[BOG])); if (up < 5 && at.kind !== 2) { const t = (1 - smooth(1.8, 4.6, up + 1.1 * spotty)) * (1 - smooth(0.03, 0.3, f[BOG])) * (up > -14 ? 1 : 0) * (1 - smooth(8, 16, low)); toward(ash > 0.4 ? BLACK : SHORE, t); sandy = Math.max(sandy, t * 0.8); } else if (at.kind === 2 && y < 2.2) { const t = (1 - smooth(0.7, 2.2, y)) * smooth(0, 7, at.bank); /* a river runs into the lake with its own bed */ toward(SHORE, t * 0.6); sandy = Math.max(sandy, t * 0.5); }
    if (y < 0) toward(warm > 0.62 && up < 0 ? REEF : BED, smooth(0, 5, -y));
    at.r = r; at.g = g; at.b = b; at.rockR = a; at.rockG = c; at.rockB = d; at.sandy = sandy;
  }
  return { plan, at, sample, lie, paint };
}
/** Which country this is, from what `sample` has just found. */
export function country(t: Terrain): number {
  const { at } = t, { w } = at; if (at.h < at.water) return -1; if (at.h < SEA + 3 && w[7] < 0.5) return C.shore; const snow = at.r > 0.7 && at.b > 0.75 && at.h > 70; if (snow) return C.snow; if (w[4] > 0.5) return C.salt; if (w[7] > 0.5) return C.marsh; if (w[5] > 0.5) return at.r < 0.16 ? C.ash : C.red; if (w[3] > 0.5) return C.desert; if (w[2] > 0.5) return C.mountains;
  if (at.trees > 0.5) return at.pines > 0.5 ? C.pines : at.warm > 0.68 ? C.jungle : C.forest; if (w[8] > 0.4) return C.moor; return at.wet < 0.36 ? C.steppe : C.meadow;
}
