import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { Quat, V3 } from './math.ts';
import { add, clamp, cross, dot, mul, qmul, qrot, sub } from './math.ts';
import { LEAFY, ROCK, gone, spot } from './plants.ts';
import { JOBS, POND, frame, groundAt } from './world.ts';

/** Things that give way when they are hit hard enough: lanterns, posts, fences, hedges, bushes and young trees. They are as fixed as a wall until the
 *  blow of a single moment is more than they can take. Then they fall as real bodies, and what hit them only loses the speed it took to break them.
 *  Gunfire is another matter: every hit leaves its mark, so in the end it also brings down big trees and cracks rocks, which no bumper can. */
export type Kind = 'lantern' | 'post' | 'fence' | 'sign' | 'hedge' | 'bush' | 'tree' | 'cactus' | 'pole' | 'rock';
export interface Stand {
  kind: Kind; /** where its foot is in the world, and which way it faces */ x: number; y: number; z: number; yaw: number;
  /** half sizes of what can be hit: thickness, height, and length for a fence or hedge */ half: V3;
  /** how hard a blow breaks it, in mass times speed; what it weighs once it is loose */ strength: number; mass: number; /** how much gunfire it takes, all hits together */ holds: number;
  /** size and shape of the picture, and which of its kind it is */ size: number; look: number; i: number; tint: number;
  c: RAPIER_NS.Collider;
}
export interface Fallen { s: Stand; body: RAPIER_NS.RigidBody | null; p: V3; q: Quat; age: number; solid: boolean; /** half as long as it is to the touch */ h: number; /** only a picture now, but still on its way down, this fast */ tips: number | null }
export interface Snap { kind: Kind; at: V3; force: number; dir: V3; size: number; s: Stand }
/** Something was shot at and still stands. `n` is the way its surface faces, `wide` the size of the mark that is left there, or 0. */
export interface Chip { at: V3; dir: V3; n: V3; wide: number; on: 'ground' | 'hard' | Stand; /** what a blast leaves is black */ burnt: boolean; force: number; /** how much of what it can take is used up */ worn: number }
interface State { v: V3; w: V3; im: number; com: V3 }
/** A blow by a piece that hangs on links. The simulation takes it together with the links, before the physics engine sees any of it. */
export interface Press { /** which piece */ i: number; at: V3; away: V3; j: number; /** what it lies against */ to: number }
/** So many steps a blow may be spread over; the machine is remembered as it went before all of them. */
const SPREAD = 4;

/** A trunk of this size or more never gives way, whatever hits it. In sizes of ten studs. */
const OAK = 2.25;
/** How hard a blow a tree takes, and what it weighs. Twice as thick is eight times as strong. */
export const treeStrength = (size: number) => (size >= OAK ? Infinity : 85 * size ** 3);
/** The same for gunfire. A trunk is not cut through at once but chipped away, so the biggest are not that much stronger. */
export const treeHolds = (size: number) => 85 * size * size * Math.min(size, 1.2);
export const rockHolds = (size: number) => 140 * size * size;
export const treeMass = (size: number) => 5 * size * size;
export const TAKES: Record<Exclude<Kind, 'tree' | 'rock'>, [strength: number, mass: number]> = { lantern: [38, 2.2], post: [34, 1.6], fence: [36, 2.2], sign: [30, 1.6], hedge: [55, 3], bush: [10, 0.8], cactus: [70, 5], pole: [240, 7] };
/** How many can lie about as real bodies at once, and how many more stay behind as pictures. */
export const LOOSE = 18, LEFT = 90;
const FIRM = (8 << 16) | 0xffff, FREE = (1 << 16) | 0xffff, CLEAR = (1 << 16) | (0xffff & ~2), HIT = (0xffff << 16) | 2, CELL = 12, G = 1 << 13, GROUND = (1 << 16) | 0xffff, CHIPS = 48;
const xyz = (v: V3) => ({ x: v[0], y: v[1], z: v[2] }), v3 = (a: { x: number; y: number; z: number }): V3 => [a.x, a.y, a.z];
const cell = (x: number, z: number) => (Math.floor(x / CELL) + G) * 4 * G + Math.floor(z / CELL) + G;

