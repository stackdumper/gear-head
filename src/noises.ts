/**
 * Every noise in the game, worked out as plain numbers: no files, nothing from Web Audio, so all of it can be tested without a browser.
 * A shot is heard once (a knock, a snap, a bird), a loop goes on for as long as something turns or rolls. mixer.ts plays them.
 */
export const RATE = 32000;
export type Dice = () => number;
/** The same numbers every time for the same seed, so a noise is the same on every computer. */
export const dice = (seed: number): Dice => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

type Wave = Float32Array<ArrayBuffer>;
const make = (seconds: number): Wave => new Float32Array(Math.ceil(seconds * RATE)), TAU = Math.PI * 2;
/** How a struck thing rings: pitch, how loud, and the seconds until most of it is gone. */
type Mode = [hz: number, level: number, seconds: number];
function ring(o: Wave, at: number, modes: Mode[], level = 1, pitch = 1) {
  const from = Math.floor(at * RATE);
  for (const [hz, a, s] of modes) {
    const w = (TAU * hz * pitch) / RATE; if (w > 2.8) continue; const d = Math.exp(-1 / (s * RATE * 0.35)), k = 2 * Math.cos(w) * d, dd = d * d, n = Math.min(o.length, from + Math.ceil(s * RATE * 2.4)); let y1 = 0, y2 = -Math.sin(w) * a * level / d;
    for (let i = from; i < n; i++) { const y = k * y1 - dd * y2; if (i >= 0) o[i] += y; y2 = y1; y1 = y; }
  }
}
/** A breath of noise between two pitches, that comes up in `rise` seconds and dies away in `fall`. */
function hiss(o: Wave, at: number, level: number, lo: number, hi: number, rise: number, fall: number, r: Dice, shape?: (t: number) => number) {
  const from = Math.floor(at * RATE), n = Math.min(o.length, from + Math.ceil((rise + fall * 5) * RATE)), a = 1 - Math.exp((-TAU * hi) / RATE), b = 1 - Math.exp((-TAU * lo) / RATE); let l = 0, m = 0, h = 0;
  for (let i = from; i < n; i++) { const t = (i - from) / RATE; l += (r() * 2 - 1 - l) * a; m += (l - m) * a; h += (m - h) * b; if (i >= 0) o[i] += (m - h) * level * (t < rise ? t / rise : Math.exp((rise - t) / fall)) * (shape ? shape(t) : 1); }
}
/** One tone that slides from one pitch to another. */
function slide(o: Wave, at: number, long: number, f0: number, f1: number, level: number, rise = 0.004, over = 0) {
  const from = Math.floor(at * RATE), n = Math.ceil(long * RATE); let p = 0;
  for (let i = 0; i < n && from + i < o.length; i++) { const t = i / n, s = i / RATE; p += (TAU * f0 * (f1 / f0) ** t) / RATE; o[from + i] += (Math.sin(p) + over * Math.sin(2 * p)) * level * Math.min(1, s / rise) * (1 - t) ** 1.5; }
}
/** As loud as it may get, starting and ending at nothing. */
function fit(o: Wave, peak = 0.9): Wave {
  let most = 0; for (const x of o) most = Math.max(most, Math.abs(x)); const k = most ? peak / most : 0, tail = Math.min(o.length >> 2, Math.ceil(0.012 * RATE));
  for (let i = 0; i < o.length; i++) o[i] *= k * Math.min(1, (i + 1) / 12) * Math.min(1, (o.length - 1 - i) / tail); return o;
}
const shot = (seconds: number, f: (o: Wave) => void) => { const o = make(seconds); f(o); return fit(o); };

// ---- noises that are heard once ------------------------------------------------------------------------
/** A hard thing hitting a hard thing: a very short scratch of noise. */
const tick = (o: Wave, at: number, level: number, r: Dice, hi = 9000) => hiss(o, at, level, 900, hi, 0.0004, 0.0016, r);
const thump = (o: Wave, at: number, hz: number, level: number, long = 0.1) => slide(o, at, long, hz * 1.5, hz * 0.8, level, 0.003);
const METAL: Mode[] = [[430, 0.5, 0.1], [1130, 0.6, 0.09], [2210, 0.45, 0.07], [3680, 0.25, 0.05]];
/** Something dry that is bent and slips a little at a time. */
function slipstick(o: Wave, long: number, f0: number, f1: number, modes: Mode[], r: Dice) { for (let t = 0.004; t < long - 0.05;) { const k = t / long; ring(o, t, modes, (0.35 + 0.65 * r()) * Math.sin(Math.PI * Math.min(1, k * 1.08 + 0.04)) ** 0.7, 0.97 + 0.06 * r()); t += (0.75 + 0.5 * r()) / (f0 + (f1 - f0) * k); } }
/** Rising blips, as air makes in water. */
const bubbles = (o: Wave, from: number, long: number, many: number, r: Dice, level = 0.3) => { for (let i = 0; i < many; i++) { const f = 350 * 5 ** r(); slide(o, from + long * r() ** 1.4, 0.02 + 14 / f * r(), f, f * (1.2 + 0.5 * r()), level * r() ** 2 * (500 / f) ** 0.4, 0.003); } };
const whistle = (o: Wave, at: number, long: number, f0: number, f1: number, level: number, shake = 0, rate = 28) => { const from = Math.floor(at * RATE), n = Math.ceil(long * RATE); let p = 0; for (let i = 0; i < n && from + i < o.length; i++) { const t = i / n; p += (TAU * (f0 + (f1 - f0) * t) * (1 + shake * Math.sin((TAU * rate * i) / RATE))) / RATE; o[from + i] += (Math.sin(p) + 0.12 * Math.sin(2 * p)) * level * Math.sin(Math.PI * t) ** 0.8; } };

