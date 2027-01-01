import type { Meets, Model, Shape, Size } from './blocks.ts';
import { handed, meets, model, stance, through } from './blocks.ts';
import type { Build, PartSpec } from './build.ts';
import { defOf, spec } from './build.ts';
import type { V3 } from './math.ts';
import { ROTS, add, apply, axisOf, clamp, cross, dot, eq, key, mul, signOf, sub } from './math.ts';
import { PARTS } from './parts.ts';
import type { Hit, Ray, Tool } from './placement.ts';

/** Body pieces on the bench: how big they are, where they go, what they weigh and how they float. Their shapes are in blocks.ts. */
export const shapeOf = (p: { id: string }): Shape | undefined => PARTS[p.id]?.shape;
export const sizeOf = (p: Pick<PartSpec, 'n' | 'high' | 'wide'>): Size => [p.n, p.high ?? 1, p.wide ?? 1];
export const modelOf = (p: PartSpec): Model => model(shapeOf(p)!.kind, sizeOf(p));
/** The most studs it can be, along its own axes. */
const most = (id: string): Size => { const d = PARTS[id]; return [d.stretch!.max, d.shape!.high, d.shape!.wide]; };
/** A size this part can have. A tube is as high as it is wide. */
export function fitted(id: string, s: Size): Size { const m = most(id), o = s.map((x, i) => clamp(Math.round(x), 1, m[i])) as Size; const { only } = PARTS[id].shape!; if (only) o[2] = only.reduce((a, b) => (Math.abs(b - s[2]) < Math.abs(a - s[2]) ? b : a)); if (turned(id)) o[1] = o[2]; return o; }
/** Round all the way about its length. */
const turned = (id: string) => ['round', 'cone'].includes(PARTS[id].shape!.kind);
const sized = <T extends PartSpec>(p: T, [n, high, wide]: Size): T => ({ ...p, n, high, wide });

