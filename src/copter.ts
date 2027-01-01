import { propeller, thinned } from './air.ts';
import { airAt, breathOf, gripOf, pullAt } from './thinair.ts';
import type { Part } from './build.ts';
import { cells, defOf } from './build.ts';
import type { Machine } from './drivetrain.ts';
import type { V3 } from './math.ts';
import { add, clamp, cross, dot, len, mul, norm, qinv, qrot, sub } from './math.ts';
import type { Style } from './freestyle.ts';
import { Freestyle } from './freestyle.ts';
import { rated, reach } from './power.ts';
import type { Column, Lifter } from './rotors.ts';
import { agile, blow, flatOut, gives, isPilot, liftOf, shareOut, together, weigh } from './rotors.ts';
import type { Input, Sim } from './sim.ts';
import { frame } from './world.ts';
import { short } from './round.ts';

/**
 * Flying with propellers that point up. It works like the electronics in a real drone: from "stay here, level" or "go that way" follows how the machine should
 * lean, from that how hard it should be turned, and from that how hard each motor should push. All it ever does is press the keys of those motors, a little
 * more here and a little less there. How well that works is up to the motors, the propellers and the weight.
 *
 * What it does not know it notices: a load on the magnet, the wind, a weak motor or a bent frame all show as a push that nobody asked for, and are leaned against.
 */
const WEIGHT = 20, UP: V3 = [0, 1, 0], NONE: V3 = [0, 0, 0];
/** Studs a second it is asked for at most: forwards, aside, up and down. And how fast the nose comes round, in radians a second. */
const FAST = 26, ASIDE = 18, CLIMB = 8, SINK = 7, ROUND = 1.7;
/** How far it leans at most, and how high it goes by itself after taking off, for its nose dips when it leans. */
const LEAN = 0.6, HOP = 3;
/** What matters most when a machine cannot have everything: staying level, then staying up, then where the nose points. */
const LEVEL = 40, HIGH = 6, NOSE = 0.6;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export type Mode = 'rest' | 'fly';
/** What is known of a lifter from one step to the next. */
interface State { /** speed the motor should have, along its axis */ goal: number; /** most it can push just now, and how fast it turns then */ most: number; top: number; winds: number[] }

export class Copter {
  /** The Flight controller, and the motors it looks after. */ part: Part | null = null; lifters: Lifter[] = [];
  mode: Mode = 'rest'; /** how it is flown: Hold is done here, and by hand in freestyle.ts */ style: Style = 'hold'; free = new Freestyle();
  /** What it weighs with all it carries, what its motors could lift now and what they do lift, all as mass. For the panel. */ weight = 0; able = 0; lifting = 0;
  /** Height over what is below it, and over what comes next. */ clear = 0; ahead = 0; /** Seconds it has been asked to rise and did not. */ stuck = 0; /** It cannot keep its nose from going round. */ spins = false; /** It lies on its back or its side. */ over = false; /** On its back, with motors that can turn it over again. */ back = false;
  private sim: Sim; private m: Machine | null = null; private gears: unknown = null; private states: State[] = []; private base = 0; private mine: number[] = []; private turn: V3 = [1, 1, 1]; private belly = 1; private middle = 0; /** how far its parts reach out to the sides */ private reach = 1; private can = { lean: 1, nose: 1 }; /** hardest it is asked to turn its nose */ private swing = 1;
  private heading = 0; private rate = 0; private hold: { x: number; z: number; fx: number; fz: number } | null = null; private height: number | null = null; /** how high it goes after taking off, however short the key was pressed */ private hop: number | null = null; private aim: V3 = NONE;
  /** pushes and turning forces that nobody asked for, evened out */ private drift: V3 = NONE; private twist: V3 = NONE; private was: { v: V3; w: V3; f: V3; t: V3 } | null = null;
  private since = 0; private on = 0; private down = 0; private beat = 0; private lag = 0.1;
  constructor(sim: Sim) { this.sim = sim; }

  /** Anything to fly with? */ get any() { return this.lifters.length > 2; }
  get flying() { return this.mode === 'fly'; }
  /** Which way it is steered, as a direction on the ground. When it spins that is not where its nose points. */
  facing(): V3 { return [Math.cos(this.heading), 0, -Math.sin(this.heading)]; }

