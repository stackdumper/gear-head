import { bywayOf, bywaysNear } from './byways.ts';
import type { Road } from './land.ts';
import { CANYONS, CLEAR, DECK_HALF, MOUNTAINS, at, chance, lie, prepare, roadsIn, sample, world } from './land.ts';
import { clamp } from './math.ts';
import { REGION, placeOfRegion, placesIn } from './places.ts';
import type { Errand, Kind, KindName, Manner, Plan } from './robotplan.ts';
import { KINDS, KIND_NAMES, SHY, assemble, fromHome, levelAt, planOf, wideOf } from './robotplan.ts';
import { ROUND, apart, short, turn } from './round.ts';
import { ROCK, SORTS, fences, plants, poles, signs, thick, trunk } from './plants.ts';
import { soften } from './soft.ts';
import { gathering, invited } from './inventcrew.ts';

/**
 * Who is out in the land, and where they are going. Every square of land has a crew that belongs to it, and every crew goes on a long round that is laid
 * once: along roads and tracks where there are some, across country where not, with places to rest. Where they are is then only a question of the time, so
 * it makes no difference whether anybody looks. All follows from the world number. Places are in the world's own numbers; a round that leads over the far side of the world runs on past the end of the
 * range, and is the same one seen from either side (round.ts).
 */
export const CELL = 640;
/** So many squares go once round the world. */
const SQUARES = ROUND / CELL;
export interface Crew { id: string; /** where its round begins, and goes back to */ x: number; z: number; level: number; errand: Errand; pace: number; plans: Plan[]; /** seconds into its round when the clock stands at nought */ from: number; /** undefined until it is laid, null if the land does not allow one */ trip?: Trip | null; /** who is in it, if the inventor made them: `plans` is empty until its round is laid */ codes?: string[] }
/** A round, as points about ten studs apart. `t`: seconds from its start, which is also its end. `way`: 2 on a road, 1 on a track, 0 across country. */
export interface Trip { x: Float32Array; z: Float32Array; h: Float32Array; t: Float32Array; way: Uint8Array; /** seconds of rest at a point */ rest: Float32Array; time: number; long: number; /** where they rest */ stops: number[]; /** how much of it leads through gaps they hardly fit */ tight: number }
export interface Spot { x: number; y: number; z: number; yaw: number; pace: number; way: number; /** it has stopped to rest */ rests: boolean }

/** Whoever means harm does not live in the first ring round home. */
const MEANS: Manner['does'][] = ['tags', 'charges', 'looms', 'bursts', 'snipes', 'duels', 'swoops'];
const crews = new Map<string, Crew | null>(); let of = -1;
const luck = (i: number, j: number, s: number) => chance(i, j, 900 + s);
/** The crew of this square, if it has one. Its round is not laid yet. */
export function crewOf(i: number, j: number): Crew | null {
  if (of !== world()) { crews.clear(); of = world(); } i = turn(i, SQUARES); j = turn(j, SQUARES); const id = `${i},${j}`, was = crews.get(id); if (was !== undefined) return was; let crew: Crew | null = null;
  const x = Math.round((i + 0.25 + 0.5 * luck(i, j, 1)) * CELL), z = Math.round((j + 0.25 + 0.5 * luck(i, j, 2)) * CELL);
  if (fromHome(x, z) > SHY + 90 && luck(i, j, 3) < 0.9) {
    const level = levelAt(x, z), some = KIND_NAMES.filter(k => KINDS[k].levels[0] <= level && KINDS[k].levels[1] >= level && (level > 1 || !MEANS.includes(KINDS[k].manner.does))); let left = luck(i, j, 4) * some.reduce((s, k) => s + KINDS[k].often, 0); const kind = some.find(k => (left -= KINDS[k].often) < 0) ?? some[0], k: Kind = KINDS[kind];
    const many = k.crew[0] + Math.floor(luck(i, j, 5) * (k.crew[1] - k.crew[0] + 1)), first = Math.floor(luck(i, j, 6) * 4), plan = (q: KindName, n: number) => planOf(q, level, first + n, luck(i, j, 20 + n)), plans = Array.from({ length: many }, (_, n) => plan(kind, n));
    // Some have company of another sort: a lorry that is looked after, and a Duke never goes alone.
    const along: KindName | null = kind === 'duke' ? (luck(i, j, 7) < 0.5 ? 'wasp' : 'scamp') : kind === 'haulier' && many === 1 && level > 1 && luck(i, j, 7) < 0.6 ? (level > 2 ? 'wasp' : 'scamp') : null; if (along) plans.push(plan(along, 5), ...(level > 3 ? [plan(along, 6)] : []));
    const codes = invited(s => luck(i, j, s), x, z, level); crew = { id, x, z, level, errand: k.errand, pace: k.pace, plans: codes ? [] : plans, from: luck(i, j, 8), ...(codes ? { codes } : {}) };
  }
  crews.set(id, crew); return crew;
}
/** All crews whose square begins within this distance, the nearest first. */
export function crewsNear(x: number, z: number, far: number): Crew[] {
  const out: Crew[] = [], c = (v: number) => Math.floor(v / CELL); for (let i = c(x - far); i <= c(x + far); i++) for (let j = c(z - far); j <= c(z + far); j++) { const q = crewOf(i, j); if (q && apart(x, z, q.x, q.z) < far) out.push(q); }
  return out.sort((a, b) => apart(x, z, a.x, a.z) - apart(x, z, b.x, b.z));
}