// ---- what the rest of the game asks ------------------------------------------------------------------------
/** How many times its catalogue weight a part weighs: by the stud for beams, by what it holds for a body piece. */
export const bulk = (p: PartSpec): number => { const d = defOf(p); return d.shape ? (d.shape.kind === 'sheet' ? p.n * (p.wide ?? 1) : modelOf(p).volume) : d.stretch ? p.n : 1; };
/** A point of the shape, given from its low corner, as the bench counts: middles of studs at whole numbers. */
export const place = (p: PartSpec, v: V3): V3 => add(p.pos, apply(ROTS[p.rot], [v[0] - 0.5, v[1] - 0.5, v[2] - 0.5]));
export const middleOf = (p: PartSpec): V3 => place(p, modelOf(p).centre);
/** Lowest and highest stud of the box that it fits in. */
export function span(p: PartSpec): { lo: V3; hi: V3 } { const s = sizeOf(p), far = add(p.pos, apply(ROTS[p.rot], [s[0] - 1, s[1] - 1, s[2] - 1])); return { lo: p.pos.map((x, i) => Math.min(x, far[i])) as V3, hi: p.pos.map((x, i) => Math.max(x, far[i])) as V3 }; }
/** The same piece with its box starting here. */
const seated = <T extends PartSpec>(p: T, lo: V3): T => ({ ...p, pos: add(p.pos, sub(lo, span(p).lo)) });
/** Everything about where and how it stands. Two that share this look the same. */
export function form(p: PartSpec): string { const R = ROTS[p.rot], { lo, hi } = span(p); return `${key(lo)}|${key(hi)}|${stance(shapeOf(p)!.kind, R[0], R[1], R[2])}${defOf(p).faces ? key(R[0]) : ''}`; }
/** On the other side of the machine, across the middle. `rot` is the way round that looks mirrored. */
export function mirroredBody(p: PartSpec, rot: number): PartSpec {
  const { lo, hi } = span(p), s = sizeOf(p); return seated(sized({ ...p, rot }, handed(shapeOf(p)!.kind) ? [s[2], s[1], s[0]] : s), [lo[0], lo[1], -hi[2] + 0]);
}
/** Can an axle along this axis run through it? Straight through a sheet, any way through a block. */
export const lets = (p: PartSpec, axis: number): boolean => { const s = shapeOf(p); return !!s?.holes && (s.kind !== 'sheet' || axisOf(ROTS[p.rot][1]) === axis); };
/** Bigger or smaller by `by` studs along its own axis `dim`, at one end; or why not. */
export function grown(p: PartSpec, dim: number, by: number, end: 1 | -1): PartSpec | string {
  const s = sizeOf(p), to = [...s] as Size, { only } = shapeOf(p)!; if (dim && only) { const w = only[only.indexOf(s[2]) + by]; if (!w) return by > 0 ? `${only.at(-1)} is the most there is` : 'It cannot be any smaller'; const e = (s[2] - w) / 2; return { ...sized(p, [s[0], w, w]), pos: add(p.pos, add(mul(ROTS[p.rot][1], e), mul(ROTS[p.rot][2], e))) }; }
  to[dim] += by; const round = shapeOf(p)!.kind === 'round'; if (round && dim) to[1] = to[2] = to[dim]; const m = most(p.id);
  if (to[dim] < 1) return 'It cannot be any smaller'; if (to[dim] > m[dim]) return `${m[dim]} is the most there is`;
  return end > 0 ? sized(p, to) : { ...sized(p, to), pos: add(p.pos, mul(ROTS[p.rot][dim], -by)) };
}
/** Which of its three sizes can be changed, and what they are called. */
export function dims(id: string): { dim: 0 | 1 | 2; name: string; less: string; more: string; keys: string; min: number; max: number }[] {
  const s = PARTS[id].shape!, m = most(id), long = { dim: 0 as const, name: 'Length', less: 'Shorter', more: 'Longer', keys: '', min: 1, max: m[0] }, thick = turned(id), wide = { dim: 2 as const, name: thick ? 'Thickness' : 'Width', less: thick ? 'Thinner' : 'Narrower', more: thick ? 'Thicker' : 'Wider', keys: 'Shift ', min: s.only?.[0] ?? 1, max: m[2] };
  return [long, ...(s.only?.length === 1 ? [] : [wide]), ...(s.kind === 'sheet' || thick ? [] : [{ dim: 1 as const, name: 'Height', less: 'Lower', more: 'Higher', keys: 'Alt ', min: 1, max: m[1] }])];
}
/** Its size in words, for any part that stretches. */
export function sizeText(p: PartSpec): string { const s = shapeOf(p); if (!s) return `${p.n} long`; const [n, high, wide] = sizeOf(p); return turned(p.id) ? `${n} long${s.only?.length === 1 ? '' : `, ${wide} thick`}` : `${n} long, ${wide} wide${s.kind === 'sheet' ? '' : `, ${high} high`}`; }

/** How the wind meets each of its studs, with the axes of the bench. */
export function windOn(p: PartSpec): { c: V3; fill: V3; nose: [V3, V3]; tail: [V3, V3] }[] {
  const m = modelOf(p), R = ROTS[p.rot], all = meets(shapeOf(p)!.kind, m), to = [0, 1, 2].map(i => axisOf(R[i])), flip = [0, 1, 2].map(i => signOf(R[i]) < 0);
  const turn = (v: V3): V3 => { const o: V3 = [0, 0, 0]; for (let i = 0; i < 3; i++) o[to[i]] = v[i]; return o; }, both = ([a, b]: Meets['nose']): [V3, V3] => [turn(a.map((x, i) => (flip[i] ? b[i] : x)) as V3), turn(b.map((x, i) => (flip[i] ? a[i] : x)) as V3)];
  return m.cells.map(c => { const a = all.get(key(c))!; return { c: add(p.pos, apply(R, c)), fill: turn(a.fill), nose: both(a.nose), tail: both(a.tail) }; });
}
/** How water carries it: a closed box holds air, a sheet is light like a panel. Large pieces are held up at four places, so a wide hull does not roll over. */
export function floats(p: PartSpec): { at: V3; lift: number; half: number; area: number }[] {
  const sheet = shapeOf(p)!.kind === 'sheet', { lo, hi } = span(p), mid = middleOf(p), lift = bulk(p) * (sheet ? 0.95 : 1.5), half = Math.max(0.5, (hi[1] - lo[1] + 1) / 2), wide = (i: number) => (hi[i] - lo[i] + 1) / 4, x = wide(0) > 0.5 ? [-wide(0), wide(0)] : [0], z = wide(2) > 0.5 ? [-wide(2), wide(2)] : [0], k = x.length * z.length;
  return x.flatMap(a => z.map(c => ({ at: [mid[0] + a, mid[1] + 0.5, mid[2] + c] as V3, lift: lift / k, half, area: Math.min(3, (hi[0] - lo[0] + 1) * (hi[2] - lo[2] + 1) * 0.4) / k })));
}
/** Convex pieces for the physics, with their corners as the machine counts them, each with its share of the weight. A hair smaller than they look, so that neighbours on a turntable do not scrape. */
export function solidsOf(p: PartSpec): { points: V3[]; share: number }[] {
  const m = modelOf(p), s = m.size, slim = (x: number, i: number) => (x - s[i] / 2) * (1 - 0.08 / s[i]) + s[i] / 2;
  return m.solids.map(q => ({ points: q.points.map(v => add(place(p, v.map(slim) as V3), [0, 0.5, 0])), share: 1 / m.solids.length }));
}

