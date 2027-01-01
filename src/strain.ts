import type { Part } from './build.ts';
import { cells, defOf, dirOf, halfStuds, midOf } from './build.ts';
import type { Machine } from './drivetrain.ts';
import { compile, lostWheel, pair, segments, sheared, stripped } from './drivetrain.ts';
import { couplings } from './couplings.ts';
import { Flow, Turned } from './flow.ts';
import { isFixed, linkEnds } from './link.ts';
import type { V3 } from './math.ts';
import { add, axisOf, cross, dot, eq, key, len, mul, norm, qinv, qrot, sub } from './math.ts';
import { called, isCorner } from './parts.ts';
import type { Sim } from './sim.ts';
import { H, local } from './sim.ts';
import { shockEnds } from './shock.ts';
import { Carried } from './carried.ts';
import { collarAdvice } from './inbox.ts';
import { bearing, grips, heads, isRing } from './faces.ts';
import type { RackState } from './racks.ts';
import { massOf } from './balance.ts';
import { driven, lostDrive } from './driven.ts';
import { TOUGH, blow } from './toughness.ts';
import { torque } from './units.ts';
import type { Tough } from './toughness.ts';

/**
 * How hard every connection is loaded, and what gives way. Each rigid piece of the machine is a small network: its parts are
 * lumps, and wherever two of them touch, their studs are springs that hold on in every direction. The forces come from the
 * simulation (tyres, joints, links, shocks, gears, air, knocks) and the weight of each part pushes back as it is thrown about, so
 * a second beam, a brace or a wider foot takes its share by itself.
 */
export const LIMIT = {
  /** pull on one stud, and the bend a single stud can take */ stud: 9000, bend: 5400,
  /** push on the teeth of a gear, less when it sticks out more than two studs beyond what holds its axle; and pull on a chain */ teeth: 3700, chain: 4200,
  /** a joint's yellow face: push, and twist across its axis */ joint: 6500, twist: 8000,
  /** the big bearing in a slewing ring: the same two */ ring: 34000, tip: 60000,
  /** a link or brace, end to end */ link: 14000, /** and the bend at either end of a fixed one */ bar: 5000,
  /** pull in a normal and in a wide track, and how much longer it may get, as a part */ track: 5200, wide: 9500, extra: 15500, huge: 22500, stretch: 0.045,
  /** turning force through the collar where two shafts are joined end to end */ shaft: 4600,
  /** what a broad wheel bends its axle with: what it carries, times how far its middle sticks out */ spindle: 15000,
};
/** Broad wheels come with a stub axle as thick as they are broad, and so does the hub that holds one. */
const stubs = (m: Machine) => { const out = new Map<number, number>(); for (const w of m.parts) if (halfStuds(w)) for (const p of [w, m.hubOf.get(w.uid)]) if (p) out.set(p.uid, Math.max(out.get(p.uid) ?? 1, 1 + halfStuds(w))); return out; };
type Limits = typeof LIMIT;
/** From this part of the limit on it creaks and shows, whatever is switched on. */
export const WARN = 0.75;
/** Solved every so many steps; a knock is spread over about this many seconds, as things that bend a little do. A knock breaks at once, but a load that stays groans for a moment first. */
const EVERY = 4, SOFT = 0.04, HURT = 14, SLOW = 3.3;

type Kind = 'wheel' | 'stud' | 'teeth' | 'chain' | 'track' | 'joint' | 'link' | 'shaft' | 'box' | 'ring';
/** A place that can give way. `load` is the part of its limit that it carries now, `worst` the most it ever did. */
export interface Bond { kind: Kind; a: number; b: number; at: V3; body: number; load: number; hurt: number; worst: number; /** what does it: a pull, a bend or a sideways push */ by: 'pull' | 'bend' | 'side'; key: string; far?: number; faces?: number; /** a Release has claws, which hold this many times as firmly as studs */ grip?: number; /** gearboxes and T-boxes: the most turning force it got lately */ asked?: number; /** what the warning calls it, when its kind does not say */ name?: string }
export interface Broken { bond: Bond; what: string; why: string; at: V3; hit: boolean }

interface Face { x: V3; n: V3 }
interface Edge { i: number; j: number; faces: Face[]; bond: Bond | null; /** a shaft in its holes: free to turn about this axis */ pin: number; /** a fixed link: its middle, half its length, its own three directions, and how stiff it is along and about each */ bar?: { x: V3; half: number; ax: V3[]; k: number[]; turn: number } }
/** A bar that bends like a real one: the longer it is, the more it gives, and by far the most sideways. */
const barOf = (p: Part): NonNullable<Edge['bar']> => { const l = len(p.to!), d = norm(p.to!), n = norm(cross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), turn = 0.2 / l, side = Math.min(1, (12 * turn) / (l * l)); return { x: add(local(p.pos), mul(p.to!, 0.5)), half: l / 2, ax: [d, n, cross(d, n)], k: [1, side, side], turn }; };
interface Lump { c: V3; mass: number; axis: number }

