/** Slower than this and a slow computer is asked for less: about 46 frames a second. */
const SLOW = 1 / 46, FEW = 0.75;

/** Finds, once, what this computer can draw smoothly. It only ever goes down, so the picture never flickers between levels:
 *  first fewer pixels, but not fewer than the screen has points; then smaller shadows and less grass far off; then fewer pixels still.
 *  If fewer pixels did not make it faster they were not the trouble (or the screen itself is slow), so they are given back and left alone. */
export class Quality {
  /** Share of the best sharpness in use, from 0 to 1. */
  share = 1; trimmed = false;
  private time = 0; private frames = 0; private skip = 150; private pixels = true; private tried: { share: number; mean: number } | null = null; private full: () => number;
  /** `full`: the best pixel ratio for this window. */
  constructor(full: () => number) { this.full = full; }
  /** How long the last frame took. Says whether something changed. */
  frame(gap: number, hidden: boolean): boolean {
    if (gap > 0.25 || hidden) { this.time = this.frames = 0; return false; } // a pause, not a slow frame
    if (this.skip > 0) { this.skip--; return false; } // still loading, or still settling after a change
    this.time += gap; if (++this.frames < 60) return false;
    const mean = this.time / this.frames, { tried } = this; this.time = this.frames = 0; this.tried = null;
    if (tried && mean > tried.mean * 0.93) { this.pixels = false; this.share = tried.share; this.skip = 20; return true; }
    if (mean < SLOW) return false;
    const now = this.full() * this.share, least = this.trimmed ? FEW : Math.min(1, now);
    if (this.pixels && now > least + 0.01) { this.tried = { share: this.share, mean }; this.share = Math.max(least, now * Math.min(0.85, Math.max(0.55, Math.sqrt(0.0165 / mean)))) / this.full(); }
    else if (!this.trimmed) this.trimmed = true; else return false;
    this.skip = 20; return true;
  }
}
