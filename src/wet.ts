import { waterLevel } from './land.ts';
import { POND, SIZE, floorAt, frame } from './world.ts';

/** How high water stands at this place, as the physics counts it, or null where it is dry. `ground` is the height of the ground there, if it is known. */
export function waterAt(x: number, z: number, ground = floorAt(x, z)): number | null {
  const home = !frame.x && !frame.z && Math.max(Math.abs(x), Math.abs(z)) < SIZE / 2; if (home) return ground < POND.level && Math.hypot(x - POND.x, z - POND.z) < POND.r * 1.45 ? POND.level : null;
  const level = waterLevel(x + frame.x, z + frame.z); return ground < level ? level : null;
}
