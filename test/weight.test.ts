import test from 'node:test';
import assert from 'node:assert/strict';
import type { PartSpec } from '../src/build.ts';
import { Build, liftNeeded, mirrored, spec } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { qrot } from '../src/math.ts';
import type { Input } from '../src/sim.ts';
import { GRAVITY, H, Sim, idle } from '../src/sim.ts';
import { GRIP, bite, give } from '../src/tyre.ts';
import { RAPIER, start } from './util.ts';

const x = face('x'), y = face('y'), z = face('z');
const go = (parts: PartSpec[] | Build, up = 0) => {
  const b = parts instanceof Build ? parts : new Build(); if (!(parts instanceof Build)) assert.equal(b.place(parts).length, parts.length);
  const m = compile(b.parts), sim = new Sim(RAPIER); sim.world.createCollider(RAPIER.ColliderDesc.cuboid(900, 1, 900).setTranslation(0, 99, 0).setCollisionGroups((1 << 16) | 0xffff)); sim.world.step(); sim.spawn(m, [0, 100 + liftNeeded(b.parts) + 0.02 + up, 0]);
  const run = (sec: number, i: Partial<Input> = {}, each?: () => void) => { for (let k = 0; k < sec / H; k++) { sim.step({ ...idle(), ...i }); each?.(); } return sim.pose(m.main); };
  return { b, m, sim, run, mass: sim.bodies.reduce((s, q) => s + q.mass(), 0), speed: () => { const v = sim.bodies[m.main].linvel(); return Math.hypot(v.x, v.z); }, spin: () => Math.abs(sim.bodies[m.main].angvel().y) };
};
const load = (name: string) => { const b = new Build(); b.load(EXAMPLES.find(e => e.name === name)!.json()); return b; };

