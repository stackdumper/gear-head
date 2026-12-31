import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { Quat, V3 } from './math.ts';
import { ROTS, add, axisOf, clamp, cross, dot, len, mul, norm, qinv, qmul, qrot, signOf, sub } from './math.ts';
import type { Part } from './build.ts';
import { bladesOf, cells, defOf, dirOf, discRadius } from './build.ts';
import type { WormLock } from './angled.ts';
import { wormLocks } from './angled.ts';
import type { Machine } from './drivetrain.ts';
import { Drive } from './drivetrain.ts';
import { GEARS, HINGE_LIMIT, SERVO_ANGLES, SLIDE_LEAD, SLIDE_TRAVEL } from './parts.ts';
import { SHOCK_DAMP, SHOCK_EASY, SHOCK_PUSH, SHOCK_SLACK, shockSag, shockTravel } from './shock.ts';
import { steeringSense } from './steering.ts';
import { turning } from './direction.ts';
import { Spd } from './solver.ts';
import { GRIP, HUB, PLAIN, ROLLING, STEER_GRIP, bite, braking, bumpStop, give } from './tyre.ts';
import type { Pose } from './cargo.ts';
import { Grip, STRENGTH, reel, turnBetween } from './cargo.ts';
import { ARCH } from './course.ts';
import type { Prop } from './world.ts';
import { CELLS, HEIGHTS, LANTERNS, PROPS, SIZE, TREES } from './world.ts';

/** Push of the air on one square stud at one stud per second, how far a curved wing is tipped into the wind, and how much a flap may tip. */
const AIR = 0.38, CURVE = 0.12, FLAP_MAX = 0.5, FLAP_BITE = 3;

type Rapier = typeof RAPIER_NS;
export const H = 1 / 120, GRAVITY = 20;
const ITER = 24, STEER_MAX = 0.6;
const WORLD = (1 << 16) | 0xffff, MACHINE = (2 << 16) | 0xffff, RAY = (2 << 16) | 1;
const ZERO: V3 = [0, 0, 0];
const SERVO_TORQUE = 1500, HOLD = 4200, COAST = 3, SERVO_SPEED = 2.6, MOST_EXACT = 180;

export interface Input { drive: number; steer: number; a: number; b: number; c: number; brake: boolean }
export const idle = (): Input => ({ drive: 0, steer: 0, a: 0, b: 0, c: 0, brake: false });
const pressed = (i: Input, ch: Part['channel']) => (ch === 'drive' || ch === 'steer' || ch === 'a' || ch === 'b' || ch === 'c' ? i[ch] : 0);

interface BodyState { v: V3; w: V3; im: number; I: number[]; com: V3; p: V3; q: Quat }
interface Row {
  a: number; la: V3; aa: V3; b: number; lb: V3; ab: V3;
  J: number[] | null; W: number[] | null; // drivetrain coefficients, and M^-1 of them
  ia: V3; ib: V3; k: number; bias: number; gamma: number; lo: number; hi: number; lam: number;
  normal?: Row; along?: Row; mu?: number;
  node: number; /** loads this worm holds, and the push each has on it */ holds?: [Row, number][];
}
export interface Wheel {
  part: Part; node: number; body: number; r: number; centre: V3; axis: V3; hub: Part | null; steerSign: number;
  load: number; stiff: number; damp: number; reach: number; lift: number; grounded: boolean; slip: number;
  /** swung round by a servo */
  steered: boolean;
  /** carried by a homemade arm rather than the frame or a hub */
  arm: boolean; spot: V3 | null;
  /** weight on it a moment ago */ press: number;
}
export interface Engine { part: Part; node: number; sign: number; side: number; speed: number; load: number }
/** One stud of wing or flap. */
interface Strip { body: number; at: V3; up: V3; chord: V3; area: number; drag: number; flap: Flap | null }
/** How much each flap helps to pitch, bank and turn, from where it sits; `tip` is its angle now. */
export interface Flap { part: Part; pitch: number; bank: number; turn: number; tip: number }
interface JointState { j: Machine['joints'][number]; anchor: V3; axis: V3; value: number; offset: number; /** servos: which way answers the key, how far, and where it is heading */ sign: number; most: number; goal: number;
  /** what the joint carries now: the push and the twist on the piece at its yellow face, in world directions */ force: V3; twist: V3 }
/** `value` is its length now; it was built at `length`. */
export interface ShockState { s: Machine['shocks'][number]; la: V3; lb: V3; length: number; value: number; /** how hard it pushes its ends apart now */ force: number }

/** How much turning force a differential passes across by friction. Little enough that a wheel on ice still needs the lock. */
const DIFF_GRIP = 24;
export class Sim {
  R: Rapier; world: RAPIER_NS.World;
  props: { def: Prop; body: RAPIER_NS.RigidBody | null }[] = [];
  bodies: RAPIER_NS.RigidBody[] = [];
  m: Machine | null = null;
  drive: Drive | null = null;
  wheels: Wheel[] = []; engines: Engine[] = []; joints: JointState[] = []; shocks: ShockState[] = [];
  angle: number[] = [];
  steer = 0; gear = 1;
  prev: { p: V3; q: Quat }[] = [];
  grip: Grip;
  /** How far the picture is between the last two steps; only used for drawing. */
  alpha = 1;
  flaps: Flap[] = [];
  /** How hard each body was hit in the last step: mass times the sudden change of speed, over the time of the step. */
  struck: number[] = [];
  private strips: Strip[] = [];
  private rise = 0;
  private worms: WormLock[] = [];
  private propPrev: (Pose | null)[] = [];
  /** Seconds left for a machine that was just put down to find its height. */
  private fresh = 0;
  /** Seconds it has been standing without being asked to do anything. */
  private still = 0;
  private gripped: [Wheel, Row, Row, Row][] = [];
  private fans: { part: Part; node: number; body: number; at: V3; axis: V3 }[] = [];
  private balloons: { body: number; at: V3; lift: number }[] = [];