// ---- pointing at it ----------------------------------------------------------------------------------------
/** Where a ray meets the piece itself, not the studs it takes up. The stud and the side are those on which a neighbour would go. */
export function strike(p: PartSpec, ray: Ray): { t: number; cell: V3; normal: V3 } | null {
  const R = ROTS[p.rot], m = modelOf(p), back = (v: V3): V3 => [dot(v, R[0]), dot(v, R[1]), dot(v, R[2])], o = add(back(sub(ray.o, p.pos)), [0.5, 0.5, 0.5]), d = back(ray.d); let best: ReturnType<typeof through> = null;
  for (const s of m.solids) { const h = through(s, o, d); if (h && h.t0 > 0 && (!best || h.t0 < best.t0)) best = h; } if (!best) return null;
  const n = best.face.n, x = add(add(o, mul(d, best.t0)), mul(n, -1e-4)), c = x.map((v, i) => clamp(Math.floor(v), 0, m.size[i] - 1)) as V3, a = [1, 0, 2].reduce((b, i) => (Math.abs(n[i]) > Math.abs(n[b]) + 1e-6 ? i : b), 1), step: V3 = [0, 0, 0]; step[a] = Math.sign(n[a]);
  while (m.has.has(key(add(c, step)))) c[a] += step[a]; return { t: best.t0, cell: add(p.pos, apply(R, c)), normal: apply(R, step) };
}

// ---- where a new one goes --------------------------------------------------------------------------------
const FORE: V3 = [1, 0, 0], UP: V3 = [0, 1, 0], ACROSS: V3 = [0, 0, 1];
const facing = (x: V3, y: V3) => ROTS.findIndex(r => eq(r[0], x) && eq(r[1], y));
/** The slanting outline that a piece shows on this side, for a slope or a corner to carry on: which way it runs down, how far, and how high it starts. */
function outline(p: PartSpec, side: V3): { down: V3; run: number; up: V3; high: number } | null {
  const [X, Y, Z] = ROTS[p.rot], [n, high, wide] = sizeOf(p), { kind } = shapeOf(p)!, is = (v: V3, s = 1) => eq(mul(side, s).map(x => x + 0) as V3, v), alongX = { down: X, run: n, up: Y, high }, alongZ = { down: Z, run: wide, up: Y, high };
  if (kind === 'slope' || kind === 'curve') return is(Z) || is(Z, -1) ? alongX : null;
  if (kind === 'out' || kind === 'dome') return is(X, -1) ? alongZ : is(Z, -1) ? alongX : null;
  if (kind === 'in') return is(X) ? alongZ : is(Z) ? alongX : null; return null;
}
/** The size of what is in hand. */
export const inHand = (tool: Tool): Size => { const s = PARTS[tool.id].shape!; return fitted(tool.id, [tool.n, tool.high ?? s.size[0], tool.wide ?? s.size[1]]); };
/** Keep the size of this piece for the next one. */
export function keepSize(tool: Tool, p: PartSpec) { [tool.n, tool.high, tool.wide] = sizeOf(p); }

