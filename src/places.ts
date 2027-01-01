import type { V3 } from './math.ts';
import { CANYONS, CLEAR, DESERT, FLATS, FOREST, KINDS, LAKES, MARSH, MEADOW, MOOR, MOUNTAINS, at, chance, lie, planned, roadsIn, sample, world } from './land.ts';
import { network } from './roads.ts';
import { ROUND, apart, beside, onto, short, turn } from './round.ts';
import { bywayOf } from './byways.ts';
import { hollowPlace } from './park.ts';
import { ridgePlace, ridgeSite } from './ridge.ts';
import type { Mark } from './styles.ts';

/**
 * Places worth going to, seen from far off by their flags, and each asking something else of a machine: one in most squares of 1,920 studs, by what the country there is like; every landmark of the plan; and the villages where roads meet.
 * Pure data, shared by physics, drawing, map and tests.
 */
export interface Block { /** cones are only pointed cylinders */ shape: 'box' | 'cyl' | 'cone' | 'ball'; size: V3; at: V3; yaw: number; pitch: number; color: string; /** seen but not felt */ ghost?: boolean }
export interface Place { id: string; kind: number; name: string; ask: string; /** the middle, and how near counts */ x: number; y: number; z: number; r: number; yaw: number; /** the flag on top */ flag: V3; /** at least this high over y, and this fast */ up: number; pace: number; blocks: Block[]; /** a village, or a landmark of the plan */ village?: boolean; mark?: Mark; /** nothing grows this near to the middle, where that is more than usual */ clear?: number }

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
const kept = new Map<string, Place | null>(); let of = 0;
/** The side of a square with one place in it, and how many go once round. They are numbered from -10 to 9; any other number is one of those again. */
export const REGION = 1920, REGIONS = ROUND / REGION;
/** Where the middle of a square is, and which square this place is in. */
export const middle = (i: number) => i * REGION, regionAt = (x: number) => Math.round(x / REGION);
/** The land without roads and tracks, somewhere in the middle of a search: how high it is, or how deep the water, as less than nothing. */
const bare = (x: number, z: number) => { const h = sample(x, z, 10, false); return at.water > h ? at.water - 40 - (at.water - h) : h; };

/** The easiest of many spots round the middle of a region, away from roads and out of the water, or null if there is none. */
function search(cx: number, cz: number, near: number, far: number, clear: number, cost: (h: number, x: number, z: number) => number, wet = false): [number, number, number] | null {
  let best: [number, number, number] | null = null, least = 60;
  for (let a = -far; a <= far; a += 40) for (let b = -far; b <= far; b += 40) {
    const d = a * a + b * b; if (d < near * near || d > far * far) continue; const x = cx + a, z = cz + b, h = sample(x, z, 10, false), level = at.water; if (at.road < clear || at.span < clear || (level > h - 1.5) !== wet) continue;
    const c = cost(wet ? level - h : h, x, z) + d / (far * far) * 3; if (c < least) { least = c; best = [x, h, z]; }
  }
  return best;
}
const ground = (x: number, z: number) => sample(x, z, 2.5, false);

