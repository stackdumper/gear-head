import { softAt, spot } from './soft.ts';
import { clamp, smooth } from './math.ts';
import { ROUND, turn } from './round.ts';

/**
 * What wheels leave behind in soft ground. The land is divided into plots of ten studs, each with a small grid of its own, made when something first drives there.
 * There is room for `MOST` plots; past that the one driven over longest ago closes up again, so a long drive costs no more than a short one.
 */
export const PLOT = 10, FINE = 0.5, MANY = PLOT / FINE, MOST = 1800;
/** Steps to a stud in the stored depths. */
const UNIT = 16000;
export interface Plot { i: number; j: number; /** how far the ground is down */ rut: Uint16Array; /** how much of that was churned to soup and holds nothing up */ dug: Uint16Array; /** mud pushed up beside it */ heap: Uint16Array; /** goes up with every change */ version: number; last: number; sand: boolean }
/** Plots that go once round. However often somebody has been round, a plot is the same one. */
const ALL = ROUND / PLOT, key = (i: number, j: number) => (turn(i, ALL) + 0x8000) * 0x10000 + turn(j, ALL) + 0x8000;

export class Ruts {
  plots = new Map<number, Plot>(); /** goes up when plots come or go */ version = 0; private beat = 0;
  clear() { this.plots.clear(); this.version++; }
  plot(i: number, j: number) { return this.plots.get(key(i, j)); }
  private open(i: number, j: number): Plot {
    const k = key(i, j); let p = this.plots.get(k); if (p) { p.last = ++this.beat; return p; }
    if (this.plots.size >= MOST) { const old = [...this.plots].sort((a, b) => a[1].last - b[1].last).slice(0, MOST >> 4); for (const [q] of old) this.plots.delete(q); }
    const n = MANY * MANY; this.plots.set(k, p = { i: turn(i, ALL), j: turn(j, ALL), rut: new Uint16Array(n), dug: new Uint16Array(n), heap: new Uint16Array(n), version: 0, last: ++this.beat, sand: spot.sand }); this.version++; return p;
  }
  private look(x: number, z: number, of: 'rut' | 'dug' | 'heap') { const a = Math.floor(x / FINE), b = Math.floor(z / FINE), i = Math.floor(a / MANY), j = Math.floor(b / MANY), p = this.plots.get(key(i, j)); return p ? p[of][(a - i * MANY) * MANY + b - j * MANY] / UNIT : 0; }
  rut(x: number, z: number) { return this.look(x, z, 'rut'); }
  dug(x: number, z: number) { return this.look(x, z, 'dug'); }
  heap(x: number, z: number) { return this.look(x, z, 'heap'); }
  /**
   * Something `2 * half` studs wide and `2 * long` long has sunk in this deep, with its length along (fx, fz). `round` is the size of a wheel, whose rut is
   * shallower towards its ends, or 0 for a track. `loose` is how much of the ground behind it no longer holds once it has passed (`way` is 1 when it goes forwards), and `dig` by how much more that is now.
   */
  press(x: number, z: number, fx: number, fz: number, half: number, long: number, round: number, deep: number, loose: number, way: number, dig: number) {
    const wide = half + 0.75, reach = Math.hypot(long, wide), a0 = Math.floor((x - reach) / FINE), a1 = Math.floor((x + reach) / FINE), b0 = Math.floor((z - reach) / FINE), b1 = Math.floor((z + reach) / FINE); let p: Plot | undefined, pi = NaN, pj = NaN;
    for (let a = a0; a <= a1; a++) for (let b = b0; b <= b1; b++) {
      const cx = (a + 0.5) * FINE, cz = (b + 0.5) * FINE, u = (cx - x) * fx + (cz - z) * fz, v = Math.abs((cx - x) * -fz + (cz - z) * fx); if (Math.abs(u) > long || v > wide) continue;
      const most = softAt(cx, cz); if (most <= 0) continue; const i = Math.floor(a / MANY), j = Math.floor(b / MANY); if (i !== pi || j !== pj) { p = this.open(i, j); pi = i; pj = j; }
      const k = (a - i * MANY) * MANY + b - j * MANY, q = p!, lift = round ? round - Math.sqrt(Math.max(0, round * round - u * u)) : 0;
      if (v <= half + 0.12) {
        const want = Math.min(most, deep - lift) * UNIT, soup = u * way < -0.2 ? Math.min(most * 0.96, loose * clamp(1 - lift / (deep + 0.01), 0, 1)) * UNIT : 0; let did = false;
        if (want > q.rut[k]) { q.rut[k] = want; did = true; } if (soup > q.dug[k]) q.dug[k] = soup; if (dig > 0) { q.dug[k] = Math.min(most * 0.96 * UNIT, q.dug[k] + dig * UNIT * (1 - (Math.abs(u) / long) ** 2)); if (q.dug[k] > q.rut[k]) { q.rut[k] = q.dug[k]; did = true; } } if (q.heap[k]) { q.heap[k] *= 0.6; did = true; }
        if (did) q.version++;
      } else { // what was under it goes up at the sides
        const h = Math.min(0.42, Math.max(0, deep - lift) * 0.34) * (1 - smooth(half + 0.2, wide + 0.05, v)) * (0.55 + 0.45 * (((a * 7 + b * 13) % 5) / 4)) * UNIT; if (h > q.heap[k] + 200 && q.rut[k] < h) { q.heap[k] = h; q.version++; }
      }
    }
  }
  /** Give the plot back what it takes; for tests. */
  get bytes() { return this.plots.size * MANY * MANY * 6; }
}
