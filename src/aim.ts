import type { Machine } from './drivetrain.ts';
import type { Gun } from './guns.ts';
import { kindOf, muzzleSpeed, shellMass } from './guns.ts';
import { THICK } from './air.ts';
import { PACE as HELM_PACE, helmReach } from './helm.ts';
import type { Quat, V3 } from './math.ts';
import { add, clamp, cross, dot, len, mul, norm, qrot, sub } from './math.ts';
import type { Mount, Mover } from './mounts.ts';
import { mountsOf } from './mounts.ts';
import { frame, groundAt } from './world.ts';
import type { Input, Sim } from './sim.ts';
import { short } from './round.ts';

/**
 * Aiming: from "these guns, that point" to "these motors, this much". It knows nothing of cameras, mice or screens, and works for any `Sim`:
 *
 *     sim.aim.every = true;              // aim all guns, also those without a Gun sight (before spawn, or call refit after)
 *     sim.aim.at([x, y, z], [vx, vy, vz]); // in the numbers of the physics world; call it as often as the target moves. Its speed is optional: with it, the gun aims ahead of it
 *     if (sim.aim.ready) sim.guns.fire('fire');
 *     sim.aim.rest();                    // stop aiming: the motors belong to their keys again
 *
 * It only does what a very attentive player could do with the keys of those motors: it says how far each key is pressed. How fast a turret comes round,
 * how it sags, lags and stops follows from the motor, the gears and the weight.
 */
const G = 20, UP: V3 = [0, 1, 0];
/** How hard it closes in: speed for every radian that is left, and the part of the motor's strength it counts on for slowing down. */
const KEEN = 7, BRAKES = 0.45;
/** How quickly a motor is brought to the speed it should have, a second: a heavy load on weak gears takes a firm foot on the key, or it would only creep. */
const STIFF = 14;
/** Near enough to let the motor rest, and off enough to wake it again, in radians. */
const REST = 0.0008, WAKE = 0.0018;
/** A hit this near to the point counts as on target, in studs, and so does this much of an angle. */
const NEAR = 0.7, FINE = 0.008;

/** What a motor is asked to do, and what it did with that. */
interface Hold { /** what makes up for load and friction, in its own unit a second */ trim: number; /** where a servo or steering motor was sent */ goal: number; /** seconds in which it pushed and did not move */ stuck: number; rests: boolean; was: number }
export interface Aimed extends Mount {
  /** the angle between where it points and where it should, and where it should */ off: number; want: V3;
  /** it would hit */ ready: boolean; /** some motor pushes and nothing moves */ stuck: boolean; /** a key turns it just now */ byHand: boolean; /** what keeps it from the target, if anything does */ trouble: string | null;
  /** how much higher, and how far ahead, to aim than straight at it */ lead: V3; holds: Hold[]; /** which way round it was going */ way: number; /** its own speed, evened out */ drift: V3; /** how fast the lead changes, evened out */ swing: V3; lost: number;
}
const fresh = (m: Mount): Aimed => ({ ...m, off: Math.PI, want: [1, 0, 0], ready: false, stuck: false, byHand: false, trouble: null, lead: [0, 0, 0], holds: m.movers.map(() => ({ trim: 0, goal: 0, stuck: 0, rests: false, was: NaN })), way: 0, drift: [0, 0, 0], swing: [0, 0, 0], lost: 0 });
const turnBy = (axis: V3, a: number, v: V3): V3 => { const s = Math.sin(a / 2); return qrot([axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(a / 2)], v); };
const around = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Where a shell that leaves `from` this way is when it has come as far as `to`, or null when it never gets there. Gravity and air are those of guns.ts. */
function passes(from: V3, v0: V3, to: V3, slow: number): { at: V3; t: number } | null {
  const way = sub(to, from), far = len(way), n = mul(way, 1 / (far || 1)), h = clamp(far / Math.max(20, len(v0)) / 10, 1 / 120, 0.08); let p = from, v = v0, s = 0;
  for (let i = 0; i < 160; i++) { const k = slow * len(v), a: V3 = [-v[0] * k, -v[1] * k - G, -v[2] * k], u = add(v, mul(a, h / 2)), q = add(p, mul(u, h)), t = dot(sub(q, from), n); if (t >= far) { const k = (far - s) / (t - s || 1); return { at: add(p, mul(sub(q, p), k)), t: (i + k) * h }; } p = q; v = add(v, mul(a, h)); s = t; }
  return null;
}
const drag = (g: Gun) => { const { r } = kindOf(g.breech); return (THICK * Math.PI * r * r * 0.35) / shellMass(g.breech); };

