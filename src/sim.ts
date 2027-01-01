import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { Quat, V3 } from './math.ts';
import { ROTS, add, axisOf, clamp, cross, dot, len, mul, norm, qinv, qmul, qrot, signOf, sub } from './math.ts';
import type { Part } from './build.ts';
import { bladesOf, cells, defOf, dirOf, discRadius, halfStuds, midOf } from './build.ts';
import { bulk, solidsOf } from './body.ts';
import type { WormLock } from './angled.ts';
import { wormLocks } from './angled.ts';
import type { Machine } from './drivetrain.ts';
import { Drive } from './drivetrain.ts';
import { HINGE_LIMIT, SERVO_ANGLES, SLIDE_LEAD, SLIDE_TRAVEL, isDiff } from './parts.ts';
import { SHOCK_DAMP, SHOCK_EASY, SHOCK_PUSH, SHOCK_SLACK, shockSag, shockTravel } from './shock.ts';
import { steeringSense } from './steering.ts';
import { turning } from './direction.ts';
import { Turned } from './flow.ts';
import { Freewheels, RUB } from './freewheel.ts';
import { Shifter } from './gearbox.ts';
import { alive, feed, wanted } from './battery.ts';
import type { Flap, Panel, Strip } from './air.ts';
import { BITE, THICK, foil, lifting, panels, propeller, strips, thinned, washes } from './air.ts';
import { airAt, breathOf, fall, floatAt, gasping, gripOf } from './thinair.ts';
import { rated, reach, steerLimit, steerPace } from './power.ts';
import { Spd } from './solver.ts';
import { Treads } from './treads.ts';
import { GRIP, ROLLING, STEER_GRIP, bite, braking, bumpStop, give, springOf } from './tyre.ts';
import type { Tyre } from './tyres.ts';
import { TYRES, surfaceOf } from './tyres.ts';
import { groundSeen } from './dirt.ts';
import { crag } from './ridge.ts';
import { lockOf, roomOf } from './wheelroom.ts';
import type { Pose } from './cargo.ts';
import type { Hold } from './cargo.ts';
import { Grip, STRENGTH, reel, turnBetween } from './cargo.ts';
import { ARCH } from './course.ts';
import type { Prop } from './world.ts';
import { CELLS, HEIGHTS, LANTERNS, PROPS, SIZE, TREES, frame, treeSize } from './world.ts';
import { Roam } from './roam.ts';
import { Wade, soil } from './footing.ts';
import type { Sunk } from './mire.ts';
import { Mire } from './mire.ts';
import { Guns, slides } from './guns.ts';
import { carries, deep, isRing } from './faces.ts';
import type { Helm } from './helm.ts';
import { fitHelms, helmRow } from './helm.ts';
import { Racks, glides } from './racks.ts';
import { crest } from './land.ts';
import { Range } from './range.ts';
import { RidgeWorks } from './ridgeworks.ts';
import { Releases } from './release.ts';
import { Rockets } from './rockets.ts';
import { follow } from './follow.ts';
import { Works, corners } from './works.ts';
import { Breaks, plainStand, treeStand } from './breaks.ts';
import { Aim } from './aim.ts';
import { Copter } from './copter.ts';
import type { Sticks } from './freestyle.ts';
import { PropWash } from './propwash.ts';

/** For what `soil` says elsewhere, while a wheel is in mud: that is worked out in mire.ts. */
const SUNK = { hold: 0.6, drag: 1.5 };
/** How far a flap may tip. */
const FLAP_MAX = 0.45;

type Rapier = typeof RAPIER_NS;
export const H = 1 / 120, GRAVITY = 20;
const ITER = 24, STEER_MAX = 0.6;
const WORLD = (1 << 16) | 0xffff, MACHINE = (2 << 16) | 0xffff, RAY = (2 << 16) | 1;
/** Parts of a machine that nobody drives: like the player's own, but tyres roll over them and shells meet them at once, as with anything else in the world. */
const GUEST = (3 << 16) | 0xffff;
const ZERO: V3 = [0, 0, 0], AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as V3[];
const SERVO_TORQUE = 1500, HOLD = 4200, RING_HOLD = 60000, RING_RUB = 30, COAST = 3, SERVO_SPEED = 2.6, MOST_EXACT = 180;

export interface Input { drive: number; steer: number; a: number; b: number; c: number; brake: boolean; /** sideways, for what flies with a Flight controller */ side?: number; /** and how it is flown by hand, when it is */ sticks?: Sticks }
export const idle = (): Input => ({ drive: 0, steer: 0, a: 0, b: 0, c: 0, brake: false });
const pressed = (i: Input, ch: Part['channel']) => (ch === 'drive' || ch === 'steer' || ch === 'a' || ch === 'b' || ch === 'c' ? i[ch] : 0);

interface BodyState { v: V3; /** how thick the air is round it, and what wings and blades find to hold on to */ air: number; bite: number; w: V3; im: number; I: number[]; com: V3; p: V3; q: Quat }
interface Row {
  a: number; la: V3; aa: V3; b: number; lb: V3; ab: V3;
  J: number[] | null; W: number[] | null; // drivetrain coefficients, and M^-1 of them
  ia: V3; ib: V3; k: number; bias: number; gamma: number; lo: number; hi: number; lam: number;
  normal?: Row; along?: Row; mu?: number;
  node: number; /** loads this worm holds, and the push each has on it */ holds?: [Row, number][];
  coef: number; /** the shaft on the other side of a differential */ other?: number;
}
export interface Wheel {
  part: Part; node: number; body: number; r: number; centre: V3; axis: V3; hub: Part | null; steerSign: number;
  load: number; stiff: number; damp: number; reach: number; lift: number; grounded: boolean; slip: number;
  /** swung round by a servo */
  steered: boolean;
  /** carried by a homemade arm rather than the frame or a hub */
  arm: boolean; spot: V3 | null;
  /** weight on it a moment ago */ press: number;
  /** seconds left in which it scuffs sideways after coming down, so that spread arms can settle instead of standing on tiptoe */ scuff: number;
  /** it runs in a track, which does the gripping; see treads.ts */ track?: boolean;
  tyre: Tyre; wide: number; /** what its tyre makes of the ground it is on, against the usual one */ holds: number; /** broad wheels feel for the ground in several planes, this far from their middle */ planes: number[] | null;
}
export interface Engine { part: Part; road: boolean; node: number; sign: number; side: number; speed: number; load: number; /** turning force it gives right now */ give: number; /** how far down the pedal is for it */ ask: number; /** power it could use now, if there is enough */ want: number }
export interface Load { body: number; uid: number; node: number; at: V3; f: V3; t: V3 | null }
interface JointState { j: Machine['joints'][number]; anchor: V3; axis: V3; value: number; offset: number; /** servos: which way answers the key, how far, and where it is heading */ sign: number; most: number; goal: number;
  /** what the joint carries now: the push and the twist on the piece at its yellow face, in world directions */ force: V3; twist: V3 }
/** `value` is its length now; it was built at `length`. */
export interface ShockState { s: Machine['shocks'][number]; la: V3; lb: V3; length: number; value: number; /** how hard it pushes its ends apart now */ force: number }

/** `now` is its length now, and `force` how hard it is pressed (above zero) or pulled. */
export interface LinkState { l: Machine['links'][number]; la: V3; lb: V3; length: number; aside: number; now: number; force: number }
/** How hard a link pulls itself back to size, as a part of the error for each step. */
const LINK_FIX = 0.4;
const SCUFF = 0.5;
/** Broad wheels: radians from one feeler to the next. */
const STRIDE = 0.2;
/** The spokes along which a narrow tyre feels for the ground. */
const SPOKES = Array.from({ length: 11 }, (_, i) => (i - 5) * 0.37), COS = SPOKES.map(Math.cos), SIN = SPOKES.map(Math.sin);

/** How much turning force a differential passes across by friction. Little enough that a wheel on ice still needs the lock. */
const DIFF_GRIP = 24;
/** How fast a differential lock takes hold, in turning force per second. */
const LOCK_BITE = 2400;
export class Sim {
  R: Rapier; world: RAPIER_NS.World;
  props: { def: Prop; body: RAPIER_NS.RigidBody | null }[] = [];
  bodies: RAPIER_NS.RigidBody[] = [];
  m: Machine | null = null;
  drive: Drive | null = null;
  wheels: Wheel[] = []; engines: Engine[] = []; joints: JointState[] = []; shocks: ShockState[] = []; links: LinkState[] = []; racks = new Racks(); helms: Helm[] = [];
  angle: number[] = [];
  steer = 0; /** what Q and E chose: 0 is reverse. Each gearbox goes along as far as it has gears */ gear = 1;
  /** Who shifts which gearbox, and when. */ shifter = new Shifter(this);
  /** Steering help: at high speed the wheels turn no further than the tyres can use. */
  help = true;
  private wheelbase = 7; /** how well the tyres that steer hold here, against the usual ones: with more grip one may turn in harder */ private turns = 1; /** how far the steering goes before a tyre rubs on the machine; see wheelroom.ts */ private lock0 = STEER_MAX;
  private steerMost(v: number) { return this.help ? steerLimit(v, this.wheelbase, GRIP * GRAVITY * this.turns) : Infinity; }
  prev: { p: V3; q: Quat }[] = [];
  grip: Grip;
  /** Connections that gave way or were let go on this outing. */ cuts = new Set<string>(); guns = new Guns(this); releases = new Releases(this); rockets = new Rockets(this); /** winches, pistons and grabbers */ works = new Works(this); range: Range; /** the old bridge and the big stone; see ridgeworks.ts */ ridge = new RidgeWorks(this); /** turns guns to a point with the motors that are there; see aim.ts */ aim = new Aim(this); /** keeps what flies on propellers level; see copter.ts */ copter = new Copter(this);
  roam: Roam; breaks: Breaks; wade = new Wade(); /** mud and loose sand, and the ruts in it */ mire = new Mire(); treads = new Treads();
  /** Told by how much every place changed when the point they are counted from moved. */
  onRecentre: ((x: number, z: number) => void) | null = null;
  /** How far the picture is between the last two steps; only used for drawing. */
  alpha = 1;
  flaps: Flap[] = [];
  /** How hard each body was hit in the last step: mass times the sudden change of speed, over the time of the step. */
  struck: number[] = [];
  /** What turns the shafts, for whoever wants to read it. Null while nobody does. */
  turned: Turned | null = null; /** how often all forces are gone through in a step */ protected rounds = ITER;
  /** Pushes from outside on single parts or shafts, times the length of a step, for whoever clears the list. Null while nobody does. */
  loads: Load[] | null = null;
  /** What knocked each body in the last step, as a force; and which part each collider is. */
  hit: V3[] = []; partOf = new Map<number, number>();
  strips: Strip[] = [];
  /** What the air does to the machine now: its drag, what the wings carry, how close the wings are to letting go (1) and how much of them has. All as forces, or parts. */
  air = { drag: 0, lift: 0, near: 0, stalled: 0 };
  /** Flying help: flaps hold the nose where the keys ask for, level it when nothing is asked, and keep it from stalling by itself. */
  level = true;
  /** the slowest speed at which the wings carry it */ slow = 0;
  private rise = 0; private trimmed = 0;
  private panels: Panel[] = [];
  /** The foot goes down on the pedal quickly, but not all at once. */
  private pedal = 0;
  private slide = 0;
  /** Which way the ground under the wheels faces. */
  private under: V3 = [0, 1, 0];
  private worms: WormLock[] = [];
  private propPrev: (Pose | null)[] = [];
  /** Seconds left for a machine that was just put down to find its height. */
  private fresh = 0;
  /** Seconds it has been standing without being asked to do anything. */
  private still = 0;
  private gripped: [Wheel, Row, Row, Row][] = [];
  /** pieces on links that lay against something in the last step: which, on what, where, and with what push */ private lain: [number, number, V3, Row[]][] = [];
  private fans: { part: Part; node: number; body: number; at: V3; axis: V3; r: number; wash: number }[] = [];
  private churn = new PropWash();
  private balloons: { uid: number; body: number; at: V3; lift: number }[] = [];

