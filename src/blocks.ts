import type { V3 } from './math.ts';
import { add, axisOf, cross, dot, key, mul, norm, sub } from './math.ts';
import type { PartDef } from './parts.ts';

/**
 * The shapes of body pieces: blocks, slopes, corners, curves, sheets and tubes, in any size. A shape is given once, as flat
 * faces, and everything else follows from those: the model, what it bumps into, its weight, which studs it fills, where the
 * mouse touches it and how the wind meets it. So none of them can disagree.
 *
 * Every shape stands with its high corner at the origin, runs down along X (and corners along Z too), and is `n` studs long,
 * `high` and `wide`.
 */
export type Kind = 'box' | 'sheet' | 'slope' | 'out' | 'in' | 'curve' | 'dome' | 'round' | 'cone';
export interface Shape { kind: Kind; /** the most it can be */ high: number; wide: number; /** height and width when first picked up */ size: [number, number]; /** an axle can run through it */ holes?: boolean; /** the only thicknesses there are: odd ones, so that all have a middle stud */ only?: number[] }
export type Size = [n: number, high: number, wide: number];
export interface Side { at: V3[]; /** points outwards */ n: V3; d: number; /** part of something round, over which the air stays close */ soft: boolean }
export interface Solid { faces: Side[]; points: V3[] }
export interface Model { size: Size; /** the whole surface, closed */ skin: Solid; /** the same in convex pieces */ solids: Solid[]; volume: number; centre: V3; cells: V3[]; has: Set<string>; air: Map<string, Meets> }
/** How the wind meets one stud of a shape: how much of it is filled as seen along each axis, and what a side with nothing in front of it pushes back and pulls. */
export interface Meets { fill: V3; nose: [V3, V3]; tail: [V3, V3] }

/** How thick a sheet is, and into how many flats a quarter of a circle is cut. */
export const THIN = 0.3, FLATS = 8;
/** A place inside every shape, as parts of its size: faces look away from it. */
const INSIDE: V3 = [0.3, 0.3, 0.3];