function make(i: number, j: number): Place | null {
  const id = `${i},${j}`, blocks: Block[] = []; let yaw = 0, x = 0, y = 0, z = 0, r = 16, up = -6, pace = 0, flag: V3 = [0, 30, 0]; const find = (...a: Parameters<typeof search>) => { const q = search(...a); if (q) [x, y, z] = q; return !!q; };
  const put = (shape: Block['shape'], size: V3, p: V3, color: string, o: Partial<Block> = {}) => blocks.push({ shape, size, at: p, yaw: 0, pitch: 0, color, ...o });
  /** How far the ground here lies above or below the middle. */
  const low = (u: number, w: number) => { const c = Math.cos(yaw), s = Math.sin(yaw); return ground(x + u * c + w * s, z - u * s + w * c) - y; };
  if (!i && !j) { // the first of them, straight ahead from the bench
    x = 330; z = 0; y = roadsIn(300, -20, 360, 20).reduce((h, q) => { let d = 1e9; for (let k = 0; k < q.x.length; k++) { const e = (q.x[k] - x) ** 2 + (q.z[k] - z) ** 2; if (e < d) { d = e; h = q.h[k]; } } return h; }, 0);
    for (const s of [-1, 1]) { const g = low(0, s * 18); put('box', [1.6, 13, 1.6], [0, g + 11, s * 18], WOOD); put('box', [2.6, 1.2, 2.6], [0, g + 0.6, s * 18], STONE); }
    put('box', [1, 1, 21], [0, 22.5, 0], WOOD); put('box', [0.4, 2.2, 9], [-0.8, 18.6, 0], RED, { ghost: true }); flag = [0, 24, 0];
    return { id, kind: MEADOW, name: 'The open road', ask: 'Straight ahead from the bench', x, y, z, r: 17, yaw, flag, up, pace, blocks };
  }
  // What the country is like round the middle of this square, and no place right beside a village or a landmark, which are places themselves.
  const cx = middle(i) + (chance(i, j, 2) - 0.5) * 700, cz = middle(j) + (chance(i, j, 3) - 0.5) * 700; if (cx * cx + cz * cz < 1150 * 1150 || crowded(cx, cz)) return null; const much = new Float64Array(KINDS.length); let sea = 0;
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const h = sample(cx + a * 150, cz + b * 150, 20, false); if (at.water > h) { sea++; continue; } lie(); for (let k = 0; k < much.length; k++) much[k] += at.w[k] * (k === LAKES ? 0 : 1); }
  let kind = 0; for (let k = 1; k < much.length; k++) if (much[k] > much[kind]) kind = k; if (sea > 12) { if (sea > 23 && chance(i, j, 4) < 0.55) return null; kind = LAKES; }
  const [names, ask] = WHAT[KINDS[kind]], name = names[chance(i, j, 55) < 0.5 ? 0 : 1], rough = (u: number, w: number, d: number) => { const h = bare(u, w); return Math.abs(bare(u + d, w) - h) + Math.abs(bare(u - d, w) - h) + Math.abs(bare(u, w + d) - h) + Math.abs(bare(u, w - d) - h); };
  switch (kind) {
    case FOREST: { if (!find(cx, cz, 160, 420, 90, (h, u, w) => rough(u, w, 10) - h * 0.15 )) return null; y = ground(x, z); const g = Math.min(low(-7, -7), low(7, 7), low(-7, 7), low(7, -7));
      for (const s of [-1, 1]) for (const t of [-1, 1]) put('box', [0.8, 23, 0.8], [s * 6.5, g + 22, t * 6.5], WOOD); for (const h of [12, 26]) for (const s of [-1, 1]) { put('box', [7, 0.5, 0.4], [0, h, s * 6.5], WOOD); put('box', [0.4, 0.5, 7], [s * 6.5, h, 0], WOOD); }
      put('box', [8.5, 0.6, 8.5], [0, 44, 0], WOOD); put('box', [6, 3.5, 6], [0, 48, 0], PALE); put('cone', [9.5, 3, 0], [0, 54.5, 0], RED); flag = [0, 57, 0]; r = 18; break; }
    case MOUNTAINS: { if (!find(cx, cz, 60, 760, 60, h => -h * 0.4)) return null; let bx = x, bz = z; for (let a = -40; a <= 40; a += 10) for (let b = -40; b <= 40; b += 10) { const h = bare(x + a, z + b); if (h > y) { y = h; bx = x + a; bz = z + b; } } x = bx; z = bz; y = ground(x, z);
      for (let k = 0; k < 5; k++) put('cyl', [5 - k * 0.85, 1.1, 0], [0, 0.4 + k * 2, 0], STONE); put('cyl', [0.3, 9, 0], [0, 18, 0], WOOD); flag = [0, 27, 0]; r = 20; break; }
    case DESERT: { if (!find(cx, cz, 180, 480, 110, h => -h * 0.5)) return null; y = ground(x, z); put('cyl', [7, 6, 0], [0, 3, 0], SAND); put('cyl', [5, 14, 0], [0.6, 20, 0.4], RUST); put('cyl', [3.6, 11, 0], [1.4, 42, 0.2], SAND); put('cone', [4.4, 5, 0], [1.6, 57, 0.2], RUST); flag = [1.6, 61, 0.2]; r = 20; break; }
    case FLATS: { if (!find(cx, cz, 120, 460, 80, (h, u, w) => rough(u, w, 200) + rough(u, w, 90))) return null; y = ground(x, z); yaw = chance(i, j, 56) < 0.5 ? 0 : Math.PI / 2;
      for (const u of [-420, 0]) for (const s of [-1, 1]) { const g = low(u, s * 16); put('box', [1.2, 17, 1.2], [u, g + 16, s * 16], u ? PALE : RED); put('box', [2, 1, 2], [u, g + 0.5, s * 16], STONE); if (s > 0) { put('box', [0.8, 1, 17], [u, g + 32, 0], DARK); for (let k = -7; k <= 7; k++) put('box', [0.3, 1.1, 1], [u, g + 29.9 + (k & 1), k * 2], PALE, { ghost: true }); } }
      for (let u = -390; u < 0; u += 30) for (const s of [-1, 1]) { const g = low(u, s * 13); put('box', [2.4, 0.3, 0.6], [u, g + 0.25, s * 13], PALE, { ghost: true }); } flag = [0, 34, 0]; r = 17; pace = 40; break; }
    case CANYONS: { if (!find(cx, cz, 90, 560, 60, (h, u, w) => (rough(u, w, 60) + rough(u, w, 25) * 2)  + h * 0.05)) return null; yaw = 0; let least = 1e9; for (const q of [0, 1, 2, 3]) { yaw = (q * Math.PI) / 4; let s = 0; for (let u = -110; u <= 110; u += 20) s += Math.abs(bare(x + u * Math.cos(yaw), z - u * Math.sin(yaw)) - y); if (s < least) { least = s; r = q; } } yaw = (r * Math.PI) / 4; y = ground(x, z);
      const top = Math.max(low(-18, 0), low(18, 0), 0) + 8; for (const s of [-1, 1]) { const foot = low(s * 58, 0) - 0.4, long = 40, rise = top - foot, a = Math.atan2(rise, long), half = Math.sqrt(long * long + rise * rise) / 2; put('box', [half, 0.5, 9], [s * (18 + long / 2), (top + foot) / 2 - 0.5, 0], WOOD, { pitch: -s * a }); for (const w of [-7, 7]) for (const u of [20, 34]) { const t = top - ((u - 18) / long) * rise - 1, g = low(s * u, w) - 1; if (t > g + 1) put('box', [0.6, (t - g) / 2, 0.6], [s * u, (t + g) / 2, w], DARK); } }
      for (const s of [-1, 1]) put('cyl', [0.5, 18, 0], [0, 16, s * 15], RED); put('box', [0.4, 0.4, 15], [0, 33, 0], RED); flag = [0, 34, 0]; r = 15; up = top - 3; break; }
    case LAKES: { if (!find(cx, cz, 90, 640, 45, (deep, u, w) => (deep < 4 ? 70 : deep > 26 ? deep - 20 : 0), true)) return null; { const h = ground(x, z); y = at.water; r = Math.max(2, y - h); } const deep = r; put('cyl', [13, deep / 2 + 1, 0], [0, -deep / 2 - 0.4, 0], STONE); put('cone', [17, deep * 0.5 + 1, 0], [0, -deep * 0.5 - 1.2, 0], STONE);
      for (let k = 0; k < 5; k++) put('cyl', [5 - k * 0.4, 4.2, 0], [0, 4.5 + k * 8.4, 0], k % 2 ? RED : PALE); put('cyl', [4.6, 0.5, 0], [0, 43, 0], DARK); put('cyl', [2.4, 2.6, 0], [0, 46, 0], '#ffe6a6'); put('cone', [3.6, 2, 0], [0, 50.5, 0], RED); flag = [0, 52, 0]; r = 26; up = -2; break; }
    case MARSH: { if (!find(cx, cz, 150, 460, 80, (h, u, w) => Math.abs(h - at.water - 1.8) * 4 + rough(u, w, 8))) return null; y = ground(x, z); yaw = chance(i, j, 56) * 6; y -= 0.6; put('box', [13, 2.6, 4.6], [0, 1.8, 0], RUST, { pitch: 0.13 }); put('box', [5, 2.6, 3.2], [-5, 6, 0], PALE, { pitch: 0.13 }); put('cyl', [1.3, 5, 0], [-3, 12, 0], DARK); put('cyl', [0.4, 16, 0], [6, 17, 0], WOOD); put('box', [0.3, 0.3, 6], [6, 26, 0], WOOD); flag = [6, 33, 0]; r = 20; break; }
    case MOOR: { if (!find(cx, cz, 170, 520, 100, (h, u, w) => rough(u, w, 16) * 0.8 - h * 0.25)) return null; y = ground(x, z); for (let k = 0; k < 9; k++) { const a = (k / 9) * Math.PI * 2, u = Math.cos(a) * 19, w = Math.sin(a) * 19, h = 6 + chance(i * 9 + k, j, 57) * 4; put('box', [1.2, h, 2.4], [u, low(u, w) + h - 1.5, w], STONE, { yaw: -a }); } put('box', [1.8, 16, 3.4], [0, 14, 0], STONE); flag = [0, 30, 0]; r = 13; break; }
    default: { if (!find(cx, cz, 90, 360, 55, (h, u, w) => rough(u, w, 16) * 2 )) return null; y = ground(x, z); const g = Math.min(low(-13, -8), low(13, 8), low(-13, 8), low(13, -8)) - 1; for (const s of [-1, 1]) { put('box', [14, (9 - g) / 2, 0.5], [0, (9 + g) / 2, s * 9], RED); for (const u of [-14, 0, 14]) put('box', [0.6, (9 - g) / 2, 0.8], [u, (9 + g) / 2, s * 9], PALE); put('box', [15.5, 0.5, 6.4], [0, 12, s * 5.2], DARK, { yaw: 0, pitch: 0, ghost: false }); }
      put('box', [15.5, 0.6, 2], [0, 14.5, 0], DARK); put('cyl', [2.6, 12, 0], [20, 10 + low(20, 0), 0], PALE); put('cone', [3.4, 2.5, 0], [20, 24 + low(20, 0), 0], RED); flag = [20, 27 + low(20, 0), 0]; r = 17; }
  }
  return { id, kind, name, ask, x, y, z, r, yaw, flag, up, pace, blocks };
}
/** Is a village or a landmark so near that it is place enough? */
const crowded = (x: number, z: number) => network().villages.some(v => apart(x, z, v.x, v.z) < 650) || planned().plan.marks.some(m => apart(x, z, m.x, m.z) < m.r * 0.8 + 200);