  /** The machine whose world this one lives in, for all but the player's own; and, for that one, whoever else is about. See guest.ts. */ readonly host: Sim | null = null; guests: Sim[] = [];
  /** Lets the physics engine take its step. Other machines hang themselves in here, so that they are worked out in the same step. */ advance: () => void = () => { this.world.step(); };
  /** Places that need solid ground besides those round this machine. */ ahead: { x: number; z: number }[] = [];
  /** Which part of which machine this collider is. */
  whose(handle: number): { sim: Sim; uid: number } | null { const all = this.host ?? this, uid = all.partOf.get(handle); if (uid !== undefined) return { sim: all, uid }; for (const sim of all.guests) { const u = sim.partOf.get(handle); if (u !== undefined) return { sim, uid: u }; } return null; }

  constructor(R: Rapier, host: Sim | null = null) {
    this.R = R; this.host = host;
    if (host) { this.world = host.world; this.breaks = host.breaks; this.range = host.range; this.roam = host.roam; this.grip = new Grip(R, host.world, []); return; }
    this.world = new R.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = H; this.world.mapNewSoftBodies = () => {}; // it asks after every step whether soft bodies made new colliders, one by one, and there are none
    this.world.numSolverIterations = 8;
    this.world.createCollider(R.ColliderDesc.heightfield(CELLS, CELLS, HEIGHTS, { x: SIZE, y: 1, z: SIZE }).setFriction(0.8).setCollisionGroups(WORLD));
    this.breaks = new Breaks(R, this.world); TREES.forEach((t, i) => this.breaks.put(treeStand(t.x, t.y - 1, t.z, treeSize(t), t.kind, t.x * 3, 0, 0.45 * t.s, 3, i))); LANTERNS.forEach((l, i) => this.breaks.put(plainStand('lantern', ...l, 0, [0.16, 3.2, 0], i)));
    for (const a of ARCH) this.world.createCollider(R.ColliderDesc.cylinder(3, 0.25).setTranslation(a[0], a[1] + 2.8, a[2]).setCollisionGroups(WORLD));
    for (const def of PROPS) {
      if (def.gives) { const { pos, size } = def; this.breaks.put(plainStand(def.gives[0], pos[0], pos[1] - size[1], pos[2], def.yaw ?? 0, size, def.gives[1])); this.props.push({ def, body: null }); continue; }
      const c = def.shape === 'box' ? R.ColliderDesc.cuboid(...def.size) : def.shape === 'ball' ? R.ColliderDesc.ball(def.size[0]) : R.ColliderDesc.cylinder(def.size[1], def.size[0]);
      c.setFriction(0.6).setCollisionGroups(WORLD).setRestitution(def.kind === 'ball' ? 0.5 : 0);
      const q = propQuat(def), rot = { x: q[0], y: q[1], z: q[2], w: q[3] };
      if (def.mass) {
        const b = this.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(...def.pos).setRotation(rot).setAngularDamping(def.kind === 'ball' ? 1.2 : 0.4).setLinearDamping(0.1).setSleeping(true));
        this.world.createCollider(c.setMass(def.mass), b); this.props.push({ def, body: b });
      } else { this.world.createCollider(c.setTranslation(...def.pos).setRotation(rot)); this.props.push({ def, body: null }); }
    }
    this.range = new Range(this); this.roam = new Roam(R, this.world, WORLD, this.breaks);
    this.world.step();
    this.grip = new Grip(R, this.world, this.props, i => this.works.holding(i)); this.breaks.busy = b => this.works.has(b);
  }
  free() { this.world.free(); }

  spawn(m: Machine, at: V3, yaw = 0) {
    const { R, world } = this; this.partOf.clear(); if (this.loads) this.loads = []; if (this.turned) this.turned = new Turned(m.nodes.length);
    this.grip.clear(); this.works.clear();
    for (const b of this.bodies) world.removeRigidBody(b);
    this.m = m; this.wheels = []; this.engines = []; this.joints = []; this.shocks = []; this.links = []; this.gripped = []; this.lain = []; this.fresh = 1.2; this.fans = []; this.balloons = []; this.strips = []; this.flaps = []; this.rise = 0; this.trimmed = 0; this.closing.clear();
    this.steer = 0; this.gear = 1; this.still = 0; this.pedal = 0; this.under = [0, 1, 0]; this.panels = panels(m); this.air = { drag: 0, lift: 0, near: 0, stalled: 0 };
    const drive = this.drive = new Drive(m); this.shifter.fit(m);
    this.angle = m.nodes.map(() => 0);
    this.worms = wormLocks(m);
    const rot = { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
    const floaty = m.parts.some(p => defOf(p).lift);
    this.bodies = m.bodies.map(parts => {
      const b = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(...at).setRotation(rot).setCanSleep(false)
        .setLinearDamping(floaty ? 0.25 : 0).setAngularDamping(floaty ? 0.9 : 0.15).setAdditionalSolverIterations(4));
      for (const p of parts) this.collide(p, b, m);
      b.recomputeMassPropertiesFromColliders();
      return b;
    });
    // Links and drive shafts weigh a little at each end, and touch nothing.
    for (const l of [...m.links, ...m.fixed.map(part => ({ part, a: m.bodyOf.get(part.uid)!, b: m.bodyOf.get(part.uid)! })), ...m.ropes.map(r => ({ part: r.part, a: r.part.pos.every((x, i) => x === r.at[0][i]) ? r.a : r.b, b: r.part.pos.every((x, i) => x === r.at[0][i]) ? r.b : r.a })), ...m.drives.map(d => ({ part: d.part, a: d.sides[0], b: d.sides[1] }))]) [local(l.part.pos), add(local(l.part.pos), l.part.to!)].forEach((p, i) => {
      const b = this.bodies[i ? l.b : l.a]; world.createCollider(R.ColliderDesc.ball(0.2).setTranslation(...p).setMass(defOf(l.part).mass / 2).setCollisionGroups(0), b); b.recomputeMassPropertiesFromColliders();
    });

    for (const t of m.tracks) for (const p of t.on) { const b = this.bodies[m.bodyOf.get(p.uid)!]; world.createCollider(R.ColliderDesc.ball(0.2).setTranslation(...local(midOf(p))).setMass(t.mass / t.on.length).setCollisionGroups(0), b); b.recomputeMassPropertiesFromColliders(); }

    // Machines linked by turntables share the weight between all their wheels.
    const group = m.bodies.map((_, i) => i);
    for (const j of m.joints) { const a = group[j.a], b = group[j.b]; group.forEach((g, i) => { if (g === b) group[i] = a; }); }
    for (const s of [...m.shocks, ...m.links]) { const a = group[s.a], b = group[s.b]; group.forEach((g, i) => { if (g === b) group[i] = a; }); }
    const mass = (g: number) => this.bodies.reduce((s, b, i) => s + (group[i] === g ? b.mass() : 0), 0);
    const list = m.parts.filter(p => defOf(p).wheel && !m.nodes[m.shaft(p.uid, 0)].loose);
    const plain = list.filter(p => !m.hubOf.get(p.uid) || m.hubOf.get(p.uid)!.id !== 'steer');
    const fwd = this.forward();
    const along = (v: V3) => dot(v, fwd);
    const exact = m.shocks.length > 0 || m.links.length > 0 || m.joints.some(j => j.kind === 'hinge' || j.kind === 'servo' || carries(j.part));
    const sense = steeringSense(m, fwd), swung = new Set([...sense.values()].flatMap(s => [...s.wheels]));
    const mid = !plain.length ? along(this.centre()) : plain.reduce((s, p) => s + along(p.pos), 0) / plain.length;
    const tracked = new Set<number>(), extra = Treads.count(m, tracked);
    for (const p of list) {
      const body = m.bodyOf.get(p.uid)!, hub = m.hubOf.get(p.uid) ?? null, soft = !!hub;
      const share = mass(group[body]) / (list.filter(q => group[m.bodyOf.get(q.uid)!] === group[body] && !tracked.has(q.uid)).length + extra);
      const own = defOf(p).wheel!, s = springOf(own, soft), f = 2 * Math.PI * s.bounce, tyre = TYRES[own.tyre], broad = halfStuds(p) > 0, reach = soft && broad ? Math.min(s.reach, roomOf(m, p).lift) : s.reach;
      const a: V3 = [0, 0, 0]; a[axisOf(dirOf(p))] = 1;
      this.wheels.push({ part: p, node: m.shaft(p.uid, 0), body, r: own.r, wide: own.w, tyre, holds: 1, planes: broad ? [-0.36, 0, 0.36].map(k => k * own.w) : null, centre: local(midOf(p)), axis: a, hub,
        steerSign: hub?.id === 'steer' ? (along(hub.pos) >= mid - 0.01 ? 1 : -1) : 0,
        load: share * GRAVITY, stiff: share * f * f, damp: 2 * s.damp * share * f, reach, lift: 0, grounded: false, slip: 0, steered: swung.has(p.uid), arm: exact && body !== m.main && !hub, spot: null, press: share * GRAVITY, scuff: 0 });
    }
    this.lock0 = lockOf(m); this.odd = this.wheels.some(w => w.tyre !== TYRES.all); this.turns = 1; const turns = this.wheels.filter(w => w.steerSign || w.steered), fixed = this.wheels.filter(w => !w.steerSign && !w.steered), mean = (l: number[]) => l.reduce((s, x) => s + x, 0) / l.length;
    if (turns.length) { const at = (l: Wheel[]) => l.map(w => along(w.part.pos)), hold = mean(at(fixed.length ? fixed : turns)); this.wheelbase = Math.max(2, mean(at(turns).map(x => Math.abs(x - hold)))); }
    for (const p of m.parts) {
      const def = defOf(p);
      if (def.prop && !m.nodes[m.shaft(p.uid, 0)].loose) { const a: V3 = [0, 0, 0]; a[axisOf(dirOf(p))] = 1; this.fans.push({ part: p, node: m.shaft(p.uid, 0), body: m.bodyOf.get(p.uid)!, at: local(p.pos), axis: a, r: def.prop.r, wash: 0 }); }
      if (def.lift) this.balloons.push({ uid: p.uid, body: m.bodyOf.get(p.uid)!, at: add(local(p.pos), [0, 2.6, 0]), lift: def.lift });
    }
    this.rig(); this.treads.fit(this, m);
    this.racks.fit(m); this.helms = fitHelms(m, sense);
    for (const { sure: _, ...t } of turning(m, drive, fwd, this.centre(), sense)) this.engines.push({ ...t, speed: 0, load: 0, give: 0, ask: 0, want: 0 }); this.ways = new Freewheels(m); this.shifter.ready();
    const v = (a: V3) => ({ x: a[0], y: a[1], z: a[2] });
    for (const j of m.joints) {
      const reach = j.kind === 'hinge' ? 0 : deep(defOf(j.part)) - 0.5, anchor = add(local(j.part.pos), mul(j.dir, reach));
      const axis = j.about;
      const d = j.kind !== 'slide' ? R.JointData.revolute(v(anchor), v(anchor), v(axis)) : R.JointData.prismatic(v(anchor), v(anchor), v(axis));
      world.createImpulseJoint(d, this.bodies[j.a], this.bodies[j.b], true).setContactsEnabled(false);
      this.joints.push({ j, anchor, axis: j.kind !== 'slide' || j.part.id === 'rail' || defOf(j.part).glides ? axis : j.dir, value: 0, offset: 0,
        sign: (sense.get(j.part.uid)?.sign ?? 1) * (j.part.spin === 'ccw' ? -1 : 1), most: (SERVO_ANGLES[j.part.tune ?? 0] * Math.PI) / 180, goal: 0, force: ZERO, twist: ZERO });
    }
    for (const s of m.shocks) { const la = local(s.part.pos), length = len(s.part.to!); this.shocks.push({ s, la, lb: add(la, s.part.to!), length, value: length, force: 0 }); }
    for (const l of m.links) if (l.a !== l.b) {
      const la = local(l.part.pos), length = len(l.part.to!); this.links.push({ l, la, lb: add(la, l.part.to!), length, aside: l.pin ? dot(l.pin, l.part.to!) : 0, now: length, force: 0 });
      // Pieces that a link holds do not bump into each other, like those on a hinge.
      if (![...m.joints, ...m.links.slice(0, m.links.indexOf(l))].some(j => (j.a === l.a && j.b === l.b) || (j.a === l.b && j.b === l.a))) world.createImpulseJoint(R.JointData.rope(1000, v(la), v(la)), this.bodies[l.a], this.bodies[l.b], true).setContactsEnabled(false);
    }
    this.grip.fit(m, this.bodies); this.wade.fit(m); this.mire.fit(m); this.guns.fit(m); this.releases.fit(m); this.rockets.fit(m); this.works.fit(m); this.aim.fit(m); this.copter.fit(m);
    this.snapshot();
  }
  /** Every body that hangs together with the main one. */
  whole(m = this.m!) { const g = this.ties(m); return g.map(x => x === g[m.main]); }
  /** Which bodies hang together: a number for each. */
  ties(m = this.m!) { const g = m.bodies.map((_, i) => i); for (const s of [...m.joints, ...m.shocks, ...m.links, ...m.ropes]) { const a = g[s.a], b = g[s.b]; g.forEach((x, i) => { if (x === b) g[i] = a; }); } return g; }
  /** Something gave way: go on with the pieces that are left, each where it was and as fast as it went. */
  reform(m: Machine) {
    follow(this, m);
    const old = this.m!, D = this.drive!, closing = new Map(this.closing), was = this.bodies.map((b, i) => ({ ...this.pose(i), v: b.linvel(), w: b.angvel(), c: b.worldCom() })), from = m.bodies.map(b => old.bodyOf.get(b[0].uid)!), load = this.grip.pack(), works = this.works.keep(), flying = this.copter.keep(), prev = this.prev, speeds = D.speeds(), { helms, angle, joints, wheels, engines, gear, steer, pedal, still } = this, shifting = this.shifter.keep(), held = this.grip.holds.map(h => { const b = h.body; return { b, p: b.translation(), q: b.rotation(), v: b.linvel(), w: b.angvel() }; });
    const xyz = (v: V3) => ({ x: v[0], y: v[1], z: v[2] }), shaftOf = m.nodes.map((_, n) => { for (const u of m.nodes[n].parts) { const p = m.parts.find(q => q.uid === u)!; for (let i = 0; i < 3; i++) try { if (m.shaft(u, i) === n) return old.shaft(u, i); } catch { break; } void p; } return -1; });
    this.spawn(m, [0, 0, 0]);
    this.bodies.forEach((b, i) => { const o = was[from[i]]; b.setTranslation(xyz(o.p), true); b.setRotation({ x: o.q[0], y: o.q[1], z: o.q[2], w: o.q[3] }, true); });
    this.world.propagateModifiedBodyPositionsToColliders();
    this.bodies.forEach((b, i) => { const o = was[from[i]], c = b.worldCom(), r: V3 = [c.x - o.c.x, c.y - o.c.y, c.z - o.c.z]; b.setLinvel(xyz(add([o.v.x, o.v.y, o.v.z], cross([o.w.x, o.w.y, o.w.z], r))), true); b.setAngvel(o.w, true); });
    const E = this.drive!; for (const [k, v] of D.clutches) E.clutches.set(k, v); for (const [k, v] of D.gears) E.gears.set(k, v); for (const u of D.solid) if (E.clutches.has(u)) E.solid.add(u); E.rebuild(); E.adopt(shaftOf.map(n => (n < 0 ? 0 : speeds[n]))); this.angle = shaftOf.map(n => (n < 0 ? 0 : angle[n]));
    for (const j of this.joints) { const o = joints.find(q => q.j.part === j.j.part); if (o) Object.assign(j, { value: o.value, offset: o.offset, sign: o.sign, most: o.most, goal: o.goal, force: o.force, twist: o.twist }); }
    for (const h of this.helms) h.goal = helms.find(o => o.part === h.part)?.goal ?? 0;
    for (const [u, t] of closing) if (E.clutches.has(u)) this.closing.set(u, t);
    for (const w of this.wheels) { const o = wheels.find(q => q.part === w.part); if (o) Object.assign(w, { steerSign: o.steerSign, steered: o.steered, lift: o.lift, grounded: o.grounded, press: Math.min(o.press, w.load * 3) }); }
    for (const e of this.engines) { const o = engines.find(q => q.part === e.part); if (o) Object.assign(e, { sign: o.sign, side: o.side, road: o.road, speed: o.speed, load: o.load }); }
    Object.assign(this, { gear, steer, pedal, still, fresh: 0 }); Object.assign(this.shifter, shifting); this.shifter.ready(); this.grip.unpack(load); for (const h of held) if (this.grip.holds.some(k => k.body === h.b)) { h.b.setTranslation(h.p, true); h.b.setRotation(h.q, true); h.b.setLinvel(h.v, true); h.b.setAngvel(h.w, true); }
    this.works.again(works); this.copter.again(flying); this.prev = from.map(i => prev[i]);
  }
  /** Keep solid ground under the machine and whatever it left lying about out there, and numbers small. */
  private beat = 0; private astray: { x: number; z: number }[] = [];
  protected travel() {
    const b = this.bodies[this.m!.main], t = b.translation(), v = b.linvel(); let p: V3 = [t.x, t.y, t.z]; const moved = this.roam.recentre(p);
    const all = () => { const out: RAPIER_NS.RigidBody[] = []; this.world.bodies.forEach(q => { if (q.isDynamic()) out.push(q); }); return out; }; // whatever else may lie about out here comes along too
    if (moved) {
      const [x, z] = moved, mine = new Set([...this.bodies, ...this.grip.holds.map(h => h.body), ...this.works.bodies()].map(q => q.handle)), far = new Set(this.props.flatMap(({ body }) => (body ? [body.handle] : [])));
      for (const q of all()) { const a = q.translation(), near = Math.hypot(a.x - p[0], a.z - p[2]) < 300; if (near || mine.has(q.handle)) q.setTranslation({ x: a.x + x, y: a.y, z: a.z + z }, true); else if (!far.has(q.handle) && Math.hypot(a.x, a.z) > 1500) q.setTranslation({ x: a.x + x, y: a.y, z: a.z + z }, false); }
      this.props.forEach(({ def, body }, i) => { const a = body?.translation(); if (a && !this.grip.holding(i) && Math.hypot(a.x - p[0] - x, a.z - p[2] - z) >= 300 && Math.hypot(a.x, a.z) > 1500) this.moveProp(i, def.pos); });
      this.slept = []; this.shiftLoads(x, z); for (const w of this.wheels) if (w.spot) w.spot = [w.spot[0] + x, w.spot[1], w.spot[2] + z]; p = [p[0] + x, p[1], p[2] + z]; this.breaks.shift(x, z); this.works.shift(x, z); this.world.propagateModifiedBodyPositionsToColliders(); this.guns.recentred(x, z); this.onRecentre?.(x, z);
    }
    if (this.beat++ % 30 === 0) this.astray = all().flatMap(q => { const a = q.translation(); return Math.max(Math.abs(a.x), Math.abs(a.z)) > SIZE / 2 - 4 && Math.hypot(a.x - p[0], a.z - p[2]) < 400 && !this.bodies.includes(q) ? [a] : []; }).concat(this.scattered());
    this.roam.follow(p, v.x, v.z, [...this.guns.ahead(), ...this.astray, ...this.ahead]);
  }
  /** Pushes noted in the last few steps, which strain.ts has not read yet, move along. Otherwise each would pull with an arm of thousands of studs. */
  protected shiftLoads(x: number, z: number) { for (const l of this.loads ?? []) l.at = [l.at[0] + x, l.at[1], l.at[2] + z]; }
  /** Where the pieces lie that came off. */
  private scattered() { if (this.bodies.length < 2) return []; const mine = this.whole(); return this.bodies.flatMap((b, i) => (mine[i] ? [] : [b.translation()])); }
  /** Put the machine down somewhere else, together with whatever it is holding. Pieces that came off stay where they lie. */
  respawn(at: V3, yaw = 0) {
    this.roam.ready(at[0], at[2]);
    const mine = this.whole(), left = this.bodies.map((b, i) => (mine[i] ? null : { p: b.translation(), q: b.rotation() }));
    const load = this.grip.pack(), jaws = this.works.pack(), { clutches, solid } = this.drive!, ranges = this.m!.parts.filter(p => defOf(p).box?.by === 'low').map((p): [number, number] => [p.uid, this.drive!.gears.get(p.uid)!]); for (const u of this.closing.keys()) { clutches.set(u, true); if (this.m!.parts.some(p => p.uid === u && defOf(p).oneway)) solid.add(u); } this.spawn(this.m!, at, yaw); this.grip.unpack(load); this.works.unpack(jaws); left.forEach((o, i) => { if (o) { this.bodies[i].setTranslation(o.p, true); this.bodies[i].setRotation(o.q, true); } });
    if (clutches.size || ranges.length) { this.drive!.clutches = clutches; this.drive!.solid = solid; for (const [u, g] of ranges) this.drive!.gears.set(u, g); this.drive!.rebuild(); }
    this.rockets.refill(); this.snapshot();
  }
  /** Put a loose prop somewhere, letting go of it first. */
  moveProp(i: number, at: V3, yaw = 0) {
    const b = this.props[i].body!, o = { x: 0, y: 0, z: 0 };
    this.grip.release(i); this.works.drop(i); b.setTranslation({ x: at[0], y: at[1], z: at[2] }, true); b.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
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
    const m = this.m!, com = this.centre(), fwd = this.forward(), side = cross(fwd, [0, 1, 0]), mine = this.whole();
    for (const p of m.parts) {
      const air = defOf(p).air; if (!air || !mine[m.bodyOf.get(p.uid)!]) continue; // nobody steers what was let go
      const up = ROTS[p.rot][1], chord = ROTS[p.rot][2], mid = add(local(p.pos), mul(dirOf(p), (p.n - 1) / 2));
      if (!air.steers) continue; const t = Math.abs(dot(chord, fwd)) > 0.5 ? cross(sub(mid, com), up) : ZERO;
      this.flaps.push({ part: p, pitch: dot(t, side), bank: -dot(t, fwd), turn: t[1], tip: 0 });
    }
    for (const k of ['pitch', 'bank', 'turn'] as const) { const most = Math.max(1, ...this.flaps.map(f => Math.abs(f[k]))); for (const f of this.flaps) f[k] /= most; }
    this.strips = strips(m, this.flaps); washes(this.strips, this.fans); const lift = this.balloons.reduce((n, b) => n + b.lift, 0); this.slow = lifting(this.strips, this.bodies.reduce((n, b) => n + b.mass(), 0) * GRAVITY - lift)?.slow ?? 0;
  }
  /** Tip the flaps towards what the driver asks for, and back to level flight when nothing is asked. */
  private trim(s: BodyState, input: Input) {
    const f = qrot(s.q, this.forward()), up = qrot(s.q, [0, 1, 0]), side = cross(f, up), fast = Math.max(8, dot(s.v, f)), felt = fast * Math.sqrt(s.bite), soft = clamp((24 / felt) ** 2, 0.06, 1), slow = Math.max(8, this.slow); // in thin air the flaps feel less speed than there is
    const go = (pitch: number, roll: number, turn: number, quick = 5) => { for (const p of this.flaps) p.tip += clamp(clamp(p.pitch * pitch + p.bank * roll + p.turn * turn, -FLAP_MAX, FLAP_MAX) - p.tip, -quick * H, quick * H); };
    // Flaps push with the square of the speed, so the faster it goes the less they tip.
    if (!this.level) { const k = Math.max(0.12, soft) * 0.2; go(input.a * k, input.steer * k, input.steer * k * 0.5, 0.9); return; }
    const bank = Math.atan2(side[1], up[1]), climb = Math.asin(clamp(f[1], -1, 1)), rolling = this.wheels.some(w => w.grounded);
    // Hands off: lift the nose while rolling, so a running start becomes a take-off, then ease into level flight.
    this.rise = rolling ? 0.15 : Math.max(0, this.rise - 0.02 * H); const path = clamp(s.v[1] / fast, -0.6, 0.6);
    // Slow machines dip to keep their speed, and one that is about to stall lets its nose down.
    const dip = rolling ? 0 : clamp((slow * (input.a > 0 ? 1.15 : 1.45) - felt) * 0.05, 0, 0.3), care = rolling ? 0 : clamp((this.air.near - 0.85) * 1.2, 0, 0.5);
    const aim = input.a ? input.a * 0.42 : this.rise + (rolling ? 0 : clamp(this.rise - path, -0.12, 0.2));
    // In a banked turn the nose has to keep coming round, and whatever the machine still leans to by itself is trimmed away bit by bit.
    const lean = clamp(bank, -1.1, 1.1), off = aim + Math.abs(input.steer) * 0.1 - dip - care - climb; this.trimmed = rolling ? 0 : clamp(this.trimmed + off * H * 0.9, -0.35, 0.35);
    const pitch = 2.4 * (off + this.trimmed) - 0.6 * (dot(s.w, side) - (GRAVITY * Math.tan(lean) * Math.sin(lean)) / Math.max(12, fast));
    const roll = 1.3 * (input.steer * 1.05 - bank) + 0.35 * dot(s.w, f);
    const turn = 0.5 * input.steer + 0.5 * (clamp(GRAVITY * Math.tan(clamp(bank, -1, 1)) / fast, -1, 1) - dot(s.w, up));
    go(pitch * soft, roll * soft, turn * soft);
  }
  private centre(): V3 { const c = this.bodies[this.m!.main].localCom(); return [c.x, c.y, c.z]; }

  private collide(p: Part, b: RAPIER_NS.RigidBody, m: Machine) {
    const { R, world } = this, def = defOf(p), a = axisOf(dirOf(p));
    if (def.layer === 'link') return; // only drawn; the drivetrain and the solver do their work
    const put = (c: RAPIER_NS.ColliderDesc, at: V3, mass: number) => {
      const made = world.createCollider(c.setTranslation(...at).setMass(mass).setFriction(0.45).setCollisionGroups(this.host ? GUEST : MACHINE), b); this.partOf.set(made.handle, p.uid); return made;
    };
    if (def.layer === 'spin') {
      const loose = m.nodes[m.shaft(p.uid, 0)].loose, r = discRadius(def);
      const rr = def.wheel && !loose ? Math.max(0.35, r - springOf(def.wheel, m.hubOf.has(p.uid)).reach) : loose ? r - 0.05 : r * 0.75;
      const q = a === 1 ? [0, 0, 0, 1] : a === 0 ? [0, 0, Math.SQRT1_2, Math.SQRT1_2] : [Math.SQRT1_2, 0, 0, Math.SQRT1_2];
      const c = R.ColliderDesc.cylinder((def.wheel?.w ?? 0.6) / 2, rr).setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] });
      put(c, local(midOf(p)), def.mass).setFriction(loose ? 0.8 : 0.1);
      return;
    }
    if (def.shape) { for (const s of solidsOf(p)) put(R.ColliderDesc.convexHull(new Float32Array(s.points.flat()))!, ZERO, def.mass * bulk(p) * s.share); return; }
    const cs = cells(p), lo: V3 = [...cs[0]], hi: V3 = [...cs[0]];
    for (const c of cs) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], c[i]); hi[i] = Math.max(hi[i], c[i]); }
    const half = [0, 1, 2].map(i => (hi[i] - lo[i] + 0.92) / 2) as V3;
    const mid = [0, 1, 2].map(i => (hi[i] + lo[i]) / 2) as V3;
    if (def.layer === 'axle') for (let i = 0; i < 3; i++) if (i !== a) half[i] = 0.18;
    const c = put(R.ColliderDesc.cuboid(...half), local(mid), def.mass * (def.stretch ? p.n : 1));
    if (def.bends || m.floats.some(f => f.parts.includes(p))) c.setCollisionGroups(0); // they move on their own, so they only add weight here
  }

  snapshot() {
    this.prev = this.bodies.map(b => pose(b)); const { props, propPrev } = this;
    for (let i = 0; i < props.length; i++) { const { body } = props[i]; if (!body) { propPrev[i] = null; continue; } const sleeps = body.isSleeping(); if (!sleeps || !this.slept[i] || !propPrev[i]) propPrev[i] = pose(body); this.slept[i] = sleeps; } // what sleeps lies where it lay
  }
  /** which props were asleep in the last step already */ private slept: boolean[] = [];
  pose(i: number) { return pose(this.bodies[i]); }

  /** Up or down a gear. False when there is none, or when that would not be wise: then `shifter.why` says so. */
  /** What the freewheels do; see freewheel.ts. */
  ways: Freewheels | null = null;
  shift(d: number) { return this.shifter.shift(d); }

  /** Locks that have been told to close but still slip, and for how long. */
  closing = new Map<number, number>();
  private lock(uid: number) { this.closing.delete(uid); this.drive!.clutches.set(uid, true); if (this.ways?.list.some(f => f.part.uid === uid)) this.drive!.solid.add(uid); this.drive!.rebuild(); }
  /** Locked, or about to be. */
  locks(p: Part) { return this.closing.has(p.uid) || !!(defOf(p).oneway ? this.drive?.solid.has(p.uid) : this.drive?.clutches.get(p.uid)); }
  /** Joins or opens every clutch on this key, and puts low range boxes into Low or back. Locks of differentials and freewheels on one key go together, and close by slipping until both sides turn alike. Returns them, or an empty list if there are none. */
  toggleClutch(channel: Part['channel']): Part[] {
    const D = this.drive, low = this.shifter.range(channel), list = this.m?.parts.filter(p => defOf(p).clutch && p.channel === channel) ?? [];
    if (!D || !list.length) return low;
    const locks = (p: Part) => defOf(p).lock || defOf(p).oneway, close = list.some(p => locks(p) && !this.locks(p));
    for (const p of list) if (!locks(p)) D.clutches.set(p.uid, !D.clutches.get(p.uid)); else if (!close) { this.closing.delete(p.uid); D.solid.delete(p.uid); D.clutches.set(p.uid, false); } else if (!this.locks(p)) this.closing.set(p.uid, 0);
    D.loosen(); D.rebuild();
    return [...list, ...low];
  }
  step(input: Input) {
    this.releases.tick(H); this.rockets.tick(H); const m = this.m, D = this.drive;
    if (!m || !D) { this.world.step(); return; }
    input = this.treads.driver(input, this); this.shifter.think(input, H); this.travel(); { const t = this.bodies[m.main].translation(); this.mire.begin(t.x, t.z); } { let turn = 0; for (const w of this.wheels) { const s = this.drive!.speeds()[w.node] * -w.r; if (Math.abs(s) > Math.abs(turn)) turn = s; } this.wade.push(this.bodies, H, GRAVITY, turn, this.forward()); } this.snapshot(); this.aim.step(input, H); this.copter.step(input, H); const { hands } = this.aim; // what stands in there goes before the keys
    // Whatever the magnets hold is solved as part of the machine, so the tyres feel its weight.
    const holds = this.grip.holds, all = [...this.bodies, ...holds.map(h => h.body), ...this.works.bodies()];
    const S: BodyState[] = all.map((b, i) => {
      const at = this.prev[i] ?? pose(b);
      const lv = b.linvel(), av = b.angvel(), c = b.worldCom(), e = b.effectiveWorldInvInertia().elements;
      return { v: fall([lv.x, lv.y, lv.z], c.y, GRAVITY, H), air: airAt(c.y), bite: gripOf(airAt(c.y)), w: [av.x, av.y, av.z], im: 1 / b.mass(), I: [e[0], e[1], e[2], e[1], e[3], e[4], e[2], e[4], e[5]], com: [c.x, c.y, c.z], p: at.p, q: at.q };
    }); this.breaks.begin(all, S);
    const turn = (s: BodyState, v: V3): V3 => [s.I[0] * v[0] + s.I[1] * v[1] + s.I[2] * v[2], s.I[3] * v[0] + s.I[4] * v[1] + s.I[5] * v[2], s.I[6] * v[0] + s.I[7] * v[1] + s.I[8] * v[2]];
    const note = (body: number, uid: number, node: number, at: V3, f: V3, t: V3 | null = null) => { this.loads?.push({ body, uid, node, at, f, t }); };
    const push = (s: BodyState, at: V3, j: V3) => { s.v = add(s.v, mul(j, s.im)); s.w = add(s.w, turn(s, cross(sub(at, s.com), j))); };
    const world = (s: BodyState, l: V3) => add(s.p, qrot(s.q, l));
    const rows: Row[] = [];
    const row = (a: number, la: V3, aa: V3, b: number, lb: V3, ab: V3, node: number, coef: number, o: Partial<Row>): Row => {
      const J = node >= 0 && coef ? scaled(D.N[node], coef) : null, W = J ? scaled(D.respond(node), coef) : null;
      const ia = a >= 0 ? turn(S[a], aa) : ZERO, ib = b >= 0 ? turn(S[b], ab) : ZERO;
      let k = o.gamma ?? 0;
      if (a >= 0) k += S[a].im * dot(la, la) + dot(aa, ia);
      if (b >= 0) k += S[b].im * dot(lb, lb) + dot(ab, ib);
      if (J) for (let i = 0; i < J.length; i++) k += J[i] * W![i];
      const r: Row = { a, la, aa, b, lb, ab, J, W, node, coef, ia, ib, k: k > 1e-9 ? 1 / k : 0, bias: 0, gamma: 0, lo: -Infinity, hi: Infinity, lam: 0, ...o };
      rows.push(r); return r;
    };
    const shaft = (node: number, o: Partial<Row>) => row(-1, ZERO, ZERO, -1, ZERO, ZERO, node, 1, o);
    const speed = D.speeds();

    // ---- engines ---------------------------------------------------------------------------
    // How far aside of its nose the machine is going, in radians.
    const aim = qrot(S[m.main].q, this.forward()), go = S[m.main].v; this.slide = Math.hypot(go[0], go[2]) > 6 ? Math.atan2(aim[2] * go[0] - aim[0] * go[2], aim[0] * go[0] + aim[2] * go[2]) : 0;
    // With the front wheels in the air a driver eases off instead of going over backwards, sooner on a steep hill,
    const nose0 = this.forward(), ahead = mul(qrot(S[m.main].q, nose0), Math.sign(this.pedal || 1)), tilt = Math.min(ahead[1], dot(ahead, this.under)), brink = 0.33 - 0.3 * Math.abs(input.steer) - 0.25 * clamp(ahead[1] - tilt, 0, 0.6), front = this.wheels.filter(w => dot(w.axis, nose0) < 0.1 && !w.grounded && !w.track).length;
    const ease = front && this.wheels.some(w => w.grounded) && this.pedal && !this.flaps.length ? clamp(1 - (tilt - brink) / 0.2, 0, 1) : clamp(1 - (Math.abs(this.slide) - 0.5) / 0.4, this.wheels.length && !this.fans.length && Math.abs(this.slide) < 1.7 ? 0.1 : 1, 1); // and when the tail comes round too far
    this.pedal = input.drive * this.pedal < 0 ? 0 : Math.abs(input.drive) < Math.abs(this.pedal) ? input.drive : this.pedal + clamp(input.drive - this.pedal, -6 * H, 6 * H);
    const shoved = this.rockets.pushing, petrol = this.engines.some(e => e.part.channel === 'drive' && !defOf(e.part).engine!.reversible);
    const engineRows: [Engine, Row, number][] = [], air = S[m.main].air;
    const asks = this.engines.map((e, i) => {
      const ch = e.part.channel, round = ch === 'drive' && this.shifter.turned(i) ? -1 : 1; // an automatic in reverse turns it round
      const u = ch === 'on' ? 1 : ch === 'drive' ? clamp(this.pedal * round * ease + e.side * input.steer * 0.8, -1, 1) : pressed(input, ch);
      const own = hands.get(e.part.uid); if (own !== undefined) return alive(m, e.part) ? own : 0;
      return !alive(m, e.part) ? 0 : defOf(e.part).engine!.reversible ? u : Math.max(0, u);
    }), ahead1 = this.engines.map((e, i) => speed[e.node] * e.sign * Math.sign(asks[i])), fed = feed(m, this.engines, ahead1, asks.map(Math.abs));
    for (const [i, e] of this.engines.entries()) {
      const s = defOf(e.part).engine!, ch = e.part.channel, u = asks[i];
      e.load = e.ask = Math.abs(u);
      const dir = e.sign * Math.sign(u);
      // An electric motor holds still when idle, but once it is turning it lets the machine roll on.
      const rest = !alive(m, e.part) || shoved && ch === 'drive' ? COAST : s.reversible && ch === 'drive' ? COAST + (s.hold - COAST) / (1 + (speed[e.node] / 2) ** 4) : s.hold;
      e.want = u && fed ? wanted(e, ahead1[i], Math.abs(u)) : 0; if (!u) { engineRows.push([e, shaft(e.node, { lo: -rest * H, hi: rest * H }), 0]); continue; }
      // Torque fades to nothing at top speed; that slope is what makes this stable at any gearing.
      const p = gasping(fed?.[i] ?? rated(e), breathOf(e.part, air)), slope = p.torque / (p.speed * p.fade);
      const lim = reach(p, Math.abs(speed[e.node])) * (s.reversible ? 1 : u) * H, back = (s.reversible ? p.torque : s.hold) * H;
      engineRows.push([e, shaft(e.node, { gamma: 1 / (H * slope), bias: -dir * p.speed * (s.reversible ? Math.abs(u) : 1), lo: dir > 0 ? -back : -lim, hi: dir > 0 ? lim : back }), dir]);
    }
    const rub = m.nodes.map(() => 0.35); // friction on every shaft: its bearings, and further down also brakes and rolling tyres
    for (const h of this.helms) { const v = Math.hypot(go[0], go[2]); const own = hands.get(h.part.uid); shaft(h.node, helmRow(h, this.angle[h.node], own ?? pressed(input, h.part.channel), own === undefined ? this.steerMost(v) : Infinity, steerPace(v), H)); }
    for (const p of m.parts) if (p.id === 'worm') shaft(m.shaft(p.uid, 0), { lo: -4 * H, hi: 4 * H });
    // Friction inside a differential passes a little of the turning force to the other side, so one wheel in the air does not take all of it.
    const catching: [number, Row][] = [];
    for (const p of m.parts) if (isDiff(p.id)) {
      const [l, r] = [1, 2].map(k => m.shaft(p.uid, k)), Wl = D.respond(l), Wr = D.respond(r), J = D.N[l].map((x, i) => x - D.N[r][i]), W = Wl.map((x, i) => x - Wr[i]), k = J.reduce((n, x, i) => n + x * W[i], 0);
      const since = this.closing.get(p.uid), grip = (since === undefined ? DIFF_GRIP : DIFF_GRIP + LOCK_BITE * since) * H; if (since !== undefined) this.closing.set(p.uid, since + H);
      const on = k > 1e-9 ? shaft(l, { J, W, k: 1 / k, lo: -grip, hi: grip, other: r }) : null; if (since !== undefined) if (on) catching.push([p.uid, on]); else this.lock(p.uid);
    }
    // Freewheels that run free can only push one way. Those that drive are in the ratios already, and one that is being locked grips harder and harder.
    const ways = this.ways!, pawls: [number, Row][] = []; ways.face(D, this.engines);
    for (const f of ways.list) {
      const u = f.part.uid, since = this.closing.get(u); if (D.clutches.get(u)) { if (since !== undefined) this.lock(u); continue; } if (since !== undefined) this.closing.set(u, since + H);
      const s = ways.sense.get(u)!, a = D.respond(f.out), b = D.respond(f.into), J = D.N[f.out].map((x, i) => (x - D.N[f.into][i]) * s), W = a.map((x, i) => (x - b[i]) * s), k = J.reduce((n, x, i) => n + x * W[i], 0);
      if (k > 1e-9) pawls.push([u, shaft(f.out, { J, W, k: 1 / k, coef: s, lo: -(RUB + (since === undefined ? 0 : LOCK_BITE * since)) * H, other: f.into })]); else if (since !== undefined) this.lock(u);
    }

    // ---- air ---------------------------------------------------------------------------------
    const blown = this.fans.map(f => { const s = S[f.body], at = world(s, f.at), ax = qrot(s.q, f.axis), wind = add(s.v, cross(s.w, sub(at, s.com))), go = thinned(propeller(defOf(f.part).prop!, f.part.tune, speed[f.node], dot(wind, ax)), s.bite); return { f, s, at, ax, go: this.copter.style === 'hold' ? go : this.churn.stir(f.part.uid, go, wind, ax, H) }; });
    for (const { f, s, at, ax, go } of blown) {
      const t = cross(sub(at, s.com), ax); f.wash += (go.wash - f.wash) * 0.1;
      const blow = mul(ax, (go.thrust * H) / (1 + H * go.grip * (s.im + dot(t, turn(s, t))))); push(s, at, blow); note(f.body, f.part.uid, f.node, at, blow);
      // The air holds the blades back, and through shaft and engine that twists the machine the other way.
      const by = m.drivenFrom.get(f.node) ?? f.body;
      if (go.stiff > 1e-6) row(-1, ZERO, ZERO, by, ZERO, qrot(S[by].q, f.axis), f.node, 1, { gamma: 1 / (H * go.stiff), bias: -go.free });
    }
    // Every push of the air is worked out as if it had already slowed what it pushes on, and never leaves more energy than there was.
    const kept = this.air, now = { drag: 0, lift: 0, near: 0, stalled: 0 }; let wings = 0; const ahead0 = norm([go[0], go[1] + 1e-9, go[2]]);
    const pushed = (s: BodyState, body: number, uid: number, at: V3, wind: V3, f: V3, stiff: number, way: V3) => {
      const r = sub(at, s.com), t = cross(r, way), ease = 1 / (1 + stiff * H * (s.im + dot(t, turn(s, t)))); let j = mul(f, H * ease); const c = cross(r, j), hard = s.im * dot(j, j) + dot(c, turn(s, c)), lost = -2 * dot(wind, j); if (hard > lost) j = mul(j, hard > 1e-12 ? Math.max(0, lost) / hard : 0);
      push(s, at, j); note(body, uid, -1, at, j); now.drag -= dot(j, ahead0) / H; return j;
    };
    for (const p of this.panels) {
      const s = S[p.body], at = world(s, p.at), wind = add(s.v, cross(s.w, sub(at, s.com))), ax = qrot(s.q, AXES[p.axis]), v = dot(wind, ax); if (Math.abs(v) < 0.05) continue;
      const k = THICK * s.air * p.from[v > 0 ? 1 : 0] * len(wind); pushed(s, p.body, p.uid, at, wind, mul(ax, -k * v), k, ax);
    }
    if (this.flaps.length) this.trim(S[m.main], input);
    const nose = this.forward();
    for (const f of this.strips) {
      const s = S[f.body], at = world(s, f.at), up = qrot(s.q, f.up), ch = qrot(s.q, f.chord); let wind = add(s.v, cross(s.w, sub(at, s.com)));
      for (const [i, part] of f.wash) { const fan = this.fans[i], back = part * fan.wash; if (back > 0) wind = add(wind, mul(qrot(s.q, fan.axis), back * Math.sign(fan.wash))); }
      const vc = dot(wind, ch), vu = dot(wind, up), v = Math.hypot(vc, vu); if (v < 0.05) continue; const sg = vc < 0 ? -1 : 1, e = foil(Math.atan2(-vu, Math.abs(vc)), f.flap ? f.flap.tip * dot(f.chord, nose) * sg : 0, f), q = BITE * s.bite * f.area * v;
      const l = pushed(s, f.body, f.uid, at, wind, add(mul(sub(mul(up, Math.abs(vc)), mul(ch, sg * vu)), q * e.lift), mul(add(mul(up, vu), mul(ch, vc)), -q * e.drag)), q * 6 * f.share, up);
      if (f.curve) { wings += f.area; now.near += f.area * e.near; now.stalled += f.area * (1 - e.held); now.lift += l[1] / H; }
    }
    const k7 = 1 - Math.exp(-H * 9), was = wings || 1; if (Math.hypot(...go) < 5) now.near = now.stalled = 0; // standing still is no stall
    kept.drag += (now.drag - kept.drag) * k7; kept.lift += (now.lift - kept.lift) * k7; kept.near += (now.near / was - kept.near) * k7 * 3; kept.stalled += (now.stalled / was - kept.stalled) * k7;
    for (const b of this.balloons) { const s = S[b.body], at = world(s, b.at), up: V3 = [0, b.lift * floatAt(at[1]) * H, 0]; push(s, at, up); note(b.body, b.uid, -1, at, up);
      // Air holds a balloon back as it rises or sinks, so a loose one drifts up instead of shooting off.
      s.v = [s.v[0], s.v[1] / (1 + 1.2 * s.air * Math.abs(s.v[1]) * H * s.im), s.v[2]]; }

    this.guns.before(S, push, note, H); this.rockets.before(S, push, note, H, input); this.works.before(all, S, row, ch => pressed(input, ch), H);
    // Machines with hinges, servos, shocks, racks or slewing rings solve all their joints exactly; see solver.ts.
    const rigid: Row[] = [], exact = this.works.rams.size > 0 || this.shocks.length > 0 || this.links.length > 0 || this.joints.some(j => j.j.kind === 'hinge' || j.j.kind === 'servo' || carries(j.j.part));
    const firm = (r: Row, give = 1e-5) => { if (!exact || rigid.length >= MOST_EXACT) return; r.gamma += give / (r.k || 1); rigid.push(rows.pop()!); };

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
        const own = hands.get(j.part.uid), ch = own === undefined ? j.part.channel : 'a', held = own ?? pressed(input, ch);
        const v = S[m.main].v, far = ch === 'steer' ? Math.min(js.most, this.steerMost(len([v[0], 0, v[2]]))) : js.most; // the same help as the steering hub
        const most = SERVO_SPEED * (ch === 'steer' ? steerPace(len([v[0], 0, v[2]])) : 1) * H, move = clamp(held * js.sign * far - js.goal, -most, most); js.goal += move;
        twist(ax, { bias: clamp((js.value - js.goal) * 24, -6, 6) - move / H, lo: -SERVO_TORQUE * H, hi: SERVO_TORQUE * H });
      } else if (j.kind === 'turn') {
        firm(point(ax));
        const ring = isRing(j.part), most = (ring ? RING_HOLD : HOLD) * H; if (ring) rub[j.node] += RING_RUB;
        const goal = this.angle[j.node] - js.offset, err = js.value - goal;
        if (Math.abs(err) > 0.5) js.offset += Math.sign(-err) * (Math.abs(err) - 0.5); // clutch slips rather than breaks
        twist(ax, { bias: clamp(err, -0.5, 0.5) * 12, lo: -most, hi: most }, j.node, -1);
      } else if (j.part.id === 'piston') this.works.ram(js, ax, hands.get(j.part.uid) ?? pressed(input, j.part.channel), point, twist, r => firm(r as Row), H);
      else if (defOf(j.part).glides) glides(js.value, m.travel.get(j.part.uid), ax, firm, point, twist, H);
      else if (j.node < 0) slides(js.value, ax, firm, point, twist); // a recoil slide
      else {
        twist(ax);
        const lead = SLIDE_LEAD * signOf(j.dir), goal = this.angle[j.node] * lead - js.offset, err = js.value - goal;
        if (Math.abs(err) > 0.3) js.offset += Math.sign(-err) * (Math.abs(err) - 0.3);
        point(ax, { bias: clamp(err, -0.3, 0.3) * 12, lo: -HOLD * H, hi: HOLD * H }, j.node, -lead);
        if (js.value < 0.05) point(ax, { bias: js.value / H * 0.2, lo: 0 });
        if (js.value > SLIDE_TRAVEL - 0.05) point(ax, { bias: (js.value - SLIDE_TRAVEL) / H * 0.2, hi: 0 });
      }
    }

    this.racks.step(S, row, this.angle, j => this.joints.find(x => x.j === j)?.value ?? 0, H);

    // ---- links ---------------------------------------------------------------------------------
    const bars: [LinkState, Row][] = [];
    for (const k of this.links) {
      const { a, b, pin } = k.l, A = S[a], B = S[b], pa = world(A, k.la), pb = world(B, k.lb), d = norm(sub(pb, pa)), ra = sub(pa, A.com), rb = sub(pb, B.com), fix = (e: number) => clamp((e * LINK_FIX) / H, -4, 4);
      // Ends on something that spins fast move along a curve, so look half a step ahead or the bar would be too long all the time.
      const curve = (s: BodyState, r: V3) => cross(s.w, cross(s.w, r)), v = sub(add(B.v, cross(B.w, rb)), add(A.v, cross(A.w, ra))), aside = sub(v, mul(d, dot(v, d)));
      const bend = clamp((dot(d, sub(curve(B, rb), curve(A, ra))) + dot(aside, aside) / k.length) * H / 2, -4, 4);
      k.now = len(sub(pb, pa)); const bar = row(a, mul(d, -1), mul(cross(ra, d), -1), b, d, cross(rb, d), -1, 0, { bias: fix(k.now - k.length) + bend }); bars.push([k, bar]); firm(bar, GIVE);
      if (!pin) continue;
      const n = qrot(A.q, pin), nb = qrot(B.q, pin), lean = cross(n, nb), far = sub(pb, A.com), t1 = norm(cross(n, Math.abs(n[1]) < 0.8 ? [0, 1, 0] : [1, 0, 0])), t2 = cross(n, t1);
      firm(row(a, mul(n, -1), mul(cross(far, n), -1), b, n, cross(rb, n), -1, 0, { bias: fix(dot(n, sub(pb, pa)) - k.aside) }), GIVE);
      for (const t of [t1, t2]) firm(row(a, ZERO, mul(t, -1), b, ZERO, t, -1, 0, { bias: fix(dot(lean, t)) }), GIVE);
      row(a, ZERO, mul(n, -1), b, ZERO, n, -1, 0, { gamma: 1 / (H * 0.6) }); // the pins rub a little, like a hinge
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
    const pulls: [Hold, V3, Row[]][] = [];
    holds.forEach((h, k) => {
      const first = rows.length;
      const a = h.mag.body, b = this.bodies.length + k, A = S[a], B = S[b], pb = world(B, h.at), err = sub(pb, world(A, h.mag.face));
      const ra = sub(pb, A.com), rb = sub(pb, B.com), wrong = h.rel ? turnBetween(qmul(A.q, h.rel), B.q) : null, mass = 1 / B.im;
      for (let i = 0; i < 3; i++) {
        const d: V3 = [0, 0, 0]; d[i] = 1;
        row(a, mul(d, -1), mul(cross(ra, d), -1), b, d, cross(rb, d), -1, 0, { bias: reel(err[i]), lo: !h.rel && i === 1 ? -3 * mass * GRAVITY * H : -STRENGTH * H, hi: STRENGTH * H });
        // A cable lifts but hardly pushes, or a low boom would press its load into the ground. Held firm it keeps its pose; dangling, the swing is only damped.
        row(a, ZERO, mul(d, -1), b, ZERO, d, -1, 0, wrong ? { bias: reel(wrong[i]), lo: -2 * STRENGTH * H, hi: 2 * STRENGTH * H } : { gamma: 1 / (H * 5 * mass) });
      }
      if (this.loads) pulls.push([h, pb, rows.slice(first)]);
    });

    // ---- tyres ---------------------------------------------------------------------------------
    const main = S[m.main], v0 = len([main.v[0], 0, main.v[2]]);
    // Rolling front wheels like to follow the way the car is going, so in a slide they turn into it by themselves.
    const slide = this.slide, follow = Math.abs(slide) < 1.2 && !input.brake ? clamp(slide * 0.9, -0.55, 0.55) * clamp((v0 - 6) / 8, 0, 1) : 0;
    if (this.odd) { this.looks++; let s = 0, n = 0; for (const w of this.wheels) if (w.steerSign) { s += w.holds; n++; } this.turns = n ? s / n : 1; } const most = 2.6 * steerPace(v0) * H, far = this.lock0; this.steer += clamp(clamp(input.steer * Math.min(far, Math.max(this.steerMost(v0), input.brake ? far / (1 + v0 * 0.022) : 0)) + follow, -far, far) - this.steer, -most - Math.abs(follow) * 4 * H, most + Math.abs(follow) * 4 * H);
    // A machine with an engine puts its brake on when it stands still. Wheels on sprung arms wait a moment, or the arms could not settle.
    this.still = !input.drive && !input.steer && !shoved && len(main.v) < 0.8 && !this.works.hauls ? this.still + H : 0;
    const own = this.engines.some(e => e.part.channel === 'drive'), parked = (w: Wheel) => own && (w.arm ? this.still > 0.6 : this.still > 0);
    this.fresh -= H;
    const mixed = this.wheels.some(w => w.steerSign || w.steered) && this.wheels.some(w => !w.steerSign && !w.steered);
    const weights: [Wheel, Row][] = [], treads: [Wheel, V3, Row[]][] = [];
    const grips: [Wheel, Row, Row, Row][] = []; // only for machines with homemade joints
    const reactions: [RAPIER_NS.RigidBody, V3, Row[]][] = [];
    const facing: V3[] = [];
    { const o = main.com; let r = 0; for (const w of this.wheels) { const c = world(S[w.body], w.centre); r = Math.max(r, Math.hypot(c[0] - o[0], c[1] - o[1], c[2] - o[2]) + w.r + 2); } this.alone = r > 0 && !this.cluttered(o, r, this.self(m.main)); }
    const sprung = new Set(this.links.flatMap(k => [k.l.a, k.l.b])); // pieces that hang on links
    for (const w of this.wheels) {
      if (w.track) continue;
      const s = S[w.body], up = qrot(s.q, [0, 1, 0]);
      let axis = qrot(s.q, w.axis), c = world(s, w.centre);
      if (w.steerSign) {
        const a = this.steer * w.steerSign, q: Quat = [up[0] * Math.sin(a / 2), up[1] * Math.sin(a / 2), up[2] * Math.sin(a / 2), Math.cos(a / 2)];
        const pivot = world(s, hubPivot(w.hub!));
        axis = qrot(q, axis); c = add(pivot, qrot(q, sub(c, pivot)));
      }
      const steers = !!w.steerSign || w.steered, held = input.brake ? braking(steers, input.steer, mixed) : parked(w) || (petrol && input.drive * (this.shifter.back ? -1 : 1) < 0) ? 0.85 : 0;
      const sunk = this.mire.near ? this.mire.wheel(w, c, axis, s.v, H) : null, { hold, drag } = sunk ? SUNK : soil(c[0], c[1] - w.r, c[2], w.load / GRAVITY / (w.r * w.r * w.wide * w.tyre.foot)), T = w.tyre; if (T !== TYRES.all && ((this.looks + w.part.uid) & 7) === 0) { const on = groundSeen(c[0], c[1] - w.r, c[2]); soil(c[0], c[1] - w.r, c[2]); w.holds = T.holds[crag.on && crag.rock > 0.5 ? (crag.slick ? 'slick' : 'rock') : surfaceOf(on)]; } if (sunk && w.grounded) rub[w.node] += sunk.churn * w.press * w.r;
      { const t = ((held ? held * hold * (sunk ? 1 : w.holds) : w.grounded ? ROLLING * (drag + T.roll - 1) + T.fast * Math.abs(speed[w.node] * w.r) : 0) * Math.max(w.press, held ? w.load * 0.5 : 0)) * w.r; rub[w.node] += t; }
      const hits = this.touch(c, axis, w, sunk);
      if (w.arm && sprung.has(w.body)) w.scuff = hits.length ? w.scuff - H : Math.min(SCUFF, Math.max(0, w.scuff) + H * 4);
      w.grounded = hits.length > 0; w.slip = 0; for (const h of hits) if (h.n[1] > 0.5) facing.push(h.n);
      let lift = 0; if (sunk && hits.length) this.mire.holds(sunk, c, axis, w.r, (d, at, lo, hi) => { const q = row(w.body, d, cross(sub(at, s.com), d), -1, ZERO, ZERO, -1, 0, { lo: lo * H, hi: hi * H }); if (this.loads) treads.push([w, at, [q]]); });
      for (const h of hits) {
        const q = add(c, mul(h.n, -(w.r - h.pen))), p = h.off ? add(q, mul(axis, h.off)) : q, r = sub(p, s.com);
        const gamma = 1 / (H * (w.damp + H * w.stiff)), n = h.n;
        const nr = row(w.body, n, cross(r, n), -1, ZERO, ZERO, -1, 0, { gamma, bias: -(h.pen + bumpStop(h.pen, w.reach)) * w.stiff * H * gamma, lo: 0 }); weights.push([w, nr]);
        const roll = cross(n, axis), grip = len(roll);
        if (grip < 0.2) { if (this.loads) treads.push([w, p, [nr]]); continue; }
        const f = norm(roll), side = cross(f, n);
        // Driven through a universal joint, the wheel pushes back on the engine's side of the joint and not on the arm that carries it.
        const from = m.drivenFrom.get(w.node) ?? -1, other = from >= 0 ? qrot(S[from].q, w.axis) : ZERO, twist = from >= 0 ? mul(add(axis, other), (w.r * grip) / Math.max(0.5, 1 + dot(axis, other))) : ZERO;
        const v = add(s.v, cross(s.w, r)), roll1 = dot(f, v), along = Math.abs(roll1 + speed[w.node] * w.r * grip), across = Math.abs(dot(side, v)), peak = steers ? STEER_GRIP : GRIP, slip = Math.hypot(along, across);
        const soft = give(w.press, peak, along, across, Math.abs(roll1)), fresh = this.fresh > 0 || w.scuff > 0 ? (w.arm && sprung.has(w.body) ? 15 : 1) / (w.load * H) : 0;
        const fr = row(w.body, f, sub(cross(r, f), twist), from, ZERO, twist, w.node, w.r * grip, { gamma: from >= 0 && this.fresh > 0 ? fresh : soft.pull / H, normal: nr, mu: bite(GRIP, slip) * (h.hold ?? hold * w.holds) });
        // Standing still, a wheel on an arm remembers its spot. The weight on a splayed arm would otherwise edge it outwards.
        if (!w.arm || Math.abs(roll1) > 0.15 || fresh || (w.spot && len(sub(p, w.spot)) > 0.06)) w.spot = null; else w.spot ??= p;
        const sr = row(w.body, side, cross(r, side), -1, ZERO, ZERO, -1, 0, { gamma: w.arm && fresh ? fresh : (soft.side * T.wallow) / H, bias: w.spot ? dot(side, sub(p, w.spot)) * 4 : 0, normal: nr, along: fr, mu: bite(peak, slip) * (h.hold ?? hold * w.holds) });
        if (exact) grips.push([w, nr, fr, sr]);
        if (h.body) reactions.push([h.body, p, [nr, fr, sr]]);
        if (this.loads) treads.push([w, p, [nr, fr, sr]]);
        lift = Math.max(lift, h.pen * Math.max(0, dot(n, up)));
        w.slip = Math.max(w.slip, slip); if (sunk) sunk.slip += ((h.hold === sunk.hold || hits.length < 2 ? along : 0) - sunk.slip) * 0.12;
      }
      w.lift = w.hub ? w.lift + (Math.min(lift, w.reach) - w.lift) * 0.35 : 0;
    }

    if (this.treads.list.length) facing.push(...this.treads.meet(this, S, D, rub, input.brake || own && this.still > (exact ? 0.6 : 0) || petrol && input.drive * (this.shifter.back ? -1 : 1) < 0 ? 0.85 : 0, H));

    // ---- the frame in the mud --------------------------------------------------------------------
    const bogged: Row[] = []; for (const { body, p, n, pen, firm, rub: mu } of this.mire.lies(S, qrot)) {
      const ra = sub(p, S[body].com), gamma = 1 / (H * (firm * 0.2 + H * firm)), on = (d: V3, o: Partial<Row>) => row(body, d, cross(ra, d), -1, ZERO, ZERO, -1, 0, o), nr = on(n, { gamma, bias: -pen * firm * H * gamma, lo: 0 }); on([1, 0, 0], { normal: nr, mu }); on([0, 0, 1], { normal: nr, mu }); bogged.push(nr);
    }

    // ---- pieces on links that lie against something ----------------------------------------------
    // The physics engine knows nothing of links: a light arm caught under a heavy frame would be stopped alone and its links squeezed. So these touches are solved here, with the links.
    const presses: [number, number, Row, V3, number][] = [], lain: Sim['lain'] = [];
    const props = this.works.braced(), rests = props.length ? new Set([...sprung, ...props]) : sprung; for (const i of rests) if (i !== m.main || props.length) for (const { p, n, gap, other, to } of this.leaning(i, rests)) {
      const s = S[i], ra = sub(p, s.com), t1 = norm(cross(n, Math.abs(n[1]) < 0.8 ? [0, 1, 0] : [1, 0, 0])), t2 = cross(n, t1), rb = other >= 0 ? sub(p, S[other].com) : ZERO, on = (d: V3, o: Partial<Row>) => row(i, d, cross(ra, d), other, mul(d, -1), mul(cross(rb, d), -1), -1, 0, o);
      const nr = on(n, { bias: gap > 0 ? (props.length ? Math.max(gap * 12, (gap - 0.02) / H) : gap / H) : Math.max(-0.8, gap * 12), lo: 0 }), rs = [nr, on(t1, { normal: nr, mu: 0.45 }), on(t2, { normal: nr, mu: 0.45 })]; presses.push([i, other, nr, p, to]); lain.push([i, to, p, rs]);
    }

    this.under = facing.length ? norm(facing.reduce(add, [0, 0.01, 0])) : [0, 1, 0];
    rub.forEach((t, node) => shaft(node, { lo: -t * H, hi: t * H }));

    // A worm feels none of what its gear pushes with: rubbing in the thread takes exactly that much, and never more, so it cannot be driven back.
    for (const l of this.worms) {
      const load = [...rows, ...this.treads.pulls as Row[]].filter(r => r.J && l.beyond.has(r.node)), r = shaft(l.node, {});
      if (r.W) r.holds = load.map(o => [o, o.J!.reduce((s, x, i) => s + x * r.W![i], 0) * r.k]);
    }

    // ---- solve everything together ---------------------------------------------------------------
    for (const s of S) { s.v = [s.v[0], s.v[1], s.v[2]]; s.w = [s.w[0], s.w[1], s.w[2]]; } // from here on they change in place, and somebody may still hold the old ones
    const q = D.q, joined = rigid.length ? block(rigid, S) : null;
    const add1 = (r: Row, d: number) => {
      if (r.a >= 0) { const s = S[r.a]; shove(s.v, r.la, d * s.im); shove(s.w, r.ia, d); }
      if (r.b >= 0) { const s = S[r.b]; shove(s.v, r.lb, d * s.im); shove(s.w, r.ib, d); }
      if (r.W) for (let i = 0; i < q.length; i++) q[i] += r.W[i] * d;
    };
    // Start from how each tyre was gripping a moment ago. From nothing, arms splayed against the ground would keep creeping outwards.
    for (const [w, ...rs] of grips) {
      const old = this.gripped.find(g => g[0] === w && dot(g[1].la, rs[0].la) > 0.97);
      if (old) rs.forEach((r, i) => { r.lam = (old[i + 1] as Row).lam; add1(r, r.lam); });
    }
    this.gripped = grips;
    // The same goes for a piece on links that lies against something: rubbing found anew each step falls a little short, and the machine would sink and drift for ever.
    for (const [i, to, p, rs] of lain) {
      const at = this.lain.findIndex(o => o[0] === i && o[1] === to && len(sub(o[2], p)) < 0.1 && dot(o[3][0].la, rs[0].la) > 0.97); if (at < 0) continue;
      const [old] = this.lain.splice(at, 1); rs.forEach((r, k) => { r.lam = old[3][k].lam; add1(r, r.lam); });
    }
    this.lain = lain;
    this.treads.start(S, q);
    if (grips.length || lain.length) joined?.();
    const packed = pack(rows, S, q.length); for (let it = 0; it < this.rounds; it++) { sweep(rows, packed, S, q); this.treads.solve(q); joined?.(); }

    all.forEach((b, i) => {
      const { v, w } = S[i];
      b.setLinvel({ x: v[0], y: v[1] + GRAVITY * H, z: v[2] }, true); b.setAngvel({ x: w[0], y: w[1], z: w[2] }, true);
    });
    for (const [b, p, rs] of reactions) { const j = rs.reduce((t, r) => add(t, mul(r.la, -r.lam)), ZERO); b.applyImpulseAtPoint({ x: j[0], y: j[1], z: j[2] }, { x: p[0], y: p[1], z: p[2] }, true); }
    for (const w of this.wheels) if (!w.track) { const n = weights.reduce((t, [k, r]) => (k === w ? t + r.lam / H : t), 0); w.press += (n - w.press) * 0.3; }
    for (const n of bogged) this.mire.lying += n.lam / H;
    if (this.treads.list.length) this.treads.after(H, this.loads && note);
    const sum = (rs: Row[], part: 'lb' | 'ab') => rs.reduce((t, r) => add(t, mul(r[part], r.lam / H)), ZERO);
    for (const [j, pushes, twists] of felt) { j.force = sum(pushes, 'lb'); j.twist = sum(twists, 'ab'); }
    this.racks.after(H);
    for (const [k, r] of bars) k.force = r.lam / H;
    for (const [k, rs] of springs) k.force = rs.reduce((t, r) => t + r.lam / H, 0);
    for (const [w, p, rs] of treads) note(w.body, w.part.uid, w.node, p, rs.reduce((t, r) => add(t, mul(r.la, r.lam)), ZERO));
    for (const [h, p, rs] of pulls) note(h.mag.body, h.mag.part.uid, -1, p, rs.reduce((t, r) => add(t, mul(r.la, r.lam)), ZERO), rs.reduce((t, r) => (len(r.la) ? t : add(t, mul(r.aa, r.lam))), ZERO));
    this.works.felt(note, H); const after = D.speeds();
    after.forEach((w, i) => { this.angle[i] += w * H; });
    const heard = [this.turned, ways.own]; ways.own?.clear(); for (const t of heard) if (t) { if (!t.steps++) t.was = speed; t.now = after; for (const r of [...rows, ...this.treads.pulls as Row[]]) if (r.J && r.lam) { const x = (r.lam / H) * r.coef; t.add(r.node, x); if (r.other !== undefined) t.add(r.other, -x); } }
    for (const [uid, r] of catching) {
      const p = r.other!; this.turned?.slip(uid, r.lam / H); if (Math.abs(after[r.node] - after[p]) < 0.05 && Math.abs(r.lam) < r.hi * 0.98) this.lock(uid); // both sides turn alike now, so nothing jumps
    }
    if (ways.list.length) {
      const joined = ways.list.filter(f => D.clutches.get(f.part.uid)), changed = ways.after(D, H, new Map(pawls.map(([u, r]) => [u, r.lam / H])), this.closing);
      if (this.turned) { for (const f of joined) { const t = ways.torque.get(f.part.uid)! * ways.sense.get(f.part.uid)!; this.turned.add(f.out, t); this.turned.add(f.into, -t); } for (const f of ways.list) this.turned.slip(f.part.uid, ways.torque.get(f.part.uid)! * ways.sense.get(f.part.uid)!); }
      if (changed) D.rebuild(); for (const [u, r] of pawls) if (this.closing.has(u) && Math.abs(after[r.node] - after[r.other!]) < 0.05 && r.lam > r.lo * 0.98) this.lock(u);
    }
    for (const [e, r, dir] of engineRows) {
      e.give = dir ? r.lam / H * dir : 0; e.speed = dir ? after[e.node] * dir : Math.abs(after[e.node]);
      if (dir) e.load = Math.abs(e.load) * (0.3 + 0.7 * clamp(Math.abs(r.lam) / H / reach(rated(e), Math.abs(e.speed)), 0, 1)); // how hard it works, for the ear and the smoke
    }
    const ties = this.ties(), tied = all.map((_, i) => ties[i] ?? ties[m.main]); // what it holds belongs to it
    if (!this.host) this.ridge.tick(H, GRAVITY); this.advance(); const spared = this.breaks.after(all, S, [...this.props.map(p => p.body), ...this.guns.bodies()], presses.flatMap(([i, , r, at, to]) => (r.lam > 0 ? [{ i, at, away: mul(r.la, -1), j: r.lam, to }] : [])), tied); // a blow that broke something was given back
    this.hit = this.bodies.map((b, i) => { const v = b.linvel(), u = (spared ?? S)[i].v, k = b.mass() / H; return [(v.x - u[0]) * k, (v.y - u[1]) * k, (v.z - u[2]) * k]; }); if (!spared) for (const [a, b, r] of presses) { this.hit[a] = add(this.hit[a], mul(r.la, r.lam / H)); if (b >= 0) this.hit[b] = add(this.hit[b], mul(r.lb, r.lam / H)); } this.struck = this.hit.map(len);
    this.grip.tick(H); this.works.after(H); this.guns.after(H); this.rockets.after(H); if (!this.host) this.range.tick();

    for (const js of this.joints) {
      const A = this.pose(js.j.a), B = this.pose(js.j.b);
      if (js.j.kind !== 'slide') {
        const rel = qmul(qinv(A.q), B.q), a = 2 * Math.atan2(dot([rel[0], rel[1], rel[2]], js.axis), rel[3]);
        js.value += Math.atan2(Math.sin(a - js.value), Math.cos(a - js.value));
      } else js.value = dot(qrot(qinv(A.q), sub(add(B.p, qrot(B.q, js.anchor)), add(A.p, qrot(A.q, js.anchor)))), js.axis);
    }
  }

  /** Where a piece lies against the ground or another piece of the machine: the place, the way out and the gap. The deepest few are enough. */
  private leaning(i: number, sprung: Set<number>) {
    const { world } = this, b = this.bodies[i], out: { p: V3; n: V3; gap: number; other: number; to: number }[] = [];
    for (let k = 0; k < b.numColliders(); k++) { const c = b.collider(k); if (!c.collisionGroups()) continue;
      world.contactPairsWith(c, o => {
        const q = o.parent(), other = q ? this.bodies.findIndex(x => x.handle === q.handle) : -1; if (q && other < 0 && !q.isFixed() || other >= 0 && sprung.has(other) && (i === this.m!.main || other < i && other !== this.m!.main)) return; // props look after themselves, and two pieces count once
        world.contactPair(c, o, (man, flipped) => { const v = man.normal(), s = flipped ? 1 : -1, n: V3 = [v.x * s, v.y * s, v.z * s]; for (let j = 0; j < man.numSolverContacts(); j++) { const x = man.solverContactPoint(j), gap = man.solverContactDist(j); if (x && gap < 0.3) out.push({ p: [x.x, x.y, x.z], n, gap, other, to: o.handle }); } });
      });
    }
    out.sort((a, b) => a.gap - b.gap); return this.works.rams.size ? corners(out, this.lain.flatMap(l => (l[0] === i ? [l[2]] : []))) : out.slice(0, 6);
  }

  /**
   * Is there anything but the land itself within `r` of this place that a tyre could touch? Where there is not, a ray that ends above the highest ground
   * near by need not be sent at all, and most of those round a tyre do.
   */
  private cluttered(c: V3, r: number, own: RAPIER_NS.RigidBody | undefined): boolean {
    const { world, R } = this, field = R.ShapeType.HeightField;
    return !!world.intersectionWithShape({ x: c[0], y: c[1], z: c[2] }, { x: 0, y: 0, z: 0, w: 1 }, new R.Ball(r), undefined, RAY, undefined, own, o => o.shapeType() !== field || o.translation().y !== 0 || o.rotation().w !== 1); // the land lies level, at height nought
  }
  /** What rays from this piece have to pass over. Rays of the player's machine never meet it anyway. */ self(body: number) { return this.host ? this.bodies[body] : undefined; }
  /** counts steps, so that each wheel with another tyre looks at its ground in its own turn */ private looks = 0; private odd = false;
  /** What stands round the whole machine in this step: nothing, for most of the time. */ private alone = false;
  /** Nothing solid is higher than this round a place, as far as `r`, but for the piece `body` itself. */
  clear(c: V3, r: number, body: number): number { return this.alone || !this.cluttered(c, r + 0.05, this.self(body)) ? crest(c[0] + frame.x, c[2] + frame.z, r) + 0.05 : Infinity; }
  /** Feel for the ground all round a tyre; returns up to two distinct contacts. */
  private touch(c: V3, axis: V3, w: Wheel, sunk: Sunk | null = null) {
    const down: V3 = [0, -1, 0], flat = sub(down, mul(axis, dot(down, axis)));
    if (len(flat) < 0.25) return []; const top = this.clear(c, w.r, w.body);
    const d0 = norm(flat), d1 = cross(axis, d0), hits: { n: V3; pen: number; body: RAPIER_NS.RigidBody | null; /** grip in mud, or on what lies in it */ hold?: number; /** how far from the middle plane */ off?: number }[] = [];
    const cast = (d: V3) => {
      if (c[1] + Math.min(0, d[1] * w.r) > top) return null; const h = this.world.castRayAndGetNormal(new this.R.Ray({ x: c[0], y: c[1], z: c[2] }, { x: d[0], y: d[1], z: d[2] }), w.r, true, undefined, RAY, undefined, this.self(w.body));
      if (!h || h.timeOfImpact < 1e-4) return null;
      const n: V3 = [h.normal.x, h.normal.y, h.normal.z], b = h.collider.parent();
      return { n, pen: w.r - h.timeOfImpact, body: b?.isDynamic() ? b : null };
    };
    if (w.planes) this.broad(c, axis, w, d0, d1, top, hits); else for (let i = -5; i <= 5; i++) {
      const C = COS[i + 5], s = SIN[i + 5], h = cast([d0[0] * C + d1[0] * s, d0[1] * C + d1[1] * s, d0[2] * C + d1[2] * s]);
      if (!h) continue;
      // Push back along the spoke, not the face normal, so tyres roll over edges.
      const spoke: V3 = [d0[0] * -C + d1[0] * -s, d0[1] * -C + d1[1] * -s, d0[2] * -C + d1[2] * -s];
      if (dot(h.n, spoke) < 0.25) continue;
      const inPlane = sub(h.n, mul(axis, dot(h.n, axis))), square = len(inPlane) > 0.3 ? cast(mul(norm(inPlane), -1)) : null;
      const best = square && square.pen >= h.pen - 1e-3 ? { ...square, n: norm(inPlane) } : { ...h, n: spoke };
      hits.push(best);
    }
    if (sunk) { for (const h of hits) h.hold = Math.max(0.6, sunk.hold); const h = this.mire.under(sunk, c, axis, w.r); if (h) hits.push({ ...h, body: null, hold: sunk.hold }); } // the mud itself, and wet tyres on whatever is hard
    hits.sort((a, b) => b.pen - a.pen);
    const out: typeof hits = [];
    for (const h of hits) if (out.length < 2 && out.every(o => dot(o.n, h.n) < 0.75)) out.push({ ...h, pen: Math.min(h.pen, w.reach) });
    return out;
  }
  /** The same for a broad wheel: in three planes side by side and at closer steps. What pushes from nearly the same way counts as one contact, as far to the side as it lies on the whole, so a broad wheel stands by itself and tips when only its edge has something under it. */
  private broad(c: V3, axis: V3, w: Wheel, d0: V3, d1: V3, top: number, hits: { n: V3; pen: number; body: RAPIER_NS.RigidBody | null; hold?: number; off?: number }[]) {
    const all: { n: V3; pen: number; body: RAPIER_NS.RigidBody | null; off: number }[] = [], self = this.self(w.body), turns = Math.ceil(1.85 / STRIDE);
    for (const off of w.planes!) for (let i = -turns; i <= turns; i++) {
      const a = i * STRIDE, C = Math.cos(a), s = Math.sin(a), d: V3 = [d0[0] * C + d1[0] * s, d0[1] * C + d1[1] * s, d0[2] * C + d1[2] * s], o: V3 = [c[0] + axis[0] * off, c[1] + axis[1] * off, c[2] + axis[2] * off]; if (o[1] + Math.min(0, d[1] * w.r) > top) continue;
      const h = this.world.castRayAndGetNormal(new this.R.Ray({ x: o[0], y: o[1], z: o[2] }, { x: d[0], y: d[1], z: d[2] }), w.r, true, undefined, RAY, undefined, self); if (!h || h.timeOfImpact < 1e-4 || -(h.normal.x * d[0] + h.normal.y * d[1] + h.normal.z * d[2]) < 0.25) continue;
      const b = h.collider.parent(), flat = sub([h.normal.x, h.normal.y, h.normal.z], mul(axis, h.normal.x * axis[0] + h.normal.y * axis[1] + h.normal.z * axis[2])), l = len(flat), lean = l > 0.3 ? -dot(flat, d) / l : 0; // on level ground between two rays the nearest point is straight against its face
      const gap = h.timeOfImpact * lean, pen = lean > 0.93 && w.r - gap > 0 ? w.r - gap : w.r - h.timeOfImpact; all.push({ n: lean > 0.93 ? mul(flat, 1 / l) : mul(d, -1), pen, body: b?.isDynamic() ? b : null, off });
    }
    all.sort((a, b) => b.pen - a.pen);
    for (const h of all) { if (hits.length > 3 || hits.some(o => dot(o.n, h.n) > 0.75)) continue; const at = w.planes!.map(off => all.reduce((p, o) => (o.off === off && dot(o.n, h.n) > 0.9 ? Math.max(p, o.pen) : p), 0)), sum = at.reduce((s, p) => s + p, 0); hits.push({ ...h, off: at.reduce((s, p, i) => s + p * w.planes![i], 0) / (sum || 1) }); }
  }
}