// ---- laying a round ------------------------------------------------------------------------------------
/** The grid on which a way is looked for, and how far to either side of the straight line. */
const GRID = 26, ASIDE = 210, STEP = 10;
/**
 * Rounds are laid while the game runs, so the work is cut into pieces, and it is counted instead of timed: then a piece is as long on every computer. One
 * look at the land counts as one, and everything else as about as many as take the same time. A piece ends soon after `PIECE`.
 */
export const PIECE = 150;
/** The longest piece so far. What the land itself does in one go, a road, a track or a place of a region, always gets a piece of its own and is not in here. */
export const pieces = { most: 0 };
let spent = 0; const high = (x: number, z: number, cell: number, colour: boolean) => { spent++; return sample(x, z, cell, colour); };
/** So much more was done. Is it time to stop for now? */
const full = (n = 0) => { spent += n; if (spent < PIECE) return false; if (spent > pieces.most) pieces.most = spent; spent = 0; return true; };
interface Node { x: number; z: number; h: number; way: number; /** what it costs to be here, times the distance */ bad: number; next: number[]; road?: Road; k?: number }
/** What the ground is like for wheels: how much harder than a road it is, or Infinity. Fills in `found`. */
const found = { h: 0, way: 0 };
function ground(x: number, z: number, loves: number, most: number, /** how much trees are in its way */ woody: number): number {
  const list = bywaysNear(x, z), h = high(x, z, 6, false), { road, span, water } = at, soft = soften(x, z, h, list), track = at.way < 6; lie(); const woods = (woody && thick() * woody) + at.w[MOUNTAINS] + at.w[CANYONS] * 0.5; spent += 2; found.h = h; found.way = road < 9 ? 2 : track ? 1 : 0;
  if (road > 9 && span < DECK_HALF + 9 || h < water + 2 || fromHome(x, z) < SHY + 50) return Infinity; if (soft > 0.4) return Infinity; if (found.way === 2) return loves + soft * 9; const u = high(x + 7, z, 6, false) - h, w = high(x, z + 7, 6, false) - h, steep = Math.hypot(u, w) / 7; // also across the way it goes
  return steep > most ? Infinity : (found.way ? (loves + 1) / 2 : 1 + woods * (loves < 0.3 ? 2.5 : 1)) + soft * 16 + (steep / (most * 0.34)) ** 2;
}
/** The easiest way between two places, or null. It goes on in small pieces: every `yield` is a good place to stop for now. */
function* between(ax: number, az: number, bx: number, bz: number, loves: number, most: number, woody: number): Generator<void, Node[] | null> {
  const x0 = Math.min(ax, bx) - ASIDE, z0 = Math.min(az, bz) - ASIDE, nx = Math.ceil((Math.abs(ax - bx) + 2 * ASIDE) / GRID) + 1, nz = Math.ceil((Math.abs(az - bz) + 2 * ASIDE) / GRID) + 1, nodes: (Node | undefined)[] = new Array(nx * nz), x1 = x0 + nx * GRID, z1 = z0 + nz * GRID, cell = (x: number, z: number) => clamp(Math.round((x - x0) / GRID), 0, nx - 1) + nx * clamp(Math.round((z - z0) / GRID), 0, nz - 1);
  const places = placesIn(x0, z0, x1, z1), joins = new Map<number, number[]>();
  // Roads are followed point by point, over their bridges too. Everywhere else it is a grid.
  for (const r of roadsIn(x0, z0, x1, z1)) { let last = -1; for (let k = r.lead + 8; k < r.x.length; k += 2) { if (full(0.3)) yield; const x = r.x[k], z = r.z[k]; if (x < x0 || z < z0 || x > x1 || z > z1 || fromHome(x, z) < SHY + 50) { last = -1; continue; } const id = nodes.length; nodes.push({ x, z, h: r.h[k], way: 2, bad: loves, next: [], road: r, k }); if (last >= 0) { nodes[last]!.next.push(id); nodes[id]!.next.push(last); } last = id; if (!r.bridge[k] && !r.bridge[Math.max(0, k - 1)]) { const c = cell(x, z); joins.set(c, [...(joins.get(c) ?? []), id]); nodes[id]!.next.push(c); } } }
  const look = (c: number): Node => {
    let n = nodes[c]; if (n) return n; const u = c % nx, w = Math.floor(c / nx), x = x0 + u * GRID, z = z0 + w * GRID; let bad = ground(x, z, loves, most, woody); for (const p of places) { const d = Math.hypot(p.x - x, p.z - z) - p.r; if (d < 20 && found.way < 2) bad = Infinity; else if (d < 45) bad += 4; }
    n = nodes[c] = { x, z, h: found.h, way: found.way, bad, next: joins.get(c) ?? [] }; if (bad < Infinity) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if ((a || b) && u + a >= 0 && u + a < nx && w + b >= 0 && w + b < nz) n.next.push(c + a + b * nx); return n;
  };
  const from = cell(ax, az), to = cell(bx, bz), goal = look(to); if (look(from).bad === Infinity || goal.bad === Infinity) return null;
  const less = Math.min(1, loves), shut = new Set<number>(), edge = (a: number, b: number) => Math.min(a, b) * 1e6 + Math.max(a, b);
  // What lies between two points of the grid is only looked at where the way leads through. If it is no good, it looks for another way.
  const rough = (a: Node, b: Node): boolean => { const d = Math.hypot(a.x - b.x, a.z - b.z), n = Math.round(d / 6), c = (b.x - a.x) / d, s = (b.z - a.z) / d; for (let k = 1, was = a.h; k < n; k++) { const x = a.x + (b.x - a.x) * (k / n), z = a.z + (b.z - a.z) * (k / n), h = high(x, z, 5, false); if (h < at.water + 1.7 || at.road > 9 && at.span < DECK_HALF + 6 || Math.abs(h - was) / (d / n) > most * 0.85 || Math.abs(high(x - s * 5, z + c * 5, 5, false) - high(x + s * 5, z - c * 5, 5, false)) > most * 7) return true; was = h; } return false; };
  for (let go = 0; go < 7; go++) {
  const best = new Map<number, number>([[from, 0]]), back = new Map<number, number>(), done = new Set<number>(), heap: [number, number][] = [[0, from]]; let found: number[] | null = null;
  const push = (e: [number, number]) => { let i = heap.push(e) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= e[0]) break; heap[i] = heap[p]; i = p; } heap[i] = e; }, pop = () => { const top = heap[0], e = heap.pop()!; if (heap.length) { let i = 0; for (;;) { let c = i * 2 + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= e[0]) break; heap[i] = heap[c]; i = c; } heap[i] = e; } return top; };
  while (heap.length && !found) {
    const [, c] = pop(); if (done.has(c)) continue; done.add(c); if (full(0.5)) yield; const a = nodes[c]!; if (c === to) { found = [c]; for (let q = c; back.has(q);) { q = back.get(q)!; found.unshift(q); } break; }
    for (const q of a.next) { if (done.has(q) || shut.size && shut.has(edge(c, q))) continue; const b = look(q); if (b.bad === Infinity) continue; const d = Math.hypot(a.x - b.x, a.z - b.z) || 1, steep = Math.abs(a.h - b.h) / d; if (steep > most * 0.8) continue; const cost = best.get(c)! + d * ((a.bad + b.bad) / 2) * (1 + (steep / (most * 0.27)) ** 2); if (cost < (best.get(q) ?? Infinity)) { best.set(q, cost); back.set(q, c); push([cost + Math.hypot(goal.x - b.x, goal.z - b.z) * less, q]); } }
  }
  if (!found) return null; let fine = true; for (let k = 1; k < found.length; k++) { if (full()) yield; const a = nodes[found[k - 1]]!, b = nodes[found[k]]!; if (!(a.road && b.road) && rough(a, b)) { shut.add(edge(found[k - 1], found[k])); fine = false; } } if (fine) return found.map(k => nodes[k]!);
  }
  return null;
}
const LOVES: Record<Errand, number> = { race: 0.28, haul: 0.22, patrol: 0.4, wander: 0.9 }, REACH: Record<Errand, [number, number]> = { race: [420, 760], haul: [420, 800], patrol: [300, 620], wander: [170, 420] };
/** Seconds of rest at each turning point. */
const RESTS: Record<Errand, [number, number]> = { race: [4, 10], haul: [14, 26], patrol: [6, 16], wander: [8, 22] };

