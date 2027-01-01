import type { Part, PartSpec } from './build.ts';
import { Build, cells, defOf, standing } from './build.ts';
import { massOf } from './balance.ts';
import { middleOf } from './body.ts';
import type { V3 } from './math.ts';
import { key } from './math.ts';
import { DARK, at, beam, body, both } from './robotparts.ts';
import { isTrack, trackMass } from './track.ts';

/** What the inventor works with: dice that fall the same way on every computer, and a bench on which nothing can be put where it does not fit. */
export class Luck {
  private a: number;
  constructor(seed: number) { this.a = seed >>> 0; this.next(); }
  next() { this.a = (this.a + 0x6d2b79f5) >>> 0; let t = this.a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  /** A whole number from `a` to `b`, both included. */
  int(a: number, b: number) { return a + Math.floor(this.next() * (b - a + 1)); }
  /** One out of a list. */
  of<T>(list: readonly T[]): T { return list[Math.floor(this.next() * list.length)]; }
  is(chance: number) { return this.next() < chance; }
  /** One out of several, some of them more likely. */
  weigh<T>(list: readonly T[], often: (t: T) => number): T { const w = list.map(t => Math.max(0, often(t))), all = w.reduce((s, x) => s + x, 0); let left = this.next() * all; for (let i = 0; i < list.length; i++) if ((left -= w[i]) < 0) return list[i]; return list[list.length - 1]; }
  /** Dice of its own for one question, so that a new question somewhere else changes nothing here. */
  fork(salt: number) { return new Luck(Math.imul(this.a ^ Math.imul(salt + 1, 0x9e3779b1), 0x85ebca6b)); }
}
/** Something had to fit and did not: this attempt is thrown away. */
export class Misfit extends Error {}

/** How often a bench was asked whether something fits. That is most of the work, and counting it says how much was done on any computer. */
export const asks = { all: 0 };
/** The bench of the inventor. What is put on it goes through the same questions as a part that the player puts down; only the bookkeeping is quicker. */
export class Bench {
  private b = new Build(); private uid = 1; /** put down so far */ get parts(): Part[] { return this.b.parts; } 
  /** All of these or none: says whether they fit. */
  put(...list: PartSpec[]): boolean { let n = 0; for (const p of list) { if (this.why(p)) { this.back(n); return false; } this.add(p); n++; } return true; }
  /** These have to fit, or there is no such machine. */
  must(...list: PartSpec[]) { for (const p of list) { const why = this.why(p); if (why) throw new Misfit(`${p.id} at ${p.pos} ${p.n}x${p.high}x${p.wide}: ${why}`); this.add(p); } }
  /** As many of these as fit, each for itself. */
  some(...list: PartSpec[]) { let n = 0; for (const p of list) if (this.put(p)) n++; return n; }
  /** The same on both sides, or on neither. */
  pair(...list: PartSpec[]) { return this.put(...both(...list)); }
  why(p: PartSpec) { asks.all++; if (p.n < 1 || p.high! < 1 || p.wide! < 1) return 'There is nothing left of it'; return this.inner(p) ? this.past(p) : this.b.blocked(p); }
  /** Tracks and links ask a lot of everything that is put down near them. What lies well between the tracks, or well above the links, need not ask. */
  private inner(p: PartSpec) { return (this.rims < 99 || this.tops > -99) && defOf(p).layer !== 'link' && cells(p as Part).every(c => Math.abs(c[2]) < this.rims - 1 && c[1] > this.tops + 1); }
  private past(p: PartSpec) { const all = this.b.parts; this.b.parts = this.plain; const why = this.b.blocked(p); this.b.parts = all; return why; }
  private rims = 99; private tops = -99; private plain: Part[] = [];
  private add(p: PartSpec) { const q: Part = { ...p, uid: this.uid++ }, { layer } = defOf(q); this.b.parts.push(q); if (isTrack(q)) this.rims = Math.min(this.rims, Math.abs(q.pos[2])); else if (layer === 'link') this.tops = Math.max(this.tops, q.pos[1], q.pos[1] + (q.to?.[1] ?? 0)); else this.plain.push(q); if (layer !== 'link') for (const c of cells(q)) this.b[layer].set(key(c), q); }
  /** Takes the last ones away again. */
  private back(n: number) { for (; n > 0; n--) { const q = this.b.parts.pop()!; const { layer } = defOf(q); if (layer !== 'link') this.plain.pop(); if (layer !== 'link') for (const c of cells(q)) this.b[layer].delete(key(c)); } }
  /** Takes one away, whenever it was put down. */
  drop(p: Part) { this.b.parts.splice(this.b.parts.indexOf(p), 1); this.plain.splice(this.plain.indexOf(p), 1); const { layer } = defOf(p); if (layer !== 'link') for (const c of cells(p)) this.b[layer].delete(key(c)); }
  on(x: number, y: number, z: number): Part | undefined { return this.b.solid.get(key([x, y, z])); }
  free(x: number, y: number, z: number) { const k = key([x, y, z]); return !this.b.solid.has(k) && !this.b.axle.has(k) && !this.b.spin.has(k); }
  /** Fills a box with blocks, round whatever is there already: as few and as large ones as will do. */
  fill(lo: V3, size: V3, color: number, id = 'block') {
    const [x0, y0, z0] = lo, [L, H, W] = size; if (this.put(body(id, lo, size, color))) return; const open = (x: number) => { for (let y = y0; y < y0 + H; y++) for (let z = z0; z < z0 + W; z++) if (!this.free(x, y, z)) return false; return true; };
    for (let x = x0; x < x0 + L;) { if (!open(x)) { if (H > 1) for (let y = y0; y < y0 + H; y++) this.fill([x, y, z0], [1, 1, W], color, id); else if (W > 1) this.strip(x, y0, z0, W, color, id); x++; continue; } let n = 1; while (x + n < x0 + L && open(x + n)) n++; if (!this.put(body(id, [x, y0, z0], [n, H, W], color))) for (let k = 0; k < n; k++) this.put(body(id, [x + k, y0, z0], [1, H, W], color)); x += n; }
  }
  private strip(x: number, y: number, z0: number, W: number, color: number, id: string) { for (let z = z0; z < z0 + W;) { if (!this.free(x, y, z)) { z++; continue; } let n = 1; while (z + n < z0 + W && this.free(x, y, z + n)) n++; this.put(body(id, [x, y, z], [1, 1, n], color)); z += n; } }

  // ---- what it weighs ------------------------------------------------------------------------------------
  /** Its weight and balance point, measured from the ground it stands on. */
  get weight() { let m = 0, x = 0, y = 0, z = 0; for (const p of this.parts) { const w = isTrack(p) ? trackMass(p, this.parts) : massOf(p), cs = defOf(p).shape ? [middleOf(p)] : cells(p); m += w; for (const c of cs) { x += (w * c[0]) / cs.length; y += (w * (c[1] + 0.5)) / cs.length; z += (w * c[2]) / cs.length; } } return { m, x: x / m, y: y / m + standing(this.parts), z: z / m }; }
}

export { DARK, at, beam, body, both };
/** A box, by its middle line: from `x` on, `l` long, with `w` studs to each side of the middle. */
export const slab = (x: number, y: number, l: number, h: number, w: number, color: number, id = 'block', dir = 'x', more = {}) => body(id, [x, y, -w], [l, h, 2 * w + 1], color, dir, more);
