import type { Part } from './build.ts';
import { bladesOf, cells, defOf, dirOf } from './build.ts';
import { windOn } from './body.ts';
import type { Machine } from './drivetrain.ts';
import type { V3 } from './math.ts';
import { ROTS, add, axisOf, clamp, cross, dot, len, mul, norm, sub } from './math.ts';
import type { Prop } from './parts.ts';

/**
 * How the air pushes on a machine. Three things meet it: what is solid drags, wings and flaps lift, propellers pull.
 * Everything here is worked out from where the parts sit; sim.ts applies it, readouts.ts explains it.
 *
 * Wings and propellers bite into air some twenty times as thick as what drags on a machine. In real air a machine this heavy
 * would have to go five times as fast before it flew. The ratios within each group are those of real ones.
 */
/** Push on one square stud with a drag of one, for each squared stud per second: with half a metre to a stud that is real air. And the same for a wing with a lift of one. */
export const THICK = 0.003, BITE = 0.07;

// ---- what is solid ------------------------------------------------------------------------------
/** What a stud of front adds as drag, and what the hollow behind a stud of tail pulls. Together a brick makes about one. */
interface Face { nose: number; tail: number }
const FLAT: Face = { nose: 0.75, tail: 0.35 }, SLOPE: Face = { nose: 0.2, tail: 0.08 }, ROUND: Face = { nose: 0.55, tail: 0.3 }, KNOBBLY: Face = { nose: 0.9, tail: 0.4 }, BALL: Face = { nose: 0.2, tail: 0.15 };
/** What stands in one cell: how much of it is filled as seen along each axis, and how each of its six sides meets the wind. */
interface Voxel { uid: number; body: number; /** how much higher than it stands the wind takes hold of it */ high?: number; fill: V3; face: (axis: number, side: number) => Face }
/** One corner of a piece: where the wind takes hold of it, and its drag area for wind from below and from above that axis. */
export interface Panel { body: number; uid: number; axis: number; at: V3; from: [number, number] }