function solid(size: Size, list: V3[][], soft: (i: number) => boolean = () => false, inside = INSIDE): Solid {
  const from = size.map((s, i) => s * inside[i]) as V3, points: V3[] = [], known = new Map<string, V3>();
  const one = (v: V3) => { const k = v.map(x => Math.round(x * 1e6)).join(); let q = known.get(k); if (!q) { known.set(k, q = v); points.push(q); } return q; };
  const faces = list.map((raw, i): Side => {
    const at = raw.map(one).filter((v, k, l) => l.indexOf(v) === k); let n = norm(cross(sub(at[1], at[0]), sub(at[2], at[0])));
    if (dot(n, sub(at[0], from)) < 0) { n = mul(n, -1); at.reverse(); } return { at, n, d: dot(n, at[0]), soft: soft(i) };
  });
  return { faces, points };
}
/** A flat outline pulled out along an axis. */
function prism(size: Size, line: V3[], by: V3, soft?: (edge: number) => boolean): Solid {
  const far = line.map(v => add(v, by)); return solid(size, [line, far, ...line.map((v, i) => { const j = (i + 1) % line.length; return [v, line[j], far[j], far[i]]; })], soft && (i => i > 1 && soft(i - 2)));
}
/** Where a nose is cut into rings, as parts of its length, and how thick it still is there. */
const CONE = [0, 0.3, 0.55, 0.75, 0.9, 1], taper = (t: number) => 1 - t ** 1.8;
function skins(kind: Kind, size: Size): { skin: Solid; solids: Solid[] } {
  const [L, H, W] = size, one = (s: Solid) => ({ skin: s, solids: [s] }), round = Array.from({ length: FLATS + 1 }, (_, i) => { const a = (i / FLATS) * Math.PI / 2; return i === FLATS ? [0, 1] : [Math.cos(a), Math.sin(a)]; });
  if (kind === 'box' || kind === 'sheet') { const T = kind === 'sheet' ? THIN : H; return one(prism([L, T, W], [[0, 0, 0], [L, 0, 0], [L, T, 0], [0, T, 0]], [0, 0, W])); }
  if (kind === 'slope') return one(prism(size, [[0, 0, 0], [L, 0, 0], [0, H, 0]], [0, 0, W]));
  if (kind === 'out') return one(solid(size, [[[0, 0, 0], [L, 0, 0], [L, 0, W], [0, 0, W]], [[0, 0, 0], [0, 0, W], [0, H, 0]], [[0, 0, 0], [L, 0, 0], [0, H, 0]], [[L, 0, 0], [L, 0, W], [0, H, 0]], [[L, 0, W], [0, 0, W], [0, H, 0]]]));
  if (kind === 'in') return { solids: [[1, 0.2, 0.6], [0, 0.6, 0.2]].map(([a, x, z]) => { const far: V3 = a ? [0, 0, W] : [L, 0, 0], end: V3 = [L, 0, W], top: V3 = [0, H, 0], ridge = add(far, top); // cut in two along the valley
      return solid(size, [[[0, 0, 0], far, end], [[0, 0, 0], far, ridge, top], [top, ridge, end], [far, end, ridge], [[0, 0, 0], end, top]], undefined, [x, 0.3, z]); }),
    skin: solid(size, [[[0, 0, 0], [L, 0, 0], [L, 0, W], [0, 0, W]], [[0, 0, 0], [0, 0, W], [0, H, W], [0, H, 0]], [[0, 0, 0], [L, 0, 0], [L, H, 0], [0, H, 0]], [[L, 0, 0], [L, 0, W], [L, H, 0]], [[0, 0, W], [L, 0, W], [0, H, W]], [[0, H, 0], [0, H, W], [L, 0, W]], [[0, H, 0], [L, H, 0], [L, 0, W]]]) };
  if (kind === 'curve') return one(prism(size, [[0, 0, 0], ...round.map(([c, s]): V3 => [L * c, H * s, 0])], [0, 0, W], i => i > 0 && i <= FLATS));
  if (kind === 'round') return one(prism(size, Array.from({ length: FLATS * 4 }, (_, i): V3 => { const a = (i / FLATS) * Math.PI / 2; return [0, (H / 2) * (1 + Math.sin(a)), (W / 2) * (1 + Math.cos(a))]; }), [L, 0, 0], () => true));
  if (kind === 'cone') { // a nose: round behind, and drawn in to a point
    const ring = CONE.slice(0, -1).map(t => Array.from({ length: FLATS * 4 }, (_, i): V3 => { const a = (i / FLATS) * Math.PI / 2, r = taper(t); return [L * t, (H / 2) * (1 + r * Math.sin(a)), (W / 2) * (1 + r * Math.cos(a))]; })), tip: V3 = [L, H / 2, W / 2], n = FLATS * 4;
    return one(solid(size, [ring[0], ...ring.slice(1).flatMap((b, k) => b.map((_, i) => [ring[k][i], ring[k][(i + 1) % n], b[(i + 1) % n], b[i]])), ...ring.at(-1)!.map((v, i, l) => [v, l[(i + 1) % n], tip])], i => i > 0, [0.2, 0.5, 0.5]));
  }
  const at = (i: number, j: number): V3 => [L * round[i][0] * round[j][0], H * round[i][1], W * round[i][0] * round[j][1]], ring = round.map((_, k) => k); // a dome: up along i, round along j
  return one(solid(size, [[[0, 0, 0], ...ring.map(j => at(0, j))], [[0, 0, 0], ...ring.map(i => at(i, 0))], [[0, 0, 0], ...ring.map(i => at(i, FLATS))],
    ...ring.slice(1).flatMap(i => ring.slice(1).map(j => (i === FLATS ? [at(i - 1, j - 1), at(i - 1, j), at(i, 0)] : [at(i - 1, j - 1), at(i - 1, j), at(i, j), at(i, j - 1)])))], i => i > 2));
}
/** Does the shape reach into the stud whose low corner is here? */
function reaches(kind: Kind, [L, H, W]: Size, x: number, y: number, z: number): boolean {
  const a = x / L, b = y / H, c = z / W, some = 1 - 1e-9;
  if (kind === 'slope') return a + b < some; if (kind === 'out') return Math.max(a, c) + b < some; if (kind === 'in') return Math.min(a, c) + b < some;
  if (kind === 'curve') return a * a + b * b < some; if (kind === 'dome') return a * a + b * b + c * c < some;
  if (kind === 'round' || kind === 'cone') { const near = (v: number, s: number) => Math.max(0, v - s / 2, s / 2 - v - 1); return Math.hypot(near(y, H), near(z, W)) < (H / 2) * (kind === 'cone' ? taper(a) : 1) - 1e-9; }
  return true;
}