  constructor(R: Rapier) {
    this.R = R;
    this.world = new R.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = H;
    this.world.numSolverIterations = 8;
    this.world.createCollider(R.ColliderDesc.heightfield(CELLS, CELLS, HEIGHTS, { x: SIZE, y: 1, z: SIZE }).setFriction(0.8).setCollisionGroups(WORLD));
    for (const t of TREES) this.world.createCollider(R.ColliderDesc.cylinder(3, 0.45 * t.s).setTranslation(t.x, t.y + 2, t.z).setCollisionGroups(WORLD));
    for (const l of LANTERNS) this.world.createCollider(R.ColliderDesc.cylinder(1.6, 0.16).setTranslation(l[0], l[1] + 1.4, l[2]).setCollisionGroups(WORLD));
    for (const a of ARCH) this.world.createCollider(R.ColliderDesc.cylinder(3, 0.25).setTranslation(a[0], a[1] + 2.8, a[2]).setCollisionGroups(WORLD));
    for (const def of PROPS) {
      const c = def.shape === 'box' ? R.ColliderDesc.cuboid(...def.size) : def.shape === 'ball' ? R.ColliderDesc.ball(def.size[0]) : R.ColliderDesc.cylinder(def.size[1], def.size[0]);
      c.setFriction(0.6).setCollisionGroups(WORLD).setRestitution(def.kind === 'ball' ? 0.5 : 0);
      const q = propQuat(def), rot = { x: q[0], y: q[1], z: q[2], w: q[3] };
      if (def.mass) {
        const b = this.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(...def.pos).setRotation(rot).setAngularDamping(def.kind === 'ball' ? 1.2 : 0.4).setLinearDamping(0.1).setSleeping(true));
        this.world.createCollider(c.setMass(def.mass), b); this.props.push({ def, body: b });
      } else { this.world.createCollider(c.setTranslation(...def.pos).setRotation(rot)); this.props.push({ def, body: null }); }
    }
    this.world.step();
    this.grip = new Grip(R, this.world, this.props);
  }
  free() { this.world.free(); }

  spawn(m: Machine, at: V3, yaw = 0) {
    const { R, world } = this;
    this.grip.clear();
    for (const b of this.bodies) world.removeRigidBody(b);
    this.m = m; this.wheels = []; this.engines = []; this.joints = []; this.shocks = []; this.gripped = []; this.fresh = 1.2; this.fans = []; this.balloons = []; this.strips = []; this.flaps = []; this.rise = 0;
    this.steer = 0; this.gear = 1; this.still = 0;
    const drive = this.drive = new Drive(m);
    this.angle = m.nodes.map(() => 0);
    this.worms = wormLocks(m);
    const rot = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
    const floaty = m.parts.some(p => defOf(p).lift);
    this.bodies = m.bodies.map(parts => {
      const b = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(...at).setRotation(rot).setCanSleep(false)
        .setLinearDamping(floaty ? 0.25 : 0.03).setAngularDamping(floaty ? 0.9 : 0.15).setAdditionalSolverIterations(4));
      for (const p of parts) this.collide(p, b, m);
      b.recomputeMassPropertiesFromColliders();
      return b;
    });

    // Machines linked by turntables share the weight between all their wheels.
    const group = m.bodies.map((_, i) => i);
    for (const j of m.joints) { const a = group[j.a], b = group[j.b]; group.forEach((g, i) => { if (g === b) group[i] = a; }); }
    for (const s of m.shocks) { const a = group[s.a], b = group[s.b]; group.forEach((g, i) => { if (g === b) group[i] = a; }); }
    const mass = (g: number) => this.bodies.reduce((s, b, i) => s + (group[i] === g ? b.mass() : 0), 0);
    const list = m.parts.filter(p => defOf(p).wheel && !m.nodes[m.shaft(p.uid, 0)].loose);
    const plain = list.filter(p => !m.hubOf.get(p.uid) || m.hubOf.get(p.uid)!.id !== 'steer');
    const fwd = this.forward();
    const along = (v: V3) => dot(v, fwd);
    const exact = m.shocks.length > 0 || m.joints.some(j => j.kind === 'hinge' || j.kind === 'servo');
    const sense = steeringSense(m, fwd), swung = new Set([...sense.values()].flatMap(s => [...s.wheels]));
    const mid = !plain.length ? along(this.centre()) : plain.reduce((s, p) => s + along(p.pos), 0) / plain.length;
    for (const p of list) {
      const body = m.bodyOf.get(p.uid)!, hub = m.hubOf.get(p.uid) ?? null, soft = !!hub;
      const share = mass(group[body]) / list.filter(q => group[m.bodyOf.get(q.uid)!] === group[body]).length;
      const s = soft ? HUB : PLAIN, f = 2 * Math.PI * s.bounce;
      const a: V3 = [0, 0, 0]; a[axisOf(dirOf(p))] = 1;
      this.wheels.push({ part: p, node: m.shaft(p.uid, 0), body, r: defOf(p).wheel!.r, centre: local(p.pos), axis: a, hub,
        steerSign: hub?.id === 'steer' ? (along(hub.pos) >= mid - 0.01 ? 1 : -1) : 0,
        load: share * GRAVITY, stiff: share * f * f, damp: 2 * s.damp * share * f, reach: s.reach, lift: 0, grounded: false, slip: 0, steered: swung.has(p.uid), arm: exact && body !== m.main && !hub, spot: null, press: share * GRAVITY });
    }
    for (const p of m.parts) {
      const def = defOf(p);
      if (def.prop && !m.nodes[m.shaft(p.uid, 0)].loose) { const a: V3 = [0, 0, 0]; a[axisOf(dirOf(p))] = 1; this.fans.push({ part: p, node: m.shaft(p.uid, 0), body: m.bodyOf.get(p.uid)!, at: local(p.pos), axis: a }); }
      if (def.lift) this.balloons.push({ body: m.bodyOf.get(p.uid)!, at: add(local(p.pos), [0, 2.6, 0]), lift: def.lift });
    }
    this.rig();
    for (const { sure: _, ...t } of turning(m, drive, fwd, this.centre(), sense)) this.engines.push({ ...t, speed: 0, load: 0 });
    const v = (a: V3) => ({ x: a[0], y: a[1], z: a[2] });
    for (const j of m.joints) {
      const reach = j.kind === 'hinge' ? 0 : defOf(j.part).cells.length - 0.5, anchor = add(local(j.part.pos), mul(j.dir, reach));
      const axis = j.about;
      const d = j.kind !== 'slide' ? R.JointData.revolute(v(anchor), v(anchor), v(axis)) : R.JointData.prismatic(v(anchor), v(anchor), v(axis));
      world.createImpulseJoint(d, this.bodies[j.a], this.bodies[j.b], true).setContactsEnabled(false);
      this.joints.push({ j, anchor, axis: j.kind !== 'slide' ? axis : j.dir, value: 0, offset: 0,
        sign: (sense.get(j.part.uid)?.sign ?? 1) * (j.part.spin === 'ccw' ? -1 : 1), most: (SERVO_ANGLES[j.part.tune ?? 0] * Math.PI) / 180, goal: 0, force: ZERO, twist: ZERO });
    }
    for (const s of m.shocks) { const la = local(s.part.pos), length = len(s.part.to!); this.shocks.push({ s, la, lb: add(la, s.part.to!), length, value: length, force: 0 }); }
    this.grip.fit(m, this.bodies);
    this.snapshot();
  }
  /** Put the machine down somewhere else, together with whatever it is holding. */
  respawn(at: V3, yaw = 0) {
    const load = this.grip.pack(), clutches = this.drive!.clutches; this.spawn(this.m!, at, yaw); this.grip.unpack(load);
    if (clutches.size) { this.drive!.clutches = clutches; this.drive!.rebuild(); }
    this.snapshot();
  }
  /** Put a loose prop somewhere, letting go of it first. */
  moveProp(i: number, at: V3, yaw = 0) {
    const b = this.props[i].body!, o = { x: 0, y: 0, z: 0 };
    this.grip.release(i); b.setTranslation({ x: at[0], y: at[1], z: at[2] }, true); b.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    b.setLinvel(o, true); b.setAngvel(o, true); this.propPrev[i] = null;
  }
  /** Where to draw a prop. */
  propPose(i: number): Pose {
    const b = pose(this.props[i].body!), a = this.propPrev[i]; if (!a) return b;
    const t = this.alpha, s = a.q[0] * b.q[0] + a.q[1] * b.q[1] + a.q[2] * b.q[2] + a.q[3] * b.q[3] < 0 ? -1 : 1, q = a.q.map((x, k) => x * (1 - t) + b.q[k] * s * t), l = Math.hypot(...q);
    return { p: add(a.p, mul(sub(b.p, a.p), t)), q: q.map(x => x / l) as Quat };
  }

  /** The direction the driver faces; +X when nobody is driving. */
  forward(): V3 { const s = this.m?.parts.find(p => p.id === 'seat'); return s ? dirOf(s) : [1, 0, 0]; }
  /** Find every wing and flap, and what each flap is good for: tail, wingtip and fin all sort themselves out. */
  private rig() {
    const m = this.m!, com = this.centre(), fwd = this.forward(), side = cross(fwd, [0, 1, 0]);
    for (const p of m.parts) {
      const air = defOf(p).air; if (!air) continue;
      const up = ROTS[p.rot][1], chord = ROTS[p.rot][2], mid = add(local(p.pos), mul(dirOf(p), (p.n - 1) / 2));
      let flap: Flap | null = null;
      if (air.steers) {
        const t = Math.abs(dot(chord, fwd)) > 0.5 ? cross(sub(mid, com), up) : ZERO;
        this.flaps.push(flap = { part: p, pitch: dot(t, side), bank: -dot(t, fwd), turn: t[1], tip: 0 });
      }
      for (let i = 0; i < p.n; i++) this.strips.push({ body: m.bodyOf.get(p.uid)!, at: add(local(p.pos), mul(dirOf(p), i)), up, chord, area: air.chord * (flap ? FLAP_BITE : 1), drag: flap ? 0.007 : 0.004, flap });
    }
    for (const k of ['pitch', 'bank', 'turn'] as const) { const most = Math.max(1, ...this.flaps.map(f => Math.abs(f[k]))); for (const f of this.flaps) f[k] /= most; }
  }
  /** Tip the flaps towards what the driver asks for, and back to level flight when nothing is asked. */
  private trim(s: BodyState, input: Input) {
    const f = qrot(s.q, this.forward()), up = qrot(s.q, [0, 1, 0]), side = cross(f, up), v = Math.max(8, dot(s.v, f));
    const bank = Math.atan2(side[1], up[1]), climb = Math.asin(clamp(f[1], -1, 1));
    // Hands off: lift the nose while rolling, so a running start becomes a take-off, then ease into level flight. Slow machines dip to keep their speed.
    const rolling = this.wheels.some(w => w.grounded); this.rise = rolling ? 0.17 : Math.max(0, this.rise - 0.02 * H);
    const aim = input.a ? input.a * 0.42 : this.rise - (rolling ? 0 : clamp(s.v[1] / v - this.rise, 0, 0.2)), dip = rolling ? 0 : clamp((16 - v) * 0.06, 0, 0.26);
    const pitch = 2.4 * (aim + Math.abs(input.steer) * 0.22 - dip - climb) - 0.6 * dot(s.w, side);
    const roll = 1.3 * (input.steer * 1.05 - bank) + 0.35 * dot(s.w, f);
    const turn = 0.5 * input.steer + 0.5 * (clamp(GRAVITY * Math.tan(clamp(bank, -1, 1)) / v, -1, 1) - dot(s.w, up));
    for (const p of this.flaps) p.tip += clamp(clamp(p.pitch * pitch + p.bank * roll + p.turn * turn, -FLAP_MAX, FLAP_MAX) - p.tip, -5 * H, 5 * H);
  }
  /** Near the edge of the meadow, whatever flies turns round for home by itself. */
  homeward(input: Input): Input {
    if (!this.flaps.length && !this.balloons.length || this.wheels.some(w => w.grounded)) return input;
    const { p, q } = this.pose(this.m!.main), f = qrot(q, this.forward()), out = Math.hypot(p[0], p[2]), v = this.bodies[this.m!.main].linvel();
    // Look a second ahead, so fast machines start their turn sooner.
    const floats = !this.flaps.length; // an airship cannot bank: it eases off and turns on the spot, so it starts sooner
    if (Math.hypot(p[0] + v.x, p[2] + v.z) < (floats ? 104 : 118) || f[0] * p[0] + f[2] * p[2] < -0.4 * out) return input;
    return { ...input, steer: f[0] * p[2] - f[2] * p[0] > 0 ? 1 : -1, ...(floats ? { drive: 0 } : {}) };
  }
  private centre(): V3 { const c = this.bodies[this.m!.main].localCom(); return [c.x, c.y, c.z]; }

  private collide(p: Part, b: RAPIER_NS.RigidBody, m: Machine) {
    const { R, world } = this, def = defOf(p), a = axisOf(dirOf(p));
    if (def.layer === 'link') return; // chains are only drawn; the drivetrain does their work
    const put = (c: RAPIER_NS.ColliderDesc, at: V3, mass: number) =>
      world.createCollider(c.setTranslation(...at).setMass(mass).setFriction(0.45).setCollisionGroups(MACHINE), b);
    if (def.layer === 'spin') {
      const loose = m.nodes[m.shaft(p.uid, 0)].loose, r = discRadius(def);
      const rr = def.wheel && !loose ? Math.max(0.35, r - (m.hubOf.has(p.uid) ? HUB : PLAIN).reach) : loose ? r - 0.05 : r * 0.75;
      const q = a === 1 ? [0, 0, 0, 1] : a === 0 ? [0, 0, Math.SQRT1_2, Math.SQRT1_2] : [Math.SQRT1_2, 0, 0, Math.SQRT1_2];
      const c = R.ColliderDesc.cylinder((def.wheel?.w ?? 0.6) / 2, rr).setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] });
      put(c, local(p.pos), def.mass).setFriction(loose ? 0.8 : 0.1);
      return;
    }
    const cs = cells(p), lo: V3 = [...cs[0]], hi: V3 = [...cs[0]];
    for (const c of cs) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], c[i]); hi[i] = Math.max(hi[i], c[i]); }
    const half = [0, 1, 2].map(i => (hi[i] - lo[i] + 0.92) / 2) as V3;
    const mid = [0, 1, 2].map(i => (hi[i] + lo[i]) / 2) as V3;
    if (def.layer === 'axle') for (let i = 0; i < 3; i++) if (i !== a) half[i] = 0.18;
    const c = put(R.ColliderDesc.cuboid(...half), local(mid), def.mass * (def.stretch ? p.n : 1));
    if (def.bends || m.floats.some(f => f.parts.includes(p))) c.setCollisionGroups(0); // they move on their own, so they only add weight here
  }

  snapshot() { this.prev = this.bodies.map(b => pose(b)); this.propPrev = this.props.map(p => (p.body ? pose(p.body) : null)); }
  pose(i: number) { return pose(this.bodies[i]); }

  shift(d: number) {
    if (!this.drive?.gears.size) return false;
    const g = clamp(this.gear + d, 0, GEARS.length - 1);
    if (g === this.gear) return false;
    this.gear = g;
    for (const k of this.drive.gears.keys()) this.drive.gears.set(k, g);
    this.drive.rebuild();
    return true;
  }

  /** Joins or opens every clutch on this key. Returns them, or an empty list if there are none. */
  toggleClutch(channel: Part['channel']): Part[] {
    const D = this.drive, list = this.m?.parts.filter(p => defOf(p).clutch && p.channel === channel) ?? [];
    if (!D || !list.length) return [];
    for (const p of list) D.clutches.set(p.uid, !D.clutches.get(p.uid));
    D.rebuild();
    return list;
  }
  step(input: Input) {
    const m = this.m, D = this.drive;
    if (!m || !D) { this.world.step(); return; }
    this.snapshot();
    // Whatever the magnets hold is solved as part of the machine, so the tyres feel its weight.
    const holds = this.grip.holds, all = [...this.bodies, ...holds.map(h => h.body)];
    const S: BodyState[] = all.map((b, i) => {
      const at = this.prev[i] ?? pose(b);
      const lv = b.linvel(), av = b.angvel(), c = b.worldCom(), e = b.effectiveWorldInvInertia().elements;
      return { v: [lv.x, lv.y - GRAVITY * H, lv.z], w: [av.x, av.y, av.z], im: 1 / b.mass(), I: [e[0], e[1], e[2], e[1], e[3], e[4], e[2], e[4], e[5]], com: [c.x, c.y, c.z], p: at.p, q: at.q };
    });
    const turn = (s: BodyState, v: V3): V3 => [s.I[0] * v[0] + s.I[1] * v[1] + s.I[2] * v[2], s.I[3] * v[0] + s.I[4] * v[1] + s.I[5] * v[2], s.I[6] * v[0] + s.I[7] * v[1] + s.I[8] * v[2]];
    const push = (s: BodyState, at: V3, j: V3) => { s.v = add(s.v, mul(j, s.im)); s.w = add(s.w, turn(s, cross(sub(at, s.com), j))); };
    const world = (s: BodyState, l: V3) => add(s.p, qrot(s.q, l));
    const rows: Row[] = [];
    const row = (a: number, la: V3, aa: V3, b: number, lb: V3, ab: V3, node: number, coef: number, o: Partial<Row>): Row => {
      const J = node >= 0 && coef ? D.N[node].map(x => x * coef) : null, W = J ? D.respond(node).map(x => x * coef) : null;
      const ia = a >= 0 ? turn(S[a], aa) : ZERO, ib = b >= 0 ? turn(S[b], ab) : ZERO;
      let k = o.gamma ?? 0;
      if (a >= 0) k += S[a].im * dot(la, la) + dot(aa, ia);
      if (b >= 0) k += S[b].im * dot(lb, lb) + dot(ab, ib);
      if (J) for (let i = 0; i < J.length; i++) k += J[i] * W![i];
      const r: Row = { a, la, aa, b, lb, ab, J, W, node, ia, ib, k: k > 1e-9 ? 1 / k : 0, bias: 0, gamma: 0, lo: -Infinity, hi: Infinity, lam: 0, ...o };
      rows.push(r); return r;
    };
    const shaft = (node: number, o: Partial<Row>) => row(-1, ZERO, ZERO, -1, ZERO, ZERO, node, 1, o);
    const speed = D.speeds();

    // ---- engines ---------------------------------------------------------------------------
    const petrol = this.engines.some(e => e.part.channel === 'drive' && !defOf(e.part).engine!.reversible);
    const engineRows: [Engine, Row, number][] = [];
    for (const e of this.engines) {
      const s = defOf(e.part).engine!, ch = e.part.channel;
      let u = ch === 'on' ? 1 : ch === 'drive' ? clamp(input.drive + e.side * input.steer * 0.8, -1, 1) : pressed(input, ch);
      if (!s.reversible) u = Math.max(0, u);
      e.load = Math.abs(u);
      const dir = e.sign * Math.sign(u);
      // An electric motor holds still when idle, but once it is turning it lets the machine roll on.
      const rest = s.reversible && ch === 'drive' ? COAST + (s.hold - COAST) / (1 + (speed[e.node] / 2) ** 4) : s.hold;
      if (!u) { engineRows.push([e, shaft(e.node, { lo: -rest * H, hi: rest * H }), 0]); continue; }
      // Torque fades to nothing at top speed; that slope is what makes this stable at any gearing.
      const slope = s.torque / (s.speed * (s.reversible ? 1 : 0.35));
      const lim = s.torque * (s.reversible ? 1 : u) * H, back = (s.reversible ? s.torque : s.hold) * H;
      engineRows.push([e, shaft(e.node, { gamma: 1 / (H * slope), bias: -dir * s.speed * (s.reversible ? Math.abs(u) : 1), lo: dir > 0 ? -back : -lim, hi: dir > 0 ? lim : back }), dir]);
    }
    const rub = m.nodes.map(() => 0.35); // friction on every shaft: its bearings, and further down also brakes and rolling tyres
    for (const p of m.parts) if (p.id === 'worm') shaft(m.shaft(p.uid, 0), { lo: -4 * H, hi: 4 * H });
    // Friction inside a differential passes a little of the turning force to the other side, so one wheel in the air does not take all of it.
    for (const p of m.parts) if (p.id === 'diff') {
      const [l, r] = [1, 2].map(k => m.shaft(p.uid, k)), Wl = D.respond(l), Wr = D.respond(r), J = D.N[l].map((x, i) => x - D.N[r][i]), W = Wl.map((x, i) => x - Wr[i]), k = J.reduce((n, x, i) => n + x * W[i], 0);
      if (k > 1e-9) shaft(l, { J, W, k: 1 / k, lo: -DIFF_GRIP * H, hi: DIFF_GRIP * H });
    }

    // ---- air ---------------------------------------------------------------------------------
    for (const f of this.fans) {
      const w = speed[f.node], s = S[f.body], { push: thrust = 0.4, load = 0.36, screw = 2.2 } = defOf(f.part).prop!;
      // The faster it already moves through the air, the less it has to push against.
      const at = world(s, f.at), ax = qrot(s.q, f.axis), k = thrust * Math.abs(w) * H, r = sub(at, s.com), t = cross(r, ax);
      const along = dot(add(s.v, cross(s.w, r)), ax), most = 1 + (k / screw) * (s.im + dot(t, turn(s, t)));
      push(s, at, mul(ax, (k * (w * bladesOf(f.part) - along / screw)) / most));
      // The air holds the blades back, and through shaft and engine that twists the machine the other way.
      const by = m.drivenFrom.get(f.node) ?? f.body;
      row(-1, ZERO, ZERO, by, ZERO, qrot(S[by].q, f.axis), f.node, 1, { gamma: 1 / (H * (0.05 + load * Math.abs(w))) });
    }
    if (this.flaps.length) this.trim(S[m.main], input);
    const nose = this.forward();
    for (const f of this.strips) {
      // A flat plate only ever slows the air that crosses it. A curved wing acts like a plate tipped a little into the wind, whichever way that blows.
      const s = S[f.body], at = world(s, f.at), v = add(s.v, cross(s.w, sub(at, s.com))), up = qrot(s.q, f.up), ch = qrot(s.q, f.chord), vc = dot(v, ch);
      const tip = f.flap ? f.flap.tip * dot(f.chord, nose) : CURVE * clamp(vc, -1, 1), n = norm(sub(up, mul(ch, Math.tan(tip)))), vn = dot(v, n), k = AIR * f.area * Math.hypot(vc, dot(v, up)) * H;
      push(s, at, mul(add(mul(n, -vn), mul(ch, -f.drag * vc)), k / (1 + k * s.im)));
    }
    for (const b of this.balloons) { const s = S[b.body], at = world(s, b.at); push(s, at, [0, b.lift * clamp(1.15 - at[1] / 90, 0, 1) * H, 0]);
      // Air holds a balloon back as it rises or sinks, so a loose one drifts up instead of shooting off.
      s.v = [s.v[0], s.v[1] / (1 + 1.2 * Math.abs(s.v[1]) * H * s.im), s.v[2]]; }

    // Machines with hinges, servos or shocks solve all their joints exactly; see solver.ts.
    const rigid: Row[] = [], exact = this.shocks.length > 0 || this.joints.some(j => j.j.kind === 'hinge' || j.j.kind === 'servo');
    const firm = (_: Row) => { if (exact && rigid.length < MOST_EXACT) rigid.push(rows.pop()!); };

    // ---- turntables and actuators --------------------------------------------------------------
    const felt: [JointState, Row[], Row[]][] = [];
    for (const js of this.joints) {
      const pushes: Row[] = [], twists: Row[] = []; felt.push([js, pushes, twists]);
      const { j } = js, A = S[j.a], B = S[j.b], at = world(A, js.anchor), ax = qrot(A.q, js.axis);
      const ra = sub(at, A.com), rb = sub(world(B, js.anchor), B.com), t1 = norm(cross(ax, Math.abs(ax[1]) < 0.8 ? [0, 1, 0] : [1, 0, 0])), t2 = cross(ax, t1);
      const point = (d: V3, o: Partial<Row> = {}, node = -1, c = 0) => { pushes.push(row(j.a, mul(d, -1), mul(cross(ra, d), -1), j.b, d, cross(rb, d), node, c, o)); return pushes.at(-1)!; };
      const twist = (d: V3, o: Partial<Row> = {}, node = -1, c = 0) => { twists.push(row(j.a, ZERO, mul(d, -1), j.b, ZERO, d, node, c, o)); return twists.at(-1)!; };
      firm(point(t1)); firm(point(t2)); firm(twist(t1)); firm(twist(t2));
      if (j.kind === 'hinge') {
        firm(point(ax));
        twist(ax, { gamma: 1 / (H * 0.6) }); // a little friction, so things do not swing for ever
        const over = Math.abs(js.value) - HINGE_LIMIT;
        if (over > -0.1) twist(mul(ax, -Math.sign(js.value)), { bias: over < 0 ? -over / H : -over / H * 0.2, lo: 0 });
      } else if (j.kind === 'servo') {
        firm(point(ax));
        const ch = j.part.channel, held = pressed(input, ch);
        const v = S[m.main].v, ease = ch === 'steer' ? 1 / (1 + len([v[0], 0, v[2]]) * 0.022) : 1; // gentler at speed, like the steering hub
        const move = clamp(held * js.sign * js.most * ease - js.goal, -SERVO_SPEED * H, SERVO_SPEED * H); js.goal += move;
        twist(ax, { bias: clamp((js.value - js.goal) * 24, -6, 6) - move / H, lo: -SERVO_TORQUE * H, hi: SERVO_TORQUE * H });
      } else if (j.kind === 'turn') {
        firm(point(ax));
        const goal = this.angle[j.node] - js.offset, err = js.value - goal;
        if (Math.abs(err) > 0.5) js.offset += Math.sign(-err) * (Math.abs(err) - 0.5); // clutch slips rather than breaks
        twist(ax, { bias: clamp(err, -0.5, 0.5) * 12, lo: -HOLD * H, hi: HOLD * H }, j.node, -1);
      } else {
        twist(ax);
        const lead = SLIDE_LEAD * signOf(j.dir), goal = this.angle[j.node] * lead - js.offset, err = js.value - goal;
        if (Math.abs(err) > 0.3) js.offset += Math.sign(-err) * (Math.abs(err) - 0.3);
        point(ax, { bias: clamp(err, -0.3, 0.3) * 12, lo: -HOLD * H, hi: HOLD * H }, j.node, -lead);
        if (js.value < 0.05) point(ax, { bias: js.value / H * 0.2, lo: 0 });
        if (js.value > SLIDE_TRAVEL - 0.05) point(ax, { bias: (js.value - SLIDE_TRAVEL) / H * 0.2, hi: 0 });
      }
    }

    // ---- shock absorbers -----------------------------------------------------------------------
    const springs: [ShockState, Row[]][] = [];
    for (const k of this.shocks) {
      const { s, length } = k, A = S[s.a], B = S[s.b], pa = world(A, k.la), pb = world(B, k.lb), d = norm(sub(pb, pa));
      const ra = sub(pa, A.com), rb = sub(pb, B.com), sag = shockSag(length), stiff = SHOCK_PUSH[s.part.tune ?? 0] / sag, now = len(sub(pb, pa)), damp = stiff * SHOCK_DAMP * (now < k.value ? SHOCK_EASY : 1);
      const press = (o: Partial<Row>) => row(s.a, mul(d, -1), mul(cross(ra, d), -1), s.b, d, cross(rb, d), -1, 0, o);
      k.value = now;
      const gamma = 1 / (H * (damp + H * stiff)), squeeze = length + sag - k.value;
      const spring = press({ gamma, bias: -squeeze * stiff * H * gamma }), all = [spring]; firm(spring); springs.push([k, all]);
      // Rubber stops at both ends of its travel.
      const far = squeeze - sag - shockTravel(length) + 0.25, g = 1 / (H * (damp * 2 + H * stiff * 10));
      if (far > 0) all.push(press({ gamma: g, bias: -far * stiff * 10 * H * g, lo: 0 }));
      const slack = sag + SHOCK_SLACK + length - k.value; if (slack < 0) all.push(press({ gamma: g, bias: -slack * stiff * 10 * H * g, hi: 0 }));
    }

    // ---- magnets -------------------------------------------------------------------------------
    holds.forEach((h, k) => {
      const a = h.mag.body, b = this.bodies.length + k, A = S[a], B = S[b], pb = world(B, h.at), err = sub(pb, world(A, h.mag.face));
      const ra = sub(pb, A.com), rb = sub(pb, B.com), wrong = h.rel ? turnBetween(qmul(A.q, h.rel), B.q) : null, mass = 1 / B.im;
      for (let i = 0; i < 3; i++) {
        const d: V3 = [0, 0, 0]; d[i] = 1;
        row(a, mul(d, -1), mul(cross(ra, d), -1), b, d, cross(rb, d), -1, 0, { bias: reel(err[i]), lo: !h.rel && i === 1 ? -3 * mass * GRAVITY * H : -STRENGTH * H, hi: STRENGTH * H });
        // A cable lifts but hardly pushes, or a low boom would press its load into the ground. Held firm it keeps its pose; dangling, the swing is only damped.
        row(a, ZERO, mul(d, -1), b, ZERO, d, -1, 0, wrong ? { bias: reel(wrong[i]), lo: -2 * STRENGTH * H, hi: 2 * STRENGTH * H } : { gamma: 1 / (H * 5 * mass) });
      }
    });

    // ---- tyres ---------------------------------------------------------------------------------
    const main = S[m.main], v0 = len([main.v[0], 0, main.v[2]]);
    this.steer += clamp(input.steer * STEER_MAX / (1 + v0 * 0.022) - this.steer, -2.6 * H, 2.6 * H);
    // A machine with an engine puts its brake on when it stands still. Wheels on sprung arms wait a moment, or the arms could not settle.
    this.still = !input.drive && !input.steer && len(main.v) < 0.8 ? this.still + H : 0;
    const own = this.engines.some(e => e.part.channel === 'drive'), parked = (w: Wheel) => own && (w.arm ? this.still > 0.6 : this.still > 0);
    this.fresh -= H;
    const mixed = this.wheels.some(w => w.steerSign || w.steered) && this.wheels.some(w => !w.steerSign && !w.steered);
    const weights: [Wheel, Row][] = [];
    const grips: [Wheel, Row, Row, Row][] = []; // only for machines with homemade joints
    const reactions: [RAPIER_NS.RigidBody, V3, Row[]][] = [];
    for (const w of this.wheels) {
      const s = S[w.body], up = qrot(s.q, [0, 1, 0]);
      let axis = qrot(s.q, w.axis), c = world(s, w.centre);
      if (w.steerSign) {
        const a = this.steer * w.steerSign, q: Quat = [up[0] * Math.sin(a / 2), up[1] * Math.sin(a / 2), up[2] * Math.sin(a / 2), Math.cos(a / 2)];
        const pivot = world(s, hubPivot(w.hub!));
        axis = qrot(q, axis); c = add(pivot, qrot(q, sub(c, pivot)));
      }
      const steers = !!w.steerSign || w.steered, held = input.brake ? braking(steers, input.steer, mixed) : parked(w) || (petrol && input.drive < 0) ? 0.85 : 0;
      { const t = ((held || (w.grounded ? ROLLING : 0)) * Math.max(w.press, held ? w.load * 0.5 : 0)) * w.r; rub[w.node] += t; }
      const hits = this.touch(c, axis, w);
      w.grounded = hits.length > 0; w.slip = 0;
      let lift = 0;
      for (const h of hits) {
        const p = add(c, mul(h.n, -(w.r - h.pen))), r = sub(p, s.com);
        const gamma = 1 / (H * (w.damp + H * w.stiff)), n = h.n;
        const nr = row(w.body, n, cross(r, n), -1, ZERO, ZERO, -1, 0, { gamma, bias: -(h.pen + bumpStop(h.pen, w.reach)) * w.stiff * H * gamma, lo: 0 }); weights.push([w, nr]);
        const roll = cross(n, axis), grip = len(roll);
        if (grip < 0.2) continue;
        const f = norm(roll), side = cross(f, n);
        // Driven through a universal joint, the wheel pushes back on the engine's side of the joint and not on the arm that carries it.
        const from = m.drivenFrom.get(w.node) ?? -1, other = from >= 0 ? qrot(S[from].q, w.axis) : ZERO, twist = from >= 0 ? mul(add(axis, other), (w.r * grip) / Math.max(0.5, 1 + dot(axis, other))) : ZERO;
        const v = add(s.v, cross(s.w, r)), roll1 = dot(f, v), along = Math.abs(roll1 + speed[w.node] * w.r * grip), across = Math.abs(dot(side, v)), peak = steers ? STEER_GRIP : GRIP, slip = Math.hypot(along, across);
        const soft = give(w.press, peak, along, across, Math.abs(roll1)), fresh = this.fresh > 0 ? 1 / (w.load * H) : 0;
        const fr = row(w.body, f, sub(cross(r, f), twist), from, ZERO, twist, w.node, w.r * grip, { gamma: from >= 0 && fresh ? fresh : soft.pull / H, normal: nr, mu: bite(GRIP, slip) });
        // Standing still, a wheel on an arm remembers its spot. The weight on a splayed arm would otherwise edge it outwards.
        if (!w.arm || Math.abs(roll1) > 0.15 || fresh || (w.spot && len(sub(p, w.spot)) > 0.06)) w.spot = null; else w.spot ??= p;
        const sr = row(w.body, side, cross(r, side), -1, ZERO, ZERO, -1, 0, { gamma: w.arm && fresh ? fresh : soft.side / H, bias: w.spot ? dot(side, sub(p, w.spot)) * 4 : 0, normal: nr, along: fr, mu: bite(peak, slip) });
        if (exact) grips.push([w, nr, fr, sr]);
        if (h.body) reactions.push([h.body, p, [nr, fr, sr]]);
        lift = Math.max(lift, h.pen * Math.max(0, dot(n, up)));
        w.slip = Math.max(w.slip, slip);
      }
      w.lift = w.hub ? w.lift + (Math.min(lift, w.reach) - w.lift) * 0.35 : 0;
    }

    rub.forEach((t, node) => shaft(node, { lo: -t * H, hi: t * H }));

    // A worm feels none of what its gear pushes with: rubbing in the thread takes exactly that much, and never more, so it cannot be driven back.
    for (const l of this.worms) {
      const load = rows.filter(r => r.J && l.beyond.has(r.node)), r = shaft(l.node, {});
      if (r.W) r.holds = load.map(o => [o, o.J!.reduce((s, x, i) => s + x * r.W![i], 0) * r.k]);
    }

    // ---- solve everything together ---------------------------------------------------------------
    const q = D.q, joined = rigid.length ? block(rigid, S) : null;
    const add1 = (r: Row, d: number) => {
      if (r.a >= 0) { const s = S[r.a]; s.v = add(s.v, mul(r.la, d * s.im)); s.w = add(s.w, mul(r.ia, d)); }
      if (r.b >= 0) { const s = S[r.b]; s.v = add(s.v, mul(r.lb, d * s.im)); s.w = add(s.w, mul(r.ib, d)); }
      if (r.W) for (let i = 0; i < q.length; i++) q[i] += r.W[i] * d;
    };
    // Start from how each tyre was gripping a moment ago. From nothing, arms splayed against the ground would keep creeping outwards.
    for (const [w, ...rs] of grips) {
      const old = this.gripped.find(g => g[0] === w && dot(g[1].la, rs[0].la) > 0.97);
      if (old) rs.forEach((r, i) => { r.lam = (old[i + 1] as Row).lam; add1(r, r.lam); });
    }
    this.gripped = grips;
    if (grips.length) joined?.();
    for (let it = 0; it < ITER; it++) { for (const r of rows) {
      let jv = r.bias + r.gamma * r.lam;
      if (r.a >= 0) jv += dot(r.la, S[r.a].v) + dot(r.aa, S[r.a].w);
      if (r.b >= 0) jv += dot(r.lb, S[r.b].v) + dot(r.ab, S[r.b].w);
      if (r.J) for (let i = 0; i < q.length; i++) jv += r.J[i] * q[i];
      if (r.normal) {
        let lim = r.mu! * r.normal.lam;
        if (r.along) lim *= Math.sqrt(Math.max(0.3, 1 - (r.along.lam / (lim || 1)) ** 2));
        r.lo = -lim; r.hi = lim;
      }
      if (r.holds) { const t = r.holds.reduce((s, [o, k]) => s + o.lam * k, 0); r.lo = Math.min(0, -t) - 4 * H; r.hi = Math.max(0, -t) + 4 * H; }
      const next = clamp(r.lam - jv * r.k, r.lo, r.hi), d = next - r.lam;
      r.lam = next;
      if (!d) continue;
      if (r.a >= 0) { const s = S[r.a]; s.v = add(s.v, mul(r.la, d * s.im)); s.w = add(s.w, mul(r.ia, d)); }
      if (r.b >= 0) { const s = S[r.b]; s.v = add(s.v, mul(r.lb, d * s.im)); s.w = add(s.w, mul(r.ib, d)); }
      if (r.W) for (let i = 0; i < q.length; i++) q[i] += r.W[i] * d;
    } joined?.(); }

    all.forEach((b, i) => {
      const { v, w } = S[i];
      b.setLinvel({ x: v[0], y: v[1] + GRAVITY * H, z: v[2] }, true); b.setAngvel({ x: w[0], y: w[1], z: w[2] }, true);
    });
    for (const [b, p, rs] of reactions) { const j = rs.reduce((t, r) => add(t, mul(r.la, -r.lam)), ZERO); b.applyImpulseAtPoint({ x: j[0], y: j[1], z: j[2] }, { x: p[0], y: p[1], z: p[2] }, true); }
    for (const w of this.wheels) { const n = weights.reduce((t, [k, r]) => (k === w ? t + r.lam / H : t), 0); w.press += (n - w.press) * 0.3; }
    const sum = (rs: Row[], part: 'lb' | 'ab') => rs.reduce((t, r) => add(t, mul(r[part], r.lam / H)), ZERO);
    for (const [j, pushes, twists] of felt) { j.force = sum(pushes, 'lb'); j.twist = sum(twists, 'ab'); }
    for (const [k, rs] of springs) k.force = rs.reduce((t, r) => t + r.lam / H, 0);
    const after = D.speeds();
    after.forEach((w, i) => { this.angle[i] += w * H; });
    for (const [e, , dir] of engineRows) e.speed = dir ? after[e.node] * dir : Math.abs(after[e.node]);
    this.world.step();
    this.struck = this.bodies.map((b, i) => { const v = b.linvel(), u = S[i].v; return Math.hypot(v.x - u[0], v.y - u[1], v.z - u[2]) * b.mass() / H; });
    this.grip.tick(H);

    for (const js of this.joints) {
      const A = this.pose(js.j.a), B = this.pose(js.j.b);
      if (js.j.kind !== 'slide') {
        const rel = qmul(qinv(A.q), B.q), a = 2 * Math.atan2(dot([rel[0], rel[1], rel[2]], js.axis), rel[3]);
        js.value += Math.atan2(Math.sin(a - js.value), Math.cos(a - js.value));
      } else js.value = dot(qrot(qinv(A.q), sub(add(B.p, qrot(B.q, js.anchor)), add(A.p, qrot(A.q, js.anchor)))), js.axis);
    }
  }

  /** Feel for the ground all round a tyre; returns up to two distinct contacts. */
  private touch(c: V3, axis: V3, w: Wheel) {
    const down: V3 = [0, -1, 0], flat = sub(down, mul(axis, dot(down, axis)));
    if (len(flat) < 0.25) return [];
    const d0 = norm(flat), d1 = cross(axis, d0), hits: { n: V3; pen: number; body: RAPIER_NS.RigidBody | null }[] = [];
    const cast = (d: V3) => {
      const h = this.world.castRayAndGetNormal(new this.R.Ray({ x: c[0], y: c[1], z: c[2] }, { x: d[0], y: d[1], z: d[2] }), w.r, true, undefined, RAY);
      if (!h || h.timeOfImpact < 1e-4) return null;
      const n: V3 = [h.normal.x, h.normal.y, h.normal.z], b = h.collider.parent();
      return { n, pen: w.r - h.timeOfImpact, body: b?.isDynamic() ? b : null };
    };
    for (let i = -5; i <= 5; i++) {
      const a = i * 0.37, h = cast(add(mul(d0, Math.cos(a)), mul(d1, Math.sin(a))));
      if (!h) continue;
      // Push back along the spoke, not the face normal, so tyres roll over edges.
      const spoke = add(mul(d0, -Math.cos(a)), mul(d1, -Math.sin(a)));
      if (dot(h.n, spoke) < 0.25) continue;
      const inPlane = sub(h.n, mul(axis, dot(h.n, axis))), square = len(inPlane) > 0.3 ? cast(mul(norm(inPlane), -1)) : null;
      const best = square && square.pen >= h.pen - 1e-3 ? { ...square, n: norm(inPlane) } : { ...h, n: spoke };
      hits.push(best);
    }
    hits.sort((a, b) => b.pen - a.pen);
    const out: typeof hits = [];
    for (const h of hits) if (out.length < 2 && out.every(o => dot(o.n, h.n) < 0.75)) out.push({ ...h, pen: Math.min(h.pen, w.reach) });
    return out;
  }
}

