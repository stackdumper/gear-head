import type { V3 } from './math.ts';
import { ROTS, add, axisOf, clamp, eq, sub } from './math.ts';
import type { Build, Part, PartSpec } from './build.ts';
import { cells, defOf, dirOf, discRadius, halfStuds, meshes, midOf, spec } from './build.ts';
import type { Joint, Machine, Node } from './drivetrain.ts';
import type { Hit, Ray } from './placement.ts';
import { called } from './parts.ts';

/**
 * Tracks. A track is a part whose `pos` is one wheel and whose `to` is the offset to another one in the same upright plane.
 * It runs round these two and every wheel that stands between them, so a wheel that is added, moved or taken away is simply
 * taken in or left out. A plain gear that meshes with nothing counts as a wheel too: small ones make return rollers and sprockets.
 */
export const isTrack = (p: { id: string }) => p.id === 'track';
/** How thick the links are, half as wide as they are, by the width chosen, and what a stud of track weighs. */
export const THICK = 0.2, HALF = [0.46, 0.92, 1.42, 1.9], WEIGHT = [0.3, 0.55, 0.9, 1.3];
/** The width that goes with these wheels: a broad wheel asks for a broad track. */
export const widthFor = (p: { id: string }) => Math.round(halfStuds(p) * 2);
/** Is the middle of this wheel in the plane of the track, or as near as the grid allows? */
const inPlane = (p: PartSpec, a: number, at: number) => Math.abs(midOf(p)[a] - at) < 0.6;
export const halfOf = (t: { tune?: number }) => HALF[t.tune ?? 0] ?? HALF[0];
/** A wheel this close to a run of the track is touched by it. */
const TOUCH = 0.13;
const UP = 1;
/** The level axis across which a track lies ahead and behind, and which way it runs when its shafts turn forwards: +1 is along the ground from low numbers to high ones. */
export const planeOf = (t: PartSpec) => { const a = axisOf(dirOf(t)); return { a, h: a === 2 ? 0 : 2, way: a === 2 ? 1 : -1 } as const; };
export const rollRadius = (p: { id: string }) => { const d = defOf(p); return d.wheel?.r ?? (d.gear && !d.gear.kind && !d.gear.ring ? d.gear.r : 0); };
const far = (t: PartSpec) => add(t.pos, t.to!);

/** The two wheels a track was laid round first, or null if either is missing. */
export function trackEnds<T extends PartSpec>(t: PartSpec, parts: T[]): [T, T] | null {
  if (!t.to) return null; const { a, h } = planeOf(t); if (a === UP || t.to[a] || !t.to[h]) return null;
  const at = (c: V3) => parts.find(p => rollRadius(p) > 0 && eq(p.pos, c) && axisOf(dirOf(p)) === a), f = at(t.pos), b = at(far(t)); return f && b && inPlane(b, a, midOf(f)[a]) ? [f, b] : null;
}
/** Everything the track could run over: its two ends and what stands between them in the same plane. */
export function rollersOf<T extends PartSpec>(t: PartSpec, parts: T[]): T[] {
  const ends = trackEnds(t, parts); if (!ends) return []; const { a, h } = planeOf(t), at = midOf(ends[0])[a], lo = Math.min(t.pos[h], far(t)[h]), hi = Math.max(t.pos[h], far(t)[h]);
  return parts.filter(p => ends.includes(p) || rollRadius(p) > 0 && axisOf(dirOf(p)) === a && inPlane(p, a, at) && p.pos[h] >= lo && p.pos[h] <= hi && (defOf(p).wheel || !parts.some(q => q !== p && meshes(p, q)) && !parts.some(c => c.id === 'chain' && cells(c).some(x => eq(x, p.pos)))));
}

