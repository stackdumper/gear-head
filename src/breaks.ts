import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { Quat, V3 } from './math.ts';
import { add, clamp, cross, dot, mul, qrot, sub } from './math.ts';
import { LEAFY, gone, spot } from './plants.ts';
import { frame } from './world.ts';

/** Things that give way when they are hit hard enough: lanterns, posts, fences, hedges, bushes and young trees. They are as fixed as a wall until the
 *  blow of a single moment is more than they can take. Then they fall as real bodies, and what hit them only loses the speed it took to break them. */
export type Kind = 'lantern' | 'post' | 'fence' | 'sign' | 'hedge' | 'bush' | 'tree' | 'cactus' | 'pole';
export interface Stand {
  kind: Kind; /** where its foot is in the world, and which way it faces */ x: number; y: number; z: number; yaw: number;
  /** half sizes of what can be hit: thickness, height, and length for a fence or hedge */ half: V3;
  /** how hard a blow breaks it, in mass times speed; what it weighs once it is loose */ strength: number; mass: number;
  /** size and shape of the picture, and which of its kind it is */ size: number; look: number; i: number; tint: number;
  c: RAPIER_NS.Collider;
}
export interface Fallen { s: Stand; body: RAPIER_NS.RigidBody | null; p: V3; q: Quat; age: number; solid: boolean }
export interface Snap { kind: Kind; at: V3; force: number; dir: V3; size: number }
interface State { v: V3; w: V3; im: number; com: V3 }
/** A blow by a piece that hangs on links. The simulation takes it together with the links, before the physics engine sees any of it. */
export interface Press { /** which piece */ i: number; at: V3; away: V3; j: number; /** what it lies against */ to: number }
/** So many steps a blow may be spread over; the machine is remembered as it went before all of them. */
const SPREAD = 4;

/** A trunk of this size or more never gives way, whatever hits it. In sizes of ten studs. */
const OAK = 2.25;
/** How hard a blow a tree takes, and what it weighs. Twice as thick is eight times as strong. */
export const treeStrength = (size: number) => (size >= OAK ? Infinity : 85 * size ** 3);
export const treeMass = (size: number) => 5 * size * size;
export const TAKES: Record<Exclude<Kind, 'tree'>, [strength: number, mass: number]> = { lantern: [38, 2.2], post: [34, 1.6], fence: [36, 2.2], sign: [30, 1.6], hedge: [55, 3], bush: [10, 0.8], cactus: [70, 5], pole: [240, 7] };
/** How many can lie about as real bodies at once, and how many more stay behind as pictures. */
export const LOOSE = 18, LEFT = 60;
const FIRM = (8 << 16) | 0xffff, FREE = (1 << 16) | 0xffff, CLEAR = (1 << 16) | (0xffff & ~2), HIT = (0xffff << 16) | 2, CELL = 12, G = 1 << 13;
const xyz = (v: V3) => ({ x: v[0], y: v[1], z: v[2] }), v3 = (a: { x: number; y: number; z: number }): V3 => [a.x, a.y, a.z];
const cell = (x: number, z: number) => (Math.floor(x / CELL) + G) * 4 * G + Math.floor(z / CELL) + G;

export class Breaks {
  fallen: Fallen[] = []; /** what broke since somebody last looked */ news: Snap[] = [];
  private R: typeof RAPIER_NS; private world: RAPIER_NS.World; private cells = new Map<number, Stand[]>(); private hurt = new Map<Stand, { j: number; since: number }>(); private past: { who: number; states: State[] }[] = []; private beat = 0;
  constructor(R: typeof RAPIER_NS, world: RAPIER_NS.World) { this.R = R; this.world = world; gone.clear(); }

