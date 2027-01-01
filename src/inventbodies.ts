import type { Bench, Luck } from './inventkit.ts';
import { DARK, at, beam, body, both, slab } from './inventkit.ts';
import type { Ride } from './inventmoves.ts';
import type { V3 } from './math.ts';
import type { Face } from './robotparts.ts';
import { CREAM } from './robotparts.ts';

/**
 * Bodies: what somebody is, seen from afar. Each is a drawing with free measures, laid over whatever chassis it gets, and says where it leaves room for
 * weapons and where its face is. A body that does not fit says so with a Misfit, and the inventor tries something else.
 */
export type Mood = 'round' | 'plain' | 'sharp';
/** A flat place on top: the first free row, and how many studs are free and firm round its middle. */
export interface Top { x: number; y: number; room: number }
export interface Hull {
  face: Face; mast: V3; /** best first */ tops: Top[]; /** the first column in front of it, and the lowest row that is free there */ nose: { x: number; y: number; w: number; top: number }; tail: { x: number; y: number; w: number }; pipes?: V3[]; wears: string[];
}
export interface Want { luck: Luck; mood: Mood; /** 0 small to 4 huge */ size: number; level: number; /** a large weapon goes on top, so leave room and stay low */ gun: boolean }
type Maker = (b: Bench, r: Ride, w: Want) => Hull;
const A = 0, B = 1, C = 2;

// ---- what they have in common ----------------------------------------------------------------------------
/** The first column ahead of the front wheels, and the last one behind the rear ones. */
const ahead = (r: Ride) => Math.max(r.x1 + 1, ...r.wheels.filter(w => Math.abs(w.z) > 0).map(w => Math.ceil(w.x + w.r + 0.55))), behind = (r: Ride) => Math.min(r.x0 - 1, ...r.wheels.filter(w => Math.abs(w.z) > 0).map(w => Math.floor(w.x - w.r - 0.55)));
/** A level floor over motors that stand up through the deck. */
const floor = (b: Bench, r: Ride, color = A) => { if (r.deck > r.y + 1) b.fill([r.x0, r.y + 1, -1], [r.x1 - r.x0 + 1, r.deck - r.y - 1, 3], color); };
/** Up to above the wheels with a narrow part, so that what comes on top may be as wide as the wheels. Says the row it starts in. */
const rise = (b: Bench, r: Ride, x0: number, l: number, color = A) => { floor(b, r); if (r.over > r.deck) b.fill([x0, r.deck, -Math.min(r.low, 2)], [l, r.over - r.deck, 2 * Math.min(r.low, 2) + 1], color); return Math.max(r.over, r.deck); };
/** Eyes on something upright: `x` is its last column, `y` how high, `w` how many studs wide it is. */
const look = (x: number, y: number, w: number, luck: Luck, on: V3, more: Partial<Face> = {}): Face => { const r = Math.min(1.25, Math.max(0.5, w * luck.of([0.17, 0.2, 0.24]))), gap = Math.max(r * 1.08, Math.min((w / 2) * 0.62, r * luck.of([1.1, 1.3, 1.7]))); return { at: [x + 0.56, y, 0], gap, r, on, mouth: 'smile', low: r * 1.75, wide: Math.min(w * 0.8, gap * 1.7), ...more }; };
/** Eyes on a slope that runs down ahead: `t` is how far down. */
const slant = (lo: V3, l: number, h: number, w: number, t: number, luck: Luck, more: Partial<Face> = {}): Face => { const r = Math.min(1.1, Math.max(0.5, w * luck.of([0.13, 0.17, 0.2]))), lean = Math.atan2(l, h) * 0.9; return { at: [lo[0] - 0.5 + l * t + 0.1, lo[1] + h * (1 - t) + r * 0.45, 0], gap: Math.max(r * 1.1, w * 0.24), r, lean, on: [lo[0], lo[1], 0], mouth: 'none', low: r * 1.9, wide: w * 0.5, ...more }; };
const hoop = (b: Bench, x: number, y: number, l0: number, l1: number, h: number, z0: number, w: number, color: number, back = color) => b.must(body('curve', [x, y, z0], [l1, h, w], color), body('curve', [x - l0, y, z0], [l0, h, w], back, '-x'));
/** A dome of four round corners, `rx` by `rz` studs from its middle, on the line between two rows of studs. */
const dome = (x: number, y: number, rx: number, h: number, rz: number, color: number, back = color) => [body('dome', [x, y, 0], [rx, h, rz], color), body('dome', [x - rx, y, 0], [rx, h, rz], back, 'z'), ...[body('dome', [x, y, -rz], [rx, h, rz], color, '-z'), body('dome', [x - rx, y, -rz], [rx, h, rz], back, '-x')]];
/** A round standing disc across the machine, as large as wanted, made of four curves. */
const disc = (b: Bench, x: number, y: number, r: number, w: number, color: number, half = color) => { b.must(slabCurve(x, y + r, r, w, half, 'x', 'y'), slabCurve(x - r, y + r, r, w, color, '-x', 'y'), slabCurve(x, y, r, w, color, 'x', '-y'), slabCurve(x - r, y, r, w, half, '-x', '-y')); };
const slabCurve = (x: number, y: number, r: number, w: number, color: number, dir: string, up: string) => body('curve', [x, y, -(w - 1) / 2], [r, r, w], color, dir, { up });
const wide = (r: Ride, y: number, most = 7) => Math.min(most, y >= r.over ? r.wide : r.low);
const len = (r: Ride) => r.x1 - r.x0 + 1;
const chimney = (b: Bench, x: number, y: number, z: number, h: number, d: number, color = DARK): V3 | null => (b.put(body('tube', [x - (d - 1) / 2, y, z - (d - 1) / 2], [d, h, d], color, 'y')) ? [x, y + h + 0.4, z] : null);
const fin = (x: number, y: number, z: number, l: number, h: number, color: number, back = false) => body('slope', [x, y, z], [l, h, 1], color, back ? '-x' : 'x');

