import { windOn } from './body.ts';
import { alive, drawsOn } from './battery.ts';
import type { Part } from './build.ts';
import { cells, defOf, standing } from './build.ts';
import type { Machine } from './drivetrain.ts';
import { compile } from './drivetrain.ts';
import { Guest, invite } from './guest.ts';
import type { Quat, V3 } from './math.ts';
import { clamp, cross, len, qmul, qrot } from './math.ts';
import { dice } from './noises.ts';
import { softAt } from './soft.ts';
import type { Sim } from './sim.ts';
import { H, idle } from './sim.ts';
import { at as ground, sample, waterLevel } from './land.ts';
import { Strain } from './strain.ts';
import type { Tough } from './toughness.ts';
import type { Sight } from './robotgunner.ts';
import { Gunner } from './robotgunner.ts';
import type { Kind, Level, Plan } from './robotplan.ts';
import { apart, onto, short } from './round.ts';
import { SHY, firm, formOf, fromHome, kindOf, levelOf, partsOf, softSides, wideOf } from './robotplan.ts';
import type { Crew, Spot, Trip } from './robottrips.ts';
import { Planner, crewsNear, spotAt } from './robottrips.ts';
import type { Foe, Orders } from './robotwits.ts';
import { LOOK, Wits } from './robotwits.ts';
import { Toolbox } from './robottools.ts';
import type { Thing } from './robotroom.ts';
import { clear, machines, standing as stands } from './robotroom.ts';
import { frame, groundAt } from './world.ts';

/** Whether robots are about, as the player chose it. */
export type Company = 'off' | 'peaceful' | 'on';
export const COMPANY: [step: Company, name: string, hint: string][] = [
  ['off', 'Off', 'Nobody is about'],
  ['peaceful', 'Peaceful', 'They travel the land and leave you alone'],
  ['on', 'On', 'Harmless near home, and tougher the further out you go. The map (M) remembers where you saw them last'],
];
export const companyFrom = (kept: unknown): Company => COMPANY.find(s => s[0] === kept)?.[0] ?? 'off';

/**
 * A robot is worked out in one of two ways. Further off than `WAKES` it is a place on its round: that costs next to nothing, and it is drawn there as it
 * would look. Nearer, it is a machine on full physics, put down just where it was, as fast as it was; beyond `SLEEPS` it goes back to its round from
 * wherever it has got to. Never more than `MOST` are awake, the nearest ones.
 */
export const WAKES = 210, SLEEPS = 265, MOST = 6;
/** Crews are followed this far out. None is ever put into the picture nearer than `SHOWS` unless a hill is in between. */
export const RANGE = 2100, SHOWS = 1250;
/** So many go for the player at the same time. The others stay round about. */
export const AT_ONCE = 2;
/** Its parts bear knocks better than what comes off the bench: what a knock costs it is counted in `rammed`, by where it was hit. How firmly they hold depends on its level, and on what is left of it. */
export const LOOSELY: Tough = { strength: 1.6, boxes: 1, knock: 0.5, crash: 1.2 };
/** Seconds of the same while nobody has touched it: then it does what Backspace does for a player, and is set down on its round again. Only where the player cannot see it: otherwise it tries harder. */
const BACKSPACE = 2, HELD = 4.5;
/** How often it thinks, in steps. Its tyres and gears are worked out in every one. */
const THINKS = 10;
/** Seconds: lying on its back, or trying in vain, until it gives up; and until one that was beaten is out on its round again, mended. */
const TIPPED = 3.5, VAIN = 12, AGAIN = 300;
/** Steps between one piece of hard work and the next: putting one together takes as long as several steps, so it is done bit by bit, and never for two at once. */
const APART = 12;
/** After so many seconds of getting nowhere, close to somebody, it does something about it. */
const JAMMED = 2.5;
/** What it costs somebody who carries a bomb on a pole when that goes off: by its own will, or because it was shot at, as a part of all it has. */
const SPENT = 0.4, SET_OFF = 0.75;
/** So many shapes at a time: the wind on each takes a good part of a millisecond to work out. */
const SHAPES = 3;
/** Steps in which it may come down on uneven ground before anything can give way. */
const SETTLES = 90;
/** So many beaten ones at most stay where they can still be seen; and how long the player is left alone after having been set upright. */
const LIE = 12, GRACE = 5;
const ANY = (0xffff << 16) | 0xffff;
const SIDES = { nose: (l: [number, number, number]) => l[0], side: (l: [number, number, number]) => l[1], back: (l: [number, number, number]) => l[2] };

export type State = 'away' | 'waking' | 'about' | 'beaten' | 'gone';
export type Why = 'wheels' | 'tipped' | 'stuck' | 'drive' | 'home' | 'worn' | 'bang';
/** `warned`: it is about to shoot. `puzzled`: it has lost you. `cheers`: you cannot go on, so it leaves you alone. `spent`: its bang is gone, and that was all it had. `learnt`: it has seen through you. `calls`: for the others. `up`: it got to its feet again. `hides`: it leaves, to mend. `shrugs`: somebody ran into its hard side, and that did next to nothing. `sore`: a good hit where it is soft. */
export interface RobotNews { kind: 'seen' | 'beaten' | 'warned' | 'puzzled' | 'cheers' | 'spent' | 'learnt' | 'calls' | 'up' | 'hides' | 'shrugs' | 'sore'; robot: Robot; at: V3; /** beaten: what stopped it */ why?: Why }

/** What goes on being so from one outing to the next: the time, who was beaten when, and how far behind a crew is because of you. */
export class Story { clock = 0; gone = new Map<string, number>(); late = new Map<string, number>() }
/** A crew on its round. */
export class Party {
  crew: Crew; trip: Trip; robots: Robot[] = []; /** seconds behind */ late: number; /** they have come into the picture */ shown = false; /** somebody is not where it should be, so the others wait */ waits = false; /** and have been waiting for so long: not for ever */ held = 0;
  constructor(crew: Crew, trip: Trip, late: number) { this.crew = crew; this.trip = trip; this.late = late; }
  /** How many seconds further on (or back) than this time is the place on the round that is nearest to here? Not one it comes to much later: it would wait there. */
  nearest(x: number, z: number, t: number) { const { trip } = this; let best = Infinity, at = 0; for (let k = 0; k < trip.x.length; k++) { const d = apart(x, z, trip.x[k], trip.z[k]), late = (((trip.t[k] + trip.rest[k] - t) % trip.time) + trip.time * 1.5) % trip.time - trip.time / 2, s = d + Math.abs(late) * 0.15 + (late > 4 ? 1e5 : 0); if (s < best) { best = s; at = late; } } return at; }
  /** Seconds into the round. */
  time(clock: number) { return this.crew.from * this.trip.time + clock - this.late; }
}
const S: Spot = { x: 0, y: 0, z: 0, yaw: 0, pace: 0, way: 0, rests: false }, S2: Spot = { ...S };
/** What is known about the wheels and weight of a look, so that it is worked out once. */
const readies = new Map<string, { parts: Part[]; m: Machine | null; warm: number; wide: number; stand: number; /** how far it reaches forward, and to the side near the ground */ nose: number; half: number; /** and how long it is */ long: number }>();
const readyOf = (p: Plan) => { const k = `${p.kind}${p.look}`; let r = readies.get(k); if (!r) { const parts = partsOf(p); readies.set(k, r = { parts, m: null, warm: 0, wide: Math.max(4, ...parts.flatMap(q => cells(q).map(c => Math.hypot(c[0], c[2]) * 0.8))), stand: standing(parts), nose: Math.max(...parts.flatMap(q => cells(q).map(c => c[0]))) + 0.5, half: wideOf(p.kind), long: Math.max(...parts.flatMap(q => cells(q).map(c => c[0]))) - Math.min(...parts.flatMap(q => cells(q).map(c => c[0]))) }); } return r; };

