import type { Part, PartSpec } from './build.ts';
import { cells } from './build.ts';
import type { Hull } from './inventbodies.ts';
import type { Bench, Luck } from './inventkit.ts';
import { DARK, at, beam, body, both, slab } from './inventkit.ts';
import type { Ride } from './inventmoves.ts';
import { neck, turret } from './robotparts.ts';

/**
 * Weapons and tools, one row each: where it goes, who gets it, and how it is laid down. None has to fit: one that does not is left out, and another is tried.
 * What has to be worked while it fights is put down in `Act`; robottools.ts presses the keys for it.
 */
export type Deed = 'spins' | 'strikes' | 'lifts' | 'stabs' | 'boosts' | 'launches' | 'drops' | 'booms';
/** `reach`: how far ahead of the middle it still gets somebody, in studs. `sign`: which of the two keys. `on`: the number of a part without which it does nothing. */
export interface Act { does: Deed; keys: 'c' | 'x' | 'v' | 'z'; sign: 1 | -1; reach: number; on: number }
export interface Fitted { id: ToolId; acts: Act[]; parts: Part[] }
export interface Ask { luck: Luck; size: number; level: number; ride: Ride; hull: Hull }
type Where = 'front' | 'top' | 'rear';
interface Row { where: Where; /** first level */ from: number; often: number; /** sizes */ of: [number, number]; /** uses the key for tools: only one of those at a time */ keys?: boolean; flies?: boolean | 'only'; lay(b: Bench, a: Ask): PartSpec[] | null; act?(b: Bench, mine: Part[], a: Ask): Omit<Act, 'on'> & { on: Part | undefined } }
const A = 0, B = 1, C = 2;

/** A wheel in the middle, in front: whatever goes there has to go over it. */
const single = (r: Ride) => { const w = r.wheels.find(w => w.z === 0 && w.x > r.x1); return w && { top: Math.ceil(w.y + 0.5 + w.r + 0.1), ahead: Math.ceil(w.x + w.r + 0.55) }; };
/** The first free column ahead in this row, measured at the middle line; none if the nose is not that high. */
function front(b: Bench, r: Ride, y: number, far = 99): { x: number; held: PartSpec[] } | null {
  const one = single(r); if (one && y < one.top) return null; let x = 22; while (x > 0 && !b.on(x, y, 0)) x--; if (x <= 0) return null; x++; const clear = Math.min(far, Math.max(x, one?.ahead ?? x, ...r.wheels.filter(w => Math.abs(w.z) > 0).map(w => Math.ceil(w.x + w.r + 0.55)))); return { x: clear, held: clear > x ? [stem(b, x, y, clear - x)] : [] };
}
/** What carries a tool that has to stand further out: three studs wide if there is room, as a single beam would break under a wide one. */
const stem = (b: Bench, x: number, y: number, n: number): PartSpec => { for (let k = x; k < x + n; k++) if (!b.free(k, y, 1) || !b.free(k, y, -1)) return beam(x, y, 0, n); return body('block', [x, y, -1], [n, 1, 3], DARK); };
function rear(b: Bench, r: Ride, y: number): { x: number; held: PartSpec[] } | null {
  let x = -22; while (x < 0 && !b.on(x, y, 0)) x++; if (x >= 0) return null; x--; const clear = Math.min(x, ...r.wheels.filter(w => Math.abs(w.z) > 0).map(w => Math.floor(w.x - w.r - 0.55))); return { x: clear, held: clear < x ? [beam(clear + 1, y, 0, x - clear)] : [] };
}
/** The best of the rows from `lo` to `hi` to put something on: the one that is furthest ahead. */
const row = (b: Bench, r: Ride, lo: number, hi: number) => { let best: { x: number; held: PartSpec[]; y: number } | null = null; const one = single(r); if (one) { hi = Math.max(one.top + 2, hi); } for (let y = lo; y <= hi; y++) { const f = front(b, r, y); if (f && (!best || f.x + f.held.length * 0.5 > best.x + best.held.length * 0.5)) best = { ...f, y }; } return best; };
const nosecone = (x: number, y: number, z: number, n: number, color = DARK) => body('nosecone', [x, y, z], [n, 1, 1], color);
const tip = (l: Part[]) => Math.max(...l.flatMap(p => cells(p).map(c => c[0]))) + 0.5, find = (l: Part[], ...ids: string[]) => l.find(p => ids.includes(p.id));

