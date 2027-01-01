import type { V3 } from './math.ts';

/** How high and how far a flight went, told once it is over. */
export interface Flown { high: number; far: number; fast: number; gentle: boolean; landed: boolean; at: V3 }
/** Keeps an eye on one flight at a time: it begins with rocket power well above the ground, and ends when the machine is down again. */
export class FlightLog {
  /** above the ground now, and the most in this flight */ up = 0; top = 0; fast = 0; flying = false; private from: V3 | null = null; private at: V3 = [0, 0, 0]; private low = 0; private down = 0; private fell = 0;
  reset() { this.flying = false; this.up = this.top = this.fast = this.down = 0; this.from = null; }
  /** The world is counted from another point now. */
  shift(x: number, z: number) { if (this.from) this.from = [this.from[0] + x, this.from[1], this.from[2] + z]; }
  /** A long piece may stand on its end, with its middle well above the ground: that is down too, once it is quite still. */
  update(dt: number, at: V3, ground: number, speed: number, pushed: boolean): Flown | null {
    if (![...at, ground, speed].every(Number.isFinite)) return null; this.up = at[1] - ground; if (!this.flying) { if (this.up < 8 || !pushed) { if (this.up < 8) this.from = at; return null; } this.flying = true; this.top = this.fast = this.down = 0; this.low = this.from?.[1] ?? at[1]; this.from ??= at; }
    this.top = Math.max(this.top, at[1] - this.low); this.fast = Math.max(this.fast, speed); if (speed > 4) this.fell = speed; this.down = this.up < 8 && speed < 1.5 || this.up < 40 && speed < 0.15 && !pushed ? this.down + dt : 0; if (this.down < 1) return null;
    this.at = at; return this.end(true);
  }
  /** The flight is over, or broken off. Null if there was none. */
  end(landed: boolean): Flown | null { const at = this.at, out = this.flying ? { high: this.top, far: Math.hypot(at[0] - this.from![0], at[2] - this.from![2]), fast: this.fast, gentle: this.fell < 9, landed, at } : null; this.reset(); return out; }
}

/** The height record. During a flight it is written down every second, so that closing the page loses nothing. What is said at the end compares with the record from before that flight. */
export class HeightRecord {
  private had: number | null = null; private wait = 0; private best = 0; private read: () => number; private write: (high: number) => void;
  constructor(read: () => number, write: (high: number) => void) { this.read = read; this.write = write; this.look(); }
  /** The same game may be open on another page, and have gone higher there. */
  private look() { const n = this.read(); if (n > this.best) this.best = n; return this.best; }
  /** The record as it was before the flight that is going on. */
  get before() { return this.had ?? this.best; }
  /** `high`: the most so far in this flight. `now` does not wait for the next second. */
  during(dt: number, high: number, now = false) { this.had ??= this.look(); this.wait -= dt; if (!now && this.wait > 0) return; this.wait = 1; this.save(high); }
  private save(high: number) { if (high >= 15 && high > this.look()) { this.best = Math.round(high * 10) / 10; this.write(this.best); } }
  /** The flight is over. */
  end(high: number): { had: number; best: boolean } { const had = this.had ?? this.look(); this.save(high); this.had = null; this.wait = 0; return { had, best: high >= 15 && high > had }; }
}