export class Robot {
  plan: Plan; kind: Kind; level: Level; id: string; party: Party | null; /** its place in the crew */ n: number; state: State = 'away'; sim: Guest; strain: Strain | null = null; wits: Wits; gunner: Gunner; tools: Toolbox; /** goes up whenever it is put together afresh or something comes off, for whoever draws it */ version = 0; parts: Part[];
  /** Where it stands, in the world's own numbers, as the bench counts: the ground under its middle, which way it looks and how fast it goes. Kept up to date whatever it is doing. */ x: number; y = 0; z: number; yaw = 0; vx = 0; vz = 0; /** when that was, in seconds of the clock */ stamp = 0; /** it rests */ still = false; /** how high it flies */ high = 0;
  /** Somebody had a hand in what happens to it now, and it was beaten by that. */ touched = false; won = false; told = { alarms: 0, warnings: 0, puzzled: 0, learnt: 0, calls: 0, shrugs: 0, sores: 0, cheers: false, hides: false }; orders: Orders = {}; /** how far the player is, as it last looked */ far = Infinity; /** seconds for which it still hears somebody calling */ called = 0; /** it has to be set upright, or on firm ground */ rose = false;
  /** how far it is off its round, on the way back to it */ private drift = { x: 0, z: 0 }; private tipped = 0; private beat: number; private wait = 0; private luck: () => number; private host: Sim; private bumped = false; private hit = false; private foeWas: Foe | null = null; private worn = 0; private blows = 0; /** it is somewhere else than it thought */ private lostWay = false; private target: Sight | null = null; private age = 0; private hidden = false; /** how far it dares to press the pedal */ private gas = 1; /** warheads it still had at the last look */ private bangs = 0; private jolt = 0; private joltAge = 99; private mass = 1; private shooting = 0; /** how far along its round it has got itself, in seconds */ private upto = 0; /** what stands round it, and when it last looked */ private things: Thing[] = []; private others: Thing[] = []; private looked = { x: 1e9, z: 1e9, t: 0 };
  constructor(host: Sim, plan: Plan, at: { x: number; z: number }, beat = 0, party: Party | null = null, n = 0) {
    this.host = host; this.plan = plan; this.kind = kindOf(plan); this.level = levelOf(plan); this.party = party; this.n = n; this.id = `${party?.crew.id ?? beat}#${n}`; this.sim = new Guest(host); this.sim.aim.every = true; this.luck = dice(Math.round(onto(at.x) * 31 + onto(at.z) * 17) + beat * 101); this.parts = partsOf(plan);
    this.wits = new Wits(this.kind.manner, this.luck, !!this.kind.skids, !!this.kind.flies); this.tools = new Toolbox(this.kind); this.gunner = new Gunner(this.sim, this.level, plan.level, this.luck); this.beat = beat * 3; this.x = at.x; this.z = at.z; this.yaw = this.luck() * 6.28; this.y = sample(at.x, at.z, 5, false);
  }
  get awake() { return this.state === 'about'; }
  /** It is somewhere, and can be seen. */
  get here() { return this.state !== 'gone' && (this.party?.shown ?? true); }
  get stirred() { return this.awake && this.wits.stirred; }
  get stand() { return readyOf(this.plan).stand; }
  /** What is left of it, from 1 down to 0. */
  get left() { return Math.max(0, 1 - this.worn / this.all); }
  private get all() { return this.level.wears * this.kind.solid; }
  /** The body that steers: a lorry is where its cab is, whatever its trailer weighs. */
  private get head() { const m = this.sim.m!; if (this.heads.v !== this.version) { const w = this.sim.wheels.find(w => w.steerSign > 0), i = w?.body ?? m.main; this.heads = { v: this.version, i, x: this.sim.bodies[i].localCom().x }; } return this.heads.i; } private heads = { v: -1, i: 0, x: 0 };
  /** Hits on its hard side that were for nothing, and good ones where it is soft; and how lately the last of those was, from 1 down to 0. */ shrugs = 0; sores = 0; sore = 0; private ache = 0; private burst = false; /** seconds of getting nowhere close to the player */ private jam = 0;
  /** Something cost it so much on this side, as a part of everything it has. */
  private feels(part: number, side: 'nose' | 'side' | 'back', ram = false) {
    const soft = softSides(this.kind); this.wear(part); if (!soft.length) return; if (side === 'nose') { if (ram && part < 0.03) this.shrugs++; return; } if (!soft.includes(side)) return; this.sore = Math.min(1, this.sore + part * 12); if ((this.ache += part) > 0.05) { this.ache = 0; this.sores++; }
  }
  /** It had better be worn by so much, as a part of everything it has. */
  wear(part: number) { this.worn = Math.max(0, this.worn + part * this.all); }
  /** Middle of the machine, as the physics counts. */
  get at(): V3 { if (!this.sim.m) return [short(this.x - frame.x), this.y + 2 + this.high, short(this.z - frame.z)]; const c = this.sim.bodies[this.sim.m.main].worldCom(); return [c.x, c.y, c.z]; }

