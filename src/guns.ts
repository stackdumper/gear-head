import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { Channel, Part } from './build.ts';
import { cells, defOf, dirOf } from './build.ts';
import type { Machine } from './drivetrain.ts';
import { THICK } from './air.ts';
import { airAt, fall, relief } from './thinair.ts';
import { fits, isBarrel, isGun } from './gunparts.ts';
import type { V3 } from './math.ts';
import { add, axisOf, cross, key, len, mul, norm, qrot, sub } from './math.ts';
import { called } from './parts.ts';
import { sightNotes } from './mounts.ts';
import type { Sim } from './sim.ts';
import { groundAt } from './world.ts';

/**
 * Guns: a breech, and the barrel in line with it. Nothing here knows about damage. A shell is a body like any other, thrown out with
 * a push that the gun gets back just as hard, and what it hits is moved, broken or left alone by the same rules as after any other knock.
 * What comes out of the two light guns is too small and too many for that: such a round is only a place and a speed, and hands its push over where it strikes.
 */
export const SHELL_R = 0.28;
interface Kind {
  /** studs of barrel that are part of it */ own: number; /** how many studs long it is, those included */ long: number; /** size of a shell, and what a solid and an explosive one weigh */ r: number; mass: [number, number];
  /** the work each charge can do, and what its powder weighs */ work: number[]; powder: number[]; /** a barrel of this many studs gets half the work out of the charge; the rest goes up in smoke */ half: number;
  /** over so many steps the kick is spread, about as long as a shell takes through a barrel */ kick: number; /** seconds between two rounds, for one that loads itself */ every?: number; /** how big a blast its explosive shells make */ blast: number;
}
/** Every gun, from the first step to the last. All its figures are here. */
export const KINDS: Record<string, Kind> = {
  machinegun: { own: 2, long: 3, r: 0.06, mass: [0.02, 0.02], work: [800], powder: [0], half: 2, kick: 3, every: 0.1, blast: 0 },
  autocannon: { own: 0, long: 2, r: 0.12, mass: [0.1, 0.08], work: [2600], powder: [0], half: 4, kick: 4, every: 0.25, blast: 0.1 },
  breech: { own: 0, long: 2, r: SHELL_R, mass: [0.8, 0.5], work: [4200, 9500, 18000, 32000], powder: [0.2, 0.45, 0.85, 1.5], half: 4, kick: 5, blast: 1 },
  heavybreech: { own: 0, long: 3, r: 0.42, mass: [3, 2.4], work: [60000, 110000], powder: [1.8, 3], half: 5, kick: 10, blast: 2 },
};
type Loaded = { id?: string; tune?: number };
export const kindOf = (p: Loaded) => KINDS[p.id ?? 'breech'] ?? KINDS.breech;
/** What air holds a shell back with: that of a blunt round nose. */
const drag = (r = SHELL_R) => THICK * Math.PI * r ** 2 * 0.35;
/** Strain spreads a knock over the time a bumper takes to bend. A shell is stopped, and a blast is over, in a small part of that, so where it hits it counts for this many times more. */
const SHARP = 20;
const G = 20, SHELLS = (1 << 16) | 0xffff, LEAVING = (1 << 16) | (0xffff & ~2);
/** Shells in the air or lying about, at once. */
export const MOST = 14;
/** The same for the small rounds of light guns, and how long one flies at most. */
export const ROUNDS = 200, LONGEST = 5;
/** Below this angle a solid round glances off, seen as how straight it goes in. */
const GLANCE = 0.3;
/** How far a blast reaches, how hard it pushes right beside it, how hard it can throw something light, how much harder it is on things that stand in the ground, and how much push there is in all: more things share it. */
export const BLAST = { reach: 6.5, push: 80, fast: 30, breaks: 2, all: 320 };