// ---- villages ------------------------------------------------------------------------------------------
const FIRST = ['Cog', 'Spanner', 'Axle', 'Piston', 'Rivet', 'Bramble', 'Copper', 'Willow', 'Thistle', 'Kettle', 'Lantern', 'Pebble', 'Marrow', 'Clover', 'Duck', 'Ember', 'Fiddle', 'Gasket', 'Hollow', 'Juniper'], LAST = ['ford', 'ton', 'wick', 'by', 'stead', 'dale', 'bury', 'ham', 'well', 'bridge', 'mill', 'gate'];
const WALLS = ['#efe6d3', '#e3cfa8', '#d9b48a', '#cfd6cf', '#e8d9c0'], ROOFS = ['#b0432f', '#8a4a34', '#5d6b73', '#9a5b3a'];
/** A number from 0 up to `n` that is another one for each village while there are enough. */
const mixed = (k: number, n: number, s: number) => (Math.floor(chance(0, 0, s) * n) + k * 7) % n;
function village({ n: k, id, name, x, z }: Great): Place {
  const blocks: Block[] = [], y = ground(x, z), taken: [number, number][] = [];
  /** A spot for something this wide: level, dry, off every road, and not in anything else. */
  const room = (n: number, near: number, far: number, wide: number): [number, number, number] | null => {
    for (let t = 0; t < 30; t++) { const a = chance(k * 40 + t, n, 63) * 2 - 1, b = chance(k * 40 + t, n, 64) * 2 - 1, l = Math.sqrt(a * a + b * b) || 1, d = near + (far - near) * chance(k * 40 + t, n, 65), u = (a / l) * d, w = (b / l) * d, h = ground(x + u, z + w); if (at.road < CLEAR + wide + 5 || at.span < CLEAR + wide + 9 || at.water > h - 2 || taken.some(q => Math.hypot(q[0] - u, q[1] - w) < wide + 13)) continue;
      let low = h, high = h; for (const [p, q] of [[wide, 0], [-wide, 0], [0, wide], [0, -wide]]) { const g = ground(x + u + p, z + w + q); low = Math.min(low, g); high = Math.max(high, g); } if (high - low > 4.5) continue; taken.push([u, w]); return [u, low - y, w]; } return null; };
  const put = (shape: Block['shape'], size: V3, p: V3, color: string, yaw = 0, pitch = 0) => blocks.push({ shape, size, at: p, yaw, pitch, color }); let flag: V3 = [0, 26, 0];
  const t = room(0, 24, 60, 5); if (t) { const [u, h, w] = t; put('cyl', [3.6, 11, 0], [u, h + 10, w], '#e9dfc9'); put('cyl', [4.1, 1, 0], [u, h + 21, w], '#7b5f45'); put('cone', [5, 4, 0], [u, h + 26, w], ROOFS[k % 4]); put('box', [0.5, 1.6, 1.1], [u + 3.4, h + 14, w], '#4d4a46'); flag = [u, h + 30, w]; } else for (const s of [-1, 1]) put('box', [0.5, 13, 0.5], [0, 12, s * (CLEAR + 6)], '#9a7350');
  for (let n = 1; n < 10; n++) { const q = room(n, 26, 96, 6); if (!q) continue; const [u, h, w] = q, yaw = Math.atan2(w, u) * -1 + Math.PI / 2 * (n & 1), long = 4.4 + chance(k, n, 66) * 2, c = Math.cos(yaw), s = Math.sin(yaw), at3 = (a: number, b: number, d: number): V3 => [u + a * c + d * s, h + b, w - a * s + d * c], roof = ROOFS[Math.floor(chance(k, n, 67) * 4)];
    put('box', [3.8, 4, long], at3(0, 3, 0), WALLS[Math.floor(chance(k, n, 68) * 5)], yaw); for (const a of [-1, 1]) put('box', [3.2, 0.3, long + 0.7], at3(a * 2.35, 8.4, 0), roof, yaw, -a * 0.7); put('box', [2.1, 1.5, long - 0.2], at3(0, 7.9, 0), '#cbb791', yaw); put('box', [0.15, 1.7, 0.9], at3(3.85, 1.9 + 1, 0), '#7b5f45', yaw); put('box', [0.7, 2.2, 0.7], at3(-1.6, 10, long * 0.5), '#8f8a80', yaw); }
  return { id, kind: MEADOW, name, ask: 'A village where the roads meet', x, y, z, r: 36, yaw: 0, flag, up: -6, pace: 0, blocks, village: true, clear: 112 };
}