  /** This stands here from now on, unless something broke it earlier on this outing. */
  put(s: Omit<Stand, 'c'>, solid?: RAPIER_NS.ColliderDesc): Stand | null {
    if (gone.has(spot(s.x, s.z))) return null; const { R } = this, [a, h, b] = s.half, d = solid ?? (b ? R.ColliderDesc.cuboid(a, h, b).setRotation({ x: 0, y: Math.sin(s.yaw / 2), z: 0, w: Math.cos(s.yaw / 2) }) : R.ColliderDesc.cylinder(h, a));
    const o = { ...s, c: this.world.createCollider(d.setTranslation(s.x - frame.x, s.y + h, s.z - frame.z).setFriction(0.4).setCollisionGroups(FIRM)) }, k = cell(s.x, s.z); (this.cells.get(k) ?? this.cells.set(k, []).get(k)!).push(o); return o;
  }
  /** Taken away with its piece of land, not broken. */
  lift(s: Stand) { const l = this.cells.get(cell(s.x, s.z)), i = l?.indexOf(s) ?? -1; if (i < 0) return; l!.splice(i, 1); if (!l!.length) this.cells.delete(cell(s.x, s.z)); this.hurt.delete(s); this.world.removeCollider(s.c, false); }
  /** Everything is counted from another point now; the bodies have been moved already. */
  shift(x: number, z: number) {
    for (const l of this.cells.values()) for (const s of l) s.c.setTranslation({ x: s.x - frame.x, y: s.y + s.half[1], z: s.z - frame.z });
    for (const f of this.fallen) { f.p = [f.p[0] + x, f.p[1], f.p[2] + z]; }
  }

  /** Called right after every step. `was` tells how the machine's bodies (and what it holds) moved just before it; `props` are all other things that can be knocked about. */
  after(bodies: RAPIER_NS.RigidBody[], was: State[], props: (RAPIER_NS.RigidBody | null)[], presses: Press[] = []): State[] | null {
    this.beat++; this.spared = null; for (const [s, h] of this.hurt) if ((h.j *= 0.6) < 0.3) this.hurt.delete(s);
    const seen = new Set<Stand>(), look = (x: number, z: number, r: number) => { x += frame.x; z += frame.z; for (let u = x - r; u < x + r + CELL; u += CELL) for (let w = z - r; w < z + r + CELL; w += CELL) for (const s of this.cells.get(cell(Math.min(u, x + r), Math.min(w, z + r))) ?? []) seen.add(s); };
    if (this.cells.size) {
      for (const b of bodies) { const t = b.translation(); look(t.x, t.z, 14); }
      for (const b of props) if (b?.isDynamic() && !b.isSleeping()) { const v = b.linvel(); if (v.x * v.x + v.z * v.z > 1) { const t = b.translation(); look(t.x, t.z, 5); } }
      for (const f of this.fallen) if (f.body && !f.body.isSleeping()) { const t = f.body.translation(); look(t.x, t.z, 7); }
      const pressed = (s: Stand) => +presses.some(q => q.to === s.c.handle); for (const s of presses.length ? [...seen].sort((a, b) => pressed(b) - pressed(a)) : seen) this.feel(s, bodies, was, presses);
    }
    for (const f of this.fallen) this.settle(f, bodies[0]);
    if (this.spared) this.past = []; return this.spared === was ? null : this.spared;
  }
  /** Called before anything is worked out for a step: how the machine goes now. */
  begin(bodies: RAPIER_NS.RigidBody[], now: State[]) { this.past.push({ who: bodies[0]?.handle ?? -1, states: now.map(s => ({ ...s })) }); if (this.past.length > SPREAD) this.past.shift(); }
  /** What the machine was given back in this step, if anything broke. */
  private spared: State[] | null = null;
  /** How the machine went before a blow that began at step `since`, or as long ago as is remembered. */
  private before(since: number, bodies: RAPIER_NS.RigidBody[], was: State[]): State[] {
    const p = this.past.slice(-(this.beat - since + 1)).find(q => q.who === bodies[0].handle && q.states.length === bodies.length); return p ? p.states.map((s, i) => ({ ...was[i], v: s.v, w: s.w })) : was;
  }

