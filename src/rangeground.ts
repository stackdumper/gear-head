import { lerp, smooth } from './math.ts';

/** Where the firing range lies: a level strip south-west of the meadow, where no road comes in any world. It starts at the firing line and runs away from home. `u` counts studs from that line, `v` studs to the side. */
export const RANGE = { x: -190, z: 155, long: 352, half: 40, before: 14 }, DX = -Math.SQRT1_2, DZ = Math.SQRT1_2;
/** Turns something that faces +X so that it faces down the range. */
export const RANGE_YAW = Math.atan2(-DZ, DX);
export const onRange = (u: number, v: number): [number, number] => [RANGE.x + u * DX - v * DZ, RANGE.z + u * DZ + v * DX];
/** The other way round: how far down the range, and how far aside. */
export const fromRange = (x: number, z: number): [number, number] => { const a = x - RANGE.x, b = z - RANGE.z; return [a * DX + b * DZ, -a * DZ + b * DX]; };
/** How far outside the strip. */
export function offRange(x: number, z: number) { const [u, v] = fromRange(x, z), a = Math.max(-RANGE.before - u, u - RANGE.long, 0), b = Math.max(Math.abs(v) - RANGE.half, 0); return Math.hypot(a, b); }
/** The land there: level, with banks that rise to whatever lies around, and nothing changed right beside the meadow. */
export function levelled(x: number, z: number, h: number) {
  if (x > -140 || z < 60 || x < -620 || z > 580) return h; const d = offRange(x, z), wide = 16 + Math.min(Math.abs(h) * 2, 60); if (d >= wide) return h;
  return lerp(h, lerp(0, h, smooth(0, wide, d)), smooth(2, 24, Math.max(-150 - x, z - 150)));
}
/** The way there from the bench, past trees, skittles and lanterns. A sign stands at each bend. */
export const WAY: [number, number][] = [[-14, 12], [-25, 31], [-64, 37], [-98, 51], [-141, 77], [-149, 113], onRange(-6, 0)];
const offWay = (x: number, z: number) => { let d = 99; for (let i = 1; i < WAY.length; i++) { const [a, b] = WAY[i - 1], u = WAY[i][0] - a, w = WAY[i][1] - b, t = Math.max(0, Math.min(1, ((x - a) * u + (z - b) * w) / (u * u + w * w))); d = Math.min(d, Math.hypot(a + u * t - x, b + w * t - z)); } return d; };
/** Nothing grows here. */
export const mown = (x: number, z: number) => x < -100 && z > 40 && x > -500 && z < 480 && (offRange(x, z) < 8 || x > -210 && z < 180 && offWay(x, z) < 8);