const scaled = (l: readonly number[], k: number) => { const n = l.length, out: number[] = new Array(n); for (let i = 0; i < n; i++) out[i] = l[i] * k; return out; };
/** `v` and so much of `d`, in place. */
const shove = (v: V3, d: V3, k: number) => { v[0] += d[0] * k; v[1] += d[1] * k; v[2] += d[2] * k; };
/** The rows are gone through two dozen times in every step, so what does not change meanwhile is laid out in one line first. */
const WIDTH = 23; let lanes = new Float64Array(0);
function pack(rows: Row[], S: BodyState[], dof: number): Float64Array {
  const wide = WIDTH + 2 * dof, n = rows.length * wide; if (lanes.length < n) lanes = new Float64Array(n * 2); const f = lanes; let o = 0;
  for (const r of rows) {
    const put = (at: number, v: V3) => { f[o + at] = v[0]; f[o + at + 1] = v[1]; f[o + at + 2] = v[2]; };
    put(0, r.la); put(3, r.aa); put(6, r.ia); put(9, r.lb); put(12, r.ab); put(15, r.ib); f[o + 18] = r.a < 0 ? 0 : S[r.a].im; f[o + 19] = r.b < 0 ? 0 : S[r.b].im; f[o + 20] = r.bias; f[o + 21] = r.gamma; f[o + 22] = r.k;
    if (r.J) for (let i = 0; i < dof; i++) { f[o + WIDTH + i] = r.J[i]; f[o + WIDTH + dof + i] = r.W![i]; } o += wide;
  }
  return f;
}
/** Goes through all rows once, each giving the push that it is short of. */
function sweep(rows: Row[], f: Float64Array, S: BodyState[], q: number[]) {
  const dof = q.length, wide = WIDTH + 2 * dof; let o = 0;
  for (let n = 0; n < rows.length; n++, o += wide) {
    const r = rows[n], A = r.a >= 0 ? S[r.a] : null, B = r.b >= 0 ? S[r.b] : null, had = r.lam, J = r.J !== null; let jv = f[o + 20] + f[o + 21] * had;
    if (A !== null) { const { v, w } = A; jv += f[o] * v[0] + f[o + 1] * v[1] + f[o + 2] * v[2] + (f[o + 3] * w[0] + f[o + 4] * w[1] + f[o + 5] * w[2]); }
    if (B !== null) { const { v, w } = B; jv += f[o + 9] * v[0] + f[o + 10] * v[1] + f[o + 11] * v[2] + (f[o + 12] * w[0] + f[o + 13] * w[1] + f[o + 14] * w[2]); }
    if (J) for (let i = 0, j = o + WIDTH; i < dof; i++) jv += f[j + i] * q[i];
    let { lo, hi } = r;
    if (r.normal !== undefined) {
      let lim = r.mu! * r.normal.lam; if (r.along !== undefined) lim *= Math.sqrt(Math.max(0.3, 1 - (r.along.lam / (lim || 1)) ** 2)); r.lo = lo = -lim; r.hi = hi = lim;
    }
    if (r.holds !== undefined) { let t = 0; for (const [row, k] of r.holds) t += row.lam * k; r.lo = lo = Math.min(0, -t) - 4 * H; r.hi = hi = Math.max(0, -t) + 4 * H; }
    const next = clamp(had - jv * f[o + 22], lo, hi), d = next - had; r.lam = next; if (!d) continue;
    if (A !== null) { const { v, w } = A, k = d * f[o + 18]; v[0] += f[o] * k; v[1] += f[o + 1] * k; v[2] += f[o + 2] * k; w[0] += f[o + 6] * d; w[1] += f[o + 7] * d; w[2] += f[o + 8] * d; }
    if (B !== null) { const { v, w } = B, k = d * f[o + 19]; v[0] += f[o + 9] * k; v[1] += f[o + 10] * k; v[2] += f[o + 11] * k; w[0] += f[o + 15] * d; w[1] += f[o + 16] * d; w[2] += f[o + 17] * d; }
    if (J) for (let i = 0, j = o + WIDTH + dof; i < dof; i++) q[i] += f[j + i] * d;
  }
}

