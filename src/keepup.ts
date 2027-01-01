import { H } from './sim.ts';

/** Seconds of driving that a picture may be behind at most; what is further back is let go. */
const BEHIND = 0.06;
/** Milliseconds of computing that the steps of one picture may take, and the steps it always gets. */
const BUDGET = 24, LEAST = 2;

/** How many steps of driving go into each picture. On a computer that cannot keep up, time runs a little slower: otherwise a slow picture would ask for more steps, and those would make the next one slower still. */
export class Keepup {
  /** Seconds that are still to be worked out. */
  debt = 0; /** milliseconds one step takes, by and large */ cost = 0;
  /** Another picture, this much later. `times`: how many times as fast time goes. */
  due(dt: number, times = 1): number {
    this.debt = Math.min(this.debt + dt * times, BEHIND * times); let n = 0, rest = this.debt; while (rest >= H) { rest -= H; n++; }
    const most = Math.max(LEAST, Math.floor(BUDGET / Math.max(this.cost, 1e-3))); if (n > most) { n = most; this.debt = rest + n * H; } return n;
  }
  /** One of them is done. */
  done() { this.debt = Math.max(0, this.debt - H); }
  /** What they took together. One long step, as when something breaks, hardly counts. */
  took(ms: number, n: number) { if (n) this.cost += (Math.min(ms / n, this.cost ? this.cost * 2 : Infinity) - this.cost) * 0.1; }
}
