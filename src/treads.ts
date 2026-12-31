import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { defOf } from './build.ts';
import type { Machine } from './drivetrain.ts';
import type { Drive } from './drivetrain.ts';
import { soil } from './footing.ts';
import type { Soil } from './footing.ts';
import type { Quat, V3 } from './math.ts';
import { add, clamp, cross, dot, len, mul, norm, qinv, qrot, sub } from './math.ts';
import type { Input, Sim, Wheel } from './sim.ts';
import type { Ring, Spot, Track } from './track.ts';
import { THICK, halfOf, lay, on, planeOf, rollRadius } from './track.ts';
import { HUB, PLAIN, bite, bumpStop } from './tyre.ts';

/**
 * Tracks on the ground. A track has no body of its own: it is one more speed in the drivetrain, shared by every wheel it goes
 * round, and it is pressed against the ground all along its lower run and up both ends. Rays feel for the ground every
 * stud or so, and a handful of stations gather what they find; each pushes on the piece of the machine that carries its
 * wheel, so arms and springs work as they do under wheels, while the pull goes to the piece that holds the track.
 */
export const TREAD = {
  /** grip along the track, and across it: links slide sideways more easily, or no tank could turn */ grip: 1.15, side: 0.62,
  /** what rolling costs, as a part of the load: at a crawl, and more for every stud a second */ roll: 0.042, loss: 0.0026,
  /** how much of what soft ground takes away is felt by links that dig in: of the grip, and of the drag */ sink: 0.5, wallow: 0.3,
};
/** Studs the ground is felt between two rays, how far in from the track they begin, and how much larger the footprint of a track is than that of a tyre of its size. */
const STEP = 0.85, DEEP = 0.95, SPREAD = 2.6;
/** Turning: radians a second on the spot, how hard it may lean on the ground in a fast bend, and how hard the brake of one side bites. */
const SPIN = 1.5, BEND = 10, HOLD = 1.7;
/** Long tracks are laid a little bowed, so their ends press less and slide more easily when they turn: from this far off the middle, as a part of the distance between the tracks. */
const BELLY = 0.35;
/** What a track does to soft ground, from what wheels with that load for their size would. */
export const underTrack = (s: Soil) => ({ hold: s.hold > 1 ? s.hold : 1 - (1 - s.hold) * TREAD.sink, drag: s.drag < 1 ? s.drag : 1 + (s.drag - 1) * TREAD.wallow });
/** What a track carries for its size, to compare with a wheel. */
export const pressOf = (mass: number, flat: number, half: number) => mass / ((flat + 0.8) * half * 2 * SPREAD);

interface State { v: V3; w: V3; im: number; I: number[]; com: V3; p: V3; q: Quat }
interface Station { cls: number; x: number; body: number; stiff: number; damp: number; reach: number; /** ends of a long track give way sideways */ ease: number; hold: number; drag: number; lam: V3; at: V3; pen: number; w: number; wp: number; p: V3; n: V3; t: V3; hit: RAPIER_NS.RigidBody | null; spot: V3 | null }
interface Touch { st: Station; tr: Tread; a: State; f: State; body: number; p: V3; n: Line; along: Line; side: Line; muA: number; muS: number }
interface Line { d: V3; a: V3; i: V3; k: number; bias: number; gamma: number; lam: number }
export interface Roller { node: number; body: number; r: number; at: V3; wheel: Wheel | null; low: boolean; x: number }
export interface Tread {
  track: Track; on: Roller[]; frame: number; node: number; r: number; way: number; a: 0 | 1 | 2; h: 0 | 2; at: number; bends: boolean; rings: Ring[]; stations: Station[]; feel: { piece: number; k: number; to: [number, number][] }[]; spots: Spot[]; /** what it is meant to carry */ mass: number;
  /** -1 on the left of the machine, 1 on the right, 0 in the middle */ side: number;
  /** speed of the links along the track, the load on the ground and the pull in the track now */ speed: number; load: number; pull: number; slip: number;
  /** how much longer or shorter it would have to be than it was made, as a part */ stretch: number; /** how hard its brake holds for steering, 0 to 1 */ brake: number;
  /** the wheel through which it pulls on the machine, as a place in `on` */ hold: number; J: Float64Array; W: Float64Array; jw: number;
}
const RAY = (2 << 16) | 1, line = (): Line => ({ d: [0, 0, 0], a: [0, 0, 0], i: [0, 0, 0], k: 0, bias: 0, gamma: 0, lam: 0 });