// ---- the shape of the loop -------------------------------------------------------------------------
/** A wheel as the track sees it: `x` along the ground, `y` up. */
export interface Ring { x: number; y: number; r: number }
/** Which wheels the track goes round, in order: along the ground from low `x` to high, and back over the top. Wheels between two others touch both runs and turn up twice. */
export function around(rings: Ring[]): number[] {
  const hull: number[] = [], N = 360;
  for (let k = 0; k < N; k++) { const t = -Math.PI / 2 + 1e-3 + (k / N) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); let best = 0, most = -Infinity; rings.forEach((q, i) => { const v = q.x * c + q.y * s + q.r; if (v > most + 1e-9) { most = v; best = i; } }); if (hull.at(-1) !== best) hull.push(best); }
  while (hull.length > 1 && hull[0] === hull.at(-1)) hull.pop();
  if (hull.length < 2) return hull; const out: number[] = [];
  hull.forEach((i, k) => {
    const j = hull[(k + 1) % hull.length], a = rings[i], e = edge(a, rings[j], 0); out.push(i);
    out.push(...rings.map((q, n) => ({ n, t: (q.x - a.x) * -e.ny + (q.y - a.y) * e.nx, gap: a.x * e.nx + a.y * e.ny + a.r - q.x * e.nx - q.y * e.ny - q.r })).filter(q => q.n !== i && q.n !== j && q.gap < TOUCH && q.t > 0.01 && q.t < e.len - 0.01).sort((p, q) => p.t - q.t).map(q => q.n));
  });
  // begin with the first wheel on the ground
  const low = out.findIndex((i, k) => { const e = edge(rings[i], rings[out[(k + 1) % out.length]], 0); return e.ny < -0.5; });
  return low > 0 ? [...out.slice(low), ...out.slice(0, low)] : out;
}
/** The straight run from one wheel to the next: the way out of the loop, and how long it is. */
function edge(a: Ring, b: Ring, off: number) {
  const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1e-6, t = Math.atan2(dy, dx) - Math.acos(clamp((a.r - b.r) / d, -1, 1)), nx = Math.cos(t), ny = Math.sin(t), A = a.r + off, B = b.r + off, x0 = a.x + nx * A, y0 = a.y + ny * A, x1 = b.x + nx * B, y1 = b.y + ny * B;
  return { t, nx, ny, x0, y0, x1, y1, len: Math.hypot(x1 - x0, y1 - y0) };
}
/** One stretch of track: straight from wheel `i` to wheel `j`, or round wheel `i`. `s` is where it begins. */
export interface Piece { i: number; j: number; s: number; len: number; x0: number; y0: number; x1: number; y1: number; nx: number; ny: number; /** round a wheel: its middle, the size of the bend and the angles */ r: number; cx: number; cy: number; t0: number; dt: number }
export interface Loop { pieces: Piece[]; length: number }
/** The track `off` outside the wheels, laid round them in this order wherever they are now. */
export function lay(rings: Ring[], seq: number[], off = THICK / 2): Loop {
  const n = seq.length, runs = seq.map((i, k) => edge(rings[i], rings[seq[(k + 1) % n]], off)), pieces: Piece[] = []; let s = 0;
  // A wheel that is pushed up between its neighbours bends the track the other way: there it just turns a corner.
  const bends = seq.map((i, k) => { let d = runs[k].t - runs[(k + n - 1) % n].t; while (d < -0.9) d += Math.PI * 2; while (d > Math.PI * 2 - 0.9) d -= Math.PI * 2; if (d < 0) { const q = rings[i], t = runs[k].t - d / 2, x = q.x + Math.cos(t) * (q.r + off), y = q.y + Math.sin(t) * (q.r + off), e = runs[k], b = runs[(k + n - 1) % n]; e.x0 = b.x1 = x; e.y0 = b.y1 = y; return 0; } return d; });
  for (let k = 0; k < n; k++) {
    const i = seq[k], j = seq[(k + 1) % n], q = rings[i], e = runs[k], b = runs[(k + n - 1) % n], r = q.r + off, l = bends[k] * r, long = Math.hypot(e.x1 - e.x0, e.y1 - e.y0);
    pieces.push({ i, j: i, s, len: l, x0: 0, y0: 0, x1: 0, y1: 0, nx: 0, ny: 0, r, cx: q.x, cy: q.y, t0: b.t, dt: bends[k] }); s += l;
    pieces.push({ i, j, s, len: long, x0: e.x0, y0: e.y0, x1: e.x1, y1: e.y1, nx: e.nx, ny: e.ny, r: 0, cx: 0, cy: 0, t0: 0, dt: 0 }); s += long;
  }
  return { pieces, length: s };
}
export interface Spot { x: number; y: number; nx: number; ny: number }
/** A place on one stretch, `k` of the way along it. */
export function on(p: Piece, k: number, to: Spot = { x: 0, y: 0, nx: 0, ny: 0 }): Spot {
  if (p.r) { const t = p.t0 + p.dt * k; to.nx = Math.cos(t); to.ny = Math.sin(t); to.x = p.cx + to.nx * p.r; to.y = p.cy + to.ny * p.r; } else { to.nx = p.nx; to.ny = p.ny; to.x = p.x0 + (p.x1 - p.x0) * k; to.y = p.y0 + (p.y1 - p.y0) * k; }
  return to;
}
export const ringOf = (p: PartSpec, h: 0 | 2): Ring => ({ x: p.pos[h], y: p.pos[1] + 0.5, r: rollRadius(p) });
export interface Course { /** where its middle line lies across */ at: number; rollers: Part[]; rings: Ring[]; seq: number[]; loop: Loop; /** studs of it that lie on the ground */ flat: number }
let kept = new WeakMap<Part[], Map<string, Course | null>>();
/** Where a track runs on this machine as it is built. */
export function courseOf(t: PartSpec, parts: Part[]): Course | null {
  const k = `${t.pos}|${t.to}|${t.rot}`, m = kept.get(parts) ?? kept.set(parts, new Map()).get(parts)!, had = m.get(`${k}|${parts.length}`); if (had) return had;
  const rollers = rollersOf(t, parts); if (rollers.length < 2) return null; const { h } = planeOf(t), rings = rollers.map(p => ringOf(p, h)), seq = around(rings); if (seq.length < 2) return null;
  const loop = lay(rings, seq), flat = loop.pieces.reduce((s, p) => s + (p.ny < -0.95 ? p.len : 0), 0), at = midOf(trackEnds(t, parts)![0])[planeOf(t).a], c = { at, rollers, rings, seq, loop, flat }; m.set(`${k}|${parts.length}`, c); return c;
}
export const trackMass = (t: PartSpec, parts: Part[]) => (courseOf(t, parts)?.loop.length ?? 0) * (WEIGHT[t.tune ?? 0] ?? WEIGHT[0]);