/**
 * Where a body piece goes. Beside a slope or a corner it carries on the same slant, and on the side of any other body piece it
 * takes the size of that side, until the player gives it a size. A slope runs down away from what it is put against, a sheet lies flat
 * on it, and what is as long as its neighbour lines up with it.
 */
export function proposeBody(build: Build, tool: Tool, hit: Hit, own: number | null): PartSpec {
  const def = PARTS[tool.id], { kind } = def.shape!, side = hit.normal, on = hit.part, by = on && shapeOf(on) ? on : null, out = add(hit.cell, side), level = side[1] === 0; let size = inHand(tool), rot = own ?? 0;
  const make = (): PartSpec => sized(spec(tool.id, out, rot, { color: tool.color, ...(tool.tune && def.tune ? { tune: tool.tune } : {}) }), size);
  if (on && defOf(on).layer === 'axle' && def.shape!.holes) { // threaded onto an axle, round the stud that was clicked
    const a = axisOf(ROTS[on.rot][0]); if (own === null && kind === 'sheet') { const up: V3 = [0, 0, 0]; up[a] = 1; rot = facing(a === 0 ? ACROSS : FORE, up); }
    const p = make(); if (lets(p, a)) return seated(p, hit.cell.map((x, i) => (i === a ? x : x - ((span(p).hi[i] - span(p).lo[i]) >> 1))) as V3);
  }
  const line = own === null && by && kind !== 'box' && kind !== 'sheet' && kind !== 'round' ? outline(by, side) : null;
  if (line) {
    const { down, run, up, high } = line; let to: Size;
    if (kind === 'slope' || kind === 'curve') { rot = facing(down, up); to = [run, high, size[2]]; }
    else { // a corner: one way down is that of its neighbour, the other goes on from it, or comes back to it
      const other = (kind === 'in' ? mul(side, -1) : side).map(x => x + 0) as V3, first = eq(cross(down, up), other); rot = first ? facing(down, up) : facing(other, up); to = [run, high, run];
    }
    if (!tool.sized) size = to;
  } else if (own === null) {
    if (kind === 'sheet') rot = facing(level ? (axisOf(side) === 2 ? FORE : ACROSS) : FORE, side);
    else if (kind === 'round') rot = facing(FORE, UP);
    else if (kind !== 'box') rot = level ? facing(side, UP) : facing(FORE, side);
    if (by && level && !tool.sized && kind !== 'round') { // as wide and high as the side it is put on
      const s = span(by), R = ROTS[rot]; size = fitted(tool.id, size.map((x, i) => (axisOf(R[i]) === axisOf(side) ? x : s.hi[axisOf(R[i])] - s.lo[axisOf(R[i])] + 1)) as Size);
    }
  }
  size = fitted(tool.id, size); const p = make(), s = span(p), a = axisOf(side), near = by && span(by), upside = ROTS[rot][1][1] < 0 && level;
  return seated(p, [0, 1, 2].map(i => {
    const long = s.hi[i] - s.lo[i]; if (i === a) return side[i] > 0 ? out[i] : out[i] - long; if (near && near.hi[i] - near.lo[i] === long) return near.lo[i];
    return i === 1 ? (upside ? out[1] - long : out[1]) : out[i] - (long >> 1);
  }) as V3);
}
/** Drawn out over the side it was put on, from the stud where the drag began to the one under the mouse. */
export function drawnOut(from: PartSpec, anchor: V3, side: V3, ray: Ray): PartSpec {
  const a = axisOf(side), R = ROTS[from.rot], s = span(from), t = Math.abs(ray.d[a]) < 1e-3 ? -1 : (anchor[a] - side[a] * 0.5 - ray.o[a]) / ray.d[a]; if (t <= 0) return from;
  const at = add(ray.o, mul(ray.d, t)), round = turned(from.id), size = [...sizeOf(from)] as Size, lo: V3 = [...s.lo];
  for (let dim = 0; dim < 3; dim++) {
    const i = axisOf(R[dim]); if (i === a || round && dim) continue; const far = Math.round(at[i]) - anchor[i], long = clamp(Math.abs(far) + 1, 1, most(from.id)[dim]); size[dim] = long; lo[i] = far < 0 ? anchor[i] - long + 1 : anchor[i];
  }
  return seated(sized(from, size), lo);
}
