import type { Heard } from './hearing.ts';
import { clamp, smooth } from './math.ts';
import type { Mixer } from './mixer.ts';
import { Loop } from './mixer.ts';
import { PACE } from './noises.ts';

/** Everything that goes on while driving, apart from the engines: tyres on their ground, sliding, wind, teeth, chains, tracks, propellers, water. */
export class RoadSound {
  private hum: Loop; private rush: Loop; private grit: Loop; private squeal: Loop; private scrape: Loop; private wind: [Loop, Loop]; private brake: Loop; private mesh: Loop; private chain: Loop; private track: Loop; private tick: Loop; private fan: Loop; private wash: Loop; private gust = 0; private clock = 0;
  constructor(m: Mixer) {
    /* like the engines, all of this goes on for hours */ const l = (...a: ConstructorParameters<typeof Loop> extends [Mixer, infer K, infer B, ...infer R] ? [K, B, ...R] : never) => new Loop(m, ...a);
    this.hum = l('pink', 'effects', 'bandpass', 150, 0.5); this.rush = l('pink', 'effects', 'bandpass', 1500, 0.55); this.grit = l('grit', 'effects', 'highpass', 500, 0.5); this.squeal = l('squeal', 'effects', 'lowpass', 3200, 0.5); this.scrape = l('pink', 'effects', 'bandpass', 1200, 0.7);
    this.wind = [l('pink', 'effects', 'bandpass', 400, 0.55, -0.7), l('pink', 'effects', 'bandpass', 430, 0.55, 0.7)]; this.brake = l('pink', 'effects', 'bandpass', 2900, 1.6); this.mesh = l('mesh', 'effects', 'lowpass', 3000, 0.5); this.chain = l('chain', 'effects', 'highpass', 300, 0.5); this.track = l('track', 'effects', 'lowpass', 5000, 0.5); this.tick = l('ratchet', 'effects', 'highpass', 500, 0.5); this.fan = l('propeller', 'effects', 'lowpass', 2600, 0.5); this.wash = l('water', 'effects', 'highpass', 150, 0.5);
  }
  set(h: Heard, dt: number) {
    const { ground: g } = h, v = h.speed; this.clock += dt; const c = this.clock; this.gust += (0.5 + 0.28 * Math.sin(c * 0.9) + 0.22 * Math.sin(c * 2.3 + 1) - this.gust) * Math.min(1, dt * 2);
    const roll = h.roll; this.hum.set(roll * g.hum * 1.5, 0.7 + 0.4 * roll, g.humTo * (0.45 + 0.75 * roll)); this.rush.set(roll ** 1.4 * g.hiss * 0.5, 1, g.hissAt * (0.65 + 0.6 * roll)); this.grit.set(g.grit * (smooth(0.03, 0.8, roll) * 0.34 + h.skid * 0.3), 0.55 + 0.75 * roll);
    // A tyre sings lower the harder it slides.
    this.squeal.set(h.skid ** 1.2 * g.squeal * 0.3, clamp(1.12 - h.slide * 0.012, 0.74, 1.12), 2200 + 1500 * h.skid); this.scrape.set(h.skid * g.scrape * 0.62 * (0.4 + 0.6 * smooth(2, 26, h.slide)), 1, g.scrapeAt * (0.75 + 0.5 * h.skid));
    const w = h.wind * (0.8 + 0.4 * this.gust), at = 240 + 620 * h.wind; this.wind[0].set(w * 0.5, 0.93, at * (0.85 + 0.3 * this.gust)); this.wind[1].set(w * 0.5, 1.05, at * (1.15 - 0.25 * this.gust));
    this.brake.set(h.brake * (1 - h.skid) * 0.12, 1, 2100 + 45 * Math.min(40, v)); this.mesh.set(h.whine * 0.085, h.whineAt / PACE.mesh, 900 + 1.7 * h.whineAt); this.chain.set(h.chain * 0.1, clamp((h.chainAt * 1.6) / PACE.chain, 0.45, 2.1)); this.tick.set(h.tick * 0.085, clamp(h.tickAt / PACE.ratchet, 0.12, 2)); this.fan.set(Math.min(1.2, h.propeller ** 1.4) * 0.27, clamp(h.propellerAt / PACE.propeller, 0.15, 2.4), 700 + 2300 * Math.min(1, h.propeller)); this.wash.set(h.water * 0.55, 0.8 + 0.35 * h.water);
  }
  /** Links over their wheels. Goes quiet by itself when nobody calls. */
  links(speed: number) { const v = Math.abs(speed); this.track.set(v < 0.4 ? 0 : 0.055 + 0.13 * smooth(0, 34, v), clamp((1.4 + v / 1.9) / PACE.track, 0.18, 1.9), 2600 + 90 * Math.min(30, v)); }
  hush() { for (const l of [this.hum, this.rush, this.grit, this.squeal, this.scrape, ...this.wind, this.brake, this.mesh, this.chain, this.track, this.tick, this.fan, this.wash]) l.set(0); }
}
