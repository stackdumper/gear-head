import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { Channel, Part, PartSpec } from './build.ts';
import { cells, defOf, dirOf } from './build.ts';
import { BITE } from './air.ts';
import { bulk, middleOf } from './body.ts';
import type { Machine } from './drivetrain.ts';
import { compile, pair } from './drivetrain.ts';
import { SelfLight } from './selflight.ts';
import { WAITS } from './gunparts.ts';
import type { V3 } from './math.ts';
import { add, clamp, cross, dot, key, len, mul, norm, qrot, sub } from './math.ts';
import { FUEL, FULL, NOZZLES, SOLID, WARHEADS, inRocket, isBooster, isMotor, isNozzle, isTank, isWarhead, longOf, wideOf } from './rocketparts.ts';
import { tailOf } from './rocketplace.ts';
import { HOLDS, Nose } from './nose.ts';
import type { Input, Sim } from './sim.ts';
import { groundAt } from './world.ts';

/**
 * Rockets. A nozzle turns fuel into push, along its own middle, and that is all: that a rocket rises, flies straight, drops a stage or hovers follows from its weight, its fins, the air
 * and what its flame strikes. Fuel comes out of all tanks that hang together with the nozzle, each in step with the others, and what it weighed is gone. The flame is a jet that hands its push on to
 * whatever it meets, so one that blows against its own machine gets nowhere, and burns itself loose. None of these parts ever refuses to light.
 */

/** A warhead goes off when it strikes something at this speed, or when the piece it is on loses that much at once. */
export const STRIKES = 10;
const JOLT = 12, /** less than this is only a touch */ TOUCH = 10;
/** No jet is quite straight: it blows this far aside, as an angle, and swirls round so many radians a second. Fins make nothing of it. Without them a rocket wobbles and slowly leans over. */
export const CROOKED = 0.012, SWIRL = 4;
/** Every jet begins its swirl in another place. */
export const swirlFrom = (p: Part) => p.uid * 2.4;
/** Air that meets a long body at a slant turns it further aside, the more of it there is. For each stud of it. */
export const TURNS = 0.045;
/** The open bell of a motor at the very back catches that air too, like a small fin all round: about enough to make up for the body, and no more. For each square stud of it. */
export const BELL = 0.07;
/** What the air rubs along the sides of a rocket, for each square stud of them: it is why even the strongest one has a top speed. */
export const RUBS = 0.0001;
/** How far a nozzle swivels, how fast, and how far a craft leans for a key that is held. */
export const SWING = 0.26, QUICK = 3, LEAN = 0.45;
/** A flame has this much heat in each unit of its push. A booster lights and a warhead goes off after so much of it, a tank after so much for every square stud of its end; and a part in the mouth of a nozzle is burnt off after so many seconds of full flame. */
const LIGHTS = 12, COOKS = 60, BOILS = 90, COOLS = 0.4;
/** Seconds of full flame until what is in the mouth of a nozzle is burnt off. */
export const BURNS = 0.35;
/** A blow like that makes a hole in a tank; one like this sets off what is in it. Speeds at which it cracks, and bursts, when it runs into something. */
const PRICK = 3, BANG = 45, CRACKS = 14, BURSTS = 21;
/** A parachute: what it holds back with, the most it can take, and seconds to open. */
export const CHUTE = { drag: 1.3, most: 1500, opens: 0.7 };
/** Seconds from an empty throttle to a full one. */
const LEVER = 0.9, /** and how much quicker a closed one opens for each second that its key is held: a tap is a small step, and holding it is full push in no time */ SOONER = 9;

export const capacity = (p: PartSpec) => (isTank(p.id) ? FUEL.tank : isBooster(p.id) ? FUEL.booster : 0) * bulk(p);
export const thrustOf = (p: PartSpec) => NOZZLES[p.id]?.thrust ?? (SOLID.thrust + SOLID.more * p.n) * wideOf(p) ** 2;
/** Seconds that a booster burns. */
export const burnTime = (p: { n: number }) => (SOLID.total * p.n) / (SOLID.thrust + SOLID.more * p.n);
/** Fuel in a second, at full throttle. */
export const thirst = (p: PartSpec) => (isBooster(p.id) ? capacity(p) / burnTime(p) : thrustOf(p) / NOZZLES[p.id].speed);
/** How far its flame reaches. */
export const reachOf = (thrust: number) => Math.min(40, 3 + 0.5 * Math.sqrt(thrust));
/** The blast of so much fuel, next to that of an explosive shell. */
export const bangOf = (fuel: number) => Math.min(4, 0.2 * fuel ** 0.7);
export const lightsAfter = (p: { tune?: number }) => WAITS[p.tune ?? 0] ?? 0;
export const middle = (p: Part): V3 => { if (defOf(p).shape) return add(middleOf(p), [0, 0.5, 0]); const c = cells(p), s = c.reduce((t, x) => add(t, x), [0, 0, 0] as V3); return [s[0] / c.length, s[1] / c.length + 0.5, s[2] / c.length]; };
/** Where the jet comes out. */
export const mouthOf = (p: PartSpec): V3 => add(sub(tailOf(p), mul(dirOf(p), 0.5)), [0, 0.5, 0]);

