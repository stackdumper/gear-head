import type { PartSpec } from '../src/build.ts';
import { Build, cells, defOf, liftNeeded, spec } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { face } from '../src/examples.ts';
import type { Input } from '../src/sim.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { Strain } from '../src/strain.ts';
import type { Step } from '../src/toughness.ts';
import { toughen } from '../src/toughness.ts';
import { RAPIER } from './util.ts';

/** A plain car: engines in a row, then up to five studs for gearboxes, one after another, then a differential between the back wheels. */
export function car(engines: string[], boxes: string[] = [], o: { wheel?: string; more?: PartSpec[]; tune?: number } = {}): Build {
  const b = new Build(), x = face('x'), back = face('-x'), z = face('z'), nz = face('-z'), put = (...l: PartSpec[]) => { for (const p of l) { const why = b.blocked(p); if (why) throw new Error(`${p.id} ${p.pos}: ${why}`); b.place([p]); } }, both = (f: (s: number) => PartSpec) => [f(1), f(-1)];
  put(...both(s => spec('beam', [-7, 2, 2 * s], x, { n: 15 })), spec('beam', [-7, 1, -2], z, { n: 5 }), spec('beam', [7, 1, -2], z, { n: 5 }), spec('beam', [-6, 1, 0], x, { n: 13 }), spec('diff', [-8, 2, 0], x));
  let at = -2; for (const id of engines) { const n = 1 + Math.max(...cells(spec(id, [0, 0, 0])).map(c => c[0])); put(spec(id, [at, 2, 0], x)); at += n; }
  let to = -3; for (const id of [...boxes].reverse()) { const n = 1 + Math.max(...cells(spec(id, [0, 0, 0])).map(c => c[0])); put(spec(id, [to, 2, 0], back, id === 'lowrange' && o.tune !== undefined ? { tune: o.tune } : {})); to -= n; } if (to > -8) put(spec('axle', [-7, 2, 0], x, { n: to + 8 }));
  const w = o.wheel ?? 'wheelM'; put(...both(s => spec('axle', [-8, 2, s], s > 0 ? z : nz, { n: 1 })), ...both(s => spec('spring', [-8, 2, 2 * s], s > 0 ? z : nz)), ...both(s => spec(w, [-8, 2, 3 * s], z)), ...both(s => spec('steer', [8, 2, 2 * s], s > 0 ? z : nz)), ...both(s => spec(w, [8, 2, 3 * s], z)), spec('seat', [6, 3, 2], x), ...(o.more ?? [])); void defOf; return b;
}
/** Out on an endless road, level or uphill (rise for every stud forwards). */
export function road(b: Build, step: Step = 'sturdy', hill: (x: number) => number = () => 0) {
  const m = compile(b.parts), sim = new Sim(RAPIER), group = (1 << 16) | 0xffff, up = 300 + liftNeeded(b.parts) + 0.02;
  // level first, then whatever slope the hill has at 60 studs
  const a = Math.atan(hill(60)), L = 3000; sim.world.createCollider(RAPIER.ColliderDesc.cuboid(L, 1, 400).setTranslation(a ? 60 - L : L - 100, 299, 0).setCollisionGroups(group));
  if (a) sim.world.createCollider(RAPIER.ColliderDesc.cuboid(L, 1, 400).setRotation({ x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2) }).setTranslation(60 + Math.cos(a) * L + Math.sin(a), 300 + Math.sin(a) * L - Math.cos(a), 0).setCollisionGroups(group));
  sim.world.step(); sim.spawn(m, [0, up, 0]); const s = new Strain(sim, b.parts); toughen(s, step); const broke: string[] = []; let v0 = { x: 0, y: 0, z: 0 }, t = 0;
  const speed = () => { const v = sim.bodies[sim.m!.main].linvel(); return Math.hypot(v.x, v.y, v.z); };
  const r = { sim, s, broke, m, speed, /** the hardest shove, in g */ jolt: 0, get t() { return t; },
    run(sec: number, input: Partial<Input> = {}, each?: () => void) { for (let i = 0; i < sec / H; i++) { sim.step({ ...idle(), ...input }); t += H; const v = sim.bodies[sim.m!.main].linvel(); r.jolt = Math.max(r.jolt, Math.hypot(v.x - v0.x, v.y - v0.y, v.z - v0.z) / H / 20); v0 = v; const x = s.after(); if (x) broke.push(`${t.toFixed(1)} ${x.what}`); each?.(); } return r; },
    /** Until its speed stays the same, but no longer than so many seconds; or until it is slower than `least` and still losing speed. */
    settle(most: number, input: Partial<Input> = {}, each?: () => void, least = 0) { let was = -1; for (let i = 0; i < most; i++) { r.run(1, input, each); const v = speed(); if (i > 2 && Math.abs(v - was) < 0.0006 * v || i > 2 && v < was && v < least) break; was = v; } return r; } };
  return r;
}
