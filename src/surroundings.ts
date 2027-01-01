import { CANYONS, DESERT, FLATS, FOREST, KINDS, LAKES, MARSH, MEADOW, MOOR, MOUNTAINS, at, lie, sample } from './land.ts';
import { clamp, lerp, smooth } from './math.ts';
import type { Mixer } from './mixer.ts';
import { Loop } from './mixer.ts';
import type { ShotName } from './noises.ts';
import { POND, SIZE, frame } from './world.ts';

/** Who may be heard where: how often a minute by day and by night, for every region in the order of `KINDS`, and how loud. */
interface Caller { day: number[]; night: number[]; loud: number; near?: boolean; /** only beside water */ wet?: boolean }
const nowhere = KINDS.map(() => 0), here = (o: Partial<Record<number, number>>) => nowhere.map((_, i) => o[i] ?? 0);
export const CALLERS: Partial<Record<ShotName, Caller>> = {
  finch: { day: here({ [MEADOW]: 2.4, [FOREST]: 3, [LAKES]: 1.5 }), night: nowhere, loud: 0.03 },
  tit: { day: here({ [MEADOW]: 2.2, [FOREST]: 3.4, [MARSH]: 0.8 }), night: nowhere, loud: 0.028 },
  blackbird: { day: here({ [MEADOW]: 1.6, [FOREST]: 2, [LAKES]: 1.4, [MARSH]: 1 }), night: here({ [MEADOW]: 0.3, [FOREST]: 0.4 }), loud: 0.034 },
  lark: { day: here({ [MEADOW]: 0.9, [MOOR]: 2.2, [FLATS]: 0.3 }), night: nowhere, loud: 0.022 },
  hawk: { day: here({ [MOUNTAINS]: 0.7, [CANYONS]: 0.8, [DESERT]: 0.5, [MOOR]: 0.3 }), night: nowhere, loud: 0.026 },
  owl: { day: nowhere, night: here({ [FOREST]: 1.3, [MEADOW]: 0.5, [LAKES]: 0.4, [MOUNTAINS]: 0.3 }), loud: 0.05 },
  frog: { day: here({ [MARSH]: 3 }), night: here({ [MARSH]: 22, [LAKES]: 8, [MEADOW]: 9 }), loud: 0.03, wet: true },
};
/** Three crickets, each in its own place and its own time. */
const CRICKETS = [{ pan: -0.75, every: 0.9, rate: 1 }, { pan: 0.6, every: 1.25, rate: 0.93 }, { pan: 0.15, every: 1.7, rate: 1.08 }], CHIRP = here({ [MEADOW]: 1, [FOREST]: 0.6, [LAKES]: 0.8, [MARSH]: 0.7, [MOOR]: 0.7, [DESERT]: 0.6, [CANYONS]: 0.4 });
const BREEZE = [0.5, 0.75, 1.15, 0.7, 0.85, 0.75, 0.6, 0.5, 1.2];
/** How often this one is heard now, in calls a minute. `w` is how much of each region there is, `water` how near it is. */
export const callsOf = (c: Caller, w: ArrayLike<number>, dusk: number, water: number) => { let n = 0; for (let i = 0; i < KINDS.length; i++) n += w[i] * lerp(c.day[i], c.night[i], smooth(0.35, 0.75, dusk)); return n * (c.wet ? water : 1); };

