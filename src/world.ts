import type { V3 } from './math.ts';
import { lerp, smooth } from './math.ts';
import { BORDER, BOUNDS } from './benchsize.ts';

/** The meadow. Pure data, shared by physics, rendering and tests. */
export const SIZE = 300, CELLS = 120, STEP = SIZE / CELLS, /** the side of one square of solid ground out in the wide land */ TILE = 75;
export const DECK = { hx: BOUNDS.x + BORDER, hz: BOUNDS.z + BORDER, ground: -0.8 };
/** The way down from the deck: as wide as the widest machine that fits on the grid, with its wheels. */
export const RAMP = { long: 8, drop: 0.35, half: BOUNDS.z + 2.5 };
/** Where the ramp meets the grass. */
export const FOOT = DECK.hx + RAMP.long;
/** How far off the deck and its ramp, taken as one: zero on them. */
export const benchGap = (x: number, z: number) => Math.hypot(Math.max(-DECK.hx - x, x - FOOT, 0), Math.max(Math.abs(z) - DECK.hz, 0));
export const POND = { x: 8, z: 47, r: 15, level: -1.5 };

export function rng(seed: number) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const hash = (x: number, z: number) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
/** The same numbers again for whoever asks: a sine costs more than looking it up. */
const SEEN = 64, seen = new Float64Array(4 * SEEN * SEEN).fill(-1);
function corner(x: number, z: number) {
  if (x < -SEEN || x >= SEEN || z < -SEEN || z >= SEEN) return hash(x, z); const k = (x + SEEN) * 2 * SEEN + z + SEEN, old = seen[k]; return old < 0 ? (seen[k] = hash(x, z)) : old;
}
function noise(x: number, z: number) {
  const ix = Math.floor(x), iz = Math.floor(z), u = smooth(0, 1, x - ix), v = smooth(0, 1, z - iz);
  return lerp(lerp(corner(ix, iz), corner(ix + 1, iz), u), lerp(corner(ix, iz + 1), corner(ix + 1, iz + 1), u), v) * 2 - 1;
}

const LOOP: [number, number][] = [[28, 0], [52, -6], [78, -34], [74, -78], [24, -98], [-34, -88], [-80, -56], [-96, 0], [-76, 50], [-32, 80], [28, 82], [66, 58], [64, 24], [44, 8]];
/** Closed Catmull-Rom loop, sampled. */
export const ROAD: [number, number][] = [];
for (let i = 0; i < LOOP.length; i++) {
  const p = [-1, 0, 1, 2].map(k => LOOP[(i + k + LOOP.length) % LOOP.length]);
  for (let s = 0; s < 24; s++) {
    const t = s / 24, f = (a: number) => 0.5 * (2 * p[1][a] + (p[2][a] - p[0][a]) * t + (2 * p[0][a] - 5 * p[1][a] + 4 * p[2][a] - p[3][a]) * t * t + (3 * p[1][a] - p[0][a] - 3 * p[2][a] + p[3][a]) * t ** 3);
    ROAD.push([f(0), f(1)]);
  }
}
/** Level ground for things that would otherwise roll away: skittles and ball, crates, the stone steps. */
const PADS = [{ x: -54, z: 22, r: 13 }, { x: 79.5, z: 34, r: 7 }, { x: 43, z: -34, r: 9 },
  // where errands start and end
  { x: 51, z: 28, r: 4 }, { x: 56, z: -24, r: 4 }, { x: -46, z: -4, r: 5 }, { x: -14, z: 32, r: 4 }, { x: 30, z: 57, r: 7 }];
