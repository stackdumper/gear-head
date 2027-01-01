import { clamp, lerp, smooth } from './math.ts';
import { MEADOW, roadsIn, world } from './land.ts';
import type { Block, Place } from './places.ts';

/**
 * Boggy Hollow: the off-road ground beside the road out of the meadow. It is the same in every world, only turned to the side of the road
 * where no other road comes near, and its edges run into whatever land lies there. Pure data, shared by physics, drawing, map and tests.
 * Places in it are counted as `u` along the road, away from home, and `v` away from the road. Like the land, it is made with + - * / only.
 */
export const HOLLOW = { x: 165, long: 375, near: 17.5, far: 430 };
/** Where the ground gives way: how deep it is soft, and whether that is mud or loose sand. */
export const MUD = 0, SAND = 1;

/** One point of a trail: place, height, then how deep the ground is soft there, whether it is sand, and how much it leans to the right. */
type Node = [u: number, v: number, h: number, o?: { soft?: number; sand?: boolean; lean?: number }];
export interface Trail { id: string; name: string; level: 1 | 2 | 3; ask: string; color: string; nodes: Node[]; /** the course marks, as places along `nodes` counted in points */ gates: number[] }
export const TRAILS: Trail[] = [
  { id: 'puddles', name: 'Puddle Lane', level: 1, color: '#4f9d69', ask: 'Shallow mud and a few bumps. Most cars get through if they keep rolling', gates: [2, 4, 7, 10],
    nodes: [[134, 74, 3], [150, 72, 3], [161, 72, 2.6, { soft: 0.45 }], [180, 72, 2.4, { soft: 0.6 }], [196, 73, 3], [204, 74, 4.4], [212, 77, 3], [220, 81, 4.4], [228, 88, 3.2], [231, 98, 2.6, { soft: 0.5 }], [226, 110, 2.4, { soft: 0.75 }], [212, 117, 2.6, { soft: 0.7 }], [196, 119, 3], [180, 117, 4], [166, 114, 3], [150, 112, 3]] },
  { id: 'ford', name: 'Ford and Ridge', level: 2, color: '#f2b632', ask: 'Through the creek, over the ridge, across a slope and a bowl of loose sand. All wheels driven, or a good run-up', gates: [3, 5, 8, 10, 13, 16],
    nodes: [[82, 80, 3], [72, 96, 3], [68, 112, 2, { soft: 0.9 }], [67, 130, 1, { soft: 1.3 }], [67, 147, 1], [68, 168, -3], [69, 188, -8.6], [70, 205, -9.1], [71, 222, -8.4], [73, 240, -1], [77, 258, 8], [84, 275, 16], [97, 288, 18], [114, 295, 16.5, { lean: 0.24 }], [132, 297, 14, { lean: 0.26 }], [148, 293, 11, { lean: 0.1 }], [161, 285, 8.5, { soft: 1.2, sand: true }], [171, 273, 7.5, { soft: 1.4, sand: true }], [175, 258, 5, { soft: 0.7, sand: true }], [175, 240, -2], [174, 222, -8.2], [173, 205, -9], [173, 189, -8.4], [172, 170, -2, { soft: 0.4, sand: true }], [172, 154, 3]] },
  { id: 'axle', name: 'Axle Deep', level: 3, color: '#d9483b', ask: 'Deep mud, rocks, logs and a steep wet climb. Big wheels, all of them driven, locks and low range, or tracks', gates: [2, 4, 6, 9, 12, 15, 18, 21],
    nodes: [[264, 66, 4], [275, 80, 3.4, { soft: 0.8 }], [286, 95, 3, { soft: 1.7 }], [296, 112, 3, { soft: 1.8 }], [303, 129, 3, { soft: 1 }], [306, 146, 3], [306, 166, -1.5], [304, 187, -8.8, { soft: 0.5 }], [302, 205, -9.5, { soft: 0.6 }], [299, 223, -8.8, { soft: 0.8 }], [297, 240, -4, { soft: 0.35 }], [295, 258, 4.5, { soft: 0.3 }], [293, 276, 13.5, { soft: 0.25 }], [290, 293, 21, { soft: 0.15 }], [284, 309, 23.5], [272, 324, 23.5], [255, 336, 22.5], [238, 344, 20, { lean: 0.26 }], [221, 348, 16.5, { lean: 0.3 }], [204, 348, 13, { lean: 0.22 }], [188, 347, 10], [170, 347, 8, { soft: 0.7 }], [152, 348, 7.4, { soft: 1.8 }], [134, 350, 7.4, { soft: 1.9 }], [116, 350, 7.6, { soft: 1.7 }], [100, 348, 8.4, { soft: 0.6 }], [84, 345, 10], [70, 343, 11]] },
];
/** Half of what a trail leaves free: a machine sixteen studs wide has five studs on each side. */
export const LANE = 13;
const YARD = { u: 110, v: 60, r: 24, h: 3 }, WALLOW = { u: 229, v: 292, a: 34, b: 27, h: 7, soft: 1.9 }, CREEK = 205;