// ---- landmarks ----------------------------------------------------------------------------------------
const MARKS: Record<Mark, [names: string[], ask: string]> = {
  volcano: [['Old Smoky', 'Mount Kettle', 'The Grumbler', 'Mount Ember', 'Cinder Peak'], 'Up to the rim of the crater. Loose cinders and steep near the top: low gears, big tyres, all wheels driven'],
  table: [['Table of the Winds', 'The Anvil', 'Long Table', 'The Workbench', 'Breakfast Table', 'The Lost Table'], 'Walls all round and a flat top. One side has come down: that is the ramp, and it is a long steep pull. Or land on it'],
  horn: [['The Spike', 'The Needlehorn', 'Wolf Horn', 'The Weathervane'], 'The sharpest peak far and wide. A climber with low gears, or something that flies'],
  crater: [['The Dish', 'Starfall', 'The Big Dent', 'Saucer Ring'], 'Over the rim, down to the flat floor and up the hill in the middle'],
  needles: [['The Pincushion', 'Spindle Wood', 'The Stone Forest', 'The Combs', 'Giant\'s Chessmen'], 'A wood made of stone. Find the way in between, and mind the corners'],
  caldera: [['Ringwater', 'The Cauldron', 'The Crown Lake', 'The Porridge Bowl'], 'An island in a round lake on top of an old volcano. Float over, or fly'],
  atoll: [['Halo Island', 'The Doughnut', 'Ring Sands', 'The Lifebelt', 'Pearl Ring', 'Saucer Reef', 'Quiet Lagoon'], 'A ring of sand round a still lagoon, far out at sea. Fly, or float'],
  stacks: [['The Sentinels', 'The Ninepins', 'Old Sea Legs', 'The Chimneys', 'The Organ Pipes', 'The Lookouts', 'The Lost Pillars'], 'Pillars that the sea left standing. Come down on top of the highest one'],
};
function landmark({ n: k, id, name }: Great): Place | null {
  const t = planned(), m = t.plan.marks[k], [, ask] = MARKS[m.mark], sample = (x: number, z: number, cell: number, _?: boolean) => t.sample(onto(x), onto(z), cell, false), top = (from: number, to: number, cost: (h: number, x: number, z: number) => number) => { let least = 1e9, best: [number, number] = [m.x, m.z]; const go = (x: number, z: number) => { const h = sample(x, z, 2.5, false), c = t.at.water > h - 1 ? 1e6 : cost(h, x, z); if (c < least) { least = c; best = [x, z]; } }; const step = Math.max(10, (m.r * to) / 14); for (let a = -m.r * to; a <= m.r * to; a += step) for (let b = -m.r * to; b <= m.r * to; b += step) { const d = Math.sqrt(a * a + b * b) / m.r; if (d >= from && d <= to) go(m.x + a, m.z + b); } const [cx, cz] = best; for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) go(cx + (a * step) / 5, cz + (b * step) / 5); return least < 1e5 ? best : null; };
  const even = (x: number, z: number, d: number) => { const h = sample(x, z, 5, false); let s = 0; for (const [a, b] of [[d, 0], [-d, 0], [0, d], [0, -d]]) s += Math.abs(sample(x + a, z + b, 5, false) - h); return s; };
  const spot = m.mark === 'volcano' ? top(0.07, 0.16, (h, x, z) => -h + even(x, z, 6) * 0.3) : m.mark === 'table' ? top(0, 0.3, (h, x, z) => even(x, z, 12) - h * 0.2) : m.mark === 'crater' ? top(0, 0.1, h => -h) : m.mark === 'needles' ? top(0, 0.35, (h, x, z) => even(x, z, 14) * 2 + h * 0.2) : m.mark === 'caldera' ? top(0, 0.3, h => -h) : m.mark === 'atoll' ? top(0.4, 0.95, h => -h) : top(0, m.mark === 'horn' ? 0.2 : 0.7, h => -h); if (!spot) return null;
  const x = onto(Math.round(spot[0] * 2) / 2), z = onto(Math.round(spot[1] * 2) / 2), y = ground(x, z), blocks: Block[] = []; for (let n = 0; n < 4; n++) blocks.push({ shape: 'cyl', size: [3.6 - n * 0.75, 1, 0], at: [0, 0.3 + n * 1.8, 0], yaw: 0, pitch: 0, color: STONE }); blocks.push({ shape: 'cyl', size: [0.35, 9, 0], at: [0, 15, 0], yaw: 0, pitch: 0, color: WOOD });
  return { id, kind: m.mark === 'horn' ? MOUNTAINS : MEADOW, name, ask, x, y, z, r: m.mark === 'stacks' || m.mark === 'horn' ? 18 : 26, yaw: 0, flag: [0, 24, 0], up: -7, pace: 0, blocks, mark: m.mark };
}
/** What signs call the place where all roads begin. */
export const MEADOW_NAME = 'Home meadow';
/** Villages and landmarks by name, and about where they are: cheap, for signs and for the map of the whole world. */
export interface Great { id: string; name: string; x: number; z: number; r: number; village: boolean; n: number }
let names: Great[] = [], full = new Map<string, Place | null>(), fewOf = -1;
export function greatNames(): Great[] {
  if (fewOf === world()) return names; const { marks } = planned().plan; fewOf = world(); full = new Map();
  return names = [...marks.map((m, n) => { const [all] = MARKS[m.mark], same = marks.slice(0, n).filter(o => o.mark === m.mark).length; return { id: `m${n}`, name: all[(Math.floor(chance(0, 0, 70) * all.length) + same) % all.length], x: m.x, z: m.z, r: m.r, village: false, n }; }), ...network().villages.map((v, n) => ({ id: `v${n}`, name: FIRST[mixed(n, FIRST.length, 61)] + LAST[mixed(n, LAST.length, 62)], x: v.x, z: v.z, r: 0, village: true, n }))];
}
const great = (g: Great): Place | null => { let p = full.get(g.id); if (p === undefined) { full.set(g.id, null); full.set(g.id, p = g.village ? village(g) : landmark(g)); } return p; };
/** All villages and landmarks there are, in the one true range, as places with everything that stands there. That takes a while the first time. */
export const greatPlaces = (): Place[] => greatNames().flatMap(g => great(g) ?? []);
/** Those of them that are known already. */
export const greatNow = (): Place[] => greatNames().flatMap(g => full.get(g.id) ?? []);
/** Works out this one if it is near this box and not known yet. Returns whether there was something to do. */
export function ready(g: Great, b: { x0: number; z0: number; x1: number; z1: number }): boolean { const x = (b.x0 + b.x1) / 2, z = (b.z0 + b.z1) / 2; if (full.has(g.id) || Math.abs(short(g.x - x)) > (b.x1 - b.x0) / 2 + g.r || Math.abs(short(g.z - z)) > (b.z1 - b.z0) / 2 + g.r) return false; great(g); return true; }