const local = (c: V3): V3 => [c[0], c[1] + 0.5, c[2]], unit = [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as V3[];
/** In the wake of something the air has not caught up yet: this many studs further on most of it has. */
const WAKE = 3;

function voxels(m: Machine): Map<string, Voxel> {
  const out = new Map<string, Voxel>(), put = (c: V3, v: Voxel, over = false) => { const k = c.join(), was = out.get(k); if (!was || (over && was.fill[0] + was.fill[1] + was.fill[2] < v.fill[0] + v.fill[1] + v.fill[2])) out.set(k, v); };
  const plain = (f: Face) => () => f;
  for (const p of m.parts) {
    const d = defOf(p), body = m.bodyOf.get(p.uid), a = axisOf(dirOf(p)); if (body === undefined || d.air || d.prop || d.lift && d.layer !== 'solid') continue;
    const way = (n: number, along: number, across: number) => [0, 1, 2].map(i => (i === n ? along : across)) as V3;
    if (d.shape) for (const w of windOn(p)) put(w.c, { uid: p.uid, body, fill: w.fill, face: (axis, side) => ({ nose: w.nose[side > 0 ? 1 : 0][axis], tail: w.tail[side > 0 ? 1 : 0][axis] }) }, true);
    else if (d.layer === 'solid') {
      const R = ROTS[p.rot], flatly = p.id === 'panel' ? way(axisOf(R[1]), 1, 0.35) : [1, 1, 1] as V3;
      const face = p.id === 'wedge' ? (axis: number, side: number) => (R[0][axis] === side || R[1][axis] === side ? SLOPE : FLAT) : plain(d.engine ? KNOBBLY : p.id === 'seat' || p.id === 'lamp' ? ROUND : FLAT);
      for (const c of cells(p)) put(c, { uid: p.uid, body, fill: flatly, face }, true);
    } else if (d.layer === 'link') { // links, shock absorbers, drive shafts and chains: thin rods in the wind
      const to = p.to; if (!to) continue; const n = Math.max(1, Math.round(len(to))); for (let i = 0; i <= n; i++) put(add(p.pos, mul(to, i / n)).map(Math.round) as V3, { uid: p.uid, body, fill: [0.25, 0.25, 0.25], face: plain(KNOBBLY) });
    } else {
      const r = d.wheel?.r ?? d.gear?.r ?? d.sprocket?.r ?? 0, w = d.wheel ? Math.min(1, d.wheel.w) : r ? 0.5 : 0.35, f = plain(d.wheel ? KNOBBLY : ROUND);
      if (!r) { for (const c of cells(p)) put(c, { uid: p.uid, body, fill: way(a, 0.1, w), face: f }); continue; }
      const u = (a + 1) % 3, v = (a + 2) % 3, R = Math.ceil(r);
      for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) { const part = clamp(r + 0.5 - Math.hypot(i, j), 0, 1); if (part < 0.05) continue; for (const q of d.wheel ? cells(p) : [p.pos]) { const c: V3 = [...q]; c[u] += i; c[v] += j; put(c, { uid: p.uid, body, high: d.wheel && a !== 1 ? 0.4 * r : 0, // the top of a rolling wheel meets the wind twice as fast as its middle, the bottom not at all
        fill: way(a, part, part * w), face: f }); } }
    }
  }
  return out;
}
/** Looks along every row of cells from both ends, and finds what stands in the wind and what hides in the wake of something else. */
export function panels(m: Machine): Panel[] {
  const all = voxels(m), out: Panel[] = [], group = joined(m);
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3, v = (axis + 2) % 3, rows = new Map<string, { x: number; c: V3; v: Voxel }[]>();
    for (const [k, vox] of all) { const c = k.split(',').map(Number) as V3, id = `${group[vox.body]}|${c[u]},${c[v]}`, l = rows.get(id); if (l) l.push({ x: c[axis], c, v: vox }); else rows.set(id, [{ x: c[axis], c, v: vox }]); }
    /** drag area of each cell, for wind from below [0] and from above [1] */
    const spots: { v: Voxel; c: V3; from: [number, number] }[] = [];
    for (const row of rows.values()) {
      row.sort((a, b) => a.x - b.x); const mine = row.map(r => ({ v: r.v, c: r.c, from: [0, 0] as [number, number] }));
      for (const side of [1, -1]) { // walking away from this side, what shows of it
        let hid = 0, last = 0; const l = side > 0 ? row.length - 1 : 0;
        for (let i = l; i >= 0 && i < row.length; i -= side) {
          const r = row[i], gap = i === l ? 0 : Math.abs(r.x - last) - 1; hid *= Math.exp(-gap / WAKE); last = r.x;
          const full = r.v.fill[axis], bare = Math.max(0, full - hid), f = r.v.face(axis, side); hid = Math.max(hid, full); if (bare < 0.01) continue;
          mine[i].from[side > 0 ? 1 : 0] += bare * f.nose; mine[i].from[side > 0 ? 0 : 1] += bare * f.tail;
        }
      }
      spots.push(...mine.filter(s => s.from[0] + s.from[1] > 0));
    }
    m.bodies.forEach((_, body) => {
      const l = spots.filter(s => s.v.body === body), sum = l.reduce((s, q) => s + q.from[0] + q.from[1], 0); if (!sum) return;
      const mid = [0, 1, 2].map(i => l.reduce((s, q) => s + q.c[i] * (q.from[0] + q.from[1]), 0) / sum);
      for (const s of [1, -1]) for (const t of [1, -1]) {
        const q = l.filter(e => (e.c[u] >= mid[u]) === s > 0 && (e.c[v] >= mid[v]) === t > 0); if (!q.length) continue;
        const from: [number, number] = [0, 0], at: V3 = [0, 0, 0]; let k = 0; for (const e of q) { const w = e.from[0] + e.from[1]; from[0] += e.from[0]; from[1] += e.from[1]; k += w; for (let i = 0; i < 3; i++) at[i] += e.c[i] * w; }
        const c = mul(at, 1 / k); if (axis !== 1) c[1] += q.reduce((s, e) => s + (e.v.high ?? 0) * (e.from[0] + e.from[1]), 0) / k; const near = q.reduce((b, e) => (len(sub(e.c, c)) < len(sub(b.c, c)) ? e : b)); out.push({ body, uid: near.v.uid, axis, at: local(c), from });
      }
    });
  }
  for (const p of m.parts) if (defOf(p).lift) for (let axis = 0; axis < 3; axis++) out.push({ body: m.bodyOf.get(p.uid)!, uid: p.uid, axis, at: add(local(p.pos), [0, 2.6, 0]), from: [7.5 * (BALL.nose + BALL.tail), 7.5 * (BALL.nose + BALL.tail)] });
  return out;
}
/** Which pieces hang together, so that something that came off no longer shelters the rest. */
function joined(m: Machine): number[] { const g = m.bodies.map((_, i) => i); for (const s of [...m.joints, ...m.shocks, ...m.links]) { const a = g[s.a], b = g[s.b]; g.forEach((x, i) => { if (x === b) g[i] = a; }); } return g; }