// ---- the ground, worked out once on the same grid that the physics uses --------------------------
const STEP = 2.5, NU = HOLLOW.long / STEP + 1, NV = (HOLLOW.far - HOLLOW.near) / STEP + 1;
interface Grid { h: Float32Array; soft: Float32Array; sand: Uint8Array; /** how far off the middle of the nearest trail */ way: Float32Array; mask: Float32Array }
const hash = (x: number, z: number, s: number) => { let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(z, 0x165667b1) ^ Math.imul(s, 0x9e3779b1 | 0); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b | 0); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35 | 0); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Smooth bumps between -1 and 1, the same in every world. */
const bump = (x: number, z: number, s: number) => { const i = Math.floor(x), j = Math.floor(z), a = x - i, b = z - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b); return lerp(lerp(hash(i, j, s), hash(i + 1, j, s), u), lerp(hash(i, j + 1, s), hash(i + 1, j + 1, s), u), v) * 2 - 1; };

/** A trail as a line of points a stud and a half apart. */
export interface Line { u: Float64Array; v: Float64Array; h: Float64Array; soft: Float64Array; sand: Uint8Array; lean: Float64Array; /** which point each node became */ at: number[] }
function draw(t: Trail): Line {
  const n = t.nodes, out: number[][] = [], at: number[] = [], pick = (i: number) => n[clamp(i, 0, n.length - 1)];
  for (let i = 0; i < n.length - 1; i++) {
    at.push(out.length); const [a, b, c, d] = [-1, 0, 1, 2].map(k => pick(i + k)), long = Math.sqrt((c[0] - b[0]) ** 2 + (c[1] - b[1]) ** 2), many = Math.max(2, Math.round(long / 1.5));
    for (let k = 0; k < many; k++) {
      const s = k / many, f = (j: 0 | 1 | 2) => 0.5 * (2 * b[j] + (c[j] - a[j]) * s + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * s * s + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * s * s * s), e = smooth(0, 1, s), g = (q: 'soft' | 'lean') => lerp(b[3]?.[q] ?? 0, c[3]?.[q] ?? 0, e);
      out.push([f(0), f(1), f(2), g('soft'), b[3]?.sand || c[3]?.sand ? 1 : 0, g('lean')]);
    }
  }
  at.push(out.length); const z = n[n.length - 1]; out.push([z[0], z[1], z[2], z[3]?.soft ?? 0, z[3]?.sand ? 1 : 0, z[3]?.lean ?? 0]);
  const col = (k: number) => Float64Array.from(out, p => p[k]); return { u: col(0), v: col(1), h: col(2), soft: col(3), sand: Uint8Array.from(out, p => p[4]), lean: col(5), at };
}
let lines: Line[] | null = null, grid: Grid | null = null;
export const lineOf = (i: number) => (lines ??= TRAILS.map(draw))[i];

