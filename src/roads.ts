import { clamp, lerp, smooth } from './math.ts';
import { AHEAD, shun } from './lanes.ts';
import type { Lanes, Stop, Way } from './lanes.ts';
import { at, planned, sample } from './land.ts';
import { HALF as FAR_SIDE, ROUND, onto, short } from './round.ts';
import { CLEAR, EXITS, SIZE, STEP } from './world.ts';

/**
 * Real roads from the lines of lanes.ts: each finds the easiest line through the land near its own, is cut through bumps and laid over dips until it is nowhere too steep, and gets a bridge wherever there is water or a gap.
 * That is done for one way at a time, when somebody comes near. Like the land it is made with + - * / and square roots only.
 */
export interface Road {
  id: string; /** the two stops that the whole way joins, of which this may be only a piece, and whether it begins or ends there */ from: Stop; to: Stop; first: boolean; last: boolean; long: number;
  /** a point every dozen studs, the height it runs at, the height of the land there, and which stretches are bridges (from a point to the next) */ x: Float64Array; z: Float64Array; h: Float64Array; land: Float64Array; bridge: Uint8Array;
  /** which exit of the meadow it comes from, or -1, and how many steps it shares with the track of that */ exit: number; lead: number; box: number[]; /** how near the end of a bridge is, from 1 right there to 0 forty studs off */ shore: Float64Array; planks?: Plank[];
  /** the piece that comes after this one */ next: Road | null; /** the road itself, for one that is only the same again a trip round further on, and how far that is */ root: Road; dx: number; dz: number; copies?: Map<string, Road>;
}
/** Roads are level a little further out than the railings of a bridge stand, so that both ends of a bridge lie on firm ground. */
const BIN = 128, BESIDE = 75, WIDE = CLEAR + 1, PAST = 6.5, BLOCK = 600, MARGIN = 420, /** steepest that a road ever is */ STEEP = 0.15, /** this much over the land it goes on a bridge */ GAP = 11, PIECE = 130, /** the widest dry dip with a bridge over it, in steps */ DIP = 15, /** and the widest gorge, and how deep that has to be */ CHASM = 32, DEEP = 30;
interface Whole { n: number; way: Way; box: number[]; pieces: Road[] | null }
let net: Lanes = { stops: [], villages: [], ways: [], apart: 0 }, lie: (x: number, z: number, cell: number) => number = () => 0, water = () => -8, wholes: Whole[] = [];
const near = new Map<number, Whole[]>(), ready = new Set<number>(), bins = new Map<number, { road: Road; n: number; a: number; b: number }[]>(), high = new Map<number, number>(); let block = -1;
const key = (x: number, z: number) => (x + 0x8000) * 0x10000 + z + 0x8000, blockOf = (x: number, z: number) => key(Math.floor(x / BLOCK), Math.floor(z / BLOCK));
/** Another world: its lines, and the land without any roads, with the level of its water. */
export function setRoads(l: Lanes, ground: typeof lie, level: typeof water) {
  net = l; lie = ground; water = level; for (const m of [near, ready, bins, high]) m.clear(); block = -1;
  wholes = l.ways.map((way, n) => { const xs = way.pts.map(p => p[0]), zs = way.pts.map(p => p[1]); return { n, way, pieces: null, box: [Math.min(...xs) - MARGIN, Math.min(...zs) - MARGIN, Math.max(...xs) + MARGIN, Math.max(...zs) + MARGIN] }; });
  const all = ROUND / BLOCK, half = all / 2; for (const w of wholes) for (let k = 0; k < w.way.pts.length; k++) for (const t of [0, 0.5]) { const [a, b] = w.way.pts[k], [c, d] = w.way.pts[Math.min(k + 1, w.way.pts.length - 1)], x = lerp(a, c, t), z = lerp(b, d, t); for (let i = Math.floor((x - MARGIN) / BLOCK); i <= Math.floor((x + MARGIN) / BLOCK); i++) for (let j = Math.floor((z - MARGIN) / BLOCK); j <= Math.floor((z + MARGIN) / BLOCK); j++) { const q = key(((i + half) % all + all) % all - half, ((j + half) % all + all) % all - half), o = near.get(q); if (!o) near.set(q, [w]); else if (!o.includes(w)) o.push(w); } }
}
export const network = () => { planned(); return net; };
/** How high the road runs at every stop: on the ground there, or nearer to its neighbours where the way between them would be too steep. */
const heightOf = (stop: number) => {
  if (!high.size) { const { stops, ways } = net, h = stops.map(q => (q.kind === 'exit' ? EXITS[q.n].h.at(-1)! : Math.max(lie(q.x, q.z, 8), water() + 2.5)));
    for (let n = 0; n < 40; n++) for (const { from: a, to: b, long } of ways) { const most = long * 0.1, d = h[b] - h[a], over = d > most ? d - most : d < -most ? d + most : 0; if (!over) continue; const fa = stops[a].kind === 'exit' ? 0 : 1, fb = stops[b].kind === 'exit' ? 0 : 1; if (fa + fb) { h[a] += (over * fa) / (fa + fb); h[b] -= (over * fb) / (fa + fb); } }
    h.forEach((v, i) => high.set(i, v)); } return high.get(stop)!; };