  /** How far behind the first of its crew it goes, in studs. */
  private get tail() { let d = 0; const all = this.party!.robots; for (let k = 1; k <= this.n; k++) d += (readyOf(this.plan).long + readyOf(all[k - 1]?.plan ?? this.plan).long) / 2 + 7; return d; }
  // ---- on its round ------------------------------------------------------------------------------------
  /** Where the round would have it at this time. */
  private due(clock: number, out: Spot) {
    const { party, n } = this, { trip, crew } = party!, race = crew.errand === 'race'; spotAt(trip, party!.time(clock), out, this.tail + (race && n ? 6 * (1 + Math.sin(clock * 0.17 + n * 2.1)) : 0));
    const side = n ? (n % 2 ? 1 : -1) * (this.kind.flies ? 7 : out.way === 2 ? 2.2 : out.way ? 3 : 1) : 0; out.x += Math.sin(out.yaw) * side; out.z += Math.cos(out.yaw) * side; return out;
  }
  /** One look further along its round, `dt` seconds after the last one. */
  travel(clock: number, dt: number) {
    if (!this.party) { this.vx = this.vz = 0; this.still = true; this.stamp = clock; return; } const { drift } = this, was = [this.x, this.z]; this.due(clock, S); const off = Math.hypot(drift.x, drift.z); if (off > 0) { const k = Math.max(0, 1 - ((0.75 * this.party.crew.pace + 2) * dt) / off); drift.x *= k; drift.z *= k; }
    this.x = S.x + drift.x; this.z = S.z + drift.z; this.y = off > 1 ? sample(this.x, this.z, 5, false) : S.y; this.still = S.rests && off < 1; if (dt > 0) { this.vx = short(this.x - was[0]) / dt; this.vz = short(this.z - was[1]) / dt; if (Math.hypot(this.vx, this.vz) > 90) this.vx = this.vz = 0; } const fast = Math.hypot(this.vx, this.vz), want = off > 4 && fast > 2 ? Math.atan2(-this.vz, this.vx) : S.yaw, turn = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)); this.yaw += Math.abs(turn) * 2 > Math.PI * 1.9 || dt > 1 || !dt ? turn : clamp(turn, -2.2 * dt, 2.2 * dt);
    if (this.kind.flies) this.high += clamp((this.still ? 0 : 15 + Math.sin(clock * 0.7 + this.n * 2) * 2) - this.high, -4 * dt, 5 * dt) + (dt ? 0 : 15 - this.high); this.stamp = clock;
  }

  /** One more piece of the work that has to be done before it can wake up. True when there is none left. */
  prepare(): boolean {
    const r = readyOf(this.plan); if (!r.m) { r.m = compile(r.parts); return false; } // how the wind meets each shape is remembered, and is most of the work of a first spawn
    for (let n = 0; r.warm < r.parts.length; r.warm++) { const p = r.parts[r.warm]; if (!defOf(p).shape) continue; if (n++ === SHAPES) return false; windOn(p); } return true;
  }
  /** Becomes a real machine, just where it is and as fast as it goes. Not if something stands there: then it goes on along its round, and tries again. */
  wake(): boolean {
    while (!this.prepare()); const { host } = this, { R, world } = host, r = readyOf(this.plan), flat = { x: 0, y: 0, z: 0, w: 1 }, x0 = short(this.x - frame.x), z0 = short(this.z - frame.z), wide = Math.min(r.wide * 0.75, 7), near = this.far < 110, tries = near || !this.party ? 26 : this.kind.flies ? 1 : 4;
    for (let k = 0; k < tries; k++) {
      const a = k * 2.4, d = k ? 1.5 + k * 0.7 : 0, x = x0 + Math.cos(a) * d, z = z0 + Math.sin(a) * d, down = world.castRay(new R.Ray({ x, y: this.y + 9, z }, { x: 0, y: -1, z: 0 }), 20, true, undefined, undefined, undefined, undefined, c => !c.parent()?.isDynamic()); if (!down) continue; // nothing solid there yet
      const low = this.y + 9 - down.timeOfImpact, solid = world.intersectionWithShape({ x, y: low + this.high + wide + 1.9, z }, flat, new R.Ball(wide)); if (solid) continue; if (fromHome(x + frame.x, z + frame.z) < SHY) continue;
      // As steep as the ground is there, so that it does not have to drop.
      const c = Math.cos(this.yaw), s = -Math.sin(this.yaw), h = (u: number, w: number) => { const t = world.castRay(new R.Ray({ x: x + u, y: low + 6, z: z + w }, { x: 0, y: -1, z: 0 }), 14, true, undefined, undefined, undefined, undefined, q => !q.parent()?.isDynamic()); return t ? low + 6 - t.timeOfImpact : low; }, L = 3.5, f = h(c * L, s * L), b = h(-c * L, -s * L), l = h(s * L, -c * L), q = h(-s * L, c * L), pitch = this.kind.flies ? 0 : Math.atan2(f - b, 2 * L), roll = this.kind.flies ? 0 : Math.atan2(l - q, 2 * L); if (Math.abs(pitch) > 0.6 || Math.abs(roll) > 0.5) continue;
      let bump = 0; /* what sticks out of that slope under its belly */ if (!this.kind.flies) for (const [u, w] of [[1.8, 1.8], [1.8, -1.8], [-1.8, 1.8], [-1.8, -1.8], [1.8, 0], [-1.8, 0]]) bump = Math.max(bump, h(c * u + s * w, s * u - c * w) - (Math.max(low, (f + b) / 2, (l + q) / 2) + ((f - b) * u + (l - q) * w) / (2 * L)));
      const rise = Math.max(0, f - (low + (f - b) / 2), l - (low + (l - q) / 2)), y = Math.max(low, (f + b) / 2, (l + q) / 2) + Math.max(rise * 0.3, bump) + this.stand + 0.06 + this.high, { sim } = this; sim.spawn(r.m!, [x, y, z], 0); this.parts = r.parts;
      const turn = (ax: V3, t: number): Quat => [ax[0] * Math.sin(t / 2), ax[1] * Math.sin(t / 2), ax[2] * Math.sin(t / 2), Math.cos(t / 2)], rot = qmul(qmul(turn([0, 1, 0], this.yaw), turn([0, 0, 1], pitch)), turn([1, 0, 0], -roll)), nose = qrot(rot, [1, 0, 0]), fast = Math.hypot(this.vx, this.vz), v = { x: nose[0] * fast, y: nose[1] * fast, z: nose[2] * fast };
      for (const o of sim.bodies) { o.setRotation({ x: rot[0], y: rot[1], z: rot[2], w: rot[3] }, true); o.setLinvel(v, true); } world.propagateModifiedBodyPositionsToColliders(); const spin = sim.angle.map(() => 0); for (const w of sim.wheels) spin[w.node] = fast / w.r; if (fast > 1 && !this.kind.flies) sim.drive!.adopt(spin); sim.snapshot();
      if (this.kind.flies && this.high > 2) { const keep = sim.copter.keep(); Object.assign(keep, { mode: 'fly', heading: this.yaw, height: sim.bodies[sim.m!.main].worldCom().y, since: 3 }); const blades = sim.angle.map(() => 0); for (const l of sim.copter.lifters) for (const e of l.engines) { blades[e.node] = l.way * l.speed * 0.62; keep.goals.set(e.rated.part, l.way * l.speed * 0.62); } sim.drive!.adopt(blades); sim.copter.again(keep); }
      this.shedAt = this.left - 0.24; this.mass = sim.bodies.reduce((t, o) => t + o.mass(), 0); this.tools.rest(); this.burst = false; this.strain = null; this.age = 0; this.upto = this.party?.time(this.stamp) ?? 0; this.looked.t = 0; this.bangs = sim.rockets.heads.length; this.state = 'about'; this.touched = false; this.tipped = 0; this.gas = 1; this.jolt = 0; this.wits.lost = 0; this.wits.forget(0.4); this.version++; return true;
    }
    return false;
  }
  /** Set upright on its round, a little further on, the way Backspace does it for a player: only for one that nobody has touched. */
  again(clock: number) { const { upto, worn } = this; this.sleep(clock); this.worn = worn; if (this.party) { this.due(clock + upto + 0.6 - this.party.time(clock), S); if (apart(S.x, S.z, this.x, this.z) < 45) { this.x = S.x; this.z = S.z; this.y = S.y; this.yaw = S.yaw; } } this.vx = this.vz = 0; if (this.wake()) this.upto = upto; }
  private ahead = 0; private tries = 0;
  /** It sits on its belly, with wheels in the air: then no rocking helps. */
  private get beached() { const { wheels } = this.sim; return wheels.length > 3 && wheels.filter(w => w.grounded).length < wheels.length * 0.7; }
  /** Stuck in plain sight: first it struggles, and then it hops, off whatever holds it and towards where it wants to go. One that lies on its side hops back onto its wheels. */
  frees() {
    const lies = this.tipped > BACKSPACE; if (!lies && this.tries++ % 2 === 0 && !this.beached) { this.wits.struggle(); return; } const { sim } = this, { q } = sim.pose(this.head), up = qrot(q, [0, 1, 0]), f = qrot(q, sim.forward()), all = sim.bodies.reduce((t, b) => t + b.mass(), 0), c = [0, 0, 0]; for (const b of sim.bodies) { const o = b.worldCom(), k = b.mass() / all; c[0] += o.x * k; c[1] += o.y * k; c[2] += o.z * k; }
    const rise = lies ? 8 : 7, long = (2 * rise) / 20, h = (x: number, z: number) => groundAt(c[0] + x, c[2] + z), n: V3 = [h(-3, 0) - h(3, 0), 6, h(0, -3) - h(0, 3)], l = len(n), to: V3 = [n[0] / l, n[1] / l, n[2] / l], s = cross(up, to), sl = len(s), angle = Math.atan2(sl, up[0] * to[0] + up[1] * to[1] + up[2] * to[2]), axis: V3 = sl > 0.05 ? [s[0] / sl, s[1] / sl, s[2] / sl] : f, k = angle / long;
    const round = Math.atan2(Math.sin(this.ahead - this.yaw), Math.cos(this.ahead - this.yaw)), w: V3 = lies ? [axis[0] * k, axis[1] * k, axis[2] * k] : [axis[0] * k, clamp(round, -0.8, 0.8) / long, axis[2] * k], go = lies ? 0 : this.tries % 4 ? 7 : -5, v = [Math.cos(this.ahead) * go, rise, -Math.sin(this.ahead) * go];
    for (const b of sim.bodies) { const t = b.translation(); b.setTranslation({ x: t.x, y: t.y + (lies ? 1.8 : 0.5), z: t.z }, true); } // out of the ground, if it is caught in it
    for (const b of sim.bodies) { const o = b.worldCom(), d = cross(w, [o.x - c[0], o.y - c[1], o.z - c[2]]); b.setAngvel({ x: w[0], y: w[1], z: w[2] }, true); b.setLinvel({ x: v[0] + d[0], y: v[1] + d[1], z: v[2] + d[2] }, true); } this.tipped = 0; this.wits.waits();
  }
  /** Back to its round, from wherever it has got to. What came off stays behind: by the next time it is mended. */
  sleep(clock: number) {
    const { sim } = this; if (sim.m) { const p = sim.pose(sim.m.main).p; this.x = p[0] + frame.x; this.z = p[2] + frame.z; sim.leave(); } this.strain = null; this.target = null; this.state = 'away'; this.wits.forget(0); this.wits.mended = false; this.gunner.rest(); this.parts = readyOf(this.plan).parts; this.worn *= 0.5;
    if (this.party) { this.due(clock, S); this.drift.x = short(this.x - S.x); this.drift.z = short(this.z - S.z); } this.y = sample(this.x, this.z, 5, false); this.stamp = clock;
  }

  // ---- what it knows ------------------------------------------------------------------------------------
  /** How high what carries it is here: the land, or the deck of a bridge. `near` is about where that should be. */
  private floor(x: number, z: number, near: number) { const h = groundAt(x, z); if (h > near - 3 && h > waterLevel(x + frame.x, z + frame.z) + 1) return h; sample(x + frame.x, z + frame.z, 2.5, false); return ground.span < 9.5 && Math.abs(ground.deck - near) < 5 ? ground.deck : h; }
  /** And what is under somebody who flies: a bridge counts as well. */
  private below(p: V3) { const h = groundAt(p[0], p[2]); sample(p[0] + frame.x, p[2] + frame.z, 2.5, false); return ground.span < 9.5 && ground.deck < p[1] + 1 ? Math.max(h, ground.deck) : h; }
  /** How far it could drive from here in this direction: up to water, mud, a steep bank, somewhere it does not go, or something in the way. `foe`: nothing that belongs to the player is in the way. `knows`: the land itself is known to be good there. */
  private open(p: V3, yaw: number, foe: boolean, knows = false): number {
    const c = Math.cos(yaw), s = -Math.sin(yaw), r0 = readyOf(this.plan); let free = LOOK, near = LOOK + 9, y = this.floor(p[0], p[2], p[1] - 1); const shy = Math.min(SHY, fromHome(p[0] + frame.x, p[2] + frame.z)); // it may always turn away from home
    const own = softAt(p[0] + frame.x, p[2] + frame.z) + 0.15, mud = Math.max(0.35, own), banks = y - 0.3;
    if (!knows && !this.kind.flies) for (let d = 4, was = y; d <= LOOK; d += 4) { const x = p[0] + c * d, z = p[2] + s * d, h = this.floor(x, z, was), rise = h - was; was = h; if (h < Math.min(waterLevel(x + frame.x, z + frame.z) + 1.2, banks) || rise > 2.3 || rise < -2.8 || softAt(x + frame.x, z + frame.z) > mud || fromHome(x + frame.x, z + frame.z) < shy) { free = d - 4; break; } if (d === 12) y = h; }
    const fast = Math.hypot(this.vx, this.vz), X = p[0] + frame.x, Z = p[2] + frame.z, half = r0.half + 0.5, { x } = this.heads; near = Math.min(clear(this.things, X, Z, yaw, half, fast, near), clear(foe ? this.others.slice(this.mine) : this.others, X, Z, yaw, half, fast, near));
    return Math.min(free, near - Math.max(0, r0.nose - x - 1.5) * Math.max(0, Math.cos(yaw - this.yaw))); // from its nose, and not from its middle
  }
  /** Takes a look round: what stands there, now and then, and who is about, every time. The player's circles come first. */
  private look(p: V3, dt: number) {
    const flies = !!this.kind.flies; const X = p[0] + frame.x, Z = p[2] + frame.z, { looked, host } = this; looked.t -= dt; if (looked.t < 0 || apart(looked.x, looked.z, X, Z) > 9) { this.looked = { x: X, z: Z, t: 1 + this.luck() * 0.4 }; this.things = stands(host, X, Z, flies && this.high > 2 ? p[1] - 3 : this.floor(p[0], p[2], p[1] - 1), flies && this.high > 2); }
    const { list, mine } = machines(host, this.sim, X, Z); this.others = list; this.mine = mine;
  } private mine = 0;
  /** The player's machine, if there is one near enough to matter. */
  private foe(p: V3): Foe | null {
    const { host } = this, m = host.m; if (!m) return null; const b = host.bodies[m.main], t = b.worldCom(), v = b.linvel(), d = [t.x - p[0], t.y - p[1], t.z - p[2]], l = Math.hypot(...d); this.far = l; if (l > 300) return null; if (host.guns.shells.length + host.guns.rounds.length) this.shooting = 6; else this.shooting -= THINKS * H;
    let seen = t.y - groundAt(t.x, t.z) < 12; if (seen && l > 8) { const { R, world } = host, hit = world.castRay(new R.Ray({ x: p[0], y: p[1] + 2.5, z: p[2] }, { x: d[0] / l, y: (d[1] - 1.5) / l, z: d[2] / l }), l, true, undefined, ANY, undefined, undefined, c => !this.sim.partOf.has(c.handle)); seen = !hit || !!host.whose(hit.collider.handle); }
    if (seen && l > 60) { if (this.beat % (THINKS * 3) < THINKS) this.hidden = this.behind([p[0], p[1] + 2.5, p[2]], [t.x, t.y + 1, t.z]); seen = !this.hidden; } // so far off there may be no solid hill in between, but there is one to be seen
    return { x: t.x + frame.x, z: t.z + frame.z, vx: v.x, vz: v.z, seen, shoots: this.shooting > 0 };
  }
  /** Is there land between these two? */
  private behind(a: V3, b: V3) { for (let k = 1; k < 12; k++) { const q = k / 12; if (groundAt(a[0] + (b[0] - a[0]) * q, a[2] + (b[2] - a[2]) * q) > a[1] + (b[1] - a[1]) * q) return true; } return false; }
  /** Somewhere near by that the player cannot see into, or from where just the gun looks over the edge. */
  private cover(p: V3, foe: Foe, what: 'hide' | 'peek', near: number, far: number) {
    const eye: V3 = [short(foe.x - frame.x), 0, short(foe.z - frame.z)]; eye[1] = groundAt(eye[0], eye[2]) + 3; let best: { x: number; z: number } | null = null, most = what === 'hide' ? 0 : 0.6;
    for (let k = 0; k < 18; k++) { const a = this.luck() * 6.28, r = 12 + this.luck() * (what === 'hide' ? 90 : 70), x = p[0] + Math.cos(a) * r, z = p[2] + Math.sin(a) * r, d = Math.hypot(x - eye[0], z - eye[2]); if (d < near || d > far || !firm(x + frame.x, z + frame.z) || fromHome(x + frame.x, z + frame.z) < SHY + 15) continue;
      const g = groundAt(x, z), hull = this.behind([x, g + 2, z], eye), gun = this.behind([x, g + 5, z], eye), past = Math.cos(Math.atan2(z - p[2], x - p[0]) - Math.atan2(eye[2] - p[2], eye[0] - p[0])), good = what === 'hide' ? (gun ? 2 : 0) - past * 0.5 - r / 120 : gun ? 0 : (hull ? 2 : 1) + clamp((g - eye[1]) / 12, -0.5, 0.8) - r / 160 - Math.max(0, past) * 0.3; if (good > most) { most = good; best = { x: x + frame.x, z: z + frame.z }; } }
    return best;
  }
  /** Shells and blasts that struck it in the last step, in Newton seconds. */
  private struck(): number { const { guns } = this.sim; let n = 0; for (const [, f] of guns.jolts.slice(this.blows)) n += (f * H) / 20; // the first of them are last step's blows, which were counted already
    this.blows = 0; for (const b of guns.blows) { n += len(b.j) * (b.soft ? H * 4 : 1); if (!b.soft) this.blows++; } return n; }
  /** Which of these holds for whoever is after it now, by where that is: in front of it, at its side or behind it. */
  private facing(): 'nose' | 'side' | 'back' { const was = this.foeWas; if (!was) return 'side'; const dx = short(was.x - this.x), dz = short(was.z - this.z), nose = (dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw)) / (Math.hypot(dx, dz) || 1); return nose > 0.72 ? 'nose' : nose > -0.55 ? 'side' : 'back'; }
  /** The knock from a moment ago, all of it: what it costs depends on which side took it, and on who ran into whom. */
  private rammed(f: V3, p: V3): boolean {
    const was = this.foeWas, thrown = Math.min(this.jolt, 32); this.jolt = 0; if (!was || !this.host.m) return false; const t = this.host.bodies[this.host.m.main].worldCom(), d = [t.x - p[0], t.z - p[2]], l = Math.hypot(d[0], d[1]) || 1, came = -(was.vx * d[0] + was.vz * d[1]) / l, nose = (d[0] * f[0] + d[1] * f[2]) / l / (Math.hypot(f[0], f[2]) || 1), { ram } = this.kind;
    const side = nose > 0.72 ? 'nose' : nose > -0.55 ? 'side' : 'back'; this.feels(SIDES[side](ram) * (thrown / 10) * (came > 8 ? 1 : 0.15) * (this.wits.mood === 'winded' ? 1.5 : 1) / (0.85 + 0.15 * this.plan.level), side, came > 8); return came > 8;
  }

  /** Before every step, while it is about: what came off in the last one, and now and then a thought. Says why it is beaten, if it is. */
  live(orders: Orders, clock: number, mate: Robot | null = null): Why | null {
    const { sim, host, kind } = this; if (++this.age === 1) sim.loads = []; const main = sim.bodies[sim.m!.main];
    const alert = this.touched || this.far < 40 || host.guns.shells.length > 0 || host.guns.rounds.length > 0 || host.rockets.any; if (alert && !this.strain && this.age > SETTLES) { this.strain = new Strain(sim, this.parts); this.strain.how = { ...LOOSELY, strength: this.firmly }; }
    const heavy = main.mass(), struck = sim.struck[sim.m!.main] ?? 0, felt = this.struck(), own = sim.rockets.heads.length < this.bangs; this.bangs = sim.rockets.heads.length; if (felt && !own) { this.touched = this.hit = true; const side = this.facing(); this.feels((felt * (this.kind.thick ? SIDES[side](this.kind.thick) : 1)) / this.all, side); } this.sore = Math.max(0, this.sore - H * 1.5); this.joltAge++; if (struck > heavy * 110 && this.age > 30) { this.bumped = true; if (this.far < 24) { this.jolt += (struck * H) / heavy; this.joltAge = 0; } }
    if (this.strain) { const strength = this.firmly, { how } = this.strain; if (Math.abs(strength - how.strength) > how.strength * 0.1) this.strain.how = { ...how, strength }; }
    // It knows how to drive: only after somebody had a hand in it do its parts give way. As long as nobody is near nor shoots there is nothing to watch.
    if (this.strain && alert) { this.strain.breaks = this.touched; if (this.strain.after()) this.version++; } else { if (sim.loads) sim.loads.length = 0; sim.turned?.clear(); sim.guns.jolts.length = 0; } if (sim.rockets.gone.size && own) this.version++;
    // A bomb on a pole is most of what it has. If it goes off where nobody meant it to, all the better for whoever shot at it.
    if (own && sim.rockets.gone.size && kind.reads && kind.manner.does === 'bursts' && !this.burst) { this.burst = true; this.wear(this.wits.bang ? SPENT : SET_OFF); if (!this.wits.bang) this.touched = true; } this.orders = orders;
    const { target } = this, may = this.wits.hunts && (orders.waits ?? null) === null && !orders.truce && !orders.peaceful && this.plan.level > 1; if (target) { const b = host.bodies[host.m!.main], t = b.worldCom(), v = b.linvel(); target.at = [t.x, t.y + 0.2, t.z]; target.v = [v.x, v.y, v.z]; } if (frame.x !== this.counted[0] || frame.z !== this.counted[1]) { this.counted = [frame.x, frame.z]; this.gunner.rest(); } this.gunner.step(H, target, may); // it aims in the numbers of the physics world, which have just changed
    if (this.wits.bang && !orders.truce && !orders.peaceful) for (const c of ['fire', 'v', 'x', 'z'] as const) sim.rockets.press(c);
    if (this.beat++ % THINKS) return null;

    const m = sim.m!, k0 = this.head, b = sim.bodies[k0], p = this.at, { p: o, q } = sim.pose(k0), f = qrot(q, sim.forward()), v = b.linvel(), foe = this.foe(p), dt = THINKS * H, fast = Math.hypot(v.x, v.y, v.z), up = qrot(q, [0, 1, 0])[1], floor = kind.flies ? this.below(p) : groundAt(p[0], p[2]); this.x = o[0] + frame.x; this.z = o[2] + frame.z; this.yaw = Math.atan2(-f[2], f[0]); this.vx = v.x; this.vz = v.z; this.stamp = clock; this.high = kind.flies ? Math.max(0, o[1] - this.stand - floor) : 0; this.y = kind.flies ? floor : o[1] - this.stand; this.called -= dt;
    if (host.works.lines.some(l => l.end?.body && sim.mine(l.end.body))) this.touched = true; let rammed = false; if (this.jolt && this.joltAge > 12) { rammed = this.rammed(f, p); if (rammed || this.wits.hunts) this.touched = true; } this.foeWas = this.jolt ? this.foeWas : foe;
    // Where its round goes on. Whoever is held up is waited for.
    let onway = false; let goal = { x: this.x, z: this.z, pace: 0, still: true }; if (this.party) { const { party } = this; this.due(clock, S); const due = party.time(clock), back = apart(S.x, S.z, this.x, this.z), own = S.pace || party.crew.pace, rests = S.rests; if (this.lostWay) { this.upto = due + party.nearest(this.x, this.z, due) + this.tail / party.crew.pace; this.lostWay = false; }
      // It knows how far along it has got itself, and steers for a place a little further on. It never turns round because it is early: then it takes its time.
      const from = (t: number) => { this.due(clock + t - due, S2); return apart(S2.x, S2.z, this.x, this.z); }; let here = from(this.upto); for (let n = 0; n < 24 && this.upto < due + 6; n++) { const t = this.upto + 0.25, d = from(t); if (S2.rests ? t > due : d > here + 0.01) break; here = d; this.upto = t; }
      this.lostWay = here > 40; const behind = due - this.upto; onway = here < 9 && !this.wits.stirred; from(this.upto + (8 + fast * 0.7) / own); if (behind > 2.5 || this.wits.stirred) party.waits = true; goal = { x: S2.x, z: S2.z, pace: own * clamp(1 + behind * 0.3, 0.3, 1.5), still: rests && back < 22 || behind < -3 }; if (goal.still) { goal.x = this.x; goal.z = this.z; } }
    const ahead = Math.atan2(short(this.z - goal.z), short(goal.x - this.x)), from = b.worldCom(), c0: V3 = [from.x, from.y, from.z]; this.ahead = ahead; this.look(c0, dt); const grip = kind.flies || sim.wheels.some(w => w.grounded); const i = this.wits.think(dt, { x: this.x, z: this.z, yaw: this.yaw, along: v.x * f[0] + v.y * f[1] + v.z * f[2], speed: fast, bumped: this.bumped, hit: this.hit, rammed, mate: mate && { x: mate.x, z: mate.z }, meets: this.others.some(o => { const dx = short(o.x - this.x), dz = short(o.z - this.z), d = Math.hypot(dx, dz) || 1; return d < 55 && (dx * f[0] + dz * f[2]) / d > 0.85 && (o.vx * dx + o.vz * dz) / d < -3; }), left: this.left, high: this.high, over: up < 0.35 }, foe, goal, y => this.open(c0, y, this.wits.mood === 'goes', onway && Math.cos(y - ahead) > 0.88), { ...orders, called: this.called > 0 }, (what, near, far) => (foe ? this.cover(p, foe, what, near, far) : null)); this.bumped = this.hit = false;
    if (this.left < this.shedAt && this.left > 0 && this.strain) this.shed();
    if (this.wits.mood === 'hides' && this.far > 30 && foe && !foe.seen) this.wear(-0.035 * dt);
    // A wheel that only spins takes the current from all the others, so it eases off until that one holds again, like anybody who has been stuck before.
    const spins = Math.max(0, ...sim.wheels.map(w => (w.grounded && !w.track ? Math.abs(w.slip) : 0))); this.gas = spins > 7 ? Math.max(fast < 0.8 || sim.engines.some(e => !drawsOn(e.part)) ? 0.8 : kind.reads ? 0.12 : 0.4, this.gas * 0.7) : Math.min(1, this.gas * 1.15); if (!kind.flies) i.drive *= this.gas;
    // Hooked into the player's machine, or wedged against a tree with it: it rocks back and forth with all it has until both are free. Nobody is held for ever.
    if (kind.reads && !kind.flies) { this.jam = foe && this.far < 18 && Math.hypot(v.x - foe.vx, v.z - foe.vz) < 1.8 && (!i.brake || this.far < 11) ? this.jam + dt : Math.max(0, this.jam - dt * 2); if (this.jam > JAMMED) { const t = this.jam % 2.4; i.drive = t < 1.7 ? -1 : 1; i.steer = (Math.floor(this.jam / 2.4) % 2 ? 1 : -1) * (t < 1.7 ? 1 : -1); i.brake = false; } }
    // With a big gun nobody hits anything while driving about: it stops for the shot, for all to see.
    if (this.gunner.mood === 'holds' && kind.gun !== 'light' && !kind.flies && this.wits.mood !== 'braces' && this.wits.mood !== 'dodges') { i.drive = i.steer = 0; i.brake = true; this.wits.waits(); }
    if (kind.reads) { const o = foe ? Math.atan2(short(this.z - foe.z), short(foe.x - this.x)) - this.yaw : 0, was = this.tools.warnings, how = this.tools.step(i, sim, { dt, far: foe ? this.far : Infinity, off: Math.atan2(Math.sin(o), Math.cos(o)), seen: !!foe?.seen, fights: this.wits.hunts && !orders.truce && !orders.peaceful && (orders.waits ?? null) === null, stirred: this.wits.stirred, mood: this.wits.mood, along: v.x * f[0] + v.y * f[1] + v.z * f[2] }); if (how) this.wits.learn(how); this.gunner.warnings += this.tools.warnings - was; }
    if (this.plan.kind === 'whirligig') i.c = this.wits.stirred ? 1 : this.still ? 0 : 0.25; const sees = foe && kind.gun && (this.wits.hunts || this.wits.mood === 'looks' && this.wits.fierce) && !orders.truce && !orders.peaceful; if (!sees) this.target = null; else if (this.target) this.target.seen = foe.seen; else this.target = { at: p, v: [0, 0, 0], seen: foe.seen }; this.still = fast < 1;
    // ---- can it go on? ------------------------------------------------------------------------------
    this.tipped = up < 0.35 && fast < 4 ? this.tipped + dt : 0; if (fromHome(this.x, this.z) < SHY * 0.5) return 'home'; if (!this.touched && (this.tipped > BACKSPACE || !kind.flies && this.wits.lost > (this.wits.stirred ? VAIN : grip && !this.beached && this.tries % 2 === 0 ? HELD : BACKSPACE))) { this.rose = true; return null; }
    if (this.plan.kind === 'fizz' && !this.bangs) return 'bang'; if (!this.left) return 'worn'; if (kind.flies) return sim.copter.any ? (this.tipped > TIPPED ? 'tipped' : null) : 'drive';
    const whole = sim.whole(), on = sim.wheels.filter(w => whole[w.body]); if (on.length < (this.parts.length && kind.skids ? 3 : 2)) return 'wheels'; if (!sim.engines.some(e => { if (!alive(m, e.part)) return false; const turns = sim.drive!.effect(e.node); return on.some(w => Math.abs(turns[w.node]) > 1e-6); })) return 'drive';
    return this.tipped > TIPPED ? 'tipped' : this.wits.lost > VAIN ? 'stuck' : null;
  }
  private counted = [0, 0];
  /** It shows what it has been through: now and then something that is only there for looks comes off and lies in the grass. */
  private shed() {
    this.shedAt = this.left - 0.24; const { sim, strain } = this; if (!strain || sim.bodies.length > 14) return; const on = formOf(this.plan).face.on.join(), list = this.parts.filter(p => defOf(p).shape && !cells(p).some(c => c.join() === on)), was = sim.m!.bodies.length;
    for (let n = 0; n < 4 && list.length; n++) { const [p] = list.splice(Math.floor(this.luck() * list.length), 1), mine = strain.bonds.filter(b => b.kind === 'stud' && (b.a === p.uid || b.b === p.uid) && !sim.cuts.has(b.key)); if (!mine.length) continue; const cuts = new Set(sim.cuts); for (const b of mine) cuts.add(b.key);
      const m = compile(this.parts, cuts); if (m.bodies.length !== was + 1) continue; for (const k of cuts) sim.cuts.add(k); sim.reform(m); this.strain = null; this.version++; const b = sim.bodies[m.bodyOf.get(p.uid)!], c = b.worldCom(), a = this.at, l = Math.hypot(c.x - a[0], c.z - a[2]) || 1, v = b.linvel(); b.setLinvel({ x: v.x + ((c.x - a[0]) / l) * 4, y: v.y + 6, z: v.z + ((c.z - a[2]) / l) * 4 }, true); b.setAngvel({ x: this.luck() * 8 - 4, y: this.luck() * 8 - 4, z: this.luck() * 8 - 4 }, true); return; }
  } private shedAt = 0.76;
  private get firmly() { return this.level.holds * Math.sqrt(this.kind.solid) * (0.3 + 0.7 * this.left); }
  /** Somebody else has to wait for the ground first. */
  waited() { return ++this.wait > 6 ? !(this.wait = 0) : false; }
  /** From now on nobody steers it: it is left to the physics engine like anything else that lies about. What held it together lets go in a few places, with a jump. */
  stop(pops = 0) {
    if (!this.strain && pops) this.strain = new Strain(this.sim, this.parts);
    this.state = 'beaten'; this.calm = 0; this.gunner.rest(); const { sim } = this; for (const s of [...sim.guns.shells]) sim.guns.drop(s); sim.guns.rounds = []; if (!pops || !this.strain) return;
    const ends = this.strain.bonds.filter(b => b.kind === 'stud' && b.a !== b.b && !sim.cuts.has(b.key)), many = new Map<number, number>(); for (const b of ends) for (const u of [b.a, b.b]) many.set(u, (many.get(u) ?? 0) + 1); const loose = ends.filter(b => Math.min(many.get(b.a)!, many.get(b.b)!) <= 2), was = sim.m!.bodies.length;
    for (let n = 0; n < 30 && loose.length && sim.cuts.size < 60; n++) { const [b] = loose.splice(Math.floor(this.luck() * loose.length), 1); sim.cuts.add(b.key); if (n % 4 === 3 || !loose.length) { const m = compile(this.parts, sim.cuts); if (m.bodies.length >= was + pops || !loose.length) { sim.reform(m); break; } } }
    this.version++; const m = sim.m!, mid = this.at, far = sim.bodies.map(b => b.mass()), most = Math.max(...far); sim.bodies.forEach((b, i) => { if (i === m.main || far[i] === most) return; const c = b.worldCom(), v = b.linvel(), l = Math.hypot(c.x - mid[0], c.z - mid[2]) || 1, out = 2.5 + this.luck() * 3; b.setLinvel({ x: v.x + ((c.x - mid[0]) / l) * out, y: Math.max(v.y, 0) + 5 + this.luck() * 5, z: v.z + ((c.z - mid[2]) / l) * out }, true); b.setAngvel({ x: (this.luck() - 0.5) * 9, y: (this.luck() - 0.5) * 9, z: (this.luck() - 0.5) * 9 }, true); });
  } private calm = 0;
  /** A beaten one: remembers where it was, for drawing, and rests when it has come to a stop. */
  lie() { const { sim } = this; sim.snapshot(); if (this.beat++ % 60) return; const o = sim.pose(sim.m!.main).p; this.x = o[0] + frame.x; this.z = o[2] + frame.z; const calm = sim.bodies.every(b => { const v = b.linvel(), w = b.angvel(); return Math.hypot(v.x, v.y, v.z) < 0.25 && Math.hypot(w.x, w.y, w.z) < 0.25; }); if (!calm) this.calm = 0; else if (++this.calm === 3) for (const b of sim.bodies) b.sleep(); else if (this.calm > 6) this.calm = 0; }
}