export interface Shot { /** how many different ones are made, so that the same thing never sounds the same twice running */ takes: number; make: (r: Dice, take: number) => Wave }
const S = (takes: number, seconds: number, f: (o: Wave, r: Dice, take: number) => void): Shot => ({ takes, make: (r, take) => shot(seconds, o => f(o, r, take)) });
export const SHOTS = {
  // the bench: small, dry and close by. Two quick touches, as when a stud snaps home
  place: S(4, 0.11, (o, r) => { const p = 0.96 + 0.08 * r(); tick(o, 0.001, 0.5, r, 6000); ring(o, 0.001, [[1500, 0.25, 0.02], [820, 0.2, 0.025]], 1, p); tick(o, 0.016, 0.8, r, 5000); ring(o, 0.016, [[610, 0.8, 0.05], [1240, 0.35, 0.03], [235, 0.7, 0.07]], 1, p); }),
  placeaxle: S(3, 0.12, (o, r) => { const p = 0.96 + 0.08 * r(); hiss(o, 0, 0.4, 1500, 5000, 0.02, 0.012, r); tick(o, 0.032, 0.8, r); ring(o, 0.032, [[1870, 0.4, 0.05], [3120, 0.25, 0.04], [420, 0.4, 0.05]], 1, p); }),
  placegear: S(3, 0.16, (o, r) => { const p = 0.96 + 0.08 * r(); for (const [t, a] of [[0.001, 0.35], [0.024, 0.45], [0.043, 0.6]]) { tick(o, t, a, r, 7000); ring(o, t, [[1980, 0.3 * a, 0.025], [960, 0.4 * a, 0.03]], 1, p); } ring(o, 0.062, [[540, 0.7, 0.06], [1090, 0.4, 0.045], [260, 0.5, 0.07]], 1, p); tick(o, 0.062, 0.7, r, 6000); }),
  placewheel: S(3, 0.17, (o, r) => { thump(o, 0.001, 150 * (0.95 + 0.1 * r()), 1, 0.11); hiss(o, 0.001, 0.8, 120, 900, 0.002, 0.02, r); ring(o, 0.03, [[320, 0.25, 0.05]]); tick(o, 0.03, 0.3, r, 4000); }),
  placeengine: S(3, 0.3, (o, r) => { const p = 0.96 + 0.08 * r(); thump(o, 0.001, 82, 1, 0.16); tick(o, 0.002, 0.8, r, 5000); ring(o, 0.002, [[188, 0.7, 0.13], [402, 0.4, 0.1], [930, 0.22, 0.07], [1610, 0.1, 0.05]], 1, p); tick(o, 0.05, 0.35, r); ring(o, 0.05, [[1250, 0.14, 0.05], [610, 0.2, 0.06]], 1, p); }),
  placelink: S(3, 0.15, (o, r) => { for (const t of [0.001, 0.055]) { tick(o, t, 0.7, r, 7000); ring(o, t, [[1420, 0.4, 0.04], [2630, 0.2, 0.03], [510, 0.4, 0.05]], 1, t > 0.01 ? 1.12 : 1); } }),
  mesh: S(3, 0.14, (o, r) => { for (let i = 0; i < 5; i++) { const t = 0.002 + i * 0.019; tick(o, t, 0.3 + 0.12 * i, r, 7000); ring(o, t, [[1650, 0.3, 0.02], [840, 0.35, 0.03]], 0.5 + 0.12 * i, 1 + 0.02 * i); } }),
  remove: S(4, 0.1, (o, r) => { slide(o, 0.001, 0.055, 260 * (0.95 + 0.1 * r()), 620, 1, 0.003, 0.15); tick(o, 0.002, 0.35, r, 4000); }),
  turn: S(4, 0.07, (o, r) => { const p = 0.95 + 0.1 * r(); tick(o, 0.001, 0.6, r, 7000); ring(o, 0.001, [[1180, 0.5, 0.025], [540, 0.5, 0.035]], 1, p); tick(o, 0.021, 0.3, r, 7000); ring(o, 0.021, [[1420, 0.25, 0.02]], 1, p); }),
  stretch: S(3, 0.09, (o, r) => { hiss(o, 0, 0.35, 700, 3200, 0.012, 0.012, r); ring(o, 0.018, [[760, 0.7, 0.045], [1530, 0.25, 0.03]]); tick(o, 0.018, 0.4, r, 6000); }),
  paint: S(3, 0.24, (o, r) => { hiss(o, 0, 0.7, 900, 3600, 0.05, 0.035, r); hiss(o, 0.08, 0.5, 700, 2600, 0.03, 0.03, r); }),
  undo: S(3, 0.13, (o, r) => { hiss(o, 0, 0.3, 600, 2800, 0.06, 0.004, r); ring(o, 0.064, [[700, 0.7, 0.04], [1310, 0.3, 0.03], [250, 0.5, 0.05]], 1, 0.94 + 0.06 * r()); tick(o, 0.064, 0.4, r, 5000); }),
  nope: S(3, 0.17, (o, r) => { for (const t of [0.001, 0.07]) { ring(o, t, [[172, 1, 0.06], [265, 0.4, 0.05]], t > 0.01 ? 0.7 : 1, 0.97 + 0.05 * r()); hiss(o, t, 0.3, 100, 700, 0.001, 0.008, r); } }),
  out: S(2, 0.42, (o, r) => { thump(o, 0.001, 88, 0.8, 0.13); ring(o, 0.001, [[330, 0.4, 0.09], [760, 0.3, 0.07], [1480, 0.12, 0.05]]); tick(o, 0.001, 0.5, r); hiss(o, 0.06, 0.55, 250, 1500, 0.12, 0.06, r); }),
  // things knocking together
  wood: S(4, 0.2, (o, r) => { const p = 0.86 + 0.28 * r(); tick(o, 0.001, 0.4, r, 3500); ring(o, 0.001, [[340, 0.8, 0.07], [905, 0.35, 0.045], [1740, 0.12, 0.03], [172, 0.6, 0.1]], 1, p); }),
  pin: S(4, 0.24, (o, r) => { const p = 0.9 + 0.2 * r(); tick(o, 0.001, 0.4, r, 6000); ring(o, 0.001, [[780, 0.8, 0.1], [1610, 0.5, 0.07], [2890, 0.2, 0.05], [410, 0.5, 0.1]], 1, p); }),
  ball: S(3, 0.3, (o, r) => { slide(o, 0.001, 0.2, 205, 128, 1, 0.003, 0.2); hiss(o, 0.001, 0.35, 150, 1200, 0.002, 0.016, r); }),
  frame: S(4, 0.36, (o, r) => { const p = 0.9 + 0.2 * r(); thump(o, 0.001, 76, 1, 0.15); hiss(o, 0.001, 0.7, 60, 1300, 0.002, 0.024, r); ring(o, 0.002, [[196, 0.5, 0.12], [447, 0.3, 0.1], [1020, 0.16, 0.08]], 1, p); for (let i = 0; i < 4; i++) { const t = 0.03 + 0.16 * r(); tick(o, t, 0.25 * r(), r); ring(o, t, [[900 + 1500 * r(), 0.1 * r(), 0.05]]); } }),
  piece: S(4, 0.42, (o, r) => { const p = 0.9 + 0.25 * r(); tick(o, 0.001, 0.8, r, 6000); ring(o, 0.001, [[290, 0.6, 0.09], [720, 0.45, 0.08], [1690, 0.3, 0.07], [2980, 0.15, 0.05]], 1, p); thump(o, 0.001, 105, 0.7, 0.09); for (const t of [0.11 + 0.03 * r(), 0.21 + 0.05 * r()]) { tick(o, t, 0.25, r); ring(o, t, [[760, 0.2, 0.06], [1880, 0.13, 0.05]], 1, p); } }),
  // wheels and springs
  thud: S(4, 0.2, (o, r) => { thump(o, 0.001, 72 * (0.92 + 0.16 * r()), 1, 0.12); hiss(o, 0.001, 3.2, 90, 900, 0.002, 0.018, r); ring(o, 0.002, [[247, 0.3, 0.06], [560, 0.12, 0.04]]); }),
  clunk: S(4, 0.24, (o, r) => { const p = 0.92 + 0.16 * r(); thump(o, 0.001, 92, 0.7, 0.1); tick(o, 0.002, 0.45, r, 4500); ring(o, 0.002, [[212, 0.6, 0.09], [505, 0.45, 0.08], [1180, 0.22, 0.06]], 1, p); }),
  // guns: a crack, the push of air behind it, and the roll that follows
  gun: S(4, 0.9, (o, r) => { hiss(o, 0, 1, 500, 7000, 0.0006, 0.012, r); hiss(o, 0.001, 1.1, 60, 900, 0.002, 0.07, r); thump(o, 0.001, 58 * (0.95 + 0.1 * r()), 1.1, 0.32); hiss(o, 0.05, 0.28, 90, 420, 0.03, 0.17, r); }),
  boom: S(4, 1.6, (o, r) => { hiss(o, 0, 0.7, 300, 4200, 0.001, 0.025, r); hiss(o, 0.002, 1.3, 40, 520, 0.004, 0.16, r); thump(o, 0.001, 42 * (0.95 + 0.1 * r()), 1.2, 0.6); hiss(o, 0.12, 0.35, 50, 260, 0.08, 0.32, r, () => 0.6 + 0.4 * r()); }),
  // small ones come many a second, so they are short and dry; the heavy gun is felt more than heard, and rolls away over the hills
  rattle: S(5, 0.16, (o, r) => { hiss(o, 0, 1, 900, 8000, 0.0004, 0.006, r); hiss(o, 0.001, 0.8, 180, 1500, 0.001, 0.02, r); thump(o, 0.001, 128 * (0.95 + 0.1 * r()), 0.6, 0.06); tick(o, 0.045, 0.2, r, 6000); ring(o, 0.045, [[1340, 0.1, 0.02], [2580, 0.07, 0.015]], 1, 0.95 + 0.1 * r()); }),
  pound: S(4, 0.42, (o, r) => { hiss(o, 0, 1, 600, 6500, 0.0005, 0.009, r); hiss(o, 0.001, 1, 90, 1000, 0.0015, 0.04, r); thump(o, 0.001, 84 * (0.95 + 0.1 * r()), 1, 0.15); tick(o, 0.11, 0.3, r, 5000); ring(o, 0.11, [[470, 0.2, 0.05], [1120, 0.14, 0.04]], 1, 0.95 + 0.1 * r()); }),
  heavygun: S(3, 2, (o, r) => { hiss(o, 0, 0.9, 350, 5000, 0.0008, 0.022, r); hiss(o, 0.002, 1.3, 40, 620, 0.004, 0.13, r); thump(o, 0.001, 40 * (0.95 + 0.1 * r()), 1.4, 0.7); for (const t of [0.28, 0.55, 0.9]) hiss(o, t + 0.05 * r(), 0.3 * (1 - t * 0.7), 60, 320, 0.09, 0.22, r); }),
  burst: S(4, 0.4, (o, r) => { hiss(o, 0, 1, 400, 5200, 0.0006, 0.012, r); hiss(o, 0.001, 1, 80, 800, 0.002, 0.05, r); thump(o, 0.001, 78 * (0.92 + 0.16 * r()), 0.9, 0.14); }),
  ping: S(5, 0.2, (o, r) => { const p = 0.8 + 0.5 * r(); tick(o, 0.001, 0.8, r); ring(o, 0.001, [[1650, 0.4, 0.05], [2890, 0.25, 0.04], [640, 0.3, 0.03]], 1, p); hiss(o, 0.002, 0.4, 300, 2600, 0.001, 0.012, r); }),
  ignite: S(3, 0.8, (o, r) => { tick(o, 0.001, 0.5, r); hiss(o, 0.01, 0.9, 700, 5200, 0.05, 0.09, r); hiss(o, 0.03, 1.2, 60, 800, 0.06, 0.16, r); thump(o, 0.05, 66, 0.8, 0.3); }),
  clang: S(4, 0.6, (o, r) => { const p = 0.94 + 0.12 * r(); tick(o, 0.001, 1, r); ring(o, 0.001, METAL, 1, 0.62 * p); ring(o, 0.001, [[212, 0.6, 0.2], [517, 0.4, 0.22]], 1, p); thump(o, 0.001, 90, 0.7, 0.1); }),
  crumble: S(4, 0.8, (o, r) => { thump(o, 0.001, 95, 1, 0.14); hiss(o, 0.001, 0.8, 200, 2400, 0.002, 0.04, r); for (let i = 0; i < 9; i++) { const t = 0.05 + 0.55 * r() ** 1.4; tick(o, t, 0.35 * r(), r, 5000); ring(o, t, [[380 + 500 * r(), 0.3 * r(), 0.03]]); } }),
  squelch: S(6, 0.26, (o, r) => { hiss(o, 0, 0.9, 130, 850 + 300 * r(), 0.018, 0.05, r); thump(o, 0.001, 88 + 24 * r(), 0.4, 0.06); bubbles(o, 0.05, 0.14, 7, r, 0.5); }), // a wheel in mud
  splash: S(4, 0.9, (o, r) => { hiss(o, 0, 1, 260, 3200, 0.02, 0.09, r); hiss(o, 0.09, 0.6, 900, 5200, 0.09, 0.13, r, () => 0.6 + 0.4 * r()); thump(o, 0.001, 105, 0.35, 0.16); bubbles(o, 0.12, 0.6, 34, r, 0.35); }),
  // gears and levers
  shift: S(3, 0.24, (o, r) => { const p = 0.95 + 0.1 * r(); tick(o, 0.001, 0.4, r, 5000); ring(o, 0.001, [[890, 0.35, 0.03], [1660, 0.15, 0.03]], 1, p); tick(o, 0.07, 0.7, r, 5500); ring(o, 0.07, [[232, 0.8, 0.08], [515, 0.6, 0.07], [1210, 0.35, 0.05], [2350, 0.12, 0.04]], 1, p); }),
  range: S(2, 0.4, (o, r) => { tick(o, 0.001, 0.4, r, 4000); ring(o, 0.001, [[520, 0.35, 0.05]]); hiss(o, 0.03, 0.25, 300, 1400, 0.03, 0.025, r, t => 0.5 + 0.5 * Math.sin(TAU * 46 * t)); thump(o, 0.12, 88, 1, 0.13); ring(o, 0.12, [[164, 0.8, 0.12], [377, 0.5, 0.1], [846, 0.25, 0.07]]); tick(o, 0.12, 0.6, r, 4000); }),
  lock: S(3, 0.26, (o, r) => { for (const [t, a] of [[0.001, 0.4], [0.03, 1]]) { tick(o, t, a * 0.8, r, 6000); ring(o, t, [[368, 0.6, 0.08], [1010, 0.5, 0.09], [2340, 0.25, 0.08]], a); } thump(o, 0.03, 110, 0.6, 0.08); }),
  open: S(3, 0.16, (o, r) => { tick(o, 0.001, 0.6, r, 6000); ring(o, 0.001, [[640, 0.5, 0.05], [1520, 0.35, 0.05]]); ring(o, 0.035, [[930, 0.2, 0.04]]); }),
  // engines, once in a while
  starter: S(2, 0.62, (o, r) => { let p = 0; const n = o.length; for (let i = 0; i < n; i++) { const t = i / RATE, w = 0.55 + 0.45 * Math.cos(TAU * 11 * t); p += (TAU * (165 + 60 * (1 - w))) / RATE; o[i] += (Math.sin(p) + 0.6 * Math.sin(3 * p + 1) + 0.4 * Math.sin(7 * p)) * (0.55 + 0.45 * w) * 0.5 * Math.min(1, t / 0.03) * Math.min(1, (0.6 - t) / 0.12) * (t < 0.6 ? 1 : 0); } hiss(o, 0, 0.3, 600, 2600, 0.03, 0.2, r); }),
  blowoff: S(3, 0.62, (o, r) => { hiss(o, 0, 1, 1700, 6200, 0.012, 0.11, r, t => 0.62 + 0.38 * Math.cos(TAU * (30 - 18 * t) * t)); hiss(o, 0, 0.4, 500, 1600, 0.01, 0.06, r); }),
  backfire: S(4, 0.14, (o, r, k) => { for (let i = 0; i <= k % 3; i++) { const t = 0.001 + i * (0.024 + 0.02 * r()); hiss(o, t, 2.6, 160, 3200, 0.0005, 0.006, r); thump(o, t, 150, 0.35, 0.04); ring(o, t, [[430, 0.3, 0.03], [910, 0.2, 0.02]]); } }),
  relief: S(2, 0.8, (o, r) => { hiss(o, 0, 1, 1300, 6500, 0.05, 0.16, r); }),
  // strain, and what comes after it
  creak: S(5, 0.42, (o, r, k) => { slipstick(o, 0.24 + 0.15 * r(), 46 + 6 * k, 74 + 11 * k, [[365, 0.5, 0.02], [742, 0.6, 0.014], [1480, 0.35, 0.009]], r); }),
  groan: S(4, 0.8, (o, r, k) => { slipstick(o, 0.55 + 0.2 * r(), 34 + 4 * k, 47 + 7 * k, [[148, 0.8, 0.05], [391, 0.6, 0.035], [812, 0.4, 0.022], [1730, 0.15, 0.012]], r); }),
  grind: S(4, 0.3, (o, r) => { for (let t = 0.003; t < 0.23; t += 0.013 + 0.007 * r()) { tick(o, t, 0.4 + 0.4 * r(), r, 6000); ring(o, t, [[1240, 0.3, 0.018], [2460, 0.25, 0.014], [610, 0.35, 0.02]], 0.4 + 0.6 * r(), 0.95 + 0.1 * r()); } }),
  breakteeth: S(3, 0.95, (o, r) => { hiss(o, 0, 0.7, 500, 3200, 0.002, 0.06, r, t => 0.5 + 0.5 * Math.sin(TAU * 52 * t)); thump(o, 0.001, 105, 0.8, 0.14); for (let i = 0; i < 11; i++) { const t = 0.001 + 0.02 * i + 0.012 * r(), a = 1 - i * 0.06, p = 0.75 + 0.6 * r(); tick(o, t, a, r); ring(o, t, [[1420, 0.35, 0.05], [2870, 0.3, 0.06], [4310, 0.15, 0.05]], a, p); } for (let i = 0; i < 4; i++) ring(o, 0.36 + 0.4 * r(), [[2300 + 2200 * r(), 0.1, 0.09], [1300 + 700 * r(), 0.08, 0.06]]); }),
  breakchain: S(3, 1.15, (o, r) => { hiss(o, 0, 2.2, 1400, 12000, 0.0004, 0.006, r); ring(o, 0.001, [[1890, 0.45, 0.16], [3050, 0.35, 0.13], [4720, 0.2, 0.09], [620, 0.5, 0.09]]); for (let i = 0; i < 20; i++) { const t = 0.08 + 0.85 * (i / 20) ** 1.3 + 0.02 * r(), a = 0.4 * (1 - i / 24); tick(o, t, a, r); ring(o, t, [[2350, 0.22, 0.04], [3890, 0.16, 0.03], [1180, 0.2, 0.03]], a * 1.5, 0.8 + 0.4 * r()); } }),
  breakshaft: S(3, 1.2, (o, r) => { const p = 0.94 + 0.1 * r(); hiss(o, 0, 1.6, 600, 9000, 0.0005, 0.01, r); thump(o, 0.001, 78, 0.9, 0.16); ring(o, 0.001, [[173, 0.6, 0.3], [417, 0.55, 0.55], [741, 0.45, 0.5], [1289, 0.35, 0.42], [2257, 0.2, 0.3]], 1, p); tick(o, 0.31, 0.4, r); ring(o, 0.31, [[417, 0.2, 0.2], [980, 0.16, 0.14]], 1, p); }),
  breaklink: S(3, 0.8, (o, r) => { const p = 0.92 + 0.14 * r(); hiss(o, 0, 1.6, 900, 9000, 0.0005, 0.008, r); ring(o, 0.001, [[588, 0.6, 0.3], [1463, 0.5, 0.26], [2705, 0.28, 0.2], [205, 0.6, 0.12]], 1, p); tick(o, 0.2, 0.3, r); ring(o, 0.2, [[880, 0.2, 0.1]]); }),
  breakstud: S(4, 0.7, (o, r) => { hiss(o, 0, 2, 500, 7500, 0.0005, 0.009, r); thump(o, 0.001, 96, 0.9, 0.13); ring(o, 0.001, [[305, 0.6, 0.07], [690, 0.55, 0.05], [1390, 0.4, 0.035]], 1, 0.9 + 0.2 * r()); for (let i = 0; i < 7; i++) { const t = 0.006 + 0.07 * r(); hiss(o, t, 0.9 * r(), 900, 8000, 0.0004, 0.003, r); } for (const t of [0.24, 0.37, 0.45]) { tick(o, t + 0.03 * r(), 0.35, r, 5000); ring(o, t, [[720, 0.18, 0.05], [1510, 0.1, 0.04]], 1, 0.9 + 0.3 * r()); } }),
  breaktrack: S(2, 1.05, (o, r) => { hiss(o, 0, 1.5, 300, 6000, 0.0006, 0.018, r); for (const [t, a] of [[0.001, 1], [0.12, 0.6], [0.23, 0.7], [0.39, 0.45], [0.6, 0.25]]) { thump(o, t, 84, a, 0.13); tick(o, t, a, r); ring(o, t, [[266, 0.5, 0.13], [618, 0.4, 0.12], [1337, 0.3, 0.1], [2404, 0.16, 0.07]], a, 0.92 + 0.16 * r()); } }),
  breakbox: S(2, 0.95, (o, r) => { for (let t = 0.002; t < 0.4; t += 0.017 + 0.011 * r()) { const a = 1 - t; tick(o, t, a * (0.4 + 0.6 * r()), r); ring(o, t, [[690, 0.35, 0.035], [1510, 0.3, 0.03], [2920, 0.15, 0.03]], a * (0.4 + 0.6 * r()), 0.85 + 0.3 * r()); } thump(o, 0.4, 74, 1, 0.18); ring(o, 0.4, [[186, 0.8, 0.2], [402, 0.5, 0.16], [890, 0.25, 0.1]]); tick(o, 0.4, 0.8, r, 5000); }),
  // the meadow giving way
  snaptwig: S(4, 0.5, (o, r) => { hiss(o, 0, 1.4, 500, 7000, 0.0005, 0.006, r); ring(o, 0.001, [[410, 0.7, 0.05], [890, 0.5, 0.035], [1730, 0.25, 0.02]], 1, 0.85 + 0.3 * r()); for (const t of [0.17, 0.27]) ring(o, t + 0.04 * r(), [[270, 0.3, 0.06], [640, 0.15, 0.04]]); }),
  snaptree: S(3, 1.5, (o, r) => { for (let i = 0; i < 9; i++) hiss(o, 0.16 * r() ** 2, 0.5 + r(), 250, 4500, 0.0006, 0.007, r); ring(o, 0.001, [[142, 0.9, 0.16], [318, 0.6, 0.1], [720, 0.3, 0.05]], 1, 0.9 + 0.2 * r()); hiss(o, 0.3, 0.35, 900, 4200, 0.3, 0.14, r, () => 0.5 + 0.5 * r()); thump(o, 0.82, 66, 0.9, 0.2); hiss(o, 0.82, 0.8, 200, 2400, 0.004, 0.07, r); }),
  rustle: S(4, 0.6, (o, r) => { for (let i = 0; i < 12; i++) hiss(o, 0.3 * r(), 0.3 + 0.7 * r(), 1300, 6500, 0.006, 0.02, r); }),
  glass: S(3, 0.7, (o, r) => { hiss(o, 0, 0.8, 1500, 9000, 0.0005, 0.008, r); ring(o, 0.001, [[300, 0.5, 0.06]]); for (let i = 0; i < 11; i++) ring(o, 0.36 * r() ** 1.5, [[2100 + 3600 * r(), 0.16 * (0.3 + r()), 0.12], [5200 + 1500 * r(), 0.06, 0.06]]); }),
  // places. Every bird is a phrase of its own
  finch: S(3, 1.5, (o, r) => { let t = 0; const n = 7 + Math.floor(3 * r()); for (let i = 0; i < n; i++) { const f = 4300 - 1500 * (i / n); whistle(o, t, 0.06 + 0.03 * (i / n), f * 1.18, f * 0.86, 0.5 + 0.5 * (i / n)); t += 0.085 + 0.035 * (i / n); } whistle(o, t + 0.02, 0.14, 2600, 3700, 1); }),
  tit: S(3, 1.2, (o, r) => { const f = 3500 + 500 * r(), n = 2 + Math.floor(2 * r()); for (let i = 0; i < n; i++) { whistle(o, i * 0.33, 0.12, f * 1.28, f * 1.25, 0.8); whistle(o, i * 0.33 + 0.15, 0.14, f, f * 0.97, 1); } }),
  blackbird: S(5, 2.2, (o, r) => { let t = 0; for (let i = 0; i < 5 && t < 1.7; i++) { const f = 1700 + 900 * r(), long = 0.12 + 0.2 * r(); whistle(o, t, long, f, f * (0.82 + 0.4 * r()), 1, 0.006 + 0.01 * r(), 8); t += long + 0.03 + 0.07 * r(); } for (let i = 0; i < 4; i++) whistle(o, t + i * 0.045, 0.035, 4200, 3300 + 900 * r(), 0.3); }),
  lark: S(3, 1.8, (o, r) => { for (let t = 0; t < 1.6; t += 0.055 + 0.03 * r()) { const f = 2900 + 1700 * r(); whistle(o, t, 0.045, f, f * (0.85 + 0.35 * r()), 0.4 + 0.6 * Math.sin((Math.PI * t) / 1.6)); } }),
  hawk: S(2, 1.1, (o, r) => { whistle(o, 0, 0.85, 2750, 1950, 1, 0.022, 62); hiss(o, 0.02, 0.3, 1900, 3200, 0.1, 0.2, r); }),
  owl: S(2, 2, (o, r) => { const f = 365 + 30 * r(); whistle(o, 0, 0.34, f, f * 0.95, 0.9); whistle(o, 0.95, 0.12, f, f, 0.6); whistle(o, 1.12, 0.7, f * 1.04, f * 0.92, 1, 0.012, 7); }),
  frog: S(4, 0.5, (o, r) => { const f = 620 + 260 * r(), n = 6 + Math.floor(6 * r()); for (let i = 0; i < n; i++) ring(o, 0.01 + i * 0.026, [[f, 0.7, 0.02], [f * 2.1, 0.35, 0.014], [f * 3.3, 0.12, 0.01]], Math.sin((Math.PI * (i + 1)) / (n + 1))); }),
  cricket: S(4, 0.22, (o, r) => { const f = 3900 + 700 * r(), n = 3 + Math.floor(2 * r()); for (let i = 0; i < n; i++) whistle(o, 0.004 + i * 0.034, 0.02, f, f * 0.985, 0.55 + 0.45 * (i / n)); }),
} satisfies Record<string, Shot>;
export type ShotName = keyof typeof SHOTS;