export class Treads {
  list: Tread[] = []; /** every wheel that runs in a track */ wheels = new Set<Wheel>(); private touches: Touch[] = [];
  /** A and D brake one side, turn motors against each other, or do nothing because both tracks turn as one. */ steers: 'brakes' | 'motors' | 'stuck' | null = null;
  private seen: unknown = null; private spins = false; private beat = 0; /** how much more than usual it takes to follow the driver, learnt on the way */ private lean = 0; private up: V3[] = [];
  /** Wheels that stand for as much as one plain wheel each when the weight is shared out. */
  static count(m: Machine, tracked: Set<number>) { for (const t of m.tracks) if (!t.why) for (const p of t.on) tracked.add(p.uid); return m.tracks.filter(t => !t.why).length * 3; }

  fit(sim: Sim, m: Machine) {
    this.list = []; this.wheels.clear(); this.touches = []; this.pulls = []; this.seen = null; this.steers = null; const live = m.tracks.filter(t => !t.why); if (!live.length) return;
    const group = sim.whole(m), total = sim.bodies.reduce((s, b, i) => s + (group[i] ? b.mass() : 0), 0), others = sim.wheels.filter(w => !live.some(t => t.on.includes(w.part))).length, share = (total * 3) / (3 * live.length + others), fwd = sim.forward(), right = cross(fwd, [0, 1, 0]);
    const lat = live.map(t => { const p = planeOf(t.part), v: V3 = [0, 0, 0]; v[p.a] = t.part.pos[p.a]; return dot(v, right); }), mid = (Math.min(...lat) + Math.max(...lat)) / 2, gauge = Math.max(...lat) - Math.min(...lat) || 99;
    live.forEach((track, k) => {
      const { a, h, way } = planeOf(track.part), of = (u: number) => m.bodyOf.get(u)!, onAt = track.on.map((p, i): Roller => { const wheel = sim.wheels.find(w => w.part === p) ?? null; if (wheel) { this.wheels.add(wheel); wheel.track = true; } return { node: m.shaft(p.uid, 0), body: of(p.uid), r: rollRadius(p), at: [p.pos[0], p.pos[1] + 0.5, p.pos[2]], wheel, low: false, x: track.rings[i].x }; });
      const loop = lay(track.rings, track.seq, THICK), bends = onAt.some(r => r.body !== track.body), stations: Station[] = [], feel: Tread['feel'] = [], bottom = loop.pieces.filter(p => !p.r && classOf(p.nx, p.ny) === 0), lo = Math.min(...bottom.map(p => p.x0)), hi = Math.max(...bottom.map(p => p.x1));
      for (const p of bottom) onAt[p.i].low = onAt[p.j].low = true;
      const low = onAt.filter(r => r.low), soft = low.filter(r => r.wheel?.hub).length * 2 >= low.length && low.length > 0, many = bends ? 0 : clamp(Math.ceil((hi - lo) / 2.6), 2, 6), each = share / Math.min(4, bends ? Math.max(low.length, 2) : many);
      const make = (cls: number, x: number, body: number): Station => { const s = soft && !cls ? HUB : PLAIN, f = 2 * Math.PI * s.bounce; return { cls, x, body, stiff: each * f * f, damp: 2 * s.damp * each * f, reach: s.reach, ease: Math.min(1, (BELLY * gauge) / Math.max(0.1, Math.abs(x - (lo + hi) / 2))), hold: 1, drag: 1, lam: [0, 0, 0], at: [0, 0, 0], pen: 0, w: 0, wp: 0, p: [0, 0, 0], n: [0, 0, 0], t: [0, 0, 0], hit: null, spot: null }; };
      const keys = new Map<string, number>(), get = (cls: number, i: number, x: number, body: number) => { const key = `${cls}:${i}`; if (!keys.has(key)) { keys.set(key, stations.length); stations.push(make(cls, x, body)); } return keys.get(key)!; };
      loop.pieces.forEach((p, piece) => {
        const n = p.r ? (p.len < 0.15 ? 0 : Math.ceil(p.len / 0.55)) : p.len < 0.05 ? 0 : Math.max(1, Math.round(p.len / STEP));
        for (let c = 0; c < n; c++) {
          const t = (c + 0.5) / n, q = on(p, t), cls = classOf(q.nx, q.ny); if (cls === null) continue; let to: [number, number][];
          if (bends) to = p.r ? [[get(cls, p.i, track.rings[p.i].x, onAt[p.i].body), 1]] : [[get(cls, p.i, track.rings[p.i].x, onAt[p.i].body), 1 - t], [get(cls, p.j, track.rings[p.j].x, onAt[p.j].body), t]];
          else if (cls) to = [[get(cls, 0, q.x, track.body), 1]];
          else { const g = (hi - lo) / many, x = clamp((q.x - lo) / g - 0.5, 0, many - 1), i = Math.min(Math.floor(x), many - 2), st = (j: number) => get(0, j, lo + (j + 0.5) * g, track.body); to = [[st(i), 1 - (x - i)], [st(i + 1), x - i]]; }
          feel.push({ piece, k: t, to });
        }
      });
      const side = Math.abs(lat[k] - mid) < 0.3 ? 0 : Math.sign(lat[k] - mid);
      this.list.push({ track, on: onAt, frame: track.body, node: onAt[0].node, r: onAt[0].r, way, a, h, at: track.part.pos[a], bends, rings: track.rings.map(r => ({ ...r })), stations, feel, spots: feel.map(f => on(loop.pieces[f.piece], f.k)), mass: share, side, speed: 0, load: share * 20, pull: 0, slip: 0, stretch: 0, brake: 0, hold: Math.max(0, onAt.reduce((b, r, i) => (r.body === track.body && (b < 0 || !r.low && onAt[b].low) ? i : b), -1)), J: new Float64Array(0), W: new Float64Array(0), jw: 0 });
    });
  }