/** Can the player's machine still go on? It lost what it drives with, or has been lying on its side for a moment. */
class Mercy {
  private wheels = -1; private down = 0; private grace = 0; private was: V3 | null = null; private up = 1; private pace = 0;
  /** Every `dt` seconds; not for machines that never had wheels. */
  look(host: Sim, dt: number): boolean {
    const m = host.m!, b = host.bodies[m.main], t = b.worldCom(), v = b.linvel(), up = qrot(host.pose(m.main).q, [0, 1, 0])[1], speed = Math.hypot(v.x, v.y, v.z); if (this.wheels < 0) this.wheels = host.wheels.length;
    const at: V3 = [t.x + frame.x, t.y, t.z + frame.z], jump = this.was ? len([short(at[0] - this.was[0]), at[1] - this.was[1], short(at[2] - this.was[2])]) : 0; if (this.was && (jump > 3 + (speed + this.pace) * dt * 2 || this.up < 0.3 && up > 0.9)) this.grace = GRACE; this.was = at; this.up = up; this.pace = speed; this.grace -= dt;
    let helpless = false; if (this.wheels >= 3) { const whole = host.whole(), on = host.wheels.filter(w => whole[w.body]); helpless = on.length < 3 || !host.engines.some(e => { if (!alive(m, e.part)) return false; const turns = host.drive!.effect(e.node); return on.some(w => Math.abs(turns[w.node]) > 1e-6); }) || up < 0.3 && speed < 2.5; }
    this.down = helpless ? this.down + dt : 0; return this.down > 1.2 || this.grace > 0;
  }
}