/** Prepares a set of two-way rows to be satisfied all together; call the result to do it. */
function block(rows: Row[], S: BodyState[]) {
  const n = rows.length, A = new Float64Array(n * n), b = new Float64Array(n);
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    const r = rows[i], s = rows[j]; let x = 0;
    if (r.a === s.a) x += S[r.a].im * dot(r.la, s.la) + dot(r.aa, s.ia);
    if (r.a === s.b) x += S[r.a].im * dot(r.la, s.lb) + dot(r.aa, s.ib);
    if (r.b === s.a) x += S[r.b].im * dot(r.lb, s.la) + dot(r.ab, s.ia);
    if (r.b === s.b) x += S[r.b].im * dot(r.lb, s.lb) + dot(r.ab, s.ib);
    A[i * n + j] = i === j ? x * 1.00001 + r.gamma + 1e-9 : x; // the trace of give lets closed loops, which hold themselves twice over, work too
  }
  const solver = new Spd(A, n);
  return () => {
    for (let i = 0; i < n; i++) { const r = rows[i]; b[i] = -(r.bias + r.gamma * r.lam + dot(r.la, S[r.a].v) + dot(r.aa, S[r.a].w) + dot(r.lb, S[r.b].v) + dot(r.ab, S[r.b].w)); }
    solver.solve(b);
    for (let i = 0; i < n; i++) {
      const r = rows[i], d = b[i], p = S[r.a], q = S[r.b]; r.lam += d;
      p.v = add(p.v, mul(r.la, d * p.im)); p.w = add(p.w, mul(r.ia, d)); q.v = add(q.v, mul(r.lb, d * q.im)); q.w = add(q.w, mul(r.ib, d));
    }
  };
}

export const local = (p: V3): V3 => [p[0], p[1] + 0.5, p[2]];
export const hubPivot = (h: Part): V3 => add(local(h.pos), mul(ROTS[h.rot][0], 0.4));
export function propQuat(p: Prop): Quat {
  const y = p.yaw ?? 0, z = p.pitch ?? 0;
  return qmul([0, Math.sin(y / 2), 0, Math.cos(y / 2)], [0, 0, Math.sin(z / 2), Math.cos(z / 2)]);
}
function pose(b: RAPIER_NS.RigidBody): { p: V3; q: Quat } { const t = b.translation(), r = b.rotation(); return { p: [t.x, t.y, t.z], q: [r.x, r.y, r.z, r.w] }; }