const around = [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as V3[];
/** One stiff piece: what is joined to what, solved for the small give of every part. */
class Frame {
  lumps: Lump[] = []; edges: Edge[] = []; load: Float64Array; private soft: Float64Array; private u: Float64Array;
  private at: number[] = []; private start: Int32Array; private L: Float64Array; private from: Int32Array; private mass = 0; private com: V3 = [0, 0, 0]; private I: number[] = [];
  readonly size: number;
  constructor(lumps: Lump[], edges: Edge[]) {
    this.lumps = lumps; this.edges = edges; const n = lumps.length, size = this.size = n * 6; this.load = new Float64Array(size); this.soft = new Float64Array(size); this.u = new Float64Array(size);
    // Number neighbours close together, so the solving stays cheap.
    const next: number[][] = lumps.map(() => []); for (const e of edges) { next[e.i].push(e.j); next[e.j].push(e.i); }
    const order: number[] = [], seen = new Set<number>(), roots: number[] = [], by = lumps.map((_, i) => i).sort((a, b) => next[a].length - next[b].length);
    const walk = (r: number) => { const list = [r], met = new Set([r]); for (let k = 0; k < list.length; k++) for (const j of [...new Set(next[list[k]])].sort((a, b) => next[a].length - next[b].length)) if (!met.has(j)) { met.add(j); list.push(j); } return list; };
    for (const r of by) if (!seen.has(r)) { const list = walk(walk(r).at(-1)!); for (const i of list) { seen.add(i); order.push(i); } roots.push(list.reduce((a, b) => (lumps[b].mass > lumps[a].mass ? b : a), list[0])); }
    order.forEach((i, k) => { this.at[i] = k * 6; });
    this.from = new Int32Array(size); for (let i = 0; i < size; i++) this.from[i] = i - (i % 6);
    for (const e of edges) { const [a, b] = [this.at[e.i], this.at[e.j]].sort((x, y) => x - y); for (let k = 0; k < 6; k++) this.from[b + k] = Math.min(this.from[b + k], a); }
    this.start = new Int32Array(size + 1); for (let i = 0; i < size; i++) this.start[i + 1] = this.start[i] + i - this.from[i] + 1;
    const A = this.L = new Float64Array(this.start[size]), put = (i: number, j: number, x: number) => { if (j <= i) A[this.start[i] + j - this.from[i]] += x; };
    for (const e of edges) {
      const a = this.at[e.i], b = this.at[e.j];
      if (e.bar) e.bar.ax.forEach((ax, d) => { const row = (t: (c: V3, s: number) => V3, move: V3, stiff: number) => { const ix: number[] = [], x: number[] = []; for (const [o, c, s] of [[a, lumps[e.i].c, -1], [b, lumps[e.j].c, 1]] as [number, V3, number][]) { const w = t(c, s); for (let k = 0; k < 3; k++) { ix.push(o + k, o + 3 + k); x.push(s * move[k], w[k]); } } for (let p = 0; p < ix.length; p++) for (let q = 0; q < ix.length; q++) put(ix[p], ix[q], stiff * x[p] * x[q]); };
        row((c, s) => mul(cross(sub(e.bar!.x, c), ax), s), ax, e.bar!.k[d]); row((_, s) => mul(ax, s), [0, 0, 0], e.bar!.turn); });
      // the numbers of one row: how far apart the two sides of a stud move in one direction
      for (const f of e.faces) for (let d = 0; d < 6; d++) {
        const ix: number[] = [], x: number[] = [], stiff = d < 3 ? (e.pin >= 0 ? 3 : 1) : e.pin === d - 3 ? 1e-5 : e.pin >= 0 ? 0.6 : 0.1;
        if (d < 3) for (const [o, c, s] of [[a, lumps[e.i].c, -1], [b, lumps[e.j].c, 1]] as [number, V3, number][]) { const t = cross(sub(f.x, c), around[d]); ix.push(o + d, o + 3, o + 4, o + 5); x.push(s, s * t[0], s * t[1], s * t[2]); }
        else { ix.push(a + d, b + d); x.push(-1, 1); }
        for (let p = 0; p < ix.length; p++) for (let q = 0; q < ix.length; q++) put(ix[p], ix[q], stiff * x[p] * x[q]);
      }
    }
    for (let i = 0; i < size; i++) A[this.start[i + 1] - 1] += 1e-7; for (const r of roots) for (let k = 0; k < 6; k++) A[this.start[this.at[r] + k + 1] - 1] += 10; // what pushes on it is in balance, so holding one part still changes nothing
    for (let i = 0; i < size; i++) { const si = this.start[i], fi = this.from[i];
      for (let j = fi; j <= i; j++) { const sj = this.start[j], fj = this.from[j]; let s = A[si + j - fi]; for (let k = Math.max(fi, fj); k < j; k++) s -= A[si + k - fi] * A[sj + k - fj]; A[si + j - fi] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / A[this.start[j + 1] - 1]; } }
    for (const l of lumps) { this.mass += l.mass; this.com = add(this.com, mul(l.c, l.mass)); } this.com = mul(this.com, 1 / (this.mass || 1));
    const I = [0, 0, 0, 0, 0, 0, 0, 0, 0]; for (const l of lumps) { const r = sub(l.c, this.com), q = dot(r, r) + 0.2; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) I[i * 3 + j] += l.mass * ((i === j ? q : 0) - r[i] * r[j]); } this.I = I;
  }
  /** Push on a lump at a place, all in the piece's own directions. */
  push(i: number, at: V3, f: V3, t: V3 | null = null) { const o = i * 6, m = cross(sub(at, this.lumps[i].c), f); for (let k = 0; k < 3; k++) { this.load[o + k] += f[k]; this.load[o + 3 + k] += m[k] + (t ? t[k] : 0); } }
  /** `k` is how much of the news counts; the rest is what was there before. */
  solve(k: number, LIMIT: Limits) {
    const { lumps, load, soft, u, size } = this;
    lumps.forEach((l, i) => { if (l.axis >= 0) load[i * 6 + 3 + l.axis] = 0; }); // a shaft turns instead of passing that on
    let any = false; for (let i = 0; i < size; i++) { soft[i] += (load[i] - soft[i]) * k; if (Math.abs(soft[i]) > 1) any = true; load[i] = 0; }
    if (!any) { for (const e of this.edges) if (e.bond) e.bond.load = 0; return; }
    // Whatever is not held up by something else throws the piece about, and every part's own weight resists.
    let F: V3 = [0, 0, 0], T: V3 = [0, 0, 0]; lumps.forEach((l, i) => { const o = i * 6, f: V3 = [soft[o], soft[o + 1], soft[o + 2]]; F = add(F, f); T = add(T, add([soft[o + 3], soft[o + 4], soft[o + 5]], cross(sub(l.c, this.com), f))); });
    const a = mul(F, 1 / (this.mass || 1)), w = solve3(this.I, T);
    lumps.forEach((l, i) => { const o = i * 6, p = this.at[i], g = mul(add(a, cross(w, sub(l.c, this.com))), -l.mass); for (let c = 0; c < 3; c++) { u[p + c] = soft[o + c] + g[c]; u[p + 3 + c] = soft[o + 3 + c] - w[c] * l.mass * 0.2; } });
    const { L, start, from } = this;
    for (let i = 0; i < size; i++) { let s = u[i]; const f = from[i], o = start[i] - f; for (let j = f; j < i; j++) s -= L[o + j] * u[j]; u[i] = s / L[start[i + 1] - 1]; }
    for (let i = size - 1; i >= 0; i--) { const x = u[i] /= L[start[i + 1] - 1], f = from[i], o = start[i] - f; for (let j = f; j < i; j++) u[j] -= L[o + j] * x; }
    for (const e of this.edges) {
      const b = e.bond; if (!b) continue; const p = this.at[e.i], q = this.at[e.j], wi: V3 = [u[p + 3], u[p + 4], u[p + 5]], wj: V3 = [u[q + 3], u[q + 4], u[q + 5]], bend = len(sub(wj, wi)) * 0.1 / LIMIT.bend; b.load = 0;
      if (e.bar) { // the push through its middle, and what that bends at either end
        const { x, half, ax, k, turn } = e.bar, d = sub(add([u[q], u[q + 1], u[q + 2]], cross(wj, sub(x, lumps[e.j].c))), add([u[p], u[p + 1], u[p + 2]], cross(wi, sub(x, lumps[e.i].c)))), along = dot(d, ax[0]) * k[0], F = ax.reduce((s, a, i) => add(s, mul(a, dot(d, a) * k[i])), [0, 0, 0] as V3), M = mul(sub(wj, wi), turn), arm = cross(mul(ax[0], half), F), m = Math.max(len(add(M, arm)), len(sub(M, arm))) / LIMIT.bar, f = Math.abs(along) / LIMIT.link;
        b.load = m + f; b.by = m > f ? 'bend' : along > 0 ? 'pull' : 'side'; continue;
      }
      let pull = 0, side = 0, most = 0;
      for (const f of e.faces) {
        const d = sub(add([u[q], u[q + 1], u[q + 2]], cross(wj, sub(f.x, lumps[e.j].c))), add([u[p], u[p + 1], u[p + 2]], cross(wi, sub(f.x, lumps[e.i].c)))), n = dot(d, f.n), s = Math.sqrt(Math.max(0, dot(d, d) - n * n)), t = (n > 0 ? n : -n * 0.12) / LIMIT.stud, v = (s * 0.6) / LIMIT.stud;
        if (t + v + bend > most) { most = t + v + bend; pull = t; side = v; }
      }
      b.load = most / (b.grip ?? 1); let mean = 0; for (const f of e.faces) mean += dot(sub(add([u[q], u[q + 1], u[q + 2]], cross(wj, sub(f.x, lumps[e.j].c))), add([u[p], u[p + 1], u[p + 2]], cross(wi, sub(f.x, lumps[e.i].c)))), f.n); mean = Math.max(0, mean / e.faces.length) / LIMIT.stud;
      b.by = bend + (pull - mean) > Math.max(mean, side) ? 'bend' : mean > side ? 'pull' : 'side';
    }
  }
}
function solve3(I: number[], t: V3): V3 { const r = (i: number): V3 => [I[i * 3], I[i * 3 + 1], I[i * 3 + 2]], a = r(0), b = r(1), c = r(2), d = dot(a, cross(b, c)) || 1; return [dot(t, cross(b, c)) / d, dot(t, cross(c, a)) / d, dot(t, cross(a, b)) / d]; }