/** How high each of them lies. */
let level: number[] | null = null;
/** The lie of the meadow without its lane. It goes on past the edge, where the wider land takes over from it. */
export function hills(x: number, z: number) {
  let h = rolling(x, z); level ??= PADS.map(p => rolling(p.x, p.z));
  for (let i = 0; i < PADS.length; i++) { const p = PADS[i]; h = lerp(level[i], h, smooth(p.r, p.r * 1.7, Math.hypot(x - p.x, z - p.z))); }
  return h;
}
function rolling(x: number, z: number) {
  const r = Math.hypot(x, z);
  let h = noise(x / 34 + 3, z / 34) * 4.2 + noise(x / 13, z / 13 + 9) * 0.9;
  h += 15 * Math.exp(-((x + 4) ** 2 + (z + 52) ** 2) / 640);
  h = lerp(DECK.ground, h, smooth(24, 58, r));
  const p = Math.hypot(x - POND.x, z - POND.z);
  h = lerp(-3, h, smooth(POND.r * 0.45, POND.r * 1.55, p));
  return h;
}
const roadH = ROAD.map(([x, z]) => hills(x, z)).map((_, i, a) => { let s = 0; for (let k = -14; k <= 14; k++) s += a[(i + k + a.length) % a.length]; return s / 29; });