/** Nothing comes down across these: neighbours who stand and watch, the places where they wait for something, and the ducks on the pond. */
const KEEP: [x: number, z: number, r: number][] = [...JOBS.flatMap((j): [number, number, number][] => [[j.duck[0], j.duck[2], 3], [j.to[0], j.to[2], j.r + 3]]), [POND.x, POND.z, 11]];

export class Breaks {
  fallen: Fallen[] = []; /** what broke since somebody last looked */ news: Snap[] = []; /** and what was hit but held */ chips: Chip[] = [];
  /** Gunfire so far, by the spot where a thing stands: it is remembered while the machine is elsewhere. */ private worn = new Map<number, number>(); private by = new Map<number, Stand>();
  private R: typeof RAPIER_NS; private world: RAPIER_NS.World; private cells = new Map<number, Stand[]>(); private hurt = new Map<Stand, { j: number; since: number }>(); private past: { who: number; states: State[] }[] = []; private beat = 0;
  constructor(R: typeof RAPIER_NS, world: RAPIER_NS.World) { this.R = R; this.world = world; gone.clear(); }
  /** Blows by these bodies are somebody else's business. */ not: ((b: RAPIER_NS.RigidBody) => boolean) | null = null; private second = false;
  /** The same things in the same world as another machine meets them: it is given back its own speed after breaking something, and all else is shared. */
  beside(not: (b: RAPIER_NS.RigidBody) => boolean): Breaks { return Object.assign(Object.create(this) as Breaks, { past: [], hurt: new Map(), spared: null, beat: 0, second: true, not }); }

  /** This stands here from now on, unless something broke it earlier on this outing. */
  put(s: Omit<Stand, 'c'>, solid?: RAPIER_NS.ColliderDesc): Stand | null {
    if (gone.has(spot(s.x, s.z))) return null; const { R } = this, [a, h, b] = s.half, d = solid ?? (b ? R.ColliderDesc.cuboid(a, h, b).setRotation({ x: 0, y: Math.sin(s.yaw / 2), z: 0, w: Math.cos(s.yaw / 2) }) : R.ColliderDesc.cylinder(h, a));
    const o = { ...s, c: this.world.createCollider(d.setTranslation(s.x - frame.x, s.y + h, s.z - frame.z).setFriction(s.kind === 'rock' ? 0.8 : 0.4).setCollisionGroups(s.kind === 'rock' ? GROUND : FIRM)) }, k = cell(s.x, s.z); this.by.set(o.c.handle, o); (this.cells.get(k) ?? this.cells.set(k, []).get(k)!).push(o); return o;
  }
  /** Taken away with its piece of land, not broken. */
  lift(s: Stand) { const l = this.cells.get(cell(s.x, s.z)), i = l?.indexOf(s) ?? -1; if (i < 0) return; l!.splice(i, 1); if (!l!.length) this.cells.delete(cell(s.x, s.z)); this.hurt.delete(s); this.by.delete(s.c.handle); this.world.removeCollider(s.c, false); }
  /** These stand on land that is the same one trip round further on, and get the numbers it has there. */
  round(list: Stand[], x: number, z: number) {
    for (const s of list) { const k = cell(s.x, s.z), l = this.cells.get(k), i = l?.indexOf(s) ?? -1; if (i < 0) continue; l!.splice(i, 1); if (!l!.length) this.cells.delete(k); s.x += x; s.z += z; const to = cell(s.x, s.z); (this.cells.get(to) ?? this.cells.set(to, []).get(to)!).push(s); }
  }
  /** Everything is counted from another point now; the bodies have been moved already. */
  shift(x: number, z: number) {
    for (const l of this.cells.values()) for (const s of l) s.c.setTranslation({ x: s.x - frame.x, y: s.y + s.half[1], z: s.z - frame.z });
    for (const f of [...this.fallen.map(f => f.p), ...this.news.map(n => n.at), ...this.chips.map(c => c.at)]) { f[0] += x; f[2] += z; }
  }