  /** What A and D come to. The driver asks for a bend; brakes or motors are used as much as it takes, and at speed no more than the ground can hold. */
  driver(input: Input, sim: Sim): Input {
    const { list } = this; if (!list.length) return input; for (const t of list) t.brake = 0;
    const L = list.filter(t => t.side < 0), R = list.filter(t => t.side > 0); if (!L.length || !R.length || sim.flaps.length || sim.wheels.some(w => w.steerSign || w.steered)) return input;
    const D = sim.drive!; if (this.seen !== D.N) {
      this.seen = D.N; const apart = L.some(l => R.some(r => { const x = D.N[l.node], y = D.N[r.node], xx = x.reduce((s, v) => s + v * v, 0), yy = y.reduce((s, v) => s + v * v, 0), xy = x.reduce((s, v, i) => s + v * y[i], 0); return xx * yy - xy * xy > 1e-6 * xx * yy + 1e-12; }));
      const ends = [-1, 1].map(s => sim.engines.some(e => e.side && defOf(e.part).engine!.reversible && Math.abs(D.effect(e.node)[(s < 0 ? L : R)[0].node]) > 1e-9)); this.spins = ends[0] && ends[1]; this.steers = this.spins ? 'motors' : apart ? 'brakes' : 'stuck';
    }
    const b = sim.bodies[sim.m!.main], w = b.angvel(), v = b.linvel(), q = b.rotation(), Q: Quat = [q.x, q.y, q.z, q.w], up = qrot(Q, [0, 1, 0]), f = qrot(Q, sim.forward()), yaw = w.x * up[0] + w.y * up[1] + w.z * up[2], go = v.x * f[0] + v.y * f[1] + v.z * f[2], s = input.steer;
    let ask = s; if (sim.help) { const most = Math.min(SPIN, BEND / Math.max(Math.abs(go), 0.1)); this.lean = s ? clamp(this.lean + (s * most - yaw) * 0.03, -1, 1) : 0; if (this.lean * s < 0) this.lean = 0; ask = s ? clamp((s * most - yaw) * 2.4 + this.lean, -1, 1) : Math.abs(yaw) > 0.05 && Math.abs(go) > 2 ? clamp(-yaw * 1.5, -0.5, 0.5) : 0; }
    if (this.steers === 'stuck') return input; const back = Math.abs(go) > 0.7 ? go < 0 : sim.shifter.back || input.drive < 0 && sim.engines.some(e => e.part.channel === 'drive' && defOf(e.part).engine!.reversible);
    // Motors that are already near their top speed have no pull left to turn with, so the inner track is braked as well.
    const press = this.spins ? clamp(Math.abs(go) / 12 - 0.4, 0, 0.7) : 1; for (const t of list) t.brake = press * Math.max(0, ask * (back ? t.side : -t.side));
    if (this.spins) return { ...input, steer: ask };
    // A or D alone is enough: the engine turns the other track while this one is held.
    return { ...input, steer: ask || s * 1e-3, drive: !input.drive && s && Math.abs(go) < 4 && !input.brake ? 0.8 * Math.abs(s) : input.drive };
  }

