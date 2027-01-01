import { clamp } from './math.ts';
import { ROUND, onto } from './round.ts';
import { EXITS, rng } from './world.ts';
import { SEA } from './plan.ts';
import { offRange } from './rangeground.ts';
import type { Terrain } from './terrain.ts';

/**
 * Where the roads of a planned world run: villages where the ground is good, the foot of every landmark that wheels can get to, and ways between them that take the least effort. They keep to the valleys, go over the passes
 * and cross water where it is narrow, because that is cheapest; and where there is a road already they use it. All of it on a grid of 150 studs: roads.ts makes real roads of it.
 */
export type StopKind = 'exit' | 'village' | 'mark' | 'fork';
export interface Stop { x: number; z: number; /** which exit of the meadow, village or landmark it is */ kind: StopKind; n: number }
/** From one stop to another, with a point every 150 studs or so that run on past the end of the range. */
export interface Way { from: number; to: number; pts: [number, number][]; long: number }
export interface Lanes { stops: Stop[]; villages: { x: number; z: number }[]; ways: Way[]; /** villages and landmarks that no road could reach */ apart: number }

const N = 256, CELL = ROUND / N, M = N - 1, K = N * N;
/** Sixteen ways to go on from a point, so that a road can bend gently; and four more straight over a gorge, from one rim to the other. */
const GO = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [-1, 2], [1, -2], [-1, -2], [2, 0], [-2, 0], [0, 2], [0, -2]].map(([x, z]) => [x, z, Math.sqrt(x * x + z * z) * CELL]);
/** The way out straight ahead from the bench runs on without a bend for this many steps of a dozen studs, so that whoever just drives forwards is well on the way. */
export const AHEAD = 20;
/** Where each road out of the meadow begins. */
export const startOf = (e: number): [number, number] => { const [x, z] = EXITS[e].pts.at(-1)!; return [x + (e ? 0 : AHEAD * 12), z]; };
/** The grid points from which those go on. */
const GATES = [[3, 0], [0, -2], [-2, 0], [0, 2]], SIDES = [[1, 0], [0, -1], [-1, 0], [0, 1]];
/** No road goes through the meadow, the firing range, or the ground on both sides of the road out where Boggy Hollow may lie (see HOLLOW in park.ts). */
export const shun = (x: number, z: number, more = 0) => x * x + z * z < 240 * 240 || x > 130 && x < 575 + more && z < 455 + more && z > -455 - more && (z > 24 || z < -24) || x < 0 && z > 0 && x > -800 && z < 800 && offRange(x, z) < 70 + more;
/** `easy`: the grade that costs twice as much as level ground. `deep`: water deeper than this is not bridged, nor is any that is wider than `broad`. */
const easy = 0.095, deep = 18, /** a dip between two points that is as deep as this is a gorge */ GORGE = 30, broad = 330, SPACE = 3300, /** a road that would take more effort than this is not worth it: such as one up a wall of rock */ WORTH = 30000;