  /** Called right after every step. `ties` is a number for each body, the same for all that hang together. `was` tells how the machine's bodies (and what it holds) moved just before it; `props` are all other things that can be knocked about. */
  after(bodies: RAPIER_NS.RigidBody[], was: State[], props: (RAPIER_NS.RigidBody | null)[], presses: Press[] = [], ties: number[] = []): State[] | null {
    this.ties = ties;    this.beat++; this.spared = null; for (const [s, h] of this.hurt) if ((h.j *= 0.6) < 0.3) this.hurt.delete(s);
    const seen = new Set<Stand>(), look = (x: number, z: number, r: number) => { x += frame.x; z += frame.z; for (let u = x - r; u < x + r + CELL; u += CELL) for (let w = z - r; w < z + r + CELL; w += CELL) for (const s of this.cells.get(cell(Math.min(u, x + r), Math.min(w, z + r))) ?? []) seen.add(s); };
    if (this.cells.size) {
      for (const b of bodies) { const t = b.translation(); look(t.x, t.z, 14); }
      for (const b of props) if (b?.isDynamic() && !b.isSleeping()) { const v = b.linvel(); if (v.x * v.x + v.z * v.z > 1) { const t = b.translation(); look(t.x, t.z, 5); } }
      for (const f of this.fallen) if (f.body && !f.body.isSleeping()) { const t = f.body.translation(); look(t.x, t.z, 7); }
      const pressed = (s: Stand) => +presses.some(q => q.to === s.c.handle); for (const s of presses.length ? [...seen].sort((a, b) => pressed(b) - pressed(a)) : seen) this.feel(s, bodies, was, presses);
    }
    if (!this.second) for (const f of this.fallen) this.settle(f, bodies[0]);
    if (this.spared) this.past = []; return this.spared === was ? null : this.spared;
  }
  /** Called before anything is worked out for a step: how the machine goes now. */
  begin(bodies: RAPIER_NS.RigidBody[], now: State[]) { this.past.push({ who: bodies[0]?.handle ?? -1, states: now.map(s => ({ ...s })) }); if (this.past.length > SPREAD) this.past.shift(); }
  private ties: number[] = [];
  /** What the machine was given back in this step, if anything broke. */
  private spared: State[] | null = null;
  /** How the machine went before a blow that began at step `since`, or as long ago as is remembered. */
  private before(since: number, bodies: RAPIER_NS.RigidBody[], was: State[]): State[] {
    const p = this.past.slice(-(this.beat - since + 1)).find(q => q.who === bodies[0].handle && q.states.length === bodies.length); return p ? p.states.map((s, i) => ({ ...was[i], v: s.v, w: s.w })) : was;
  }

  private feel(s: Stand, bodies: RAPIER_NS.RigidBody[], was: State[], presses: Press[]) {
    if (s.strength === Infinity) return;
    let sum = 0, most = 0, who: RAPIER_NS.RigidBody | null = null, at: V3 = [0, 0, 0], away: V3 = [0, 0, 0]; const { world } = this;
    world.contactPairsWith(s.c, o => { const b = o.parent(); if (!b?.isDynamic() || this.not?.(b)) return; world.contactPair(s.c, o, (m, flipped) => {
      let j = 0; for (let i = 0; i < m.numContacts(); i++) j += m.contactImpulse(i); if (!j) return; const n = m.normal(), k = flipped ? 1 : -1; sum += j; away = add(away, mul([n.x * k, 0, n.z * k], j));
      if (j > most) { most = j; who = b; const p = m.numSolverContacts() ? m.solverContactPoint(0) : null; at = p ? v3(p) : v3(o.translation()); }
    }); });
    let linked = 0; for (const q of presses) if (q.to === s.c.handle) { linked += q.j; sum += q.j; away = add(away, mul([q.away[0], 0, q.away[2]], q.j)); if (q.j > most) { most = q.j; who = bodies[q.i]; at = q.at; } }
    if (!who || !sum) return; const h = this.hurt.get(s) ?? { j: 0, since: this.beat }; h.j += sum; this.hurt.set(s, h); if (h.j < s.strength) return;
    this.fell(s, who, at, away, linked ? h.j : sum, bodies,
      this.spared ? bodies.map((b, i) => ({ ...was[i], v: v3(b.linvel()), w: v3(b.angvel()) })) : linked ? this.before(h.since, bodies, was) : was); // the second thing broken in one step costs its own share on top
  }

  /** What stands here with this collider, if it can give way or be tied to. */
  of(handle: number) { return this.by.get(handle) ?? null; }
  stands(s: Stand) { return this.by.get(s.c.handle) === s; }
  /** Pulled over by a rope or by jaws, this way: it comes down slowly, towards whoever pulls. */
  pull(s: Stand, at: V3, dir: V3) { if (this.stands(s)) this.fell(s, null, at, dir, Math.min(s.strength, 30), [], []); }
  /** Something still holds on to this body, so it may not become a picture yet. */
  busy: (b: RAPIER_NS.RigidBody) => boolean = () => false;