/** Two parts side by side. `open` when fuel gets through: not past a Release, nor through the mouth of a nozzle or either end of a booster. */
export interface Touch { a: Part; b: Part; open: boolean; /** b is in the mouth of a, or against the front of booster a */ mouth: boolean; front: boolean }
export function touching(parts: Part[], cuts?: Set<string>): Touch[] {
  const at = new Map<string, Part>(), out = new Map<number, Touch>(); for (const p of parts) if (defOf(p).layer === 'solid') for (const c of cells(p)) at.set(key(c), p);
  for (const p of parts) if (defOf(p).layer === 'solid') { const motor = isMotor(p.id), d = dirOf(p), k0 = p.uid * 65536; for (const c of cells(p)) for (const s of SIDES) {
    const q = at.get(key(add(c, s))); if (!q || q === p || cuts?.has(pair(p.uid, q.uid))) continue; const e = dot(s, d), k = k0 + q.uid; let t = out.get(k); if (!t) out.set(k, t = { a: p, b: q, open: false, mouth: false, front: false });
    if (motor && e < 0) t.mouth = true; else if (isBooster(p.id) && e > 0) t.front = true; else if (!(p.id === 'release' && e > 0)) t.open = true;
  } }
  for (const t of out.values()) { const back = out.get(t.b.uid * 65536 + t.a.uid); if (back && (t.mouth || t.front || t.a.id === 'release' && !t.open)) back.open = false; } return [...out.values()];
}
/** Which parts share their fuel: a number for each. */
export function plumbing(parts: Part[], list: Touch[]): Map<number, number> {
  const g = new Map(parts.map(p => [p.uid, p.uid])), find = (u: number): number => { let r = u; while (g.get(r) !== r) r = g.get(r)!; g.set(u, r); return r; };
  for (const t of list) if (t.open) g.set(find(t.a.uid), find(t.b.uid)); return new Map(parts.map(p => [p.uid, find(p.uid)]));
}
/** What hangs together with this body. */
export const joined = (m: Machine, body: number) => { const on = new Set([body]); for (let was = 0; was < on.size;) { was = on.size; for (const l of [...m.joints, ...m.shocks, ...m.links]) if (on.has(l.a) || on.has(l.b)) { on.add(l.a); on.add(l.b); } } return on; };
/** How much there is of a body for the air to turn: it slips past a cone. */
const bulky = (cells: number, list: Part[]) => cells - list.reduce((t, p) => t + (p.id === 'nosecone' ? p.n * wideOf(p) ** 2 : 0), 0);
/** Drag along the sides of the rocket parts in this list, for each squared stud per second. */
export const rubbing = (list: Part[]) => list.reduce((t, p) => t + (inRocket(p.id) ? RUBS * 4 * wideOf(p) * longOf(p.id, p.n) : 0), 0);
/** Long pieces with a motor that fly on their own, and how many studs each fills: nothing on wheels, on joints or under a balloon, and nothing a propeller pulls or that is as wide as it is long. */
export const flying = (m: Machine) => m.bodies.flatMap((list, body): { body: number; size: number; rub: number; dir: V3 }[] => {
  const p = list.find(q => isMotor(q.id)); if (!p || joined(m, body).size > 1 || list.some(q => defOf(q).wheel || defOf(q).prop || defOf(q).lift)) return []; const dir = dirOf(p), all = list.filter(q => defOf(q).layer === 'solid' && !defOf(q).air).flatMap(cells), long = [0, 1, 2].map(i => Math.max(...all.map(c => c[i])) - Math.min(...all.map(c => c[i])) + 1), a = dir.findIndex(x => x);
  return long[a] < 1.5 * Math.max(...long.filter((_, i) => i !== a)) ? [] : [{ body, size: bulky(all.length, list), rub: rubbing(list), dir }];
});

interface State { v: V3; /** how thick the air is round it, and what fins find to hold on to */ air: number; bite: number; w: V3; im: number; I: number[]; com: V3; p: V3; q: [number, number, number, number] }
/** Something to see and hear. */
export interface Flare { kind: 'light' | 'out' | 'bang' | 'leak' | 'chute' | 'apart'; at: V3; wide: number }
/** What a flame strikes: where, from which way, and how hard. */
interface Lick { at: V3; dir: V3; force: number; on: 'machine' | 'ground' | 'thing' }
/** A jet that burns now. `level` is how hard, from 0 to 1. */
export interface Jet { part: Part; body: number; at: V3; dir: V3; wide: number; level: number; thrust: number; lick: Lick | null }
export interface Motor { part: Part; at: V3; dir: V3; /** across it, for the rays */ u: V3; w: V3; /** where its swirl begins */ turn: number; wide: number; thrust: number; group: number; /** what is in its mouth */ plug: Part | null; lick: Lick | null }
export type Lever = 'a' | 'b' | 'c';

