import { propeller, thinned } from './air.ts';
import type { Part } from './build.ts';
import { defOf } from './build.ts';
import type { V3 } from './math.ts';
import { add, clamp, cross, dot, len, mul, norm, qinv, qrot, smooth, sub } from './math.ts';
import { rated, reach } from './power.ts';
import type { Lifter } from './rotors.ts';
import { blow, flatOut, shareOut } from './rotors.ts';
import { breathOf, gripOf } from './thinair.ts';

/**
 * Flying by hand, as with a real racing drone. The sticks ask how fast it should turn, or how far it should lean, and a controller like the one in a real
 * drone (rates, a P, I and D for every axis, a mixer with air mode) finds out how hard each motor should push for that. It knows no height and no place: the
 * throttle goes straight to the motors. All it does is press the keys of those motors, as copter.ts does for Hold. So how crisp a machine is
 * follows from its motors, its blades, its weight and how far out that sits.
 */
export type Style = 'hold' | 'angle' | 'horizon' | 'acro';
export const STYLES: Style[] = ['hold', 'angle', 'horizon', 'acro'];
/** Where the sticks are, each from -1 to 1: to the right, nose down and nose to the right are above zero. The throttle goes from 0 to 1. */
export interface Sticks { throttle: number; roll: number; pitch: number; yaw: number; /** on its back: turn over */ flip: boolean; /** Acro: turns this fast to the right and nose down, in degrees a second, whatever the two sticks say */ turn?: [number, number] }
/** Degrees a second for each bit of stick near the middle, and with the stick all the way; `expo` keeps the middle calm for longer. */
export interface Rate { centre: number; most: number; expo: number }
export interface Tuning { roll: Rate; pitch: Rate; yaw: Rate; /** where the throttle is finest, and how much finer */ mid: number; fine: number; /** how far it leans at most in Angle and Horizon, in degrees */ lean: number }
export const TUNING: Tuning = { roll: { centre: 150, most: 670, expo: 0.35 }, pitch: { centre: 150, most: 670, expo: 0.35 }, yaw: { centre: 120, most: 400, expo: 0.2 }, mid: 0.3, fine: 0.3, lean: 55 };

const RAD = Math.PI / 180, UP: V3 = [0, 1, 0], NONE: V3 = [0, 0, 0];
/** How fast it should turn for this much stick, in degrees a second: the "actual rates" of Betaflight. */
export function rateOf(r: Rate, stick: number): number { const x = clamp(Math.abs(stick), 0, 1), e = x * (r.expo * x ** 5 + x * (1 - r.expo)); return Math.sign(stick) * (x * r.centre + Math.max(0, r.most - r.centre) * e); }
/** What the motors get for this much throttle. It is the same at both ends and at `mid`, and flatter round there. */
export function throttleOf(t: Pick<Tuning, 'mid' | 'fine'>, x: number): number { const d = clamp(x, 0, 1) - t.mid, far = d > 0 ? 1 - t.mid : t.mid; return far < 1e-6 ? t.mid : clamp(t.mid + d * (1 - t.fine + t.fine * (d / far) ** 2), 0, 1); }
/** The push of a motor grows faster than its throttle. */
const CURVE = 1.6;
/** The part of all its push that this throttle gives, standing still; and the throttle for that. */
export const pushAt = (throttle: number) => clamp(throttle, 0, 1) ** CURVE, throttleFor = (push: number) => clamp(push, 0, 1) ** (1 / CURVE);
/** Motors never stop in the air: the part of their speed that they keep. */
const IDLE = 0.07;
/** What counts most when a machine cannot have everything: how it turns, then its nose, and then how hard it pushes. That is what keeps it steady at full throttle and at none. */
const TURN = 400, NOSE = 12, PUSH = 1;

/** What is known of a machine in this step; see `step` in copter.ts. */
export interface Now { H: number; q: [number, number, number, number]; /** how fast it turns, in its own axes */ w: V3; v: V3; com: V3; forward: V3; mass: number; I: V3; g: number; touching: boolean; clear: number; lag: number; speed: number[]; rotor: (l: Lifter, k: number) => { arm: V3; axis: V3 }; winds: number[][] }

/** How hard a motor pulls with its key held this far down, at this speed of the first one. */
function pulls(l: Lifter, u: number, w: number): number {
  let t = 0; for (const e of l.engines) { const p = rated(e.rated), v = w * Math.abs(e.ratio); t += (e.only ? u * Math.min(reach(p, v), (p.torque / (p.speed * p.fade)) * (p.speed - v)) * breathOf(e.rated.part, l.air ?? 1) : clamp((p.torque / (p.speed * p.fade)) * (u * p.speed - v), -p.torque, Math.min(p.torque, e.power / Math.max(v, 1)))) * Math.abs(e.ratio); } return t;
}
/** The speed it settles at with its key held this far down. */
export function settles(l: Lifter, u: number, winds?: number[]): number { let lo = 0, hi = Math.min(...l.engines.map(e => rated(e.rated).speed / Math.abs(e.ratio))) * 1.2; for (let i = 0; i < 13; i++) { const w = (lo + hi) / 2; if (pulls(l, u, w) > blow(l, w * l.way, winds).load * l.way) lo = w; else hi = w; } return lo; }