// ---- what is in the way ----------------------------------------------------------------------------
/** How near a part comes to the middle line of the track. The points are places on it, `half` is half its width. */
function hits(points: Spot[], at: number, half: number, a: 0 | 1 | 2, h: 0 | 2, p: PartSpec): boolean {
  const def = defOf(p), room = THICK / 2 + 0.02, b = axisOf(dirOf(p)), near = (d: number, e: number) => Math.abs(d) < half + e - 0.02;
  const disc = (x: number, y: number, r: number) => points.some(q => Math.hypot(q.x - x, q.y - y) < r + room), box = (x: number, y: number, ex: number, ey: number) => points.some(q => Math.hypot(Math.max(0, Math.abs(q.x - x) - ex), Math.max(0, Math.abs(q.y - y) - ey)) < room);
  if (def.layer === 'link') { if (!p.to) return false; const n = Math.ceil(Math.hypot(...p.to) / 0.25); for (let i = 0; i <= n; i++) { const c = p.pos.map((x, k) => x + (p.to![k] * i) / n) as V3; if (near(c[a] - at, 0.15) && disc(c[h], c[1] + 0.5, 0.15)) return true; } return false; }
  if (def.layer === 'spin') { const r = discRadius(def), w = def.wheel ? 0.42 + halfStuds(p) : 0.25; if (b === a) return near(midOf(p)[a] - at, w) && disc(p.pos[h], p.pos[1] + 0.5, r); return near(p.pos[a] - at, r) && box(p.pos[h], p.pos[1] + 0.5, b === h ? w : r, b === 1 ? w : r); }
  return cells(p).some(c => { if (def.layer === 'axle') { const e = (k: number) => (k === b ? 0.5 : 0.18); return near(c[a] - at, e(a)) && (b === a ? disc(c[h], c[1] + 0.5, 0.18) : box(c[h], c[1] + 0.5, e(h), e(1))); } return near(c[a] - at, 0.42) && box(c[h], c[1] + 0.5, 0.42, 0.42); });
}
const places = (l: Loop) => l.pieces.flatMap(p => { const n = Math.ceil(p.len / 0.2); return Array.from({ length: n }, (_, i) => on(p, (i + 0.5) / n)); });
/** What the track would run into, if anything. */
export function inTheWay(t: PartSpec, parts: Part[]): Part | null {
  const c = courseOf(t, parts); if (!c) return null; const { a, h } = planeOf(t), pts = places(c.loop);
  return parts.find(p => { if (isTrack(p) && p.uid === (t as Partial<Part>).uid || c.rollers.includes(p)) return false; if (isTrack(p)) { if (eq(p.pos, t.pos) && eq(p.to!, t.to!)) return false; const o = courseOf(p, parts); if (!o || axisOf(dirOf(p)) !== a || Math.abs(o.at - c.at) >= halfOf(p) + halfOf(t) - 0.02) return false; const q = places(o.loop); return pts.some(x => q.some(y => Math.hypot(x.x - y.x, x.y - y.y) < THICK)); } return hits(pts, c.at, halfOf(t), a, h, p); }) ?? null;
}
const said = (p: Part, wide: boolean) => (isTrack(p) ? 'Another track is in the way' : `The ${called(p.id)} is in the way of the track${wide ? '. A normal one may fit' : ''}`);
const STEERS = 'That wheel steers, so a track would come off it. Use a plain axle or a spring hub';
/** The hub that swings this wheel round, if one does. */
const steered = (parts: Part[], p: PartSpec) => { const a = axisOf(dirOf(p)); return parts.some(h => h.id === 'steer' && axisOf(dirOf(h)) === a && [0, 1, 2].every(k => k === a || h.pos[k] === p.pos[k]) && Math.abs(h.pos[a] - p.pos[a]) < 4 + halfStuds(p) * 2 && (p.pos[a] - h.pos[a]) * dirOf(h)[a] > 0 && !parts.some(q => q !== h && defOf(q).layer === 'solid' && cells(q).some(c => [0, 1, 2].every(k => (k === a ? (c[k] - h.pos[k]) * (c[k] - p.pos[k]) < 0 : c[k] === p.pos[k]))))); };
/** Why a track cannot run here, in plain words. */
export function trackBlocked(parts: Part[], t: PartSpec): string | null {
  if (axisOf(dirOf(t)) === UP) return 'A track runs on wheels that stand upright'; const ends = trackEnds(t, parts); if (!ends) return 'A track needs two wheels in line, one behind the other';
  const c = courseOf(t, parts); if (!c) return 'A track needs two wheels in line, one behind the other';
  if (parts.some(o => isTrack(o) && o.uid !== (t as Partial<Part>).uid && rollersOf(o, parts).some(p => c.rollers.includes(p)))) return 'There is a track on these wheels already';
  if (c.rollers.some(p => steered(parts, p))) return STEERS;
  const p = inTheWay(t, parts); return p ? said(p, (t.tune ?? 0) > 0) : null;
}
/** Would this new part get in the way of a track that is already there? A wheel between its ends joins in instead. */
export function hitsTrack(parts: Part[], p: PartSpec): string | null {
  if (defOf(p).layer === 'link') return null;
  for (const t of parts) if (isTrack(t)) {
    const c = courseOf(t, parts); if (!c) continue; const { a, h } = planeOf(t);
    if (rollRadius(p) && axisOf(dirOf(p)) === a && inPlane(p, a, c.at)) {
      const all = [...parts, { ...p, uid: -9 }], on = courseOf(t, all); if (on?.rollers.some(r => r.uid === -9)) { if (steered(all, p)) return STEERS; const was = inTheWay(t, parts), now = inTheWay(t, all); if (now && now.uid !== -9 && now !== was) return `With this in it the track would run into the ${called(now.id)}`; if (on.seq.length) continue; }
    }
    if (hits(places(c.loop), c.at, halfOf(t), a, h, p)) return 'A track runs through there';
  }
  return null;
}
/** Closest hit of a ray on a track, in bench coordinates. */
export function pickTrack(parts: Part[], t: Part, ray: Ray): number | null {
  const c = courseOf(t, parts); if (!c) return null; const { a, h } = planeOf(t), w = halfOf(t); let best: number | null = null;
  for (const p of c.loop.pieces) { const n = p.r ? Math.ceil(Math.abs(p.dt) / 0.4) : p.len > 0.05 ? 1 : 0;
    for (let i = 0; i < n; i++) { const q = on(p, (i + 0.5) / n), D = ray.d[h] * q.nx + ray.d[1] * q.ny; if (Math.abs(D) < 1e-6) continue; const k = ((q.x - ray.o[h]) * q.nx + (q.y - 0.5 - ray.o[1]) * q.ny) / D, x = ray.o[h] + ray.d[h] * k - q.x, y = ray.o[1] + ray.d[1] * k - q.y + 0.5; if (k > 0 && Math.abs(ray.o[a] + ray.d[a] * k - c.at) < w && Math.hypot(x, y) < p.len / n / 2 + 0.05 && (best === null || k < best)) best = k; } }
  return best;
}