  fit(m: Machine) {
    this.m = m; this.part = m.parts.find(isPilot) ?? null; this.mode = 'rest'; this.lifters = []; this.states = []; this.drift = this.twist = this.aim = NONE; this.was = null; this.hold = null; this.height = null; this.since = this.on = this.down = this.stuck = this.rate = 0; this.spins = this.over = false; this.able = this.lifting = this.weight = 0; this.free.reset(); if (this.part) this.refit();
  }
  /** What to remember when something comes off, and going on with that. */
  keep() { const { mode, heading, rate, hold, height, aim, since, states, lifters } = this; return { mode, heading, rate, hold, height, aim, since, goals: new Map(lifters.map((l, i) => [l.engines[0].node >= 0 ? l.engines[0].rated.part : null, states[i].goal])) }; }
  again(k: ReturnType<Copter['keep']>) { if (!this.any) return; const { goals, ...rest } = k; Object.assign(this, rest); this.lifters.forEach((l, i) => { this.states[i].goal = goals.get(l.engines[0].rated.part) ?? 0; }); }
  private refit() {
    this.free.fit(); const { sim } = this, m = this.m!, D = sim.drive!, before = new Map(this.lifters.map((l, i) => [l.engines[0].rated.part, this.states[i]])); this.gears = D.N; this.base = m.bodyOf.get(this.part!.uid)!; const mine = together(m, this.base); this.mine = m.bodies.flatMap((_, i) => (mine[i] ? [i] : [])); const was = this.lifters;
    this.lifters = liftOf(m, D, sim.engines).lifters.filter(l => l.most > 0 && l.rotors.every(r => mine[r.body])); for (const l of was) if (!this.lifters.some(o => o.engines[0].rated.part === l.engines[0].rated.part)) this.letGo(l);
    this.states = this.lifters.map(l => before.get(l.engines[0].rated.part) ?? { goal: 0, most: l.most, top: l.speed, winds: l.rotors.map(() => 0) });
    const w = weigh(m, this.base); this.turn = w.turn; this.middle = w.at[2]; this.can = agile(this.lifters, w); this.swing = clamp(this.can.nose * 1.5, 0.3, 4); this.belly = w.at[1] - Math.min(...m.parts.filter(p => mine[m.bodyOf.get(p.uid)!] && defOf(p).layer !== 'link').flatMap(p => { const r = defOf(p).wheel?.r ?? 0.5; return cells(p).map(c => c[1] + 0.5 - r); })); this.reach = Math.max(0, ...m.parts.filter(p => mine[m.bodyOf.get(p.uid)!]).flatMap(p => cells(p).map(c => Math.hypot(c[0] - w.at[0], c[2] - w.at[2])))); this.weight = w.mass;
    // How long a motor takes to change its push by a fifth, with what it has to spare while hovering.
    const all = this.lifters.reduce((s, l) => s + l.most, 0), part = clamp((w.mass * WEIGHT) / (all || 1), 0.05, 0.95); this.lag = this.lifters.reduce((s, l) => { const v = l.speed * Math.sqrt(part), takes = blow(l, v * l.way).load * l.way, up = gives(l, v) - takes, spare = l.engines.some(e => e.only) ? Math.min(up, takes * 0.7) : up; // one that burns something is slowed down by nothing but the air
      return s + (l.inertia * 0.1 * v) / Math.max(spare, 1) / this.lifters.length; }, 0); this.lag = clamp(this.lag, 0.02, 0.5);
  }
  private letGo(l: Lifter) { for (const e of l.engines) this.sim.aim.hands.delete(e.rated.part.uid); }

