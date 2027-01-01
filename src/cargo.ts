import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { Quat, V3 } from './math.ts';
import { add, clamp, cross, dot, len, mul, norm, qinv, qmul, qrot, sub } from './math.ts';
import type { Part } from './build.ts';
import { defOf, dirOf } from './build.ts';
import type { Machine } from './drivetrain.ts';
import type { Prop } from './world.ts';
import { floorAt } from './world.ts';

type Body = RAPIER_NS.RigidBody;
export interface Pose { p: V3; q: Quat }
export interface Magnet { part: Part; body: number; face: V3; dir: V3; hang: boolean }
export interface Hold { mag: Magnet; prop: number; body: Body; at: V3; up: V3; rel: Quat | null; age: number; link: RAPIER_NS.ImpulseJoint }

/** How far a magnet can feel, how hard it holds, and how long the cable is when it dangles its load. */
export const REACH = 2.2, STRENGTH = 750, CABLE = 0.4;
const LOOSE = (1 << 16) | 0xffff, HELD = (4 << 16) | 0xffff; // tyres ignore whatever is being held

/** The turn that carries unit vector a onto unit vector b. */
export function between(a: V3, b: V3): Quat {
  const d = dot(a, b);
  if (d < -0.9999) { const s = norm(cross(a, Math.abs(a[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0])); return [s[0], s[1], s[2], 0]; }
  const c = cross(a, b), l = Math.hypot(...c, 1 + d);
  return [c[0] / l, c[1] / l, c[2] / l, (1 + d) / l];
}
export const poseOf = (b: Body): Pose => { const t = b.translation(), r = b.rotation(); return { p: [t.x, t.y, t.z], q: [r.x, r.y, r.z, r.w] }; };
const xyz = (v: V3) => ({ x: v[0], y: v[1], z: v[2] });

/** Which side of a prop points most nearly along `want` (in the prop's own axes), and how far away that side is. */
function side(def: Prop, want: V3): { dir: V3; ext: number } {
  if (def.shape === 'ball') return { dir: norm(want), ext: def.size[0] };
  let k = 0;
  for (let i = 1; i < 3; i++) if (Math.abs(want[i]) > Math.abs(want[k])) k = i;
  const dir: V3 = [0, 0, 0]; dir[k] = Math.sign(want[k]) || 1;
  return { dir, ext: def.shape === 'cyl' ? def.size[k === 1 ? 1 : 0] : def.size[k] };
}

/** The machine's magnets and whatever they are holding. The holding itself is solved together with tyres and joints in sim.ts. */
export class Grip {
  magnets: Magnet[] = [];
  holds: Hold[] = [];
  /** Set when a load was torn off because it was stuck on something. */
  slipped = false;
  private R: typeof RAPIER_NS; private world: RAPIER_NS.World; private props: { def: Prop; body: Body | null }[];
  private bodies: Body[] = [];
  private parting: { link: RAPIER_NS.ImpulseJoint; t: number }[] = [];
  constructor(R: typeof RAPIER_NS, world: RAPIER_NS.World, props: { def: Prop; body: Body | null }[], also: (prop: number) => boolean = () => false) { this.R = R; this.world = world; this.props = props; this.also = also; }

  fit(m: Machine, bodies: Body[]) {
    this.bodies = bodies;
    this.magnets = m.parts.filter(p => defOf(p).magnet).map(part => {
      const dir = dirOf(part);
      return { part, body: m.bodyOf.get(part.uid)!, dir, face: add([part.pos[0], part.pos[1] + 0.5, part.pos[2]], mul(dir, 0.5)), hang: dir[1] === -1 };
    });
  }
  /** Forget everything; call before the machine's bodies are removed. */
  clear() { this.release(); for (const p of this.parting) this.world.removeImpulseJoint(p.link, true); this.parting = []; this.magnets = []; this.bodies = []; }

  face(m: Magnet): { at: V3; dir: V3 } { const { p, q } = poseOf(this.bodies[m.body]); return { at: add(p, qrot(q, m.face)), dir: qrot(q, m.dir) }; }
  heldBy(m: Magnet) { return this.holds.find(h => h.mag === m) ?? null; }
  /** Held by something that is no magnet. */ private also: (prop: number) => boolean;
  holding(prop: number) { return this.holds.some(h => h.prop === prop) || this.also(prop); }

  /** What each free magnet would pick up right now. */
  reach(): { mag: Magnet; prop: number }[] {
    const out: { mag: Magnet; prop: number }[] = [];
    for (const mag of this.magnets) {
      if (this.heldBy(mag)) continue;
      const { at, dir } = this.face(mag), root = sub(at, mul(dir, 0.5));
      let best = REACH, prop = -1;
      this.props.forEach(({ body }, i) => {
        if (!body || this.holding(i) || out.some(o => o.prop === i)) return;
        const c = body.translation(); if (Math.hypot(c.x - at[0], c.y - at[1], c.z - at[2]) > REACH + 3) return;
        const n = body.collider(0).projectPoint(xyz(at), true); if (!n) return;
        const near: V3 = [n.point.x, n.point.y, n.point.z], d = n.isInside ? 0 : len(sub(near, at));
        if (d < best && (n.isInside || dot(norm(sub(near, root)), dir) > 0.35)) { best = d; prop = i; }
      });
      if (prop >= 0) out.push({ mag, prop });
    }
    return out;
  }
  /** One key does both: let go if anything is held, otherwise pick up whatever is in reach. */
  toggle(): 'held' | 'released' | 'nothing' {
    if (this.holds.length) { this.release(); return 'released'; }
    const list = this.reach();
    for (const { mag, prop } of list) this.take(mag, prop);
    return list.length ? 'held' : 'nothing';
  }
  take(mag: Magnet, prop: number) {
    const { def, body } = this.props[prop]; if (!body) return;
    const A = poseOf(this.bodies[mag.body]), B = poseOf(body), dir = qrot(A.q, mag.dir);
    const { dir: up, ext } = side(def, qrot(qinv(B.q), mag.hang ? [0, 1, 0] : mul(dir, -1)));
    const now = qmul(qinv(A.q), B.q), rel = mag.hang ? null : qmul(between(qrot(now, up), mul(mag.dir, -1)), now);
    this.hold(mag, prop, mul(up, ext + (mag.hang ? CABLE : 0.05)), up, rel);
  }
  private hold(mag: Magnet, prop: number, at: V3, up: V3, rel: Quat | null) {
    const { R } = this, body = this.props[prop].body!, o = { x: 0, y: 0, z: 0 };
    // The pull is ours; this slack rope only tells Rapier that the load may touch the part that holds it.
    const link = this.world.createImpulseJoint(R.JointData.rope(1000, o, o), this.bodies[mag.body], body, true); link.setContactsEnabled(false);
    body.collider(0).setCollisionGroups(HELD); this.glide(prop, true);
    this.holds.push({ mag, prop, body, at, up, rel, age: 0, link });
  }
  /** Light things skim over the grass while a magnet has them, or a corner of the box would anchor a small car on every bump. Heavy loads drag. */
  private glide(prop: number, on: boolean) {
    const { def, body } = this.props[prop], c = body!.collider(0), { Min, Average } = this.R.CoefficientCombineRule; if (!def.mass || def.mass > 2.5) return;
    c.setFriction(on ? 0.08 : 0.6); c.setFrictionCombineRule(on ? Min : Average);
  }
  release(prop?: number) {
    for (const h of this.holds) if (prop === undefined || h.prop === prop) { this.glide(h.prop, false); h.body.collider(0).setCollisionGroups(LOOSE); this.parting.push({ link: h.link, t: 0.4 }); }
    this.holds = prop === undefined ? [] : this.holds.filter(h => h.prop !== prop);
  }
  /** Where the end of the cable or the contact plate is, compared with where the magnet wants it. */
  gap(h: Hold) { const { p, q } = poseOf(h.body); return sub(add(p, qrot(q, h.at)), this.face(h.mag).at); }
  tick(dt: number) {
    for (const p of this.parting) if ((p.t -= dt) <= 0) this.world.removeImpulseJoint(p.link, true);
    this.parting = this.parting.filter(p => p.t > 0);
    for (const h of [...this.holds]) {
      const g = this.gap(h); if (!h.rel) g[1] = Math.min(0, g[1]); // a slack cable is fine
      if ((h.age += dt) > 1.5 && len(g) > 2.5) { this.release(h.prop); this.slipped = true; }
    }
  }

  /** What to bring along when the machine is put down somewhere else. */
  pack() { return this.holds.map(h => ({ uid: h.mag.part.uid, prop: h.prop, at: h.at, up: h.up, rel: h.rel })); }
  /** Hang the packed load back on the freshly placed machine, lifting everything if the load would be in the ground. */
  unpack(list: ReturnType<Grip['pack']>) {
    let raise = 0;
    for (const { uid, prop, at, up, rel } of list) {
      const mag = this.magnets.find(m => m.part.uid === uid); if (!mag) continue;
      const A = poseOf(this.bodies[mag.body]), { def, body } = this.props[prop], q = rel ? qmul(A.q, rel) : qmul(A.q, between(up, [0, 1, 0]));
      const p = sub(add(A.p, qrot(A.q, mag.face)), qrot(q, at));
      body!.setTranslation(xyz(p), true); body!.setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }, true);
      body!.setLinvel({ x: 0, y: 0, z: 0 }, true); body!.setAngvel({ x: 0, y: 0, z: 0 }, true);
      this.hold(mag, prop, at, up, rel);
      const low = def.shape === 'ball' ? def.size[0] : [0, 1, 2].reduce((s, i) => { const e: V3 = [0, 0, 0]; e[i] = 1; return s + Math.abs(qrot(q, e)[1]) * (def.shape === 'cyl' ? def.size[i === 1 ? 1 : 0] : def.size[i]); }, 0);
      for (const x of [-1, 0, 1]) for (const z of [-1, 0, 1]) raise = Math.max(raise, floorAt(p[0] + x, p[2] + z) + 0.3 - (p[1] - low));
    }
    if (raise) for (const b of [...this.bodies, ...this.holds.map(h => h.body)]) { const t = b.translation(); b.setTranslation({ x: t.x, y: t.y + raise, z: t.z }, true); }
  }
}

/** Speed at which to close a gap: quick, but never a jerk. */
export const reel = (err: number) => clamp(err * 12, -4, 4);
/** The small turn left between two orientations, as a rotation vector. */
export function turnBetween(from: Quat, to: Quat): V3 { const d = qmul(to, qinv(from)), s = d[3] < 0 ? -2 : 2; return [d[0] * s, d[1] * s, d[2] * s]; }