// ---- laying one ------------------------------------------------------------------------------------
export interface TrackProposal { part: PartSpec | null; why: string | null; say: string }
const HINT = 'Tracks go round wheels. Point at one';
/** The wheels in line with this one that a track could go round, front to back. Wheels that steer end the row. */
function row(parts: Part[], p: Part): Part[] {
  const a = axisOf(dirOf(p)); if (a === UP) return [p]; const h = a === 2 ? 0 : 2, taken = parts.filter(isTrack).flatMap(t => rollersOf(t, parts));
  const all = parts.filter(q => q === p || rollRadius(q) > 0 && axisOf(dirOf(q)) === a && q.pos[a] === p.pos[a] && inPlane(q, a, midOf(p)[a]) && !taken.includes(q) && (defOf(q).wheel || !parts.some(o => o !== q && (meshes(q, o) || o.id === 'chain' && cells(o).some(c => eq(c, q.pos)))))).sort((x, y) => x.pos[h] - y.pos[h]);
  const at = all.indexOf(p); let i = at, j = at; while (i > 0 && !steered(parts, all[i - 1])) i--; while (j < all.length - 1 && !steered(parts, all[j + 1])) j++; return all.slice(i, j + 1);
}
/** What the track tool would do here: round all wheels in line with this one, or only from the one a drag began at. */
export function proposeTrack(build: Build, from: number | null, hit: Hit | null, tune = 0): TrackProposal {
  const parts = build.parts, p = hit?.part, no = (why: string | null, say = ''): TrackProposal => ({ part: null, why, say }); if (!p) return no(null, HINT);
  if (!rollRadius(p)) return no(isTrack(p) ? null : HINT, isTrack(p) ? '' : HINT); const a = axisOf(dirOf(p)); if (a === UP) return no('A track runs on wheels that stand upright'); if (steered(parts, p)) return no(STEERS);
  if (parts.some(t => isTrack(t) && rollersOf(t, parts).includes(p))) return no('There is a track on this wheel already');
  const first = from === null ? null : parts.find(q => q.uid === from), h = a === 2 ? 0 : 2; let list = row(parts, p);
  if (first && first !== p) { if (axisOf(dirOf(first)) !== a || first.pos[a] !== p.pos[a]) return no('These wheels are not in line. A track runs straight ahead'); if (first.pos[h] === p.pos[h]) return no('One wheel is right above the other. A track needs one behind the other'); list = [first, p]; }
  const ends = [list[0], list.at(-1)!]; if (ends[0].pos[h] === ends[1].pos[h]) return no('It needs a second wheel in line, one behind the other');
  const part = spec('track', ends[0].pos, ROTS.findIndex(r => axisOf(r[0]) === a && r[0][a] > 0 && r[1][1] === 1), { to: sub(ends[1].pos, ends[0].pos), tune }), why = build.blocked(part), n = rollersOf(part, parts).length;
  return { part, why, say: why ? '' : `Click to lay a track round ${n === 2 ? 'both wheels' : `these ${n} wheels`}` };
}
/** The same track on the other side of the machine, if the same wheels are there. */
export function mirrorTrack(build: Build, t: PartSpec): PartSpec | null { const m = build.mirrored(t); return axisOf(dirOf(m)) === axisOf(dirOf(t)) && m.pos[axisOf(dirOf(t))] === t.pos[axisOf(dirOf(t))] || build.blocked(m) ? null : m; }