const models = new Map<string, Model>();
export function model(kind: Kind, size: Size): Model {
  const k = `${kind}${size}`, was = models.get(k); if (was) return was;
  const { skin, solids } = skins(kind, size), cells: V3[] = []; let volume = 0, c: V3 = [0, 0, 0];
  for (let x = 0; x < size[0]; x++) for (let y = 0; y < size[1]; y++) for (let z = 0; z < size[2]; z++) if (reaches(kind, size, x, y, z)) cells.push([x, y, z]);
  for (const { at } of skin.faces) for (let i = 2; i < at.length; i++) { const v = dot(at[0], cross(at[i - 1], at[i])) / 6; volume += v; c = add(c, mul(add(at[0], add(at[i - 1], at[i])), v / 4)); }
  const m: Model = { size, skin, solids, volume, centre: mul(c, 1 / volume), cells, has: new Set(cells.map(key)), air: new Map() };
  if (models.size > 4000) models.clear(); models.set(k, m); return m;
}

/** Where a line goes into a convex piece and out of it, and through which face it goes in. */
export function through(s: Solid, o: V3, d: V3): { t0: number; t1: number; face: Side } | null {
  let t0 = -Infinity, t1 = Infinity, face: Side | null = null;
  for (const f of s.faces) { const a = dot(f.n, d), b = f.d - dot(f.n, o); if (Math.abs(a) < 1e-9) { if (b < 0) return null; continue; } const t = b / a; if (a < 0) { if (t > t0) { t0 = t; face = f; } } else if (t < t1) t1 = t; }
  return face && t0 < t1 - 1e-9 ? { t0, t1, face } : null;
}

// ---- wind -------------------------------------------------------------------------------------------
/** Lines through every stud, each way. */
const FINE = 6;
/** What a face pushes back, by how squarely it stands in the wind. Head on it is as bad as any flat part, at forty-five degrees as good as the small slope has always been, and shallower is better still. Round things let the air follow them. */
const nose = (s: number, ease: number) => 0.06 + 0.69 * s ** 4.6 * ease, tail = (s: number, ease: number) => 0.03 + 0.32 * s ** 5.4 * ease;
export function meets(kind: Kind, m: Model): Map<string, Meets> {
  if (m.air.size) return m.air; const ease = kind === 'round' || kind === 'cone' ? 0.8 : 0.4, seen = new Map<string, { full: V3; sum: number[] }>();
  const of = (c: V3) => { const k = key(c); let s = seen.get(k); if (!s) seen.set(k, s = { full: [0, 0, 0], sum: Array(18).fill(0) }); return s; };
  for (let a = 0; a < 3; a++) {
    const u = (a + 1) % 3, v = (a + 2) % 3, long = m.size[a], d: V3 = [0, 0, 0]; d[a] = 1;
    for (let i = 0; i < m.size[u] * FINE; i++) for (let j = 0; j < m.size[v] * FINE; j++) {
      const o: V3 = [0, 0, 0]; o[u] = (i + 0.5) / FINE; o[v] = (j + 0.5) / FINE; const cell: V3 = [Math.floor(o[0]), Math.floor(o[1]), Math.floor(o[2])]; let lo = Infinity, hi = -Infinity, f0: Side | null = null, f1: Side | null = null; const full = new Set<number>();
      for (const s of m.solids) {
        const on = through(s, o, d), back = on && through(s, o, mul(d, -1)); if (!on || !back) continue;
        if (on.t0 < lo) { lo = on.t0; f0 = on.face; } if (on.t1 > hi) { hi = on.t1; f1 = back.face; }
        for (let x = Math.max(0, Math.floor(on.t0 + 1e-6)); x < Math.min(long, on.t1 - 1e-6); x++) full.add(x);
      }
      for (const x of full) { cell[a] = x; of(cell).full[a] += 1 / FINE ** 2; }
      // `sum` holds, for every axis and side, how many lines come in there, and what they push and pull
      for (const [t, f, side] of [[lo, f0, 0], [hi, f1, 1]] as const) if (f) { cell[a] = Math.min(long - 1, Math.max(0, Math.floor(t + (side ? -1e-6 : 1e-6)))); const { sum } = of(cell), q = (a * 2 + side) * 3, s = Math.abs(f.n[a]), e = f.soft ? ease : 1; sum[q]++; sum[q + 1] += nose(s, e); sum[q + 2] += tail(s, e); }
    }
  }
  for (const c of m.cells) {
    const s = seen.get(key(c)), get = (what: number, side: number) => [0, 1, 2].map(a => { const q = (a * 2 + side) * 3; return s?.sum[q] ? s.sum[q + what] / s.sum[q] : what === 1 ? 0.75 : 0.35; }) as V3;
    m.air.set(key(c), { fill: s?.full ?? [0, 0, 0], nose: [get(1, 0), get(1, 1)], tail: [get(2, 0), get(2, 1)] });
  }
  return m.air;
}

