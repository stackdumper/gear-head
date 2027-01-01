import type { Part } from './build.ts';
import { defOf } from './build.ts';
import type { Machine } from './drivetrain.ts';
import { HELM_ANGLES } from './gearparts.ts';
import { clamp } from './math.ts';
import type { Sense } from './steering.ts';

/** A steering motor: it takes its shaft to an angle and holds it there, instead of just turning. Which way is left follows from what it moves; see steering.ts. */
export const HELM_TORQUE = 800;
/** How fast wheels swing round, and a shaft that turns something else. */
const SWING = 2.6; export const PACE = 5;
export interface Helm { part: Part; node: number; sign: number; /** how far a wheel swings for one radian of the shaft; 0 when it steers none */ gain: number; most: number; goal: number }
export const isHelm = (p: { id: string }) => !!defOf(p).helm;
export const helmReach = (p: Part) => (HELM_ANGLES[p.tune ?? 0] * Math.PI) / 180;
export const fitHelms = (m: Machine, sense: Map<number, Sense>): Helm[] => m.parts.filter(p => isHelm(p)).map(part => {
  const s = sense.get(part.uid); return { part, node: m.shaft(part.uid, 0), sign: (s?.sign ?? 1) * (part.spin === 'ccw' ? -1 : 1), gain: s?.gain ?? 0, most: helmReach(part), goal: 0 };
});
/** Moves its goal and says what the shaft has to do in this step. `wheels` is how far wheels may turn at this speed, `pace` how quickly. */
export function helmRow(h: Helm, angle: number, held: number, wheels: number, pace: number, H: number) {
  const steers = h.part.channel === 'steer' && h.gain > 0, far = steers ? Math.min(h.most, wheels / h.gain) : h.most, most = (h.gain > 0 ? Math.min(9, (SWING * (steers ? pace : 1)) / h.gain) : PACE) * H, move = clamp(held * h.sign * far - h.goal, -most, most);
  h.goal += move; return { bias: clamp((angle - h.goal) * 20, -8, 8) - move / H, lo: -HELM_TORQUE * H, hi: HELM_TORQUE * H };
}
