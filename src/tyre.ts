import { clamp } from './math.ts';
import type { PartDef } from './parts.ts';
import { TYRES, give as air } from './tyres.ts';

/**
 * How tyres hold on. Below a small slip a tyre bites, with more grip the less it slides; past that it lets go
 * and slides on what is left, until it slows down enough to catch again. A tyre has one amount of grip to share:
 * one that is spinning or locked has little left to hold the car sideways.
 */
export const GRIP = 1.12, STEER_GRIP = 1.35;
/** What is left of the grip while sliding, and the slip in studs per second at which half of the rest is gone. */
const SLIDING = 0.76, LETS_GO = 2.6;
/** Rolling along, a tyre has to point a little aside of where it is going before it pushes sideways, and creep a little before it pulls. */
const SIDE_GIVE = 0.1, PULL_GIVE = 0.015;
/** Part of its load that a rolling tyre pushes back with. */
export const ROLLING = 0.022;

export const bite = (peak: number, slip: number) => peak * (SLIDING + (1 - SLIDING) / (1 + (slip / LETS_GO) ** 2));
/** How much a tyre gives way, along and across, as the compliance of its two solver rows. `along` and `across` are its slip speeds now, `pace` how fast it rolls. */
export function give(load: number, peak: number, along: number, across: number, pace: number): { pull: number; side: number } {
  const mu = bite(peak, Math.hypot(along, across)), l = Math.max(load, 1);
  return { pull: (Math.min(PULL_GIVE * pace, 1) + Math.max(0, across - 0.3) / mu) / l, side: (Math.min(SIDE_GIVE * pace, 1) + Math.max(0, along - 0.3) / mu) / l };
}
/** Brake force as a part of the load. Pulling the brake while steering locks the back wheels, which swings the tail round. */
export const braking = (steers: boolean, steer: number, others: boolean) => (!others || !steer ? 0.85 : steers ? 0.15 : 2.6);

/** Sprung hubs and plain axles: bounces per second, damping, and how far the wheel can move. */
export const HUB = { bounce: 1.4, damp: 0.36, reach: 0.85 }, PLAIN = { bounce: 3.6, damp: 0.7, reach: 0.45 };
/** Near the end of its travel everything pushes back harder and harder. */
export const bumpStop = (pen: number, reach: number) => { const far = Math.max(0, pen - reach * 0.6); return clamp((far / reach) * 4, 0, 3) * far; };
/** The same for one particular wheel: its tyre springs too, and the larger it is the further. */
export function springOf(w: NonNullable<PartDef['wheel']>, hub: boolean): { bounce: number; damp: number; reach: number } {
  const T = TYRES[w.tyre], a = air(w.r); if (hub) return { bounce: HUB.bounce * T.hub, damp: HUB.damp * (0.5 + 0.5 * T.damp), reach: HUB.reach };
  return { bounce: PLAIN.bounce * T.bounce * a.bounce, damp: PLAIN.damp * T.damp, reach: PLAIN.reach * T.reach * a.reach };
}