/** Half of what every road and bridge of the wide land leaves clear, so that a machine fifteen studs wide has room to steer; and half the width of the dirt itself. */
export const CLEAR = 12, ROAD_HALF = 10.5;
/** A bend that joins the two legs of the lane, so laps need not squeeze round the foot of the ramp. Only painted: the ground there is level enough. */
export const LINK: [number, number][] = Array.from({ length: 28 }, (_, i) => [51 + 0.038 * (13.5 - i) ** 2, 17 - i]);
export const linkAt = (x: number, z: number) => Math.min(...LINK.map(p => Math.hypot(p[0] - x, p[1] - z)));
export function roadAt(x: number, z: number) {
  let best = 1e9, bi = 0;
  for (let i = 0; i < ROAD.length; i++) { const d = (ROAD[i][0] - x) ** 2 + (ROAD[i][1] - z) ** 2; if (d < best) { best = d; bi = i; } }
  return { d: Math.sqrt(best), h: roadH[bi] };
}
/** Four tracks out of the meadow, the first straight ahead from the bench, from the lane to where the roads of the wider land begin. The same for every world. */
export const EXITS: { pts: [number, number][]; h: number[]; /** half as wide as the lane where they leave it, and soon as wide as the roads */ half: number[] }[] = ([[[52, -4], [72, 0], [98, 0], [124, 0], [150, 0], [190, 0]], [[20, -98], [22, -112], [26, -130], [32, -150], [40, -186]], [[-90, -36], [-106, -38], [-126, -42], [-150, -46], [-186, -52]], [[0, 85], [2, 100], [4, 122], [2, 150], [-6, 186]]] as [number, number][][]).map(line => {
  const pts: [number, number][] = []; for (let i = 0; i < line.length - 1; i++) for (let k = 0; k < 8; k++) { const t = k / 8; pts.push([lerp(line[i][0], line[i + 1][0], t), lerp(line[i][1], line[i + 1][1], t)]); } pts.push(line.at(-1)!);
  const raw = pts.map(p => hills(...p)), from = roadAt(...pts[0]).h; return { pts, half: raw.map((_, i) => lerp(4, ROAD_HALF, smooth(0, 9, i))), h: raw.map((_, i) => { let s = 0; for (let k = -7; k <= 7; k++) s += raw[Math.min(raw.length - 1, Math.max(0, i + k))]; return lerp(from, s / 15, smooth(0, 9, i)); }) };
});
/** The same as numbers for each piece: where it starts, which way it goes and the square of its length; and the box round all of it. */
const LEGS = EXITS.map(({ pts }) => { const s = new Float64Array((pts.length - 1) * 5), xs = pts.map(p => p[0]), zs = pts.map(p => p[1]); for (let i = 0; i < pts.length - 1; i++) { const [a, b] = pts[i], u = pts[i + 1][0] - a, w = pts[i + 1][1] - b; s.set([a, b, u, w, u * u + w * w], i * 5); } return { s, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }; });
/** The nearest of those tracks: how far off, and how high it runs and how wide it is there. */
export function exitAt(x: number, z: number) {
  let best = 1e9, h = 0, half = 4; for (let n = 0; n < LEGS.length; n++) {
    const { s, x0, x1, z0, z1 } = LEGS[n], dx = x < x0 ? x0 - x : x > x1 ? x - x1 : 0, dz = z < z0 ? z0 - z : z > z1 ? z - z1 : 0; if ((dx * dx + dz * dz) * 0.999 > best) continue; // none of it can be nearer
    for (let o = 0, i = 0; o < s.length; o += 5, i++) {
      const a = s[o], b = s[o + 1], u = s[o + 2], w = s[o + 3], t = Math.max(0, Math.min(1, ((x - a) * u + (z - b) * w) / s[o + 4])), p = a + u * t - x, q = b + w * t - z, d = p * p + q * q; if (d < best) { const e = EXITS[n]; best = d; h = lerp(e.h[i], e.h[i + 1], t); half = lerp(e.half[i], e.half[i + 1], t); } } }
  return { d: Math.sqrt(best), h, half };
}
const grid = new Float32Array((CELLS + 1) ** 2);
export const roadDist = new Float32Array((CELLS + 1) ** 2);
for (let j = 0; j <= CELLS; j++) for (let i = 0; i <= CELLS; i++) {
  const x = j * STEP - SIZE / 2, z = i * STEP - SIZE / 2, k = j * (CELLS + 1) + i, r = roadAt(x, z);
  roadDist[k] = r.d;
  grid[k] = lerp(r.h, hills(x, z), smooth(4.5, 15, r.d));
  const e = exitAt(x, z), bank = lerp(12, 9 + Math.min(Math.abs(grid[k] - e.h) * 1.8, 52), smooth(105, 145, Math.max(Math.abs(x), Math.abs(z)))); // towards the edge the banks grow like those of the roads outside
  if (e.d < CLEAR + 1 + bank) grid[k] = lerp(e.h, grid[k], Math.max(smooth(CLEAR + 1, CLEAR + 1 + bank, e.d), 1 - smooth(4, 12, r.d)));
}
/** The ground under the bench and close round it: a little below the deck, but it comes up to meet the ramp, so that a long stiff machine has hardly an edge to bend over. Further out than `SLOPE` nothing of the meadow knows how big the bench is. */
const SLOPE = 10, /** up the hill behind it and where the ramp comes down there is room for a gentler one */ GENTLE = 9, AHEAD = 14;
for (let j = 0; j <= CELLS; j++) for (let i = 0; i <= CELLS; i++) {
  const x = j * STEP - SIZE / 2, z = i * STEP - SIZE / 2, gap = benchGap(x, z), far = SLOPE + GENTLE * smooth(0, -DECK.hz, z) * (1 - smooth(0, DECK.hx, x)) + AHEAD * smooth(FOOT - 6, FOOT, x) * (1 - smooth(RAMP.half - 2, RAMP.half + 8, Math.abs(z))), k = j * (CELLS + 1) + i;
  if (gap < far) grid[k] = lerp(lerp(DECK.ground, -RAMP.drop, smooth(DECK.hx, FOOT - 1, x)), grid[k], smooth(2, far, gap));
}
/** The lane comes past the foot of the ramp. Laps take the bend a little further out (LINK), so only the samples from `from` on and up to `to` keep clear of the ramp, and nothing that is driven against the clock changes. */
export const TURN = { from: 297, to: 29 };
for (let i = 0; i < ROAD.length; i++) if (i >= TURN.from || i < TURN.to) { const p = ROAD[i], off = p[0] - FOOT - 3; p[0] = FOOT + 3 + (off + Math.hypot(off, 3)) / 2; }
/** Column-major (x is the column), as the physics heightfield expects. */
export const HEIGHTS = grid;
/** Far from home everything is counted from a nearer point, so that numbers stay small and exact. Add this to get a place in the world. It is zero for thousands of studs round the meadow. */
export const frame = { x: 0, z: 0 };
/** The land beyond the meadow; see land.ts. */
let beyond: (x: number, z: number) => number = hills;
export const setBeyond = (f: (x: number, z: number) => number) => { beyond = f; };
/** Exact height of the ground mesh: each square is two triangles, split the same way in physics and rendering. */
export function groundAt(x: number, z: number) {
  if (x < -SIZE / 2 || x > SIZE / 2 || z < -SIZE / 2 || z > SIZE / 2 || frame.x || frame.z) return beyond(x + frame.x, z + frame.z);
  const u = Math.min(CELLS - 1e-3, Math.max(0, (x + SIZE / 2) / STEP)), v = Math.min(CELLS - 1e-3, Math.max(0, (z + SIZE / 2) / STEP));
  const j = Math.floor(u), i = Math.floor(v), a = u - j, b = v - i, g = (jj: number, ii: number) => grid[jj * (CELLS + 1) + ii];
  const p = g(j, i), q = g(j + 1, i), r = g(j, i + 1), s = g(j + 1, i + 1);
  return a + b < 1 ? p + a * (q - p) + b * (r - p) : s + (1 - a) * (r - s) + (1 - b) * (q - s);
}