export const chargeOf = (p: Loaded) => (p.tune ?? 0) >> 1;
export const explosive = (p: Loaded) => ((p.tune ?? 0) & 1) === 1;
export const shellMass = (p: Loaded) => kindOf(p).mass[explosive(p) ? 1 : 0];
/** How fast the shell leaves a barrel of this many studs. */
export const muzzleSpeed = (p: Loaded, length: number) => { const k = kindOf(p); return Math.sqrt((2 * k.work[chargeOf(p)] * length) / (length + k.half) / shellMass(p)); };
/** Seconds between two shots: heavier things take longer to carry. */
export const reloadTime = (p: Loaded) => { const k = kindOf(p); return k.every ?? 0.7 + 1.5 * (shellMass(p) + k.powder[chargeOf(p)]); };
/** Flies a shell over flat ground: how far it comes, for how long, and how high. `up` is how high the muzzle is. */
export function flight(v: number, mass: number, lift: number, up = 0, r = SHELL_R) {
  const h = 1 / 120; let x = 0, y = up, u = v * Math.cos(lift), w = v * Math.sin(lift), t = 0, top = up;
  while (t < 60) { const k = (drag(r) * Math.hypot(u, w) * h) / mass; u -= u * k; w -= w * k + G * h; const was = y; x += u * h; y += w * h; t += h; top = Math.max(top, y); if (y <= 0 && w < 0) { const back = y / (y - was || 1); return { range: x - u * h * back, time: t - h * back, top }; } }
  return { range: x, time: t, top };
}

export interface Gun { breech: Part; barrel: Part[]; /** in studs, with what is part of the gun itself */ length: number; /** a barrel in line with it that does not fit */ wrong: Part | null; /** on the bench: the middle of the last stud of the barrel, and which way it points */ tip: V3; dir: V3; /** what the shell would hit at once */ blocked: Part | null }
/** Every breech with the barrel that is in line with it, on this machine as it is now. */
export function gunsOf(m: Machine): Gun[] {
  const list = m.parts.filter(p => isGun(p.id)); if (!list.length) return []; const at = new Map<string, Part>();
  for (const p of m.parts) if (defOf(p).layer !== 'link') for (const c of cells(p)) { const k = key(c); if (!at.has(k) || defOf(p).layer === 'solid') at.set(k, p); }
  return list.map(breech => {
    const dir = dirOf(breech), ax = axisOf(dir), body = m.bodyOf.get(breech.uid), barrel: Part[] = [], { own, long } = kindOf(breech); let c = add(breech.pos, mul(dir, long - 1)), length = own, wrong: Part | null = null;
    for (;;) { const n = add(c, dir), p = at.get(key(n)); if (p && isBarrel(p.id) && !fits(breech.id, p.id) && axisOf(dirOf(p)) === ax) wrong = p; if (!p || !fits(breech.id, p.id) || axisOf(dirOf(p)) !== ax || m.bodyOf.get(p.uid) !== body) break; if (!barrel.includes(p)) barrel.push(p); c = n; length++; }
    let blocked: Part | null = null; for (let i = 1; i <= 14 && !blocked; i++) { const p = at.get(key(add(c, mul(dir, i)))); if (p && (i < 4 || m.bodyOf.get(p.uid) === body)) blocked = p; }
    return { breech, barrel, length, wrong, tip: c, dir, blocked };
  });
}
const NEEDS: Record<string, string> = { machinegun: 'Light barrel', autocannon: 'Light barrel', breech: 'Cannon barrel', heavybreech: 'Heavy barrel' };
/** What is wrong with a gun, for the bench. */
export function gunNotes(m: Machine): Machine['notes'] {
  const out: Machine['notes'] = [], guns = gunsOf(m), used = new Set(guns.flatMap(g => g.barrel));
  for (const g of guns) {
    if (g.wrong) { out.push({ uid: g.wrong.uid, text: `This barrel does not fit the ${called(g.breech.id)}. It needs a ${NEEDS[g.breech.id]}` }); used.add(g.wrong); }
    else if (!g.length) out.push({ uid: g.breech.uid, text: `This gun has no barrel yet. Put a ${NEEDS[g.breech.id]} on the yellow ring, in line with it` });
    else if (g.blocked) out.push({ uid: g.blocked.uid, text: `The ${called(g.blocked.id)} is in front of the muzzle, so the gun cannot fire` });
  }
  for (const p of m.parts) {
    if (isBarrel(p.id) && !used.has(p)) out.push({ uid: p.uid, text: guns.length ? 'This barrel is not in line with a breech, so it cannot fire' : `A barrel needs ${p.id === 'barrel' ? 'a Breech' : p.id === 'heavybarrel' ? 'a Heavy breech' : 'an Autocannon or a Machine gun'} behind it to fire` });
    if (p.id === 'rail') { const j = m.joints.find(q => q.part === p); if (j && ![...m.shocks, ...m.links].some(s => (s.a === j.a && s.b === j.b) || (s.a === j.b && s.b === j.a))) out.push({ uid: p.uid, text: 'Nothing holds what slides here. Put a shock absorber between it and the frame, along the arrows' }); }
  }
  return [...out, ...sightNotes(m)];
}