  /** A shell met this collider here, going this way, and lost so much push. */
  struck(handle: number, at: V3, dir: V3, j: number) { const s = this.by.get(handle); if (s) this.wear(s, at, dir, j); else this.scar(at, dir, 0.24 + Math.min(0.45, j / 450), false, j); }
  /** A blast at this place, `push` hard right beside it: what cannot take that much falls away from it. `dir` is the way it came. */
  blast(at: V3, reach: number, push: number, dir: V3 = [0, -1, 0]) {
    const x = at[0] + frame.x, z = at[2] + frame.z, hit = new Set<Stand>(); for (let u = x - reach; u < x + reach + CELL; u += CELL) for (let w = z - reach; w < z + reach + CELL; w += CELL) for (const s of this.cells.get(cell(Math.min(u, x + reach), Math.min(w, z + reach))) ?? []) hit.add(s);
    for (const s of hit) {
      const p = s.c.projectPoint(xyz(at), true); if (!p) continue; const d = Math.hypot(p.point.x - at[0], p.point.y - at[1], p.point.z - at[2]), j = push * Math.max(0, 1 - d / reach) ** 1.5; if (j < 1) continue;
      const t = s.c.translation(), l = Math.hypot(t.x - at[0], t.z - at[2]); this.wear(s, v3(p.point), l > 0.05 ? [(t.x - at[0]) / l, 0, (t.z - at[2]) / l] : dir, j, true);
    }
    this.scar(at, dir, reach * 0.36, true, push);
  }
  /** Gunfire adds up, until it is more than the thing can take. */
  private wear(s: Stand, at: V3, dir: V3, j: number, burnt = false) {
    const k = spot(s.x, s.z), sum = (this.worn.get(k) ?? 0) + j; if (sum >= s.holds) { this.worn.delete(k); if (s.kind === 'rock') this.crack(s, dir, j); else this.fell(s, null, at, dir, j, [], []); return; }
    this.worn.set(k, sum); this.chip({ at, dir, n: mul(dir, -1), wide: 0, on: s, burnt, force: j, worn: sum / s.holds });
  }
  /** A mark on whatever holds still right there: the ground, a wall, a bridge. A ray that runs straight down an edge between two triangles of ground meets neither, so it leans a hair's breadth. */
  private scar(at: V3, dir: V3, wide: number, burnt: boolean, force: number) {
    const { R } = this, h = this.world.castRayAndGetNormal(new R.Ray(xyz(sub(at, mul(dir, 0.8))), xyz(add(dir, [0.013, 0, 0.007]))), 1.2 + (burnt ? wide * 0.5 : 0), true, R.QueryFilterFlags.EXCLUDE_DYNAMIC, undefined, undefined, undefined, c => !this.by.has(c.handle)); if (!h) return;
    const { shape } = h.collider, n: V3 = v3(h.normal), p = add(at, mul(dir, h.timeOfImpact - 0.8)), ground = shape.type === R.ShapeType.HeightField; if (dot(n, n) < 0.5) return;
    this.chip({ at: p, dir, n, wide: ground ? wide : Math.min(wide, room(h.collider, p, n, shape, R)), on: ground ? 'ground' : 'hard', burnt, force, worn: 0 });
  }
  private chip(c: Chip) { this.chips.push(c); if (this.chips.length > CHIPS) this.chips.shift(); }
  /** A rock comes apart into a few pieces, as heavy together as they look. */
  private crack(s: Stand, dir: V3, j: number) {
    const { R, world } = this, n = s.size < 1.2 ? 3 : s.size < 2.4 ? 4 : 5, size = s.size * 0.98 / Math.cbrt(n), pace = clamp(j / s.mass, 1.5, 6), c: V3 = [s.x - frame.x, s.y, s.z - frame.z];
    this.lift(s); gone.add(spot(s.x, s.z)); this.news.push({ kind: 'rock', at: [...c], force: 6 + 10 * s.size, dir, size: s.size, s });
    for (let i = 0; i < n; i++) {
      const a = s.yaw + (i / n) * Math.PI * 2, u = Math.cos(a), w = Math.sin(a), r = size * (0.86 + 0.28 * ((i * 0.618 + s.tint) % 1)), q: Quat = [0.5 * Math.sin(a), 0.5, 0.5 * Math.cos(a), Math.SQRT1_2], one: Stand = { ...s, size: r, half: [r, 0, 0], mass: s.mass / n, i: -1 };
      const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(c[0] + u * s.size * 0.6, c[1] + r * 0.4 + (i & 1) * r * 0.5, c[2] + w * s.size * 0.6).setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }).setLinvel(u * pace + dir[0] * pace * 0.5, 2 + pace * 0.7, w * pace + dir[2] * pace * 0.5).setAngvel({ x: w * pace * 0.4, y: 0, z: -u * pace * 0.4 }).setLinearDamping(0.12).setAngularDamping(0.9));
      world.createCollider(R.ColliderDesc.cuboid(r * 0.78, r * 0.6, r * 0.7).setMass(one.mass).setFriction(0.8).setCollisionGroups(CLEAR), body); this.lie({ s: one, body, p: v3(body.translation()), q, age: 0, solid: false, h: 0, tips: null });
    }
  }
  /** One more thing that lies about. When there are too many, those that have come to rest first become pictures. */
  private lie(f: Fallen) {
    this.fallen.push(f); const live = this.fallen.filter(o => o.body && !this.busy(o.body)); if (live.length > LOOSE) this.rest(live.find(o => still(o.body!)) ?? live[0]);
    if (this.fallen.length > LEFT) this.fallen.splice(0, 1).forEach(o => this.rest(o));
  }
  /** Which way a tree that was shot comes down: the way it was hit, or as near to that as leaves everybody alone. */
  private clear(s: Stand, dir: V3): V3 {
    const long = s.size * 10 + 1; if (Math.abs(s.x) > 200 || Math.abs(s.z) > 200) return dir;
    for (const a of [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2, 2.6, -2.6, Math.PI]) { const c = Math.cos(a), n = Math.sin(a), u = dir[0] * c - dir[2] * n, w = dir[0] * n + dir[2] * c; if (KEEP.every(([x, z, r]) => { const t = clamp((x - s.x) * u + (z - s.z) * w, 0, long); return Math.hypot(s.x + u * t - x, s.z + w * t - z) > r + s.size * 1.6; })) return [u, 0, w]; } return dir;
  }

  private fell(s: Stand, by: RAPIER_NS.RigidBody | null, at: V3, away: V3, blow: number, bodies: RAPIER_NS.RigidBody[], was: State[]) {
    const i = by ? bodies.findIndex(b => b.handle === by.handle) : -1, st = was[i], tall = s.kind !== 'hedge' && s.kind !== 'bush', v = st ? add(st.v, cross(st.w, sub(at, st.com))) : by ? v3(by.linvel()) : mul(away, clamp(blow / 12, 3, 16));
    let dir: V3 = Math.hypot(v[0], v[2]) > 1 ? [v[0], 0, v[2]] : away; if (dot(dir, away) < 0) dir = away; const l = Math.hypot(dir[0], dir[2]) || 1; dir = [dir[0] / l, 0, dir[2] / l];
    if (i < 0 && (s.kind === 'tree' || s.kind === 'pole')) dir = this.clear(s, dir);
    const pace = Math.max(1, i < 0 ? Math.hypot(v[0], v[2]) : dot(v, dir)), heavy = s.kind === 'tree' || s.kind === 'pole' || s.kind === 'cactus';
    // It goes the way it was hit, a little faster than what hit it, so it does not hang on the bumper. A tree or a pole falls over instead.
    const flies = clamp(pace * (heavy ? 0.35 : 1.15), 1.5, 34), cost = Math.min(s.strength * 0.7 + s.mass * flies * 0.5, blow * 0.95 + s.strength * 0.3);
    if (st) this.spared ??= was; if (st) this.spare(by!, i, dir, cost, pace, at, bodies, was); else by?.applyImpulse(xyz(mul(dir, Math.max(0, blow - cost))), true);

    this.lift(s); gone.add(spot(s.x, s.z)); this.news.push({ kind: s.kind, at: [s.x - frame.x, s.y + Math.min(1.5, s.half[1]), s.z - frame.z], force: pace * Math.sqrt(s.mass), dir, size: s.size, s });
    // What stood in the ground is left out of the trunk, or it would hold the tree upright.
    const { R, world } = this, h = i < 0 && s.kind === 'tree' ? Math.max(s.half[1], s.size * 3.6) : s.half[1], root = i < 0 && s.kind === 'tree' ? clamp(groundAt(s.x - frame.x, s.z - frame.z) + 0.3 - s.y, 0, h) : 0, over = cross([0, 1, 0], dir), spin = heavy ? clamp(0.5 + pace * 0.05, 0.6, 1.7) : tall ? -clamp(pace * 0.16, 0.3, 4) : clamp(pace * 0.12, 0.2, 3);
    const lin: V3 = heavy ? add(mul(dir, spin * h * 0.8 + flies * 0.3), [0, 0.6, 0]) : add(mul(dir, flies), [0, clamp(pace * 0.28, 0.6, 7), 0]), y = s.yaw / 2;
    const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(s.x - frame.x, s.y + h + 0.05, s.z - frame.z).setRotation({ x: 0, y: Math.sin(y), z: 0, w: Math.cos(y) }).setLinvel(...lin).setAngvel(xyz(add(mul(over, spin), [0, heavy ? 0 : clamp(pace * 0.1, 0, 2), 0]))).setLinearDamping(0.12).setAngularDamping(0.7));
    world.createCollider((s.half[2] ? R.ColliderDesc.cuboid(s.half[0], h, s.half[2]) : R.ColliderDesc.cylinder(h - root / 2, s.half[0]).setTranslation(0, root / 2, 0)).setMass(s.mass).setFriction(0.6).setRestitution(0.1).setCollisionGroups(CLEAR), body);
    this.lie({ s, body, p: [s.x - frame.x, s.y, s.z - frame.z], q: [0, Math.sin(y), 0, Math.cos(y)], age: 0, solid: false, h, tips: null });
  }

  /** Give the machine back the way it was going, less what the thing cost it. The whole machine feels it at once, so nothing on it is wrenched. */
  private spare(by: RAPIER_NS.RigidBody, i: number, dir: V3, cost: number, pace: number, at: V3, bodies: RAPIER_NS.RigidBody[], was: State[]) {
    const tie = this.ties[i], all = was; was = was.filter((_, k) => this.ties[k] === tie); // a stage that was dropped and comes down on a tree is nothing to the rocket far above it
    const main = was.reduce((a, s) => (s.im < a.im ? s : a)), swung = Math.hypot(...sub(all[i].v, main.v)) > 3; let mass = 0, mid: V3 = [0, 0, 0]; was.forEach(s => { mass += 1 / s.im; mid = add(mid, mul(s.com, 1 / s.im)); }); mid = mul(mid, 1 / mass);
    const slower = Math.min(cost / mass, pace * 0.92), r = sub(at, mid), yaw = swung ? 0 : clamp((-(r[2] * dir[0] - r[0] * dir[2]) * slower) / 14, -0.7, 0.7);
    bodies.forEach((b, k) => { const s = all[k]; if (!s || this.ties[k] !== tie) return; let v = s.v, w = s.w; if (!swung) { const o = sub(s.com, mid); v = add(sub(v, mul(dir, slower)), [yaw * o[2], 0, -yaw * o[0]]); w = add(w, [0, yaw, 0]); } else if (b === by) v = sub(v, mul(dir, Math.min(cost * s.im, pace * 0.5))); b.setLinvel(xyz(v), true); b.setAngvel(xyz(w), true); });
  }

  private settle(f: Fallen, machine: RAPIER_NS.RigidBody | undefined) {
    if (!f.body) { if (f.tips !== null) this.tip(f); return; } f.age++; const { body } = f, q = body.rotation(), t = body.translation(); f.q = [q.x, q.y, q.z, q.w]; f.p = sub(v3(t), qrot(f.q, [0, f.h, 0]));
    if (!f.solid && f.age > 14 && (f.age + this.beat) % 5 === 0) { const c = body.collider(0); if (!this.world.intersectionWithShape(t, q, c.shape, undefined, HIT)) { c.setCollisionGroups(FREE); f.solid = true; } } // not while something is still on top of it
    if (machine && f.age % 60 === 0) { const m = machine.translation(); if (Math.hypot(m.x - t.x, m.z - t.z) > 160) this.rest(f); }
  }
  /** From now on only a picture. */
  private rest(f: Fallen) { if (!f.body || this.busy(f.body)) return; if (!still(f.body)) f.tips = Math.max(0.3, Math.hypot(f.body.angvel().x, f.body.angvel().z)); this.world.removeRigidBody(f.body); f.body = null; }
  /** Nobody is left hanging in the air: a picture that was still falling goes on until it lies. */
  private tip(f: Fallen) {
    const ground = groundAt(f.p[0], f.p[2]) + (f.h ? 0 : f.s.size * 0.4), low = f.p[1] <= ground; if (!low) f.p = [f.p[0], Math.max(ground, f.p[1] - 0.1), f.p[2]]; if (!f.h) { if (low) f.tips = null; return; }
    const up = qrot(f.q, [0, 1, 0]), l = Math.hypot(up[0], up[2]), end = add(f.p, mul(up, f.h * 2)); if (up[1] < 0 || end[1] < groundAt(end[0], end[2]) + f.s.half[0]) { if (low) f.tips = null; return; }
    const [u, w] = l > 0.01 ? [up[0] / l, up[2] / l] : [1, 0]; f.tips! += ((15 / f.h) * l) / 120; const a = f.tips! / 240, n = Math.sin(a); f.q = qmul([w * n, 0, -u * n, Math.cos(a)], f.q);
  }
}