  private feel(s: Stand, bodies: RAPIER_NS.RigidBody[], was: State[], presses: Press[]) {
    let sum = 0, most = 0, who: RAPIER_NS.RigidBody | null = null, at: V3 = [0, 0, 0], away: V3 = [0, 0, 0]; const { world } = this;
    world.contactPairsWith(s.c, o => { const b = o.parent(); if (!b?.isDynamic()) return; world.contactPair(s.c, o, (m, flipped) => {
      let j = 0; for (let i = 0; i < m.numContacts(); i++) j += m.contactImpulse(i); if (!j) return; const n = m.normal(), k = flipped ? 1 : -1; sum += j; away = add(away, mul([n.x * k, 0, n.z * k], j));
      if (j > most) { most = j; who = b; const p = m.numSolverContacts() ? m.solverContactPoint(0) : null; at = p ? v3(p) : v3(o.translation()); }
    }); });
    let linked = 0; for (const q of presses) if (q.to === s.c.handle) { linked += q.j; sum += q.j; away = add(away, mul([q.away[0], 0, q.away[2]], q.j)); if (q.j > most) { most = q.j; who = bodies[q.i]; at = q.at; } }
    if (!who || !sum) return; const h = this.hurt.get(s) ?? { j: 0, since: this.beat }; h.j += sum; this.hurt.set(s, h); if (h.j < s.strength) return;
    this.fell(s, who, at, away, linked ? h.j : sum, bodies,
      this.spared ? bodies.map((b, i) => ({ ...was[i], v: v3(b.linvel()), w: v3(b.angvel()) })) : linked ? this.before(h.since, bodies, was) : was); // the second thing broken in one step costs its own share on top
  }

