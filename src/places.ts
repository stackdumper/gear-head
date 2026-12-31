import type { V3 } from './math.ts';
import { CANYONS, DESERT, FLATS, FOREST, KINDS, LAKES, MARSH, MEADOW, MOOR, MOUNTAINS, REGION, SEA, at, before, chance, roadsIn, sample, stopOf, world } from './land.ts';

/** One place worth going to in every region, seen from far off, and each asking something else of a machine. Pure data, shared by physics, drawing, map and tests. */
export interface Block { /** cones are only pointed cylinders */ shape: 'box' | 'cyl' | 'cone'; size: V3; at: V3; yaw: number; pitch: number; color: string; /** seen but not felt */ ghost?: boolean }
export interface Place { id: string; kind: number; name: string; ask: string; /** the middle, and how near counts */ x: number; y: number; z: number; r: number; yaw: number; /** the flag on top */ flag: V3; /** at least this high over y, and this fast */ up: number; pace: number; blocks: Block[] }

const WHAT: Record<typeof KINDS[number], [names: string[], ask: string]> = {
  meadow: [['The hay barn', 'The painted barn'], 'An easy ride, and you can drive right through'],
  forest: [['The fire lookout', 'The tall lookout'], 'Off the track between the trees: short, narrow and nimble gets there'],
  mountains: [['The summit cairn', 'The top of the pass'], 'As high as it goes. Low gears, big soft tyres and all wheels driven'],
  desert: [['The needle', 'The red needle'], 'Deep sand slows everything down. Light machines and big wheels sink in least'],
  flats: [['The long mile', 'The fast mile'], 'Go through the last gate at 40 studs/s or more. Tall gears, and room to get going'],
  canyons: [['The leap', 'The big leap'], 'Fly over the gap from ramp to ramp. Speed, and springs for the landing'],
  lakes: [['The lake light', 'The lighthouse'], 'It stands in deep water. Go by air, or build something that floats'],
  marsh: [['The old wreck', 'The stranded boat'], 'Mud all round. Little weight on many big wheels'],
  moor: [['The standing stones', 'The ring of stones'], 'Up on the open hills, with no road near'],
};
const WOOD = '#9a7350', PALE = '#efe6d3', RED = '#c4503f', STONE = '#8f8a80', DARK = '#4d4a46', RUST = '#a5633f', SAND = '#b9805a';
const kept = new Map<string, Place>(); let of = 0;

/** The easiest of many spots round the middle of a region, away from roads. It goes by the land as it was before the roads were widened, so that every place stays where players know it. */
function search(i: number, j: number, near: number, far: number, clear: number, cost: (h: number, x: number, z: number) => number): [number, number, number] {
  const s = stopOf(i, j); let best: [number, number, number] = [s.x + near, before(s.x + near, s.z), s.z], least = Infinity;
  for (let a = -far; a <= far; a += 40) for (let b = -far; b <= far; b += 40) {
    const d = a * a + b * b; if (d < near * near || d > far * far) continue; const x = s.x + a, z = s.z + b, h = before(x, z); if (at.road < clear || at.span < clear) continue;
    const c = cost(h, x, z) + d / (far * far) * 3; if (c < least) { least = c; best = [x, h, z]; }
  }
  return best;
}
const ground = (x: number, z: number) => sample(x, z, 2.5, false);

