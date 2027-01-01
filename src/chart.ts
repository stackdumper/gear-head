import { clamp } from './math.ts';
import { at, roadsIn, sample, world } from './land.ts';
import type { Place } from './places.ts';
import { REGION, greatNames, greatNow, hollowOf, middle, placeBeside, placeOfRegion, regionAt, ready, ridgeOf } from './places.ts';

/** The land as the map draws it. It is kept in small squares, for every zoom step apart, and only what is missing gets worked out: a little in every frame, first coarsely. */
export const SIDE = 32;
/** Studs to one point of the picture at each zoom step; four steps on is four times as coarse. */
export const grain = (step: number) => 5 * 2 ** (step / 2);
/** The zoom step for a map on which one point of the picture should be about this many studs. */
export const stepFor = (studs: number) => clamp(Math.round(Math.log2(studs / 5) * 2), 0, 12);
const COARSE = 4, MOST = 1600, KEPT = 400;

/** One square of land, lit from the north-west, as pixels. */
export function square(step: number, u: number, v: number): Uint32Array {
  const g = grain(step), cell = Math.max(20, g), out = new Uint32Array(SIDE * SIDE), high = new Float64Array(SIDE), spot = (i: number) => Math.round(((i + 0.5) * g) / 2.5) * 2.5;
  for (let i = 0; i < SIDE; i++) high[i] = sample(spot(u * SIDE + i), spot(v * SIDE - 1), cell, false);
  for (let j = 0; j < SIDE; j++) {
    const z = spot(v * SIDE + j); let last = sample(spot(u * SIDE - 1), z, cell, false);
    for (let i = 0; i < SIDE; i++) {
      const y = sample(spot(u * SIDE + i), z, cell), deep = at.water - y, wet = deep > 0, light = wet ? 1 : clamp(1 + ((y - high[i] + y - last) / g) * 0.8, 0.55, 1.4); high[i] = last = y;
      const p = (c: number) => Math.min(255, Math.round(Math.sqrt(c * light) * 255)), d = clamp(deep / 30, 0, 1); out[j * SIDE + i] = (255 << 24) | (p(wet ? 0.44 - 0.12 * d : at.b) << 16) | (p(wet ? 0.34 - 0.14 * d : at.g) << 8) | p(wet ? 0.1 - 0.065 * d : at.r);
    }
  }
  return out;
}
export interface Box { x0: number; z0: number; x1: number; z1: number }
/** What there is to draw on top of the land in one region. */
export interface Region { i: number; j: number; roads: { id: string; x: Float32Array; z: Float32Array }[]; /** undefined: nobody has looked yet, null: there is none */ place?: Place | null }