// ---- the drawings ------------------------------------------------------------------------------------------
const DRAWINGS = {
  /** Low and pointed: a flat nose that runs down to the ground. */
  wedge(b, r, { luck, gun }) {
    floor(b, r); const w = Math.min(4, r.low), D = r.deck, h = luck.int(1, gun ? 1 : 2), x = ahead(r), l = luck.int(4, 7), nw = Math.min(luck.int(2, 5), Math.max(r.wide, 2)); b.fill([r.x0, D, -w], [len(r), h, 2 * w + 1], A); if (x > r.x1 + 1) b.fill([r.x1 + 1, 1, -Math.min(w, 1)], [x - r.x1 - 1, D + h - 1, 2 * Math.min(w, 1) + 1], A);
    b.must(body('slope', [x, 1, -nw], [l, D + h - 1, 2 * nw + 1], A)); const top = D + h, tail = luck.int(0, 3); let back = r.x0;
    if (tail === 0) b.put(fin(r.x0, top, 0, luck.int(2, 4), luck.int(3, 5), B)); else if (tail === 1) for (const z of [w, -w]) b.put(fin(r.x0, top, z, 3, luck.int(2, 3), B)); else if (tail === 2) { b.pair(beam(r.x0, top, Math.min(w, 1), 2, 'y')); b.put(slab(r.x0 - 1, top + 2, 2, 1, Math.min(6, r.wide + 1), B, 'plate')); } else if (b.put(slab(r.x0 - 4, D, 4, h, w, B, 'slope', '-x'))) back -= 4;
    if (!gun) b.put(slab(r.x1 - 3, top, 4, 1, Math.min(w, 1), C, 'slope', 'x', { tune: 1 })); else b.put(slab(r.x1 - 1, top, 2, 1, w, A, 'slope'));
    return { face: slant([x, 1, 0], l, D + h - 1, 2 * nw + 1, 0.42, luck, { on: [x, 1, 0], mouth: 'teeth' }), mast: [r.x0, b.free(r.x0, top, 0) ? top : top + 6, 0], tops: [{ x: Math.round((r.x0 + r.x1) / 2) - (gun ? 0 : 2), y: top, room: w }], nose: { x: x + l, y: 1, w: nw, top: 2 }, tail: { x: back - 1, y: D, w }, wears: [] };
  },
  /** An engine from the days of steam: a boiler with a chimney, and a cab behind it. */
  boiler(b, r, { luck, size }) {
    const fat = r.low > 1 || r.over <= r.deck + 2 && size > 1, d = fat ? 5 : 3, cabL = luck.int(3, 4), x = r.x0 + cabL, l = Math.min(r.x1 - x + 1 + luck.int(0, 2), 13), y = fat && r.low < 2 ? rise(b, r, r.x0, len(r)) : (floor(b, r), r.deck), w = (d - 1) / 2; if (l < 4) throw new Error('short'); b.fill([r.x0, y, -Math.min(w, r.low)], [cabL, d + 1, 2 * w + 1], A);
    b.must(body('tube', [x, y, -w], [l - 1, d, d], B), body('tube', [x + l - 1, y, -w], [1, d, d], DARK)); const pipes: V3[] = [], h = luck.int(2, 4), cx = x + l - 2, p = chimney(b, cx, y + d, 0, h, luck.is(0.35) && d === 5 ? 3 : 1); if (p) pipes.push(p); if (l > 6) b.put(...(d === 5 ? [body('tube', [x + 2, y + d, -1], [3, 1, 3], C, 'y')] : [body('tube', [x + 2, y + d, 0], [1, 1, 1], C, 'y')]));
    const roof = y + d + 1 + luck.int(0, 2), rw = Math.min(6, w + luck.int(0, 2)); if (roof > y + d + 1) b.pair(beam(r.x0, y + d + 1, w, roof - y - d - 1, 'y'), beam(r.x0 + cabL - 1, y + d + 1, w, roof - y - d - 1, 'y')); b.must(slab(r.x0 - 1, roof, cabL + 2, 1, rw, C));
    return { face: look(x + l - 1, y + d / 2 + 0.3, d, luck, [x + l - 1, y + w, 0], { mouth: 'grim', low: d * 0.28 }), mast: [r.x0, roof + 1, 0], tops: [{ x: r.x0 + 1, y: roof + 1, room: Math.min(2, rw) }], nose: { x: Math.max(x + l, r.x1 + 1), y: 1, w: r.low, top: y }, tail: { x: r.x0 - 1, y: r.y, w: r.low }, pipes, wears: [] };
  },
  /** A tower with battlements. */
  keep(b, r, { luck, size, gun }) {
    const l = Math.min(len(r), luck.int(3, 4) + (size > 2 ? 2 : 0)), w = Math.min(r.low, size > 2 ? 2 : 1), x = Math.round((r.x0 + r.x1 - l + 1) / 2) + luck.int(-1, 1), h = gun ? luck.int(2, 4) : luck.int(4, 6) + Math.min(2, size); floor(b, r); const D = r.deck, x1 = Math.min(r.x1 - l + 1, Math.max(r.x0, x)); b.fill([x1, D, -w], [l, h, 2 * w + 1], A); if (x1 > r.x0) b.fill([r.x0, D, -1], [x1 - r.x0, 1, 3], B); if (x1 + l <= r.x1) b.fill([x1 + l, D, -1], [r.x1 - x1 - l + 1, 1, 3], B);
    const top = D + h, cap = top >= r.over ? 1 : 0; b.must(slab(x1 - cap, top, l + 2 * cap, 1, w + cap, B)); const e = w + cap, xs = Array.from({ length: l + 2 * cap }, (_, i) => x1 - cap + i).filter((_, i) => i % 2 === 0); for (const q of xs) b.pair(body('block', [q, top + 1, e], [1, 1, 1], C)); if (!gun) b.put(body('block', [x1 - cap, top + 1, 0], [1, 1, 1], C), body('block', [x1 + l - 1 + cap, top + 1, 0], [1, 1, 1], C));
    const banner = !gun && luck.is(0.5); return { face: look(x1 + l - 1 + (cap && h < 3 ? 1 : 0), top - 1.1, 2 * w + 1, luck, [x1 + l - 1, top - 1, 0], { mouth: luck.of(['grim', 'teeth'] as const) }), mast: [x1 + (gun ? -cap : 1), top + 1 + (gun && e < 1 ? 1 : 0), gun ? e : 0], tops: [{ x: x1 + Math.floor((l - 1) / 2), y: top + 1, room: w + cap - (gun ? 1 : 0) }], nose: { x: r.x1 + 1, y: 1, w: r.low, top: D }, tail: { x: r.x0 - 1, y: r.y, w: r.low }, wears: banner ? ['banner'] : [] };
  },
  /** A van, a bus or a box on wheels, as wide as its wheels. */
  van(b, r, { luck, mood, size }) {
    const L = len(r), y = rise(b, r, r.x0, L), w = Math.min(r.wide, size > 1 ? 4 : 3, 2 + luck.int(0, 2)), h = luck.int(2, size > 1 ? 4 : 3), glass = luck.int(1, 2), x0 = r.x0, l = L - glass, two = luck.is(0.6); b.fill([x0, y, -w], [l + glass, 1, 2 * w + 1], A); b.fill([x0, y + 1, -w], [l, h - 1, 2 * w + 1], two ? B : A); b.must(slab(x0 + l, y + 1, glass, h - 1, w, C, mood === 'round' ? 'curve' : 'slope', 'x', { tune: 1 }));
    const top = y + h; if (mood === 'round') b.put(slab(x0 - 2, y, 2, h, w, two ? B : A, 'curve', '-x')); let t = top; if (luck.is(0.4)) { b.must(slab(x0 + 1, top, Math.max(1, l - 2), 1, Math.max(0, w - 1), C)); t++; } else if (luck.is(0.5)) { b.pair(beam(x0, top, w, l, 'x')); }
    return { face: look(x0 + L - 1, r.over > 3 ? y - 0.2 : y + 0.6, Math.max(3, 2 * w - 1), luck, [x0 + L - 1, y, 0], { mouth: 'smile', low: 1.3 }), mast: [x0 + 1, t, 0], tops: [{ x: x0 + Math.floor((l - 1) / 2), y: t, room: t > top ? w - 1 : w }], nose: { x: r.x1 + 1, y: 1, w: Math.min(w, r.low), top: y }, tail: { x: x0 - (mood === 'round' ? 3 : 1), y: r.y, w: r.low }, wears: [] };
  },
  /** A beetle: a high round back in stripes, and a small head in front. */
  beetle(b, r, { luck, size }) {
    const L = len(r), up = luck.is(0.5) && r.wide < 7, y = up ? rise(b, r, r.x0, L) : (floor(b, r), r.deck), w = up ? Math.min(r.wide - 1, 2 + Math.min(2, size)) : Math.min(r.low, 3), l0 = luck.int(2, Math.max(2, Math.min(7, L - 3))), l1 = Math.max(2, Math.min(7, L - l0 - luck.int(0, 1))), h = Math.min(7, Math.max(2, Math.min(Math.round((l0 + l1) * luck.of([0.35, 0.5, 0.65])), w * 2 + 3))), x = r.x0 + l0;
    hoop(b, x, y, l0, l1, h, 0, 1, C); for (const z of [1, -w]) hoop(b, x, y, l0, l1, h, z, w, A, luck.fork(3).is(0.3) ? B : A); const hx = x + l1, hw = Math.min(1, w), hh = Math.min(3, h); let fx = hx - 1, fy = y + Math.min(h * 0.62, 2.4), lean = 0.3; if (hx <= r.x1 + 2) { const l = Math.max(2, Math.min(3, r.x1 - hx + 2)); if (b.put(slab(hx, y, l, hh - 1, hw, B, 'block'))) { b.put(slab(hx, y + hh - 1, l, 1, hw, B, 'curve')); fx = hx + l - 1; fy = y + hh - 0.7; lean = 0.1; } }
    const top = y + h; return { face: look(fx, fy, lean > 0.2 ? 2 * w : 3.4, luck, lean > 0.2 ? [x, y, 0] : [hx, y, 0], { lean, mouth: lean > 0.2 ? 'smile' : 'none', ...(lean > 0.2 ? { at: [x - 0.5 + l1 * Math.sqrt(1 - ((fy - y) / h) ** 2) + 0.1, fy, 0] as V3 } : {}) }), mast: [x - 1, top, 0], tops: [{ x: x - 1, y: top, room: 0 }], nose: { x: Math.max(fx + 1, r.x1 + 1), y: 1, w: r.low, top: y }, tail: { x: r.x0 - 1, y: r.y, w: r.low }, wears: ['feelers'] };
  },
  /** Hardly a body at all: a cage of bars with the works open to the wind. */
  cage(b, r, { luck, gun }) {
    floor(b, r, DARK); const L = len(r), D = r.deck, w = Math.max(1, Math.min(3, r.low)), a = r.x0 + luck.int(0, 1), l = Math.min(L - 2, luck.int(4, 7)), h = luck.int(2, 4), e = a + l - 1; if (w > 1) b.fill([a, D, -w], [l, 1, 2 * w + 1], DARK, 'plate'); const y = w > 1 ? D + 1 : D; b.must(...both(beam(a, y, w, h, 'y', A), beam(e, y, w, h, 'y', A), beam(a, y + h, w, l, 'x', A)), beam(a, y + h, -w + 1, 2 * w - 1, 'z', A), beam(e, y + h, -w + 1, 2 * w - 1, 'z', A));
    b.put(at('battery', a + 1, y, 0)); b.put(at('battery', a + 1, y + 1, 0)); if (l > 5) b.put(body('tube', [e - 2, y, 0], [2, 1, 1], C)); const nose = r.x1 - e; if (nose > 1) b.put(slab(e + 1, D, nose, 1, Math.min(w, 1), A, 'slope')); for (const q of [0]) b.put(body('block', [e + 1, y + (nose > 1 ? 1 : 0), q], [1, 1, 1], B)); if (!gun) b.put(slab(a - 1, y + h + 1, l, 1, w, B, 'plate'));
    const t = gun || b.free(a, y + h + 1, 0) ? y + h + 1 : y + h + 2; if (gun) b.must(slab(a, y + h + 1, l, 1, w, B)); const head = e; return { face: look(head, y + h + 0.3, 2 * w + 1.4, luck, [head, y + h, 0], { mouth: 'none', r: 0.75, gap: 0.95 }), mast: [a, gun ? t + 1 : t, 0], tops: [{ x: a + Math.floor(l / 2), y: gun ? y + h + 2 : t, room: w }], nose: { x: r.x1 + 1, y: 1, w: r.low, top: D }, tail: { x: r.x0 - 1, y: r.y, w: r.low }, wears: [] };
  },
  /** A lorry with something on the back. */
  lorry(b, r, { luck, size, mood, gun }) {
    const L = len(r), cab = luck.int(3, 4), bed = L - cab; if (bed < 3) throw new Error('short'); floor(b, r); const D = r.deck, w = Math.min(r.low, 2), x = r.x0 + bed, h = luck.int(3, 4) + (size > 2 ? 1 : 0), yb = Math.max(D, r.over > D + 1 && r.low < 2 ? D : D); b.fill([x, D, -w], [cab, h - 2, 2 * w + 1], A); b.must(slab(x, D + h - 2, cab - 1, 2, w, A), slab(x + cab - 1, D + h - 2, 1, 2, w, C, mood === 'round' ? 'curve' : 'slope', 'x', { tune: 1 }));
    const high = Math.max(yb, r.over), bw = Math.min(r.wide, 3), deep = high - yb; if (deep > 0) b.fill([r.x0, yb, -1], [bed, deep, 3], DARK); b.must(slab(r.x0, high, bed, 1, bw, B)); const y = high + 1, load = gun ? 'none' : luck.of(['barrels', 'logs', 'crates', 'egg', 'organ', 'tank', 'rocks']); let t = y;
    if (load === 'barrels') for (let q = r.x0; q + 2 <= r.x0 + bed - 1; q += 3) { if (b.put(slab(q, y, 3, 3, Math.min(bw, 2), q % 2 ? A : CREAM, 'tube', 'z'))) t = y + 3; } else if (load === 'logs') { for (const [k, z] of [[0, -2], [0, -1], [0, 0], [0, 1], [0, 2], [1, -1], [1, 0], [1, 1], [2, 0]]) if (Math.abs(z) <= bw) b.put(body('tube', [r.x0 - 1, y + k, z], [bed + 1, 1, 1], (k + z) % 2 ? CREAM : C)); t = y + 3; }
    else if (load === 'egg') { const q = Math.min(4, Math.floor(bed / 2)), m = r.x0 + Math.floor(bed / 2); hoop(b, m, y, q, q, Math.min(5, q + 2), -1, 3, CREAM); t = y + Math.min(5, q + 2); } else if (load === 'organ') { for (let q = 0; q < bed - 1; q += 2) { const n = 2 + ((q * 7 + size) % 4); b.pair(body('tube', [r.x0 + q, y, 1], [1, n, 1], q % 4 ? C : CREAM, 'y')); t = Math.max(t, y + n); } } else if (load === 'tank') { b.must(slab(r.x0, y, bed, 3, 1, CREAM, 'tube')); t = y + 3; }
    else if (load === 'crates') { let q = r.x0; while (q < x) { const n = Math.min(x - q, luck.int(1, 3)), k = luck.int(1, 3); b.put(slab(q, y, n, k, luck.int(1, bw), luck.of([A, C, CREAM]))); q += n; t = Math.max(t, y + k); } } else if (load === 'rocks') { b.must(slab(r.x0, y, bed, 1, bw, DARK)); for (let q = r.x0; q + 1 < x; q += 2) b.put(...dome(q + 1, y + 1, 1, 1 + (q & 1), Math.min(2, bw), DARK)); b.pair(slab(r.x0, y, 1, 1, 0, B)); t = y + 2; }
    const pipes: V3[] = []; for (const z of [w, -w]) { const p = b.free(x - 1, y, z) ? chimney(b, x - 1, y, z, D + h - y + 1 > 0 ? Math.max(1, D + h - y + 1) : 1, 1) : null; if (p) pipes.push(p); }
    return { face: look(x + cab - 1, D + (h - 2) * 0.55, 2 * w + 1.3, luck, [x + cab - 1, D, 0], { mouth: 'grim', low: 0.95 }), mast: [x, D + h, 0], tops: gun ? [{ x: r.x0 + Math.floor((bed - 1) / 2), y, room: bw }] : [{ x: x + 1, y: D + h, room: w }], nose: { x: r.x1 + 1, y: 1, w: r.low, top: D }, tail: { x: r.x0 - 1, y: r.y, w: r.low }, pipes, wears: [] };
  },
  /** A racer with a needle for a nose and its engine in the open. */
  needle(b, r, { luck }) {
    floor(b, r); const D = r.deck, w = Math.min(1, r.low), n = luck.int(3, 6), M = Math.round((r.x0 + r.x1) / 2), h = luck.int(1, 2); b.fill([r.x0, D, -w], [M - r.x0 + 1, h, 2 * w + 1], A); b.must(slab(M + 1, D, r.x1 - M, h, w, A, h > 1 ? 'slope' : 'block')); const l = body('nosecone', [r.x1 + 1, r.y, -1], [n, 3, 3], B); if (!b.put(l)) b.must(slab(r.x1 + 1, r.y, n, 2, 1, B, 'slope'));
    const top = D + h, e = Math.max(2, Math.min(4, M - r.x0 - 2)); b.put(slab(r.x0 + 1, top, e, 1, w, DARK)); const pipes: V3[] = []; for (let q = 0; q < e; q++) if (b.pair(body('tube', [r.x0 + 1 + q, top + 1, w], [1, 1 + ((q + 1) % 2), 1], C, 'y'))) pipes.push([r.x0 + 1 + q, top + 2.5, w]); b.put(slab(M - 1, top, 3, 1, 0, C, 'curve', 'x', { tune: 1 })); const ww = Math.min(6, r.wide + 1), wy = top + luck.int(2, 4); if (b.pair(beam(r.x0, top, w, wy - top, 'y'))) b.put(slab(r.x0 - 2, wy, 3, 1, ww, B, 'plate'));
    return { face: { at: [r.x1 + 1.4 + n * 0.2, r.y + 2.7, 0], gap: 0.75, r: 0.55, lean: 0.9, on: [r.x1 + 1, r.y + 1, 0], mouth: 'none' }, mast: [r.x0, wy + 1, 0], tops: [{ x: M, y: top, room: 0 }], nose: { x: r.x1 + 1 + n, y: 1, w: 0, top: 2 }, tail: { x: r.x0 - 1, y: r.y, w }, pipes: pipes.slice(0, 2), wears: luck.is(0.5) ? ['stripe'] : [] };
  },
  /** A ship that lost the sea: a pointed bow, a bridge and a funnel. */
  ship(b, r, { luck, size, gun }) {
    const L = len(r), y = rise(b, r, r.x0, L, B), w = Math.min(3, Math.max(1, r.wide - 1)), h = luck.int(2, 3), bow = luck.int(3, 5), x = r.x1 + 1, lift = luck.int(0, 1); b.fill([r.x0, y, -w], [L, h, 2 * w + 1], A); for (const s of [1, -1]) b.must(body('slope', [x, y, s > 0 ? 1 : -w], [bow, h + lift, w], A, 'x', { up: s > 0 ? 'z' : '-z' })); b.must(slab(x, y, bow + 1, h + lift, 0, B)); b.put(slab(r.x0, y + h, L, 1, w, CREAM, 'plate'));
    const d = y + h + 1, M = Math.round((r.x0 + r.x1) / 2); let t = d; const pipes: V3[] = []; if (!gun) { const l = Math.min(L - 2, luck.int(3, 4)); b.must(slab(r.x0 + 1, d, l, 2, Math.min(w, 1), CREAM)); b.put(slab(r.x0 + 1, d + 2, l, 1, Math.min(w, 2), C)); t = d + 3; const f = chimney(b, r.x0 + 2, t, 0, luck.int(2, 3), size > 1 ? 3 : 1, C); if (f) pipes.push(f); }
    b.pair(body('tube', [r.x1, d, w], [1, 1, 1], DARK, 'y')); return { face: { at: [x + bow * 0.25, y + h * 0.62 + lift, 0], gap: w * 0.95 + 0.25, r: 0.75, on: [r.x1, y, 0], mouth: 'none' }, mast: [r.x1, d, 0], tops: [{ x: gun ? M : r.x1 - 2, y: d, room: gun ? w : Math.min(w, 1) }], nose: { x: r.x1 + 1, y: 1, w: r.low, top: y }, tail: { x: r.x0 - 1, y: r.y, w: r.low }, pipes, wears: [] };
  },
  /** A bird: a round body, a long neck, a beak, and a tail. */
  bird(b, r, { luck, size }) {
    const L = len(r), y = (floor(b, r), r.deck), w = Math.min(r.low, 2), l0 = Math.max(2, Math.min(6, Math.floor(L * 0.6))), l1 = Math.max(2, Math.min(5, L - l0)), h = luck.int(3, 4) + Math.min(1, size), x = r.x0 + l0; hoop(b, x, y, l0, l1, h, -w, 2 * w + 1, A); const nx = x + l1 - 1, nl = luck.int(3, 6), ny = y; let ok = b.free(nx + 1, ny, 0) && b.put(slab(nx + 1, r.y + 1, 1, 1, 0, A)); ok = b.put(beam(nx + 1, r.deck, 0, h + nl - 1, 'y', luck.fork(1).is(0.5) ? CREAM : A)); if (!ok) throw new Error('no neck');
    const hy = r.deck + h + nl - 1, big = size > 1 || luck.is(0.4); b.must(slab(nx, hy, 3, 2, 1, A)); b.put(slab(nx, hy + 2, 3, 1, 1, A, 'curve')); const bill = luck.int(2, 5); b.put(body('nosecone', [nx + 3, hy, 0], [bill, 1, 1], C)); b.put(slab(nx - 1, hy + 1, 1, big ? 3 : 2, 0, C)); const back = r.x0 - 1, tl = luck.int(2, 4); b.put(slab(back - tl + 1, y, tl, 1, w, B, 'plate')); b.put(body('slope', [back - 1, y + 1, 0], [2, luck.int(2, 4), 1], B, 'x')); const wy = Math.max(y + 1, r.over); if (wy < y + h) b.pair(body('plate', [x - 2, wy, w + 1], [3, 1, Math.min(3, 9 - w)], B));
    return { face: { at: [nx + 2.56, hy + 1.45, 0], gap: 0.85, r: 0.72, on: [nx + 1, hy, 0], mouth: 'none' }, mast: [nx, hy + 3, 0], tops: [{ x: x - 1, y: y + h, room: 0 }], nose: { x: Math.max(nx + 2, r.x1 + 1), y: 1, w: r.low, top: y }, tail: { x: back, y: r.y, w: r.low }, wears: [] };
  },
  /** A fish: thick in front, thin behind, with fins on all sides. */
  fish(b, r, { luck, size }) {
    const L = len(r), y = (floor(b, r), r.deck), w = Math.min(r.low, 1 + Math.min(1, size)), l1 = luck.int(2, 3), l0 = Math.min(13, L - l1 + luck.int(2, 4)), h = luck.int(3, 4) + (size > 2 ? 1 : 0), x = r.x1 - l1 + 1; b.must(slab(x, y, l1 + 1, h, w, A, 'curve'), slab(x - l0, y, l0, h, w, A, 'slope', '-x')); const tail = x - l0, th = luck.int(2, 3); b.put(body('slope', [tail - 2, y + 1, 0], [3, th, 1], B, 'x')); b.put(slab(tail - 2, y, 2, 1, 0, B)); b.put(body('slope', [x - 3, y + h - 1, 0], [4, luck.int(3, 4), 1], B, '-x')) || b.put(body('slope', [x - 1, y + h, 0], [1, 3, 1], B, '-x'));
    const fy = Math.max(r.over, y); if (fy < y + h) b.pair(body('slope', [x - 2, fy, w + 1], [3, 1, 2], C, '-x')); return { face: { at: [r.x1 + 0.7, y + h * 0.58, 0], gap: w + 0.3, r: 0.7 + 0.12 * size, lean: 0.35, on: [x, y, 0], mouth: luck.is(0.7) ? 'teeth' : 'smile', low: 1.35, wide: 2 * w + 1 }, mast: [x, y + h, 0], tops: [{ x, y: y + h, room: 0 }], nose: { x: r.x1 + 2, y: 1, w: r.low, top: y }, tail: { x: r.x0 - 1, y: r.y, w: r.low }, wears: [] };
  },
  /** A snail: a great round house on a long flat foot. */
  snail(b, r, { luck, size }) {
    floor(b, r); const L = len(r), q = Math.min(luck.int(2, 3) + Math.min(2, size), Math.floor(L / 2), 5), y = r.deck, w = 2 * Math.min(1, r.low) + 1, x = r.x0 + q + luck.int(0, 1); disc(b, x, y, q, w, A, B); b.pair(body('tube', [x - 1, y + q - 1, (w + 1) / 2], [2, 2, 1].map((v, i) => (i === 2 ? 1 : v)) as V3, C, 'z')); const nx = Math.max(x + q, r.x1 - 1); if (x + q <= r.x1) b.fill([x + q, y, -1], [r.x1 - x - q + 1, 1, 3], CREAM); const hy = y + 1, hl = 2; b.must(slab(nx, hy, hl, luck.int(1, 2), 1, CREAM)); const t = hy + (b.on(nx, hy + 1, 0) ? 2 : 1); b.put(slab(nx, t, hl, 1, 1, CREAM, 'curve')); const horn = luck.int(2, 4);
    b.pair(beam(nx, t, 1, 1, 'y', CREAM)); return { face: { at: [nx + hl - 0.44, t - 0.1, 0], gap: 0.95, r: 0.8, on: [nx, hy, 0], mouth: 'none' }, mast: [x, y + 2 * q, 0], tops: [{ x: x - 1, y: y + 2 * q, room: 0 }], nose: { x: Math.max(nx + hl, r.x1 + 1), y: 1, w: r.low, top: y }, tail: { x: r.x0 - 1, y: r.y, w: r.low }, wears: horn ? ['feelers'] : [] };
  },
  /** A house, with a roof, a chimney and somebody at home. */
  house(b, r, { luck, size }) {
    const L = len(r), y = rise(b, r, r.x0, L, B), w = Math.min(r.wide, 2 + Math.min(1, size)), l = Math.min(L, luck.int(4, 6)), x = r.x0 + Math.floor((L - l) / 2), h = luck.int(2, 3); b.fill([x, y, -w], [l, h, 2 * w + 1], CREAM); const ry = y + h, rh = w + 1, over = 1; b.must(body('slope', [x - over, ry, 1], [l + 2 * over, rh, w + 1], A, 'z'), body('slope', [x - over, ry, -w - 1], [l + 2 * over, rh, w + 1], A, '-z'), slab(x - over, ry, l + 2 * over, rh, 0, A));
    const c = chimney(b, x + 1, ry + rh - 1, 1, 3, 1, C) ?? chimney(b, x + 1, ry + rh, 0, 2, 1, C), pipes = c ? [c] : []; b.put(body('plate', [x + l, y, 0], [1, h, 1], C, 'y', { up: 'x' })); if (L > l) { b.fill([r.x0, y, -w], [x - r.x0, 1, 2 * w + 1], B, 'plate'); b.fill([x + l, y, -w], [r.x1 - x - l + 1, 1, 2 * w + 1], B, 'plate'); }
    return { face: look(x + l - 1 + over, ry + 0.9, 2 * w + 0.5, luck, [x + l, ry, 0], { mouth: 'none' }), mast: [x + l - 1, ry + rh, 0], tops: [{ x: x + 2, y: ry + rh, room: 0 }], nose: { x: r.x1 + 1, y: 1, w: r.low, top: y }, tail: { x: r.x0 - 1, y: r.y, w: r.low }, pipes, wears: [] };
  },
  /** A tortoise or a flying saucer: one great dome. */
  dome(b, r, { luck, size, gun }) {
    const L = len(r), y = rise(b, r, r.x0, L), rz = Math.min(r.wide, 3 + Math.min(3, size)), rx = Math.min(7, Math.max(3, Math.min(Math.floor(L / 2) + 1, rz + luck.int(0, 2)))), h = Math.max(2, Math.min(7, Math.round(Math.min(rx, rz) * luck.of([0.5, 0.75, 1])))), x = Math.round((r.x0 + r.x1 + 1) / 2); b.must(...dome(x, y, rx, h, rz, A, luck.is(0.4) ? B : A)); const hx = x + rx; let fx = hx - 1, on: V3 = [x, y, 0], fy = y + 1.1; if (luck.is(0.65) && b.put(slab(hx, y - (r.over > r.deck ? 1 : 0), 2, 2, 1, C))) { b.put(slab(hx, y + 2 - (r.over > r.deck ? 1 : 0), 2, 1, 1, C, 'curve')); fx = hx + 1; fy = y + 1.2; on = [hx, y, 0]; }
    b.put(slab(x - rx - 1, y, 1, 1, 0, C)); const t = y + h; if (!gun) b.put(body('tube', [x - 1, t, -1], [1, 1, 1], C, 'y')); return { face: look(fx, fy, on[0] === hx ? 3.4 : Math.min(5, rz * 1.4), luck, on, on[0] === hx ? { mouth: 'none' } : { lean: 0.35, at: [x - 0.5 + rx * Math.sqrt(Math.max(0, 1 - ((fy - y) / h) ** 2)) * 0.97, fy, 0] }), mast: [x - 1, t + (gun ? 0 : 1), gun ? 1 : -1], tops: [{ x, y: t, room: 0 }], nose: { x: Math.max(fx + 1, r.x1 + 1), y: 1, w: r.low, top: y }, tail: { x: Math.min(x - rx - 2, r.x0 - 1), y: r.y, w: r.low }, wears: [] };
  },
  /** A rocket lying on its belly, which never took off. */
  rocket(b, r, { luck, size }) {
    const L = len(r), fat = size > 0 && (r.low > 1 || luck.is(0.5)), d = fat ? 5 : 3, w = (d - 1) / 2, y = fat && r.low < 2 ? rise(b, r, r.x0, L) : (floor(b, r), r.deck), n = luck.int(3, 5), bands = luck.int(1, 2), l = Math.min(13, L); b.must(body('tube', [r.x0, y, -w], [bands, d, d], C), body('tube', [r.x0 + bands, y, -w], [l - bands, d, d], A), body('nosecone', [r.x0 + l, y, -w], [n, d, d], B)); const m = y + w, fh = luck.int(2, 4); b.put(body('slope', [r.x0 - 1, y + d, 0], [4, fh, 1], B, 'x')); if (y + w >= r.over || r.x0 < 99) b.pair(body('slope', [r.x0 - 1, m, w + 1], [3, 1, Math.min(4, fh)], B, 'x', { up: 'z' })); b.put(body('tube', [r.x0 - 1, y + w - (d > 3 ? 1 : 0), d > 3 ? -1 : 0], [1, d > 3 ? 3 : 1, d > 3 ? 3 : 1], DARK));
    const q = r.x0 + Math.floor(l * 0.6); b.put(slab(q, y + d, 2, 1, 0, C, 'curve', 'x', { tune: 1 })); return { face: { at: [r.x0 + l - 0.1 + n * 0.25, y + d * 0.72, 0], gap: d * 0.24, r: 0.55 + 0.06 * d, lean: 0.55, on: [r.x0 + l, m, 0], mouth: luck.is(0.5) ? 'smile' : 'none', low: 1.3, wide: 1.2 }, mast: [q - 1, y + d, 0], tops: [{ x: q - 2, y: y + d, room: 0 }], nose: { x: Math.max(r.x1 + 1, r.x0 + l + n), y: 1, w: 0, top: y }, tail: { x: r.x0 - 2, y: r.y, w: r.low }, wears: [] };
  },
  /** A giant from the waist up: shoulders, fists, and a head that is too small. */
  golem(b, r, { luck, size, gun }) {
    floor(b, r); const D = r.deck, w = Math.min(r.low, 1), l = luck.int(2, 3) + (size > 2 ? 1 : 0), x = Math.max(r.x0, Math.round((r.x0 + r.x1 - l) / 2)), h = luck.int(2, 3) + Math.min(2, size); if (len(r) > l) b.fill([r.x0, D, -w], [len(r), 1, 2 * w + 1], B); const y = len(r) > l ? D + 1 : D; b.must(slab(x, y, l, h, w, A)); const sy = Math.max(y + h - 1, r.over), sw = Math.min(4, w + 2); if (sy > y + h - 1) b.fill([x, y + h, -w], [l, sy - y - h + 1, 2 * w + 1], A); b.must(...both(body('block', [x, sy, w + 1], [l, 2, sw - w], B))); if (sy + 1 > y + h - 1) b.fill([x, sy, -w], [l, 2, 2 * w + 1], A); const reach = luck.int(2, 5), ay = sy;
    b.pair(body('tube', [x + l, ay, sw], [reach, 1, 1], DARK), body('block', [x + l + reach, ay - (ay - 1 >= r.over ? 1 : 0), sw - 1], [2, ay - 1 >= r.over ? 3 : 2, 2], C)); const t = sy + 2, hw = gun ? -1 : luck.int(0, 1) + (size > 1 ? 1 : 0); if (hw > 0) b.must(slab(x, t, Math.min(l, 3), 2 + Math.min(1, size), 1, CREAM)); else if (!gun) b.must(slab(x, t, 2, 2, 1, CREAM)); const hl = hw > 0 ? Math.min(l, 3) : 2, hh = hw > 0 ? 2 + Math.min(1, size) : 2; if (!gun) b.put(slab(x, t + hh, hl, 1, 1, A, luck.is(0.5) ? 'block' : 'curve'));
    return { face: gun ? look(x + l - 1, sy + 0.6, 2 * w + 1, luck, [x, sy, 0], { mouth: 'grim', low: 1.3 }) : look(x + hl - 1, t + hh * 0.62, 3, luck, [x, t, 0], { mouth: luck.of(['grim', 'teeth'] as const), low: 1.05, r: 0.62, gap: 0.75, wide: 1.5 }), mast: [x, gun ? t : t + hh + 1, gun ? w : 0], tops: [{ x: x + Math.floor((l - 1) / 2), y: gun ? t : t + hh + 1, room: gun ? sw : 0 }], nose: { x: r.x1 + 1, y: 1, w: r.low, top: D }, tail: { x: r.x0 - 1, y: r.y, w: r.low }, wears: [] };
  },
  /** A cake in tiers with a candle on top. */
  cake(b, r, { luck, size }) {
    const L = len(r), up = L > 5 && r.wide > 3, y = up ? rise(b, r, r.x0, L, B) : (floor(b, r), r.deck), w = Math.min(up ? 3 : r.low, 3), M = Math.round((r.x0 + r.x1) / 2), l = Math.min(L, 2 * w + 2), x = M - Math.floor(l / 2); let t = y; b.fill([x, t, -w], [l, 1, 2 * w + 1], A); b.fill([x, t + 1, -w], [l, 1, 2 * w + 1], CREAM, 'plate'); t += 2; if (size > 0 && w > 1) { b.must(body('tube', [M - 2, t, -2], [5, 2, 5], B, 'y')); t += 2; } b.must(body('tube', [M - 1, t, -1], [3, 2, 3], CREAM, 'y')); t += 2; b.must(body('tube', [M, t, 0], [1, 2, 1], C, 'y')); for (const s of [1, -1]) b.put(body('tube', [M + s, t, 0], [1, 1, 1], C, 'y'));
    return { face: look(x + l - 1, y + 0.9, 2 * w + 1, luck, [x + l - 1, y, 0], { mouth: 'smile', low: 1.2 }), mast: [M - 1, t + 1, 0], tops: [{ x: M - 1, y: t, room: 0 }], nose: { x: r.x1 + 1, y: 1, w: r.low, top: y }, tail: { x: r.x0 - 1, y: r.y, w: r.low }, wears: [] };
  },
  /** Nothing but a huge head. */
  head(b, r, { luck, mood, size }) {
    const L = len(r), up = r.wide > 2 && luck.is(0.6), y = up ? rise(b, r, r.x0, L, DARK) : (floor(b, r, DARK), r.deck), w = Math.min(up ? r.wide : r.low, 2 + (size > 2 ? 1 : 0)), l = Math.min(L + 1, 3 + Math.min(3, size + luck.int(0, 1))), h = luck.int(3, 4) + Math.min(2, Math.floor(size / 2)), x = Math.round((r.x0 + r.x1 - l + 1) / 2) + 1; if (mood === 'round') { const a = Math.max(1, Math.floor(l / 2)); b.must(slab(x, y, l, h - 2, w, A)); hoop(b, x + a, y + h - 2, a, l - a, 2, -w, 2 * w + 1, A); } else b.must(slab(x, y, l, h, w, A));
    const t = y + h, ear = luck.int(0, 3); if (ear === 0) b.pair(body('tube', [x + 1, y + h - 3 >= r.over ? y + h - 3 : y + h - 2, w + 1], [2, 2, 1], C, 'z')); else if (ear === 1) b.pair(body('slope', [x, t, w], [2, luck.int(2, 3), 1], B, 'x')); else if (ear === 2) b.pair(beam(x + 1, t, w, luck.int(2, 4), 'y', B)); else b.put(slab(x, t, l, 1, w, B, 'curve')); const fw = 2 * w + 1, r0 = Math.min(1.3, fw * 0.23);
    return { face: { at: [x + l - 0.44, y + h * 0.66, 0], gap: fw * 0.25, r: r0, on: [x, y, 0], mouth: luck.of(['teeth', 'smile', 'grim'] as const), low: Math.min(h * 0.45, r0 * 1.7), wide: fw * 0.6 }, mast: [x + 1, t + (ear === 3 ? 1 : 0), 0], tops: [{ x: x + 1, y: t + (ear === 3 ? 1 : 0), room: w }], nose: { x: Math.max(r.x1, x + l - 1) + 1, y: 1, w: r.low, top: y }, tail: { x: r.x0 - 1, y: r.y, w: r.low }, wears: luck.is(0.3) ? ['hat'] : [] };
  },
  /** A boot for somebody very large. */
  boot(b, r, { luck, size }) {
    floor(b, r); const L = len(r), w = Math.min(r.low, 1 + Math.min(1, size)), D = r.deck, leg = Math.max(2, Math.round(L * 0.42)), h = luck.int(4, 6) + Math.min(1, size); b.fill([r.x0, D, -w], [L, 1, 2 * w + 1], DARK); b.must(slab(r.x0, D + 1, leg, h - 1, w, A)); b.put(slab(r.x0 - 1, D + h, leg + 2, 1, w, CREAM)); const fl = L - leg; b.must(slab(r.x0 + leg, D + 1, fl, 2, w, A, 'curve')); b.put(slab(r.x0 + leg, D + 3, Math.max(1, Math.floor(fl / 2)), 1, 0, C)); const sole = b.put(slab(r.x1 + 1, D, 1, 1, w, DARK));
    return { face: look(r.x0 + leg - 1, D + h - 1.3, 2 * w + 1, luck, [r.x0 + leg - 1, D + h - 2, 0], { mouth: 'smile', low: 1.2 }), mast: [r.x0, D + h + 1, 0], tops: [{ x: r.x0 + Math.floor(leg / 2), y: D + h + 1, room: w }], nose: { x: r.x1 + (sole ? 2 : 1), y: 1, w: r.low, top: D }, tail: { x: r.x0 - 1, y: r.y, w: r.low }, wears: [] };
  },
  /** A lighthouse, tall and in rings, with a lamp on top. */
  light(b, r, { luck, size }) {
    floor(b, r); const D = r.deck, M = Math.round((r.x0 + r.x1) / 2), fat = r.low > 1 && size > 1, d = fat ? 5 : 3, w = (d - 1) / 2; b.fill([r.x0, D, -Math.min(r.low, 2)], [len(r), 1, 2 * Math.min(r.low, 2) + 1], B); let t = D + 1; const rings = luck.int(2, 3) + Math.min(1, size); if (fat) { b.must(body('tube', [M - w, t, -w], [d, 2, d], A, 'y')); t += 2; } for (let k = 0; k < rings; k++) { b.must(body('tube', [M - 1, t, -1], [3, 1 + (k === 0 ? 1 : 0), 3], k % 2 ? CREAM : A, 'y')); t += 1 + (k === 0 ? 1 : 0); } b.must(slab(M - 1, t, 3, 1, 1, DARK, 'plate'), at('lamp', M, t + 1, 0, 'x')); b.pair(beam(M, t + 1, 1, 1, 'y')); b.put(body('nosecone', [M - 1, t + 2, -1], [3, 2, 3], C, 'y'));
    return { face: look(M + 1, t - 1.1, 3, luck, [M + 1, t - 1, 0], { mouth: 'grim', low: 1.15, r: 0.7, gap: 0.78 }), mast: [r.x0, D + 1, 0], tops: [{ x: r.x0, y: D + 1, room: 0 }], nose: { x: r.x1 + 1, y: 1, w: r.low, top: D }, tail: { x: r.x0 - 1, y: r.y, w: r.low }, wears: [] };
  },
  /** Pipes of all lengths on a bench, like an organ on its way to a fair. */
  organ(b, r, { luck, size }) {
    const L = len(r), y = rise(b, r, r.x0, L, B), w = Math.min(3, r.wide - 1); b.fill([r.x0, y, -w], [L, 1, 2 * w + 1], A); const t = y + 1, back = luck.int(0, 1), pipes: V3[] = []; let high = t; for (let z = -w; z <= w; z++) { const n = luck.fork(Math.abs(z)).int(2, 4) + (back ? w - Math.abs(z) : Math.abs(z)) + Math.min(2, size); if (b.put(body('tube', [r.x0, t, z], [1, n, 1], z % 2 ? C : CREAM, 'y'))) { high = Math.max(high, t + n); if (Math.abs(z) < 2) pipes.push([r.x0, t + n + 0.3, z]); } } const l = Math.min(L - 1, luck.int(3, 4)); b.must(slab(r.x0 + 1, t, l, 2, Math.min(w, 2), A)); b.put(slab(r.x0 + 1 + l, t, Math.max(1, Math.min(3, L - l - 1)), 1, Math.min(w, 2), CREAM, 'block'));
    return { face: look(r.x0 + l, t + 1.15, 2 * Math.min(w, 2) + 1, luck, [r.x0 + 1, t, 0], { mouth: 'none' }), mast: [r.x0 + 1, t + 2, 0], tops: [{ x: r.x0 + 1 + Math.floor((l - 1) / 2), y: t + 2, room: Math.min(w, 2) }], nose: { x: r.x1 + 1, y: 1, w: r.low, top: y }, tail: { x: r.x0 - 1, y: r.y, w: r.low }, pipes, wears: [] };
  },
  /** A tank: a low hull with a slanting front, made to carry a turret. */
  tank(b, r, { luck }) {
    floor(b, r); const D = r.deck, L = len(r), x = ahead(r), y = r.over, sw = Math.min(r.wide, 5); if (x > r.x1 + 1) b.fill([r.x1 + 1, 1, -1], [x - r.x1 - 1, D - 1, 3], A); const nl = luck.int(2, 4), nw = Math.min(luck.int(2, 3), r.wide); b.must(slab(x, 1, nl, Math.max(2, D - 1), nw, A, 'slope')); let t = D; if (y <= D + 1 && luck.is(0.75)) { if (y > D) b.fill([r.x0, D, -1], [L, y - D, 3], A); b.must(slab(r.x0, y, L, 1, sw, A)); t = y + 1; if (luck.is(0.5)) b.pair(body('plate', [r.x0, y, sw + 1], [L, 1, 1], B)); } else b.pair(body('block', [r.x0, D, 2], [2, 1, 1], B)); const pipes: V3[] = []; for (const z of [1, -1]) { const p = chimney(b, r.x0, t, z * (t > D ? Math.min(2, sw) : 1), luck.fork(5).int(1, 3), 1); if (p) pipes.push(p); }
    return { face: slant([x, 1, 0], nl, Math.max(2, D - 1), 2 * nw + 1, 0.3, luck, { mouth: nw > 2 ? 'teeth' : 'none', low: 1.3, wide: 2.2 }), mast: [r.x0 + 1, t, 0], tops: [{ x: Math.round((r.x0 + r.x1) / 2) + luck.int(0, 1), y: t, room: t > D ? sw : 1 }], nose: { x: x + nl, y: 1, w: nw, top: 2 }, tail: { x: r.x0 - 1, y: r.y, w: 1 }, pipes, wears: [] };
  },
  /** What flies hangs its body under its arms, or wears it on top. */
  belly(b, r, { luck, mood, size }) {
    const L = len(r), y = r.y, h = luck.int(1, 2), kind = luck.int(0, 2); let face: Face; b.must(at('pilot', Math.round((r.x0 + r.x1) / 2), y + 1, 0)); const M = Math.round((r.x0 + r.x1) / 2);
    if (kind === 0) { const l = Math.min(3, r.x1 - M); b.must(slab(r.x1 - l + 1, y + 1, l, h + 1, 1, A, mood === 'sharp' ? 'slope' : 'curve')); b.fill([r.x0, y + 1, -1], [M - r.x0, h + 1, 3], A); b.put(slab(r.x0 - 3, y, 3, 1, 0, B), body('slope', [r.x0 - 3, y + 1, 0], [2, 2, 1], B)); face = { at: [r.x1 + 0.7 - l * 0.35, y + 2 + h * 0.4, 0], gap: 0.95, r: 0.8, lean: 0.5, on: [r.x1 - l + 1, y + 1, 0], mouth: 'none' }; }
    else if (kind === 1) { b.must(...dome(M + 1, y + 1, 3, 2 + Math.min(1, size), 2, A)); b.put(slab(r.x0, y + 1, M - r.x0, 1, 1, B)); face = { at: [M + 3, y + 2.2, 0], gap: 0.9, r: 0.8, lean: 0.5, on: [M + 1, y + 1, 0], mouth: 'smile', low: 1.3, wide: 1.2 }; }
    else { b.must(slab(M + 1, y + 1, r.x1 - M, 2, 1, A)); b.put(body('nosecone', [r.x1 + 1, y, -1], [luck.int(2, 4), 3, 3], B)); b.put(slab(r.x0, y + 1, M - r.x0, 2, 1, B, 'slope', '-x')); face = look(r.x1, y + 2.4, 3, luck, [r.x1, y + 1, 0], { mouth: 'none' }); }
    return { face, mast: [M, y + 2, 0], tops: [], nose: { x: r.x1 + 1, y: y - 1, w: 1, top: y }, tail: { x: r.x0 - 1, y, w: 1 }, wears: luck.is(0.6) ? ['feelers'] : [] };
  },
} satisfies Record<string, Maker>;
export type BodyName = keyof typeof DRAWINGS;
export const BODIES: Record<BodyName, Maker> = DRAWINGS;