/** How steep a slope may be for all of them. */
const mostOf = (c: Crew) => Math.min(...c.plans.map(p => ((KINDS[p.kind] as Kind).manner.tall || p.kind === 'doorstop' ? 0.26 : (KINDS[p.kind] as Kind).flies ? 0.9 : 0.4)));
/** And how much room they need to each side. */
const halfOf = (c: Crew) => Math.max(...c.plans.map(p => ((KINDS[p.kind] as Kind).flies ? 7 : wideOf(p.kind) + (p.kind === 'haulier' ? 1.5 : 0))));
/** A round shorter than this is no journey. */
const SHORT = 300;
/** Does it stay out of the villages and other places, other than on a road? */
const clear = (t: Trip, c: Crew) => placesIn(c.x - 1500, c.z - 1500, c.x + 1500, c.z + 1500).every(p => { let n = 0; for (let k = 0; k < t.x.length; k++) if (t.way[k] !== 2 && Math.hypot(t.x[k] - p.x, t.z[k] - p.z) < p.r) n++; return n < 2; });
export function* laid(c: Crew): Generator<void, Trip | null> {
  const [i, j] = c.id.split(',').map(Number); yield* gathering(c, s => luck(i, j, s));
  let best: Trip | null = null; for (let go = 0; go < (best ? 3 : 7); go++) { const t = yield* attempt(c, go); if (t && t.long > SHORT && t.time > 20 && clear(t, c) && (!best || t.tight < best.tight)) best = t; if (best && best.tight < 0.06) break; } return best && best.tight < 0.15 ? best : null; // in a thick wood they look for another way, and if there is none they stay at home
}
function* attempt(c: Crew, go: number): Generator<void, Trip | null> {
  const [i, j] = c.id.split(',').map(Number), [near, far] = REACH[c.errand], loves = go > 2 ? Math.min(0.3, LOVES[c.errand]) : LOVES[c.errand], most = mostOf(c), begin = (luck(i, j, 9) + go * 0.37) * 6.28, way = luck(i, j, 10) < 0.5 ? 1 : -1, marks: [number, number][] = []; let round: Node[] = [];
  // Roads, places and tracks round here are made when somebody first asks for them. One at a time, please.
  for (const p of c.plans) for (const look of [p.look, 0]) while (!assemble({ kind: p.kind, look }, 2)) yield; const woody = 9 * (halfOf(c) / 4.5) ** 2; for (let k = 0; k < 40 && prepare(c.x, c.z, 1500); k++) yield; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const u = Math.round(c.x / REGION) + a, w = Math.round(c.z / REGION) + b; const p = placeOfRegion(u, w); yield; if (p) bywayOf(p); yield; }
  const level = (x: number, z: number) => { const h = high(x, z, 6, false); return h > at.water + 2.5 && fromHome(x, z) > SHY + 70 && Math.abs(high(x + 8, z, 6, false) - h) < 2.5 && Math.abs(high(x, z + 8, 6, false) - h) < 2.5; };
  // Whoever likes roads begins with places on one, if there is one within reach.
  const roads = { race: 4, haul: 4, patrol: 2, wander: 0 }[c.errand] || (go > 2 ? 3 : 0); /* among steep hills even a wanderer keeps to them */ if (roads) { const R = far * 1.35, all: [number, number][] = []; for (const r of roadsIn(c.x - R, c.z - R, c.x + R, c.z + R)) for (let k = r.lead + 12; k < r.x.length - 2; k += 6) { if (full(0.3)) yield; if (!r.bridge[k] && !r.bridge[k - 1] && Math.hypot(r.x[k] - c.x, r.z[k] - c.z) < R && fromHome(r.x[k], r.z[k]) > SHY + 70) all.push([r.x[k], r.z[k]]); }
    const shy = go > 2 ? placesIn(c.x - R, c.z - R, c.x + R, c.z + R) : []; for (let k = 0; k < 12 && marks.length < roads && all.length; k++) { const q = all[Math.floor(luck(i, j + k, 12 + go * 50) * all.length)]; if (shy.some(p => Math.hypot(p.x - q[0], p.z - q[1]) < p.r + 60)) continue; if (!marks.length || Math.hypot(q[0] - marks[0][0], q[1] - marks[0][1]) > near) marks.push(q); } }
  for (let k = 0; k < 14 && marks.length < 4; k++) { const a = begin + way * (marks.length * 1.7 + k * 0.13), r = near * 0.4 + (far - near * 0.4) * luck(i + k, j, 11 + go * 50), x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r; if (level(x, z) && (k > 9 && go > 1 || (high(x, z, 6, false), lie(), thick()) * woody < 3)) marks.push([x, z]); if (full(3)) yield; } // rather where it is open
  const stops: number[] = []; if (marks.length < 2) return null; const first = marks[0]; let [x, z] = first;
  const join = (leg: Node[]) => { stops.push(round.length); round = [...round, ...(round.length ? leg.slice(1) : leg)]; };
  for (const [u, w] of marks.slice(1)) { const leg = yield* between(x, z, u, w, loves, most, woody); if (!leg) { if (round.length) continue; x = first[0] = u; z = first[1] = w; continue; } join(leg); x = u; z = w; }
  if (round.length < 8) return null; join((yield* between(x, z, first[0], first[1], loves, most, woody)) ?? [...round].reverse()); // the way it came, if there is no other
  return yield* finish(c, unspurred(round, stops), stops, [i, j]);
}
/** Where it would go into a dead end and come out again the same way it turns round earlier, at the mouth: nobody turns well in there, and those behind would be in the way. Moves the stops along with it. */
function unspurred(round: Node[], stops: number[]): Node[] {
  const same = (a?: Node, b?: Node) => !!a && !!b && Math.hypot(a.x - b.x, a.z - b.z) < GRID * 0.7;
  for (let q = stops.length - 1; q >= 0; q--) {
    const s = stops[q], last = round.length - 1, most = q ? Math.min(s - stops[q - 1], (stops[q + 1] ?? last) - s) : Math.min(stops[1] ?? last, last - stops[stops.length - 1]); let d = 0; while (d < most && same(round[q ? s - d - 1 : last - d - 1], round[s + d + 1])) d++; if (!d || d >= most - 1 || round.length - 2 * d < 12) continue; // all the way back is the only way there is
    if (q) { round = [...round.slice(0, s - d + 1), ...round.slice(s + d + 1)]; stops[q] -= d; for (let e = q + 1; e < stops.length; e++) stops[e] -= 2 * d; } else { round = round.slice(d, last - d + 1); for (let e = 1; e < stops.length; e++) stops[e] -= d; }
  } return round;
}
/** How much the ground may lean where a line is moved to. */
const SLANT = 0.28;
/** So many lanes to either side of the line are looked at, and so far apart. */
const LANES = 7, LANE = 4;
/** Round every tree, rock and fence. First it picks the best of fifteen lanes beside the line, all the way along, as one looks for a gap in a wood from some way off; then the line is pulled straight like a rubber band, and pushed away from whatever stands too near. Roads are clear as they are. */
function* round(c: Crew, X: number[], Z: number[], W: number[], Y: number[], rests: Map<number, number>): Generator<void, number> {
  const m = X.length, room = halfOf(c) + 1.2, BIN = 24, loves = LOVES[c.errand], most = mostOf(c), bins = new Map<string, [number, number, number][]>(), key = (x: number, z: number) => `${Math.floor(x / BIN)},${Math.floor(z / BIN)}`, had = new Set<string>();
  const add = (x: number, z: number, r: number) => { const k = key(x, z), l = bins.get(k); if (l) l.push([x, z, r]); else bins.set(k, [[x, z, r]]); }, SIDE = 48;
  for (let k = 0; k < m; k++) if (W[k] < 2 && !(k % 2)) for (const u of [-36, 0, 36]) for (const w of [-36, 0, 36]) { // what stands there, one square after the other
    const i = Math.floor((X[k] + u) / SIDE), j = Math.floor((Z[k] + w) / SIDE), id = `${i},${j}`; if (had.has(id)) continue; had.add(id); const x0 = i * SIDE, z0 = j * SIDE, x1 = x0 + SIDE, z1 = z0 + SIDE, within = (x: number, z: number) => x >= x0 && x < x1 && z >= z0 && z < z1;
    for (const s of SORTS) { spent += 6; plants(s, x0, z0, x1, z1, (x, _, z, size, shape) => { if (shape !== ROCK || size > 0.8) add(x, z, shape === ROCK ? size * 0.92 : trunk(shape, size).r); }); }
    for (const r of roadsIn(x0, z0, x1, z1)) { poles(r, (x, _, z) => { if (within(x, z)) add(x, z, 0.4); }); signs(r, (x, _, z) => { if (within(x, z)) add(x, z, 0.5); }); fences(r, (x, _, z, __, half) => { if (within(x, z)) add(x, z, half); }); } if (full(4)) yield;
  }
  if (!bins.size) return 0; const N = 2 * LANES + 1, px = new Float32Array(m * N), pz = new Float32Array(m * N), bad = new Float32Array(m * N), from = new Int8Array(m * N);
  for (let k = 0; k < m; k++) {
    const a = (k + m - 2) % m, b = (k + 2) % m, tx = X[b] - X[a], tz = Z[b] - Z[a], l = Math.hypot(tx, tz) || 1; for (let s = 0; s < N; s++) { const off = W[k] === 2 ? 0 : (s - LANES) * LANE; px[k * N + s] = X[k] - (tz / l) * off; pz[k * N + s] = Z[k] + (tx / l) * off; if (W[k] === 2 && s !== LANES) bad[k * N + s] = Infinity; else if (W[k] < 2 && s % 2) bad[k * N + s] = Math.min(60, ground(px[k * N + s], pz[k * N + s], 1, most, 0)); }
    if (W[k] < 2) for (let s = 0; s < N; s += 2) bad[k * N + s] = Math.max(s ? bad[k * N + s - 1] : 0, s < N - 1 ? bad[k * N + s + 1] : 0); if (full(1)) yield;
  }
  let was = new Float32Array(N).fill(Infinity), now = new Float32Array(N); was[LANES] = 0; if (W[0] < 2) was.fill(0, LANES - 1, LANES + 2); // it ends where it began, so both are near the middle
  for (let k = 1; k < m; k++) {
    const near: [number, number, number][] = []; if (W[k] < 2 || W[k - 1] < 2) { const mx = (X[k] + X[k - 1]) / 2, mz = (Z[k] + Z[k - 1]) / 2, c0 = Math.floor((mx - 42) / BIN), c1 = Math.floor((mx + 42) / BIN), d0 = Math.floor((mz - 42) / BIN), d1 = Math.floor((mz + 42) / BIN); for (let i = c0; i <= c1; i++) for (let j = d0; j <= d1; j++) { const q = bins.get(`${i},${j}`); if (q) near.push(...q); } }
    for (let s = 0; s < N; s++) {
      let best = Infinity, by = 0; const x = px[k * N + s], z = pz[k * N + s]; if (bad[k * N + s] < Infinity) for (let d = -2; d <= 2; d++) {
        const e = s + d; if (e < 0 || e >= N || was[e] === Infinity) continue; const u = px[(k - 1) * N + e], w = pz[(k - 1) * N + e], dx = x - u, dz = z - w, l2 = dx * dx + dz * dz || 1; let cost = was[e] + Math.sqrt(l2) * 0.1 * (1 + bad[k * N + s]) + d * d * 0.15 + Math.abs(s - LANES) * 0.04; if (cost >= best) continue;
        for (const [a, b, r] of near) { const q = clamp(((a - u) * dx + (b - w) * dz) / l2, 0, 1), R = r + room, ax = u + dx * q - a, az = w + dz * q - b, h2 = ax * ax + az * az; if (h2 < R * R) cost += 2 + (R - Math.sqrt(h2)) * 3; } if (cost < best) { best = cost; by = e; }
      } now[s] = best; from[k * N + s] = by;
    } [was, now] = [now, was]; if (full(2 + near.length * 1.2)) yield;
  }
  let lane = LANES; for (let s = LANES - 1; s < LANES + 2; s++) if (was[s] < was[lane]) lane = s; for (let k = m - 1; k >= 0; k--) { X[k] = px[k * N + lane]; Z[k] = pz[k * N + lane]; if (W[k] < 2) Y[k] = high(X[k], Z[k], 5, false); lane = from[k * N + lane]; if (full()) yield; }
  const x0 = X.slice(), z0 = Z.slice();
  for (let pass = 0; pass < 14; pass++) {
    for (let k = 0; k < m; k++) {
      if (W[k] === 2) continue; const a = (k + m - 1) % m, b = (k + 1) % m; let x = X[k] + ((X[a] + X[b]) / 2 - X[k]) * 0.3, z = Z[k] + ((Z[a] + Z[b]) / 2 - Z[k]) * 0.3; const tx = X[b] - X[a], tz = Z[b] - Z[a], l = Math.hypot(tx, tz) || 1, nx = -tz / l, nz = tx / l; let push = 0;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [u, w, r] of bins.get(`${Math.floor(x / BIN) + i},${Math.floor(z / BIN) + j}`) ?? []) { const along = ((u - x) * tx + (w - z) * tz) / l, aside = (u - x) * nx + (w - z) * nz, R = room + r; if (Math.abs(along) > 7 + r || Math.abs(aside) >= R) continue; push -= (Math.sign(aside) || 1) * (R - Math.abs(aside)) * (1 - Math.abs(along) / (14 + r)); }
      push = clamp(push, -3, 3) * 0.6; x += nx * push; z += nz * push; const off = Math.hypot(x - x0[k], z - z0[k]); if (off > 5) { x = x0[k] + ((x - x0[k]) * 5) / off; z = z0[k] + ((z - z0[k]) * 5) / off; } X[k] = x; Z[k] = z; if (full(1)) yield;
    }
  }
  for (let k = 0; k < m; k++) { if (W[k] === 2) continue; const h = high(X[k], Z[k], 5, false); if (h < at.water + 1.7 || fromHome(X[k], Z[k]) < SHY + 40 || Math.abs(h - Y[k]) > 5 || Math.hypot(high(X[k] + 4, Z[k], 5, false) - h, high(X[k], Z[k] + 4, 5, false) - h) > 4 * SLANT) { X[k] = x0[k]; Z[k] = z0[k]; } else Y[k] = h; if (full()) yield; }
  let hits = 0, off = 0; for (let k = 0; k < m; k++) { if (W[k] === 2) continue; off++; if (full(0.7)) yield; const b = (k + 1) % m, dx = X[b] - X[k], dz = Z[b] - Z[k], l2 = dx * dx + dz * dz || 1, u = Math.floor(X[k] / BIN), w = Math.floor(Z[k] / BIN); let hit = false; for (let i = -1; i <= 1 && !hit; i++) for (let j = -1; j <= 1 && !hit; j++) for (const [a, e, r] of bins.get(`${u + i},${w + j}`) ?? []) { const q = clamp(((a - X[k]) * dx + (e - Z[k]) * dz) / l2, 0, 1); if (Math.hypot(X[k] + dx * q - a, Z[k] + dz * q - e) < r + room - 1.5) { hit = true; break; } } if (hit) hits++; }
  return hits / Math.max(40, off);
}
/** From the points of the search to an even line with a height, a speed and rests. On a road it keeps to the right, as far as it still fits between the railings of a bridge. */
function* finish(c: Crew, nodes: Node[], stops: number[], [i, j]: number[]): Generator<void, Trip> {
  const n = nodes.length - 1, N = (k: number) => nodes[((k % n) + n) % n], px: number[] = [], pz: number[] = [], rests = new Map<number, number>(), [least, most] = RESTS[c.errand], right = clamp(CLEAR - halfOf(c) - 2, 0, 4.5); // the last is the first again
  for (let k = 0; k < n; k++) { const a = N(k - 1), b = N(k + 1), q = N(k), l = Math.hypot(b.x - a.x, b.z - a.z) || 1, side = q.way === 2 ? right : 0; px.push(q.x - ((b.z - a.z) / l) * side); pz.push(q.z + ((b.x - a.x) / l) * side); }
  for (let pass = 0; pass < 3; pass++) { const u = px.slice(), w = pz.slice(); for (let k = 0; k < n; k++) { const q = N(k); if (q.road?.bridge[q.k!]) continue; const t = q.way === 2 ? 0.25 : 0.5, a = (k + n - 1) % n, b = (k + 1) % n; px[k] = u[k] * (1 - t) + ((u[a] + u[b]) / 2) * t; pz[k] = w[k] * (1 - t) + ((w[a] + w[b]) / 2) * t; } }
  const X: number[] = [], Z: number[] = [], Y: number[] = [], W: number[] = [], rest: number[] = [];
  for (let k = 0; k < n; k++) {
    const b = (k + 1) % n, l = Math.hypot(px[b] - px[k], pz[b] - pz[k]), many = Math.max(1, Math.round(l / STEP)), deck = (q: Node) => !!q.road && (!!q.road.bridge[q.k!] || !!q.road.bridge[Math.max(0, q.k! - 1)]), over = deck(N(k)) || deck(N(k + 1)); if (stops.includes(k)) rests.set(X.length, least + (most - least) * luck(i, j, 30 + k));
    for (let s = 0; s < many; s++) { const t = s / many, x = px[k] + (px[b] - px[k]) * t, z = pz[k] + (pz[b] - pz[k]) * t; X.push(x); Z.push(z); W.push(N(k).way === 2 && N(k + 1).way === 2 ? 2 : Math.min(1, N(k).way)); Y.push(over ? N(k).h + (N(k + 1).h - N(k).h) * t : high(x, z, 5, false)); rest.push(0); if (full(0.2)) yield; }
  }
  const tight = yield* round(c, X, Z, W, Y, rests); for (const [k, s] of rests) rest[k] = s; const m = X.length, T = new Float32Array(m + 1); let long = 0; for (let k = 0; k < m; k++) { const b = (k + 1) % m, l = Math.hypot(X[b] - X[k], Z[b] - Z[k]), a = (k + m - 2) % m, d = (k + 3) % m, bend = Math.abs(Math.atan2(Math.sin(Math.atan2(Z[d] - Z[k], X[d] - X[k]) - Math.atan2(Z[k] - Z[a], X[k] - X[a])), Math.cos(Math.atan2(Z[d] - Z[k], X[d] - X[k]) - Math.atan2(Z[k] - Z[a], X[k] - X[a])))); long += l; T[k + 1] = T[k] + rest[k] + l / (c.pace * (W[k] === 2 ? 1 : W[k] ? 0.85 : 0.72) * (1 - 0.5 * clamp(bend / 1.3, 0, 1)) * (1 - clamp(Math.abs(Y[b] - Y[k]) / (l || 1), 0, 0.35))); }
  return { x: Float32Array.from(X), z: Float32Array.from(Z), h: Float32Array.from(Y), t: T, way: Uint8Array.from(W), rest: Float32Array.from(rest), time: T[m], long, stops: [...rests.keys()], tight };
}