  /** Before every step: how far is the key of each motor pressed in it? */
  step(input: Input, H: number) {
    if (!this.part) return; const { sim } = this; if (sim.drive!.N !== this.gears) this.refit(); if (!this.any) return;
    // ---- where it is and how it moves ----
    const { bodies } = sim; let mass = 0, com: V3 = NONE, v: V3 = NONE, knocked = 0; for (const i of this.mine) { const b = bodies[i], k = b.mass(), c = b.worldCom(), u = b.linvel(); mass += k; com = add(com, [c.x * k, c.y * k, c.z * k]); v = add(v, [u.x * k, u.y * k, u.z * k]); knocked += len(sim.hit[i] ?? NONE); } com = mul(com, 1 / mass); v = mul(v, 1 / mass); const G = WEIGHT * pullAt(com[1]), air = airAt(com[1]), bite = gripOf(air);
    const q = sim.pose(this.base).q, back = qinv(q), wv = bodies[this.base].angvel(), w: V3 = [wv.x, wv.y, wv.z], up = qrot(q, UP), nose = qrot(q, sim.forward()), yaw = Math.hypot(nose[0], nose[2]) > 0.2 ? Math.atan2(-nose[2], nose[0]) : this.heading, touching = knocked > mass * 1.2 || sim.wheels.some(o => o.grounded) || sim.mire.lying > 1;
    if (this.beat++ % 4 === 0) this.look(com, v, up[1]);

    // ---- what the propellers do just now, and what else pushes ----
    const speed = sim.drive!.speeds(), cols: Column[] = [], most: number[] = []; let f: V3 = NONE, t: V3 = NONE, can = 0; this.lifters.forEach((l, i) => {
      l.air = air; const s = this.states[i], now = speed[l.engines[0].node], at = Math.abs(s.goal) < 0.35 * l.speed ? 0.35 * l.speed * l.way : s.goal; let push = 0, cf: V3 = NONE, ct: V3 = NONE;
      l.rotors.forEach((r, k) => {
        const o = sim.pose(r.body), b = bodies[r.body], ax = qrot(o.q, r.axis), arm = sub(add(o.p, qrot(o.q, r.at)), com), c = b.worldCom(), u = b.linvel(), g = b.angvel(), vr = add([u.x, u.y, u.z], cross([g.x, g.y, g.z], sub(add(arm, com), [c.x, c.y, c.z]))); s.winds[k] = dot(vr, ax);
        const d = defOf(r.part).prop!, a = thinned(propeller(d, r.part.tune, now * r.ratio, s.winds[k]), bite), e = thinned(propeller(d, r.part.tune, at * r.ratio, s.winds[k]), bite), fa = mul(ax, a.thrust), fe = mul(ax, e.thrust);
        f = add(f, fa); t = add(t, sub(cross(arm, fa), mul(ax, a.stiff * (now * r.ratio - a.free)))); cf = add(cf, fe); ct = add(ct, sub(cross(arm, fe), mul(ax, e.stiff * (at * r.ratio - e.free)))); if (r.lifts) push += Math.max(1, e.thrust);
      });
      if ((this.beat + i) % 8 === 0 || !s.most) { const m = flatOut(l, s.winds); s.most = m.push; s.top = m.speed; } const b = qrot(back, ct); cols.push([dot(cf, up) / push, b[0] / push, b[1] / push, b[2] / push]); most.push(s.most); can += s.most;
    });
    const wb = qrot(back, w), I = this.turn, calmed = bodies[this.base].angularDamping(), tb = sub(qrot(back, t), [I[0] * wb[0] * calmed, I[1] * wb[1] * calmed, I[2] * wb[2] * calmed]); if (this.was && this.flying && !touching) {
      const { was } = this, k = 1 - Math.exp(-H / 0.22), j = 1 - Math.exp(-H / 0.3), seen = sub(mul(sub(v, was.v), mass / H), was.f); this.drift = add(this.drift, mul(sub(add(seen, [0, mass * G, 0]), this.drift), k));
      const dw = mul(sub(wb, was.w), 1 / H), felt = sub([I[0] * dw[0], I[1] * dw[1], I[2] * dw[2]], was.t); this.twist = add(this.twist, mul(sub(felt, this.twist), j)); const big = mass * 12, n = len(this.twist); if (n > big) this.twist = mul(this.twist, big / n); const far = mass * G * 1.5, l = len(this.drift); if (l > far) this.drift = mul(this.drift, far / l);
    } this.was = { v, w: wb, f, t: tb };
    const heavy = Math.max(mass * 0.2, mass - this.drift[1] / G); this.weight += (heavy - this.weight) * Math.min(1, H * 6); this.able += (can / G - this.able) * Math.min(1, H * 4); this.lifting += (Math.max(0, f[1]) / G - this.lifting) * Math.min(1, H * 6);

    if (this.style !== 'hold') { this.byHand(input, H, { com, v, q, w: wb, up, yaw, mass, G, touching, speed }); return; }

    // ---- what the keys ask for ----
    const climb = input[this.part.channel as 'a'] || 0, ahead = input.drive, aside = input.side ?? 0, steer = input.steer, roll = this.rolls, asked = climb > 0 || !roll && !!(ahead || aside || steer); this.over = up[1] < 0.35 && touching; this.back = up[1] < -0.1 && (this.back || touching) && this.clear < 8 && this.lifters.every(l => l.engines.every(o => !o.only));
    if (this.mode === 'rest') {
      this.stuck = 0; this.heading = yaw; if (!asked) { this.idle(speed, H); return; } this.mode = 'fly'; this.since = this.on = this.down = 0; this.drift = this.twist = this.aim = NONE; this.rate = 0; this.height = this.hop = com[1] + HOP + this.reach * 0.6; this.hold = this.here(com);
    }
    this.since += H; this.on = touching ? 0 : this.on + H; const free = this.on > 0.12 && (this.clear > 0.35 || this.since > 2), low = this.on < 0.12 && this.clear < 0.8 && Math.abs(v[1]) < 2.5;
    this.down = low && climb <= 0 && (climb < 0 || this.since > 2.5) && (!this.over || this.since > 4) && !(!roll && (ahead || aside)) || this.over && this.since > 5 && climb <= 0 ? this.down + H : 0; if (this.down > (climb < 0 ? 0.12 : 0.45)) { this.mode = 'rest'; this.hold = null; this.height = null; this.idle(speed, H); return; }
    this.stuck = climb > 0 && this.on < 0.12 && this.since > 1 ? this.stuck + H : 0;

    // ---- how fast it should go, and from that how hard it should be pushed ----
    const quick = clamp(1 / (1.3 * this.lag + 0.05), 1.8, 11), calm = quick / 2.4, slow = Math.min(calm / 2, 1.6); // each of these follows the one before it, so each has to be slower
    const spin = dot(w, UP); this.spins = free && Math.abs(spin) > 1.9 && Math.abs(spin - this.rate) > 1.2 ? true : this.spins && Math.abs(spin) > 0.8;
    const go = [this.facing(), cross(this.facing(), UP)], lean = clamp(Math.acos(clamp((heavy * G) / (0.93 * can), 0, 1)), 0.1, LEAN); let want: V3 = add(mul(go[0], ahead * FAST), mul(go[1], aside * ASIDE)); const wl = Math.hypot(want[0], want[2]); if (wl > FAST) want = mul(want, FAST / wl);
    if (ahead || aside) this.hold = null; else { const vh = Math.hypot(v[0], v[2]); if (!this.hold && vh < 1.2) this.hold = this.here(add(com, mul([v[0], 0, v[2]], 0.5 / slow))); if (this.hold) { const d: V3 = [this.hold.x + short(this.hold.fx - frame.x) - com[0], 0, this.hold.z + short(this.hold.fz - frame.z) - com[2]], l = len(d); if (l > 12) this.hold = null; else want = mul(d, Math.min(slow * 0.45, 4 / (l || 1))); } }
    const far = Math.max(0, this.clear), sink = Math.min(SINK, 1.3 + far * 0.75); let rise: number; if (climb) { rise = climb > 0 ? climb * CLIMB : climb * sink; this.height = null; if (climb < 0) this.hop = null; } else { if (this.hop === null && this.height !== null && Math.abs(this.height - com[1]) > 6) this.height = null; if (this.height === null && Math.abs(v[1]) < 2) this.height = com[1] + v[1] * 0.35; if (this.hop !== null) { if (com[1] > this.hop - 0.3) this.hop = null; else this.height = Math.max(this.height ?? 0, this.hop); } rise = this.height === null ? 0 : clamp((this.height - com[1]) * 1.1, -sink, CLIMB * 0.6); }
    if (free && climb >= 0 && (ahead || aside || Math.hypot(v[0], v[2]) > 3) && this.ahead < 3) { rise = Math.max(rise, Math.min(CLIMB, (3 - this.ahead) * 2)); if (this.height !== null) this.height = Math.max(this.height, com[1]); } // not with its nose into the hill
    const pull: V3 = free ? mul(sub(want, [v[0], 0, v[2]]), slow) : NONE, most1 = G * Math.tan(lean), pl = len(pull); const a = pl > most1 ? mul(pull, most1 / pl) : pull, step = clamp(13 * Math.sqrt(this.can.lean), 8, 50) * H, da = sub(a, this.aim), dl = len(da); this.aim = dl > step ? add(this.aim, mul(da, step / dl)) : a;
    const lift = clamp((rise - v[1]) * Math.min(3, calm), -9, 9), need: V3 = [mass * this.aim[0] - this.drift[0], mass * (G + lift) - this.drift[1], mass * this.aim[2] - this.drift[2]]; if (!free) need[0] = need[2] = 0; const side = Math.hypot(need[0], need[2]), lim = Math.max(need[1], mass * G * 0.4) * Math.tan(Math.min(lean + 0.12, 0.75)); if (side > lim) { need[0] *= lim / side; need[2] *= lim / side; } const dir = norm([need[0], Math.max(need[1], mass * G * 0.3), need[2]]);

    // ---- leaning and turning ----
    if (steer) { const lead = wrap(this.heading - yaw) * steer, most = Math.min(ROUND, 11 / (Math.hypot(v[0], v[2]) + 1)); this.rate += clamp(steer * most - this.rate, -4 * H, 4 * H); if (this.spins || lead < 2.6) this.heading = wrap(this.heading + this.rate * H); } else if (this.rate) { this.rate -= clamp(this.rate, -5 * H, 5 * H); this.heading = wrap(this.heading + this.rate * H); }
    const e = cross(up, dir), sin = len(e), angle = Math.atan2(sin, dot(up, dir)), about = sin > 1e-6 ? mul(e, 1 / sin) : nose, tips = Math.min(6, calm * angle, Math.sqrt((angle > 0.5 ? 2 : 1) * Math.max(0.3, this.can.lean) * angle)), flat = sub(w, mul(up, dot(w, up))), err = this.spins ? 0 : wrap(this.heading - yaw), round = this.spins ? 0 : Math.sign(err) * Math.min(ROUND * 1.2, Math.abs(err) * 1.5, Math.sqrt(1.1 * Math.max(0.03, this.can.nose) * Math.abs(err)));
    let force = mul(sub(mul(about, tips), flat), quick); const hard = len(force); const firm = Math.max(1, this.can.lean) * (angle > 0.5 ? 3 : 1.3); if (hard > firm) force = mul(force, firm / hard); const alpha = qrot(back, add(force, mul(up, clamp((round - dot(w, up)) * Math.min(3, quick), -this.swing, this.swing)))), gx = cross(wb, [I[0] * wb[0], I[1] * wb[1], I[2] * wb[2]]);
    const ramp = clamp(this.since / 0.7, 0.25, 1), still = free ? 1 : 0.5, whole = Math.max(angle > 1 ? can * 0.35 : 0, up[1] > 0.1 ? clamp(need[1] / Math.max(up[1], 0.5), 0, can * 1.2) * ramp : 0), // on its side it keeps them turning, or it could not right itself
       arm2 = (I[0] + I[2]) / (2 * mass), wish: Column = [whole, I[0] * alpha[0] * still + gx[0] - this.twist[0], I[1] * alpha[1] * still - this.twist[1], I[2] * alpha[2] * still + gx[2] - this.twist[2]];
    const share = shareOut(cols, wish, most.map(x => x * 0.05), most.map(x => Math.max(x, 1)), [HIGH / mass ** 2, (LEVEL * arm2) / I[0] ** 2, ((this.spins || this.can.nose < 0.02 ? 0 : NOSE) * arm2) / I[1] ** 2, (LEVEL * arm2) / I[2] ** 2]);
    // On its back on the ground, motors that turn both ways push one side up backwards. That is how a drone gets on its feet again.
    if (this.back && climb > 0) { const s = qrot(q, [0, 0, 1])[1] < 0 ? -1 : 1, mid = this.lifters.map(l => l.rotors.reduce((t, r) => t + (r.at[2] - this.middle) / l.rotors.length, 0) * s), far = Math.max(...mid); this.lifters.forEach((_, i) => { share[i] = mid[i] > far * 0.3 ? -most[i] * 0.9 : 0; }); }
    this.lifters.forEach((l, i) => this.drive(l, this.states[i], share[i], speed[l.engines[0].node], H));
  }
  /** Flown by hand. What Hold knows is kept ready, so that it can take over at any moment. */
  private byHand(input: Input, H: number, n: { com: V3; v: V3; q: [number, number, number, number]; w: V3; up: V3; yaw: number; mass: number; G: number; touching: boolean; speed: number[] }) {
    const { sim, free } = this, s = input.sticks ?? { throttle: 0, roll: 0, pitch: 0, yaw: 0, flip: false }; this.hold = null; this.height = this.hop = null; this.drift = this.twist = this.aim = NONE; this.was = null; this.rate = this.down = this.stuck = 0; this.since = 3; this.spins = false; this.on = n.touching ? 0 : this.on + H;
    if (n.up[1] > 0.2) this.heading = n.yaw; free.weigh(this.lifters, n.mass * n.G); if (this.mode === 'rest') { if (s.throttle < 0.03 && !s.flip) { this.over = n.up[1] < 0.35 && n.touching; this.back = this.over; this.idle(n.speed, H); return; } this.mode = 'fly'; free.reset(); if (this.over) free.down = 1; }
    const out = free.step(this.style, s, this.lifters, { H, q: n.q, w: n.w, v: n.v, com: n.com, forward: sim.forward(), mass: n.mass, I: this.turn, g: n.G, touching: n.touching, clear: this.clear, lag: this.lag, speed: n.speed, winds: this.states.map(s => s.winds),
      rotor: (l, k) => { const r = l.rotors[k], o = sim.pose(r.body); return { arm: sub(add(o.p, qrot(o.q, r.at)), n.com), axis: qrot(o.q, r.axis) }; } });
    this.over = this.back = free.down > 0.4; if (!out) { this.mode = 'rest'; this.idle(n.speed, H); return; } this.lifters.forEach((l, i) => { this.states[i].goal = out.goal[i]; this.turnTo(l, out.goal[i], n.speed[l.engines[0].node], H, 1, this.states[i].winds); });
  }
  /** Does it also drive on wheels with W? Then W stays with them until it is in the air. */
  get rolls() { return this.sim.engines.some(e => e.part.channel === 'drive' && !this.lifters.some(l => l.engines.some(o => o.rated.part === e.part)) && this.sim.wheels.some(w => Math.abs(this.sim.drive!.effect(e.node)[w.node]) > 1e-9)); }
  private here(p: V3) { return { x: p[0], z: p[2], fx: frame.x, fz: frame.z }; }
  /** How much room is there below its lowest corner, here and a little further on? What it carries does not count. */
  private look(com: V3, v: V3, up: number) {
    const { sim } = this, own = new Set([...sim.bodies, ...sim.grip.holds.map(h => h.body), ...sim.works.bodies()].map(b => b.handle)), low = this.belly * Math.max(0, up) + this.reach * Math.sqrt(Math.max(0, 1 - up * up)) * (up > 0.985 ? 0 : 1), down = (x: number, z: number) => { const hit = sim.world.castRay(new sim.R.Ray({ x, y: com[1], z }, { x: 0, y: -1, z: 0 }), 60, true, undefined, undefined, undefined, undefined, c => c.collisionGroups() !== 0 && !own.has(c.parent()?.handle ?? -1)); return (hit ? hit.timeOfImpact : 60) - low; };
    this.clear = down(com[0], com[2]); this.ahead = Math.hypot(v[0], v[2]) > 2 ? Math.min(this.clear, down(com[0] + v[0] * 0.8, com[2] + v[2] * 0.8)) : this.clear;
  }
  /** On the ground the propellers turn slowly, to show that they are ready. */
  private idle(speed: number[], H: number) { this.lifters.forEach((l, i) => { const s = this.states[i], v = l.speed * 0.14 * l.way; s.goal = v; this.turnTo(l, v, speed[l.engines[0].node], H, 0.25); }); }
  /** Finds the speed that gives this push, and presses the keys for it. */
  private drive(l: Lifter, s: State, push: number, now: number, H: number) {
    let lo = push < 0 ? -s.top * 1.1 : 0, hi = s.top * 1.1, v = clamp(s.goal * l.way, lo, hi); for (let i = 0; i < 9; i++) { const p = blow(l, v * l.way, s.winds).push; if (Math.abs(p - push) < 0.15) break; if (p < push) lo = v; else hi = v; const u = p > 1 && push > 1 && v > 1 ? v * Math.sqrt(push / p) : NaN; v = u > lo && u < hi ? u : (lo + hi) / 2; }
    s.goal = v * l.way; this.turnTo(l, s.goal, now, H);
  }
  /** Turning force for what the air takes and for getting there within a few steps, and how far down the key has to be for that. */
  private turnTo(l: Lifter, goal: number, now: number, H: number, part = 1, /** by hand it goes much faster, and then the wind it flies into counts */ winds?: number[]) {
    const need = blow(l, now, winds).load + (l.inertia * (goal - now)) / (H * 4), all = l.engines.reduce((s, e) => s + rated(e.rated).torque * Math.abs(e.ratio), 0);
    for (const e of l.engines) { const p = rated(e.rated), sign = this.sim.engines.find(o => o.part === e.rated.part)?.sign ?? 1, t = ((need * p.torque * Math.abs(e.ratio)) / all / e.ratio) * sign, w = now * e.ratio * sign, u = e.only ? clamp(t / (reach(p, Math.abs(w)) * breathOf(e.rated.part, l.air ?? 1)), 0, 1) : clamp((w + (clamp(t, -p.torque * part, p.torque * part) * p.speed * p.fade) / p.torque) / p.speed, -1, 1); this.sim.aim.hands.set(e.rated.part.uid, u); }
  }
}