export class Rockets {
  motors: Motor[] = []; tanks: Part[] = []; heads: Part[] = []; chutes: Part[] = []; private free: (ReturnType<typeof flying>[number] & { bells: { at: V3; wide: number }[] })[] = []; private clock = 0; private held: Record<Lever, number> = { a: 0, b: 0, c: 0 };
  /** Where each pair of keys has been left, from 0 to 1. */ lever: Record<Lever, number> = { a: 0, b: 0, c: 0 };
  /** Fuel in each tank and booster that has been used. */ fuel = new Map<number, number>(); /** boosters that burn */ lit = new Set<number>(); /** how hard each motor burns now */ level = new Map<number, number>();
  /** how far each swivelling nozzle is tilted, as the bench counts */ tilt = new Map<number, V3>(); /** how far each parachute is open */ open = new Map<number, number>(); private cutLoose = new Set<number>();
  /** Parts that went off. */ gone = new Set<number>(); /** what happened since somebody last looked */ news: Flare[] = [];
  /** fuel each tank with a hole loses in a second */ leaks = new Map<number, number>(); private heat = new Map<number, number>(); private sear = new Map<number, number>();
  private group = new Map<number, Part[]>(); private front: Touch[] = []; private put: { p: Part; body: number; c: RAPIER_NS.Collider }[] = []; private beat = 0; private out: { body: RAPIER_NS.RigidBody; at: V3; j: V3 }[] = []; private worn = new Map<number, { at: V3; dir: V3; j: number }>(); private high = false;
  /** how fast each warhead or full tank went just before a step */ private went = new Map<number, number>(); private waits = new Map<number, number>(); private due = new Set<number>(); private cuts: string[] = []; /** seconds left in which no knock counts: it is only being set down */ private calm = 0.5; private sim: Sim; /** where a rocket should point, high up; see nose.ts */ nose = new Nose(); private pilot = false;
  /** nozzles that light by themselves */ self: SelfLight;
  constructor(sim: Sim) { this.sim = sim; this.self = new SelfLight(sim); }
  get any() { return this.motors.length + this.tanks.length + this.heads.length + this.chutes.length > 0; }