export class Strain {
  bonds: Bond[] = []; /** connections that have given way, for `compile` */ cuts: Set<string>;
  /** Off: everything is still measured and shown, but nothing lets go. */
  breaks = true;
  /** How strong everything is. Another choice starts with nothing worn out. */
  get how() { return this.tough; }
  set how(t: Tough) { if (t === this.tough) return; this.tough = t; this.limits = scaled(t.strength); for (const b of this.bonds) b.hurt = b.worst = 0; }
  private tough = TOUGH.realistic; private limits: Limits = LIMIT;
  /** How fast the whole machine went at the last few looks, and how much of that is gone. */
  private went: V3[] = []; private lost = 0; private first: unknown = null;
  /** Seconds since it first stood on something. Being set down is not a knock: until it has stood for a second nothing but gears, chains and shafts can give way, unless it came down faster than from about five studs. */
  private stood = 0;
  /** No warnings now: nothing can break, or it is only being set down. */
  get quiet() { return !this.breaks || this.stood < 1; }
  flow: Flow; parts: Part[];
  private sim: Sim; private m: Machine; private frames: Frame[] = []; private lump = new Map<string, [number, number]>(); private steps = 0; private carried = new Carried(); private racks: { bond: Bond; of: RackState; a: [number, number] | null; b: [number, number] | null }[] = []; private gears: { bond: Bond; row: number; ra: number; at: V3; dir: V3; a: [number, number] | null; b: [number, number] | null }[] = [];
  private jolts: number[] = []; private ropes: { part: Part; bond: Bond | null; ends: [Part, Part] }[] = []; private boxes: { bond: Bond; row: number; hold: number; corner: boolean }[] = []; private springs: [Part, Part][] = []; private collars: { bond: Bond; node: number; /** what is on its lower side, and on both */ low: Set<number>; all: number[]; ends: number; cell: V3; dir: V3; /** against a plain collar */ thick: number }[] = [];
  /** Pushes in joints, links and shocks, added up over the steps between two looks: a knock lasts one step only. */
  private felt: { joints: [V3, V3][]; links: number[]; shocks: number[] } = { joints: [], links: [], shocks: [] }; private level = new Map<number, number>();
  constructor(sim: Sim, parts: Part[] = sim.m!.parts, cuts = sim.cuts) { this.sim = sim; this.parts = parts; this.cuts = cuts; this.m = sim.m!; this.flow = new Flow(this.m); this.fit(); }