function make(i: number, j: number): Place {
  const id = `${i},${j}`, blocks: Block[] = []; let yaw = 0, x = 0, y = 0, z = 0, r = 16, up = -6, pace = 0, flag: V3 = [0, 30, 0];
  const put = (shape: Block['shape'], size: V3, p: V3, color: string, o: Partial<Block> = {}) => blocks.push({ shape, size, at: p, yaw: 0, pitch: 0, color, ...o });
  /** How far the ground here lies above or below the middle. */
  const low = (u: number, w: number) => { const c = Math.cos(yaw), s = Math.sin(yaw); return ground(x + u * c + w * s, z - u * s + w * c) - y; };
  if (!i && !j) { // the first of them, straight ahead from the bench
    x = 330; z = 0; y = roadsIn(300, -20, 360, 20).reduce((h, q) => { let d = 1e9; for (let k = 0; k < q.x.length; k++) { const e = (q.x[k] - x) ** 2 + (q.z[k] - z) ** 2; if (e < d) { d = e; h = q.h[k]; } } return h; }, 0);
    for (const s of [-1, 1]) { const g = low(0, s * 18); put('box', [1.6, 13, 1.6], [0, g + 11, s * 18], WOOD); put('box', [2.6, 1.2, 2.6], [0, g + 0.6, s * 18], STONE); }
    put('box', [1, 1, 21], [0, 22.5, 0], WOOD); put('box', [0.4, 2.2, 9], [-0.8, 18.6, 0], RED, { ghost: true }); flag = [0, 24, 0];
    return { id, kind: MEADOW, name: 'The open road', ask: 'Straight ahead from the bench', x, y, z, r: 17, yaw, flag, up, pace, blocks };
  }
  const kind = stopOf(i, j).kind, [names, ask] = WHAT[KINDS[kind]], name = names[chance(i, j, 55) < 0.5 ? 0 : 1], rough = (u: number, w: number, d: number) => { const h = before(u, w); return Math.abs(before(u + d, w) - h) + Math.abs(before(u - d, w) - h) + Math.abs(before(u, w + d) - h) + Math.abs(before(u, w - d) - h); };
  switch (kind) {
    case FOREST: { [x, y, z] = search(i, j, 160, 420, 90, (h, u, w) => rough(u, w, 10) - h * 0.15 + (h < SEA + 3 ? 99 : 0)); y = ground(x, z); const g = Math.min(low(-7, -7), low(7, 7), low(-7, 7), low(7, -7));
      for (const s of [-1, 1]) for (const t of [-1, 1]) put('box', [0.8, 23, 0.8], [s * 6.5, g + 22, t * 6.5], WOOD); for (const h of [12, 26]) for (const s of [-1, 1]) { put('box', [7, 0.5, 0.4], [0, h, s * 6.5], WOOD); put('box', [0.4, 0.5, 7], [s * 6.5, h, 0], WOOD); }
      put('box', [8.5, 0.6, 8.5], [0, 44, 0], WOOD); put('box', [6, 3.5, 6], [0, 48, 0], PALE); put('cone', [9.5, 3, 0], [0, 54.5, 0], RED); flag = [0, 57, 0]; r = 18; break; }
    case MOUNTAINS: { [x, y, z] = search(i, j, 60, 760, 60, h => -h * 0.4); let bx = x, bz = z; for (let a = -40; a <= 40; a += 10) for (let b = -40; b <= 40; b += 10) { const h = before(x + a, z + b); if (h > y) { y = h; bx = x + a; bz = z + b; } } x = bx; z = bz; y = ground(x, z);
      for (let k = 0; k < 5; k++) put('cyl', [5 - k * 0.85, 1.1, 0], [0, 0.4 + k * 2, 0], STONE); put('cyl', [0.3, 9, 0], [0, 18, 0], WOOD); flag = [0, 27, 0]; r = 20; break; }
    case DESERT: { [x, y, z] = search(i, j, 180, 480, 110, h => -h * 0.5); y = ground(x, z); put('cyl', [7, 6, 0], [0, 3, 0], SAND); put('cyl', [5, 14, 0], [0.6, 20, 0.4], RUST); put('cyl', [3.6, 11, 0], [1.4, 42, 0.2], SAND); put('cone', [4.4, 5, 0], [1.6, 57, 0.2], RUST); flag = [1.6, 61, 0.2]; r = 20; break; }
    case FLATS: { [x, y, z] = search(i, j, 120, 460, 80, (h, u, w) => rough(u, w, 200) + rough(u, w, 90) + (h < SEA + 2 ? 99 : 0)); y = ground(x, z); yaw = chance(i, j, 56) < 0.5 ? 0 : Math.PI / 2;
      for (const u of [-420, 0]) for (const s of [-1, 1]) { const g = low(u, s * 16); put('box', [1.2, 17, 1.2], [u, g + 16, s * 16], u ? PALE : RED); put('box', [2, 1, 2], [u, g + 0.5, s * 16], STONE); if (s > 0) { put('box', [0.8, 1, 17], [u, g + 32, 0], DARK); for (let k = -7; k <= 7; k++) put('box', [0.3, 1.1, 1], [u, g + 29.9 + (k & 1), k * 2], PALE, { ghost: true }); } }
      for (let u = -390; u < 0; u += 30) for (const s of [-1, 1]) { const g = low(u, s * 13); put('box', [2.4, 0.3, 0.6], [u, g + 0.25, s * 13], PALE, { ghost: true }); } flag = [0, 34, 0]; r = 17; pace = 40; break; }
    case CANYONS: { [x, y, z] = search(i, j, 90, 560, 60, (h, u, w) => (rough(u, w, 60) + rough(u, w, 25) * 2) + (h < SEA + 1 ? 99 : 0) + h * 0.05); yaw = 0; let least = 1e9; for (const q of [0, 1, 2, 3]) { yaw = (q * Math.PI) / 4; let s = 0; for (let u = -110; u <= 110; u += 20) s += Math.abs(before(x + u * Math.cos(yaw), z - u * Math.sin(yaw)) - y); if (s < least) { least = s; r = q; } } yaw = (r * Math.PI) / 4; y = ground(x, z);
      const top = Math.max(low(-18, 0), low(18, 0), 0) + 8; for (const s of [-1, 1]) { const foot = low(s * 58, 0) - 0.4, long = 40, rise = top - foot, a = Math.atan2(rise, long), half = Math.sqrt(long * long + rise * rise) / 2; put('box', [half, 0.5, 9], [s * (18 + long / 2), (top + foot) / 2 - 0.5, 0], WOOD, { pitch: -s * a }); for (const w of [-7, 7]) for (const u of [20, 34]) { const t = top - ((u - 18) / long) * rise - 1, g = low(s * u, w) - 1; if (t > g + 1) put('box', [0.6, (t - g) / 2, 0.6], [s * u, (t + g) / 2, w], DARK); } }
      for (const s of [-1, 1]) put('cyl', [0.5, 18, 0], [0, 16, s * 15], RED); put('box', [0.4, 0.4, 15], [0, 33, 0], RED); flag = [0, 34, 0]; r = 15; up = top - 3; break; }
    case LAKES: { [x, y, z] = search(i, j, 90, 640, 45, (h, u, w) => (h < SEA - 4 ? 0 : 60 + h) - Math.min(8, rough(u, w, 60) * 0)); y = SEA; const deep = Math.max(2, SEA - Math.min(low(0, 0) + y, SEA)); put('cyl', [13, deep / 2 + 1, 0], [0, -deep / 2 - 0.4, 0], STONE); put('cone', [17, deep * 0.5 + 1, 0], [0, -deep * 0.5 - 1.2, 0], STONE);
      for (let k = 0; k < 5; k++) put('cyl', [5 - k * 0.4, 4.2, 0], [0, 4.5 + k * 8.4, 0], k % 2 ? RED : PALE); put('cyl', [4.6, 0.5, 0], [0, 43, 0], DARK); put('cyl', [2.4, 2.6, 0], [0, 46, 0], '#ffe6a6'); put('cone', [3.6, 2, 0], [0, 50.5, 0], RED); flag = [0, 52, 0]; r = 26; up = -2; break; }
    case MARSH: { [x, y, z] = search(i, j, 150, 460, 80, (h, u, w) => Math.abs(h - SEA - 0.8) * 4 + rough(u, w, 8)); y = ground(x, z); yaw = chance(i, j, 56) * 6; y -= 0.6; put('box', [13, 2.6, 4.6], [0, 1.8, 0], RUST, { pitch: 0.13 }); put('box', [5, 2.6, 3.2], [-5, 6, 0], PALE, { pitch: 0.13 }); put('cyl', [1.3, 5, 0], [-3, 12, 0], DARK); put('cyl', [0.4, 16, 0], [6, 17, 0], WOOD); put('box', [0.3, 0.3, 6], [6, 26, 0], WOOD); flag = [6, 33, 0]; r = 20; break; }
    case MOOR: { [x, y, z] = search(i, j, 170, 520, 100, (h, u, w) => rough(u, w, 16) * 0.8 - h * 0.25); y = ground(x, z); for (let k = 0; k < 9; k++) { const a = (k / 9) * Math.PI * 2, u = Math.cos(a) * 19, w = Math.sin(a) * 19, h = 6 + chance(i * 9 + k, j, 57) * 4; put('box', [1.2, h, 2.4], [u, low(u, w) + h - 1.5, w], STONE, { yaw: -a }); } put('box', [1.8, 16, 3.4], [0, 14, 0], STONE); flag = [0, 30, 0]; r = 13; break; }
    default: { [x, y, z] = search(i, j, 90, 360, 55, (h, u, w) => rough(u, w, 16) * 2 + (h < SEA + 3 ? 99 : 0)); y = ground(x, z); const g = Math.min(low(-13, -8), low(13, 8), low(-13, 8), low(13, -8)) - 1; for (const s of [-1, 1]) { put('box', [14, (9 - g) / 2, 0.5], [0, (9 + g) / 2, s * 9], RED); for (const u of [-14, 0, 14]) put('box', [0.6, (9 - g) / 2, 0.8], [u, (9 + g) / 2, s * 9], PALE); put('box', [15.5, 0.5, 6.4], [0, 12, s * 5.2], DARK, { yaw: 0, pitch: 0, ghost: false }); }
      put('box', [15.5, 0.6, 2], [0, 14.5, 0], DARK); put('cyl', [2.6, 12, 0], [20, 10 + low(20, 0), 0], PALE); put('cone', [3.4, 2.5, 0], [20, 24 + low(20, 0), 0], RED); flag = [20, 27 + low(20, 0), 0]; r = 17; }
  }
  return { id, kind, name, ask, x, y, z, r, yaw, flag, up, pace, blocks };
}
export function placeOfRegion(i: number, j: number): Place { if (of !== world()) { kept.clear(); of = world(); } const k = `${i},${j}`; let p = kept.get(k); if (!p) { if (kept.size > 200) kept.clear(); kept.set(k, p = make(i, j)); } return p; }
/** Every place whose middle lies in this box. */
export function placesIn(x0: number, z0: number, x1: number, z1: number): Place[] {
  const out: Place[] = []; for (let i = Math.floor((x0 - 1300) / REGION); i <= Math.ceil((x1 + 1300) / REGION); i++) for (let j = Math.floor((z0 - 1300) / REGION); j <= Math.ceil((z1 + 1300) / REGION); j++) { const mx = i * REGION, mz = j * REGION; if (mx < x0 - 1500 || mx > x1 + 1500 || mz < z0 - 1500 || mz > z1 + 1500) continue; const p = placeOfRegion(i, j); if (p.x >= x0 && p.x <= x1 && p.z >= z0 && p.z <= z1) out.push(p); }
  return out;
}
/** Where a block of a place is in the world. */
export const blockAt = (p: Place, b: Block): V3 => { const c = Math.cos(p.yaw), s = Math.sin(p.yaw), [u, v, w] = b.at; return [p.x + u * c + w * s, p.y + v, p.z - u * s + w * c]; };
/** Has a machine here, going this fast, reached it? */
export const reached = (p: Place, x: number, y: number, z: number, speed: number) => Math.abs(x - p.x) < p.r && Math.hypot(x - p.x, z - p.z) < p.r && y - p.y >= p.up && y - p.y < 110 && speed >= p.pace;
/** Nothing grows on or right beside a place. */
export const taken = (list: Place[], x: number, z: number) => list.some(p => { const d = Math.hypot(x - p.x, z - p.z); if (d < p.r + 12) return true; if (d > 450 || p.kind !== FLATS && p.kind !== CANYONS) return false; const c = Math.cos(p.yaw), s = Math.sin(p.yaw), u = (x - p.x) * c - (z - p.z) * s, w = (x - p.x) * s + (z - p.z) * c; return Math.abs(w) < 26 && (p.kind === FLATS ? u > -440 && u < 160 : Math.abs(u) < 170); });