/** The open ground between the trails: rolling, with a creek across the middle and hills behind it. */
function open(u: number, v: number): number {
  let h = 3 + 2.4 * bump(u / 46, v / 46, 1) + 1.1 * bump(u / 19, v / 19, 2) + 0.35 * bump(u / 8, v / 8, 3) + smooth(255, 330, v) * (9 + 5 * bump(u / 60, v / 60, 4));
  const off = Math.abs(v - CREEK - 5 * bump(u / 55, 0.5, 5)), bank = Math.min(off <= 9 ? -10.6 : -10.6 + (off - 9) * 0.42, 40), ends = smooth(18, 60, u) * (1 - smooth(322, 360, u)); h = Math.min(h, lerp(h, bank, ends));
  const y = Math.sqrt((u - YARD.u) ** 2 + (v - YARD.v) ** 2); h = lerp(YARD.h, h, smooth(YARD.r, YARD.r + 22, y));
  const w = Math.sqrt(((u - WALLOW.u) / WALLOW.a) ** 2 + ((v - WALLOW.v) / WALLOW.b) ** 2); return lerp(WALLOW.h, h, smooth(1.05, 1.5, w));
}
function make(): Grid {
  const n = NU * NV, g: Grid = { h: new Float32Array(n), soft: new Float32Array(n), sand: new Uint8Array(n), way: new Float32Array(n), mask: new Float32Array(n) };
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
    const u = i * STEP, v = HOLLOW.near + j * STEP, k = i * NV + j, edge = Math.min(u, HOLLOW.long - u, v - HOLLOW.near, HOLLOW.far - v); g.mask[k] = smooth(0, 45, edge);
    let h = open(u, v), way = 999, soft = 0, sand = 0, sum = 0, all = 0, keep = 1;
    const w = Math.sqrt(((u - WALLOW.u) / WALLOW.a) ** 2 + ((v - WALLOW.v) / WALLOW.b) ** 2); soft = WALLOW.soft * (1 - smooth(0.72, 1, w));
    { const b = smooth(0.1, 0.55, bump(u / 34 + 7, v / 34, 6)) * smooth(-7, -3, h) * (1 - smooth(8, 14, h)) * smooth(20, 40, edge); soft = Math.max(soft, b * 1.1); } // and hollows that never dry, anywhere between the trails
    for (let t = 0; t < TRAILS.length; t++) {
      const L = lineOf(t); let best = 1e9, q = 0; for (let p = 0; p < L.u.length; p++) { const a = L.u[p] - u, b = L.v[p] - v, d = a * a + b * b; if (d < best) { best = d; q = p; } }
      const d = Math.sqrt(best); if (d < way) way = d; if (d > 60) continue; const a = Math.max(0, q - 1), b = Math.min(L.u.length - 1, q + 1), du = L.u[b] - L.u[a], dv = L.v[b] - L.v[a], long = Math.sqrt(du * du + dv * dv), side = ((u - L.u[q]) * -dv + (v - L.v[q]) * du) / long; // to the right of someone driving along
      const rough = L.lean[q] || L.h[q] < -5 ? 0.12 : 0.3, high = L.h[q] - clamp(side, -LANE - 4, LANE + 4) * L.lean[q] + rough * bump(u / 5, v / 5, 7), gap = h > high ? h - high : high - h, near = 1 - smooth(LANE + 1.5, LANE + 8 + Math.min(gap * 1.7, 40), d);
      sum += near * near * high; all += near * near; keep *= 1 - near; const here = L.soft[q] * (1 - smooth(LANE - 2, LANE + 5, d)), clear = 1 - smooth(LANE, LANE + 9, d); soft = Math.max(soft * (1 - clear), here); if (here > 0.05 && L.sand[q]) sand = 1;
    }
    if (all > 0) h = lerp(sum / all, h, keep);
    const y = Math.sqrt((u - YARD.u) ** 2 + (v - YARD.v) ** 2); soft *= smooth(YARD.r + 2, YARD.r + 12, y); g.h[k] = h; g.way[k] = way; g.soft[k] = soft * g.mask[k] < 0.08 ? 0 : soft * g.mask[k]; g.sand[k] = sand;
  }
  return g;
}