// ---- wings ------------------------------------------------------------------------------------------
/** How much each flap helps to pitch, bank and turn, from where it sits; `tip` is its angle now. */
export interface Flap { part: Part; pitch: number; bank: number; turn: number; tip: number }
/** One stud of wing or flap. `share` is what is left of the lift of an endless wing: long narrow ones keep more, and pay less for it. */
export interface Strip {
  uid: number; body: number; at: V3; up: V3; chord: V3; area: number; long: number; share: number; curve: number; flap: Flap | null;
  /** propellers that blow over it, and how much */ wash: [number, number][];
}
/** A flap works harder than its size: it is an all-moving one, and small ones are what fits on a machine of studs. */
const FLAP_AREA = 3;
/** Angle, seen by an endless wing, where the air lets go, and where nothing is left of the lift but that of a plank. */
export const STALL = 0.22, GONE = 0.34;
/** The curve of a wing lifts as much as tipping it this far; and what an endless wing drags. */
const CURVE = 0.075, SKIN = 0.007;
export const MOST_LIFT = 2 * Math.PI * STALL;

export function strips(m: Machine, flaps: Flap[]): Strip[] {
  const out: Strip[] = [], solid = new Set(m.parts.filter(p => defOf(p).layer === 'solid' && !defOf(p).air).flatMap(p => cells(p).map(c => `${m.bodyOf.get(p.uid)}|${c}`)));
  for (const p of m.parts) {
    const air = defOf(p).air; if (!air) continue; const flap = flaps.find(f => f.part === p) ?? null, body = m.bodyOf.get(p.uid)!;
    for (let i = 0; i < p.n; i++) out.push({ uid: p.uid, body, at: add(local(p.pos), mul(dirOf(p), i)), up: ROTS[p.rot][1], chord: ROTS[p.rot][2], area: air.chord * (flap ? FLAP_AREA : 1), long: 0, share: 0, curve: air.curved ? CURVE : 0, flap, wash: [] });
  }
  // Pieces that lie edge to edge, or go on across the body between them, make one wing.
  const g = out.map((_, i) => i), chord = (s: Strip) => (s.flap ? s.area / FLAP_AREA : s.area), one = (i: number, j: number) => { const a = g[i], b = g[j]; if (a !== b) g.forEach((x, k) => { if (x === b) g[k] = a; }); };
  out.forEach((s, i) => { const ax = axisOf(s.up), c = axisOf(s.chord), along = 3 - ax - c; for (let j = 0; j < i; j++) {
    const t = out[j]; if (t.body !== s.body || axisOf(t.up) !== ax || axisOf(t.chord) !== c || Math.abs(t.at[ax] - s.at[ax]) > 0.1) continue;
    const d = Math.abs(t.at[along] - s.at[along]), e = Math.abs(t.at[c] - s.at[c]); if (d <= 1.01 && e <= (chord(s) + chord(t)) / 2 + 0.01) { one(i, j); continue; }
    if (e > 1.01 || d > 6.01) continue; let through = true; const lo = s.at[along] < t.at[along] ? s.at : t.at, near = [-1, 0, 1];
    for (let k = 1; k < d - 0.01 && through; k++) through = near.some(dy => near.some(dx => { const q: V3 = [lo[0], lo[1] - 0.5, lo[2]]; q[along] += k; q[ax] += dy; q[c] += dx; return solid.has(`${s.body}|${q}`); })); if (through) one(i, j);
  } });
  for (const id of new Set(g)) {
    const l = out.filter((_, i) => g[i] === id), along = 3 - axisOf(l[0].up) - axisOf(l[0].chord), x = l.map(s => s.at[along]), span = Math.max(...x) - Math.min(...x) + 1, long = (span * span) / l.reduce((s, q) => s + chord(q), 0);
    for (const s of l) { s.long = long; s.share = long / (long + 2); }
  }
  return out;
}
/** What the air does to one stud of wing that meets it at this angle. `held` is how much of the flow still clings on. */
export function foil(angle: number, tip: number, s: Pick<Strip, 'share' | 'long' | 'curve'>): { lift: number; drag: number; held: number; near: number } {
  const near = Math.abs(angle + s.curve + 0.4 * tip) * s.share, x = clamp((near - STALL) / (GONE - STALL), 0, 1), held = 1 - x * x * (3 - 2 * x), a = angle + 0.8 * tip;
  const cl = 2 * Math.PI * (a + s.curve) * s.share, si = Math.sin(a);
  return { lift: held * cl + (1 - held) * 0.9 * Math.sin(2 * a), drag: held * (SKIN + (cl * cl) / (Math.PI * s.long * 0.8)) + (1 - held) * (0.05 + 1.7 * si * si), held, near: near / STALL };
}

