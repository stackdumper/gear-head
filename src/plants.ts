import { smooth } from './math.ts';
import type { Road } from './land.ts';
import { CANYONS, CLEAR, DECK_HALF, DESERT, FLATS, FOREST, LAKES, MARSH, MEADOW, MOOR, MOUNTAINS, SEA, at, avenue, chance, noise, sample } from './land.ts';
import { placesIn, taken } from './places.ts';
import { SIZE } from './world.ts';

/** What stands in the wide land. Pure data, so that what you see and what you bump into are the same trees. */
export const LEAFY = 0, PINE = 1, CACTUS = 2, BARE = 3, ROCK = 4, BUSH = 5, SHAPES = 6;
/** What was knocked over on this outing: it stays down, wherever the machine goes meanwhile. */
export const gone = new Set<number>();
export const spot = (x: number, z: number) => Math.round(x * 4) * 0x1000000 + Math.round(z * 4);
/** Each sort is sown on its own grid: `gap` studs apart, and seen from `reach` away. The biggest and rarest trees show from furthest off. */
export interface Sort { gap: number; reach: number; size: number; tall: number; rock: boolean; salt: number; /** bushes and saplings */ low?: boolean }
export const SORTS: Sort[] = [
  { gap: 34, reach: 2100, size: 700, tall: 1.12, rock: false, salt: 10 }, { gap: 23, reach: 1050, size: 350, tall: 1, rock: false, salt: 14 }, { gap: 16, reach: 480, size: 160, tall: 0.86, rock: false, salt: 18 },
  { gap: 27, reach: 520, size: 180, tall: 1, rock: true, salt: 22 }, { gap: 15, reach: 300, size: 100, tall: 1, rock: false, salt: 26, low: true },
];
export type Plant = (x: number, y: number, z: number, scale: number, shape: number, turn: number, shade: number) => void;
/** Every plant of one sort whose foot stands in this box. */
export function plants(o: Sort, x0: number, z0: number, x1: number, z1: number, put: Plant) {
  const { gap, salt } = o, { w } = at, built = placesIn(x0 - 450, z0 - 450, x1 + 450, z1 + 450);
  for (let i = Math.floor(x0 / gap); i <= Math.floor(x1 / gap); i++) for (let j = Math.floor(z0 / gap); j <= Math.floor(z1 / gap); j++) {
    const x = (i + 0.08 + chance(i, j, salt) * 0.84) * gap, z = (j + 0.08 + chance(i, j, salt + 1) * 0.84) * gap; if (x < x0 || x >= x1 || z < z0 || z >= z1 || (Math.abs(x) < SIZE / 2 + 6 && Math.abs(z) < SIZE / 2 + 6)) continue;
    const luck = chance(i, j, salt + 2), pick = chance(i, j, salt + 3);
    if (luck > 0.94 || gone.size && gone.has(spot(x, z))) continue; const h = sample(x, z, 2.5, false); if (h < SEA + 0.6 || at.road < CLEAR + (o.low ? 3.5 : 7) || avenue(x, z) || at.span < CLEAR + 7) continue;
    if (built.length && taken(built, x, z)) continue;
    if (o.rock) {
      if (luck > w[MOUNTAINS] * 0.42 + w[CANYONS] * 0.2 + w[MOOR] * 0.16 + w[DESERT] * 0.05 + (w[FOREST] + w[LAKES]) * 0.05 + w[MEADOW] * 0.025) continue;
      const s = 0.7 + pick * pick * 3.6; if (Math.min(at.road, at.span) < CLEAR + 4 + s * 1.6) continue; put(x, h - s * 0.3, z, s, ROCK, pick * 40, (luck * 97) % 1); continue;
    }
    if (o.low) {
      if (luck > w[FOREST] * 0.3 + w[MEADOW] * 0.1 + w[MOOR] * 0.16 + w[MARSH] * 0.2 + w[LAKES] * 0.16 + w[DESERT] * 0.05 + w[CANYONS] * 0.1 + w[MOUNTAINS] * (h < 170 ? 0.12 : 0)) continue;
      const { kind } = at, k = (luck * 53) % 1, young = kind !== DESERT && kind !== CANYONS && pick < 0.4; put(x, h - 0.1, z, young ? 0.38 + 0.5 * k : 0.7 + 0.7 * k, young ? (kind === MOUNTAINS || kind === MOOR || pick < 0.2 ? PINE : LEAFY) : BUSH, pick * 40, (luck * 97) % 1); continue;
    }
    const wood = smooth(0.02, 0.4, noise(x / 290, z / 290, 49)), high = h > 150 ? Math.max(0, 1 - (h - 150) / 70) : 1;
    if (luck > w[FOREST] * 0.94 + w[MEADOW] * (0.04 + 0.6 * wood) + w[MOUNTAINS] * (0.12 + 0.6 * wood) * high + w[LAKES] * (0.16 + 0.4 * wood) + w[MARSH] * 0.14 + w[MOOR] * (0.02 + 0.2 * wood) + w[DESERT] * 0.05 + w[CANYONS] * 0.05 + w[FLATS] * 0.004) continue;
    const { kind } = at, steep = sample(x + 5, z, 2.5, false), aside = sample(x, z + 5, 2.5, false); if (Math.abs(steep - h) + Math.abs(aside - h) > 5) continue;
    const pines = kind === MOUNTAINS || kind === MOOR ? 0.95 : kind === FOREST ? 0.3 + 0.6 * smooth(-0.2, 0.2, noise(x / 350, z / 350, 50)) : kind === LAKES ? 0.35 : 0.12;
    const shape = kind === DESERT ? (pick < 0.8 ? CACTUS : BARE) : kind === CANYONS || kind === FLATS ? (pick < 0.5 ? BARE : CACTUS) : kind === MARSH && pick < 0.6 ? BARE : (pick * 7) % 1 < pines ? PINE : LEAFY, k = (luck * 53) % 1;
    put(x, h - 0.4, z, (shape === PINE ? 2.1 + 1.3 * k : shape === LEAFY ? 1.55 + 0.95 * k : shape === CACTUS ? 0.7 + 0.7 * k : 0.9 + 0.7 * k) * o.tall, shape, pick * 40, (luck * 97) % 1);
  }
}
/** How thick a trunk is, and how much of it is hard to drive through. */
export const trunk = (shape: number, s: number) => ({ r: (shape === CACTUS ? 0.75 : shape === BUSH ? 0.8 : 0.42) * s, h: (shape === CACTUS ? 5.5 : shape === BARE ? 6 : shape === BUSH ? 1.5 : 8) * s });