// ---- where it lies in this world -----------------------------------------------------------------
let of = -1, side = 1;
/** 1 when the hollow lies to the right of the road out, -1 to the left: wherever the other roads leave more room. */
export function sideOf(): 1 | -1 {
  if (of === world()) return side as 1 | -1; const met = [0, 0], roads = roadsIn(HOLLOW.x, -HOLLOW.far, HOLLOW.x + HOLLOW.long, HOLLOW.far); of = world();
  for (const r of roads) for (let i = 0; i < r.x.length; i++) if (r.x[i] > HOLLOW.x && r.x[i] < HOLLOW.x + HOLLOW.long) { const z = r.z[i], k = z > 0 ? 0 : 1, v = z > 0 ? z : -z; if (v < HOLLOW.far && v > met[k]) met[k] = v; }
  return side = met[0] <= met[1] ? 1 : -1;
}
export const toWorld = (u: number, v: number): [number, number] => [HOLLOW.x + u, sideOf() * v];
export const inHollow = (x: number, z: number) => x > HOLLOW.x && x < HOLLOW.x + HOLLOW.long && (z > HOLLOW.near || z < -HOLLOW.near) && z < HOLLOW.far && z > -HOLLOW.far;
/** Works out the ground of the hollow, which is the same in every world. Whoever has to wait for something else may do it ahead. */
export const readyHollow = () => { grid ??= make(); };
/** What the hollow makes of this place; filled in by `hollow`. */
export const here = { soft: 0, sand: 0, way: 999, mask: 0 };
export const away = () => { here.soft = here.mask = 0; here.way = 999; };
/** The height of the land here, given how it would lie without the hollow. */
export function hollow(x: number, z: number, h: number): number {
  away(); const v = z * sideOf() - HOLLOW.near; if (v <= 0) return h;
  const g = grid ??= make(), p = (x - HOLLOW.x) / STEP, q = v / STEP, i = Math.min(NU - 2, Math.floor(p)), j = Math.min(NV - 2, Math.floor(q)), a = p - i, b = q - j, k = i * NV + j;
  if (!a && !b) { here.soft = g.soft[k]; here.sand = g.sand[k]; here.way = g.way[k]; here.mask = g.mask[k]; return lerp(h, g.h[k], g.mask[k]); }
  const mix = (f: Float32Array) => (f[k] * (1 - b) + f[k + 1] * b) * (1 - a) + (f[k + NV] * (1 - b) + f[k + NV + 1] * b) * a;
  here.soft = mix(g.soft); here.sand = g.sand[k]; here.way = mix(g.way); here.mask = mix(g.mask); return lerp(h, mix(g.h), here.mask);
}