/** All the robots of one outing. Call `tick` before every step of the machine whose world they share; when they are off there is none of this. */
export class Robots {
  list: Robot[] = []; parties = new Map<string, Party>(); news: RobotNews[] = []; peaceful: boolean; /** beaten on this outing */ beaten = 0; /** look for those that travel near by; otherwise there are only those that were added */ finds = true; /** how many may be awake: fewer on a computer that cannot keep up */ most = MOST; /** the player cannot go on, so they leave off */ truce = false; story: Story;
  private host: Sim; private many = 0; private steps = 0; /** the step in which hard work was done last */ private woke = -Infinity; private mercy = new Mercy(); private turns: Robot[] = []; private planner = new Planner(); private was: [number, number] | null = null; private opening = 120; /** there are rounds to be laid */ private behind = true;
  constructor(host: Sim, company: Company, story = new Story()) { this.host = host; this.peaceful = company !== 'on'; this.story = story; if (host.m && host.bodies.length) this.find(3); }
  /** One more, that stays where it is put until somebody comes. */
  add(at: { x: number; z: number }, plan: Plan) { const r = new Robot(this.host, plan, at, this.many++); this.list.push(r); return r; }
  get clock() { return this.story.clock; }
  /** Those that are worked out in full now. */
  get about() { return this.list.filter(r => r.awake); }
  private get here(): [number, number] { const t = this.host.bodies[this.host.m!.main].translation(); return [t.x + frame.x, t.z + frame.z]; }
  private far(r: Robot) { const [x, z] = this.here; return apart(x, z, r.x, r.z); }
  private tell(kind: RobotNews['kind'], robot: Robot, why?: Why) { this.news.push({ kind, robot, at: robot.at, ...(why ? { why } : {}) }); if (this.news.length > 60) this.news.shift(); }