/** Tracks a wheel in hand was on, and the wheels that are left of each. */
export interface Tied { track: Part; rest: number[]; was: V3 }
export const tiedTo = (parts: Part[], uids: number[]): Tied[] => parts.filter(isTrack).flatMap(track => { const on = rollersOf(track, parts), mine = on.filter(p => uids.includes(p.uid)); return mine.length ? [{ track, rest: on.filter(p => !uids.includes(p.uid)).map(p => p.uid), was: mine[0].pos }] : []; });
/** Put wheels that were picked up back into their tracks, now that they are somewhere else. Says why one could not be, if so. */
export function retie(build: Build, tied: Tied[], put: Part[]): string | null {
  const next = new Map<number, PartSpec>(), added: PartSpec[] = []; let why: string | null = null;
  for (const { track, rest } of tied) {
    const { a, h } = planeOf(track), on = build.parts.filter(p => rest.includes(p.uid)), level = on[0]?.pos[a] ?? track.pos[a], mine = put.filter(p => rollRadius(p) > 0 && axisOf(dirOf(p)) === a && p.pos[a] === level), all = [...on, ...mine].sort((x, y) => x.pos[h] - y.pos[h]), left = build.parts.find(p => p.uid === track.uid);
    if (!mine.length) { if (!left) why ??= 'It has only one wheel left in line'; continue; }
    if (all.length < 2 || all[0].pos[h] === all.at(-1)!.pos[h]) { why ??= 'It needs two wheels in line, one behind the other'; continue; }
    const t = { ...track, pos: [...all[0].pos] as V3, to: sub(all.at(-1)!.pos, all[0].pos) }, no = trackBlocked(build.parts, t); if (no) { why ??= no; continue; }
    if (!left) { const { uid: _, ...s } = t; added.push(s); } else if (!eq(left.pos, t.pos) || !eq(left.to!, t.to)) next.set(track.uid, t);
  }
  if (next.size || added.length) { build.rework(next, added); build.joinLast(); }
  return why;
}
/** Would this other width run into something? */
export const widthBlocked = (build: Build, uids: number[], tune: number): string | null => { for (const t of build.parts) if (uids.includes(t.uid)) { const p = inTheWay({ ...t, tune }, build.parts.map(q => (uids.includes(q.uid) ? { ...q, tune } : q))); if (p) return `The ${called(p.id)} is in the way of a wider track`; } return null; };