  /** Feel for the ground and get ready to push on it. Adds what brakes and rolling take to `rub`. */
  meet(sim: Sim, S: State[], D: Drive, rub: number[], held: number, H: number): V3[] {
    const { R, world } = sim; this.touches = []; this.up = []; this.beat++; const speeds = D.speeds();
    for (const t of this.list) {
      const f = S[t.frame], axis = qrot(f.q, unit(t.a)), ex = qrot(f.q, unit(t.h)), ey = qrot(f.q, [0, 1, 0]), o = add(f.p, mul(axis, t.at));
      if (t.bends) {
        const back = qinv(f.q); t.on.forEach((w, i) => { if (w.body === t.frame) return; const b = S[w.body], c = qrot(back, sub(add(b.p, qrot(b.q, w.at)), f.p)); t.rings[i].x = c[t.h]; t.rings[i].y = c[1]; });
        const loop = lay(t.rings, t.track.seq, THICK); t.feel.forEach((s, i) => on(loop.pieces[s.piece], s.k, t.spots[i])); t.stretch = lay(t.rings, t.track.seq).length / t.track.length - 1;
      }
      const w = speeds[t.node]; t.speed = w * t.r * t.way; for (const s of t.stations) { s.w = s.wp = s.pen = 0; s.p = [0, 0, 0]; s.n = [0, 0, 0]; s.t = [0, 0, 0]; s.hit = null; }
      for (let i = 0; i < t.feel.length; i++) {
        const q = t.spots[i], nx = q.nx, ny = q.ny, d: V3 = [ex[0] * nx + ey[0] * ny, ex[1] * nx + ey[1] * ny, ex[2] * nx + ey[2] * ny], x = q.x - nx * DEEP, y = q.y - ny * DEEP, p: V3 = [o[0] + ex[0] * x + ey[0] * y, o[1] + ex[1] * x + ey[1] * y, o[2] + ex[2] * x + ey[2] * y];
        const h = world.castRayAndGetNormal(new R.Ray({ x: p[0], y: p[1], z: p[2] }, { x: d[0], y: d[1], z: d[2] }), DEEP, true, undefined, RAY); if (!h || h.timeOfImpact < 1e-4) continue;
        const square = -(h.normal.x * d[0] + h.normal.y * d[1] + h.normal.z * d[2]); if (square < 0.2) continue; const flat = square > 0.9, pen = DEEP - h.timeOfImpact, k = h.timeOfImpact, b = h.collider.parent();
        for (const [j, c] of t.feel[i].to) { const s = t.stations[j], z = c * pen; if (z <= 0) continue; s.w += c; s.wp += z; for (let m = 0; m < 3; m++) { s.p[m] += z * (p[m] + d[m] * k); s.n[m] += z * (flat ? [h.normal.x, h.normal.y, h.normal.z][m] : -d[m]); s.t[m] += z * (ex[m] * -ny + ey[m] * nx); } if (b?.isDynamic()) s.hit = b; }
      }
      let load = 0; for (const s of t.stations) load += s.lam[0] / H; t.load += (load - t.load) * 0.3;
      const N = D.N[t.node], res = D.respond(t.node), c = t.r * t.way; t.J = Float64Array.from(N, x => x * c); t.W = Float64Array.from(res, x => x * c); t.jw = t.J.reduce((s, x, i) => s + x * t.W[i], 0); t.slip = 0;
      // The ground under one station a step: it changes slowly.
      { const s = t.stations[this.beat % t.stations.length], at = s.wp ? mul(s.p, 1 / s.wp) : add(add(o, mul(ex, s.x)), mul(ey, t.rings[0].y - t.r)), g = underTrack(soil(at[0], at[1], at[2], pressOf(t.mass, t.track.flat, halfOf(t.track.part)))); s.hold = g.hold; s.drag = g.drag; }
      let hold = 0, drag = 0, on_ = 0;
      for (const s of t.stations) {
        if (!s.wp) { s.lam = [0, 0, 0]; s.spot = null; continue; }
        const p = mul(s.p, 1 / s.wp), n = norm(s.n), pen = Math.min(s.reach, s.wp / Math.max(1, s.w)), a = S[s.body], tan = sub(mul(s.t, 1 / s.wp), mul(n, dot(s.t, n) / s.wp)), fd = norm(tan), sd = cross(fd, n); if (s.cls === 0) this.up.push(n); s.pen = pen; s.at = p; on_++; hold += s.hold; drag += s.drag;
        const T: Touch = { st: s, tr: t, a, f, body: s.body, p, n: line(), along: line(), side: line(), muA: 0, muS: 0 }, gamma = 1 / (H * (s.damp + H * s.stiff));
        aim(T.n, n, p, a, gamma, 0); T.n.bias = -(pen + bumpStop(pen, s.reach)) * s.stiff * H * gamma;
        const r = sub(p, f.com), v = add(f.v, cross(f.w, r)), over = dot(fd, v), slip = over + t.speed, skid = dot(sd, v), all = Math.hypot(slip, skid), pace = Math.abs(over), W = Math.max(s.lam[0] / H, t.mass * 1.5);
        aim(T.along, fd, p, f, (Math.min(0.01 * pace, 0.6) + Math.max(0, Math.abs(skid) - 0.3) / TREAD.grip) / W / H, t.jw); aim(T.side, sd, p, f, (Math.min(0.1 * pace, 2) + Math.max(0, Math.abs(slip) - 0.3) / TREAD.grip) / W / H, 0);
        T.muA = bite(TREAD.grip, all) * s.hold; T.muS = bite(TREAD.side, all) * Math.min(1, s.hold * 1.1) * s.ease; if (s.lam[0] / H > t.load * 0.08) t.slip = Math.max(t.slip, all);
        // Parked, it remembers where it stood, or it would creep down a hill.
        if (!held || Math.hypot(over, skid) > 0.2) s.spot = null; else { const at = add(add(o, mul(ex, s.x)), mul(ey, t.rings[0].y)); if (!s.spot || len(sub(at, s.spot)) > 0.08) s.spot = at; const off = sub(at, s.spot); T.along.bias = dot(fd, off) * 5; T.side.bias = dot(sd, off) * 5; }
        [T.n.lam, T.along.lam, T.side.lam] = s.lam; this.touches.push(T);
      }
      if (on_) { hold /= on_; drag /= on_; } const pressed = Math.max(t.load, t.mass * 10), force = (held ? held * Math.max(hold, 0.3) * pressed : 0) + t.brake * HOLD * pressed + (on_ ? t.load * TREAD.roll * drag : 0) + (t.load * 0.8 + t.track.mass * 24) * TREAD.loss * Math.abs(t.speed) + t.track.mass * 20 * TREAD.roll; rub[t.node] += force * t.r;
    }
    this.pulls = this.list.map(t => ({ node: t.node, J: Array.from(t.J), lam: 0, coef: t.r * t.way })); return this.up;
  }