  private fell(s: Stand, by: RAPIER_NS.RigidBody, at: V3, away: V3, blow: number, bodies: RAPIER_NS.RigidBody[], was: State[]) {
    const i = bodies.findIndex(b => b.handle === by.handle), st = was[i], tall = s.kind !== 'hedge' && s.kind !== 'bush', v = st ? add(st.v, cross(st.w, sub(at, st.com))) : v3(by.linvel());
    let dir: V3 = Math.hypot(v[0], v[2]) > 1 ? [v[0], 0, v[2]] : away; if (dot(dir, away) < 0) dir = away; const l = Math.hypot(dir[0], dir[2]) || 1; dir = [dir[0] / l, 0, dir[2] / l];
    const pace = Math.max(1, dot(v, dir)), heavy = s.kind === 'tree' || s.kind === 'pole' || s.kind === 'cactus';
    // It goes the way it was hit, a little faster than what hit it, so it does not hang on the bumper. A tree or a pole falls over instead.
    const flies = clamp(pace * (heavy ? 0.35 : 1.15), 1.5, 34), cost = Math.min(s.strength * 0.7 + s.mass * flies * 0.5, blow * 0.95 + s.strength * 0.3);
    if (st) this.spared ??= was; if (st) this.spare(by, i, dir, cost, pace, at, bodies, was); else by.applyImpulse(xyz(mul(dir, Math.max(0, blow - cost))), true);

    this.lift(s); gone.add(spot(s.x, s.z)); this.news.push({ kind: s.kind, at: [s.x - frame.x, s.y + Math.min(1.5, s.half[1]), s.z - frame.z], force: pace * Math.sqrt(s.mass), dir, size: s.size });
    const { R, world } = this, h = s.half[1], over = cross([0, 1, 0], dir), spin = heavy ? clamp(0.5 + pace * 0.05, 0.6, 1.7) : tall ? -clamp(pace * 0.16, 0.3, 4) : clamp(pace * 0.12, 0.2, 3);
    const lin: V3 = heavy ? add(mul(dir, spin * h * 0.8 + flies * 0.3), [0, 0.6, 0]) : add(mul(dir, flies), [0, clamp(pace * 0.28, 0.6, 7), 0]), y = s.yaw / 2;
    const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(s.x - frame.x, s.y + h + 0.05, s.z - frame.z).setRotation({ x: 0, y: Math.sin(y), z: 0, w: Math.cos(y) }).setLinvel(...lin).setAngvel(xyz(add(mul(over, spin), [0, heavy ? 0 : clamp(pace * 0.1, 0, 2), 0]))).setLinearDamping(0.12).setAngularDamping(0.7));
    world.createCollider((s.half[2] ? R.ColliderDesc.cuboid(s.half[0], h, s.half[2]) : R.ColliderDesc.cylinder(h, s.half[0])).setMass(s.mass).setFriction(0.6).setRestitution(0.1).setCollisionGroups(CLEAR), body);
    this.fallen.push({ s, body, p: [s.x - frame.x, s.y, s.z - frame.z], q: [0, Math.sin(y), 0, Math.cos(y)], age: 0, solid: false });
    const live = this.fallen.filter(f => f.body); if (live.length > LOOSE) this.rest(live[0]); if (this.fallen.length > LEFT) this.fallen.splice(0, 1).forEach(f => this.rest(f));
  }

  /** Give the machine back the way it was going, less what the thing cost it. The whole machine feels it at once, so nothing on it is wrenched. */
  private spare(by: RAPIER_NS.RigidBody, i: number, dir: V3, cost: number, pace: number, at: V3, bodies: RAPIER_NS.RigidBody[], was: State[]) {
    const main = was.reduce((a, s) => (s.im < a.im ? s : a)), swung = Math.hypot(...sub(was[i].v, main.v)) > 3; let mass = 0, mid: V3 = [0, 0, 0]; was.forEach(s => { mass += 1 / s.im; mid = add(mid, mul(s.com, 1 / s.im)); }); mid = mul(mid, 1 / mass);
    const slower = Math.min(cost / mass, pace * 0.92), r = sub(at, mid), yaw = swung ? 0 : clamp((-(r[2] * dir[0] - r[0] * dir[2]) * slower) / 14, -0.7, 0.7);
    bodies.forEach((b, k) => { const s = was[k]; if (!s) return; let v = s.v, w = s.w; if (!swung) { const o = sub(s.com, mid); v = add(sub(v, mul(dir, slower)), [yaw * o[2], 0, -yaw * o[0]]); w = add(w, [0, yaw, 0]); } else if (b === by) v = sub(v, mul(dir, Math.min(cost * s.im, pace * 0.5))); b.setLinvel(xyz(v), true); b.setAngvel(xyz(w), true); });
  }

  private settle(f: Fallen, machine: RAPIER_NS.RigidBody | undefined) {
    if (!f.body) return; f.age++; const { body } = f, q = body.rotation(), t = body.translation(); f.q = [q.x, q.y, q.z, q.w]; f.p = sub(v3(t), qrot(f.q, [0, f.s.half[1], 0]));
    if (!f.solid && f.age > 14 && (f.age + this.beat) % 5 === 0) { const c = body.collider(0); if (!this.world.intersectionWithShape(t, q, c.shape, undefined, HIT)) { c.setCollisionGroups(FREE); f.solid = true; } } // not while something is still on top of it
    if (machine && f.age % 60 === 0) { const m = machine.translation(); if (Math.hypot(m.x - t.x, m.z - t.z) > 160) this.rest(f); }
  }
  /** From now on only a picture. */
  private rest(f: Fallen) { if (f.body) this.world.removeRigidBody(f.body); f.body = null; }
}

/** What a tree is like to hit. */
export const treeStand = (x: number, y: number, z: number, size: number, look: number, turn: number, tint: number, thick: number, high: number, i = -1): Omit<Stand, 'c'> => ({ kind: 'tree', x, y, z, yaw: turn, half: [thick, high, 0], strength: treeStrength(size * (look === LEAFY ? 1 : 0.85)), mass: treeMass(size), size, look, tint, i });
export const plainStand = (kind: Exclude<Kind, 'tree'>, x: number, y: number, z: number, yaw: number, half: V3, i = -1, size = 1, look = 0, tint = 0): Omit<Stand, 'c'> => ({ kind, x, y, z, yaw, half, strength: TAKES[kind][0] * (kind === 'cactus' ? size ** 3 : size), mass: TAKES[kind][1] * size, size, look, tint, i });