  /** Who travels near by? Rounds are laid a little at a time, for so many milliseconds. */
  find(ms: number) {
    if (!this.finds) return; const [x, z] = this.here, near = crewsNear(x, z, RANGE), { story } = this; this.behind = !this.planner.work(near, ms);
    for (const c of near) { if (!c.trip || this.parties.has(c.id)) continue; const p = new Party(c, c.trip, story.late.get(c.id) ?? 0); this.parties.set(c.id, p); c.plans.forEach((plan, n) => { const r = new Robot(this.host, plan, c, this.many++, p, n); r.travel(story.clock, 0); const t = story.gone.get(r.id); if (t !== undefined && story.clock - t < AGAIN) r.state = 'gone'; p.robots.push(r); this.list.push(r); }); }
    for (const p of this.parties.values()) if (apart(x, z, p.crew.x, p.crew.z) > RANGE + 500 && p.robots.every(r => !r.sim.m && this.far(r) > SHOWS)) { this.parties.delete(p.crew.id); this.list = this.list.filter(r => r.party !== p); }
  }
  /** Could the player see it from where the machine is: no further off than this, and no land in between? */
  sees(r: Robot, most: number): boolean {
    const [x, z] = this.here, y = this.host.bodies[this.host.m!.main].translation().y + 6, dx = short(r.x - x), dz = short(r.z - z), d = Math.hypot(dx, dz); if (d > most) return false; if (d < 120) return true;
    for (let k = 1; k < 16; k++) { const q = k / 16; if (sample(x + dx * q, z + dz * q, 5, false) > y + (r.y + r.high + 9 - y) * q) return false; } return true;
  }
  /** Nobody comes out of nothing: they enter the picture from far away or from behind a hill. Only when an outing begins they are simply there. */
  private show() {
    const seen = (r: Robot) => this.sees(r, SHOWS), fresh = this.opening > 0;
    for (const p of this.parties.values()) if (!p.shown && (fresh ? p.robots.every(r => this.far(r) > WAKES) : p.robots.every(r => !seen(r)))) p.shown = true;
    for (const r of this.list) if (r.state === 'gone' && r.party && this.clock - (this.story.gone.get(r.id) ?? 0) > AGAIN && !seen(r)) { const p = r.party, again = new Robot(this.host, r.plan, r, this.many++, p, r.n); again.travel(this.clock, 0); this.story.gone.delete(r.id); this.list = this.list.map(q => (q === r ? again : q)); p.robots = p.robots.map(q => (q === r ? again : q)); }
  }
  /** Who goes for the player now? The nearest, and whoever is at it already rather than somebody new. The others get a side each, so that they do not bunch. */
  private share() {
    const all = this.list.filter(r => r.awake && r.wits.fierce && r.wits.hunts).sort((a, b) => a.far * (this.turns.includes(a) ? 0.6 : 1) - b.far * (this.turns.includes(b) ? 0.6 : 1)); this.turns = all.slice(0, AT_ONCE); const rest = all.slice(AT_ONCE); rest.forEach((r, i) => { r.orders = { ...r.orders, waits: [1.5, -1.5, 2.5, -2.5, 0.6, -0.6][i % 6] }; }); for (const r of this.turns) r.orders = { ...r.orders, waits: null };
  }
  /** One of them has seen somebody: those it travels with are at it too. */
  private wave(r: Robot) { for (const q of this.list) if (q !== r && q.awake && q.party === r.party && apart(q.x, q.z, r.x, r.z) < 120) q.called = 2; }
  /** One of them calls: its own crew comes, and others that are near. */
  private call(r: Robot) { for (const q of this.list) if (q !== r && q.awake && (q.party === r.party && q.party || apart(q.x, q.z, r.x, r.z) < 150)) q.called = 3; }