export const TOOLS = {
  // ---- in front --------------------------------------------------------------------------------------------
  /** A wide shovel that runs down nearly to the ground: it gets under things. Any lower, and it would dig itself in when it brakes. */
  plough: { where: 'front', from: 2, often: 2.2, of: [1, 4], lay: (b, { luck, ride: r, size, hull }) => { const f = row(b, r, 1, 2); if (!f) return null; const w = Math.min(7, Math.max(2, r.wide + luck.int(-1, 1))), y = 1, h = Math.max(f.y - y + 1, Math.min(f.y - y + 1 + luck.int(0, 1), Math.floor(hull.face.at[1] - 1 - y))); return [...f.held, body('slope', [f.x, y, -w], [luck.int(2, 3) + (size > 2 ? 1 : 0), h, 2 * w + 1], luck.of([A, B, C]))]; } },
  /** A thick plate with spikes. */
  spikes: { where: 'front', from: 2, often: 1.8, of: [0, 4], lay: (b, { luck, ride: r, size }) => { const f = row(b, r, 1, 3); if (!f) return null; const w = Math.max(2, Math.min(5, r.wide - luck.int(0, 2))), h = luck.int(1, 2), n = luck.int(2, size > 2 ? 4 : 3), step = luck.of([2, 2, 4]), list = [body('block', [f.x, f.y, -w], [1, h, 2 * w + 1], luck.of([B, DARK]))]; for (let z = w % step; z <= w; z += step) list.push(...(z ? both(nosecone(f.x + 1, f.y, z, n)) : [nosecone(f.x + 1, f.y, 0, n)])); return [...f.held, ...list]; } },
  /** One long spear, or two tusks. */
  lance: { where: 'front', from: 1, often: 1.6, of: [0, 3], lay: (b, { luck, ride: r, size }) => { const f = row(b, r, 2, 4) ?? row(b, r, 1, 1); if (!f) return null; const n = luck.int(4, 6) + size, two = luck.is(0.4); return two ? [...f.held, beam(f.x, f.y, -2, 5, 'z', A), ...both(beam(f.x + 1, f.y, 2, n - 2, 'x', A), nosecone(f.x + n - 1, f.y, 2, 2, C))] : [...f.held, beam(f.x, f.y, 0, n, 'x', A), ...(luck.is(0.5) ? both(body('block', [f.x + 1, f.y, 1], [1, 1, 1], C)) : []), nosecone(f.x + n, f.y, 0, 2, C)]; } },
  /** A plain strong bar: better than nothing, and for the smallest the only thing. */
  bumper: { where: 'front', from: 1, often: 1.3, of: [0, 2], lay: (b, { luck, ride: r }) => { const f = row(b, r, 1, 2); if (!f) return null; const w = Math.max(2, r.wide - 1); return [...f.held, ...both(beam(f.x, f.y, 1, w - 1, 'z', luck.of([B, DARK])), body('tube', [f.x, f.y, w], [1, 1, 1], C)), body('block', [f.x, f.y, 0], [1, 1, 1], B)]; } },
  /** A fist on a piston. */
  puncher: { where: 'front', from: 2, often: 1.6, of: [1, 4], keys: true, lay: (b, { luck, ride: r, size }) => { const f = row(b, r, 2, 4) ?? row(b, r, 1, 1); if (!f) return null; const d = f.y > 1 ? 1 : 0, big = size > 2 ? 3 : 2; return [...f.held, at('piston', f.x, f.y, 0, 'x', { channel: 'c' }), luck.is(0.6) ? body('block', [f.x + 3, f.y - d, -1], [big, 2 + d, 3], C) : body('nosecone', [f.x + 3, f.y - d, -1], [3, 3, 3], C)]; }, act: (b, l) => ({ does: 'stabs', keys: 'c', sign: 1, reach: tip(l) + 3, on: find(l, 'piston') }) },
  /** A shovel that flies up: whoever stands on it does as well. */
  flipper: { where: 'front', from: 2, often: 1.8, of: [1, 4], keys: true, lay: (b, { luck, ride: r }) => { const f = front(b, r, 1); if (!f) return null; const n = 3, w = luck.int(2, 3); return [...f.held, body('block', [f.x, 1, 0], [2, 1, 1], DARK), ...both(at('servo', f.x + 1, 1, 1, 'z', { channel: 'c', tune: 3 }), beam(f.x + 1, 1, 2, n, 'x', DARK)), slab(f.x + n + 1, 1, luck.int(2, 3), 1, w, C, 'slope')]; }, act: (b, l) => ({ does: 'lifts', keys: 'c', sign: 1, reach: tip(l), on: find(l, 'servo') }) },
  /** A fork like that of a forklift. It is much stronger than its wheels are. */
  forklift: { where: 'front', from: 2, often: 1.2, of: [1, 4], keys: true, lay: (b, { luck, ride: r }) => { const f = front(b, r, 1); if (!f) return null; const n = luck.int(3, 4); return [...f.held, at('piston', f.x, 1, 0, 'y', { channel: 'c' }), body('block', [f.x, 4, -1], [1, 1, 3], DARK), ...both(beam(f.x + 1, 1, 1, 4, 'y', C), beam(f.x + 2, 1, 1, n, 'x', C))]; }, act: (b, l) => ({ does: 'lifts', keys: 'c', sign: 1, reach: tip(l), on: find(l, 'piston') }) },
  /** Two bars that go round in front, one at each side of their motor. */
  saws: { where: 'front', from: 2, often: 1.8, of: [1, 4], keys: true, lay: (b, { luck, ride: r }) => { const f = row(b, r, 2, 3); if (!f) return null; const z = luck.int(2, 3), e = luck.int(1, 2); return [...f.held, beam(f.x, f.y, 0, 2 + e), at('hubmotor', f.x + 2 + e, f.y, 0, 'z', { channel: 'c' }), ...(z > 2 ? both(at('axle', f.x + 2 + e, f.y, 1, 'z', { n: 1 })) : []), ...both(at('turn', f.x + 2 + e, f.y, z - 1, 'z'), beam(f.x + 2 + e, f.y - e, z, 2 * e + 1, 'y', C), body('nosecone', [f.x + 3 + e, f.y + e, z], [1, 1, 1], DARK), body('nosecone', [f.x + 1 + e, f.y - e, z], [1, 1, 1], DARK, '-x'))]; }, act: (b, l) => ({ does: 'spins', keys: 'c', sign: 1, reach: tip(l), on: find(l, 'hubmotor') }) },
  /** A bar with weights at both ends that goes round close to the ground. */
  mower: { where: 'front', from: 3, often: 1.5, of: [2, 4], keys: true, lay: (b, { luck, ride: r }) => { const f = row(b, r, 3, 5); if (!f) return null; const e = luck.int(3, 4), x = f.x + e + 1; return [...f.held, beam(f.x, f.y, 0, e + 1), at('hubmotor', x, f.y, 0, '-y', { channel: 'c' }), at('turn', x, f.y - 1, 0, '-y'), beam(x, f.y - 2, -e + 1, 2 * e - 1, 'z', C), ...both(at('ballast', x, f.y - 2, e))]; }, act: (b, l) => ({ does: 'spins', keys: 'c', sign: 1, reach: tip(l), on: find(l, 'hubmotor') }) },
  /** A bomb on a pole. Once. */
  bomb: { where: 'front', from: 2, often: 1, of: [0, 3], lay: (b, { luck, ride: r, size, level }) => { const f = row(b, r, 2, 3) ?? row(b, r, 1, 1); if (!f) return null; const n = luck.int(3, 5); return size > 1 && level > 2 && luck.is(0.5) && f.y > 1 ? [...f.held, beam(f.x, f.y, 0, n), body('block', [f.x + n - 1, f.y - 1, -1], [2, 1, 3], C), at('bigwarhead', f.x + n, f.y, 0, 'x')] : [...f.held, beam(f.x, f.y, 0, n), body('block', [f.x + n - 1, f.y, 1], [1, 1, 1], C), body('block', [f.x + n - 1, f.y, -1], [1, 1, 1], C), ...[-1, 0, 1].map(z => at('warhead', f.x + n, f.y, z, 'x')), ...(f.y > 1 ? [body('block', [f.x + n - 1, f.y - 1, -1], [2, 1, 3], C)] : [])]; }, act: (b, l) => ({ does: 'booms', keys: 'z', sign: 1, reach: tip(l), on: find(l, 'warhead', 'bigwarhead') }) },

  // ---- on top ------------------------------------------------------------------------------------------------
  /** A machine gun that looks round on a neck. */
  sentry: { where: 'top', from: 2, often: 2, of: [0, 4], flies: false, lay: (b, { luck, hull }) => top(b, hull, (x, y) => neck(x, y, luck.of([A, B]), luck.is(0.3) ? [at('machinegun', x - 1, y + 2, 2), at('lightbarrel', x + 2, y + 2, 2, 'x', { n: luck.int(3, 5) })] : [at('machinegun', x - 1, y + 2, 2)])) },
  /** A small cannon that fires fast, on the same neck. */
  rapid: { where: 'top', from: 3, often: 1.5, of: [1, 4], lay: (b, { luck, hull }) => top(b, hull, (x, y) => neck(x, y, luck.of([A, B]), [at('autocannon', x - 1, y + 2, 2), at('lightbarrel', x + 1, y + 2, 2, 'x', { n: luck.int(4, 7) })])) },
  /** A real turret. */
  cannon: { where: 'top', from: 3, often: 3, of: [2, 4], lay: (b, { luck, hull, size, level }) => top(b, hull, (x, y) => cannon(x, y, luck, size, level)) },
  /** Weights on long arms, which go round over everybody's head, or not quite. */
  carousel: { where: 'top', from: 3, often: 1.1, of: [1, 3], keys: true, lay: (b, { luck, hull, ride: r }) => top(b, hull, (x, y) => { const n = Math.max(r.wide + 1, luck.int(5, 8)), drop = Math.max(1, y + 4 - 3); return [at('bigmotor', x, y, 0, 'y', { channel: 'c' }), at('turn', x, y + 3, 0, 'y'), body('block', [x, y + 4, 0], [1, 1, 1], C), ...both(beam(x, y + 4, 1, n, 'z', A), beam(x, y + 3, n, drop - 1, '-y', B), at('ballast', x, y + 4 - drop, n))]; }), act: (b, l) => ({ does: 'spins', keys: 'c', sign: 1, reach: 6, on: find(l, 'bigmotor') }) },
  /** A heavy hammer that comes down in front. */
  hammer: { where: 'top', from: 2, often: 1.7, of: [1, 4], keys: true, lay: (b, { luck, hull, ride: r, size }) => top(b, hull, (x, y) => { const s = y + 1, n = Math.max(4, Math.min(6, hull.nose.x - x + 1)), big = size > 3; return [body('block', [x, y, 0], [1, s - y + 1, 1], DARK), ...both(at('servo', x, s, 1, 'z', { channel: 'c', tune: 4 }), beam(x, s, 2, n + 1, 'y', DARK)), slab(x, s + n - 1, 1, 2, 1, C), at('ballast', x + 1, s + n, 0), ...both(big ? at('ballast', x + 1, s + n, 1) : body('block', [x + 1, s + n, 1], [1, 1, 1], C)), body('nosecone', [x + 2, s + n, 0], [2, 1, 1], DARK)]; }), act: (b, l) => ({ does: 'strikes', keys: 'c', sign: -1, reach: Math.max(5, tip(l) + 2), on: find(l, 'servo') }) },
  /** A crane with a heavy ball on a chain of hinges. It swings by itself. */
  ball: { where: 'top', from: 2, often: 1.2, of: [1, 4], lay: (b, { luck, hull, size }) => top(b, hull, (x, y) => { const h = luck.int(4, 6), n = hull.nose.x + luck.int(2, 4) - x, t = y + h; return [body('block', [x - 1, y, 0], [2, h, 1], B), beam(x - 2, t, 0, n + 3, 'x', B), at('ballast', x - 3, t, 0), at('hinge', x + n, t - 1, 0, '-y'), beam(x + n, t - 2, 0, Math.max(1, t - 5), '-y', DARK), at('ballast', x + n, 2 + Math.max(0, 1 - Math.max(1, t - 5) + t - 5), 0), ...(size > 2 ? both(at('ballast', x + n, 2, 1)) : [])]; }) },
  /** Rockets side by side, pointing where it points. */
  rockets: { where: 'top', from: 3, often: 1.6, of: [1, 4], lay: (b, { luck, hull }) => top(b, hull, (x, y) => { const n = luck.int(3, 4); for (let k = x - 2; k <= x + n; k++) if (!b.free(k, y, 4) || !b.free(k, y - 1, 3) || !b.free(k, y + 1, 3) || k !== x && !b.free(k, y, 2)) return []; return [body('block', [x, y, -1], [1, 1, 3], B), ...both(at('release', x, y, 2, 'z', { channel: 'x' }), body('booster', [x - 1, y, 3], [n, 1, 1], A, 'x', { channel: 'x', tune: 2 }), at('warhead', x - 1 + n, y, 3, 'x', { channel: 'z' }), beam(x - 1, y - 1, 3, n + 1, 'x', DARK))]; }), act: (b, l) => ({ does: 'launches', keys: 'x', sign: 1, reach: 70, on: find(l, 'release') }) },

  // ---- behind ------------------------------------------------------------------------------------------------
  /** Two solid boosters, for one wild charge. */
  boosters: { where: 'rear', from: 2, often: 1.6, of: [0, 3], lay: (b, { luck, ride: r, hull }) => { const t = hull.tail, n = luck.int(2, 4), f = rear(b, r, t.y) ?? rear(b, r, 1); if (!f) return null; const y = b.on(f.x + 1, t.y, 0) || f.held.length ? t.y : 1; return [...f.held, beam(f.x, y, -1, 3, 'z', DARK), ...both(body('booster', [f.x - n, y, 1], [n, 1, 1], A, 'x', { channel: 'v' }))]; }, act: (b, l) => ({ does: 'boosts', keys: 'v', sign: 1, reach: 60, on: find(l, 'booster') }) },
  /** A long tail with a weight at its end. */
  club: { where: 'rear', from: 1, often: 1.1, of: [0, 3], lay: (b, { luck, ride: r, hull }) => { const f = rear(b, r, hull.tail.y) ?? rear(b, r, 1); if (!f) return null; const y = b.on(f.x + 1 + f.held.length, hull.tail.y, 0) ? hull.tail.y : 1, n = luck.int(3, 6); return [...f.held, beam(f.x - n + 1, y, 0, n, 'x', A), body('block', [f.x - n, y, -1], [1, 1, 3], DARK), body('nosecone', [f.x - n - 2, y, 0], [2, 1, 1], C, '-x')]; } },
  /** It leaves bombs behind for whoever follows too closely. */
  layer: { where: 'rear', from: 3, often: 1.1, of: [1, 4], lay: (b, { ride: r }) => { const f = rear(b, r, 2) ?? rear(b, r, 1); if (!f) return null; const y = b.on(f.x + 1, 2, 0) ? 2 : 1; return [...f.held, beam(f.x, y, -2, 5, 'z', B), ...both(at('release', f.x - 1, y, 2, '-x', { channel: 'v' }), at('warhead', f.x - 2, y, 2, '-x', { channel: 'z' }))]; }, act: (b, l) => ({ does: 'drops', keys: 'v', sign: 1, reach: 20, on: find(l, 'release') }) },
  /** A plate that covers its back. */
  backplate: { where: 'rear', from: 3, often: 1.3, of: [1, 4], lay: (b, { luck, ride: r }) => { const f = rear(b, r, 1); if (!f) return null; const w = Math.max(2, r.wide - 1), h = luck.int(2, 3); return [...f.held, luck.is(0.5) ? body('block', [f.x, 1, -w], [1, h, 2 * w + 1], B) : body('slope', [f.x - 1, 1, -w], [2, h, 2 * w + 1], B, '-x')]; } },
  /** Under a flyer: a gun that nods. */
  sting: { where: 'front', from: 2, often: 3, of: [0, 4], flies: 'only', lay: (b, { ride: r, luck }) => { const y = r.y - 2, two = luck.is(0.4); for (let x = r.x1 + 1; x > r.x1 - 3; x--) { if (!b.on(x - 1, r.y, 0)) continue; return [beam(x - 1, y, 0, 2, 'y'), at('servo', x, y, 0, 'z', { channel: 'b', tune: 3 }), at('machinegun', x, y, 1), ...(two ? [at('lightbarrel', x + 3, y, 1, 'x', { n: 3 })] : [])]; } return null; } },
  /** And bombs under its belly. */
  bombs: { where: 'rear', from: 3, often: 1.5, of: [0, 4], flies: 'only', lay: (b, { ride: r }) => [beam(r.x0, r.y - 1, 0, 1), ...both(body('block', [r.x0, r.y - 1, 1], [1, 1, 1], DARK)), ...both(at('release', r.x0, r.y - 2, 1, '-y', { channel: 'v' }), at('warhead', r.x0, r.y - 3, 1, '-y', { channel: 'z' }))], act: (b, l) => ({ does: 'drops', keys: 'v', sign: 1, reach: 6, on: find(l, 'release') }) },
} satisfies Record<string, Row>;
export type ToolId = keyof typeof TOOLS;
const ROWS: Record<ToolId, Row> = TOOLS;