const SIDEWAYS = 20, /** how far two roads keep from one another */ APART = 100, LANES = 9, RUN = 46, STEPS = 4;
function survey(w: Whole): Road {
  let { from, to, pts } = w.way; if (net.stops[to].kind === 'exit') { [from, to] = [to, from]; pts = pts.slice().reverse(); } const a = net.stops[from], b = net.stops[to], exit = a.kind === 'exit' ? EXITS[a.n] : null, on = exit && !a.n ? AHEAD : 0, last = pts.length - 1;
  let p = pts; for (let r = 0; r < 2; r++) p = p.map(([x, z], i) => (i && i < last ? [x * 0.5 + 0.25 * (p[i - 1][0] + p[i + 1][0]), z * 0.5 + 0.25 * (p[i - 1][1] + p[i + 1][1])] : [x, z]));
  // Stations along that line, and at each of them a fan of places to either side; the easiest way through is kept: not steep, not wet, not crooked.
  const off = [0]; for (let i = 1; i <= last; i++) off.push(off[i - 1] + Math.sqrt((p[i][0] - p[i - 1][0]) ** 2 + (p[i][1] - p[i - 1][1]) ** 2)); const n = Math.max(3, Math.round(off[last] / RUN)), run = off[last] / n, sx = new Float64Array(n + 1), sz = new Float64Array(n + 1);
  for (let s = 0, i = 0; s <= n; s++) { const d = s === n ? off[last] : s * run; while (i < last - 1 && off[i + 1] < d) i++; const t = clamp((d - off[i]) / (off[i + 1] - off[i]), 0, 1); sx[s] = lerp(p[i][0], p[i + 1][0], t); sz[s] = lerp(p[i][1], p[i + 1][1], t); }
  const mid = LANES >> 1, nx = new Float64Array(n + 1), nz = new Float64Array(n + 1); for (let s = 0; s <= n; s++) { const i = Math.max(0, s - 2), j = Math.min(n, s + 2), u = sx[j] - sx[i], v = sz[j] - sz[i], l = Math.sqrt(u * u + v * v) || 1; nx[s] = -v / l; nz[s] = u / l; }
  const px = (s: number, l: number) => sx[s] + nx[s] * (l - mid) * SIDEWAYS, pz = (s: number, l: number) => sz[s] + nz[s] * (l - mid) * SIDEWAYS, top = new Float64Array((n + 1) * LANES), cost = new Float64Array((n + 1) * LANES).fill(1e9), back = new Int8Array((n + 1) * LANES), bad = new Float64Array((n + 1) * LANES), free = (s: number, l: number) => { const o = l > mid ? l - mid : mid - l; return o <= s && o <= n - s; };
  // The lines of other ways that pass close by. Side by side, one road high and one low, they would only bury each other.
  const lines: number[][] = []; for (const o of wholes) if (o !== w && short(o.box[0] - w.box[0]) < w.box[2] - w.box[0] && short(w.box[0] - o.box[0]) < o.box[2] - o.box[0] && short(o.box[1] - w.box[1]) < w.box[3] - w.box[1] && short(w.box[1] - o.box[1]) < o.box[3] - o.box[1]) for (let i = 1; i < o.way.pts.length; i++) { const [a, b] = o.way.pts[i - 1], [c, d] = o.way.pts[i]; lines.push([a, b, c - a, d - b]); }
  const close = (s: number) => lines.filter(([a, b, u, v]) => { const e = short(sx[s] - a - u / 2), f = short(sz[s] - b - v / 2), r = APART + 90; return e * e + f * f < 2 * (r * r + (u * u + v * v) / 4); }), beside = (x: number, z: number, list: number[][]) => { let m = APART * APART; for (const [a, b, u, v] of list) { const e = short(x - a), f = short(z - b), t = clamp((e * u + f * v) / (u * u + v * v), 0, 1), g = e - u * t, k = f - v * t; if (g * g + k * k < m) m = g * g + k * k; } return 1 - Math.sqrt(m) / APART; };
  for (let s = 0; s <= n; s++) { const list = s > 3 && s < n - 3 ? close(s) : []; for (let l = 0; l < LANES; l++) if (free(s, l)) { const x = px(s, l), z = pz(s, l), h = lie(onto(x), onto(z), 16), y = water(), k = s * LANES + l; top[k] = h; if (h < y + 1) { top[k] = y + 5; bad[k] = h < y ? 4 : 1; } if (x < 900 && x > -900 && z < 900 && z > -900 && shun(x, z)) bad[k] += 60; if (list.length) bad[k] += 8 * beside(x, z, list); } }
  cost[mid] = 0; for (let s = 1; s <= n; s++) for (let l = 0; l < LANES; l++) { if (!free(s, l)) continue; const k = s * LANES + l, h = top[k], here = bad[k] + (l > mid ? l - mid : mid - l) * 0.04 + (l && l < LANES - 1 && free(s, l - 1) && free(s, l + 1) ? Math.abs(top[k + 1] - top[k - 1]) / 50 : 0.3);
    for (let d = -1; d <= 1; d++) { const o = k - LANES + d; if (l + d < 0 || l + d >= LANES || cost[o] > 1e8) continue; const g = (h - top[o]) / run / 0.09, c = cost[o] + here + g * g + d * d * 0.3; if (c < cost[k]) { cost[k] = c; back[k] = d; } } }
  const kx: number[] = [], kz: number[] = []; for (let s = n, l = mid; s >= 0; s--) { kx.unshift(px(s, l)); kz.unshift(pz(s, l)); l += back[s * LANES + l]; }
  for (let r = 0; r < 2; r++) for (const q of [kx, kz]) { let was = q[0]; for (let i = 1; i < n; i++) { const v = q[i]; q[i] = v * 0.5 + 0.25 * (was + q[i + 1]); was = v; } }
  const lead = exit ? exit.pts.length - 1 : 0, X: number[] = [], Z: number[] = []; if (exit) { for (let i = 0; i < lead; i++) { X.push(exit.pts[i][0]); Z.push(exit.pts[i][1]); } for (let i = 0; i < on; i++) { X.push(exit.pts[lead][0] + i * 12); Z.push(exit.pts[lead][1]); } }
  const before = exit ? [X.at(-1)!, Z.at(-1)!] : null;
  for (let s = 0; s < n; s++) for (let k = 0; k < STEPS; k++) { const t = k / STEPS, f = (v: number[], e: 0 | 1) => { const p1 = v[s], p2 = v[s + 1], p0 = s ? v[s - 1] : before ? p1 + (before[e] - p1) * 3 : p1 * 2 - p2, p3 = s + 2 <= n ? v[s + 2] : p2 * 2 - p1; return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t); }; X.push(f(kx, 0)); Z.push(f(kz, 1)); }
  X.push(kx[n]); Z.push(kz[n]);
  // The same line in even steps: where it bends the points would crowd together, and the road would climb too much between them.
  { const k0 = exit ? lead + on : 0, U = X.slice(k0), V = Z.slice(k0); for (let r = 0; r < 3; r++) for (const q of [U, V]) { let was = q[0]; for (let i = 1; i < q.length - 1; i++) { const v = q[i]; q[i] = v * 0.5 + 0.25 * (was + q[i + 1]); was = v; } }
    const d = [0]; for (let i = 1; i < U.length; i++) d.push(d[i - 1] + Math.sqrt((U[i] - U[i - 1]) ** 2 + (V[i] - V[i - 1]) ** 2)); const m = Math.max(12, Math.round(d[d.length - 1] / (RUN / STEPS))); X.length = Z.length = k0; for (let k = 0, i = 0; k <= m; k++) { const t = (d[d.length - 1] * k) / m; while (i < U.length - 2 && d[i + 1] < t) i++; const f = k === m ? 1 : clamp((t - d[i]) / (d[i + 1] - d[i] || 1), 0, 1); X.push(lerp(U[i], U[i + 1], f)); Z.push(lerp(V[i], V[i + 1], f)); } }

  // How high it runs. Over water there has to be room under the bridge, and beside it the road stays dry.
  const many = X.length, x = Float64Array.from(X), z = Float64Array.from(Z), h = new Float64Array(many), land = new Float64Array(many), bridge = new Uint8Array(many), wet = new Uint8Array(many), low0 = new Float64Array(many), step = RUN / STEPS * 0.97; let most = STEEP * step;
  for (let i = 0; i < many; i++) { land[i] = lie(onto(x[i]), onto(z[i]), 6); const w = water(), dry = w < land[i]; wet[i] = dry ? 0 : 1; low0[i] = dry ? Math.min(w + 2, land[i] + 2) : w + 5; if (i < many - 1 && i >= lead) { const y = lie(onto((x[i] + x[i + 1]) / 2), onto((z[i] + z[i + 1]) / 2), 6), v = water(); if (v > y) { wet[i] |= 2; low0[i] = Math.max(low0[i], v + 5); } } h[i] = Math.max(land[i], low0[i]); }
  let longDry = false; const chasm = new Uint8Array(many); const ease0 = h.slice(), bridges = () => {
  // Cut through the bumps and fill the dips until nowhere is too steep, then round it off.
  const slack = (v: Float64Array, s: 1 | -1) => { for (let i = 1; i < many; i++) v[i] = s > 0 ? Math.max(v[i], v[i - 1] - most) : Math.min(v[i], v[i - 1] + most); for (let i = many - 2; i >= 0; i--) v[i] = s > 0 ? Math.max(v[i], v[i + 1] - most) : Math.min(v[i], v[i + 1] + most); return v; };
  const up = slack(ease0.slice(), 1), low = slack(ease0.slice(), -1), floor = slack(low0.slice(), 1), soft = new Float64Array(many), fill = new Float64Array(many).fill(0.4), start = heightOf(from), end = heightOf(to), flat = new Float64Array(many); for (let i = 0; i < many; i++) { let s = 0; for (let k = -6; k <= 6; k++) { const q = clamp(i + k, 0, many - 1); s += up[q] * 0.4 + low[q] * 0.6; } soft[i] = Math.max(s / 13, floor[i]); }
  // Over a gorge it goes from rim to rim.
  chasm.fill(0); for (let i = lead + 6; i < many - 6; i++) { let k = i, most = 0; while (k < many && up[k] - land[k] > GAP) { most = Math.max(most, up[k] - land[k]); k++; } if (k > i && k - i <= CHASM && k < many - 6 && most > DEEP) for (let q = i - 5; q < k + 5; q++) { fill[q] = 1; chasm[q] = 1; } if (k > i) i = k; }
  // A bridge over a narrow dip is fine, but into a wide dry valley the road goes down.
  for (let i = 0; i < many; i++) { let k = i, sea = 0; while (k < many && soft[k] - land[k] > GAP - 2) sea += wet[k++] ? 1 : 0; if (k - i > DIP && sea < (k - i) / 3 && !chasm[i]) for (let q = Math.max(0, i - 8); q < Math.min(many, k + 8); q++) fill[q] = 0; if (k > i) i = k; }
  for (let i = 0; i < many; i++) { let s = 0; for (let k = -6; k <= 6; k++) { const q = clamp(i + k, 0, many - 1); s += low[q] + (up[q] - low[q]) * fill[q]; } soft[i] = s / 13; } { const a = slack(soft.slice(), 1), b = slack(soft.slice(), -1); for (let i = 0; i < many; i++) soft[i] = Math.max((a[i] + b[i]) / 2, floor[i]); }
  for (let i = 0; i < many; i++) { const a = most * Math.max(0, i - lead), c = most * (many - 1 - i); flat[i] = exit && i <= lead ? exit.h[i] : Math.max(clamp(clamp(soft[i], start - a, start + a), end - c, end + c), i > lead + 1 && i < many - 2 ? floor[i] : -1e9); }
  for (let i = 0; i < many; i++) { const r = Math.min(3, i <= lead ? 0 : i - lead, many - 1 - i); let s = 0; for (let k = -r; k <= r; k++) s += flat[i + k]; h[i] = s / (2 * r + 1); }
  bridge.fill(0); for (let i = lead + 3; i < many - 4; i++) if (wet[i] || wet[i + 1] || (wet[i - 1] & 2) || Math.max(h[i] - land[i], h[i + 1] - land[i + 1]) > GAP) bridge[i] = 1;
  for (let i = lead + 4; i < many - 5; i++) if (!bridge[i] && bridge[i - 1] && (bridge[i + 1] || bridge[i + 2])) bridge[i] = 1; // no single step of bank between two bridges
  let dry = 0, longest = 0, deep = false; longDry = false; for (let i = 0; i < many; i++) { dry = bridge[i] && !wet[i] && !chasm[i] ? dry + 1 : bridge[i] ? dry : 0; if (dry > longest) longest = dry; if (dry > DIP + 20) longDry = true; if (land[i] - h[i] > 45) deep = true; } return deep ? many : longest; };
  if (bridges() > DIP + 5) { most = 0.19 * step; if (bridges() > DIP + 20 && longDry) { most = 0.23 * step; bridges(); } } // where that would mean a long bridge over dry land or a deep trench, it may be steeper
  const shore = new Float64Array(many); for (let i = 0; i < many; i++) if (bridge[i] !== (i ? bridge[i - 1] : 0)) for (let k = -4; k <= 4; k++) { const q = i + k; if (q >= 0 && q < many) { const u = x[q] - x[i], v = z[q] - z[i]; shore[q] = Math.max(shore[q], 1 - Math.sqrt(u * u + v * v) / 40); } }
  const road = { id: `w${w.n}`, from: a, to: b, first: true, last: true, long: w.way.long, x, z, h, land, bridge, exit: exit ? a.n : -1, lead, shore, box: boxOf(x, z), next: null, dx: 0, dz: 0 } as unknown as Road; road.root = road; return road;
}
const boxOf = (x: Float64Array, z: Float64Array) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < x.length; i++) { if (x[i] < a) a = x[i]; if (x[i] > c) c = x[i]; if (z[i] < b) b = z[i]; if (z[i] > d) d = z[i]; } return [a, b, c, d]; };
/** The pieces of one way: each only so long that it can be drawn and built at once, and none of them ends on or near a bridge. */
function piecesOf(w: Whole): Road[] {
  if (w.pieces) return w.pieces; const r = survey(w), many = r.x.length; w.pieces = []; let a = 0;
  while (a < many - 1) { let b = a + PIECE; while (b < many - 40 && !(r.shore[b] === 0 && !r.bridge[b] && !r.bridge[b - 1])) b += 5; if (b >= many - 40) b = many - 1; const cut = <T extends Float64Array | Uint8Array>(v: T) => v.subarray(a, b + 1) as T, x = cut(r.x), z = cut(r.z);
    const o: Road = { ...r, id: `${r.id}.${w.pieces.length}`, first: a === 0, last: b === many - 1, x, z, h: cut(r.h), land: cut(r.land), bridge: cut(r.bridge), shore: cut(r.shore), lead: a ? 0 : r.lead, exit: a ? -1 : r.exit, box: boxOf(x, z) }; o.root = o; const p = w.pieces.at(-1); if (p) p.next = o; w.pieces.push(o); a = b; }
  note(r, w.n); return w.pieces;
}
/** The same road again, so many trips round further on. */
function moved(r: Road, kx: number, kz: number): Road {
  if (!kx && !kz) return r; const k = `${kx},${kz}`, old = (r.copies ??= new Map()).get(k); if (old) return old; const dx = kx * ROUND, dz = kz * ROUND, by = (s: Stop): Stop => ({ ...s, x: s.x + dx, z: s.z + dz }), [a, b, c, d] = r.box;
  const o: Road = { ...r, id: `${r.id}@${k}`, x: r.x.map(v => v + dx), z: r.z.map(v => v + dz), from: by(r.from), to: by(r.to), box: [a + dx, b + dz, c + dx, d + dz], dx, dz, planks: undefined, copies: undefined, next: r.next && moved(r.next, kx, kz) }; r.copies.set(k, o); return o;
}
/** Makes it known to the land it runs through, in the one true range. */
function note(road: Road, n: number) {
  for (const kx of [-1, 0, 1]) for (const kz of [-1, 0, 1]) {
    if (![0, 1].every(k => { const off = [kx, kz][k] * ROUND; return road.box[k] + off - BESIDE < FAR_SIDE && road.box[k + 2] + off + BESIDE >= -FAR_SIDE; })) continue;
    const r = kx || kz ? { ...road, x: road.x.map(v => v + kx * ROUND), z: road.z.map(v => v + kz * ROUND) } : road, { x, z } = r, many = x.length, all = FAR_SIDE / BIN;
    for (let i = 0; i < many - 1; i++) {
      const x0 = Math.floor((Math.min(x[i], x[i + 1]) - BESIDE) / BIN), x1 = Math.floor((Math.max(x[i], x[i + 1]) + BESIDE) / BIN), z0 = Math.floor((Math.min(z[i], z[i + 1]) - BESIDE) / BIN), z1 = Math.floor((Math.max(z[i], z[i + 1]) + BESIDE) / BIN);
      for (let u = Math.max(x0, -all); u <= x1 && u < all; u++) for (let w = Math.max(z0, -all); w <= z1 && w < all; w++) { const k = key(u, w); let list = bins.get(k); if (!list) bins.set(k, list = []); const e = list.at(-1)?.road === r ? list.at(-1)! : list.find(q => q.road === r && q.b >= i - 2); if (e) e.b = i; else list.push({ road: r, n, a: i, b: i }); }
    }
  }
  // In the same order whoever came by first, or the last digit of a height would depend on that.
  for (const l of bins.values()) if (l.length > 1) l.sort((p, q) => p.n - q.n || p.a - q.a);
}
/** All roads that come within reach of this box, which may lie anywhere, also past the end of the range. */
export function roadsIn(x0: number, z0: number, x1: number, z1: number): Road[] {
  planned(); const out: Road[] = [], laps = (a: number, b: number, lo: number, hi: number) => { const l: number[] = []; for (let k = Math.ceil((lo - b) / ROUND); a + k * ROUND <= hi; k++) l.push(k); return l; };
  for (const w of wholes) for (const kx of laps(w.box[0], w.box[2], x0, x1)) for (const kz of laps(w.box[1], w.box[3], z0, z1)) {
    if (!w.pieces) { let some = false; const dx = kx * ROUND, dz = kz * ROUND; for (const [a, b] of w.way.pts) if (a + dx > x0 - MARGIN && a + dx < x1 + MARGIN && b + dz > z0 - MARGIN && b + dz < z1 + MARGIN) { some = true; break; } if (!some) continue; }
    for (const r of piecesOf(w)) { const [a, b, c, d] = r.box; if (a + kx * ROUND <= x1 && c + kx * ROUND >= x0 && b + kz * ROUND <= z1 && d + kz * ROUND >= z0) out.push(moved(r, kx, kz)); }
  } return out;
}
/** Surveys the roads near this place, unless that was done. That asks for the land at many other places, so it has to come before whoever wants to know more about this one. */
export function lay(x: number, z: number) { const k = blockOf(x, z); if (k === block) return; if (!ready.has(k)) { for (const w of near.get(k) ?? []) piecesOf(w); ready.add(k); } block = k; }
/** Survey one road ahead of time, so that arriving there costs nothing. Returns whether there was one to do. */
export function prepare(x: number, z: number, reach: number): boolean {
  planned(); for (let r = 0; r <= reach; r += BLOCK) for (let u = -r; u <= r; u += BLOCK) for (let v = -r; v <= r; v += BLOCK) {
    if (Math.max(u < 0 ? -u : u, v < 0 ? -v : v) !== r) continue; const k = blockOf(onto(x + u), onto(z + v)); if (ready.has(k)) continue; for (const w of near.get(k) ?? []) if (!w.pieces) { piecesOf(w); return true; } ready.add(k);
  } return false;
}
/** Lays the roads into the land at this place: fills at.road and at.side, and returns the height. */
export function paved(x: number, z: number, h: number): number {
  let roof = 1e9; at.road = at.span = 999; lay(x, z); const list = bins.get(key(Math.floor(x / BIN), Math.floor(z / BIN))); if (!list) return h;
  let keep = 1, sum = 0, all = 0;
  for (let e = 0; e < list.length; e++) {
    const { road: r, n } = list[e]; let best = 1e9, high = 0, side = 1, over = 1e9, past = 0, under = 1e9, firm = 0; const X = r.x, Z = r.z;
    for (;;) { const { a, b } = list[e];
      for (let i = a; i <= b; i++) {
        const u = X[i + 1] - X[i], w = Z[i + 1] - Z[i], p = x - X[i], q = z - Z[i], raw = (p * u + q * w) / (u * u + w * w), t = raw < 0 ? 0 : raw > 1 ? 1 : raw;
        const e = p - u * t, f = q - w * t, d = e * e + f * f; if (r.bridge[i]) { if (d < over) { over = d; const y = r.h[i] + (r.h[i + 1] - r.h[i]) * t; if (d < at.span * at.span) { at.span = Math.sqrt(d); at.deck = y; } if (d < 3600) under = below(y, Math.sqrt(d), Math.min(r.bridge[i - 1] ? 99 : raw * Math.sqrt(u * u + w * w), r.bridge[i + 1] ? 99 : (1 - raw) * Math.sqrt(u * u + w * w))); } } else if (d < best) { best = d; high = r.h[i] + (r.h[i + 1] - r.h[i]) * t; firm = r.shore[i] + (r.shore[i + 1] - r.shore[i]) * t; side = u * q - w * p < 0 ? -1 : 1; past = raw < 0 && r.bridge[i - 1] ? -raw * Math.sqrt(u * u + w * w) : raw > 1 && r.bridge[i + 1] ? (raw - 1) * Math.sqrt(u * u + w * w) : 0; }
      }
      if (e + 1 < list.length && list[e + 1].n === n && list[e + 1].road === r) e++; else break; }
    if (under < roof) roof = under;
    if (best > BESIDE * BESIDE) continue; const d = Math.sqrt(best); if (d < at.road) { at.road = d; at.side = side; }
    const gap = h > high ? h - high : high - h, k = 1 - smooth(WIDE, WIDE + 9 + Math.min(gap * 1.8, BESIDE - 9.5 - WIDE), past ? d + ((WIDE - PAST) * past) / d : d); keep *= 1 - k; const pull = k * k * (1 + 400 * firm * firm * (1 - smooth(WIDE - 1, WIDE + 6, d))); sum += pull * high; all += pull; // where a bridge ends its own road has the say, so that no other one makes a step there
  }
  if (all > 0) h = lerp(sum / all, h, keep); return h < roof ? h : roof;
}
/** How high the land may reach at a bridge: up to the road where that runs onto the deck, then falling away under it, and beside it no steeper than a bank. `inn`: how far in from the nearer end. The bank a road ends in reaches no further out under the bridge than it is needed. */
const below = (deck: number, d: number, inn: number) => (inn <= 0 ? 1e9 : deck - Math.min(inn * 0.04, 0.16) - clamp((inn - 5) * 0.5, 0, 2.6) + Math.max(0, d - DECK_HALF - 1.5) * 1.1);
/** Is this beside the first stretch of the road straight ahead? Nothing grows there to run into. */
export const avenue = (x: number, z: number) => x > SIZE / 2 && x < 200 + AHEAD * 12 && z > -23 && z < 23;

