import type { V3 } from './math.ts';
import { LINK, ROAD, TURN, groundAt } from './world.ts';

/** Where the lap line crosses the lane: a clear straight, out of the way of errands and take-offs. */
export const START = 54;
const N = ROAD.length;
export const LINE = (() => { const [x, z] = ROAD[START], [u, w] = ROAD[START + 1], l = Math.hypot(u - x, w - z); return { x, z, dx: (u - x) / l, dz: (w - z) / l, y: groundAt(x, z), half: 10 }; })();
export const ARCH: V3[] = [-1, 1].map(s => { const x = LINE.x - LINE.dz * LINE.half * s, z = LINE.z + LINE.dx * LINE.half * s; return [x, groundAt(x, z), z]; });

/** The way round, taking the bend instead of the ramp. */
export const CIRCUIT: [number, number][] = [...ROAD.slice(START, TURN.from), ...LINK, ...ROAD.slice(TURN.to, START)];

export type LapEvent = { kind: 'start' } | { kind: 'lap'; time: number } | { kind: 'left' } | null;
const turn = (d: number) => ((d + N * 1.5) % N) - N / 2;
/** Times laps of the lane, either way round. Wandering off or skipping a piece simply stops the clock. */
export class Lap {
  time = 0; running = false;
  /** lane samples covered since the line; negative when going the other way */
  private gone = 0; private last: number | null = null; private off = 0;
  reset() { this.time = 0; this.running = false; this.gone = 0; this.last = null; this.off = 0; }
  update(dt: number, x: number, z: number): LapEvent {
    let best = Infinity, near = 0;
    for (let i = 0; i < N; i++) { const d = (ROAD[i][0] - x) ** 2 + (ROAD[i][1] - z) ** 2; if (d < best) { best = d; near = i; } }
    if (this.running) this.time += dt;
    if (best > 11 * 11) { this.off += dt; if (!this.running) { this.last = null; return null; } if (this.off > 3) { this.reset(); return { kind: 'left' }; } return null; }
    this.off = 0;
    const at = (near - START + N) % N, step = this.last === null ? 0 : turn(at - this.last), was = this.last; this.last = at;
    if (was === null || !step) return null;
    if (Math.abs(step) > N * 0.23) { if (!this.running) return null; this.reset(); this.last = at; return { kind: 'left' }; }
    if (this.running) {
      this.gone += step;
      if (Math.abs(this.gone) >= N) { const time = this.time; this.time = 0; this.gone -= Math.sign(this.gone) * N; return { kind: 'lap', time }; }
      return null;
    }
    if (was + step < N && was + step >= 0) return null; // has not crossed the line yet
    this.running = true; this.time = 0; this.gone = step > 0 ? at : at - N; return { kind: 'start' };
  }
}
export const clockText = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

/** Rings to fly through, in any order, on one outing. */
export const RING_R = 7;
export const RINGS: { pos: V3; yaw: number }[] = Array.from({ length: 8 }, (_, i) => {
  const a = -0.35 - (i / 8) * Math.PI * 2, r = 70, x = Math.cos(a) * r, z = Math.sin(a) * r;
  return { pos: [x, 18 + [0, 3, 5, 6, 5, 4, 2, 0][i], z] as V3, yaw: -a };
});
export class RingRun {
  hit = new Set<number>();
  reset() { this.hit.clear(); }
  update(p: V3): number { for (let i = 0; i < RINGS.length; i++) if (!this.hit.has(i)) { const q = RINGS[i].pos; if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < RING_R) { this.hit.add(i); return i; } } return -1; }
}