/** Prepares a set of two-way rows to be satisfied all together; call the result to do it. */
/**
 * How much every link gives, as a part of how easily its two pieces move. Links are often held twice over: two side by side
 * and pins as well. Each says a hair's breadth something else, and without give they fight over it with forces that grow without end,
 * until the light pieces between them are flung away. With it they share the load, and a bar is off by a few thousandths of a stud.
 */
const GIVE = 0.02;
function block(rows: Row[], S: BodyState[]) {
  const n = rows.length, A = new Float64Array(n * n), b = new Float64Array(n);
  for (let i = 0; i < n; i++) { const r = rows[i], ra = r.a, rb = r.b; for (let j = 0; j <= i; j++) {
    const s = rows[j], sa = s.a, sb = s.b; if (i !== j && ra !== sa && ra !== sb && rb !== sa && rb !== sb) continue; let x = 0;
    if (ra === sa) x += S[ra].im * dot(r.la, s.la) + dot(r.aa, s.ia);
    if (ra === sb) x += S[ra].im * dot(r.la, s.lb) + dot(r.aa, s.ib);
    if (rb === sa) x += S[rb].im * dot(r.lb, s.la) + dot(r.ab, s.ia);
    if (rb === sb) x += S[rb].im * dot(r.lb, s.lb) + dot(r.ab, s.ib);
    A[i * n + j] = i === j ? x + r.gamma + 1e-9 : x;
  } }
  const solver = new Spd(A, n), f = pack(rows, S, 0).slice(0, n * WIDTH);
  return () => {
    for (let i = 0, o = 0; i < n; i++, o += WIDTH) {
      const r = rows[i], { v, w } = S[r.a], { v: u, w: t } = S[r.b];
      b[i] = -(f[o + 20] + f[o + 21] * r.lam + (f[o] * v[0] + f[o + 1] * v[1] + f[o + 2] * v[2]) + (f[o + 3] * w[0] + f[o + 4] * w[1] + f[o + 5] * w[2]) + (f[o + 9] * u[0] + f[o + 10] * u[1] + f[o + 11] * u[2]) + (f[o + 12] * t[0] + f[o + 13] * t[1] + f[o + 14] * t[2]));
    }
    solver.solve(b);
    for (let i = 0, o = 0; i < n; i++, o += WIDTH) {
      const r = rows[i], d = b[i], { v, w } = S[r.a], { v: u, w: t } = S[r.b], k = d * f[o + 18], l = d * f[o + 19]; r.lam += d;
      v[0] += f[o] * k; v[1] += f[o + 1] * k; v[2] += f[o + 2] * k; w[0] += f[o + 6] * d; w[1] += f[o + 7] * d; w[2] += f[o + 8] * d; u[0] += f[o + 9] * l; u[1] += f[o + 10] * l; u[2] += f[o + 11] * l; t[0] += f[o + 15] * d; t[1] += f[o + 16] * d; t[2] += f[o + 17] * d;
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