  fit(m: Machine) {
    this.motors = []; this.tanks = []; this.free = []; this.heads = []; this.chutes = []; this.group.clear(); this.put = []; this.front = []; if (!m.parts.some(p => defOf(p).cat === 'rocket' && !defOf(p).air)) return;
    const { sim } = this, list = touching(m.parts, sim.cuts), g = m.parts.some(p => isMotor(p.id)) ? plumbing(m.parts, list) : new Map<number, number>();
    for (const p of m.parts) {
      const body = m.bodyOf.get(p.uid)!; if (this.gone.has(p.uid)) { const b = sim.bodies[body]; if (m.bodies[body].length === 1) { b.setGravityScale(0, false); for (let i = 0; i < b.numColliders(); i++) b.collider(i).setCollisionGroups(0); } continue; } // nothing is left of it
      if (isMotor(p.id)) {
        const dir = dirOf(p), a = swirlFrom(p), u = norm(cross(dir, Math.abs(dir[1]) < 0.8 ? [0, 1, 0] : [1, 0, 0])), w = cross(dir, u);
        this.motors.push({ part: p, at: mouthOf(p), dir, u, w, turn: a, wide: wideOf(p), thrust: thrustOf(p), group: isBooster(p.id) ? -1 : g.get(p.uid)!, plug: list.find(t => t.a === p && t.mouth)?.b ?? null, lick: null });
      } else if (isTank(p.id)) { this.tanks.push(p); const k = g.get(p.uid); if (k !== undefined) { const l = this.group.get(k); if (l) l.push(p); else this.group.set(k, [p]); } }
      else if (isWarhead(p.id)) { this.heads.push(p); sim.bodies[body].enableCcd(true); } else if (p.id === 'chute' && !this.cutLoose.has(p.uid)) this.chutes.push(p);
    }
    this.pilot = m.bodies[m.main].some(p => p.id === 'pilot'); this.front = list.filter(t => t.front); this.free = flying(m).map(f => ({ ...f, bells: this.motors.filter(q => !q.plug && m.bodyOf.get(q.part.uid) === f.body && dot(q.dir, f.dir) > 0.9).map(q => ({ at: q.at, wide: q.wide })) })); const holds = new Map([...sim.partOf].map(([h, u]) => [u, h]));
    for (const p of m.parts) if (capacity(p) && !this.gone.has(p.uid)) { const c = sim.world.getCollider(holds.get(p.uid)!); if (c) this.put.push({ p, body: m.bodyOf.get(p.uid)!, c }); } this.weigh(true);
  }
  /** Fuel that has been burnt weighs nothing any more, and the balance point goes to where the rest is. */
  private weigh(all = false) {
    const go = new Set<number>(); for (const { p, body, c } of this.put) { const w = FULL[isTank(p.id) ? 'tank' : 'booster'] * bulk(p) - capacity(p) + this.has(p); if (Math.abs(c.mass() - w) > (all ? 1e-6 : 1e-4)) { c.setMass(w); go.add(body); } }
    for (const i of go) { const b = this.sim.bodies[i], a = b.worldCom(); b.recomputeMassPropertiesFromColliders(); const c = b.worldCom(), v = b.linvel(), w = b.angvel(), d = cross([w.x, w.y, w.z], [c.x - a.x, c.y - a.y, c.z - a.z]); if (dot(d, d) > 1e-14) b.setLinvel({ x: v.x + d[0], y: v.y + d[1], z: v.z + d[2] }, true); }
  }
  has(p: Part) { return this.fuel.get(p.uid) ?? capacity(p); }
  /** Set down afresh: what is still on the machine is filled up again. */
  refill() {
    this.calm = 0.5; this.nose.reset(); this.lever = { a: 0, b: 0, c: 0 }; this.high = false; const { sim } = this, whole = sim.whole(); for (const p of sim.m!.parts) if (whole[sim.m!.bodyOf.get(p.uid)!]) for (const k of [this.fuel, this.waits, this.lit, this.level, this.tilt, this.leaks, this.heat, this.sear, this.open, this.cutLoose, this.self.waits]) k.delete(p.uid); if (this.any) this.weigh();
  }
  /** What is left in the tanks of a nozzle, or in a booster, from 1 to 0. */
  left(p: Part) { const m = this.motors.find(q => q.part === p), l = isBooster(p.id) || isTank(p.id) ? [p] : this.group.get(m?.group ?? -2) ?? []; return l.length ? l.reduce((t, q) => t + this.has(q), 0) / l.reduce((t, q) => t + capacity(q), 0) : 0; }
  /** A motor that burns pushes the machine itself, so nothing may keep it parked. */
  get pushing() { if (![...this.level.values()].some(x => x > 0)) return false; const { sim } = this, whole = sim.whole(); return this.motors.some(q => this.level.get(q.part.uid)! > 0 && whole[sim.m!.bodyOf.get(q.part.uid)!]); }
  /** The key of this channel was pressed. Says how many boosters, warheads and parachutes heard it. */
  press(channel: Channel) {
    let n = 0; for (const { part: p } of this.motors) if (isBooster(p.id) && p.channel === channel && !this.lit.has(p.uid) && this.has(p) && !this.waits.has(p.uid)) { this.waits.set(p.uid, lightsAfter(p)); n++; }
    for (const p of this.heads) if (p.channel === channel) { this.due.add(p.uid); n++; } const go = this.chutes.filter(p => p.channel === channel), shut = go.some(p => !this.open.has(p.uid)); for (const p of go) { if (shut) this.unfold(p); else this.cutLoose.add(p.uid); n++; } this.chutes = this.chutes.filter(p => !this.cutLoose.has(p.uid)); return n;
  }
  private unfold(p: Part) { if (this.open.has(p.uid)) return; this.open.set(p.uid, 0.02); this.news.push({ kind: 'chute', at: this.place(p.uid, middle(p)), wide: 1 }); }
  private light(p: Part) { if (this.lit.has(p.uid) || !this.has(p)) return; this.waits.delete(p.uid); this.lit.add(p.uid); this.news.push({ kind: 'light', at: this.place(p.uid, mouthOf(p)), wide: wideOf(p) }); }
  /** A round or another blast struck this part: that is so sharp that much less will do. */
  felt(uid: number, j: number) {
    const p = this.heads.find(q => q.uid === uid); if (p) { if (!p.tune && j > WARHEADS[p.id].knock / 6) this.due.add(uid); return; }
    const t = j < PRICK ? undefined : this.put.find(q => q.p.uid === uid)?.p; if (!t) return; if (j > BANG) { if (isBooster(t.id)) this.light(t); else this.due.add(uid); } else if (isTank(t.id)) this.hole(t, j * 0.004);
  }
  private hole(p: Part, size: number) { if (this.has(p) < 0.01) return; const was = this.leaks.get(p.uid) ?? 0; if (!was) this.news.push({ kind: 'leak', at: this.place(p.uid, middle(p)), wide: wideOf(p) }); this.leaks.set(p.uid, Math.min(1, was + size)); if (was + size > 0.8) this.due.add(p.uid); }

  /** Before a step: what goes off now, what is lit, and what came apart. */
  tick(H: number) {
    if (!this.sim.m) return; this.calm = Math.max(0, this.calm - H); if (!this.any) return; if (this.due.size) this.burst();
    for (const [u, t] of this.waits) { if (t > 1e-6) { this.waits.set(u, t - H); continue; } const q = this.motors.find(o => o.part.uid === u); if (q) this.light(q.part); this.waits.delete(u); }
    this.self.tick(this, H);
    if (this.cuts.length) { const { sim } = this; for (const c of this.cuts) sim.cuts.add(c); this.cuts = []; sim.reform(compile(sim.m!.parts, sim.cuts)); } else if (this.beat++ % 6 === 0 && this.put.length) this.weigh();
  }
  private place(uid: number, at: V3): V3 { const o = this.sim.pose(this.sim.m!.bodyOf.get(uid)!); return add(o.p, qrot(o.q, at)); }
  /** The middle of a part, in the world. */
  whereIs(uid: number): V3 | null { const p = this.sim.m!.parts.find(q => q.uid === uid); return p ? this.place(uid, middle(p)) : null; }
  /** Warheads that go off, and tanks that go up: those with as much force as there was fuel in them. */
  private burst() {
    const { sim } = this, m = sim.m!, whole = sim.whole(), go = m.parts.filter(p => this.due.has(p.uid) && !this.gone.has(p.uid)); this.due.clear(); let any = false; const at = new Map<string, Part>(); for (const p of m.parts) if (defOf(p).layer === 'solid') for (const c of cells(p)) at.set(key(c), p);
    for (const p of go) {
      const head = isWarhead(p.id), fuel = head ? 0 : this.has(p); if (!head && fuel < 0.02 * capacity(p)) continue; any = true;
      const mid = middle(p), power = head ? WARHEADS[p.id].power : bangOf(fuel), i = m.bodyOf.get(p.uid)!, reach = 5 * Math.cbrt(power), spot = this.place(p.uid, mid); this.gone.add(p.uid); if (!head) { this.fuel.set(p.uid, 0); this.leaks.delete(p.uid); this.news.push({ kind: 'bang', at: spot, wide: wideOf(p) }); } sim.guns.blast(spot, qrot(sim.pose(i).q, dirOf(p)), power);
      // A missile comes apart where its warhead goes off. On the machine only what went off is lost, and the rest is up to how strong it is.
      const near = !head || whole[i] ? [p] : m.bodies[i].filter(q => defOf(q).layer === 'solid' && (q === p || len(sub(middle(q), mid)) < reach));
      for (const q of near) for (const c of cells(q)) for (const d of SIDES) { const o = at.get(key(add(c, d))); if (o && o !== q) this.cuts.push(pair(q.uid, o.uid)); }
    }
    if (any && !this.cuts.length) this.cuts.push('gone');
  }
  /** Where the throttle of a nozzle is asked to be. */
  asked(p: Part, input: Input) { const c = p.channel, key = c === 'on' ? 1 : c === 'drive' ? Math.max(0, input.drive) : c === 'a' || c === 'b' || c === 'c' ? this.lever[c] : 0; return p.auto ? this.self.asked(p, key, input) : key; }