export class Freestyle {
  tuning: Tuning = TUNING;
  /** The throttle that carries its weight when it hovers, and how much harder than that it can push. */ hover = 0.5; power = 1;
  /** Lying on its side or back, for this long. */ down = 0;
  private soft: V3 = NONE; private was: V3 = NONE; private bent: V3 = NONE; private sum: V3 = NONE; private before: V3 | null = null; private keys = new Map<Part, number[]>(); private throttle = 0; private air = 0; private low = 0;
  /** Finds both for what it weighs now. */
  weigh(lifters: Lifter[], weight: number) { this.power = lifters.reduce((t, l) => t + l.most, 0) / Math.max(weight, 1e-6); const want = throttleFor(1 / this.power); let lo = 0, hi = 1; for (let i = 0; i < 14; i++) { const x = (lo + hi) / 2; if (throttleOf(this.tuning, x) < want) lo = x; else hi = x; } this.hover = hi; }
  reset() { this.soft = this.was = this.bent = this.sum = NONE; this.before = null; this.throttle = this.air = this.low = this.down = 0; }
  fit() { this.keys.clear(); }
  /** How far down the key is for each part of its push, in steps of a 24th. */
  private key(l: Lifter, part: number): number {
    const id = l.engines[0].rated.part; let t = this.keys.get(id); if (!t) { t = []; let u = 0; for (let i = 0; i <= 24; i++) { const want = (i / 24) * l.most; let lo = u, hi = 1; for (let k = 0; k < 12 && i; k++) { const m = (lo + hi) / 2; if (blow(l, settles(l, m) * l.way).push < want) lo = m; else hi = m; } u = i === 24 ? 1 : i ? hi : 0; t.push(u); } this.keys.set(id, t); }
    const x = clamp(part, 0, 1) * 24, i = Math.min(23, Math.floor(x)); return t[i] + (t[i + 1] - t[i]) * (x - i);
  }
  /** Standing on the ground with the throttle closed. */
  get rests() { return this.low > 0.4; }