/** A light sense of place. Nothing here is on a loop that could be noticed: every voice waits for as long as it likes. */
export class Surroundings {
  private m: Mixer; private breeze: [Loop, Loop]; private stream: Loop; private w = new Float64Array(KINDS.length); private next = 0; private probe = 0; private near = 0; private wet = 0; private wetAt = 0; private best = 0; private bestAt = 0; private high = 0; private gust = 0.5; private aim = 0.5; private left = 0; private due = CRICKETS.map(c => c.every); private sings = 6;
  constructor(m: Mixer) { this.m = m; this.w[MEADOW] = 1; this.breeze = [new Loop(m, 'pink', 'around', 'bandpass', 300, 0.45, -0.8), new Loop(m, 'pink', 'around', 'bandpass', 340, 0.45, 0.8)]; this.stream = new Loop(m, 'water', 'around', 'highpass', 200, 0.4); }
  /** `x`, `z` as the physics counts them; `far` is how far away the camera is and `yaw` where it stands; `noise` how much else there is to hear, from 0 to 1. */
  update(dt: number, x: number, z: number, yaw: number, dusk: number, noise: number) {
    x += frame.x; z += frame.z; const { w, m } = this; if ((this.next -= dt) < 0) { this.next = 0.5; const home = Math.max(Math.abs(x), Math.abs(z)) < SIZE / 2, h = home ? 0 : sample(x, z, 45, false); if (home) { at.w.fill(0); at.w[MEADOW] = 1; } else lie(); let sum = 0; for (const q of at.w) sum += q; for (let i = 0; i < w.length; i++) w[i] = sum ? at.w[i] / sum : i === MEADOW ? 1 : 0; this.high = smooth(80, 420, h); }
    // Water is looked for in one direction at a time, near and further off.
    if (this.probe % 3 === 0) { const k = (this.probe / 3) % 16, a = (k % 8) * (Math.PI / 4), r = k < 8 ? 14 : 38, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, home = Math.max(Math.abs(px), Math.abs(pz)) < SIZE / 2, is = home ? 0 : sample(px, pz, 45, false) < at.water ? (k < 8 ? 1 : 0.45) : 0; if (is > this.best) { this.best = is; this.bestAt = a; } if (k === 15) { this.wet = this.best; if (this.best) this.wetAt = this.bestAt; this.best = 0; } } this.probe++;
    const pond = clamp(1 - (Math.hypot(x - POND.x, z - POND.z) - POND.r) / 34, 0, 1), wet = Math.max(this.wet, pond), side = pond >= this.wet && pond ? Math.atan2(POND.z - z, POND.x - x) : this.wetAt; this.near += (wet - this.near) * Math.min(1, dt * 1.2); this.stream.set(this.near ** 1.6 * 0.036, 0.92, 260, sideOf(Math.cos(side), Math.sin(side), yaw) * 0.7);
    if ((this.left -= dt) < 0) { this.left = 2 + 5 * Math.random(); this.aim = Math.random(); } this.gust += (this.aim - this.gust) * Math.min(1, dt * 0.5); let blow = 0; for (let i = 0; i < w.length; i++) blow += w[i] * BREEZE[i]; blow = Math.min(1.8, blow + this.high) * (0.45 + 0.9 * this.gust) * (1 - 0.25 * dusk); const hz = 230 + 260 * this.gust + 200 * this.high; this.breeze[0].set(0.065 * blow, 0.9, hz); this.breeze[1].set(0.065 * blow, 1.04, hz * 1.2);
    // Birds do not sing next to a roaring engine.
    const shy = clamp(1 - noise * 1.2, 0, 1); if ((this.sings -= dt) < 0) { this.sings = 0.25; if (shy > 0.05) for (const n in CALLERS) { const c = CALLERS[n as ShotName]!; if (Math.random() < (callsOf(c, w, dusk, this.near) * shy * 0.25) / 60) { const far = 0.35 + 0.65 * Math.random(); m.play(n as ShotName, { bus: 'around', level: c.loud * far * 1.35, pan: 1.7 * Math.random() - 0.85, rate: 0.93 + 0.14 * Math.random() }); } } }
    const night = smooth(0.45, 0.9, dusk); if (night) { let k = 0; for (let i = 0; i < w.length; i++) k += w[i] * CHIRP[i]; k *= night * (0.3 + 0.7 * shy); CRICKETS.forEach((c, i) => { if ((this.due[i] -= dt) > 0) return; this.due[i] = c.every * (0.85 + 0.3 * Math.random()) + (Math.random() < 0.07 ? 3 + 6 * Math.random() : 0); m.play('cricket', { bus: 'around', level: 0.03 * k * (0.7 + 0.3 * Math.random()), pan: c.pan, rate: c.rate }); }); }
  }
}
/** Left or right, from -1 to 1, of something that lies that way, for a camera that stands at `yaw` from what it looks at. */
export const sideOf = (dx: number, dz: number, yaw: number) => clamp((dx * Math.sin(yaw) - dz * Math.cos(yaw)) / (Math.hypot(dx, dz) || 1), -1, 1);