/** The same place again, so far on. It keeps its name and what it is known by. */
const again = (p: Place, dx: number, dz: number): Place => (dx || dz ? { ...p, x: p.x + dx, z: p.z + dz } : p);
/** The place in one square, or null where there is none. */
export function placeOfRegion(i: number, j: number): Place | null {
  ridgeSite(); if (of !== world()) { kept.clear(); of = world(); } const k = `${i},${j}`, u = turn(i, REGIONS), w = turn(j, REGIONS); let p = kept.get(k);
  if (p === undefined) { if (kept.size > 600) kept.clear(); if (u !== i || w !== j) { const o = placeOfRegion(u, w); p = o && again(o, ((i - u) / REGIONS) * ROUND, ((j - w) / REGIONS) * ROUND); } else p = make(i, j); kept.set(k, p); } return p;
}
/** Where a place is that is nearest to here: on the way there it may be past the end of the range. */
export const placeBeside = (p: Place, x: number, z: number): Place => again(p, beside(p.x, x) - p.x, beside(p.z, z) - p.z);
/** No place lies further than this from the middle of its square. */
const ASTRAY = 350 + 760 + 40;
/** Every place whose middle lies in this box. With `less`, ordinary ones only that much further in, and landmarks in all of it. */
export function placesIn(x0: number, z0: number, x1: number, z1: number, less = 0): Place[] {
  const out: Place[] = [], in0 = less ? Math.max(0, (x1 - x0) / 2 - 250 - less) : 0, a0 = x0 + in0, a1 = x1 - in0, b0 = z0 + in0, b1 = z1 - in0;
  for (let i = Math.ceil((a0 - ASTRAY) / REGION); i * REGION <= a1 + ASTRAY; i++) for (let j = Math.ceil((b0 - ASTRAY) / REGION); j * REGION <= b1 + ASTRAY; j++) { const p = placeOfRegion(i, j); if (p && p.x >= a0 && p.x <= a1 && p.z >= b0 && p.z <= b1) out.push(p); }
  for (const g of greatNames()) { const m = g.r * 0.95 + 5; for (let u = Math.ceil((x0 - m - g.x) / ROUND); g.x + u * ROUND <= x1 + m; u++) for (let w = Math.ceil((z0 - m - g.z) / ROUND); g.z + w * ROUND <= z1 + m; w++) { const p = great(g), q = p && again(p, u * ROUND, w * ROUND); if (q && q.x >= x0 && q.x <= x1 && q.z >= z0 && q.z <= z1) out.push(q); } }
  for (const q of [hollowOf(), ridgeOf()]) if (q) for (let u = Math.ceil((x0 - q.x) / ROUND); q.x + u * ROUND <= x1; u++) for (let w = Math.ceil((z0 - q.z) / ROUND); q.z + w * ROUND <= z1; w++) out.push(again(q, u * ROUND, w * ROUND)); return out;
}
/** Works out one place that is not known yet, near here, so that arriving there costs nothing. Returns whether there was one. */
export function readyPlace(x: number, z: number, reach: number): boolean {
  ridgeSite(); for (const g of greatNames()) if (!full.has(g.id) && apart(x, z, g.x, g.z) < reach + g.r) { great(g); return true; } if (of === world()) for (let i = regionAt(x - reach); i <= regionAt(x + reach); i++) for (let j = regionAt(z - reach); j <= regionAt(z + reach); j++) if (!kept.has(`${i},${j}`)) { const p = placeOfRegion(i, j); if (p) bywayOf(p); return true; } return false; }