  /** The speed that each motor should have now. `null` means it should stand by. */
  step(style: Style, s: Sticks, lifters: Lifter[], n: Now): { goal: number[] } | null {
    const { H, w, I } = n, back = qinv(n.q), up = qrot(n.q, UP), f = norm([n.forward[0], 0, n.forward[2]]), r = cross(f, UP), fast = len(n.v);
    this.air = n.touching ? 0 : this.air + H; const part = pushAt(throttleOf(this.tuning, s.throttle));
    this.down = up[1] < 0.35 && this.air < 0.25 && fast < 5 ? this.down + H : 0; this.low = this.air < 0.15 && s.throttle < 0.03 && fast < 3 && !s.flip ? this.low + H : 0; if (this.rests) { this.soft = this.was = this.bent = this.sum = NONE; this.before = null; this.throttle = 0; return null; }
    if (this.down > 0.4) { // On its back the motors on one side push the other way, and it turns over. Nothing else happens there, however the sticks are.
      this.sum = this.soft = this.was = this.bent = NONE; this.before = null; this.throttle = 0; if (!s.flip) return { goal: lifters.map(() => 0) }; let about = qrot(back, cross(up, UP)); about = len(about) > 0.35 ? norm(about) : mul(f, dot(about, f) < 0 ? -1 : 1);
      const turns = lifters.map(l => l.rotors.reduce((t, _, k) => { const { arm, axis } = n.rotor(l, k); return t + dot(qrot(back, cross(arm, axis)), about); }, 0)), far = Math.min(...turns); return { goal: lifters.map((l, i) => (turns[i] < far * 0.3 ? -l.speed * 0.95 * l.way : 0)) };
    }
    // ---- what the sticks ask for ----
    const t = this.tuning, hand = style === 'acro' ? s.turn : undefined, free: V3 = [(hand ? clamp(hand[0], -t.roll.most, t.roll.most) : rateOf(t.roll, s.roll)) * RAD, (hand ? clamp(hand[1], -t.pitch.most, t.pitch.most) : rateOf(t.pitch, s.pitch)) * RAD, rateOf(t.yaw, s.yaw) * RAD], spin = (a: V3): V3 => add(add(mul(f, a[0]), mul(r, -a[1])), [0, -a[2], 0]), quick = clamp(1 / (1.6 * n.lag + 0.028), 3, 16);
    let want = spin(free); if (style !== 'acro') {
      const nose = qrot(n.q, f), flat = Math.hypot(nose[0], nose[2]) > 0.15 ? norm([nose[0], 0, nose[2]]) : norm([up[0] * -Math.sign(nose[1]), 0, up[2] * -Math.sign(nose[1])]), side = cross(flat, UP), a = Math.hypot(s.roll, s.pitch), k = (Math.min(1, a) * t.lean * RAD) / (a || 1), dir = norm(add(UP, add(mul(flat, Math.tan(Math.min(1.35, Math.abs(s.pitch * k))) * Math.sign(s.pitch)), mul(side, Math.tan(Math.min(1.35, Math.abs(s.roll * k))) * Math.sign(s.roll))))), e = cross(up, dir), sin = len(e), off = Math.atan2(sin, dot(up, dir)), pace = Math.min(off * Math.min(quick * 0.42, 6), 9);
      const level = add(qrot(back, mul(sin > 1e-3 ? mul(e, 1 / sin) : nose, pace)), [0, -free[2], 0]), own = style === 'horizon' ? smooth(0.55, 0.95, Math.max(Math.abs(s.roll), Math.abs(s.pitch))) : 0; want = add(mul(level, 1 - own), mul(want, own));
    }
    // ---- how hard it should be turned for that ----
    const k = 1 - Math.exp(-H / 0.014); this.soft = add(this.soft, mul(sub(want, this.soft), k)); const ahead = mul(sub(this.soft, this.was), 1 / H); this.was = this.soft; const grounded = this.air < 0.06, lifts = part * this.power; // the steps of a screen are evened out
    const off = sub(this.soft, w), turned = this.before ? mul(sub(w, this.before), 1 / H) : NONE; this.before = w; this.bent = add(this.bent, mul(sub(turned, this.bent), 1 - Math.exp(-H / 0.016))); const calm = 1 / (1 + (len(ahead) / 10) ** 2); // while the sticks are on the move, being behind is no fault
    const twist = [0, 1, 2].map(i => quick * off[i] + this.sum[i] + 0.75 * ahead[i] - 0.12 * this.bent[i]) as V3, gyro = cross(w, [I[0] * w[0], I[1] * w[1], I[2] * w[2]]), firm = grounded ? clamp((lifts - 0.5) * 2, 0, 0.6) : 1;
    // ---- sharing it out ----
    this.throttle += clamp(part - this.throttle, -H / 0.03, H / 0.03); const bite = gripOf(lifters[0].air ?? 1), cols: [number, number, number, number][] = [], lo: number[] = [], hi: number[] = [], top: number[] = []; let base = 0; lifters.forEach((l, i) => {
      const winds = n.winds[i], m = flatOut(l, winds), held = settles(l, this.key(l, this.throttle), winds), most = Math.max(m.push, 1), v = Math.max(Math.abs(n.speed[l.engines[0].node]), l.speed * 0.5); let c: V3 = NONE, sum = 0, high = 0; top.push(Math.max(m.speed, l.speed * IDLE * 1.5));
      l.rotors.forEach((o, j) => { const { arm, axis } = n.rotor(l, j), d = defOf(o.part).prop!, at = (x: number) => thinned(propeller(d, o.part.tune, x * l.way * o.ratio, winds[j]), bite), a = at(v * 0.95), b = at(v * 1.05), q = (x: typeof a, u: number) => x.stiff * (u * l.way * o.ratio - x.free), more = b.thrust - a.thrust; sum += o.lifts ? more : 0; high += dot(axis, up) * more; c = add(c, sub(mul(cross(arm, axis), more), mul(axis, q(b, v * 1.05) - q(a, v * 0.95)))); });
      const b = qrot(back, c), s = Math.max(sum, 1e-3); cols.push([high / s, b[0] / s, b[1] / s, b[2] / s]); lo.push(Math.min(blow(l, l.speed * IDLE * l.way, winds).push, most - 0.5)); hi.push(most); base += clamp(blow(l, Math.max(held, l.speed * IDLE) * l.way, winds).push, lo[i], most) * cols[i][0];
    });
    const wish: [number, number, number, number] = [base, (I[0] * twist[0] + gyro[0]) * firm, (I[1] * twist[1] + gyro[1]) * firm, (I[2] * twist[2] + gyro[2]) * firm], arm2 = (I[0] + I[2]) / (2 * n.mass), share = shareOut(cols, wish, lo, hi, [PUSH / n.mass ** 2, (TURN * arm2) / I[0] ** 2, (NOSE * arm2) / I[1] ** 2, (TURN * arm2) / I[2] ** 2]);
    for (let i = 0; i < 3; i++) { const got = share.reduce((t, x, j) => t + x * cols[j][i + 1], 0), miss = Math.abs(got - wish[i + 1]) / I[i], full = miss > 2 && off[i] * (wish[i + 1] - got) > 0; if (firm < 1) this.sum[i] = 0; else if (!full) this.sum = this.sum.map((x, j) => (j === i ? clamp(x + off[i] * quick * 2.2 * calm * H, -40, 40) : x)) as V3; }
    return { goal: lifters.map((l, i) => { let a = l.speed * IDLE, b = top[i] * 1.05; for (let j = 0; j < 12; j++) { const m = (a + b) / 2; if (blow(l, m * l.way, n.winds[i]).push < share[i]) a = m; else b = m; } return ((a + b) / 2) * l.way; }) };
  }
}