  tick() {
    const { host, story } = this; if (!host.m) return; let changed = false; const slow = this.steps++ % 12 === 0, here = this.here; story.clock += H; this.opening--;
    if (this.was && apart(here[0], here[1], ...this.was) > 250) this.opening = 60; this.was = here; // somebody was taken somewhere else
    if (this.steps % (this.behind ? 4 : 15) === 3) this.find(this.opening > 0 ? 3 : 1); if (this.steps % 30 === 11 || this.opening > 0 && slow) this.show(); if (slow) { this.share(); this.truce = this.mercy.look(host, 12 * H); for (const p of this.parties.values()) { p.held = p.waits ? p.held + 12 * H : Math.max(0, p.held - 24 * H); if (p.waits && (p.held < 15 || p.robots.some(r => r.stirred))) { p.late += 12 * H; story.late.set(p.crew.id, p.late); } p.waits = false; } }
    for (const r of this.list) {
      if (r.state === 'away' || r.state === 'waking') { const d = apart(r.x, r.z, ...here); r.far = d; const due = d < 700 ? 2 : 12; if ((this.steps + r.n) % due === 0) r.travel(story.clock, story.clock - r.stamp); }
      if (r.state === 'about') {
        let mate: Robot | null = null, d = 20; for (const q of this.list) { const l = q !== r && q.awake ? apart(q.x, q.z, r.x, r.z) : 99; if (l < d) { d = l; mate = q; } }
        const why = r.live({ peaceful: this.peaceful, waits: r.orders.waits ?? null, truce: this.truce }, story.clock, mate), { told, wits, gunner } = r;
        for (const b of r.sim.guns.news.splice(0)) if (host.guns.news.length < 80) host.guns.news.push({ ...b, theirs: true }); // heard and seen like the player's own
        for (const [k, n, kind] of [['alarms', wits.alarms, 'seen'], ['warnings', gunner.warnings, 'warned'], ['puzzled', wits.puzzled, 'puzzled'], ['learnt', wits.learnt, 'learnt'], ['calls', wits.calls, 'calls'], ['shrugs', r.shrugs, 'shrugs'], ['sores', r.sores, 'sore']] as const) if (n > told[k]) { told[k] = n; this.tell(kind, r); if (k === 'calls') this.call(r); if (k === 'alarms' && wits.fierce) this.wave(r); }
        if ((wits.mood === 'cheers') !== told.cheers) { told.cheers = !told.cheers; if (told.cheers) this.tell('cheers', r); } if ((wits.mood === 'hides') !== told.hides) { told.hides = !told.hides; if (told.hides) this.tell('hides', r); } 
        if (why && why !== 'home' && (r.touched || why === 'bang')) { const own = why === 'bang' && wits.mood === 'goes'; r.stop(why === 'tipped' || why === 'stuck' ? 2 : 5); changed = true; story.gone.set(r.id, story.clock); if (own) this.tell('spent', r); else { this.beaten++; r.won = true; this.tell('beaten', r, why); } } // its own fault does not count
        else if (r.rose) { r.rose = false; if (this.sees(r, SHOWS)) { r.frees(); } else { this.tell('up', r); r.again(story.clock); changed = true; } } // it is never put somewhere else before the player's eyes
        else if (why && this.far(r) > 70 || r.at[1] < groundAt(r.at[0], r.at[2]) - 12) { r.sleep(story.clock); changed = true; }
        else if (slow && this.far(r) > (r.stirred ? SLEEPS + 50 : SLEEPS)) { r.sleep(story.clock); changed = true; }
      } else if (r.state === 'beaten') { r.lie(); if (this.steps % 60 === 24 && this.far(r) > SLEEPS && (!this.sees(r, SHOWS) || this.list.filter(q => q.state === 'beaten').length > LIE)) { r.sim.leave(); r.state = 'gone'; r.version++; changed = true; } }
      else if (r.state === 'waking') {
        if (r.far > SLEEPS || !r.here) r.state = 'away'; else if (this.steps - this.woke > APART) { if (!r.prepare()) this.woke = this.steps; else if (r.far < WAKES && r.waited()) { this.woke = this.steps; if (this.about.length < this.most && r.wake()) changed = true; } } // it waits for the ground first
      }
    }
    if (slow) { // the nearest ones wake up, and if all places are taken whoever is further off and has nothing to do makes room
      const near = this.list.filter(r => r.state === 'away' && r.here && r.far < WAKES + 45).sort((a, b) => a.far - b.far), next = near[0], up = this.list.filter(r => r.state === 'about' || r.state === 'waking'); if (next && up.length < this.most) next.state = 'waking';
      else if (next || this.about.length > this.most) { const last = up.filter(r => r.awake && (!r.stirred || this.far(r) > 120)).sort((a, b) => this.far(b) - this.far(a))[0]; if (last && (this.about.length > this.most || this.far(last) > next.far + 40)) { last.sleep(story.clock); changed = true; } }
    }
    if (changed) { const all = this.about; invite(host, all.map(r => r.sim), g => all.find(r => r.sim === g)?.wits.input ?? idle()); }
    if (slow || changed) host.ahead = this.list.flatMap(r => (r.state === 'away' || r.state === 'gone' || r.state === 'waking' && r.far > WAKES + 20 ? [] : [[0, 0], [24, 24], [24, -24], [-24, 24], [-24, -24]].map(([u, w]) => ({ x: short(r.x - frame.x) + u, z: short(r.z - frame.z) + w }))));
  }
  /** The player chose otherwise: everybody leaves. */
  end() { for (const r of this.list) if (r.sim.m) r.sim.leave(); this.list = []; this.parties.clear(); this.host.ahead = []; invite(this.host, [], idle); this.host.guests = []; }
}