const range = (b: Box, s: number, more = 0) => ({ u0: Math.floor(b.x0 / s) - more, u1: Math.floor(b.x1 / s) + more, v0: Math.floor(b.z0 / s) - more, v1: Math.floor(b.z1 / s) + more });
/** The squares and regions known so far, and the next ones to work out. */
export class Chart {
  private squares = new Map<string, Uint32Array>(); private regions = new Map<string, Region>(); private of = -1; /** goes up with every new square */ version = 0;
  get size() { return this.squares.size; }
  private fresh() { if (this.of === world()) return; this.of = world(); this.squares.clear(); this.regions.clear(); this.version++; }
  square(step: number, u: number, v: number) { this.fresh(); return this.squares.get(`${step},${u},${v}`); }
  region(i: number, j: number) { this.fresh(); return this.regions.get(`${i},${j}`); }
  /** Every region that may show something in this box. */
  around(b: Box): [number, number][] { const out: [number, number][] = [], u1 = regionAt(b.x1) + 1, v1 = regionAt(b.z1) + 1; for (let j = regionAt(b.z0) - 1; j <= v1; j++) for (let i = regionAt(b.x0) - 1; i <= u1; i++) out.push([i, j]); return out; }
  /** Every place known round this box: the one in each region, villages and landmarks, Boggy Hollow beside the meadow, and the ridge. */
  flags(b: Box): Place[] { return [...this.around(b).flatMap(([i, j]) => this.region(i, j)?.place ?? []), ...[hollowOf(), ridgeOf(), ...greatNow()].flatMap(p => p ? placeBeside(p, (b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2) : [])]; }
  /** Works on what this view still lacks for about so many milliseconds. Returns whether anything new came of it. `flags` is off when the map is too far out to show them. */
  work(b: Box, step: number, ms: number, flags: boolean, clock = () => performance.now()): boolean {
    this.fresh(); const until = clock() + ms; let did = false; const { x0, x1, z0, z1 } = b;
    const fill = (s: number, more: number) => {
      const r = range(b, grain(s) * SIDE, more), list: [number, number, number][] = [], cu = (x0 + x1) / 2 / (grain(s) * SIDE) - 0.5, cv = (z0 + z1) / 2 / (grain(s) * SIDE) - 0.5;
      for (let v = r.v0; v <= r.v1; v++) for (let u = r.u0; u <= r.u1; u++) { const k = `${s},${u},${v}`, old = this.squares.get(k); if (old) { this.squares.delete(k); this.squares.set(k, old); } else list.push([u, v, Math.hypot(u - cu, v - cv)]); }
      for (const [u, v] of list.sort((p, q) => p[2] - q[2])) { if (did && clock() >= until) return false; this.squares.set(`${s},${u},${v}`, square(s, u, v)); this.version++; did = true; } return true;
    };
    const chart = () => { if (flags) for (const g of greatNames()) if (!ready(g, b)) continue; else if (did && clock() >= until) return false; else did = true; for (const [i, j] of this.around(b)) { const k = `${i},${j}`, old = this.regions.get(k); if (old && (old.place !== undefined || !flags)) { this.regions.delete(k); this.regions.set(k, old); continue; } if (did && clock() >= until) return false; if (old) old.place = placeOfRegion(i, j); else this.regions.set(k, this.survey(i, j)); did = true; } return true; };
    if (fill(step + COARSE, 0) && chart() && fill(step, 0)) fill(step, 1);
    // The oldest go first; what is on the map now was touched just before.
    for (const [m, most] of [[this.squares, MOST], [this.regions, KEPT]] as [Map<string, unknown>, number][]) if (m.size > most) for (const k of m.keys()) { if (m.size <= most) break; m.delete(k); }
    return did;
  }
  private survey(i: number, j: number): Region {
    const x0 = middle(i) - REGION / 2, z0 = middle(j) - REGION / 2;
    return { i, j, roads: roadsIn(x0, z0, x0 + REGION, z0 + REGION).map(r => ({ id: r.id, x: Float32Array.from(r.x), z: Float32Array.from(r.z) })) };
  }
}

/** All squares of one zoom step that touch the view, put together without seams. It is only put together again when there is something new in it. */
class Layer {
  canvas = document.createElement('canvas'); private c = this.canvas.getContext('2d')!; private key = ''; private img: ImageData | null = null; private u = 0; private v = 0;
  paint(chart: Chart, step: number, b: Box, to: CanvasRenderingContext2D, scale: number) {
    const g = grain(step), s = g * SIDE, { u0, u1, v0, v1 } = range(b, s), W = (u1 - u0 + 1) * SIDE, H = (v1 - v0 + 1) * SIDE, k = [step, u0, u1, v0, v1, chart.version].join();
    if (k !== this.key) {
      this.key = k; if (this.canvas.width !== W || this.canvas.height !== H || !this.img) { this.canvas.width = W; this.canvas.height = H; this.img = this.c.createImageData(W, H); } const all = new Uint32Array(this.img.data.buffer); all.fill(0); this.u = u0; this.v = v0;
      for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) { const t = chart.square(step, u, v); if (t) for (let j = 0; j < SIDE; j++) all.set(t.subarray(j * SIDE, (j + 1) * SIDE), ((v - v0) * SIDE + j) * W + (u - u0) * SIDE); }
      this.c.putImageData(this.img, 0, 0);
    }
    to.imageSmoothingEnabled = true; to.drawImage(this.canvas, (this.u * s - b.x0) * scale, (this.v * s - b.z0) * scale, this.canvas.width * g * scale, this.canvas.height * g * scale);
  }
}
/** Coarse land underneath, then the step the map came from, then the sharp picture as far as it is there. */
export class Ground {
  chart = new Chart(); private layers = [new Layer(), new Layer(), new Layer()]; private now = -1; private was = -1;
  /** Some more of the picture. Returns whether it changed. */
  work(b: Box, studs: number, ms: number, flags: boolean) { return this.chart.work(b, stepFor(studs), ms, flags); }
  paint(to: CanvasRenderingContext2D, b: Box, studs: number, scale: number) {
    const step = stepFor(studs); if (step !== this.now) { this.was = this.now; this.now = step; [this.layers[1], this.layers[2]] = [this.layers[2], this.layers[1]]; }
    to.fillStyle = '#7f9268'; to.fillRect(0, 0, to.canvas.width, to.canvas.height); this.layers[0].paint(this.chart, step + COARSE, b, to, scale); if (this.was >= 0 && Math.abs(this.was - step) <= COARSE) this.layers[1].paint(this.chart, this.was, b, to, scale); this.layers[2].paint(this.chart, step, b, to, scale);
  }
}