/** A track after its wheels changed: it lets go of what went and stays round the rest. Null when fewer than two are left in line. */
export function retrack<T extends PartSpec & { uid?: number }>(t: T, before: Part[], after: Part[]): T | null {
  const { a, h } = planeOf(t), had = rollersOf(t, before).map(p => p.uid), left = after.filter(p => had.includes(p.uid) && rollRadius(p) > 0 && axisOf(dirOf(p)) === a), at = new Map<number, Part[]>(); for (const p of left) at.set(p.pos[a], [...(at.get(p.pos[a]) ?? []), p]);
  const list = [...at.values()].sort((x, y) => y.length - x.length || +(y[0].pos[a] === t.pos[a]) - +(x[0].pos[a] === t.pos[a]))[0]?.sort((x, y) => x.pos[h] - y.pos[h]); if (!list || list.length < 2 || list[0].pos[h] === list.at(-1)!.pos[h]) return null;
  const from = list[0].pos, to = list.at(-1)!.pos; return { ...t, pos: [...from], to: sub(to, from) };
}
/** All tracks of a machine from which wheels were taken, or whose wheels were moved. Those that have nothing left to run on go. */
export const retracked = (before: Part[], after: Part[], done?: Map<number, unknown>): Part[] => (after.some(isTrack) ? after.flatMap(p => { if (!isTrack(p) || done?.has(p.uid)) return [p]; const e = trackEnds(p, before); if (!e) return [p]; const now = e.map(x => after.find(q => q.uid === x.uid)); if (now.every((q, i) => q && eq(q.pos, e[i].pos) && q.rot === e[i].rot && rollRadius(q) > 0)) return [p]; const r = retrack(p, before, after); return r ? [r] : []; }) : after);