const still = (b: RAPIER_NS.RigidBody) => { if (b.isSleeping()) return true; const v = b.linvel(), w = b.angvel(); return v.x * v.x + v.y * v.y + v.z * v.z < 0.1 && w.x * w.x + w.y * w.y + w.z * w.z < 0.02; };
/** How big a mark fits on this side of a thing without reaching over its edge. */
function room(c: RAPIER_NS.Collider, at: V3, n: V3, shape: RAPIER_NS.Shape, R: typeof RAPIER_NS): number {
  if (shape.type === R.ShapeType.ConvexPolyhedron) return n[1] > 0.7 ? Infinity : 0; const q = c.rotation(), back: Quat = [-q.x, -q.y, -q.z, q.w], p = qrot(back, sub(at, v3(c.translation()))), m = qrot(back, n).map(Math.abs); let r = 0;
  if (shape.type === R.ShapeType.Cuboid) { const e = c.halfExtents()!, k = m.indexOf(Math.max(...m)); r = Math.min(...[e.x, e.y, e.z].flatMap((h, i) => (i === k ? [] : [h - Math.abs(p[i])]))); }
  if (shape.type === R.ShapeType.Cylinder) r = m[1] > 0.7 ? c.radius() - Math.hypot(p[0], p[2]) : Math.min(c.radius() * 0.3, c.halfHeight() - Math.abs(p[1])); return r < 0.2 ? 0 : r;
}