// ---- noises that go on ----------------------------------------------------------------------------------
/** Joins the end to the beginning so that nobody hears where it starts again. */
function seam(o: Wave, long: number): Wave { const n = Math.floor(long * RATE), f = o.length - n, e = o.slice(0, n); for (let i = 0; i < f; i++) { const t = i / f; e[i] = o[i] * Math.sqrt(t) + o[n + i] * Math.sqrt(1 - t); } return e; }
/** The same loudness for every loop: the average is what counts, not the peaks. */
export function even(o: Wave, rms = 0.2, most = 0.98): Wave {
  let mean = 0; for (const x of o) mean += x; mean /= o.length; let sum = 0; for (let i = 0; i < o.length; i++) { o[i] -= mean; sum += o[i] * o[i]; }
  const k = rms / Math.sqrt(sum / o.length || 1); for (let i = 0; i < o.length; i++) { const x = o[i] * k, a = Math.abs(x), knee = most * 0.7; o[i] = a <= knee ? x : Math.sign(x) * (knee + (most - knee) * Math.tanh((a - knee) / (most - knee))); } return o;
}
/** Steady hits, each a little different: `hit` draws one into a loop that is closed like a ring. */
function train(seconds: number, each: number, loose: number, r: Dice, hit: (o: Wave, at: number, i: number) => void): Wave { const tail = 0.3, o = make(seconds + tail), n = Math.round(seconds * each); for (let i = 0; i < n; i++) hit(o, (i + loose * (r() - 0.5)) / each + 0.004, i); const e = make(seconds); for (let i = 0; i < e.length; i++) e[i] = o[i] + (o[e.length + i] ?? 0); return e; }
/** A tone that wavers without ever repeating within the loop: whole turns only, so it closes. */
const waver = (r: Dice, turns: number[], depth: number) => { const p = turns.map(k => [k, r() * TAU, depth * (0.5 + r()) / Math.sqrt(turns.length)]); return (t: number) => p.reduce((s, [k, a, d]) => s + d * Math.sin(TAU * k * t + a), 0); };

