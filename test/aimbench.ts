import type { PartSpec } from '../src/build.ts';
import { Build, spec, standing } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { face } from '../src/examples.ts';
import type { V3 } from '../src/math.ts';
import { dot, len, sub } from '../src/math.ts';
import type { Input } from '../src/sim.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { RAPIER } from './util.ts';

/** Small machines with guns that are turned in many ways, and a flat floor high above the meadow to try them on. */
type Opt = Partial<PartSpec> & { up?: string };
export const at = (id: string, x: number, y: number, z: number, dir = 'x', { up, ...o }: Opt = {}) => spec(id, [x, y, z], face(dir, up), o);
export const built = (list: PartSpec[]) => { const b = new Build(); for (const p of list) { const why = b.blocked(p); if (why) throw new Error(`${p.id} at ${p.pos}: ${why}`); b.place([p]); } return b; };
export const UP = 100;
const W = (1 << 16) | 0xffff;
export function out(b: Build, { every = false, floor = true } = {}) {
  const sim = new Sim(RAPIER), m = compile(b.parts); sim.aim.every = every; if (floor) sim.world.createCollider(RAPIER.ColliderDesc.cuboid(900, 1, 900).setTranslation(0, UP - 1, 0).setCollisionGroups(W)); sim.world.step(); sim.spawn(m, [0, UP + standing(b.parts) + 0.02, 0]);
  /** Aims at a place for so many seconds. Gives back when it was first on target, and the largest angle it was off in the last second, in degrees. */
  const aim = (to: V3 | null, sec: number, input: Partial<Input> = {}, each?: () => void) => { let when = Infinity, worst = 0; for (let i = 0; i < sec / H; i++) { if (to) sim.aim.at(to); sim.step({ ...idle(), ...input }); each?.(); const o = sim.aim.mounts[0]; if (o?.ready && when === Infinity) when = i * H; if (i * H > sec - 1 && o) worst = Math.max(worst, (o.off * 180) / Math.PI); } return { when, worst }; };
  /** Which way a gun points, in degrees: round to the left, and up. */
  const points = (i = 0) => { const { dir } = sim.aim.muzzle(sim.aim.mounts[i]); return { round: (Math.atan2(-dir[2], dir[0]) * 180) / Math.PI, up: (Math.asin(dir[1]) * 180) / Math.PI }; };
  return { b, m, sim, aim, points, mount: (i = 0) => sim.aim.mounts[i] };
}
/** Fires once and says how near the shell came to a place. */
export function shot(sim: Sim, to: V3) { sim.guns.fire('fire'); sim.step(idle()); let best = Infinity; const s = sim.guns.shells[0]; for (let i = 0; i < 4 / H && sim.guns.shells[0] === s && s.hit < 0; i++) { const a = s.body.translation(), p: V3 = [a.x, a.y, a.z], v = s.v, k = len(v) ? dot(sub(to, p), v) / len(v) ** 2 : 0; if (Math.abs(k) < H * 2) best = Math.min(best, len(sub(to, [p[0] + v[0] * k, p[1] + v[1] * k, p[2] + v[2] * k]))); sim.step(idle()); } return best; }

/** A heavy slab that stays where it is. */
const slab = (n = 9, from = -4) => [0, 1, -1].flatMap(z => [at('beam', from, 0, z, 'x', { n })]).concat([at('ballast', from, 0, 2), at('ballast', from, 0, -2), at('ballast', from + n - 1, 0, 2), at('ballast', from + n - 1, 0, -2)]);
const sight = (x: number, y: number, z = 0) => at('sight', x, y, z);
/** A ring with a worm screw, its motor beside it, and a gun on top; all at this place along the slab. */
const ring = (x: number, o: Opt = {}) => [at('slew', x, 1, 0, 'y'), at('screw', x + 3, 1, 0, 'z'), at('emotor', x + 3, 1, 1, 'z', { channel: 'b', tune: 1, ...o }), at('breech', x, 2, 0), at('barrel', x + 2, 2, 0, 'x', { n: 4 })];
export const turret = (o: Opt = {}, load = 0) => built([...slab(), ...ring(0, o), sight(0, 3), ...Array.from({ length: load }, (_, i) => at('ballast', -2, 2, i % 2 ? (i + 1) / 2 - 3 : i / 2 + 1))]);
export const twoTurrets = (sights = 2) => built([...slab(15, -7), ...ring(-5), ...ring(4, { channel: 'c' }), ...[sight(-5, 3), sight(4, 3)].slice(0, sights)]);
/** Nothing but servos: one turns, one on top of it raises. */
export const servos = (o: Opt = {}) => built([...slab(), at('servo', 0, 1, 0, 'y', { channel: 'b', tune: 4, ...o }), at('beam', 0, 2, 0, 'x', { n: 1 }), at('servo', 0, 2, 1, 'z', { channel: 'a', tune: 2 }), at('breech', 0, 2, 2), at('barrel', 2, 2, 2, 'x', { n: 3 }), sight(0, 3, 2)]);
/** A turntable right on the motor, without any gears, and so much on it. */
export const direct = (load = 0, id = 'emotor') => built([...slab().filter(p => p.id !== 'beam' || p.pos[2] !== 0), at('beam', -4, 0, 0, 'x', { n: 4 }), at('beam', 1, 0, 0, 'x', { n: 4 }), at(id, 0, 0, 0, 'y', { channel: 'c', tune: 1 }), at('turn', 0, 2, 0, 'y'), at('beam', -5, 3, 0, 'x', { n: 9 }), at('breech', 0, 4, 0), at('barrel', 2, 4, 0, 'x', { n: 4 }), sight(-1, 4), ...Array.from({ length: load }, (_, i) => at('ballast', i % 2 ? -5 : 3, 3, 1 + (i >> 1)))]);
/** An arm on a hinge with a gun on it, and a piston between two more hinges that lifts it. */
export const lifted = (o: Opt = {}) => built([...slab(13), at('beam', -3, 1, 0, 'y', { n: 6 }), at('hinge', -2, 6, 0), at('beam', -1, 6, 0, 'x', { n: 8 }), at('hinge', 3, 1, 0, 'y'), at('piston', 3, 2, 0, 'y', { channel: 'b', ...o }), at('hinge', 3, 5, 0, 'y'), at('breech', 2, 7, 0), at('barrel', 4, 7, 0, 'x', { n: 4 }), sight(1, 7)]);
/** A steering motor that turns a turntable through two gears. */
export const helmed = () => built([...slab(), at('beam', 2, 1, 0, 'y', { n: 1 }), at('helm', 2, 2, 0, 'y', { channel: 'a', tune: 4 }), at('gear8', 2, 3, 0, 'y'), at('gear24', 0, 3, 0, 'y'), at('axle', 0, 1, 0, 'y', { n: 3 }), at('beam', 0, 1, 0, 'z', { n: 1 }), at('beam', -2, 1, 0, 'y', { n: 4 }), at('beam', -1, 4, 0, 'x', { n: 1 }), at('turn', 0, 4, 0, 'y'), at('breech', 0, 5, 0), at('barrel', 2, 5, 0, 'x', { n: 3 }), sight(0, 6)]);