// ---- what stands there ----------------------------------------------------------------------------
const WOOD = '#8a6a48', BARK = '#6b4e35', STONE = ['#8f897d', '#a09788', '#7d786f'];
/** Logs and rocks to climb over. Both leave a machine sixteen studs wide room, but nowhere to go round. */
export function litter(ground: (u: number, v: number) => number): Block[] {
  const out: Block[] = [], way = (t: number, node: number, on = 0) => { const L = lineOf(t), p = clamp(L.at[node] + on, 1, L.u.length - 2), du = L.u[p + 1] - L.u[p - 1], dv = L.v[p + 1] - L.v[p - 1], l = Math.hypot(du, dv); return { u: L.u[p], v: L.v[p], du: du / l, dv: dv / l }; };
  const log = (t: number, node: number, on: number, r: number, up: number, skew = 0) => { const w = way(t, node, on), a = Math.atan2(w.du + skew * w.dv, -(w.dv - skew * w.du)), half = LANE + 1.5; /* lies across */ const c = Math.cos(a), s = Math.sin(a); let g = 1e9; for (const k of [-0.8, 0, 0.8]) g = Math.min(g, ground(w.u + c * half * k, w.v + s * half * k)); out.push({ shape: 'cyl', size: [r, half, 0], at: [w.u, g - r + up, w.v], yaw: a, pitch: Math.PI / 2, color: BARK }); };
  const rock = (u: number, v: number, r: number, up: number, k: number) => out.push({ shape: 'ball', size: [r, 0, 0], at: [u, ground(u, v) - r + up, v], yaw: k, pitch: k * 2, color: STONE[k % 3] });
  log(1, 14, 8, 0.7, 0.6); log(2, 14, 4, 1, 0.8); log(2, 15, 4, 1.1, 1, 0.15); log(2, 16, 1, 1, 0.9, -0.12); log(2, 20, 3, 0.8, 0.7);
  // a bed of rocks down to the second ford
  let n = 0; for (let p = 0; p < 24; p += 3) for (let k = -3; k <= 3; k++) { const w = way(2, 5, p - 4), r = 1.5 + hash(p, k, 8) * 1.4, off = k * 4 + (hash(p, k, 9) - 0.5) * 3, up = 0.35 + hash(p, k, 10) * 0.75; if (hash(p, k, 11) < 0.12) continue; rock(w.u - w.dv * off, w.v + w.du * off, r, up, n++); }
  return out;
}
/** Marks stand this tall, and arches; machines may be ten studs tall and carry something. */
const POLE = 3.4, ARCH = 19;
/** Course marks: a pole on each side, 25 studs apart. */
export interface Gate { u: number; v: number; du: number; dv: number; /** 0 for the start, then the marks, the last is the finish */ n: number }
export function gatesOf(i: number): Gate[] {
  const L = lineOf(i), at = (p: number, n: number): Gate => { const a = clamp(p, 1, L.u.length - 2), du = L.u[a + 1] - L.u[a - 1], dv = L.v[a + 1] - L.v[a - 1], l = Math.hypot(du, dv); return { u: L.u[p], v: L.v[p], du: du / l, dv: dv / l, n }; };
  const g = TRAILS[i].gates; return [at(0, 0), ...g.map((k, n) => at(L.at[k], n + 1)), at(L.u.length - 1, g.length + 1)];
}
const WAY_IN: Gate = { u: 110, v: 24, du: 0, dv: 1, n: 0 };
/** The hollow as a place on the map, with everything that stands in it. */
export function hollowPlace(ground: (x: number, z: number) => number): Place {
  const s = sideOf(), [x, z] = toWorld(YARD.u, YARD.v), y = ground(x, z), high = (u: number, v: number) => ground(HOLLOW.x + u, s * v) - y, blocks: Block[] = [];
  const put = (b: Block) => blocks.push({ ...b, at: [b.at[0] - YARD.u, b.at[1], s * (b.at[2] - YARD.v)], yaw: -s * b.yaw }), post = (u: number, v: number, r: number, tall: number, color: string, ghost = false) => put({ shape: 'cyl', size: [r, tall / 2 + 0.5, 0], at: [u, high(u, v) + tall / 2 - 0.5, v], yaw: 0, pitch: 0, color, ghost });
  for (const b of litter(high)) put(b);
  TRAILS.forEach((t, i) => gatesOf(i).forEach((g, n, all) => { const end = n === 0 || n === all.length - 1; for (const k of [-1, 1]) { const u = g.u - g.dv * k * LANE, v = g.v + g.du * k * LANE; post(u, v, end ? 0.55 : 0.22, end ? ARCH : POLE, end ? WOOD : t.color, !end); if (!end) put({ shape: 'cyl', size: [0.3, 0.45, 0], at: [u, high(u, v) + POLE - 0.6, v], yaw: 0, pitch: 0, color: '#f4efe3', ghost: true }); }
    if (end) { const a = Math.atan2(g.du, -g.dv), h0 = Math.max(high(g.u - g.dv * LANE, g.v + g.du * LANE), high(g.u + g.dv * LANE, g.v - g.du * LANE)); put({ shape: 'box', size: [LANE + 1, 1.1, 0.35], at: [g.u, h0 + ARCH - 1.4, g.v], yaw: a, pitch: 0, color: t.color }); } }));
  for (const k of [-1, 1]) post(WAY_IN.u + k * LANE, WAY_IN.v, 0.55, ARCH, WOOD); put({ shape: 'box', size: [LANE + 1, 1.1, 0.35], at: [WAY_IN.u, Math.max(high(WAY_IN.u - LANE, WAY_IN.v), high(WAY_IN.u + LANE, WAY_IN.v)) + ARCH - 1.4, WAY_IN.v], yaw: 0, pitch: 0, color: WOOD });
  // a tower with a flag beside the yard, to be seen from the bench
  const tu = YARD.u - 40, tv = YARD.v - 8, g = high(tu, tv); for (const a of [-1, 1]) for (const b of [-1, 1]) put({ shape: 'box', size: [0.6, 15, 0.6], at: [tu + a * 4, g + 14, tv + b * 4], yaw: 0, pitch: 0, color: WOOD }); for (const h of [8, 18]) for (const a of [-1, 1]) { put({ shape: 'box', size: [4.5, 0.4, 0.3], at: [tu, g + h, tv + a * 4], yaw: 0, pitch: 0, color: WOOD }); put({ shape: 'box', size: [0.3, 0.4, 4.5], at: [tu + a * 4, g + h, tv], yaw: 0, pitch: 0, color: WOOD }); }
  put({ shape: 'box', size: [5.6, 0.5, 5.6], at: [tu, g + 29, tv], yaw: 0, pitch: 0, color: '#d8c7a6' }); put({ shape: 'cone', size: [6.5, 2.4, 0], at: [tu, g + 36.5, tv], yaw: 0, pitch: 0, color: '#b0432f' }); for (const a of [-1, 1]) for (const b of [-1, 1]) put({ shape: 'box', size: [0.35, 2.6, 0.35], at: [tu + a * 4.6, g + 32, tv + b * 4.6], yaw: 0, pitch: 0, color: WOOD });
  return { id: 'hollow', kind: MEADOW, name: 'Boggy Hollow', ask: 'Mud, a ford, rocks and hills, with three marked trails. Big wheels, locks, low range or tracks', x, y, z, r: 30, yaw: 0, flag: [-40, g + 39, s * -8], up: -6, pace: 0, blocks };
}
/** The way in from the road. */
export const ENTRY = WAY_IN;
/** Where the crossbar of an arch hangs above the world's zero: over the higher of its two feet. */
export const beam = (g: Gate, ground: (x: number, z: number) => number) => Math.max(...[-1, 1].map(k => ground(...toWorld(g.u - g.dv * k * LANE, g.v + g.du * k * LANE)))) + ARCH - 1.4;
/** What is written up, and where: over the way in, on every start and finish, and beside the road out of the meadow. `yaw` faces the one who reads it. */
export interface Board { x: number; y: number; z: number; yaw: number; wide: number; text: string; small: string; color: string; both: boolean; post: boolean }
export function boards(ground: (x: number, z: number) => number): Board[] {
  const s = sideOf(), out: Board[] = [], hang = (g: Gate, text: string, small: string, color: string) => { const [x, z] = toWorld(g.u, g.v); out.push({ x, y: beam(g, ground), z, yaw: Math.atan2(-g.du, -s * g.dv), wide: 15, text, small, color, both: true, post: false }); };
  hang(WAY_IN, 'Boggy Hollow', 'Mud, a ford, rocks and hills', '#4b3524'); TRAILS.forEach((t, i) => { const g = gatesOf(i); hang(g[0], t.name, ['', 'Easy', 'Middling', 'Hard'][t.level], t.color); hang(g[g.length - 1], 'Finish', t.name, t.color); });
  for (const [x, z, small] of [[62, 13, '210 studs along this road'], [225, 14, 'Next turning']] as [number, number, string][]) out.push({ x, y: ground(x, s * z) + 5, z: s * z, yaw: -Math.PI / 2, wide: 9, text: 'Boggy Hollow', small, color: '#4b3524', both: false, post: true });
  return out;
}