// ---- which way round ---------------------------------------------------------------------------------
/** All that matters about the way a shape stands, apart from its size. `X`, `Y` and `Z` are where its own axes point. */
export function stance(kind: Kind, X: V3, Y: V3, Z: V3): string {
  if (kind === 'box') return `x${axisOf(X)}y${axisOf(Y)}`; if (kind === 'round') return `x${axisOf(X)}`; if (kind === 'cone') return `x${key(X)}`; if (kind === 'sheet') return `x${axisOf(X)}y${key(Y)}`;
  return kind === 'slope' || kind === 'curve' ? `x${key(X)}y${key(Y)}` : `y${key(Y)}s${[key(X), key(Z)].sort().join('s')}`; // a corner runs down both ways alike
}
/** The same shape in the mirror swaps its length and width. */
export const handed = (kind: Kind) => kind === 'out' || kind === 'in' || kind === 'dome';

// ---- the parts ------------------------------------------------------------------------------------------
const GLASS = { label: 'Made of', names: ['Painted', 'Glass'], initial: 0 };
const piece = (id: string, name: string, shape: Shape, n: number, mass: number, desc: string, more: Partial<PartDef> = {}): PartDef =>
  ({ id, name, cat: 'body', layer: 'solid', mass, cells: [[0, 0, 0]], stretch: { min: 1, max: 15, initial: n }, shape, shafts: [], paint: true, desc, ...more });
const big = { high: 8, wide: 15 };
/** `mass` is for a full stud: a slope weighs half as much as the block it was cut from. Sheets count by the stud they cover. */
export const BODY: PartDef[] = [
  piece('slope', 'Slope', { kind: 'slope', ...big, size: [2, 3] }, 3, 0.25, 'For noses, tails, bonnets and roofs, as long, high and wide as you like. The longer and flatter it is, the easier the air slips past. Drag to size it.', { tune: GLASS }),
  piece('slopeout', 'Outer corner', { kind: 'out', ...big, size: [2, 3] }, 3, 0.25, 'Runs down on two sides. Click the side of a slope and it carries on round the corner, at the same height and slant.', { tune: GLASS }),
  piece('slopein', 'Inner corner', { kind: 'in', ...big, size: [2, 3] }, 3, 0.25, 'Where two slopes meet in a valley, as on a roof with a wing. Click the side of a slope and it takes its height and slant.', { tune: GLASS }),
  piece('curve', 'Curve', { kind: 'curve', ...big, size: [2, 3] }, 2, 0.25, 'A quarter round, for mudguards, bonnets and round noses. Where there is little room, the air likes it better than a slope. Two back to back make a hoop.', { tune: GLASS }),
  piece('dome', 'Round corner', { kind: 'dome', ...big, size: [2, 2] }, 2, 0.25, 'The corner that goes with a curve: click the side of a curve and it fits. Four of them make a dome, eight a ball.', { tune: GLASS }),
  piece('block', 'Block', { kind: 'box', ...big, size: [2, 3], holes: true }, 3, 0.25, 'A closed box in any size, light because it is hollow, and it floats. One big one is stiffer than many small ones. Axles can go through it. Drag to size it.', { tune: GLASS }),
  piece('plate', 'Plate', { kind: 'sheet', high: 1, wide: 15, size: [1, 3], holes: true }, 3, 0.2, 'A thin smooth sheet in any size. It lies flat against whatever you click: a floor, a side or a roof. Axles can go straight through it.'),
  piece('window', 'Window', { kind: 'sheet', high: 1, wide: 15, size: [1, 3] }, 3, 0.2, 'Glass in a painted frame, flat against whatever you click. For a slanting windscreen or a round canopy, click a slope or a curve and make it Glass.'),
  piece('tube', 'Tube', { kind: 'round', high: 5, wide: 5, size: [2, 2] }, 4, 0.25, 'A long round body, from thin pipe to tank or fuselage. Put curves or round corners at its ends to close it.'),
];
/** Pieces that can stand in for each other in the same place. */
const KIN = [['slope', 'curve', 'block'], ['slopeout', 'dome', 'slopein'], ['plate', 'window']];
export const kinOf = (id: string): string[] => KIN.find(l => l.includes(id)) ?? [];