/** The jump on the far straight: a hump of planks across the lane, from `from` to `to`, with a ramp of `long` studs at each end. */
const HUMP = { x: -95, from: 1, to: 6, long: 15, top: 0.15, half: 10 };
{ // the ground stays under it on both sides
  const { x: X, from, to, long, top, half } = HUMP, a = groundAt(X, from - long), b = groundAt(X, to + long);
  for (let j = 0; j <= CELLS; j++) for (let i = 0; i <= CELLS; i++) {
    const off = Math.abs(j * STEP - SIZE / 2 - X) - half - 1, z = i * STEP - SIZE / 2; if (off > 12 || z < from - long - 1 || z > to + long + 1) continue;
    const over = z < from ? lerp(a, top, Math.max(0, (z - from + long) / long)) : z > to ? lerp(top, b, Math.min(1, (z - to) / long)) : top, k = j * (CELLS + 1) + i; grid[k] = Math.min(grid[k], over + Math.max(0, off) * 0.7);
  }
}
/** Lantern posts on alternating sides of the lane, clear of the ramp. */
export const LANTERNS: V3[] = [];
for (let i = 12; i < ROAD.length; i += 24) {
  const [x, z] = ROAD[i], [u, w] = ROAD[(i + 1) % ROAD.length], l = Math.hypot(u - x, w - z), side = ((i - 12) / 24) % 2 ? 10.4 : -10.4;
  const px = x + ((w - z) / l) * side, pz = z - ((u - x) / l) * side;
  if (benchGap(px, pz) > 4) LANTERNS.push([px, groundAt(px, pz), pz]);
}

export interface Prop {
  kind: 'crate' | 'plank' | 'ball' | 'pin' | 'stone' | 'trunk' | 'deck' | 'post' | 'cargo' | 'site';
  shape: 'box' | 'ball' | 'cyl';
  size: V3; // half extents; ball: [r,,]; cylinder: [r, half height,]
  pos: V3; yaw?: number; pitch?: number;
  mass?: number; // dynamic when set
  job?: number; // cargo that belongs to an errand
  gives?: ['post' | 'hedge', number]; // breaks when hit hard; which of its kind it is
}
export const PROPS: Prop[] = [];
export const TREES: { x: number; y: number; z: number; s: number; kind: number }[] = [];
/** How big a tree of the meadow is drawn, as a part of one ten studs high. */
export const treeSize = (t: { s: number; kind: number }) => t.s * (t.kind ? 1.55 : 1.3);

const slopeLen = Math.hypot(RAMP.long, RAMP.drop);
PROPS.push({ kind: 'deck', shape: 'box', size: [DECK.hx, 0.5, DECK.hz], pos: [0, -0.5, 0] });
PROPS.push({ kind: 'plank', shape: 'box', size: [slopeLen / 2, 0.15, RAMP.half], pos: [DECK.hx + RAMP.long / 2 - 0.05, -0.155 - RAMP.drop / 2, 0], pitch: -Math.atan2(RAMP.drop, RAMP.long) });

const box = (kind: Prop['kind'], x: number, z: number, size: V3, lift = 0, o: Partial<Prop> = {}) =>
  PROPS.push({ kind, shape: 'box', size, pos: [x, groundAt(x, z) + size[1] + lift, z], ...o });