/** Puts it on the first of the flat places where it goes; each is tried one stud ahead and one behind as well. */
function top(b: Bench, h: Hull, lay: (x: number, y: number) => PartSpec[]): PartSpec[] | null { for (const t of h.tops) for (const d of [0, 1, -1, 2, -2]) { if (!b.on(t.x + d, t.y - 1, 0)) continue; const l = lay(t.x + d, t.y); if (l.length && b.put(...l)) return l; } return null; }
/** A turret with a gun, in one of several shapes. What the barrel weighs is made up for behind. */
function cannon(x: number, y: number, luck: Luck, size: number, level: number): PartSpec[] {
  const n = luck.int(4, 5 + size) + (luck.is(0.25) ? 2 : 0), long = n > 8, tune = long ? 2 : luck.of(level > 4 ? [1, 2, 3] : [1, 1, 2]), twin = level > 3 && size > 2 && !long && luck.is(0.35), kind = luck.int(0, 2), c = luck.of([A, B]), at4 = (p: PartSpec[]) => p.map(q => ({ ...q, pos: [q.pos[0] + x, q.pos[1], q.pos[2]] as typeof q.pos }));
  return turret(x, y, tune, n, twin, 0, () => at4([body('block', [-2, y + 1, -1], [4, 1, 3], c), at('ballast', -3, y + 1, 0), ...(n > 6 || twin ? [at('ballast', -4, y + 1, 0)] : []), ...(twin ? [body('block', [-2, y + 2, -1], [3, 2, 3], c), body('slope', [1, y + 3, 0], [2, 1, 1], C)] : kind === 0 ? [body('block', [-2, y + 2, -1], [3, 1, 2], c), body('curve', [1, y + 2, -1], [1, 1, 2], c), body('dome', [-1, y + 3, -1], [2, 1, 1], B)] : kind === 1 ? [body('block', [-2, y + 2, -1], [3, 2, 2], c), body('slope', [-4, y + 2, -1], [2, 2, 2], B, '-x')] : [body('slope', [-1, y + 2, -1], [3, 2, 2], c), body('block', [-3, y + 2, -1], [2, 2, 2], B)])]));
}