/** How many beats a second each of these has when it is played at its own pace. */
export const PACE = { chain: 24, track: 9, ratchet: 26, propeller: 42, mesh: 420, squeal: 780, turbo: 3000 };
export const LOOPS = {
  /** As much of every octave: wind, rolling, steam and water all begin here. */
  pink: r => { const o = make(4.3); let a = 0, b = 0, c = 0, d = 0; for (let i = 0; i < o.length; i++) { const w = r() * 2 - 1; a = 0.99765 * a + w * 0.099046; b = 0.963 * b + w * 0.2965164; c = 0.57 * c + w * 1.0526913; d += (a + b + c + w * 0.1848 - d) * 0.9; o[i] = d; } return seam(o, 4); },
  /** Stones and sand against the tyre: many tiny ones and now and then a big one. */
  grit: r => train(3.2, 150, 1.6, r, (o, t) => { const a = r() ** 4, f = 900 * 5 ** r(); hiss(o, t, a * 0.9, 700, 7000, 0.0003, 0.001 + 0.002 * r(), r); ring(o, t, [[f, 0.5, 0.006 + 4 / f]], a); }),
  /** Rubber that sticks and slips. */
  squeal: r => {
    const long = 2, n = long * RATE, o = make(long), f = make(long), v = make(long), wave = (into: Wave, turns: number[], depth: number, base: number) => { into.fill(base); for (const k of turns) { const p = r() * TAU, d = (depth * (0.5 + r())) / Math.sqrt(turns.length), w = (TAU * k) / n; for (let i = 0; i < n; i++) into[i] += d * Math.sin(w * i + p); } };
    for (const [hz, a] of [[780, 1], [842, 0.55], [1165, 0.3]]) { wave(f, [3, 8, 19, 37], 0.03, 1); wave(v, [2, 5, 13, 29], 0.35, 1); let sum = 0, p = 0; for (const x of f) sum += x; const k = (Math.round(hz * long) * TAU) / sum; for (let i = 0; i < n; i++) { p += f[i] * k; const s = Math.sin(p); o[i] += a * v[i] * (s + 0.5 * Math.tanh(2.5 * s)); } }
    const x = make(long + 0.2); hiss(x, 0, 0.7, 600, 3200, 0.001, 99, r); const h = seam(x, long); for (let i = 0; i < n; i++) o[i] += h[i]; return o;
  },
  /** A rocket motor: a deep roar that flutters, with a hiss on top. */
  roar: r => { const o = make(3.3), shake = waver(r, [23, 37, 61, 97, 141], 0.55); hiss(o, 0, 1.5, 45, 420, 0.001, 99, r); hiss(o, 0, 0.5, 600, 4200, 0.001, 99, r); const e = seam(o, 3); for (let i = 0; i < e.length; i++) e[i] *= 1 + shake(i / e.length); return e; },
  chain: r => train(2.5, PACE.chain, 0.25, r, (o, t, i) => { const a = 0.6 + 0.4 * r() + (i % 2 ? 0 : 0.2); tick(o, t, 0.6 * a, r, 7000); ring(o, t, [[1720, 0.25, 0.018], [3010, 0.2, 0.014], [690, 0.3, 0.025]], a, 0.96 + 0.08 * r()); hiss(o, t + 0.01, 0.12, 900, 4000, 0.01, 0.01, r); }),
  track: r => train(4, PACE.track, 0.18, r, (o, t, i) => { const a = 0.6 + 0.4 * r(); thump(o, t, 95, 0.35 * a, 0.06); tick(o, t, 0.5 * a, r, 5000); ring(o, t, [[238, 0.45, 0.05], [561, 0.4, 0.05], [1190, 0.25, 0.04], [2130, 0.12, 0.03]], a, 0.92 + 0.16 * r()); if (i % 7 === 3) whistle(o, t + 0.02, 0.09, 1150 + 300 * r(), 980, 0.05, 0.02, 40); }),
  ratchet: r => train(2, PACE.ratchet, 0.03, r, (o, t) => { const a = 0.8 + 0.2 * r(); tick(o, t, 0.7 * a, r); ring(o, t, [[2380, 0.4, 0.012], [3710, 0.25, 0.01], [1120, 0.3, 0.014]], a, 0.99 + 0.02 * r()); }),
  propeller: r => train(2, PACE.propeller, 0.04, r, (o, t, i) => { const a = i % 3 ? 0.85 : 1; slide(o, t, 0.022, 130, 70, a, 0.005, 0.3); hiss(o, t, 0.75 * a, 250, 2100, 0.006, 0.005, r); }),
  /** Teeth rolling through each other: they whine at the pace at which they meet, and swell a little with every turn. */
  mesh: r => { const n = 2 * RATE, o = new Float32Array(n), turn = PACE.mesh * 2 / 24, am = waver(r, [turn, turn * 2, Math.round(turn * 2.8), 3], 0.22), fm = waver(r, [2, 5, turn], 0.25); for (let i = 0; i < n; i++) { const t = i / n, p = TAU * PACE.mesh * 2 * t + fm(t); o[i] = (1 + am(t)) * (Math.sin(p) + 0.5 * Math.sin(2 * p + 1) + 0.24 * Math.sin(3 * p + 2) + 0.1 * Math.sin(4 * p)); } return o; },
  turbo: r => { const n = 2 * RATE, o = new Float32Array(n); for (const [k, a] of [[1, 1], [1.007, 0.45], [1.98, 0.12]]) { const hz = Math.round(PACE.turbo * k * 2), w = waver(r, [3, 8, 13, 29, 47], 1.6); for (let i = 0; i < n; i++) { const t = i / n; o[i] += a * Math.sin(TAU * hz * t + w(t)); } } const h = seam((() => { const x = make(2.2); hiss(x, 0, 2.2, 1800, 5200, 0.001, 99, r); return x; })(), 2); for (let i = 0; i < n; i++) o[i] += h[i]; return o; },
  /** A stream: a soft rush and countless bubbles. */
  water: r => { const o = make(4.8); hiss(o, 0, 0.45, 300, 1800, 0.001, 99, r); for (let i = 0; i < 450; i++) { const f = 420 * 4 ** r(); slide(o, 4.7 * r(), 0.015 + 9 / f, f, f * (1.1 + 0.4 * r()), 0.16 * r() ** 2, 0.004); } return seam(o, 4.5); },
} satisfies Record<string, (r: Dice) => Wave>;
export type LoopName = keyof typeof LOOPS;
const seedOf = (name: string) => [...name].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
export const drawShot = (name: ShotName, take: number): Wave => SHOTS[name].make(dice(seedOf(name) + take * 7919), take);
export const drawLoop = (name: LoopName): Wave => even(LOOPS[name](dice(seedOf(name))));