// A hump on the far straight that slow cars roll over and fast ones fly off, a crate tower to plough through, a stone stairway, skittles and a big ball.
{
  const { x, from, to, long, top, half } = HUMP, plank = (z0: number, y0: number, z1: number, y1: number) =>
    PROPS.push({ kind: 'plank', shape: 'box', size: [Math.hypot(z1 - z0, y1 - y0) / 2, 0.2, half], pos: [x, (y0 + y1) / 2 - 0.2, (z0 + z1) / 2], yaw: -Math.PI / 2, pitch: Math.atan2(y1 - y0, z1 - z0) });
  plank(from - long, groundAt(x, from - long) + 0.05, from, top); plank(from, top, to, top); plank(to, top, to + long, groundAt(x, to + long) + 0.05);
}
for (let row = 0; row < 4; row++) for (let i = 0; i < 4 - row; i++) box('crate', 70, 34 + (i - (3 - row) / 2) * 2.1, [1, 1, 1], row * 2, { mass: 2.4 });
for (let s = 0; s < 5; s++) box('stone', 38 + s * 2.4, -34, [1.2 + (s === 4 ? 2 : 0), 1.5, 4], -2.45 + s * 0.55);
for (let r = 0; r < 4; r++) for (let i = 0; i <= r; i++) {
  const x = -52 - r * 1.9, z = 22 + (i - r / 2) * 2.1;
  PROPS.push({ kind: 'pin', shape: 'cyl', size: [0.5, 1.4, 0], pos: [x, groundAt(x, z) + 1.42, z], mass: 1.4 });
}
PROPS.push({ kind: 'ball', shape: 'ball', size: [2, 0, 0], pos: [-34, groundAt(-34, 22) + 2, 22], mass: 4 });
// Goal posts for the ball
for (const s of [-1, 1]) PROPS.push({ kind: 'post', shape: 'cyl', size: [0.25, 2.6, 0], pos: [-26, groundAt(-26, -18 + s * 5) + 2.4, -18 + s * 5], gives: ['post', (s + 1) / 2] });
export const GOAL = { x: -48, z: -20, half: 5 };

const R = rng(7);
for (let tries = 0; TREES.length < 210 && tries < 4000; tries++) {
  const x = (R() - 0.5) * 270, z = (R() - 0.5) * 270, r = Math.hypot(x, z);
  if (r < 34 || roadAt(x, z).d < 9 || Math.hypot(x - POND.x, z - POND.z) < POND.r + 4) continue;
  if (PROPS.some(p => Math.hypot(p.pos[0] - x, p.pos[2] - z) < 11) || (noise(x / 26 + 50, z / 26) < -0.05 && r < 118)) continue;
  if (Math.hypot(x + 4, z + 52) < 17 || Math.hypot(x + 26, z + 18) < 10) continue;
  if (TREES.some(t => Math.hypot(t.x - x, t.z - z) < 4)) continue;
  const s = 0.8 + R() * 0.9;
  TREES.push({ x, z, y: groundAt(x, z), s, kind: R() < 0.55 ? 0 : 1 });
}

// The crate tower was planned on the lane; stand it beside, so a lap has a clear run. Done after planting so the wood stays as it was.
const TOWER = 9.5;
for (const p of PROPS) if (p.kind === 'crate') { const x = p.pos[0]; p.pos[0] += TOWER; p.pos[1] += groundAt(p.pos[0], p.pos[2]) - groundAt(x, p.pos[2]); }
for (let k = TREES.length - 1; k >= 0; k--) if (Math.hypot(TREES[k].x - 70 - TOWER, TREES[k].z - 34) < 8) TREES.splice(k, 1);
// The skittles, the ball and the goal stood where the bench is now, or right beside it. They went further out the same way, each with its own clearing.
const ALLEY = -7;
for (const p of PROPS) if (p.kind === 'pin' || p.kind === 'ball' || p.kind === 'post') {
  const [x, , z] = p.pos, [u, w] = p.kind === 'post' ? [GOAL.x + 26, GOAL.z + 18] : [p.kind === 'ball' ? -11 : ALLEY, 0]; p.pos = [x + u, p.pos[1] + groundAt(x + u, z + w) - groundAt(x, z), z + w];
  for (let k = TREES.length - 1; k >= 0; k--) if (Math.hypot(TREES[k].x - p.pos[0], TREES[k].z - p.pos[2]) < 9) TREES.splice(k, 1);
}
for (let k = TREES.length - 1; k >= 0; k--) if (benchGap(TREES[k].x, TREES[k].z) < 9) TREES.splice(k, 1);