/** How many it gets: none or one near home, and up to three far out. */
const COUNT = [[0, 1, 1], [1, 1, 2], [1, 2, 2], [2, 2, 3], [2, 3, 3]];
/** Which it is to get is settled before its body is, because a big gun needs room. */
export function wishes(luck: Luck, level: number, size: number, flies: boolean, role: number, body: string): ToolId[] {
  const many = flies ? luck.int(1, 2) : luck.of(COUNT[level - 1]), out: ToolId[] = []; let keys = false, guns = 0; const ids = Object.keys(ROWS) as ToolId[];
  for (let n = 0; n < many; n++) { const id = luck.weigh(ids, k => { const t = ROWS[k], gun = ARMS.includes(k); return out.includes(k) || level < t.from || size < t.of[0] || size > t.of[1] || flies !== (t.flies === 'only') || t.keys && keys || gun && guns || out.some(o => ROWS[o].where === t.where && t.where !== 'rear') || n === 0 && t.where === 'rear' && !flies || role === 1 && n === 0 && level > 1 && !gun || role === 2 && n === 0 && gun || body === 'golem' && k === 'carousel' ? 0 : t.often; }); if (out.includes(id) || flies !== (ROWS[id].flies === 'only') || level < ROWS[id].from) break; out.push(id); keys ||= !!ROWS[id].keys; if (ARMS.includes(id)) guns++; }
  return out;
}
export const ARMS: ToolId[] = ['sentry', 'rapid', 'cannon', 'sting', 'rockets'];
/** Puts one on, if it fits. */
export function fit(b: Bench, id: ToolId, a: Ask): Fitted | null { const t = ROWS[id], was = b.parts.length, l = t.lay(b, a); if (!l || b.parts.length === was && !b.put(...l)) return null; const parts = b.parts.slice(was), act = t.act?.(b, parts, a); return { id, parts, acts: act?.on ? [{ ...act, on: act.on.uid }] : [] }; }