/** The free slide of a rail, as rows for the solver: it may only go one way, rubs a little, and has a stop at both ends. */
export const RAIL = 2.2;
type RowOf = (d: V3, o?: { bias?: number; lo?: number; hi?: number; gamma?: number }) => never;
export function slides(value: number, ax: V3, firm: (r: never) => void, point: unknown, twist: unknown) {
  const on = point as RowOf, H = 1 / 120; firm((twist as RowOf)(ax)); on(ax, { lo: -5 * H, hi: 5 * H });
  if (value < 0.1 - RAIL) on(ax, { bias: ((value + RAIL) / H) * 0.2, lo: 0 }); if (value > RAIL - 0.1) on(ax, { bias: ((value - RAIL) / H) * 0.2, hi: 0 });
}

export interface Shell { body: RAPIER_NS.RigidBody; blast: boolean; age: number; /** seconds since it first touched something */ hit: number; v: V3; /** its size, and how big its blast is, when it is not that of a Breech */ r?: number; power?: number }
/** A small round on its way. `run` is how many steps it has flown, and `skips` how often it glanced off something. */
export interface Round { p: V3; v: V3; mass: number; r: number; power: number; run: number; skips: number }
/** Something to see and hear. `power` is the push of a shot, or how hard a hit was. */
export interface Bang { kind: 'shot' | 'hit' | 'blast'; at: V3; dir: V3; power: number; /** what was hit */ on?: 'ground' | 'machine' | 'thing'; charge?: number; uid?: number; /** which gun it was */ of?: string; /** only a small round */ light?: boolean; /** how big a blast, next to that of the shell of a Breech */ size?: number; /** a robot did it */ theirs?: boolean }
interface State { v: V3; w: V3; im: number; com: V3; p: V3; q: [number, number, number, number] }
type Push<S> = (s: S, at: V3, j: V3) => void;
type Note = (body: number, uid: number, node: number, at: V3, f: V3) => void;

export class Guns {
  list: Gun[] = []; shells: Shell[] = []; rounds: Round[] = []; /** what happened since somebody last looked */ news: Bang[] = [];
  /** Seconds until a gun is loaded again, by breech. */ wait = new Map<number, number>();
  /** Blows of a blast on pieces of the machine, as forces, for whoever watches the strain. */ jolts: [number, number][] = [];
  /** Shots so far on this outing, and how fast the gun itself went at the last one. */ shots = 0; pace = 0;
  private sim: Sim; private asked = new Set<Channel>(); private kicks: { uid: number; j: number; left: number; dir: V3; at: V3 }[] = []; /** pushes of rounds and blasts that its parts are about to feel */ blows: { uid: number; at: V3; j: V3; /** a flame: it leans on the part, and is no knock */ soft?: boolean }[] = [];
  constructor(sim: Sim) { this.sim = sim; }