// ---- propellers ------------------------------------------------------------------------------------------
/** What blades of each setting do to how far one turn carries it: made for climbing, for everything, for speed. */
export const PITCHES = [1, 0.7, 1.4, 0.35];
/** Broad, flat blades for hovering grab more air and slip through it more easily, but are of no use for speed. All other blades are as they always were. */
const HOVER = { bite: 3, rub: 0.5, tip: 1.6, grab: 2.5 }, PLAIN = { bite: 1, rub: 1, tip: 1, grab: 1 };
export const pitchOf = (p: { tune?: number }) => PITCHES[(p.tune ?? 0) >> 1] ?? 1;
/** The air a propeller has to grab hold of, for each square stud of its circle. */
const GRAB = 0.2;
export interface Blown { /** thrust along its axle, and how much less it is for each stud per second more */ thrust: number; grip: number; /** speed that it gives the air behind it */ wash: number; /** as a damper on its shaft: how stiff, and the speed at which the wind alone would turn it */ stiff: number; free: number }
/**
 * A propeller is a screw in something that gives way. It pulls as long as it would screw itself forwards faster than it goes, and
 * then its shaft pays at least for what it pulls. A big slow one moves much air a little, and wastes less than a small fast one.
 */
export function propeller(d: Prop, tune: number | undefined, w: number, along: number): Blown {
  const b = (tune ?? 0) >> 1 === 3 ? HOVER : PLAIN, hand = bladesOf({ tune }), screw = d.screw * pitchOf({ tune }), slip = w * hand * screw - along, way = Math.sign(slip) || 1, pace = Math.hypot(w, along / (3 * d.r)), noise = 1 / (1 + (Math.abs(w) / (d.tip * b.tip)) ** 4), c = d.bite * b.bite * pace * noise;
  let k = c, wash = 0; if (slip * w * hand > 0) { const G = GRAB * (d.grab ?? 1) * b.grab * Math.PI * d.r * d.r, V = Math.max(0, along * way), s = G * V + c; wash = (Math.sqrt(s * s + 4 * G * c * Math.abs(slip)) - s) / (2 * G); k = (G * (V + wash) * wash) / Math.max(1e-6, Math.abs(slip)); } else k = c * 0.4; // the wind turns it instead
  const stiff = k * screw * screw + d.rub * b.rub * pace * (2 - noise); return { thrust: k * slip, grip: k, wash: 2 * wash * way, stiff, free: stiff > 1e-9 ? (k * screw * hand * along) / stiff : 0 };
}
/** The same blades in air that is only this thick: they pull less and are held back less, and the wind behind them is as fast. */
export const thinned = (b: Blown, air: number): Blown => (air === 1 ? b : { ...b, thrust: b.thrust * air, grip: b.grip * air, stiff: b.stiff * air });
/** Which wings stand in the wind of which propeller; the wind fades as it goes back. */
export function washes(list: Strip[], fans: { body: number; at: V3; axis: V3; r: number }[]) {
  for (const s of list) { s.wash = []; fans.forEach((f, i) => { if (f.body !== s.body) return; const d = sub(s.at, f.at), x = dot(d, f.axis), off = len(sub(d, mul(f.axis, x))), part = clamp(f.r + 0.5 - off, 0, 1) * Math.exp(-Math.abs(x) / 25); if (Math.abs(x) > 0.6 && part > 0.02) s.wash.push([i, part * Math.sign(-x)]); }); }
}