/** Where on this round somebody is at such a time; or, with `back`, who comes so many studs behind. Whoever is behind stops when the first one does. */
export function spotAt(trip: Trip, time: number, out: Spot = { x: 0, y: 0, z: 0, yaw: 0, pace: 0, way: 0, rests: false }, back = 0): Spot {
  const m = trip.x.length, t = ((time % trip.time) + trip.time) % trip.time, long = (q: number) => { const e = (q + 1) % m; return Math.hypot(trip.x[e] - trip.x[q], trip.z[e] - trip.z[q]); }; let a = 0, b = m; while (b - a > 1) { const q = (a + b) >> 1; if (trip.t[q] <= t) a = q; else b = q; }
  const go = trip.t[a + 1] - trip.t[a] - trip.rest[a], s = t - trip.t[a] - trip.rest[a]; let k = clamp(s / go, 0, 1), l = long(a); out.rests = s < 0; out.pace = s < 0 ? 0 : l / go;
  for (let n = 0; back > k * l && n < m; n++) { back -= k * l; k = 1; a = (a + m - 1) % m; l = long(a); } k -= back / (l || 1);
  const e = (a + 1) % m, f = (a + 2) % m, z = (a + m - 1) % m; out.x = trip.x[a] + (trip.x[e] - trip.x[a]) * k; out.z = trip.z[a] + (trip.z[e] - trip.z[a]) * k; out.y = trip.h[a] + (trip.h[e] - trip.h[a]) * k; out.way = trip.way[a];
  const u0 = trip.x[e] - trip.x[z], w0 = trip.z[e] - trip.z[z], u1 = trip.x[f] - trip.x[a], w1 = trip.z[f] - trip.z[a]; out.yaw = Math.atan2(-(w0 + (w1 - w0) * k), u0 + (u1 - u0) * k); return out;
}

/** Lays rounds a little at a time, the ones that matter first. */
export class Planner {
  private job: { c: Crew; g: Generator<void, Trip | null> } | null = null;
  /** Work on these for about so many milliseconds. True when all are laid. */
  work(list: Crew[], ms: number): boolean {
    const end = performance.now() + ms; for (;;) { spent = 0;
      if (!this.job || this.job.c.trip !== undefined) { const c = list.find(q => q.trip === undefined); if (!c) return true; this.job = { c, g: laid(c) }; }
      const r = this.job.g.next(); if (r.done) { this.job.c.trip = r.value; this.job = null; } if (performance.now() >= end) return false;
    }
  }
}
/** The round of this crew, laid now if it was not yet. */
export function tripOf(c: Crew): Trip | null { if (c.trip === undefined) { const g = laid(c); let r = g.next(); while (!r.done) r = g.next(); c.trip = r.value; } return c.trip; }