  /** Look at how the machine is joined, at the start and after something came off. */
  private fit() {
    const { sim, cuts } = this, m = this.m = sim.m!; this.first = sim.bodies[0]; const old = new Map(this.bonds.map(b => [b.key, b])); this.bonds = []; this.lump.clear(); this.gears = []; this.racks = []; this.carried.fit(sim); this.ropes = []; this.springs = []; this.collars = []; this.boxes = []; this.steps = 0; this.rest(); this.flow = new Flow(m); sim.turned = new Turned(m.nodes.length); sim.loads = []; this.jolts = m.bodies.map(() => 0); const g = this.group = m.bodies.map((_, i) => i); for (const s of [...m.joints, ...m.shocks, ...m.links]) { const a = g[s.a], b = g[s.b]; g.forEach((x, i) => { if (x === b) g[i] = a; }); }
    const thick = stubs(m), solid = new Map<string, Part>(); for (const p of m.parts) if (defOf(p).layer === 'solid') for (const c of cells(p)) solid.set(key(c), p);
    const bond = (kind: Kind, a: number, b: number, at: V3, body: number, k: string): Bond => { const was = old.get(k), n: Bond = { kind, a, b, at, body, load: 0, hurt: was?.hurt ?? 0, worst: was?.worst ?? 0, by: 'pull', key: k }; this.bonds.push(n); return n; };
    this.frames = m.bodies.map((parts, body) => {
      const lumps: Lump[] = [], edges: Edge[] = [], id = (k: string, l: () => Lump) => { let i = this.lump.get(k); if (!i || i[0] !== body) { this.lump.set(k, i = [body, lumps.length]); lumps.push(l()); } return i[1]; };
      const middle = (p: Part) => { const cs = cells(p); return mul(cs.reduce((s, c) => add(s, local(c)), [0, 0, 0] as V3), 1 / cs.length); };
      const stiff = parts.filter(p => defOf(p).layer === 'solid'); for (const p of stiff) id(`p${p.uid}`, () => ({ c: middle(p), mass: massOf(p), axis: -1 }));
      const near = new Map<string, Edge>();
      for (const p of stiff) {
        for (const c of cells(p)) for (const d of around) for (const s of [1, -1]) {
          const at = add(c, mul(d, s)), q = solid.get(key(at)); if (!q || q.uid <= p.uid || cuts.has(pair(p.uid, q.uid)) || !grips(p, c, at) || !grips(q, at, c)) continue;
          const k = pair(p.uid, q.uid), x = local(add(c, mul(d, s / 2))), n = mul(d, s); let e = near.get(k);
          if (!e) { const j = this.lump.get(`p${q.uid}`); if (!j || j[0] !== body) continue; near.set(k, e = { i: this.lump.get(`p${p.uid}`)![1], j: j[1], faces: [], bond: bond('stud', p.uid, q.uid, x, body, k), pin: -1 }); edges.push(e); if (p.id === 'release' || q.id === 'release') e.bond!.grip = 2.5; const t = Math.max(thick.get(p.uid) ?? 1, thick.get(q.uid) ?? 1); if (t > 1) e.bond!.grip = t; }
          e.faces.push({ x, n });
        } }
      // The deck of a slewing ring is a lump of its own, and everything that stands on it holds on by its studs.
      for (const { j } of sim.joints) if (isRing(j.part) && j.b === body) {
        const n = j.dir, i = id(`d${j.part.uid}`, () => ({ c: add(local(j.part.pos), mul(n, 0.5)), mass: 0.5, axis: -1 })), on = new Map<number, Face[]>();
        for (const c of heads(j.part)) { const q = solid.get(key(c)); if (q && q !== j.part && !cuts.has(pair(j.part.uid, q.uid))) on.set(q.uid, [...(on.get(q.uid) ?? []), { x: sub(local(c), mul(n, 0.5)), n }]); }
        for (const [u, faces] of on) edges.push({ i, j: this.lump.get(`p${u}`)![1], faces, bond: bond('stud', j.part.uid, u, faces[0].x, body, pair(j.part.uid, u)), pin: -1 });
      }
      for (const e of edges) { e.bond!.at = mul(e.faces.reduce((s, f) => add(s, f.x), [0, 0, 0] as V3), 1 / e.faces.length); e.bond!.faces = e.faces.length; }
      for (const p of m.fixed) { const e = linkEnds(p, m.parts)!, [i, j] = e.map(q => this.lump.get(`p${q.uid}`)); if (i?.[0] !== body || j?.[0] !== body) continue; const bar = barOf(p); edges.push({ i: i[1], j: j[1], faces: [], bond: bond('link', p.uid, p.uid, bar.x, body, `off:${p.uid}`), pin: -1, bar }); }
      // A shaft with all that is threaded on it is one lump too, held by every hole it runs through.
      m.nodes.forEach((node, n) => {
        const on = [...node.parts].map(u => parts.find(p => p.uid === u)).filter((p): p is Part => !!p && defOf(p).layer !== 'solid'); if (!on.length) return; const w = on.map(massOf), sum = w.reduce((a, b) => a + b, 0) || 1e-3;
        const i = id(`n${n}`, () => ({ c: mul(on.reduce((s, p, k) => add(s, mul(middle(p), w[k])), [0, 0, 0] as V3), 1 / sum), mass: sum, axis: node.axis })), holes = new Map<number, V3[]>();
        for (const p of on) for (const c of cells(p)) for (const d of [[0, 0, 0] as V3, ...around, ...around.map(a => mul(a, -1))]) {
          if (d.some((x, k) => x && k !== node.axis)) continue; const q = solid.get(key(add(c, d))); if (!q || (d.some(x => x) && !node.parts.has(q.uid) && holes.size && defOf(p).layer === 'axle')) continue;
          if (d.some(x => x) && !node.parts.has(q.uid) && defOf(p).layer === 'axle') continue; const l = holes.get(q.uid); if (!l) holes.set(q.uid, [local(add(c, d))]); else l.push(local(add(c, d)));
        }
        for (const [u, xs] of holes) { const j = this.lump.get(`p${u}`); if (j?.[0] === body) edges.push({ i, j: j[1], faces: [...new Set(xs.map(x => x.join()))].map(s => ({ x: s.split(',').map(Number) as V3, n: around[node.axis] })), bond: null, pin: node.axis }); }
      });
      return new Frame(lumps, edges);
    });
    // ---- gears, chains, joints and links ---------------------------------------------------------------
    const place = (uid: number): [number, number] | null => this.lump.get(`n${m.shaft(uid, 0)}`) ?? this.lump.get(`p${uid}`) ?? null, gears = m.parts.filter(p => defOf(p).gear || defOf(p).sprocket);
    m.constraints.forEach((c, row) => {
      const boxed = c.gearbox?.part ?? c.corner; if (boxed !== undefined) { const p = m.parts.find(q => q.uid === boxed)!, cs = cells(p); this.boxes.push({ bond: bond('box', p.uid, p.uid, mul(cs.reduce((s, x) => add(s, local(x)), [0, 0, 0] as V3), 1 / cs.length), m.bodyOf.get(p.uid)!, stripped(p.uid)), row, hold: defOf(p).box?.hold ?? defOf(p).corner!, corner: !c.gearbox }); if (!c.gearbox) this.bonds.at(-1)!.name = called(p.id); return; }
      if (c.clutch !== undefined || c.terms.length !== 2 || !c.mates) return; const [a, b] = c.mates.map(u => gears.find(p => p.uid === u)!), chain = c.chain; if (!a || !b) return; const r = (p: Part) => defOf(p).gear?.r ?? defOf(p).sprocket!.r;
      const flat = !chain && !defOf(a).gear!.kind && !defOf(b).gear!.kind, ca = local(a.pos), way = norm(sub(local(b.pos), ca)), x = chain ? mul(add(ca, local(b.pos)), 0.5) : add(ca, mul(way, r(a))), k = chain ? `off:${chain}` : pair(a.uid, b.uid);
      const n = bond(chain ? 'chain' : 'teeth', a.uid, b.uid, x, m.bodyOf.get(a.uid)!, k); n.far = Math.max(this.reach(a), this.reach(b)); this.gears.push({ bond: n, row, ra: r(a), at: x, dir: flat ? cross(around[axisOf(dirOf(a))], way) : [0, 0, 0], a: place(a.uid), b: place(b.uid) });
    });
    for (const of of sim.racks.list) { const { gear, rack, at, a } = of.k, n = bond('teeth', gear.uid, rack.uid, at, a, pair(gear.uid, rack.uid)); n.far = this.reach(gear); this.racks.push({ bond: n, of, a: place(gear.uid), b: this.lump.get(`p${rack.uid}`) ?? null }); }
    for (const js of sim.joints) { if (isRing(js.j.part)) { bond('ring', js.j.part.uid, js.j.part.uid, js.anchor, js.j.a, bearing(js.j.part.uid)); continue; } const q = solid.get(key(heads(js.j.part)[0])); if (q) bond('joint', js.j.part.uid, q.uid, js.anchor, js.j.a, pair(js.j.part.uid, q.uid)); }
    for (const p of m.parts) if (p.id === 'link' && !isFixed(p) && !cuts.has(`off:${p.uid}`)) { const e = linkEnds(p, m.parts); if (e) this.ropes.push({ part: p, ends: [e[0], e[1]], bond: bond('link', p.uid, p.uid, add(local(p.pos), mul(p.to!, 0.5)), m.bodyOf.get(p.uid)!, `off:${p.uid}`) }); }
    for (const t of sim.treads.list) { const p = t.track.part; bond('track', p.uid, p.uid, add(local(p.pos), mul(p.to!, 0.5)), t.frame, `off:${p.uid}`); }
    for (const s of sim.shocks) this.springs.push(shockEnds(s.s.part, m.parts)!);
    this.spindles = sim.wheels.filter(w => halfStuds(w.part) && !cuts.has(lostWheel(w.part.uid))).map(w => ({ uid: w.part.uid, bond: bond('wheel', w.part.uid, this.holder(w.part)?.uid ?? w.part.uid, w.centre, w.body, lostWheel(w.part.uid)), arm: this.sticks(w.part), ax: axisOf(dirOf(w.part)), body: w.body, f: 0 }));
    const segs = couplings(m.parts).length ? segments(m.parts) : [];
    if (segs.length) for (const c of couplings(m.parts)) {
      const s = c.a[0], ax = s.axis, k = sheared(c.cell, ax), node = m.shaft(s.part.uid, s.shaft); if (cuts.has(k) || m.nodes[node].loose) continue;
      const low = new Set<number>(), all = new Set<number>(); for (const q of segs) if (m.shaft(q.part.uid, q.shaft) === node) { all.add(q.part.uid); if (q.cell[ax] <= c.cell[ax]) low.add(q.part.uid); }
      const x = add(local(c.cell), mul(c.dir, 0.5)), ends = [...all].filter(u => this.takes(u)).length;
      this.collars.push({ bond: bond('shaft', s.part.uid, c.b[0].part.uid, x, m.nodes[node].body, k), node, low, all: [...all], ends, cell: c.cell, dir: c.dir, thick: Math.max(...[...c.a, ...c.b].map(e => thick.get(e.part.uid) ?? 1)) });
    }
  }
  /** A wheel or propeller: where turning force leaves a shaft for the world outside. */
  private takes(uid: number) { const d = defOf(this.byUid(uid)!); return !!(d.wheel || d.prop || d.id === 'drum' || this.sim.treads.list.some(t => t.track.on[t.hold].uid === uid)); }
  /** Broad wheels: what each carries, and how far it sticks out. */ private spindles: { uid: number; bond: Bond; arm: number; ax: number; body: number; f: number }[] = [];
  /** What holds the shaft of a wheel, along its line: how far from the middle of the wheel on either side, and the part that is nearest. */
  private held(w: Part) { const m = this.m, n = m.nodes[m.shaft(w.uid, 0)], ax = n.axis, on = new Set([...n.parts]), mid = midOf(w)[ax], out: { d: number; p: Part }[] = [], line = new Set(m.parts.filter(p => on.has(p.uid) && defOf(p).layer !== 'solid').flatMap(p => cells(p).flatMap(c => [-1, 0, 1].map(s => key(c.map((x, i) => (i === ax ? x + s : x)) as V3))))); for (const p of m.parts) if (defOf(p).layer === 'solid') for (const c of cells(p)) if ([0, 1, 2].every(k => k === ax || c[k] === w.pos[k]) && line.has(key(c))) out.push({ d: c[ax] - mid, p }); return out.sort((a, b) => Math.abs(a.d) - Math.abs(b.d)); }
  private holder(w: Part) { return this.held(w)[0]?.p ?? null; }
  /** A wheel held on one side only hangs on a long lever; between two bearings each takes its share. */
  private sticks(w: Part) { const l = this.held(w), lo = l.find(x => x.d < 0), hi = l.find(x => x.d > 0), a = lo ? Math.max(0.5, -lo.d - 0.5) : 0, b = hi ? Math.max(0.5, hi.d - 0.5) : 0; return a && b ? (a * b) / (a + b) : a || b || 1; }
  private rest() { const { sim } = this; this.felt = { joints: sim.joints.map(() => [[0, 0, 0], [0, 0, 0]]), links: sim.links.map(() => 0), shocks: sim.shocks.map(() => 0) }; }
  /** How far a gear sticks out beyond whatever holds its shaft, in studs. */
  private reach(g: Part) {
    const m = this.m, n = m.nodes[m.shaft(g.uid, 0)], ax = n.axis, at: number[] = [], on = [...n.parts].map(u => m.parts.find(p => p.uid === u)!), line = new Set(on.filter(p => defOf(p).layer !== 'solid').flatMap(p => cells(p).map(key)));
    for (const p of m.parts) if (defOf(p).layer === 'solid') for (const c of cells(p)) if (line.has(key(c)) || (n.parts.has(p.uid) && [0, 1, 2].every(k => k === ax || c[k] === g.pos[k]))) at.push(c[ax]);
    if (!at.length) return 1; const lo = Math.min(...at), hi = Math.max(...at), x = g.pos[ax]; return Math.max(0, lo - x, x - hi);
  }