test('a tyre bites, lets go, and catches again; spinning wheels hold less sideways', () => {
  assert.ok(Math.abs(bite(GRIP, 0) - GRIP) < 1e-9); assert.ok(bite(GRIP, 10) < GRIP * 0.8 && bite(GRIP, 10) > GRIP * 0.6); assert.ok(bite(GRIP, 1) > bite(GRIP, 4));
  assert.ok(give(100, GRIP, 10, 0, 5).side > give(100, GRIP, 0, 0, 5).side * 5);
});
test('pulling the handbrake in a bend swings the tail out, and it catches when you let go', () => {
  const s = go(load('Sunday Roadster')); s.run(1); s.run(4, { drive: 1 }); let most = 0;
  const slide = () => { const v = s.sim.bodies[s.m.main].linvel(), f = qrot(s.sim.pose(s.m.main).q, [1, 0, 0]); return Math.abs(Math.atan2(f[0] * v.z - f[2] * v.x, f[0] * v.x + f[2] * v.z)); };
  s.run(1.1, { steer: 1, brake: true }, () => { most = Math.max(most, slide()); }); assert.ok(most > 0.2, `slid by ${most}`); s.run(1.5, { drive: 1 }); assert.ok(slide() < 0.06 && s.speed() > 3, `still sliding by ${slide()}`);
});
test('an electric car rolls on when you let go, but stays put once it stands', () => {
  const s = go(load('First Buggy')); s.run(1); s.run(5, { drive: 1 }); const v = s.speed(); s.run(3); assert.ok(s.speed() > v * 0.4 && s.speed() < v * 0.9, `${v} then ${s.speed()}`); s.run(25); const a = s.sim.pose(s.m.main).p; s.run(3); assert.ok(Math.abs(s.sim.pose(s.m.main).p[0] - a[0]) < 0.01);
});
test('ballast makes the same car slower off the mark', () => {
  const took = (n: number) => { const b = load('First Buggy'); b.place([-3, 0, -1].slice(0, n).map((u, i) => spec('ballast', [u, i ? 2 : 2, i === 0 ? 0 : i === 1 ? 2 : -2], 0))); const s = go(b); s.run(1.5); let t = 0; s.run(6, { drive: 1 }, () => { if (s.speed() < 5) t += H; }); return t; };
  const light = took(0), heavy = took(3); assert.ok(heavy > light * 1.25, `${light} then ${heavy}`);
});
test('one propeller twists its machine round the other way; a mirrored pair lifts it straight up', () => {
  const rotor = (u: number, o: Partial<PartSpec> = {}) => [spec('petrol', [u, 1, 0], y, { channel: 'a' }), spec('prop', [u, 3, 0], y, o)], beam = spec('beam', [-3, 0, 0], x, { n: 7 });
  const one = go([beam, ...rotor(0)]); one.run(1.5, { a: 1 }); assert.ok(one.spin() > 3, `one rotor: ${one.spin()}`);
  const two = go([beam, ...rotor(-2), ...rotor(2, { tune: 1 })]), h0 = two.run(0.2).p[1]; two.run(2, { a: 1 }); assert.ok(two.spin() < 0.1, `mirrored pair: ${two.spin()}`); assert.ok(two.sim.pose(two.m.main).p[1] > h0 + 3, 'and it flies');
});
test('a propeller pushes less the faster it goes, and only pushes an ordinary car along the ground', () => {
  const side = (s: number) => [spec('beam', [-3, 1, 2 * s], x, { n: 7 }), ...[-3, 3].map(u => spec('wheelM', [u, 1, 3 * s], z))];
  const s = go([...side(1), ...side(-1), spec('beam', [0, 1, -1], z, { n: 3 }), spec('beam', [0, 2, 0], y, { n: 2 }), spec('petrol', [0, 4, 0], x), spec('prop', [2, 4, 0], x)]); s.run(1);
  const pull = () => { const a = s.speed(); s.run(0.25, { drive: 1 }); return s.speed() - a; }; s.run(1, { drive: 1 }); const early = pull(); let high = 0; const y0 = s.sim.pose(s.m.main).p[1]; s.run(8, { drive: 1 }, () => { high = Math.max(high, s.sim.pose(s.m.main).p[1] - y0); });
  assert.ok(pull() < early * 0.3); assert.ok(s.speed() < 40, `${s.speed()}`); assert.ok(high < 0.1, 'stays on the ground');
});
test('mirroring a propeller mirrors its blades, old saves have ordinary ones, and two that push against each other are noticed', () => {
  const p = spec('prop', [0, 4, 3], x), m = mirrored(p); assert.equal(p.tune, 0); assert.equal(m.tune, 1); assert.equal(mirrored(m).tune, 0);
  const b = new Build(); b.load(JSON.stringify({ v: 1, parts: [['prop', 0, 4, 3, x, 1, 0, 'drive', 'auto']] })); assert.equal(b.parts[0].tune, 0); b.place([m]); b.edit(b.parts.map(q => q.uid), { tune: 1 }); assert.deepEqual(b.parts.map(q => q.tune), [1, 0]);
  const c = new Build(); c.place([spec('beam', [0, 0, 0], x, { n: 2 }), spec('emotor', [0, 1, 0], x), spec('prop', [2, 1, 0], x), spec('prop', [-1, 1, 0], x, { tune: 1 })]); assert.ok(compile(c.parts).notes.some(n => /pushes against another propeller/.test(n.text)));
});
test('the forces in joints, tyres and shock absorbers are there to read, and a crash is felt', () => {
  const s = start('Crane Truck'); s.run(3); const arm = s.sim.joints[1], held = s.sim.bodies[arm.j.b].mass() * GRAVITY; assert.ok(Math.abs(Math.hypot(...arm.force) - held) < held * 0.1, `${arm.force} against ${held}`); assert.ok(Math.hypot(...arm.twist) > held);
  const all = s.sim.bodies.reduce((t, b) => t + b.mass(), 0) * GRAVITY, press = s.sim.wheels.reduce((t, w) => t + w.press, 0); assert.ok(Math.abs(press - all) < all * 0.05, `tyres carry ${press} of ${all}`);
  const h = start('Homemade Buggy'); h.run(3); assert.ok(h.sim.shocks.every(k => k.force > 50)); assert.ok(Math.max(...h.sim.struck) < all);
  const c = go([spec('beam', [0, 0, 0], x)], 5); let hit = 0; c.run(2, {}, () => { hit = Math.max(hit, ...c.sim.struck); }); assert.ok(hit > c.mass * GRAVITY * 10, `${hit}`);
});