  /** Which guns there are, at the start and after something came off. */
  fit(m: Machine) { this.list = gunsOf(m); if (this.list.length) { const whole = this.sim.whole(m); this.list = this.list.filter(g => whole[m.bodyOf.get(g.breech.uid)!]); } }
  /** The key of this channel is down. Call it before every step for as long as it is held. */
  fire(channel: Channel) { this.asked.add(channel); }
  /** 0 just after a shot, 1 when it can fire. */
  loaded(g: Gun) { return 1 - (this.wait.get(g.breech.uid) ?? 0) / reloadTime(g.breech); }
  /** Bodies that things in the world can be knocked over by. */
  bodies() { return this.shells.map(s => s.body); }
  /** Where the shells in the air are and will soon be, so that something solid is there when they come. */
  ahead() { return [...this.shells.flatMap(({ body, hit }) => { if (hit >= 0) return []; const t = body.translation(), v = body.linvel(); return [0, 0.2, 0.45].map(k => ({ x: t.x + v.x * k, z: t.z + v.z * k })); }), ...this.rounds.filter((_, i) => i % 5 === 0).flatMap(({ p, v }) => [0, 0.25].map(k => ({ x: p[0] + v[0] * k, z: p[2] + v[2] * k })))]; }

  /** In the middle of a step, before joints and shocks are solved, so that they feel the kick. */
  before<S extends State>(S: S[], push: Push<S>, note: Note, H: number) {
    const { sim } = this, m = sim.m!;
    if (this.blows.length) { for (const b of this.blows) { if (!b.soft) sim.rockets.felt(b.uid, len(b.j)); const i = m.bodyOf.get(b.uid); if (i === undefined) continue; push(S[i], b.at, b.j); if (b.soft) { note(i, b.uid, -1, b.at, b.j); continue; } note(i, b.uid, -1, b.at, mul(b.j, SHARP / 2)); this.jolts.push([i, (len(b.j) * SHARP) / H]); } this.blows = []; }
    if (!sim.loads) this.jolts.length = 0;
    for (const s of this.shells) { const v = s.body.linvel(), now: V3 = [v.x, v.y, v.z], y = s.body.translation().y, k = Math.max(0, 1 - (drag(s.r) * airAt(y) * len(now) * H) / s.body.mass()); s.v = relief(mul(now, k), y, G, H); if (s.hit < 0) s.body.setLinvel({ x: s.v[0], y: s.v[1], z: s.v[2] }, true); }
    if (!this.list.length) { this.asked.clear(); return; }
    for (const [u, t] of this.wait) if (t <= H) this.wait.delete(u); else this.wait.set(u, t - H);
    for (const g of this.list) if (this.asked.has(g.breech.channel) && g.length && !g.blocked && !this.wait.has(g.breech.uid)) this.shoot(g, S[m.bodyOf.get(g.breech.uid)!]);
    this.asked.clear();
    for (const k of this.kicks) { const i = m.bodyOf.get(k.uid); if (i === undefined) continue; const s = S[i], at = add(s.p, qrot(s.q, k.at)), j = mul(qrot(s.q, k.dir), -k.j); push(s, at, j); note(i, k.uid, -1, at, j); k.left--; }
    this.kicks = this.kicks.filter(k => k.left > 0);
  }
  private shoot(g: Gun, s: State) {
    const { sim } = this, { R, world } = sim, p = g.breech, kind = kindOf(p), { r, kick } = kind, power = explosive(p) ? kind.blast : 0, mass = shellMass(p), v = muzzleSpeed(p, g.length), dir = qrot(s.q, g.dir), tip: V3 = [g.tip[0], g.tip[1] + 0.5, g.tip[2]], end = add(s.p, qrot(s.q, add(tip, mul(g.dir, 0.5 + r)))), back = sub(end, mul(dir, g.length));
    // With the muzzle in a wall the shell starts inside the barrel, and hits what is there.
    const own = new Set(sim.bodies.map(b => b.handle)), wall = world.castRay(new R.Ray({ x: back[0], y: back[1], z: back[2] }, { x: dir[0], y: dir[1], z: dir[2] }), g.length + r, true, undefined, undefined, undefined, undefined, c => !own.has(c.parent()?.handle ?? -1) && c.collisionGroups() !== 0), at = wall ? add(back, mul(dir, Math.max(0, wall.timeOfImpact - r - 0.05))) : end;
    const go = add(add(s.v, cross(s.w, sub(at, s.com))), mul(dir, v));
    if (kind.every) { this.rounds.push({ p: at, v: go, mass, r, power, run: 0, skips: 0 }); if (this.rounds.length > ROUNDS) this.rounds.shift(); } else {
    const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(...at).setLinvel(...go).setCcdEnabled(true).setAngularDamping(0.8));
    world.createCollider(R.ColliderDesc.ball(r).setMass(mass).setFriction(0.35).setRestitution(0.25).setCollisionGroups(LEAVING), body);
    this.shells.push({ body, blast: power > 0, age: 0, hit: -1, v: go, r, power }); if (this.shells.length > MOST) this.drop(this.shells[0]); }
    this.kicks.push({ uid: p.uid, j: (mass * v) / kick, left: kick, dir: g.dir, at: [p.pos[0], p.pos[1] + 0.5, p.pos[2]] }); this.wait.set(p.uid, reloadTime(p) - (kind.every ? 0.002 : 0)); this.shots++; this.pace = Math.hypot(s.v[0], s.v[2]);
    this.news.push({ kind: 'shot', at: end, dir, power: mass * v, charge: chargeOf(p), uid: p.uid, of: p.id });
  }
  drop(s: Shell) { const i = this.shells.indexOf(s); if (i >= 0) { this.shells.splice(i, 1); this.sim.world.removeRigidBody(s.body); } }

  /** Right after a step: which shells met something. */
  after(H: number) {
    this.fly(H); if (!this.shells.length) return; const { sim } = this, { world } = sim, me = sim.bodies[sim.m!.main].translation();
    for (const s of [...this.shells]) {
      const { body } = s, t = body.translation(), at: V3 = [t.x, t.y, t.z], c = body.collider(0), far = Math.hypot(t.x - me.x, t.z - me.z); s.age += H; if (s.age > 3.5 * H && c.collisionGroups() === LEAVING) c.setCollisionGroups(SHELLS);
      if (s.hit < 0) {
        let on: Bang['on'] | null = null, where = at, part = -1, met = -1, own: ReturnType<Sim['whose']> = null as ReturnType<Sim['whose']>; const ground = far > 60 || at[1] < -3 ? groundAt(t.x, t.z) : -Infinity;
        world.contactPairsWith(c, o => { world.contactPair(c, o, man => { let j = 0; for (let i = 0; i < man.numContacts(); i++) j += man.contactImpulse(i); if (j <= 0) return; const p = man.numSolverContacts() ? man.solverContactPoint(0) : null; if (p) where = [p.x, p.y, p.z]; own = sim.whose(o.handle); part = own?.uid ?? -1; met = o.parent()?.isDynamic() ? -1 : o.handle; on = part >= 0 ? 'machine' : o.parent()?.isDynamic() ? 'thing' : o.shape.type === sim.R.ShapeType.HeightField ? 'ground' : 'thing'; }); });
        // Far out there may be no solid ground yet.
        if (!on && at[1] < ground - 0.2) { on = 'ground'; where = [at[0], ground, at[2]]; body.setTranslation({ x: at[0], y: ground + (s.r ?? SHELL_R), z: at[2] }, true); body.setLinvel({ x: s.v[0] * 0.3, y: Math.abs(s.v[1]) * 0.1, z: s.v[2] * 0.3 }, true); }
        if (on) { const v = body.linvel(), lost = len(sub(s.v, [v.x, v.y, v.z])) * body.mass(); s.hit = 0; this.news.push({ kind: 'hit', at: where, dir: norm(s.v), power: lost, on }); const to = own?.sim, b = to?.loads ? to.m!.bodyOf.get(part) : undefined; if (b !== undefined) { to!.loads!.push({ body: b, uid: part, node: -1, at: where, f: mul(sub(s.v, [v.x, v.y, v.z]), body.mass() * (SHARP - 1)), t: null }); to!.guns.jolts.push([b, (lost * SHARP) / H]); }
          if (to) to.rockets.felt(part, lost); if (met >= 0) sim.breaks.struck(met, where, norm(s.v), lost);
          if (s.blast) { this.drop(s); this.blast(where, norm(s.v), s.power); continue; } }
      } else s.hit += H;
      const v = body.linvel(); if (s.age > 25 || s.hit > 6 || s.hit > 1.5 && Math.hypot(v.x, v.y, v.z) < 0.5 || far > 1600 || at[1] < -60) this.drop(s);
    }
  }

  /** The small rounds: each looks along the way it goes in this step, so nothing is too thin to stop it. */
  private fly(H: number) {
    if (!this.rounds.length) return; const { sim } = this, { R, world } = sim, me = sim.bodies[sim.m!.main].translation(), ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
    this.rounds = this.rounds.filter(o => {
      const { p, mass } = o, k = Math.max(0, 1 - (drag(o.r) * airAt(p[1]) * len(o.v) * H) / mass), v = fall([o.v[0] * k, o.v[1] * k, o.v[2] * k], p[1], G, H), fast = len(v), dir = mul(v, 1 / fast); o.v = v;
      ray.origin = { x: p[0], y: p[1], z: p[2] }; ray.dir = { x: dir[0], y: dir[1], z: dir[2] }; const hit = world.castRayAndGetNormal(ray, fast * H, true, undefined, o.run++ < 4 ? LEAVING : SHELLS), to = add(p, mul(v, H));
      if (!hit) {
        const far = Math.hypot(to[0] - me.x, to[2] - me.z); if (far > 60 && to[1] < 80 || to[1] < -3) { const y = groundAt(to[0], to[2]); if (to[1] < y - 0.2) { this.news.push({ kind: 'hit', at: [to[0], y, to[2]], dir, power: mass * fast, on: 'ground', light: true }); if (o.power) this.blast([to[0], y, to[2]], dir, o.power); return false; } }
        o.p = to; return o.run * H < LONGEST && far < 1600;
      }
      const c = hit.collider, n: V3 = [hit.normal.x, hit.normal.y, hit.normal.z], into = -(n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2]), at = add(p, mul(dir, hit.timeOfImpact)), body = c.parent(), own = sim.whose(c.handle), uid = own?.uid, skip = !o.power && into > 0 && into < GLANCE && o.skips < 2, out = skip ? mul(add(v, mul(n, into * fast * 1.3)), 0.85) : null;
      // It leaves as much push behind as it had, or as much as it lost when it only glances off.
      const pt = body?.isDynamic() ? body.velocityAtPoint({ x: at[0], y: at[1], z: at[2] }) : { x: 0, y: 0, z: 0 }, j = mul(sub(v, out ?? [pt.x, pt.y, pt.z]), mass), hard = len(j);
      if (own) own.sim.guns.blows.push({ uid: own.uid, at, j }); else if (body?.isDynamic()) body.applyImpulseAtPoint({ x: j[0], y: j[1], z: j[2] }, { x: at[0], y: at[1], z: at[2] }, true);
      const ground = c.shape.type === R.ShapeType.HeightField; if (uid === undefined && !body?.isDynamic()) sim.breaks.struck(c.handle, at, dir, hard);
      this.news.push({ kind: 'hit', at, dir, power: hard, on: uid !== undefined ? 'machine' : ground ? 'ground' : 'thing', light: true });
      if (o.power) this.blast(at, dir, o.power); if (!out) return false; o.skips++; o.p = add(at, mul(n, 0.03)); o.v = out; return true;
    });
  }

  /** Pushes away whatever is near, and breaks what cannot take it. A `power` of 1 is the usual shell, 0.1 a small one and 3 a big warhead. */
  blast(at: V3, dir: V3 = [0, -1, 0], power = 1) {
    const { sim } = this, { world, R } = sim, size = Math.cbrt(power), reach = BLAST.reach * size, hard = power ** 0.8, push = BLAST.push * hard, fast = BLAST.fast * power ** 0.25, near = new Map<number, { body: RAPIER_NS.RigidBody; on: { c: RAPIER_NS.Collider; at: V3; w: number }[] }>();
    world.intersectionsWithShape({ x: at[0], y: at[1], z: at[2] }, { x: 0, y: 0, z: 0, w: 1 }, new R.Ball(reach), c => {
      const body = c.parent(); if (!body?.isDynamic() || !c.collisionGroups()) return true; const p = c.projectPoint({ x: at[0], y: at[1], z: at[2] }, true), x: V3 = p ? [p.point.x, p.point.y, p.point.z] : at, w = Math.max(0, 1 - len(sub(x, at)) / reach) ** 1.5; if (w < 0.02) return true;
      const l = near.get(body.handle) ?? { body, on: [] }; l.on.push({ c, at: x, w }); near.set(body.handle, l); return true;
    });
    const hit = [...near.values()].map(({ body, on }) => ({ body, on, J: Math.min(push * Math.max(...on.map(o => o.w)), body.mass() * fast) })), share = Math.min(1, (BLAST.all * hard) / (hit.reduce((t, h) => t + h.J, 0) || 1));
    for (const { body, on, J } of hit) {
      const sum = on.reduce((t, o) => t + o.w, 0);
      for (const o of on) { const t = o.c.translation(), away = sub([t.x, t.y, t.z], at), j = mul(norm(add(norm(len(away) < 0.05 ? [0, 1, 0] : away), [0, 0.3, 0])), (J * share * o.w) / sum), own = sim.whose(o.c.handle); if (own) own.sim.guns.blows.push({ uid: own.uid, at: o.at, j }); else body.applyImpulseAtPoint({ x: j[0], y: j[1], z: j[2] }, { x: o.at[0], y: o.at[1], z: o.at[2] }, true); }
    }
    sim.breaks.blast(at, reach, BLAST.push * BLAST.breaks * power ** 1.35, dir); this.news.push({ kind: 'blast', at, dir, power: push, size });
  }
  /** Everything is counted from another point now; what is near has been moved already. */
  recentred(x = 0, z = 0) { for (const o of this.rounds) o.p = [o.p[0] + x, o.p[1], o.p[2] + z]; const me = this.sim.bodies[this.sim.m!.main].translation(); for (const s of [...this.shells]) { const t = s.body.translation(); if (Math.hypot(t.x - me.x, t.z - me.z) > 400) this.drop(s); } }
}