  /** Start afresh after a while in which nobody counted. */
  wake() { this.sim.turned ??= new Turned(this.m.nodes.length); }
  /** Call after every step of the simulation. Says what broke, if anything did. */
  after(): Broken | null {
    const { sim, m } = this; if (sim.m !== m) this.fit(); else if (sim.bodies[0] !== this.first) { this.went = []; this.stood = 0; for (const b of this.bonds) b.hurt = 0; this.fit(); } // set upright: whatever it was doing before is over
    sim.works.strength = this.breaks ? this.tough.strength : Infinity; this.steps++; for (const [i, f] of sim.guns.jolts) this.jolts[i] += f / EVERY; sim.guns.jolts.length = 0;
    m.bodies.forEach((_, i) => { const f = sim.hit[i], w = sim.bodies[i].mass() * 20; if (f && len(f) > w * (this.steps % EVERY ? 3 : 0.25)) this.knock(i, f, this.steps % EVERY || len(f) > w * 3 ? 1 : EVERY); });
    const { joints, links, shocks } = this.felt; for (let i = 0; i < joints.length; i++) { const j = sim.joints[i], f = joints[i]; for (let k = 0; k < 3; k++) { f[0][k] += j.force[k] / EVERY; f[1][k] += j.twist[k] / EVERY; } }
    this.carried.add(sim, joints, EVERY, this.steps % EVERY === 1);
    for (let i = 0; i < links.length; i++) links[i] += sim.links[i].force / EVERY; for (let i = 0; i < shocks.length; i++) shocks[i] += sim.shocks[i].force / EVERY;
    if (this.steps % EVERY) return null; const b = this.solve(); if (!b) this.rest(); return b;
  }
  /** Something other than a tyre touches this piece: find where. */
  private knock(body: number, f: V3, times: number) {
    const { sim } = this, w = sim.world, b = sim.bodies[body], spots: { x: V3; k: number; uid: number }[] = [];
    for (let i = 0; i < b.numColliders(); i++) { const c = b.collider(i), uid = sim.partOf.get(c.handle); if (uid === undefined) continue; w.contactPairsWith(c, o => w.contactPair(c, o, man => { for (let k = 0; k < man.numSolverContacts(); k++) { const x = man.solverContactPoint(k); if (x) spots.push({ x: [x.x, x.y, x.z], k: Math.max(1e-4, man.contactImpulse(k) || 0), uid }); } })); }
    const sum = spots.reduce((s, p) => s + p.k, 0); if (!sum) return; if (times === 1) this.jolts[body] += len(f) / EVERY; for (const s of spots) sim.loads!.push({ body, uid: s.uid, node: -1, at: s.x, f: mul(f, (s.k / sum) * H * times), t: null });
  }
  private solve(): Broken | null {
    const { sim, m, frames, flow, limits: LIMIT, tough } = this, dt = EVERY * H, k = 1 - Math.exp(-dt / SOFT), poses = m.bodies.map((_, i) => { const p = sim.pose(i); return { p: p.p, back: qinv(p.q) }; });
    const lumpOf = (uid: number) => { const p = this.byUid(uid); return !p ? undefined : defOf(p).layer === 'solid' ? this.lump.get(`p${uid}`) : defOf(p).shafts.length ? this.lump.get(`n${m.shaft(uid, 0)}`) : undefined; };
    const push = (l: [number, number] | undefined | null, at: V3, f: V3, t: V3 | null) => { if (!l) return; const { p, back } = poses[l[0]]; frames[l[0]].push(l[1], qrot(back, sub(at, p)), qrot(back, f), t && qrot(back, t)); };
    let tyres = 0; for (const l of sim.loads!) if (l.node >= 0) tyres += len(l.f); this.landed = tyres / dt > sim.bodies.reduce((t, b) => t + b.mass(), 0) * 20 * 3.5;
    for (const l of sim.loads!) push(l.node >= 0 ? this.lump.get(`n${l.node}`) : lumpOf(l.uid), l.at, mul(l.f, 1 / dt), l.t && mul(l.t, 1 / dt)); for (const w of this.spindles) w.f = 0; if (this.spindles.length) for (const l of sim.loads!) if (l.node >= 0) { const w = this.spindles.find(x => x.uid === l.uid); if (w) { const f = qrot(poses[w.body].back, mul(l.f, 1 / dt)); f[w.ax] = 0; w.f += len(f); } } sim.loads!.length = 0;
    for (const w of this.spindles) { w.bond.load += ((w.f * w.arm) / LIMIT.spindle - w.bond.load) * k; w.bond.by = 'bend'; }
    // Gears push each other apart through their teeth, and an engine twists against its own mountings.
    const slips = [...sim.turned!.slips].map(([uid, t]): [number, number] => [uid, t / (sim.turned!.steps || 1)]); flow.read(sim.turned!, sim.drive!, H); sim.turned!.clear(); const live = new Map(flow.rows.map((r, i) => [r.i, i]));
    for (const g of this.gears) {
      const r = live.get(g.row), t = r === undefined ? 0 : flow.through[r][0], f = t / g.ra, b = g.bond, hold = LIMIT[b.kind as 'teeth'] / (b.kind === 'teeth' ? 1 + 1.1 * Math.max(0, (b.far ?? 0) - 2) : 1); b.load += (Math.abs(f) / hold - b.load) * k; b.by = 'side';
      if (g.dir[0] || g.dir[1] || g.dir[2]) { if (g.a) frames[g.a[0]].push(g.a[1], g.at, mul(g.dir, f)); if (g.b) frames[g.b[0]].push(g.b[1], g.at, mul(g.dir, -f)); }
    }
    // The same goes for a gear and a rack, only that these are on two pieces.
    for (const { bond: b, of, a, b: r } of this.racks) { const { dir, a: i, at } = of.k, p = sim.pose(i), x = add(p.p, qrot(p.q, at)), f = mul(qrot(p.q, dir), of.force); b.load += (Math.abs(of.force) / (LIMIT.teeth / (1 + 1.1 * Math.max(0, (b.far ?? 0) - 2))) - b.load) * k; b.by = 'side'; push(r, x, f, null); push(a, x, mul(f, -1), null); }
    // A gearbox feels what comes in at its near end, whichever gear it is in. Bevels in a T-box feel only what goes round the corner, not what passes straight through.
    for (const g of this.boxes) { const r = live.get(g.row), t = r === undefined ? 0 : flow.through[r][1], b = g.bond; b.load += (Math.abs(t) / (g.hold * (g.corner ? tough.strength : tough.boxes)) - b.load) * k; b.by = 'side'; b.asked = Math.max(Math.abs(t), (b.asked ?? 0) * 0.98); }
    for (const e of sim.engines) { const l = this.lump.get(`p${e.part.uid}`); if (l) frames[l[0]].push(l[1], frames[l[0]].lumps[l[1]].c, [0, 0, 0], mul(around[m.nodes[e.node].axis], -e.give * e.sign)); }
    // What passes through a joined shaft is all that turns it on one side: engines and gears are known, wheels and propellers take the rest.
    if (this.collars.length) {
      const by = new Map<string, number>(), put = (node: number, uid: number, t: number) => { const k = `${node}:${uid}`; by.set(k, (by.get(k) ?? 0) + t); };
      for (const e of sim.engines) put(e.node, e.part.uid, e.give * e.sign);
      for (const [uid, t] of slips) { const way = !!defOf(this.byUid(uid)!).oneway; put(m.shaft(uid, 1), uid, t); put(m.shaft(uid, way ? 0 : 2), uid, -t); }
      flow.rows.forEach((r, i) => { const c = m.constraints[r.i]; r.terms.forEach(([node], t) => { const uid = c.mates ? c.mates[t] : c.track ? m.tracks.find(x => x.part.uid === c.track)?.on.find(p => m.nodes[node].parts.has(p.uid))?.uid : [...m.nodes[node].parts].find(u => c.terms.every(([o]) => m.nodes[o].parts.has(u))); if (uid !== undefined) put(node, uid, flow.through[i][t]); }); });
      for (const c of this.collars) {
        let all = 0, low = 0, out = 0; for (const u of c.all) { const t = by.get(`${c.node}:${u}`) ?? 0; all += t; if (c.low.has(u)) { low += t; if (this.takes(u)) out++; } }
        const t = low - all * (c.ends ? out / c.ends : 0.5), b = c.bond; b.load += (Math.abs(t) / (LIMIT.shaft * c.thick) - b.load) * k; b.by = 'side';
      }
    }
    // A track holds against its pull, and against wheels that move apart; one that hangs loose jumps off.
    for (const t of sim.treads.list) { const b = this.bonds.find(x => x.kind === 'track' && x.a === t.track.part.uid); if (!b) continue; const p = t.pull / [LIMIT.track, LIMIT.wide, LIMIT.extra, LIMIT.huge][t.track.part.tune ?? 0], s = t.stretch > 0 ? t.stretch / LIMIT.stretch : -t.stretch / (LIMIT.stretch * 1.4); b.load += (Math.hypot(p, s) - b.load) * k; b.by = p > s ? 'pull' : t.stretch > 0 ? 'bend' : 'side'; }
    // Joints, links and shocks pull on the parts at both their ends.
    const out = (i: number, l: V3): V3 => { const p = sim.pose(i); return add(p.p, qrot(p.q, l)); }; const { felt } = this;
    sim.joints.forEach((js, i) => { const [force, twist] = felt.joints[i];
      const ring = isRing(js.j.part), q = this.bonds.find(b => b.kind === (ring ? 'ring' : 'joint') && b.a === js.j.part.uid); if (!q) return; const at = out(js.j.a, js.anchor), ax = qrot(sim.pose(js.j.a).q, js.j.about);
      push(this.lump.get(ring ? `d${q.a}` : `p${q.b}`), at, force, twist); push(this.lump.get(`p${q.a}`), at, mul(force, -1), mul(twist, -1));
      const t = len(sub(twist, mul(ax, dot(twist, ax)))) / (ring ? LIMIT.tip : LIMIT.twist), f = len(force) / (ring ? LIMIT.ring : LIMIT.joint); q.load += (Math.hypot(f, t) - q.load) * k; q.by = t > f ? 'bend' : 'pull';
    });
    for (const r of this.ropes) {
      const at = sim.links.findIndex(l => l.l.part === r.part), live = sim.links[at], force = felt.links[at], a = this.lump.get(`p${r.ends[0].uid}`), b = this.lump.get(`p${r.ends[1].uid}`); if (!live) continue;
      const pa = out(live.l.a, live.la), pb = out(live.l.b, live.lb), d = norm(sub(pb, pa)); push(b, pb, mul(d, force), null); push(a, pa, mul(d, -force), null); r.bond!.load += (Math.abs(force) / LIMIT.link - r.bond!.load) * k; r.bond!.by = force > 0 ? 'side' : 'pull';
    }
    sim.shocks.forEach((s, i) => { const [a, b] = this.springs[i], pa = out(s.s.a, s.la), pb = out(s.s.b, s.lb), d = norm(sub(pb, pa)); push(this.lump.get(`p${b.uid}`), pb, mul(d, felt.shocks[i]), null); push(this.lump.get(`p${a.uid}`), pa, mul(d, -felt.shocks[i]), null); });
    for (const f of frames) f.solve(k, LIMIT);
    let mass = 0, now: V3 = [0, 0, 0]; for (const b of sim.bodies) { const v = b.linvel(), w = b.mass(); mass += w; now = add(now, mul([v.x, v.y, v.z], w)); } now = mul(now, 1 / mass); this.went.push(now); if (this.went.length > 4) this.went.shift(); this.lost = len(sub(now, this.went[0])); if (len(now) > 14) this.stood = 1; else if (this.stood < 1 && (tyres || this.jolts.some(j => j > 0))) this.stood += dt; const down = this.stood < 1;
    // ---- and what gives way ------------------------------------------------------------------------------
    let bad: Bond | null = null; this.level.clear(); const hits = blow(tough, this.lost), most = Math.max(1, hits);
    for (const b of this.bonds) {
      b.worst = Math.max(b.worst, b.load); const sharp = b.kind !== 'box' && b.load * most > 1 && this.knocked(b.body), over = b.load * (sharp ? hits : 1) - 1; b.hurt = !this.breaks ? 0 : down && b.kind !== 'teeth' && b.kind !== 'chain' && b.kind !== 'track' && b.kind !== 'shaft' ? b.hurt : over > 0 ? b.hurt + over * dt * (sharp ? HURT : SLOW) : Math.max(0, b.hurt - dt * 0.5); for (const u of [b.a, b.b]) this.level.set(u, Math.max(this.level.get(u) ?? 0, b.load));
      if (b.hurt >= 1 && (!bad || b.load > bad.load)) bad = b;
    }
    const hit = bad ? this.knocked(bad.body) : false; this.jolts = this.jolts.map(j => j * 0.7);
    return bad && this.breaks ? this.snap(bad, hit) : null;
  }
  /** This piece, or one it hangs on, was hit just now. */
  private knocked(body: number) { const { sim } = this; return this.landed || this.jolts.some((j, i) => this.group[i] === this.group[body] && j > sim.bodies[i].mass() * 80); }
  private group: number[] = []; /** came down hard on its wheels */ private landed = false;
  private index = new Map<number, Part>();
  private byUid(uid: number) { if (this.index.size !== this.parts.length) this.index = new Map(this.parts.map(p => [p.uid, p])); return this.index.get(uid); }
  /** How hard a part is loaded now, 1 at its limit. */
  of(uid: number) { return this.level.get(uid) ?? 0; }
  /** The connection that carries the most for its strength. */
  top(): Bond | null { let t: Bond | null = null; for (const b of this.bonds) if (!t || b.load > t.load) t = b; return t; }
  where(b: Bond): V3 { const p = this.sim.pose(Math.min(b.body, this.sim.bodies.length - 1)); return add(p.p, qrot(p.q, b.at)); }
  private snap(b: Bond, hit: boolean): Broken {
    const had = driven(this.sim), at = this.where(b), collar = this.collars.find(c => c.bond === b), say = tell(b, this.byUid(b.a)!, this.byUid(b.b)!, hit, collar && collarAdvice(this.parts, collar.cell, collar.dir)); this.cuts.add(b.key); this.sim.reform(compile(this.parts, this.cuts)); this.fit(); return { bond: b, what: say.what + lostDrive(had, driven(this.sim)), why: say.why, at, hit };
  }
}

