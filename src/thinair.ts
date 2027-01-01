import type { V3 } from './math.ts';
import { clamp, smooth } from './math.ts';
import { PARTS } from './parts.ts';
import type { Power } from './power.ts';

/**
 * What height does to air and weight. Up to LOW, which is higher than any mountain, nothing changes at all, so everything on and near the ground is as it always was.
 * From there the air gets thinner, by the same part for every stretch, as it really does; and the pull of the ground gets weaker, as that of a world does that is BIG studs from its middle to its face.
 * On a round world it would fall with the square of that distance, and a good rocket could leave for ever. This one is a flat roll of land, where it falls with the distance itself: so whatever goes up comes back, however fast it was.
 * Everything here is a share of what there is on the ground. Forces use it in sim.ts, rockets.ts and copter.ts, and forecasts in rocketfacts.ts, so that the two agree.
 */
export const LOW = 500, THIN = 3000, BIG = 6000;
/** From here the last of the air fades away, and above END there is none at all. */
export const FADES = 5000, END = 10000;
/** The physics engine lets nothing go faster than this. */
export const FASTEST = 400;
/** How far above LOW, beginning gently, so that there is no height at which anything jumps. */
export const above = (y: number) => { const d = y - LOW; return (d * d) / (d + 200); };
/** How thick the air is. */
export const airAt = (y: number) => (y > LOW ? Math.exp(-above(y) / THIN) * (1 - smooth(FADES, END, y)) : 1);
/** What wings, fins and blades still find to hold on to. They live from thick air, and lose twice as fast what drag loses once: so wings and propellers have a ceiling, and a rocket up there has to steer with its nozzle. */
export const gripOf = (air: number) => air * air;
/** How much is left of the weight. */
export const pullAt = (y: number) => (y > LOW ? BIG / (BIG + above(y)) : 1);
/**
 * The ground curves away below something fast. Seen from the ground that is a push up, which grows with the square of its speed along the ground, and a little speed along the ground taken when it rises and given back when it sinks.
 * Together they only turn its speed and never add to it. Returns by how much in a second, for each stud per second.
 */
export const bendAt = (y: number) => (y > LOW ? smooth(LOW, LOW + 1000, y) / (BIG + above(y)) : 0);
/** As fast as this along the ground, above the last of the air, and something falls past the ground for ever. In a world like this one it is the same at every height. */
export const roundSpeed = (g: number) => Math.sqrt(g * BIG);

/** Gravity for one step, on a speed: what falls, falls by this. Low down it is the same subtraction it has always been. */
export function fall(v: V3, y: number, g: number, H: number): V3 {
  if (y <= LOW) return [v[0], v[1] - g * H, v[2]]; const k = bendAt(y) * H, s = 1 - v[1] * k; return [v[0] * s, v[1] - g * pullAt(y) * H + (v[0] * v[0] + v[2] * v[2]) * k, v[2] * s];
}
/** The same for a thing that the physics engine pulls down by itself: takes back beforehand what is too much. */
export function relief(v: V3, y: number, g: number, H: number): V3 { if (y <= LOW) return v; const f = fall(v, y, g, H); return [f[0], f[1] + g * H, f[2]]; }

/** An engine that burns something needs air for it, and pulls that much less where there is less. Electric motors do not care. */
export const breathOf = (p: { id: string }, air: number) => (air === 1 || (PARTS[p.id].engine?.sound ?? 'electric') in ELECTRIC ? 1 : air);
const ELECTRIC = { electric: 1, bigelectric: 1, hub: 1, fast: 1, twinrotor: 1, race: 1 };
export const gasping = (p: Power, breath: number): Power => (breath === 1 ? p : { ...p, torque: p.torque * breath });
/** What is left of the lift of a balloon. Most of it is on a short leash, so that an airship stays over the meadow; but the last of it goes only as the air does, so one that carries next to nothing for its balloons rises far beyond the clouds. */
export const floatAt = (y: number) => Math.max(clamp(1.15 - y / 90, 0, 1), LOOSE * airAt(y));
const LOOSE = 0.3;