/** What a tree is like to hit. */
export const treeStand = (x: number, y: number, z: number, size: number, look: number, turn: number, tint: number, thick: number, high: number, i = -1): Omit<Stand, 'c'> => ({ kind: 'tree', x, y, z, yaw: turn, half: [thick, high, 0], strength: treeStrength(size * (look === LEAFY ? 1 : 0.85)), mass: treeMass(size), holds: treeHolds(size * (look === LEAFY ? 1 : 0.85)), size, look, tint, i });
export const plainStand = (kind: keyof typeof TAKES, x: number, y: number, z: number, yaw: number, half: V3, i = -1, size = 1, look = 0, tint = 0): Omit<Stand, 'c'> => ({ kind, x, y, z, yaw, half, strength: TAKES[kind][0] * (kind === 'cactus' ? size ** 3 : size), holds: TAKES[kind][0] * (kind === 'cactus' ? size ** 2 * Math.min(size, 1.2) : size), mass: TAKES[kind][1] * size, size, look, tint, i });
/** Rocks are as solid as the ground to everything but gunfire. */
export const rockStand = (x: number, y: number, z: number, size: number, turn: number, tint: number): Omit<Stand, 'c'> => ({ kind: 'rock', x, y, z, yaw: turn, half: [size * 0.92, 0, 0], strength: Infinity, holds: rockHolds(size), mass: 5 * size ** 2.5, size, look: ROCK, tint, i: -1 });