for (let k = TREES.length - 1; k >= 0; k--) if (exitAt(TREES[k].x, TREES[k].z).d < CLEAR + 7) TREES.splice(k, 1);

/** Lost golden cogs. `up` is height over the ground. */
export const COGS: { pos: V3; hint: string }[] = ([
  [FOOT + 7, 0, 1.5, 'Just off the ramp'], [78, -36, 1.5, 'Along the lane'], [24, -98, 1.5, 'The far side of the hill'],
  [-4, -52, 1.6, 'On the summit'], [-95, 11, 5.4, 'Over the jump'], [49, -34, 4.4, 'Up the stone steps'],
  [70 + TOWER, 34, 1.5, 'Under the crates'], [-32, 80, 1.5, 'By the southern bend'], [8, 47, 2.6, 'Out in the pond'],
  [-58 + ALLEY, 22, 1.5, 'Behind the skittles'], [-4, -52, 17, 'High above the summit'], [22, 30, 16, 'Somewhere in the sky'],
] as [number, number, number, string][]).map(([x, z, up, hint]) => ({ pos: [x, groundAt(x, z) + up, z] as V3, hint }));

/** Errands: something to collect, somewhere to bring it, and a neighbour who is waiting for it. */
export interface Job {
  id: string; name: string; item: string; where: string; tip: string; thanks: string;
  look: 'basket' | 'birdhouse' | 'bench' | 'lantern' | 'millstone' | 'apples' | 'seeds'; size: V3; mass: number;
  from: V3; to: V3; // both on the surface the cargo stands on
  r: number; // how close to the middle counts
  stand: number; // height of the stump or tower it goes on, 0 for a mat on the grass
  roof?: number; // height of the beams over the spot, for things that have to come in from the side
  duck: V3; color: number; prop: number;
}
/** The market hall: a floor, a roof and a counter at each end. Half sizes; open on both long sides. */
export const HALL = { hx: 4.2, hz: 7.2, roof: 4.6 };
/** The windmill and its yard, seen from the mat the millstone goes on. Hedges with a gate at each end: an airship too weak to lift the stone could still drag it over the grass,
 *  but it stands too tall for the gates, while anything on wheels drives straight through. With enough balloons it can come in over the top. */
export const MILL = { r: 2.6, h: 8, yard: 9, front: 6.6, back: 7.5, hedge: 0.9, gate: 6, lintel: 5.7, yaw: -Math.atan2(16, 42) };
/** Hedges round the yard: middle and half sizes, along the way in and across it. */
export const HEDGES = [-1, 1].flatMap(s => { const { yard, front, back, gate, r } = MILL; return [[s * yard / 2, -front, yard / 2 + 0.5, 0.5], [s * (yard + r - 0.4) / 2, back, (yard - r + 0.4) / 2 + 0.5, 0.5], ...[-front, back].map(e => [s * yard, (e + Math.sign(e) * gate) / 2, 0.5, (Math.abs(e) - gate) / 2])]; }).flatMap(([u, w, hx, hz]) => { // in pieces no longer than a small car, so that only what is hit gives way
  const long = Math.max(hx, hz), n = Math.ceil(long / 1.5); return Array.from({ length: n }, (_, i) => { const t = ((i + 0.5) / n) * 2 - 1; return hx > hz ? [u + t * hx, w, hx / n, hz] : [u, w + t * hz, hx, hz / n]; }); }) as [number, number, number, number][];