/** The next village, landmark or the meadow for somebody who goes along a road, through as many forks as it takes, and how far that is. `back`: against the way it was made. */
export function leadsTo(r: Road, back: boolean): { stop: Stop; far: number } | null {
  const id = (s: Stop) => net.stops.findIndex(q => q === s || q.kind === s.kind && q.n === s.n && !short(q.x - s.x) && !short(q.z - s.z)), from = id(back ? r.to : r.from), to = id(back ? r.from : r.to), far = new Map<number, number>([[from, -1]]), next: [number, number][] = [[to, r.long]];
  for (let n = 0; next.length && n < 40; n++) { next.sort((a, b) => a[1] - b[1]); const [s, d] = next.shift()!; if (far.has(s)) continue; far.set(s, d); if (net.stops[s].kind !== 'fork') return { stop: net.stops[s], far: d }; for (const w of net.ways) { if (w.from === s) next.push([w.to, d + w.long]); if (w.to === s) next.push([w.from, d + w.long]); } } return null;
}

/** Bridges carry their road over water and gaps: a plank for every step, in world places. `ends`: where it begins and ends, and which way is across there. Neighbours share their ends, so a deck that bends has neither gaps nor corners sticking out. */
export interface Plank { x: number; y: number; z: number; long: number; yaw: number; pitch: number; first: boolean; last: boolean; /** has it a railing on the left and on the right: none where another road runs into it */ rails: [boolean, boolean]; k: number; ends: [Joint, Joint]; legs: { x: number; z: number; foot: number; top: number }[] }
interface Joint { x: number; y: number; z: number; u: number; w: number }
/** Half the width of a deck. The railings stand on its edges and leave CLEAR to each side of the middle. */
export const RAIL = { in: CLEAR, out: CLEAR + 0.5, high: 1.6 }, DECK_HALF = RAIL.out + 0.15, SLAB = 0.7;
/** Three beams run along under the deck, and every third plank rests on a pair of legs with a beam across. All in studs from the middle, or down from the deck. */
export const BEAMS = [-9, 0, 9], BEAM = { half: 0.55, down: 2 }, LEG = { off: 9, r: 1.15 }, HEAD = { along: 0.9, out: 10.8, down: 3.3 };
export function planks(r: Road): Plank[] {
  if (r.planks) return r.planks; if (r.root !== r) { const { dx, dz } = r, by = <T extends { x: number; z: number }>(o: T): T => ({ ...o, x: o.x + dx, z: o.z + dz }); return r.planks = planks(r.root).map(p => ({ ...by(p), ends: [by(p.ends[0]), by(p.ends[1])], legs: p.legs.map(by) })); }
  const { x: X, z: Z, h: H } = r, out: Plank[] = [], joint = (i: number): Joint => {
    const n = (k: number) => { const u = X[k + 1] - X[k], w = Z[k + 1] - Z[k], l = Math.sqrt(u * u + w * w); return [-w / l, u / l]; }, [a, b] = n(i - 1), [c, d] = n(i), k = 1 + a * c + b * d; return { x: X[i], y: H[i] + 0.02, z: Z[i], u: (a + c) / k, w: (b + d) / k };
  };
  const others = roadsIn(...(r.box.map((v, i) => v + (i < 2 ? -40 : 40)) as [number, number, number, number])).filter(o => o.id.split('.')[0] !== r.id.split('.')[0]), open = (x: number, y: number, z: number) => others.some(o => { for (let k = 0; k < o.x.length - 1; k++) { const p = x - o.x[k], q = z - o.z[k]; if (p > 60 || p < -60 || q > 60 || q < -60) continue; const u = o.x[k + 1] - o.x[k], w = o.z[k + 1] - o.z[k], t = clamp((p * u + q * w) / (u * u + w * w), 0, 1), e = p - u * t, f = q - w * t, v = o.h[k] + (o.h[k + 1] - o.h[k]) * t - y; if (e * e + f * f < CLEAR * CLEAR && v < 5 && v > -5) return true; } return false; });
  for (let i = 0; i < r.bridge.length - 1; i++) if (r.bridge[i]) {
    const u = X[i + 1] - X[i], w = Z[i + 1] - Z[i], v = H[i + 1] - H[i], flat = Math.sqrt(u * u + w * w), x = X[i] + u / 2, y = H[i] + v / 2, z = Z[i] + w / 2, legs: Plank['legs'] = [];
    if (i % 3 === 0) for (const s of [-1, 1]) { const a = x - (w / flat) * LEG.off * s, b = z + (u / flat) * LEG.off * s, foot = sample(a, b, STEP, false), top = y - HEAD.down + 0.1; if (top - foot > 0.4) legs.push({ x: a, z: b, foot: foot - 2.5, top }); }
    out.push({ x, y, z, long: Math.sqrt(flat * flat + v * v), yaw: Math.atan2(-w, u), pitch: Math.atan2(v, flat), first: !r.bridge[i - 1], last: !r.bridge[i + 1], rails: [-1, 1].map(s => ![0, 0.5, 1].some(t => { const a = joint(i), b = joint(i + 1), o = s * RAIL.in; return open(lerp(a.x + a.u * o, b.x + b.u * o, t), lerp(a.y, b.y, t), lerp(a.z + a.w * o, b.z + b.w * o, t)); })) as [boolean, boolean], k: i, ends: [joint(i), joint(i + 1)], legs });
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
export const solids = (p: Plank): Float32Array[] => [piece(p, -DECK_HALF, DECK_HALF, -SLAB, 0), ...[-1, 1].map((s, i) => piece(p, s * RAIL.in, s * RAIL.out, p.rails[i] ? 0 : -SLAB, p.rails[i] ? RAIL.high : 0)), ...BEAMS.map(o => piece(p, o - BEAM.half, o + BEAM.half, -BEAM.down, -SLAB)), ...(p.legs.length ? [head(p)] : [])];
export const head = (p: Plank) => piece(p, -HEAD.out, HEAD.out, -HEAD.down, -BEAM.down, 0.5 - HEAD.along / p.long, 0.5 + HEAD.along / p.long);
