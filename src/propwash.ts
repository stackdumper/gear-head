import type { Blown } from './air.ts';
import type { V3 } from './math.ts';
import { clamp, dot, mul, sub, len } from './math.ts';

/**
 * Prop wash: a propeller that sinks about as fast as it blows the air down stays in its own wind. It finds less to hold on to, a little less here and a
 * little more there from one moment to the next, and the machine shakes. Going sideways brings it into clean air, and so does sinking much faster.
 * Only machines that are flown by hand feel it. Hold stays as calm as it always was.
 */
export class PropWash {
  private seed = 1; private noise = new Map<number, number>();
  private dice() { this.seed = (this.seed * 48271) % 2147483647; return this.seed / 1073741823.5 - 1; }
  /** How deep in its own wind it is, from 0 to 1: `sinks` and `aside` are its speeds, and `wash` is how fast the air goes down through it. */
  static deep(sinks: number, aside: number, wash: number) { const w = Math.max(wash, 1), x = sinks / w; return clamp((x - 0.25) / 0.45, 0, 1) * clamp((2.1 - x) / 0.8, 0, 1) * Math.exp(-((aside / (1.1 * w)) ** 2)); }
  stir(uid: number, go: Blown, wind: V3, axis: V3, H: number): Blown {
    const along = dot(wind, axis), way = Math.sign(go.thrust) || 1, deep = PropWash.deep(-along * way, len(sub(wind, mul(axis, along))), Math.abs(go.wash) / 2), n = (this.noise.get(uid) ?? 0) + (this.dice() * 2.6 - (this.noise.get(uid) ?? 0)) * Math.min(1, H / 0.035); this.noise.set(uid, n);
    if (deep < 0.01) return go; const k = clamp(1 - deep * (0.2 + 0.6 * n), 0.35, 1.15); return { ...go, thrust: go.thrust * k, grip: go.grip * k };
  }
}