  /** In the middle of a step, together with the kicks of guns. */
  before<S extends State>(S: S[], push: (s: S, at: V3, j: V3) => void, note: (body: number, uid: number, node: number, at: V3, f: V3) => void, H: number, input: Input) {
    if (!this.any) return; const m = this.sim.m!, bodyOf = (p: Part) => m.bodyOf.get(p.uid)!, speedAt = (s: S, at: V3) => add(s.v, cross(s.w, sub(at, s.com))); if (this.went.size) this.went.clear();
    for (const p of this.heads) { const s = S[bodyOf(p)]; this.went.set(p.uid, len(speedAt(s, add(s.p, qrot(s.q, middle(p)))))); }
    this.point(S, input, H);
    for (const { body, size, rub: bare, dir, bells } of this.free) {
      const s = S[body], fast = len(s.v); if (fast < 3) continue; const f = qrot(s.q, dir), v = mul(s.v, 1 / fast), c = dot(v, f), rub = bare * s.air, F = mul(sub(mul(f, c), v), BITE * s.bite * TURNS * size * fast * fast * c * 0.5 * H); push(s, add(s.com, f), F); push(s, sub(s.com, f), mul(F, -1)); push(s, s.com, mul(f, (-rub * fast * fast * c * H) / (1 + rub * fast * s.im * H)));
      for (const b of bells) { const at = add(s.p, qrot(s.q, b.at)), w = speedAt(s, at), side = sub(w, mul(f, dot(w, f))); push(s, at, mul(side, -BITE * s.bite * BELL * b.wide ** 2 * fast * H)); }
    }
    for (const [u, r] of this.leaks) { const p = this.tanks.find(q => q.uid === u); if (!p) continue; const now = this.has(p) - r * capacity(p) * H; this.fuel.set(u, Math.max(0, now)); if (now <= 0) this.leaks.delete(u); }
    for (const [u, h] of this.heat) if (h < 0.05) this.heat.delete(u); else this.heat.set(u, h * (1 - COOLS * H));
    for (const p of this.chutes) this.hang(p, S[bodyOf(p)], push, note, H);
    for (const k of ['a', 'b', 'c'] as const) if (input[k]) { if (this.held[k] || !this.lever[k]) this.held[k] += H; this.lever[k] = clamp(this.lever[k] + (input[k] * H * (1 + SOONER * this.held[k])) / LEVER, 0, 1); } else this.held[k] = 0;
    if (this.motors.length) this.burn(S, push, note, H, input);
  }
  /** What turns the rocket that is followed, high up: nothing, a nozzle that swivels and burns, or a Flight controller, which needs no fuel. */
  get turner(): 'none' | 'nozzle' | 'pilot' { const m = this.sim.m; if (!m || !this.free.some(f => f.body === m.main)) return 'none'; return this.pilot ? 'pilot' : this.motors.some(q => q.part.tune && isNozzle(q.part.id) && m.bodyOf.get(q.part.uid) === m.main && this.left(q.part) > 0) ? 'nozzle' : 'none'; }
  /** Which way its nose points, and where W leads; null for what is no rocket. */
  heading(): { nose: V3; ahead: V3 } | null { const m = this.sim.m, f = m && this.free.find(o => o.body === m.main); if (!f) return null; const { q } = this.sim.pose(m.main), nose = qrot(q, f.dir); return { nose, ahead: this.nose.face(nose, qrot(q, this.sim.forward())) }; }
  private point<S extends State>(S: S[], input: Input, H: number) {
    const { nose } = this, m = this.sim.m!, f = this.free.find(o => o.body === m.main), s = S[m.main]; if (!f) return; if (s.com[1] < HOLDS - 200 || this.turner === 'none') { nose.keys([0, 1, 0], [1, 0, 0], 0, 0, 0, H); return; }
    const u = qrot(s.q, f.dir), w = this.motors.some(q => q.part.channel === 'drive' && isNozzle(q.part.id) && m.bodyOf.get(q.part.uid) === m.main); nose.keys(u, qrot(s.q, this.sim.forward()), s.com[1], w ? 0 : input.drive, input.steer, H, s.w); // W may be a throttle
    if (this.pilot && nose.aim) s.w = add(s.w, nose.gyro(u, s.w, v => turned(s.I, v), v => by3(s.I, v), H));
  }
  private burn<S extends State>(S: S[], push: (s: S, at: V3, j: V3) => void, note: (body: number, uid: number, node: number, at: V3, f: V3) => void, H: number, input: Input) {
    const m = this.sim.m!, wants = new Map<number, number>();
    for (const q of this.motors) { const p = q.part, was = this.level.get(p.uid) ?? 0; if (isBooster(p.id)) { this.level.set(p.uid, this.lit.has(p.uid) ? 1 : 0); continue; } if (!this.group.get(q.group)?.some(t => this.has(t) > 0)) { if (was) { this.level.set(p.uid, 0); this.news.push({ kind: 'out', at: this.place(p.uid, q.at), wide: q.wide }); } continue; }
      let to = this.asked(p, input); if (p.tune === 1 && !this.nose.aim && to > 0.02 && to < 0.96 && q.dir[1] > 0.7) { const s = S[m.bodyOf.get(p.uid)!]; to = clamp(to / Math.max(0.75, qrot(s.q, q.dir)[1]) - s.v[1] * 0.04, 0, 1); } // one that keeps upright also soaks up rising and sinking, so that a half open throttle holds a height
      const now = to < 0.004 ? 0 : was + clamp(to - was, -8 * H, 8 * H); this.level.set(p.uid, now); if (now && !was) this.news.push({ kind: 'light', at: this.place(p.uid, q.at), wide: q.wide }); if (now) wants.set(q.group, (wants.get(q.group) ?? 0) + now * thirst(p) * H); }
    /** what part of what they ask for the tanks still have */ const part = new Map<number, number>();
    for (const [g, want] of wants) { const l = this.group.get(g)!, all = l.reduce((t, p) => t + this.has(p), 0), take = Math.min(want, all); part.set(g, take / want); for (const p of l) { const x = this.has(p), left = x - (take * x) / all; this.fuel.set(p.uid, left < 1e-6 ? 0 : left); } }
    this.steer(S, input, H);
    const few = this.motors.length > 12; this.clock += H;
    for (const q of this.motors) {
      const p = q.part; let level = this.level.get(p.uid) ?? 0; q.lick = null; if (!level) continue;
      if (isBooster(p.id)) { const x = this.has(p), use = thirst(p) * H, left = x - use; level = Math.min(1, x / use); this.fuel.set(p.uid, left < 1e-6 ? 0 : left); if (left < 1e-6) this.through(p, q); } else level *= part.get(q.group) ?? 0;
      const i = m.bodyOf.get(p.uid)!, s = S[i], at = add(s.p, qrot(s.q, q.at)), t = this.tilt.get(p.uid), dir = qrot(s.q, t ? norm(add(q.dir, t)) : norm(add(q.dir, mul(add(mul(q.u, Math.cos(q.turn + SWIRL * this.clock)), mul(q.w, Math.sin(q.turn + SWIRL * this.clock))), CROOKED)))), j = mul(dir, q.thrust * level * H); push(s, at, j); note(i, p.uid, -1, at, j);
      this.jet(q, s, at, mul(dir, -1), q.thrust * level, S, push, note, H, few);
      if (q.plug) { const x = (this.sear.get(p.uid) ?? 0) + level * H; this.sear.set(p.uid, x); if (x > BURNS) { this.cuts.push(pair(p.uid, q.plug.uid)); this.sear.delete(p.uid); q.plug = null; this.news.push({ kind: 'apart', at, wide: q.wide }); } }
    }
    if (this.beat % 12 === 0 && this.worn.size) { for (const [h, w] of this.worn) if (this.sim.breaks.of(h)) this.sim.breaks.struck(h, w.at, norm(w.dir), w.j); this.worn.clear(); }
  }
  /** The flame as a few rays: each hands its share of the push on to what it meets, less the further away that is. */
  private jet<S extends State>(q: Motor, s: S, at: V3, dir: V3, force: number, S: S[], push: (s: S, at: V3, j: V3) => void, note: (body: number, uid: number, node: number, at: V3, f: V3) => void, H: number, few: boolean) {
    const { sim } = this, { R, world } = sim, reach = reachOf(q.thrust), n = few ? 3 : 5, u = qrot(s.q, q.u), w = qrot(s.q, q.w); let hard = 0;
    for (let i = 0; i < n; i++) {
      const a = (i * 2 * Math.PI) / (n - 1), off = i ? add(mul(u, Math.cos(a)), mul(w, Math.sin(a))) : ([0, 0, 0] as V3), o = add(at, mul(off, 0.3 * q.wide)), d = norm(add(dir, mul(off, 0.09)));
      const h = world.castRay(new R.Ray({ x: o[0], y: o[1], z: o[2] }, { x: d[0], y: d[1], z: d[2] }), reach, true, undefined, FLAME); if (!h) continue;
      const f = (force / n) * (1 - h.timeOfImpact / reach) ** 2, to = add(o, mul(d, h.timeOfImpact)), j = mul(d, f * H), uid = sim.partOf.get(h.collider.handle), body = h.collider.parent(); let on: Lick['on'] = 'thing';
      if (uid !== undefined) { on = 'machine'; const k = sim.m!.bodyOf.get(uid)!; push(S[k], to, j); note(k, uid, -1, to, j); this.warm(uid, f * H); }
      else if (body?.isDynamic()) { const own = sim.whose(h.collider.handle); if (own) { on = 'machine'; own.sim.guns.blows.push({ uid: own.uid, at: to, j, soft: true }); own.sim.rockets.warm(own.uid, f * H); } else this.out.push({ body, at: to, j }); } else { if (h.collider.shape.type === R.ShapeType.HeightField) on = 'ground'; else { const x = this.worn.get(h.collider.handle); if (x) x.j += f * H * 0.5; else this.worn.set(h.collider.handle, { at: to, dir: d, j: f * H * 0.5 }); } }
      if (f > hard) { hard = f; q.lick = { at: to, dir: d, force: f * n, on }; }
    }
  }
  /** Heat goes into this part. */
  private warm(uid: number, j: number) {
    const h = (this.heat.get(uid) ?? 0) + j; this.heat.set(uid, h); if (h < LIGHTS) return;
    const b = this.motors.find(q => q.part.uid === uid && isBooster(q.part.id)); if (b) { this.light(b.part); return; }
    if (h > COOKS && this.heads.some(p => p.uid === uid)) { this.due.add(uid); return; } const t = h > BOILS ? this.tanks.find(p => p.uid === uid) : null; if (t && h > BOILS * wideOf(t) ** 2 && this.has(t) > 0.02 * capacity(t)) this.due.add(uid);
  }
  /** A booster is spent: its flame comes out at the front, and does its work on whatever is there. */
  private through(p: Part, q: Motor) {
    this.lit.delete(p.uid); this.news.push({ kind: 'out', at: this.place(p.uid, q.at), wide: q.wide });
    for (const t of this.front) if (t.a === p && !this.gone.has(t.b.uid)) { const o = t.b;
      if (isBooster(o.id)) { this.light(o); this.cuts.push(pair(p.uid, o.uid)); } else if (isNozzle(o.id)) { const c = o.channel; if (!o.auto) if (c === 'a' || c === 'b' || c === 'c') this.lever[c] = 1; this.cuts.push(pair(p.uid, o.uid)); this.news.push({ kind: 'apart', at: this.place(o.uid, mouthOf(o)), wide: q.wide }); }
      else if (isWarhead(o.id)) this.due.add(o.uid); else if (o.id === 'chute') this.unfold(o); else if (isTank(o.id)) this.due.add(o.uid); }
  }
  /** Swivelling nozzles: which way each tilts now. */
  private steer<S extends State>(S: S[], input: Input, H: number) {
    const m = this.sim.m!, by = new Map<number, Motor[]>(); for (const q of this.motors) if (q.part.tune && isNozzle(q.part.id) && this.level.get(q.part.uid)) { const i = m.bodyOf.get(q.part.uid)!, l = by.get(i); if (l) l.push(q); else by.set(i, [q]); }
    for (const [i, list] of by) {
      const s = S[i], q = list[0], keep = q.part.tune === 1, W = (v: V3) => qrot(s.q, v), u = W(q.dir), f = this.sim.forward(), level = Math.abs(q.dir[1]) < 0.7; let turn: V3;
      const far = list.map(o => sub(add(s.p, W(o.at)), s.com)), sum = far.reduce((t, r) => t + dot(r, r), 0) || 1;
      if (this.nose.aim && i === m.main && this.free.some(o => o.body === i)) { const r = len(far[0]), push = list.reduce((t, o) => t + o.thrust * this.level.get(o.part.uid)!, 0); turn = this.nose.turn(u, s.w, push * SWING * 0.7 * len(turned(s.I, norm(cross(u, Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])))) * r); }
      else if (level) { // it pushes ahead: A and D swing the nose round, R and F lift and lower it
        const F = W(f), up = W([0, 1, 0]), rate = add(mul(cross(F, up), q.part.channel === 'a' ? 0 : input.a * 0.9), mul(up, input.steer * 0.9)); turn = keep ? mul(sub(rate, s.w), 4) : mul(rate, 4);
      } else {
        const F = W(f), ahead = norm([F[0], 0, F[2]]), left = cross([0, 1, 0], ahead), go = q.part.channel === 'drive' ? 0 : input.drive;
        if (keep) { const still = go || input.steer ? [0, 0, 0] as V3 : mul([s.v[0], 0, s.v[2]], -0.04), slow = len(still), lean = add(add(mul(ahead, go * LEAN), mul(left, input.steer * LEAN)), mul(still, slow > 0.3 ? 0.3 / slow : 1)), stiff = 9 + 0.001 * dot(s.v, s.v); turn = sub(mul(cross(u, norm(add([0, 1, 0], lean))), stiff), mul(s.w, 1.67 * Math.sqrt(stiff))); } // the faster it goes, the harder the air pulls at the nose
        else turn = mul(add(mul(cross(u, F), go), mul(cross(u, cross(u, F)), input.steer)), 4);
      }
      const T = by3(s.I, turn); list.forEach((o, k) => {
        const force = o.thrust * this.level.get(o.part.uid)!, l = mul(cross(T, far[k]), 1 / sum / force), side = sub(l, mul(u, dot(l, u))), much = len(side), want = mul(side, much > SWING ? SWING / much : 1), was = this.tilt.get(o.part.uid) ?? [0, 0, 0], local = back(s.q, want), d = sub(local, was), step = len(d); this.tilt.set(o.part.uid, add(was, mul(d, step > QUICK * H ? (QUICK * H) / step : 1)));
      });
    }
  }
  /** One parachute. It opens low down, so that a rocket does not hang in the sky for minutes, and never takes away more speed than there is. */
  private hang<S extends State>(p: Part, s: S, push: (s: S, at: V3, j: V3) => void, note: (body: number, uid: number, node: number, at: V3, f: V3) => void, H: number) {
    const at = add(s.p, qrot(s.q, middle(p))), v = add(s.v, cross(s.w, sub(at, s.com))), fast = len(v); let k = this.open.get(p.uid);
    if (k === undefined) { if (p.tune || this.calm) return; const over = at[1] - groundAt(at[0], at[2]); if (over > 14) this.high = true; if (!this.high || s.v[1] > -6 || over > Math.max(32, -0.75 * s.v[1] + 8)) return; this.unfold(p); k = 0.02; }
    k = Math.min(1, k + H / CHUTE.opens); this.open.set(p.uid, k); if (fast < 0.05) return; const way = mul(v, -1 / fast), r = cross(sub(at, s.com), way), ease = s.im + dot(r, turned(s.I, r)), F = Math.min(CHUTE.most, CHUTE.drag * s.air * k * fast * fast), c = F / fast, j = mul(way, (F * H) / (1 + c * H * ease)); push(s, at, j); note(this.sim.m!.bodyOf.get(p.uid)!, p.uid, -1, at, j);
  }
  /** Right after a step: what flames pushed away, and which warheads and tanks were knocked hard. */
  after(H: number) {
    if (this.out.length) { for (const { body, at, j } of this.out) if (body.isValid()) body.applyImpulseAtPoint({ x: j[0], y: j[1], z: j[2] }, { x: at[0], y: at[1], z: at[2] }, true); this.out = []; }
    if (this.calm || !this.heads.length && !this.tanks.length) return; const { sim } = this, { world } = sim, jolt = sim.bodies.map((b, i) => (len(sim.hit[i]) * H) / b.mass());
    for (const p of this.heads) {
      if (p.tune) continue; const i = sim.m!.bodyOf.get(p.uid)!, b = sim.bodies[i]; if (jolt[i] > JOLT) { this.due.add(p.uid); continue; }
      for (let k = 0; k < b.numColliders(); k++) { const c = b.collider(k); if (sim.partOf.get(c.handle) !== p.uid) continue; let j = 0; world.contactPairsWith(c, o => { world.contactPair(c, o, man => { for (let n = 0; n < man.numContacts(); n++) j += man.contactImpulse(n); }); }); if (j > WARHEADS[p.id].knock || j > TOUCH && this.went.get(p.uid)! > STRIKES) this.due.add(p.uid); }
    }
    for (const p of this.tanks) { const x = jolt[sim.m!.bodyOf.get(p.uid)!]; if (x < CRACKS || this.has(p) < 0.02 * capacity(p)) continue; if (x > BURSTS) this.due.add(p.uid); else this.hole(p, 0.25); }
  }
  /** Every jet that burns. */
  jets(): Jet[] { return this.motors.flatMap(q => { const level = this.level.get(q.part.uid) ?? 0, t = this.tilt.get(q.part.uid); return level > 0.01 ? [{ part: q.part, body: this.sim.m!.bodyOf.get(q.part.uid)!, at: q.at, dir: t ? norm(add(q.dir, t)) : q.dir, wide: q.wide, level, thrust: q.thrust, lick: q.lick }] : []; }); }
}
const SIDES: V3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], FLAME = (1 << 16) | 0xffff;
const turned = (I: number[], v: V3): V3 => [I[0] * v[0] + I[1] * v[1] + I[2] * v[2], I[3] * v[0] + I[4] * v[1] + I[5] * v[2], I[6] * v[0] + I[7] * v[1] + I[8] * v[2]];
/** The twist that turns a body this fast in a second, from the inverse of its inertia. */
function by3(I: number[], v: V3): V3 { const a: V3 = [I[0], I[3], I[6]], b: V3 = [I[1], I[4], I[7]], c: V3 = [I[2], I[5], I[8]], n = cross(b, c), d = dot(a, n); return Math.abs(d) < 1e-18 ? [0, 0, 0] : [dot(v, n) / d, dot(v, cross(c, a)) / d, dot(v, cross(a, b)) / d]; }
const back = (q: [number, number, number, number], v: V3): V3 => qrot([-q[0], -q[1], -q[2], q[3]], v);