const scaled = (k: number) => Object.fromEntries(Object.entries(LIMIT).map(([n, v]) => [n, v * k])) as Limits;

/** In plain words: what gave way, why, and what would have held. */
export function tell(b: Bond, p: Part, q: Part, hit: boolean, holds = 'Run one axle through both, or gear down after it instead of before'): { what: string; why: string } {
  const a = called(p.id), c = called(q.id), both = a === c ? `two ${plural(a)}` : `the ${a} and the ${c}`;
  if (b.kind === 'teeth') return { what: `The ${defOf(p).gear?.teeth === defOf(q).gear?.teeth ? `teeth of two ${plural(a)}` : `teeth between the ${a} and the ${c}`} broke off`, why: `Too much torque for one pair${b.far && b.far > 2 ? ', and a gear stuck out past its beam. Hold its axle on both sides' : '. Use bigger gears'}, or let two pairs side by side share it` };
  if (b.kind === 'wheel') return { what: `The ${a} broke off its axle`, why: hit ? 'It came down too hard on a wheel that is held on one side only. Hold its axle on both sides, or land more softly' : 'Too much weight on a wheel that sticks out so far. Hold its axle on both sides, or use more wheels' };
  if (b.kind === 'shaft') return { what: 'A joined shaft sheared off', why: `Too much torque for the collar between two shafts. ${holds}` };
  if (b.kind === 'box' && isCorner(p.id)) return { what: `The ${a} stripped its teeth`, why: `It got ${torque(b.asked ?? 0)} and that is more than it takes round a corner. ${p.id === 'heavytee' ? 'Gear down after it instead of before, or share the pull over two' : 'Build in a Heavy T-box, which takes three times as much, or gear down after it instead of before'}` };
  if (b.kind === 'box') return { what: `The ${a} stripped its teeth`, why: `It got ${torque(b.asked ?? 0)} and that is more than it takes. Swap it for a stronger one, or put it before the gears that slow things down instead of after` };
  if (b.kind === 'chain') return { what: 'The chain snapped', why: 'It pulled harder than a chain can. Use bigger gears at both ends, or two chains' };
  if (b.kind === 'track') return b.by === 'side' ? { what: 'A track came off', why: 'Its wheels moved together, so it hung loose. Use stiffer springs, or arms that move less' }
    : { what: 'A track snapped', why: b.by === 'bend' ? 'Its wheels moved too far apart. Use stiffer springs, or arms that move less' : `It pulled harder than its links can. ${(p.tune ?? 0) > 2 ? 'Use less torque or less weight' : 'A wider track holds much more'}, or share the pull over more tracks` };
  if (b.kind === 'link' && isFixed(p) && b.by === 'bend') return { what: 'A fixed link snapped', why: hit ? 'The knock bent it too far. A second one at another angle makes a triangle, and that takes far more' : 'It was bent too far. One bar is strong along its length but not sideways. A second one at another angle makes a triangle, and that holds far more' };
  if (b.kind === 'link') return { what: 'A link snapped', why: hit ? 'The knock was too hard for it. Let shock absorbers take the blow, or add a second link' : 'It carried too much by itself. Add a second link beside it' };
  if (b.kind === 'ring') return { what: 'The slewing ring came apart', why: hit ? 'It was hit too hard. Go slower there, or use softer shocks' : b.by === 'bend' ? 'The load on top leaned out too far. Put a counterweight on the other side, or make it shorter' : 'Too much weight for one ring' };
  if (b.kind === 'joint') return { what: `The ${c} tore off the ${a}`, why: hit ? 'It was hit too hard. Go slower there, or use softer shocks' : b.by === 'bend' ? `The load twisted the ${a}. Hold the piece with a second ${a} in line, or make it shorter` : `The load pulled too hard on one ${a}. Use two in line` };
  const more = (b.faces ?? 1) > 2 ? 'Add a fixed link across the corner' : 'Join them at more studs, or put a fixed link across the corner';
  return { what: `The joint between ${both} gave way`, why: hit ? `It was hit too hard. ${more}, or go slower there` : b.by === 'bend' ? `It was bent too far by a load a long way out. ${more}` : b.by === 'pull' ? `It was pulled apart. ${more}` : `The load pushed it sideways. ${more}` };
}
const plural = (s: string) => (s.endsWith('s') ? s : `${s}s`);