/** From the yard's own directions to the meadow's: the gates line up with the way the stone comes. */
export const inYard = (u: number, w: number): [number, number] => { const [x, , z] = JOBS.find(j => j.look === 'millstone')!.to, c = Math.cos(MILL.yaw), s = Math.sin(MILL.yaw); return [x + c * u + s * w, z - s * u + c * w]; };
export const JOBS: Job[] = ([
  { id: 'picnic', name: 'A picnic by the lane', item: 'picnic basket', where: 'the picnic blanket', tip: 'Any small car with a magnet will do', thanks: 'Just in time for sandwiches',
    look: 'basket', size: [0.8, 0.6, 0.65], mass: 1.5, at: [51, 28], to: [82, 10], r: 3.5, stand: 0, color: 0 },
  { id: 'birdhouse', name: 'A home up high', item: 'bird house', where: 'the tall stump', tip: 'It goes on top, so bring a crane', thanks: 'The sparrows are moving in already',
    look: 'birdhouse', size: [0.7, 0.8, 0.7], mass: 1.5, at: [56, -24], to: [90, -33], r: 1.9, stand: 4.5, color: 3 },
  { id: 'bench', name: 'A seat with a view', item: 'garden bench', where: 'the knoll by the pond', tip: 'Heavy. The Steam Tractor can back up to it', thanks: 'The whole pond to look at',
    look: 'bench', size: [0.8, 0.75, 1.5], mass: 5, at: [-46, -4], to: [-30, 47], r: 3.5, stand: 0, color: 2 },
  { id: 'lantern', name: 'A light for the pond', item: 'big lantern', where: 'the top of the lighthouse', tip: 'Best brought by air', thanks: 'Look at it after dusk',
    look: 'lantern', size: [0.65, 0.85, 0.65], mass: 1.5, at: [-14, 32], to: [30, 57], r: 3.3, stand: 8, color: 1 },
  { id: 'millstone', name: 'A mill without a stone', item: 'millstone', where: 'the foot of the windmill', tip: 'Very heavy, and uphill. Four driven wheels will do it, or a tractor with weight on its nose', thanks: 'The sails are turning. Fresh bread tomorrow',
    look: 'millstone', size: [1.5, 0.32, 1.5], mass: 13, at: [-60, 46], to: [-18, 62], r: 3.5, stand: 0, color: 7 },
  { id: 'market', name: 'Apples for the market', item: 'apple box', where: 'the middle of the market hall', tip: 'The roof is low, so come in from the side', thanks: 'The market is open, and everybody came',
    look: 'apples', size: [0.75, 0.55, 0.75], mass: 2, at: [-44, 8], to: [-76, 8], r: 1.8, stand: 0, roof: HALL.roof, color: 6 },
  { id: 'seeds', name: 'Flowers for the hollow', item: 'tray of seedlings', where: 'the bare patch in the hollow', tip: 'Light, but a long run. A second motor and two 16-tooth gears go faster', thanks: 'Look at them grow',
    look: 'seeds', size: [0.8, 0.45, 0.6], mass: 1, at: [98, -13], to: [52, -57], r: 3.5, stand: 0, color: 7 },
] as (Omit<Job, 'from' | 'to' | 'duck' | 'prop'> & { at: [number, number]; to: [number, number] })[]).map(({ at, to, ...j }) => {
  const l = Math.hypot(to[0] - at[0], to[1] - at[1]), out = j.roof ? HALL.hz + 2 : j.stand ? 5 : j.r + 1.5, beside = (s: number): [number, number] => [to[0] + ((to[1] - at[1]) / l) * out * s, to[1] - ((to[0] - at[0]) / l) * out * s], [x, z] = beside(exitAt(...beside(1)).d < CLEAR ? -1 : 1); // to one side, out of the way and off the track
  let floor = groundAt(...to) + j.stand; // the hall's floor clears the highest grass under it
  if (j.roof) for (let u = -HALL.hx; u <= HALL.hx; u += 0.6) for (let w = -HALL.hz; w <= HALL.hz; w += 0.6) floor = Math.max(floor, groundAt(to[0] + u, to[1] + w) + 0.06);
  return { ...j, from: [at[0], groundAt(...at), at[1]] as V3, to: [to[0], floor, to[1]] as V3, duck: [x, groundAt(x, z), z] as V3, prop: 0 };
});
for (const [i, j] of JOBS.entries()) {
  const site = (size: V3, pos: V3, o: Partial<Prop> = {}) => PROPS.push({ kind: 'site', shape: 'cyl', size, pos, ...o });
  if (j.stand) site([j.look === 'lantern' ? 2.1 : 1.9, j.stand / 2 + 0.5, 0], [j.to[0], j.to[1] - j.stand / 2 - 0.5, j.to[2]]);
  if (j.look === 'lantern') { // a landing with a low rail, so nothing rolls off
    site([3.5, 0.25, 0], [j.to[0], j.to[1] - 0.25, j.to[2]]);
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; site([0.12, 0.35, 1.4], [j.to[0] + Math.cos(a) * 3.38, j.to[1] + 0.35, j.to[2] - Math.sin(a) * 3.38], { shape: 'box', yaw: a }); }
  }
  if (j.look === 'millstone') {
    const M = MILL, on = (u: number, w: number, size: V3, up = 0, o: Partial<Prop> = {}) => { const [x, z] = inYard(u, w); site(size, [x, groundAt(x, z) + up + size[1] - 0.3, z], { shape: 'box', yaw: M.yaw, ...o }); };
    const [x, z] = inYard(0, M.back); site([M.r, M.h / 2 + 0.5, 0], [x, groundAt(x, z) + M.h / 2 - 0.5, z]);
    HEDGES.forEach(([u, w, hx, hz], i) => on(u, w, [hx, M.hedge + 0.15, hz], 0, { gives: ['hedge', i] }));
    for (const s of [-1, 1]) { on(s * M.yard, 0, [0.3, 0.45, M.gate + 0.3], M.lintel + 0.3); for (const t of [-1, 1]) on(s * M.yard, t * M.gate, [0.3, M.lintel / 2 + 0.3, 0.3]); }
  }
  if (j.roof) {
    const [x, y, z] = j.to, slab = (hx: number, hy: number, hz: number, dy: number, dz = 0, dx = 0) => site([hx, hy, hz], [x + dx, y + dy, z + dz], { shape: 'box' });
    slab(HALL.hx, 0.4, HALL.hz, -0.4); slab(HALL.hx + 0.4, 0.3, HALL.hz + 0.4, j.roof + 0.3);
    for (const s of [-1, 1]) { slab(HALL.hx - 0.6, 0.6, 0.5, 0.6, s * (HALL.hz - 0.5)); for (const t of [-1, 1]) slab(0.2, j.roof / 2, 0.2, j.roof / 2, s * (HALL.hz - 0.2), t * (HALL.hx - 0.2)); }
  }
  j.prop = PROPS.length;
  PROPS.push({ kind: 'cargo', shape: j.look === 'millstone' ? 'cyl' : 'box', size: j.size, pos: [j.from[0], j.from[1] + j.size[1] + 0.02, j.from[2]], mass: j.mass, job: i });
  // Keep a clearing round both ends. Done after planting so the rest of the wood stays as it was.
  for (let k = TREES.length - 1; k >= 0; k--) if ([j.from, j.to].some(p => Math.hypot(TREES[k].x - p[0], TREES[k].z - p[2]) < (j.look === 'millstone' ? 14 : 11))) TREES.splice(k, 1);
}
/** How far off the straight way between two points. */
const aside = (x: number, z: number, a: V3, b: V3) => { const u = b[0] - a[0], w = b[2] - a[2], t = Math.max(0, Math.min(1, ((x - a[0]) * u + (z - a[2]) * w) / (u * u + w * w))); return Math.hypot(a[0] + u * t - x, a[2] + w * t - z); };
// Nothing to run into on the straight way between the two ends of an errand, or on the bend.
for (let k = LANTERNS.length - 1; k >= 0; k--) { const [x, , z] = LANTERNS[k]; if (linkAt(x, z) < 8 || exitAt(x, z).d < CLEAR + 3 || JOBS.some(j => aside(x, z, j.from, j.to) < 7)) LANTERNS.splice(k, 1); }
// The long run with the seedlings is for driving flat out, so two lone trees make way.
for (const j of JOBS) if (j.look === 'seeds') for (let k = TREES.length - 1; k >= 0; k--) if (aside(TREES[k].x, TREES[k].z, j.from, j.to) < 10) TREES.splice(k, 1);
/** Height of whatever a machine would stand on: the bench deck, its ramp or the grass. */
export const floorAt = (x: number, z: number) => (Math.abs(x) < DECK.hx + 0.5 && Math.abs(z) < DECK.hz + 0.5 ? 0 : x > 0 && x < FOOT && Math.abs(z) < RAMP.half ? lerp(-0.005, -0.005 - RAMP.drop, (x - DECK.hx) / RAMP.long) : groundAt(x, z));