export class Aim {
  mounts: Aimed[] = []; /** aim every gun, also those no sight looks after */ every = false;
  /** How far each motor's key is pressed, by part, for those that are aimed just now. Read by sim.ts in the place of the keys. */ hands = new Map<number, number>();
  private sim: Sim; private to: V3 | null = null; private frame = { x: 0, z: 0 }; private gears: unknown = null; private m: Machine | null = null;
  constructor(sim: Sim) { this.sim = sim; }

  /** The point to aim at, in the numbers of the physics world. */
  at(p: V3, moving: V3 | null = null) {
    const { to, since } = this; if (moving || !to || since > 0.3) this.runs = moving ?? [0, 0, 0]; else if (since > 0) this.runs = add(this.runs, mul(sub(mul(sub(p, this.target!), 1 / since), this.runs), 1 - Math.exp(-since * 12)));
    this.moving = moving; this.since = 0; this.to = p; this.frame = { x: frame.x, z: frame.z };
  }
  /** How fast the point moves: as it was told, and as it was seen to. */ private moving: V3 | null = null; private runs: V3 = [0, 0, 0]; private since = 0;
  /** Leave the motors to their keys. Servos and steering motors stay where they are until their key is pressed. */
  rest() { if (!this.to) return; this.to = null; for (const o of this.mounts) for (const [i, k] of o.movers.entries()) { if (k.kind === 'engine' || k.kind === 'piston') this.hands.delete(k.part.uid); o.holds[i].stuck = 0; o.holds[i].trim = 0; } }
  get aiming() { return this.to !== null; }
  /** Every gun that can move is on target, and there is at least one. */
  get ready() { return this.mounts.length > 0 && this.mounts.every(o => o.ready || !o.movers.length) && this.mounts.some(o => o.ready); }
  get target(): V3 | null { return this.to && [this.to[0] + short(this.frame.x - frame.x), this.to[1], this.to[2] + short(this.frame.z - frame.z)]; }

  /** Finds the motors: for a new machine, and after something came off. */
  fit(m: Machine) { const old = this.m === m ? [] : this.mounts; this.m = m; this.hands.clear(); this.refit(old); }
  refit(old: Aimed[] = this.mounts) {
    const { sim } = this, D = sim.drive; this.gears = D?.N; if (!D || !this.m) { this.mounts = []; return; }
    this.mounts = mountsOf(this.m, D, sim.guns.list, this.every).map(m => { const was = old.find(o => o.gun.breech === m.gun.breech), now = fresh(m); if (was) { now.way = was.way; now.lead = was.lead; now.drift = was.drift; now.swing = was.swing; now.off = was.off; now.want = was.want; now.lost = was.lost; if (was.movers.length && !m.movers.length && !m.why?.includes('other work')) now.why = 'The motor no longer reaches this gun'; m.movers.forEach((k, i) => { const j = was.movers.findIndex(q => q.part === k.part); if (j >= 0) now.holds[i] = was.holds[j]; }); } return now; });
    for (const u of this.hands.keys()) if (!this.mounts.some(o => o.movers.some(k => k.part.uid === u))) this.hands.delete(u);
  }

  /** The end of the barrel and the way it points, now. */
  muzzle(o: Mount, g = o.gun): { at: V3; dir: V3 } { const { p, q } = this.sim.pose(o.body), { r } = kindOf(g.breech); return { at: add(p, qrot(q, add([g.tip[0], g.tip[1] + 0.5, g.tip[2]], mul(g.dir, 0.5 + r)))), dir: qrot(q, g.dir) }; }
  private speed(body: number, at: V3): V3 { const b = this.sim.bodies[body], v = b.linvel(), w = b.angvel(), c = b.worldCom(); return add([v.x, v.y, v.z], cross([w.x, w.y, w.z], sub(at, [c.x, c.y, c.z]))); }

