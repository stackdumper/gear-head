import type { V3 } from './math.ts';
import { add, cross, dot, len, mul, norm } from './math.ts';

/**
 * Pointing a rocket where there is hardly any air. Fins do nothing up there, so what leans once goes on turning, and nobody can hold that with four keys. So from HOLDS upwards W, A, S and D move the way
 * the nose should point, and there it stays when they are let go. W goes the way the machine faced at the start and A, S and D to the other sides, always exactly along an axis of the land: held
 * long enough they end level, which is where a rocket gets its speed round the world from. A nozzle that swivels does the turning while it burns, and a Flight controller does it at any time.
 * Until one of those keys is pressed up there, everything is as it always was.
 */
export const HOLDS = 2000;
/** How fast the keys move it, in radians a second; how far ahead of the nose it may be; and how hard a Flight controller turns at most. */
const PACE = 0.7, LEAD = 0.45, GYRO = 4000, UP: V3 = [0, 1, 0];
/** how fast it swings round at most */ const SWIFT = 0.9;

/** Turns a direction towards another by so much at most. */
export function toward(a: V3, b: V3, most: number): V3 { const c = cross(a, b), s = len(c), angle = Math.atan2(s, dot(a, b)); if (angle <= most) return b; const t = s > 1e-6 ? mul(c, 1 / s) : norm(cross(a, Math.abs(a[0]) < 0.8 ? [1, 0, 0] : [0, 0, 1])); return norm(add(mul(a, Math.cos(most)), mul(cross(t, a), Math.sin(most)))); }
const between = (a: V3, b: V3) => Math.atan2(len(cross(a, b)), dot(a, b));

export class Nose {
  /** Where it should point; null while it is left to itself. */ aim: V3 | null = null; /** where W leads, along an axis of the land */ ahead: V3 | null = null; private held = false;
  reset() { this.aim = this.ahead = null; this.held = false; }
  /** The side that W stands for: the one the machine faces, as if it stood upright now. */
  face(nose: V3, front: V3): V3 { if (this.ahead) return this.ahead; const a = between(nose, UP), c = cross(nose, UP), t = len(c) > 1e-6 ? norm(c) : UP, f = add(add(mul(front, Math.cos(a)), mul(cross(t, front), Math.sin(a))), mul(t, dot(t, front) * (1 - Math.cos(a)))); return Math.abs(f[0]) >= Math.abs(f[2]) ? [Math.sign(f[0]) || 1, 0, 0] : [0, 0, Math.sign(f[2])]; }
  /** The keys, once a step: `go` is W and S, `side` is A and D. */
  keys(nose: V3, front: V3, y: number, go: number, side: number, H: number, w: V3 = [0, 0, 0]) {
    if (y < HOLDS - 200) { this.reset(); return; } if (!go && !side) { if (this.held) this.stop(nose, w); this.held = false; return; } if (!this.aim && y < HOLDS) return; this.held = true;
    const f = this.ahead = this.face(nose, front), to = norm(add(mul(f, go), mul(cross(UP, f), side))), now = this.aim ?? nose, next = toward(now, dot(now, to) < -0.2 && now[1] < 0.99 ? UP : to, PACE * H); // to the other side it goes over the top
    if (between(next, nose) < LEAD || between(next, nose) < between(now, nose)) this.aim = next; else this.aim = now;
  }
  /** The key was let go: it comes to rest as soon as it can, unless it has all but reached an axis. */
  private stop(nose: V3, w: V3) { const a = this.aim; if (!a || Math.max(...a.map(Math.abs)) > 1 - 1e-9) return; this.aim = toward(nose, a, Math.min(between(a, nose), 0.03 + 0.6 * dot(w, w))); }
  /** How its turning should change in a second. `hard`: as much as whatever turns it can do. */
  turn(nose: V3, w: V3, hard: number): V3 { const c = cross(nose, this.aim!), s = len(c), angle = Math.atan2(s, dot(nose, this.aim!)), axis = s > 1e-6 ? mul(c, 1 / s) : angle > 1 ? norm(cross(nose, [nose[1], nose[2], nose[0]])) : UP, want = Math.min(SWIFT, 2 * angle, Math.sqrt(hard * angle)); return mul(add(mul(axis, want), mul(w, -1)), 3); }
  /** What a Flight controller adds to the turning in one step. `I` turns a twist into turning. */
  gyro(nose: V3, w: V3, I: (v: V3) => V3, twist: (v: V3) => V3, H: number): V3 { const c = cross(nose, this.aim!), hard = GYRO * len(I(len(c) > 1e-6 ? norm(c) : norm(cross(nose, [nose[1], nose[2], nose[0]])))), T = twist(this.turn(nose, w, hard)), l = len(T); return I(mul(T, (l > GYRO ? GYRO / l : 1) * H)); }
}