let bog: Place | null = null, bogOf = -1;
/** The off-road ground by the road out of the meadow; see park.ts. */
export function hollowOf(): Place { if (bogOf !== world()) { bog = hollowPlace(ground); bogOf = world(); } return bog!; }
let crags: Place | null = null, cragsOf = -1;
/** The obstacles by the road further out; see ridge.ts. */
export function ridgeOf(): Place | null { if (cragsOf !== world() || !crags) { crags = ridgePlace(ground); cragsOf = world(); } return crags; } // none while its spot is still being looked for
/** Where a block of a place is in the world. */
export const blockAt = (p: Place, b: Block): V3 => { const c = Math.cos(p.yaw), s = Math.sin(p.yaw), [u, v, w] = b.at; return [p.x + u * c + w * s, p.y + v, p.z - u * s + w * c]; };
/** Has a machine here, going this fast, reached it? */
export const reached = (p: Place, x: number, y: number, z: number, speed: number) => Math.abs(short(x - p.x)) < p.r && apart(x, z, p.x, p.z) < p.r && y - p.y >= p.up && y - p.y < 110 && speed >= p.pace;
/** Nothing grows on or right beside a place. */
export const taken = (list: Place[], x: number, z: number) => list.some(p => { const d = Math.hypot(x - p.x, z - p.z); if (d < (p.clear ?? p.r + 12)) return true; if (d > 450 || p.kind !== FLATS && p.kind !== CANYONS) return false; const c = Math.cos(p.yaw), s = Math.sin(p.yaw), u = (x - p.x) * c - (z - p.z) * s, w = (x - p.x) * s + (z - p.z) * c; return Math.abs(w) < 26 && (p.kind === FLATS ? u > -440 && u < 160 : Math.abs(u) < 170); });