  /** Before every step: how far is each key pressed in it? */
  step(input: Input, H: number) {
    if (!this.mounts.length) return; const { to, sim } = this; if (!to) { if (this.hands.size) for (const o of this.mounts) for (const k of o.movers) if (input[keyOf(k)] || k.part.channel === 'steer' && input.steer) this.hands.delete(k.part.uid); return; }
    this.since += H; if (sim.drive!.N !== this.gears) this.refit(); const goal = this.target!; for (const o of this.mounts) this.turn(o, goal, input, H);
  }

  private turn(o: Aimed, goal: V3, input: Input, H: number) {
    const { sim } = this, { at, dir } = this.muzzle(o), own = this.speed(o.body, at), v = muzzleSpeed(o.gun.breech, o.gun.length), far = len(sub(goal, at)), slow = drag(o.gun); o.drift = add(o.drift, mul(sub(own, o.drift), Math.min(1, H * 7)));
    // Aim off by as much as the last shell on paper missed, a little better every step.
    const was = o.lead; let d = norm(add(sub(goal, at), o.lead)); const met = passes(at, add(o.drift, mul(d, v)), goal, slow);
    if (met) { o.lead = add(o.lead, sub(this.moving ? add(goal, mul(this.moving, met.t)) : goal, met.at)); o.lost = 0; } else o.lost += H; if (!met || len(o.lead) > far * 1.2) { o.lead = [0, far * 0.75, 0]; if (met) o.lost += H; }
    { const s = mul(sub(o.lead, was), 1 / H); o.swing = len(s) > far * 0.6 ? [0, 0, 0] : add(o.swing, mul(sub(s, o.swing), Math.min(1, H * 9))); }
    d = norm(add(sub(goal, at), o.lead)); o.want = d; const cos = dot(dir, d); o.off = Math.atan2(len(cross(dir, d)), cos); o.ready = o.lost < 0.2 && o.off < Math.max(FINE, NEAR / Math.max(far, 1));
    o.byHand = false; o.stuck = false; let held: 'high' | 'low' | 'round' | null = null;
    if (!o.movers.length) { o.trouble = o.ready ? null : o.why; return; }

    // ---- the axes its motors turn it about, from the frame outwards ----
    const poses = new Map<number, Quat>(), q = (b: number) => { let x = poses.get(b); if (!x) poses.set(b, x = sim.pose(b).q); return x; }, axes: { n: V3; deep: number; all: { k: Mover; h: Hold; per: number }[]; lo: number; hi: number }[] = [];
    o.movers.forEach((k, i) => {
      const w = k.turns.reduce((s, t) => add(s, qrot(q(t.a), t.w)), [0, 0, 0] as V3), g = len(w); if (g < 1e-5) return; const n = mul(w, 1 / g), h = o.holds[i], deep = o.movers[i].turns[0]!.a === o.root ? 0 : 1 + k.turns[0]!.a;
      const on = axes.find(x => Math.abs(dot(x.n, n)) > 0.97), per = on && dot(on.n, n) < 0 ? -g : g; if (on) on.all.push({ k, h, per }); else axes.push({ n, deep, all: [{ k, h, per }], lo: 0, hi: 0 });
    });
    axes.sort((a, b) => o.movers.findIndex(k => k === a.all[0].k) - o.movers.findIndex(k => k === b.all[0].k)); axes.sort((a, b) => this.depth(o, a.all[0].k) - this.depth(o, b.all[0].k)); axes.length = Math.min(axes.length, 3);
    for (const x of axes) for (const m of x.all) { const [lo, hi] = this.room(m.k, m.h), a = lo * m.per, b = hi * m.per; x.lo += Math.min(a, b); x.hi += Math.max(a, b); }

    // ---- how far to turn about each ----
    const a = axes.map(() => 0), upright = axes.map(x => Math.abs(x.n[1])), yaw = upright.reduce((b, u, i) => (u > 0.5 && u > (upright[b] ?? 0) ? i : b), -1), to = (i: number, v: V3): V3 => { for (let k = i - 1; k >= 0; k--) v = turnBy(axes[k].n, a[k], v); return v; }, all = (): V3 => { let v = dir; for (let k = axes.length - 1; k >= 0; k--) v = turnBy(axes[k].n, a[k], v); return v; };
    const about = (n: V3, u: V3, w: V3) => { const p = sub(u, mul(n, dot(u, n))), r = sub(w, mul(n, dot(w, n))); return len(p) < 0.05 || len(r) < 0.05 ? 0 : Math.atan2(dot(n, cross(p, r)), dot(p, r)); };
    if (yaw >= 0) a[yaw] = about(axes[yaw].n, dir, d);
    else if (axes.length === 1) a[0] = lift(axes[0].n, dir, d);
    let cols: V3[] = []; if (axes.length > 1) for (let it = 0; it < 4; it++) { const now = all(); cols = axes.map((x, i) => cross(to(i, x.n), now)); const by = solve(cols, sub(d, now)); by.forEach((x, i) => { a[i] = clamp(a[i] + clamp(x, -0.8, 0.8), -6, 6); }); }
    { const now = all(); cols = axes.map((x, i) => cross(to(i, x.n), now)); }
    // The short way round, unless its stops are in between. Right behind it, it goes on the way it was going.
    if (yaw >= 0) { const x = axes[yaw]; let b = around(a[yaw]); if (Math.abs(b) > 2.7 && o.way && Math.sign(b) !== o.way) b += o.way * 2 * Math.PI; if (b < x.lo || b > x.hi) { const other = b - Math.sign(b) * 2 * Math.PI, over = (c: number) => Math.max(x.lo - c, c - x.hi, 0); if (over(other) < over(b) - 0.02) b = other; } a[yaw] = b; o.way = Math.abs(b) > 0.3 ? Math.sign(b) : 0; }
    axes.forEach((x, i) => { const c = clamp(a[i], x.lo, x.hi); if (Math.abs(c - a[i]) > 0.02) held = i === yaw ? 'round' : d[1] > dir[1] ? 'high' : 'low'; a[i] = c; });

    // ---- how fast: what the frame under it does is taken away, and what is left is closed in on ----
    const base = o.movers.reduce((b, k) => (this.depth(o, k) < this.depth(o, b) ? k : b)).turns[0].a, wb = sim.bodies[base].angvel(), end = all(), goes = sub(sub(own, o.swing), this.since < 0.3 ? this.runs : [0, 0, 0]), glide = mul(sub(goes, mul(end, dot(goes, end))), -1 / Math.max(far, 4)), sweep = sub(mul(glide, Math.min(1, 1 / (len(glide) || 1))), cross([wb.x, wb.y, wb.z], end)), ff = axes.length > 1 ? solve(cols, sweep) : axes.map((_, i) => dot(cols[i], sweep) / Math.max(dot(cols[i], cols[i]), 0.05));
    axes.forEach((x, i) => {
      // A motor on a key that is pressed is turned by hand.
      const free = x.all.filter(m => { const by = input[keyOf(m.k)]; if (!by) return true; o.byHand = true; this.hands.delete(m.k.part.uid); m.h.trim = 0; m.h.rests = false; m.h.was = NaN; m.h.goal = this.now(m.k); return false; }); if (!free.length) return;
      const most = free.reduce((s, m) => s + m.k.speed * Math.abs(m.per), 0), brake = Math.min(...free.map(m => (BRAKES * m.k.force * Math.abs(m.per)) / m.k.inertia)), e = a[i], rate = ff[i] + Math.sign(e) * Math.min(KEEN * Math.abs(e), Math.sqrt(2 * brake * Math.abs(e)));
      for (const m of free) { if (m.h.rests ? Math.abs(e) > WAKE || Math.abs(ff[i]) > 0.012 : Math.abs(e) < REST && Math.abs(ff[i]) < 0.008) m.h.rests = !m.h.rests; this.drive(m.k, m.h, ((rate * m.k.speed * Math.abs(m.per)) / most) / m.per, Math.abs(e) < 0.12, H); if (m.h.stuck > 0.6) o.stuck = true; }
    });
    const aside = yaw < 0 && Math.abs(Math.atan2(dir[0] * d[2] - dir[2] * d[0], dir[0] * d[0] + dir[2] * d[2])) > 0.03, steep = Math.abs(Math.asin(clamp(d[1], -1, 1)) - Math.asin(clamp(dir[1], -1, 1))) > 0.02;
    o.trouble = o.ready || o.byHand ? null : o.lost > 0.5 ? 'Too far for this gun' : held === 'round' ? 'It cannot turn that far round' : held === 'high' ? 'It cannot point that high' : held === 'low' ? 'It cannot point that low' : o.stuck ? 'Its motor cannot turn it: too heavy, or something is in the way' : aside && !steep ? 'Nothing here turns this gun sideways. Steer the machine' : !aside && steep && axes.length === 1 && yaw >= 0 && Math.abs(a[0]) < 0.02 ? 'Nothing here raises or lowers this gun' : null;
  }
  private depth(o: Mount, k: Mover) { return k.turns[0].a === o.root ? 0 : this.order(o, k.turns[0].a); }
  private orders = new WeakMap<Mount, Map<number, number>>();
  /** How many pieces lie between the frame and this one. */
  private order(o: Mount, b: number) { let l = this.orders.get(o); if (!l) this.orders.set(o, l = new Map()); let n = l.get(b); if (n === undefined) { const seen = new Set([o.root]); let ring = [o.root]; n = 0; while (ring.length && !seen.has(b)) { n++; ring = [...this.m!.joints, ...this.m!.links].flatMap(e => (ring.includes(e.a) && !seen.has(e.b) ? [e.b] : ring.includes(e.b) && !seen.has(e.a) ? [e.a] : [])); for (const x of ring) seen.add(x); } l.set(b, n); } return n; }
  /** Where it stands, in its own unit. */
  private now(k: Mover) { return k.kind === 'engine' || k.kind === 'helm' ? this.sim.angle[k.node] : this.sim.joints.find(j => j.j === k.joint)?.value ?? 0; }
  /** How far it can still go each way, in its own unit. */
  private room(k: Mover, h: Hold): [number, number] {
    let lo = -Infinity, hi = Infinity; for (const s of k.stops) { const v = this.sim.joints.find(j => j.j === s.joint)?.value ?? 0, a = (s.lo - v) / s.rate, b = (s.hi - v) / s.rate; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b)); }
    if (k.kind === 'helm') { const r = helmReach(k.part), v = this.now(k); lo = Math.max(lo, -r - v); hi = Math.min(hi, r - v); } void h; return [Math.min(lo, 0), Math.max(hi, 0)];
  }
  /** Presses its key so far that it goes at this speed, in its own unit. */
  private drive(k: Mover, h: Hold, rate: number, close: boolean, H: number) {
    const { sim } = this, uid = k.part.uid, now = this.now(k), did = Number.isNaN(h.was) ? 0 : (now - h.was) / H; h.was = now; const want = clamp(rate, -k.speed, k.speed);
    h.stuck = Math.abs(want) > 0.1 * k.speed && Math.abs(did) < 0.05 * Math.abs(want) ? h.stuck + H : Math.max(0, h.stuck - 3 * H);
    if (k.kind === 'servo' || k.kind === 'helm') { // these are told where to be
      const s = k.kind === 'servo' ? sim.joints.find(j => j.j === k.joint)! : sim.helms.find(q => q.part === k.part)!, most = s.most * s.sign; if (!this.hands.has(uid)) h.goal = s.goal; h.goal = clamp(clamp(h.goal + (h.rests ? 0 : want * H), now - 0.3, now + 0.3), -s.most, s.most); this.hands.set(uid, h.goal / (most || 1)); return;
    }
    if (h.rests) { h.trim *= Math.exp(-H * 2); this.hands.set(uid, 0); return; }
    // What the load and the rubbing take away is given back bit by bit, but not while it has all it can do to come round.
    if (close && Math.abs(want) < k.speed) h.trim = clamp(h.trim + (want - did) * H * 6, -0.35 * k.speed, 0.35 * k.speed); else h.trim *= Math.exp(-H * 4);
    const way = k.kind === 'engine' ? sim.engines.find(e => e.part === k.part)?.sign ?? 1 : k.part.spin === 'ccw' ? -1 : 1; let u = clamp((did + (want - did) * Math.max(1, (STIFF * k.inertia * k.speed) / k.force) + h.trim) / k.speed, -1, 1);
    if (h.stuck > 0.6) { u *= 0.3; if (h.stuck > 2.5) h.stuck = 0.3; } // no use in straining: lean on it, and try again now and then
    this.hands.set(uid, u * way);
  }

  /** Where the shell of this gun would come down if it fired now. Without anything in the way that is where it passes the target. */
  lands(o: Aimed, g = o.gun): V3 {
    const { at, dir } = this.muzzle(o, g), goal = this.target, far = goal ? len(sub(goal, at)) : 250, slow = drag(g), h = 0.06; let p = at, v = add(o.drift, mul(dir, muzzleSpeed(g.breech, g.length))), pass: V3 | null = null;
    for (let i = 0; i < 90; i++) { const k = slow * len(v), a: V3 = [-v[0] * k, -v[1] * k - G, -v[2] * k], q = add(p, mul(add(v, mul(a, h / 2)), h)), hit = meets(this.sim, p, q); if (hit) return hit; const s = len(sub(p, at)), t = len(sub(q, at)); if (!pass && t >= far) pass = add(p, mul(sub(q, p), (far - s) / (t - s || 1))); p = q; v = add(v, mul(a, h)); if (pass && t > far * 1.5 + 60) break; }
    return pass ?? p;
  }
}
const keyOf = (k: Mover) => (k.part.channel === 'a' || k.part.channel === 'b' || k.part.channel === 'c' ? k.part.channel : 'none') as 'a'; // W, S, A and D are for driving, whatever else hangs on them
/** For a gun that only rises and falls: as high as the target needs, whichever way the machine happens to face. */
function lift(n: V3, g: V3, d: V3) {
  const up = sub(UP, mul(n, dot(UP, n))); if (len(up) < 0.3) return 0; const u = norm(up), f = cross(n, u), fore = dot(g, f) < 0 ? -1 : 1, is = Math.atan2(dot(g, u), fore * dot(g, f)), should = Math.asin(clamp(dot(d, u), -1, 1)); return (should - is) * -fore * dot(n, cross(u, f));
}
/** How much of each column adds up to `want`, as nearly as they can, and without going far for what they hardly do. */
function solve(cols: V3[], want: V3): number[] {
  const n = cols.length, A = cols.map((c, i) => cols.map((e, j) => dot(c, e) + (i === j ? 0.002 : 0))), b = cols.map(c => dot(c, want));
  for (let i = 0; i < n; i++) for (let r = i + 1; r < n; r++) { const k = A[r][i] / A[i][i]; for (let c = i; c < n; c++) A[r][c] -= k * A[i][c]; b[r] -= k * b[i]; }
  for (let i = n - 1; i >= 0; i--) { for (let c = i + 1; c < n; c++) b[i] -= A[i][c] * b[c]; b[i] /= A[i][i]; } return b;
}

