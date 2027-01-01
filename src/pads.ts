import { CLEAR, sample, at, waterLevel, world } from './land.ts';
import { inHollow } from './park.ts';
import { placesIn, taken } from './places.ts';
import { SORTS, plants } from './plants.ts';
import { offRange } from './rangeground.ts';

/** Landing pads: painted rings far out in the land, to come down on by rocket. Each world has its own, in open and level spots. */
export interface Pad { far: number; x: number; z: number; /** height of the ground in its middle */ y: number }
export const PAD = 14, FARS = [240, 500, 900, 1500];
const open = (x: number, z: number, strict: number): number | null => {
  if (inHollow(x, z) || offRange(x, z) < 40 || taken(placesIn(x - 450, z - 450, x + 450, z + 450), x, z)) return null; let low = 1e9, high = -1e9;
  for (let i = 0; i < 9; i++) { const a = (i * Math.PI) / 4, r = i < 8 ? PAD : 0, h = sample(x + Math.cos(a) * r, z + Math.sin(a) * r, 2.5, false); if (at.road < CLEAR + 6 || at.span < CLEAR + 12) return null; low = Math.min(low, h); high = Math.max(high, h); }
  if (high - low > strict || low < waterLevel(x, z) + 2) return null; let clear = true; for (const s of SORTS) { plants(s, x - PAD - 3, z - PAD - 3, x + PAD + 3, z + PAD + 3, (px, _y, pz) => { if (Math.hypot(px - x, pz - z) < PAD + 2) clear = false; }); if (!clear) return null; } return (low + high) / 2;
};
let kept: Pad[] = [], of: number | null = null;
/** Found once for each world: round the circle from where the last one was, until a spot will do. */
export function padsNow(): Pad[] {
  if (of === world()) return kept; of = world(); kept = []; FARS.forEach((far, k) => {
    for (const strict of [2, 3.5, 5]) for (let i = 0; i < 140; i++) { const a = 0.9 + k * 2.1 + i * 0.39, d = far * (1 + 0.0006 * i), x = Math.round(Math.cos(a) * d), z = Math.round(Math.sin(a) * d), y = open(x, z, strict); if (y !== null) { kept.push({ far, x, z, y }); return; } }
  }); return kept;
}
/** The pad that somebody came down on, and how far from its middle. */
export function landedOn(x: number, z: number): { pad: Pad; off: number } | null { for (const pad of padsNow()) { const off = Math.hypot(x - pad.x, z - pad.z); if (off < PAD) return { pad, off }; } return null; }