/** Poles with a wire stand along one side of every road, and give the eye something to measure by. */
export function poles(r: Road, put: (x: number, y: number, z: number, yaw: number, k: number) => void) {
  for (let i = r.lead + 5; i < r.x.length - 4; i += 5) {
    if (r.bridge[i] || r.bridge[i - 1]) continue; const u = r.x[i + 1] - r.x[i], w = r.z[i + 1] - r.z[i], l = Math.sqrt(u * u + w * w), x = r.x[i] - (w / l) * POLES, z = r.z[i] + (u / l) * POLES; if (Math.abs(x) < SIZE / 2 + 20 && Math.abs(z) < SIZE / 2 + 20) continue;
    const y = sample(x, z, 2.5, false); if (at.road < POLES - 1.5 || at.span < DECK_HALF + 2 || y < SEA || avenue(x, z)) continue; if (gone.size && gone.has(spot(x, z))) continue; put(x, y, z, Math.atan2(-w, u), i);
  }
}
export const POLE = 15;
/** How far from the middle of a road its poles, fences and signs stand: always clear of what a wide machine needs. */
const POLES = CLEAR + 5, FENCES = CLEAR + 3, SIGNS = CLEAR + 4.8;
/** Fences along the green stretches of a road, on the side without poles: two panels to a step. `half` is half the length of one. */
/** A signpost where each road sets out, telling where it goes. */
export function signs(r: Road, put: (x: number, y: number, z: number, yaw: number, back: boolean) => void) {
  for (const back of [false, true]) {
    const home = !r.from.i && !r.from.j, i = back ? r.x.length - 6 : home ? r.lead + 1 : 5, k = back ? -1 : 1, u = (r.x[i + 1] - r.x[i]) * k, w = (r.z[i + 1] - r.z[i]) * k, l = Math.sqrt(u * u + w * w); if (r.bridge[i] || r.bridge[i - 1]) continue;
    for (const s of [1, -1]) { const x = r.x[i] - (w / l) * SIGNS * s, z = r.z[i] + (u / l) * SIGNS * s, y = sample(x, z, 2.5, false); if (at.road < SIGNS - 0.8 || at.span < DECK_HALF + 4) continue; if (!(gone.size && gone.has(spot(x, z)))) put(x, y, z, Math.atan2(-w, u), back); break; } // where another road is in the way, on the other side
  }
}
export const FENCE = 1.5;
export function fences(r: Road, put: (x: number, y: number, z: number, yaw: number, half: number) => void) {
  for (let i = r.lead + 6; i < r.x.length - 7; i++) {
    const run = i - (i % 12); if (r.bridge[i] || r.bridge[i - 1] || r.bridge[i + 1] || i - run > 9 || chance(Math.round(r.x[run]), Math.round(r.z[run]), 54) > 0.34) continue;
    const u = r.x[i + 1] - r.x[i], w = r.z[i + 1] - r.z[i], l = Math.sqrt(u * u + w * w);
    for (const t of [0.25, 0.75]) {
      const x = r.x[i] + u * t + (w / l) * FENCES, z = r.z[i] + w * t - (u / l) * FENCES; if (Math.abs(x) < SIZE / 2 + 20 && Math.abs(z) < SIZE / 2 + 20 || gone.size && gone.has(spot(x, z))) continue;
      const y = sample(x, z, 2.5, false), { w: q } = at; if (y < SEA + 1 || at.road < FENCES - 1 || at.span < DECK_HALF + 3 || avenue(x, z) || q[MEADOW] + q[MOOR] + q[LAKES] + q[FLATS] * 0.3 < 0.7) continue; put(x, y, z, Math.atan2(-w, u), l / 4 + 0.05);
    }
  }
}