// ---- in the machine ---------------------------------------------------------------------------------
export interface Track { part: Part; /** where its middle line lies across */ at: number; /** all it touches, once each */ on: Part[]; /** in the order it goes round them, as places in `on` */ seq: number[]; rings: Ring[]; length: number; flat: number; mass: number; /** the body that carries most of its wheels */ body: number; why: string | null }
/** Every track with what it runs on, and what is wrong with it. Joins the wheels it goes round. */
export function fitTracks(m: Pick<Machine, 'parts' | 'bodyOf' | 'bodies' | 'nodes' | 'shaft' | 'constraints' | 'joints' | 'hubOf' | 'main'> & { linked: number[] }, notes: Machine['notes'], cuts?: Set<string>): Track[] {
  return m.parts.flatMap((part): Track[] => {
    if (!isTrack(part) || cuts?.has(`off:${part.uid}`)) return []; const c = courseOf(part, m.parts); if (!c || cuts?.size && c.rollers.some(p => cuts.has(`wheel:${p.uid}`))) return [];
    const { a } = planeOf(part), used = [...new Set(c.seq)], on = used.map(i => c.rollers[i]), seq = c.seq.map(i => used.indexOf(i)), of = (p: Part) => m.bodyOf.get(p.uid)!, count = (b: number) => on.filter(p => of(p) === b).length, bodies = [...new Set(on.map(of))].sort((x, y) => count(y) - count(x)), most = bodies[0],
      // With every wheel on a loose piece of its own, none of these can hold the track in shape: then the machine itself does.
      body = bodies.includes(m.main) || count(most) < 2 && m.linked[m.main] === m.linked[most] && !steady(m.joints, m.main).includes(most) ? m.main : most;
    const mass = c.loop.length * (WEIGHT[part.tune ?? 0] ?? WEIGHT[0]); let why: string | null = null;
    if (on.some(p => m.hubOf.get(p.uid)?.id === 'steer')) why = 'One of its wheels steers, so it would come off. Use plain axles or spring hubs';
    else if (bodies.some(b => m.linked[b] !== m.linked[body])) why = 'Its wheels are on separate pieces. Join them to the same frame';
    else if (bodies.length > 1 && m.joints.some(j => leaves(j, a) && parts2(m, j, bodies))) why = 'Some of its wheels can turn out of line, so it would come off. Let arms only swing up and down';
    if (why) notes.push({ uid: part.uid, text: why });
    const wall = why ? null : inTheWay(part, m.parts); if (wall) notes.push({ uid: part.uid, text: `It runs into the ${called(wall.id)}. Move that, or use other wheels` });
    const slack = c.rollers.find(p => defOf(p).wheel && !on.includes(p)); if (slack && !why) notes.push({ uid: slack.uid, text: 'The track does not touch this wheel. Move it out to the track, or use a bigger one' });
    if (!why) { const n = on.map(p => m.shaft(p.uid, 0)); on.forEach((p, i) => { if (i && n[i] !== n[0]) m.constraints.push({ terms: [[n[0], rollRadius(on[0])], [n[i], -rollRadius(p)]], track: part.uid }); }); (m.nodes[n[0]] as Node).inertia += mass * rollRadius(on[0]) ** 2;
      if (of(part) !== body) { m.bodies[of(part)] = m.bodies[of(part)].filter(p => p !== part); m.bodies[body].push(part); m.bodyOf.set(part.uid, body); } }
    return [{ part, at: c.at, on, seq, rings: used.map(i => c.rings[i]), length: c.loop.length, flat: c.flat, mass, body, why }];
  });
}
/** This piece and all that hinges, servos and slides hold to it. Turntables, links and shock absorbers are left out: what hangs on those may turn right over. */
export function steady(joints: Joint[], from: number): number[] { const out = [from]; for (const i of out) for (const j of joints) if (j.kind !== 'turn' && (j.a === i || j.b === i)) { const o = j.a === i ? j.b : j.a; if (!out.includes(o)) out.push(o); } return out; }
/** Does this joint let what it carries turn out of the plane of the track? */
const leaves = (j: Joint, a: number) => (j.kind === 'slide' ? axisOf(j.about) === a : axisOf(j.about) !== a);
/** Does it stand between two of these bodies? */
function parts2(m: { joints: Joint[]; bodies: Part[][] }, j: Joint, bodies: number[]) { const g = m.bodies.map((_, i) => i); for (const k of m.joints) if (k !== j) { const x = g[k.a], y = g[k.b]; if (x !== y) g.forEach((v, i) => { if (v === y) g[i] = x; }); } const p = g[j.a], q = g[j.b]; return p !== q && bodies.some(b => g[b] === p) && bodies.some(b => g[b] === q); }
/** Which side a track is on, seen by the driver: -1 left, 1 right, 0 when there is only a middle. */
export function sidesOf(m: Machine, fwd: V3): number[] { const lat = m.tracks.map(t => { const { a } = planeOf(t.part); return (a === 2 ? fwd[0] : -fwd[2]) * t.at; }), mid = (Math.min(...lat) + Math.max(...lat)) / 2; return lat.map(x => (Math.abs(x - mid) < 0.3 ? 0 : Math.sign(x - mid))); }
/** How turning a shaft swings a machine on tracks: +1 when its forward pull is on the right and so turns it left, 0 when it moves both sides, null when tracks have nothing to do with it. */
export function trackSide(m: Machine, effect: number[], fwd: V3): number | null {
  const live = m.tracks.filter(t => !t.why); if (!live.length) return null; const sides = sidesOf(m, fwd), at = m.tracks.map(t => { const { way, h } = planeOf(t.part); return (effect[m.shaft(t.on[0].uid, 0)] ?? 0) * -way * Math.sign(fwd[h]); }), on = [...new Set(m.tracks.flatMap((t, i) => (!t.why && sides[i] && Math.abs(at[i]) > 1e-9 ? [sides[i]] : [])))];
  if (!on.length) return null; return on.length > 1 ? 0 : on[0] * Math.sign(at[sides.findIndex((s, i) => s === on[0] && Math.abs(at[i]) > 1e-9)]);
}