/** The first thing between two places that is not a part of this machine or a shell of its own; also the land where nothing solid is laid yet. */
function meets(sim: Sim, a: V3, b: V3): V3 | null {
  const way = sub(b, a), far = len(way); if (far < 1e-6) return null; const n = mul(way, 1 / far), mine = new Set([...sim.bodies, ...sim.guns.bodies()].map(q => q.handle)), hit = sim.world.castRay(new sim.R.Ray({ x: a[0], y: a[1], z: a[2] }, { x: n[0], y: n[1], z: n[2] }), far, true, undefined, undefined, undefined, undefined, c => c.collisionGroups() !== 0 && !mine.has(c.parent()?.handle ?? -1)), t = hit ? hit.timeOfImpact : far;
  const end = add(a, mul(n, t)); return overLand(a, end) ?? (hit ? end : null);
}
/** Where this way goes into the land, if it does. Close by, solid ground is there already and says it better. */
function overLand(a: V3, b: V3): V3 | null {
  const way = sub(b, a), far = len(way); let was = 0; for (let s = 2; was < far; s *= 1.06) { const t = Math.min(far, was + Math.min(s, 14)), x = add(a, mul(way, t / far)); if (x[1] < groundAt(x[0], x[2]) - 0.25) { let lo = was, hi = t; for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2, y = add(a, mul(way, m / far)); if (y[1] < groundAt(y[0], y[2])) hi = m; else lo = m; } return add(a, mul(way, lo / far)); } was = t; } return null;
}
/** What somebody sees who looks from here in this direction: a place, and whether there is anything at all. */
export function sees(sim: Sim, from: V3, dir: V3, far = 600, sky = 250): { at: V3; hit: boolean } { const at = meets(sim, from, add(from, mul(norm(dir), far))); return at ? { at, hit: true } : { at: add(from, mul(norm(dir), sky)), hit: false }; }