// ---- the whole machine -------------------------------------------------------------------------------------
export interface Lift { /** the point that lift acts through when the nose comes up */ at: V3; /** wing area that carries, seen from above */ area: number; /** slowest speed that holds this weight up */ slow: number; /** what lifting costs: drag is `cost` times the square of the lift, over the square of the speed */ cost: number; skin: number }
/** What wings drag that just sit there on a car, for each squared stud per second. */
export const trailing = (list: Strip[]) => list.reduce((s, q) => s + BITE * q.area * foil(0, 0, q).drag, 0);
/** Where the wings hold the machine up. `weight` is as a force. */
export function lifting(list: Strip[], weight: number): Lift | null {
  let k = 0, most = 0, cost = 0, area = 0, skin = 0; const at: V3 = [0, 0, 0];
  for (const s of list) { const flat = Math.abs(s.up[1]), a = s.area * flat * s.share; skin += BITE * s.area * SKIN; if (a < 1e-6) continue; k += a; at[0] += s.at[0] * a; at[1] += s.at[1] * a; at[2] += s.at[2] * a; if (s.curve) { area += s.area * flat; most += s.area * flat * MOST_LIFT * Math.sign(s.up[1]); } else most += s.area * flat * MOST_LIFT * 0.4; }
  if (!k || most <= 0) return null; const total = BITE * list.reduce((s, q) => s + q.area * Math.abs(q.up[1]) * q.share, 0);
  cost = list.reduce((s, q) => s + (q.area * Math.abs(q.up[1]) * q.share ** 2) / (Math.PI * q.long * 0.8), 0) * BITE / total ** 2; return { at: mul(at, 1 / k), area, slow: Math.sqrt(Math.max(0, weight) / (BITE * most)), cost, skin };
}
/** Drag of what is solid, going forwards, for each squared stud per second; where it takes hold. */
export function dragging(list: Panel[], fwd: V3): { k: number; at: V3 } {
  const a = axisOf(fwd), side = fwd[a] > 0 ? 1 : 0; let k = 0; const at: V3 = [0, 0, 0];
  for (const p of list) if (p.axis === a) { const d = p.from[side]; k += d; for (let i = 0; i < 3; i++) at[i] += p.at[i] * d; } return { k: k * THICK, at: k ? mul(at, 1 / k) : at };
}
/** Where a wind from the side takes hold: behind the balance point it turns the nose into the wind, as a fin does. Drag and standing wings together. */
export function sideways(list: Panel[], wings: Strip[], fwd: V3): { at: number; k: number } {
  const side = norm(cross(fwd, [0, 1, 0])), a = axisOf(side); let k = 0, at = 0;
  for (const p of list) if (p.axis === a) { const d = THICK * (p.from[0] + p.from[1]) / 2; k += d; at += dot(p.at, fwd) * d; }
  for (const s of wings) { const d = BITE * s.area * Math.abs(dot(s.up, side)) * 2 * Math.PI * s.share; k += d; at += dot(s.at, fwd) * d; } return { at: k ? at / k : 0, k };
}
