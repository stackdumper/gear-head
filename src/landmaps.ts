import { ROAD_HALF, at, sample, setWorld, world } from './land.ts';
import type { Made } from './ahead.ts';

/**
 * The maps that landview.ts draws the land from: squares of heights and colours round one middle, each twice as wide and half as fine as the one before.
 * Those round home are wanted at once when a world begins. planner.ts makes them on threads of its own, and ahead.ts says when they are ready.
 */
export const LEVELS = 7, FINE = 2.5, MAP = 256, SPAN = 126, ROAD_SEEN = ROAD_HALF + 6;
export const cellOf = (l: number) => FINE * (1 << l);
export interface Level { /** the height of the ground, and that of the water */ h: Float32Array; soil: Uint8Array; stone: Uint8Array; x: number; z: number }
/** Works out part of one map, in cells of its own size. */
export function survey({ h, soil, stone }: Level, l: number, x0: number, z0: number, x1: number, z1: number) {
  const cell = cellOf(l), far = Math.max(ROAD_SEEN, cell * 3);
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    const k = ((z & (MAP - 1)) << 8) | (x & (MAP - 1)), q = k * 4; h[k * 2] = sample(x * cell, z * cell, cell); h[k * 2 + 1] = at.water;
    soil[q] = Math.sqrt(at.r) * 255; soil[q + 1] = Math.sqrt(at.g) * 255; soil[q + 2] = Math.sqrt(at.b) * 255; soil[q + 3] = 128 + Math.round(Math.min(1, at.road / far) * at.side * 127);
    stone[q] = Math.sqrt(at.rockR) * 255; stone[q + 1] = Math.sqrt(at.rockG) * 255; stone[q + 2] = Math.sqrt(at.rockB) * 255; stone[q + 3] = at.soft && !at.sand ? 128 + Math.min(1, at.soft / 1.2) * 127 : at.sandy * 127;
  }
}
/** The maps round home that were made ahead, and of which world they are. */
const ready = new Map<number, Level>(); let of = 0;
export function bring(id: number, l: number, o: Level) { if (id !== of) ready.clear(); of = id; ready.set(l, o); }
export const brought = (l: number) => (of === world() ? ready.get(l) : undefined);
export const used = () => ready.clear();
/** For the other threads: these maps, one after another. */
export function* homeMaps(n: number, style: number, made: Made, which: number[]): Generator<{ id: number; l: number; level: Level }> {
  setWorld(n, style, made); for (const l of which) { const level: Level = { h: new Float32Array(MAP * MAP * 2), soil: new Uint8Array(MAP * MAP * 4), stone: new Uint8Array(MAP * MAP * 4), x: 0, z: 0 }; survey(level, l, -SPAN, -SPAN, SPAN, SPAN); yield { id: world(), l, level }; }
}

// ---- new rows while the machine moves --------------------------------------------------------------
type Box = [number, number, number, number];
/** Some rows or columns at the edge of a map: first what is asked for, then the answer with what was found. `n` tells the answers apart. */
export interface Strip { id: number; l: number; n: number; boxes: Box[]; h?: Float32Array; c?: Uint8Array }
/** The thread that works them out, if there is one, and the answers that have come in. Without it landview.ts does it all by itself. */
export const beyond = { ask: null as ((s: Strip) => void) | null, got: [] as Strip[] };
const each = (boxes: Box[], f: (k: number, i: number) => void) => { let i = 0; for (const [x0, z0, x1, z1] of boxes) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) f(((z & (MAP - 1)) << 8) | (x & (MAP - 1)), i++); return i; };
let desk: Level | null = null;
/** For the other thread: answers one. */
export function answer(s: Strip): Strip {
  const o = desk ??= { h: new Float32Array(MAP * MAP * 2), soil: new Uint8Array(MAP * MAP * 4), stone: new Uint8Array(MAP * MAP * 4), x: 0, z: 0 }, many = each(s.boxes, () => {}), h = new Float32Array(many * 2), c = new Uint8Array(many * 8);
  for (const b of s.boxes) survey(o, s.l, ...b); each(s.boxes, (k, i) => { h[i * 2] = o.h[k * 2]; h[i * 2 + 1] = o.h[k * 2 + 1]; for (let q = 0; q < 4; q++) { c[i * 8 + q] = o.soil[k * 4 + q]; c[i * 8 + 4 + q] = o.stone[k * 4 + q]; } }); return { ...s, h, c };
}
/** Puts an answer into its map. */
export function fillIn(o: Level, { boxes, h, c }: Strip) { each(boxes, (k, i) => { o.h[k * 2] = h![i * 2]; o.h[k * 2 + 1] = h![i * 2 + 1]; for (let q = 0; q < 4; q++) { o.soil[k * 4 + q] = c![i * 8 + q]; o.stone[k * 4 + q] = c![i * 8 + 4 + q]; } }); }