  /** Each track's pull on its shaft, in the way worms and readouts want to see it. `lam` follows the solving. */
  pulls: { node: number; J: number[]; lam: number; coef: number }[] = [];

  /** Begin with what each station carried a moment ago. */
  start(S: State[], q: number[]) { if (!this.list.length) return; for (const s of S) { s.v = [...s.v]; s.w = [...s.w]; } for (const c of this.touches) { push(c.a, c.n, c.n.lam); push(c.f, c.along, c.along.lam); push(c.f, c.side, c.side.lam); turn(q, c.tr.W, c.along.lam); } }
  solve(q: number[]) {
    for (const c of this.touches) {
      const { n, along, side, a, f, tr } = c;
      let d = relax(a, n, 0, 0, Infinity); if (d) push(a, n, d);
      const most = c.muA * n.lam; let jq = 0; const { J } = tr; for (let i = 0; i < J.length; i++) jq += J[i] * q[i];
      d = relax(f, along, jq, -most, most); if (d) { push(f, along, d); turn(q, tr.W, d); }
      const lim = c.muS * n.lam * Math.sqrt(Math.max(0.2, 1 - (along.lam / (most || 1)) ** 2)); d = relax(f, side, 0, -lim, lim); if (d) push(f, side, d);
    }
    for (let i = 0; i < this.pulls.length; i++) { let l = 0; for (const c of this.touches) if (c.tr === this.list[i]) l += c.along.lam; this.pulls[i].lam = l; }
  }
  /** What came of it, for wheels, readouts, strain and whatever lies underneath. */
  after(H: number, note: ((body: number, uid: number, node: number, at: V3, f: V3) => void) | null) {
    for (const t of this.list) { let pull = 0; for (const r of t.on) if (r.wheel) { r.wheel.grounded = false; r.wheel.slip = 0; } const got = t.on.map(() => 0), lifts = t.on.map(() => 0);
      for (const c of this.touches) if (c.tr === t) {
        const { st } = c; st.lam = [c.n.lam, c.along.lam, c.side.lam]; pull += Math.abs(c.along.lam); const force = add(mul(c.along.d, c.along.lam), mul(c.side.d, c.side.lam));
        if (st.hit) { const j = mul(add(mul(c.n.d, c.n.lam), force), -1); st.hit.applyImpulseAtPoint({ x: j[0], y: j[1], z: j[2] }, { x: c.p[0], y: c.p[1], z: c.p[2] }, true); }
        // Share the load among the wheels nearest to it.
        const near = t.on.map((r, i) => ({ i, d: Math.abs(r.x - st.x) + (r.low ? 0 : 1.5) + (r.body === c.body ? 0 : 50) })).sort((x, y) => x.d - y.d).slice(0, t.bends ? 1 : 2), sum = near.reduce((s, x) => s + 1 / (x.d + 0.3), 0);
        for (const { i, d } of near) { const k = 1 / (d + 0.3) / sum; got[i] += (c.n.lam / H) * k; if (st.cls === 0) lifts[i] = Math.max(lifts[i], st.pen); note?.(c.body, t.track.on[i].uid, t.on[i].node, c.p, mul(c.n.d, c.n.lam * k)); }
        note?.(t.frame, t.track.on[t.hold].uid, t.node, c.p, force);
      }
      t.on.forEach((r, i) => { const w = r.wheel; if (!w) return; w.press += (got[i] - w.press) * 0.3; w.grounded = got[i] > 0; w.slip = got[i] ? t.slip : 0; w.lift = w.hub ? w.lift + (Math.min(lifts[i], w.reach) - w.lift) * 0.35 : 0; }); t.pull += (pull / H - t.pull) * 0.2; }
  }
}
const unit = (i: number): V3 => { const v: V3 = [0, 0, 0]; v[i] = 1; return v; };
/** Which part of the track this is, from the way it faces: 0 lies on the ground, 1 and 2 climb at the high end, -1 and -2 at the low end; null never touches. */
function classOf(nx: number, ny: number): number | null { const d = Math.atan2(nx, -ny), k = Math.abs(d); return k < 0.36 ? 0 : k < 1.1 ? Math.sign(d) : k < 1.9 ? Math.sign(d) * 2 : null; }
function aim(l: Line, d: V3, p: V3, s: State, gamma: number, extra: number) {
  const a = cross(sub(p, s.com), d), I = s.I; l.d = d; l.a = a; l.i = [I[0] * a[0] + I[1] * a[1] + I[2] * a[2], I[3] * a[0] + I[4] * a[1] + I[5] * a[2], I[6] * a[0] + I[7] * a[1] + I[8] * a[2]]; l.gamma = gamma; l.k = 1 / (gamma + s.im * dot(d, d) + dot(a, l.i) + extra);
}
function relax(s: State, l: Line, more: number, lo: number, hi: number) {
  const { v, w } = s, { d, a } = l, x = l.bias + l.gamma * l.lam + more + d[0] * v[0] + d[1] * v[1] + d[2] * v[2] + a[0] * w[0] + a[1] * w[1] + a[2] * w[2], next = l.lam - x * l.k, to = next < lo ? lo : next > hi ? hi : next, by = to - l.lam; l.lam = to; return by;
}
function push(s: State, l: Line, by: number) { const { v, w } = s, m = by * s.im; v[0] += l.d[0] * m; v[1] += l.d[1] * m; v[2] += l.d[2] * m; w[0] += l.i[0] * by; w[1] += l.i[1] * by; w[2] += l.i[2] * by; }
function turn(q: number[], W: Float64Array, by: number) { for (let i = 0; i < W.length; i++) q[i] += W[i] * by; }