export function lanes(t: Terrain): Lanes { const g = laying(t); for (;;) { const s = g.next(); if (s.done) return s.value; } }
/** The same a step at a time. */
export function* laying(t: Terrain): Generator<string, Lanes> {
  const { at, plan } = t, R = rng(plan.world * 77 + 5), h = new Float32Array(K), wet = new Float32Array(K), x = (i: number) => onto((i & M) * CELL), z = (i: number) => onto((i >> 8) * CELL), cell = (u: number, w: number) => (Math.round(w / CELL) & M) * N + (Math.round(u / CELL) & M);
  for (let i = 0; i < K; i++) { h[i] = t.sample(x(i), z(i), 40, false); wet[i] = Math.max(0, at.water - h[i]); if (wet[i] > 0) h[i] = at.water + 4; if (i % 4096 === 4095) yield 'ground'; }
  const beside = (i: number, d: number) => (((i >> 8) + GO[d][1]) & M) * N + ((i + GO[d][0]) & M), rough = (i: number) => { let s = 0; for (let d = 0; d < 8; d++) { const j = beside(i, d); s = Math.max(s, Math.abs(h[i] - h[j]) / GO[d][2], wet[j] ? 0.16 : 0); } return s; };
  const dear = new Float32Array(K); for (const m of plan.marks) if (m.mark === 'needles' || m.mark === 'stacks') for (let i = 0; i < K; i++) if (onto(x(i) - m.x) ** 2 + onto(z(i) - m.z) ** 2 < (m.r * 0.78) ** 2) dear[i] = 6; // nobody builds a road through a wood of stone, nor a bridge among the pillars in the sea
  const no = new Uint8Array(K); for (let i = 0; i < K; i++) if (Math.max(Math.abs(x(i)), Math.abs(z(i))) < 900 && shun(x(i), z(i), 100)) no[i] = 1;
  const stops: Stop[] = [], stopAt = new Map<number, number>(), put = (i: number, kind: StopKind, n: number) => { stopAt.set(i, stops.length); stops.push({ x: x(i), z: z(i), kind, n }); };
  GATES.forEach(([a, b], n) => { const i = (b & M) * N + (a & M); no[i] = 0; put(i, 'exit', n); });
  // Villages: of some places here and there the best one, and none too close to another.
  const towns: number[] = []; for (let k = 0; k < 140 && towns.length < 34; k++) { // the first few not far from home, so that every road out of the meadow soon leads somewhere
    const close = k < 12, pick = () => { if (!close) return Math.floor(R() * K); const [a, b] = SIDES[k & 3], d = 1400 + R() * 2200, e = (R() - 0.5) * 1.5 * d; return cell(a * d - b * e, b * d + a * e); };
    let best = -1, least = close ? 0.85 : 0.5; for (let q = 0; q < 20; q++) { const i = pick(); if (wet[i] || h[i] < SEA + 4 || no[i]) continue; const home = Math.sqrt(x(i) ** 2 + z(i) ** 2); let near = home < (close ? 1500 : 2300) ? 0 : home + 1000; for (const o of towns) near = Math.min(near, Math.sqrt(onto(x(i) - x(o)) ** 2 + onto(z(i) - z(o)) ** 2)); if (near < (close ? 2100 : SPACE)) continue; if (plan.marks.some(m => (onto(m.x - x(i)) ** 2 + onto(m.z - z(i)) ** 2) < (m.r + 300) ** 2)) continue; const c = rough(i) * 4 + Math.max(0, h[i]) / 500 + near / 60000 ; if (c < least) { least = c; best = i; } }
    if (best >= 0) { put(best, 'village', towns.length); towns.push(best); }
  }
  // At the foot of a landmark: where its ramp begins if it has one, or else wherever it is easiest to come near.
  const goals = new Uint8Array(K); for (const i of towns) goals[i] = 1;
  plan.marks.forEach((m, n) => {
    if (m.mark === 'atoll' || m.mark === 'stacks') return; const ramp = m.mark === 'table' || m.mark === 'volcano', far = m.r * ({ table: 1, volcano: 0.72, caldera: 0.86, crater: 0.92, horn: 0.62, needles: 0.8 } as Record<string, number>)[m.mark]; let best = -1, least = 0.55;
    for (let a = -8; a <= 8; a++) for (let b = -8; b <= 8; b++) { const l = Math.sqrt(a * a + b * b) || 1, c = (a * m.turn[0] + b * m.turn[1]) / l; if (ramp && c < 0.97 || l < 7.2 || l > 8.6) continue; const i = cell(m.x + (a / l) * far, m.z + (b / l) * far); if (wet[i] || no[i] || h[i] < SEA + 3 || stopAt.has(i)) continue; const q = rough(i) + Math.max(0, h[i] - m.base) / 900; if (q < least) { least = q; best = i; } }
    if (best >= 0) { put(best, 'mark', n); goals[best] = 1; }
  });
  yield 'villages';
  const cost = new Float32Array(K), back = new Int32Array(K), has = new Uint8Array(K), /** a bridge over a gorge passes above */ over = new Uint8Array(K), /** a road passes close by: another one beside it would only be the same again */ by = new Uint8Array(K), links = new Map<number, Set<number>>(), done = new Uint8Array(K), barred = new Set<number>(); let apart = 0;
  const heap: number[] = [], up = (i: number) => { let k = heap.length; heap.push(i); while (k) { const p = (k - 1) >> 1; if (cost[heap[p]] <= cost[i]) break; heap[k] = heap[p]; k = p; } heap[k] = i; }, pop = () => { const top = heap[0], i = heap.pop()!, n = heap.length; if (n) { let k = 0; for (;;) { let c = k * 2 + 1; if (c >= n) break; if (c + 1 < n && cost[heap[c + 1]] < cost[heap[c]]) c++; if (cost[heap[c]] >= cost[i]) break; heap[k] = heap[c]; k = c; } heap[k] = i; } return top; };
  const turnsOff = (i: number, j: number) => (wet[i] > 0 || wet[j] > 0) && has[i] !== has[j] && (wet[i] ? has[i] : has[j]) > 0;
  /** From every point of `from` to the first one that will do. `used`: what a road that is there already costs, next to a new one. */
  const seek = (from: number[], ok: (i: number) => boolean, used: number, most = 1e8, /** go on from the search before this one, where nothing was found to be wrong and only these points are new */ on = false): number[] | null => {
    if (!on) { cost.fill(1e9); heap.length = 0; done.fill(0); } for (const i of from) { cost[i] = 0; back[i] = -1; done[i] = 0; up(i); }
    while (heap.length) { const i = pop(); if (done[i]) continue; done[i] = 1; if (cost[i] > most) return null; if (ok(i)) { const way = [i]; for (let k = back[i]; k >= 0; k = back[k]) way.push(k); return way; }
      for (let d = 0; d < 20; d++) { const long = GO[d][2], j = beside(i, d); if (d > 15) { const m = beside(i, (d - 16)); if (wet[i] || wet[j] || has[m] || over[m] || no[m] || h[m] > (h[i] < h[j] ? h[i] : h[j]) - GORGE) continue; } if (over[j] || done[j] && cost[j] <= cost[i] || no[j] || wet[j] > deep) continue; if (turnsOff(i, j)) continue; if (barred.size && barred.has(i * K + j)) continue; // nobody turns off in the middle of a bridge
        const g = (h[j] - h[i]) / long / easy, a = g < 0 ? -g : g, c = cost[i] + long * ((has[i] && has[j] ? used : by[j] ? 2.2 : 1) * (1 + g * g + (a > 2 ? 24 * (a - 2) : 0)) + (wet[j] ? 7 : 0) + dear[j] + (d > 15 ? 1.2 : 0) + clamp((h[j] - 150) / 300, 0, 1)); if (c < cost[j]) { cost[j] = c; back[j] = i; done[j] = 0; up(j); } } } return null; };
  /** A bridge that would be too long, or a crossing where no crossing can be. */
  const wrong = (way: number[]): [number, number][] => {
    const bad: [number, number][] = []; let run = 0, k0 = 0; for (let k = 1; k < way.length; k++) { const a = way[k - 1], b = way[k], long = Math.sqrt(onto(x(b) - x(a)) ** 2 + onto(z(b) - z(a)) ** 2); if (wet[a] || wet[b]) { if (!run) k0 = k; run += long * (wet[a] && wet[b] ? 1 : 0.5); if (run > broad) { for (let q = k0; q <= k; q++) bad.push([way[q - 1], way[q]]); } } else run = 0; }
    for (let k = 1; k < way.length; k++) { const a = way[k - 1], b = way[k]; if (links.get(a)?.has(b)) continue; const u = onto(x(b) - x(a)), w = onto(z(b) - z(a)); for (let p = -2; p <= 2; p++) for (let q = -2; q <= 2; q++) { const c = (((a >> 8) + p) & M) * N + ((a + q) & M); if (c === a || c === b) continue; const l = links.get(c); if (l) for (const d of l) { if (d === a || d === b) continue; const e = onto(x(c) - x(a)), f = onto(z(c) - z(a)), r = onto(x(d) - x(c)), s = onto(z(d) - z(c)), n = u * s - w * r; if (!n) continue; const t = (e * s - f * r) / n, v = (e * w - f * u) / n; if (t > 0 && t < 1 && v > 0 && v < 1) bad.push([a, b]); } } }
    return bad;
  };
  const find = (from: number[], ok: (i: number) => boolean, used: number, most?: number) => { for (let n = 0; n < 12; n++) { const way = seek(from, ok, used, most); if (!way) return null; const bad = wrong(way); if (!bad.length) return way; for (const [a, b] of bad) { barred.add(a * K + b); barred.add(b * K + a); } } return null; };
  const lay = (way: number[]) => { for (let k = 0; k < way.length; k++) { has[way[k]] = 1; for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) if (a * a + b * b < 11) by[(((way[k] >> 8) + b) & M) * N + ((way[k] + a) & M)] = 1; if (k) { const a = way[k - 1], b = way[k], u = onto(x(b) - x(a)), w = onto(z(b) - z(a)); if (u * u + w * w > 80000 && (!u || !w) && u * u + w * w < 100000) over[cell(x(a) + u / 2, z(a) + w / 2)] = 1; } if (k) for (const [a, b] of [[way[k - 1], way[k]], [way[k], way[k - 1]]]) (links.get(a) ?? links.set(a, new Set()).get(a)!).add(b); } };
  // First a way out from each side of the meadow, to a village or landmark that none has reached yet, or else to a road further out.
  const gates = GATES.map(([a, b]) => (b & M) * N + (a & M)), away = (i: number) => x(i) * x(i) + z(i) * z(i) > 1100 * 1100;
  for (const [k, g] of gates.entries()) { for (const o of gates) no[o] = o === g ? 0 : 1; const [a, b] = SIDES[k], mine = (i: number) => a * x(i) + b * z(i) > 0.6 * Math.sqrt(x(i) ** 2 + z(i) ** 2);
    if (!k && !seek([g], i => goals[i] > 0, 1)) { let most = 0, end = -1; for (let i = 0; i < K; i++) { const d = x(i) ** 2 + z(i) ** 2; if (done[i] && !wet[i] && !no[i] && d < 3000 * 3000 && d * (1 - 2 * rough(i)) > most) { most = d * (1 - 2 * rough(i)); end = i; } } if (end >= 0) { put(end, 'village', towns.length); towns.push(end); goals[end] = 1; } } // a small island has at least one village, far off at its other end
    const way = find([g], i => goals[i] > 0 && !has[i] && mine(i), 1.6, 14000) ?? find([g], i => goals[i] > 0 && !has[i], 1.6, 16000) ?? find([g], i => has[i] > 0 && !wet[i] && away(i), 1) ?? find([g], i => has[i] > 0 && !wet[i] && i !== g, 1); if (way) lay(way); yield 'exits'; }
  for (const g of gates) no[g] = 1;
  for (let fresh: number[] | null = null; ;) {
    const ok = (i: number) => goals[i] > 0 && !has[i], all = () => { const l: number[] = []; for (let i = 0; i < K; i++) if (has[i] && !wet[i] && !no[i]) l.push(i); return l; }; const sound = (w: number[] | null) => !!w && !wrong(w).length && w.every((i, k) => !k || !turnsOff(i, w[k - 1]));
    let way: number[] | null = fresh && seek(fresh, ok, 1, WORTH, true), clean: boolean = sound(way);
    if (!clean) { const bars = barred.size; way = find(all(), ok, 1, WORTH); if (!way) break; clean = barred.size === bars; } lay(way!); fresh = clean ? way!.filter(i => !wet[i] && !no[i]) : null; yield 'roads';
  }
  for (const i of stopAt.keys()) if (goals[i] && !has[i]) apart++;
  // What lies apart may still have a road of its own to the nearest neighbour, on an island of several.
  for (const i of stopAt.keys()) if (goals[i] && !has[i]) { const way = find([i], j => j !== i && goals[j] > 0, 1, WORTH); if (way) lay(way); yield 'islands'; }
  // Some are joined straight to each other as well, so that there are rounds to drive.
  for (let k = 0; k < towns.length; k += 2) { if (!has[towns[k]]) continue; const way = find([towns[k]], i => i !== towns[k] && stopAt.has(i) && goals[i] > 0 && has[i] > 0 && cost[i] > 4200 && R() < 0.6, 2.2, 24000); if (way) lay(way); yield 'rounds'; }

  // Cut into pieces from stop to stop; wherever more than two come together there is one too.
  for (const [i, l] of links) if (l.size !== 2 && !stopAt.has(i)) put(i, 'fork', 0); const ways: Way[] = [], gone = new Set<number>();
  for (const [i, n] of [...stopAt]) for (const first of links.get(i) ?? []) { if (gone.has(i * K + first)) continue; let a = i, b = first; const way = [a, b]; gone.add(a * K + b); while (!stopAt.has(b)) { const [p, q] = links.get(b)!, c = p === a ? q : p; a = b; b = c; way.push(b); } gone.add(b * K + a); ways.push({ from: n, to: stopAt.get(b)!, pts: way.map(k => [x(k), z(k)]), long: 0 }); }
  // A stop moves a little to where it is level and dry, and the roads to it with it.
  for (const s of stops) { if (s.kind === 'exit') { [s.x, s.z] = startOf(s.n); continue; } let best = 1e9, bx = s.x, bz = s.z; for (let a = -60; a <= 60; a += 20) for (let b = -60; b <= 60; b += 20) { const u = s.x + a, w = s.z + b, y = t.sample(u, w, 10, false); let c = (a * a + b * b) / 3600 + (at.water > y - 1 ? 60 : 0); for (const [e, f] of [[24, 0], [-24, 0], [0, 24], [0, -24]]) { const q = t.sample(u + e, w + f, 10, false); c += Math.abs(q - y) + (at.water > q - 1 ? 25 : 0); } if (c < best) { best = c; bx = u; bz = w; } } s.x = onto(bx); s.z = onto(bz); }
  for (const w of ways) { w.pts[0] = [stops[w.from].x, stops[w.from].z]; w.pts[w.pts.length - 1] = [stops[w.to].x, stops[w.to].z]; for (let k = 1; k < w.pts.length; k++) { const [a, b] = w.pts[k - 1], u = onto(w.pts[k][0] - a), v = onto(w.pts[k][1] - b); w.pts[k] = [a + u, b + v]; w.long += Math.sqrt(u * u + v * v); } }
  // Nobody builds a village that no road can reach, unless it has an island to itself.
  const villages: Lanes['villages'] = []; for (const i of towns) { const s = stops[stopAt.get(i)!]; if (!has[i] && !plan.style.isles) { s.n = -1; continue; } s.n = villages.length; villages.push({ x: s.x, z: s.z }); }
  yield 'stops'; return { stops, villages, ways, apart };
}