// ---- figures for the bench --------------------------------------------------------------------------
export interface Figures { speed: number; push: number; /** how much slower or faster the whole machine goes after a shot */ kick: number; reload: number; /** how far it comes as it is built, and at the best angle */ level: number; far: number; best: number; /** angle on the bench */ lift: number; mass: number; length: number; /** shots a second */ rate: number; /** steady push of holding the key, as a change of speed each second */ steady: number; /** how far its blast reaches, or 0 */ blast: number }
export function gunFigures(m: Machine, g: Gun, massOf: (p: Part) => number): Figures {
  const { r, every, blast } = kindOf(g.breech), all = m.parts.reduce((t, p) => t + massOf(p), 0), rate = 1 / reloadTime(g.breech), mass = shellMass(g.breech), speed = muzzleSpeed(g.breech, g.length), lift = Math.asin(Math.max(-1, Math.min(1, g.dir[1]))), low = Math.min(...m.parts.flatMap(p => cells(p).map(c => c[1]))), up = Math.max(1, g.tip[1] - low + 1);
  let far = 0, best = 0; for (let a = 20; a <= 50; a += 2) { const got = flight(speed, mass, (a * Math.PI) / 180, up, r).range; if (got > far) { far = got; best = a; } }
  return { speed, push: speed * mass, kick: (speed * mass) / all, reload: reloadTime(g.breech), level: flight(speed, mass, lift, up, r).range, far, best, lift, mass: massOf(g.breech) + g.barrel.reduce((t, p) => t + massOf(p), 0), length: g.length, rate, steady: every ? (speed * mass * rate) / all : 0, blast: explosive(g.breech) ? BLAST.reach * Math.cbrt(blast) : 0 };
}
/** The gun this breech or barrel belongs to. */
export const gunWith = (m: Machine, p: Part) => gunsOf(m).find(g => g.breech === p || g.barrel.includes(p)) ?? null;
