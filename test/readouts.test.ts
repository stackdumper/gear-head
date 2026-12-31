import test from 'node:test';
import assert from 'node:assert/strict';
import { balance, share } from '../src/balance.ts';
import type { PartSpec } from '../src/build.ts';
import { Build, defOf, spec } from '../src/build.ts';
import { turning } from '../src/direction.ts';
import { Drive, compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { Flow, Turned, flatOut } from '../src/flow.ts';
import { GRAVITY, H, Sim, idle } from '../src/sim.ts';
import { RAPIER, start } from './util.ts';

const x = face('x'), y = face('y'), z = face('z');
const run = (parts: PartSpec[], sec: number) => {
  const b = new Build(); for (const p of parts) assert.equal(b.place([p]).length, 1, `${p.id} ${p.pos}`); const sim = new Sim(RAPIER), m = compile(b.parts); sim.spawn(m, [0, 0.02, 0]);
  const go = (s: number) => { for (let t = 0; t < s; t += H) sim.step({ ...idle(), drive: 1 }); }; go(sec); sim.turned = new Turned(m.nodes.length); go(0.5); const f = new Flow(m); f.read(sim.turned, sim.drive!, H);
  const n = (id: string, k = 0) => m.shaft(b.parts.filter(p => p.id === id)[k].uid, 0); return { b, m, sim, f, n };
};
/** A motor, a small gear on a big one, and a propeller for something to push against. */
const train = (twice: boolean): PartSpec[] => [spec('beam', [0, 1, -1], y, { n: 8 }), spec('beam', [2, 1, -1], y, { n: 8 }), spec('beam', [1, 1, -1], x, { n: 1 }), spec('emotor', [0, 5, -3], z), spec('axle', [0, 5, -1], z, { n: 4 }), spec('axle', [2, 5, -1], z, { n: 6 }), spec('gear8', [0, 5, 0], z), spec('gear24', [2, 5, 0], z), ...(twice ? [spec('gear8', [0, 5, 1], z), spec('gear24', [2, 5, 1], z)] : []), spec('prop', [2, 5, 4], z)];

test('turning force follows the gears: three times more behind a gear three times as big, and nothing gets lost', () => {
  const r = run(train(false), 6), e = r.sim.engines[0], small = r.f.carried[r.n('gear8')], big = r.f.carried[r.n('gear24')], w = r.sim.drive!.speeds();
  assert.ok(Math.abs(small - e.give) < e.give * 0.05, `the motor gives ${e.give}, its shaft carries ${small}`); assert.ok(Math.abs(big / small - 3) < 0.1, `${small} becomes ${big}`);
  assert.ok(Math.abs(big * w[r.n('gear24')]) <= Math.abs(small * w[r.n('gear8')]) * 1.02, 'no power from nowhere');
});
test('two pairs of gears side by side share the work', () => {
  const one = run(train(false), 6), two = run(train(true), 6), most = (f: Flow) => Math.max(...f.through.map(t => Math.max(...t.map(Math.abs))));
  assert.ok(two.f.rows.length === 2 && most(two.f) < most(one.f) * 0.56 && most(two.f) > most(one.f) * 0.4, `${most(one.f)} then ${most(two.f)}`);
});
test('what the bench expects flat out is what the machine then does', () => {
  for (const name of ['Windmill', 'Duck Wheel', 'Tall Mill']) {
    const s = start(name), D = new Drive(s.m), flat = flatOut(s.m, D, turning(s.m, D, [1, 0, 0], [0, 0, 0])); s.run(14, { drive: 1 });
    s.sim.engines.forEach(e => assert.ok(Math.abs(flat[e.node].speed - Math.abs(e.speed)) < 0.12 * flat[e.node].speed, `${name}: ${flat[e.node].speed} expected, ${e.speed} seen`));
  }
  const g = run(train(false), 9), f = flatOut(g.m, g.sim.drive!, g.sim.engines.map(e => ({ ...e, sure: true, travels: false }))), real = Math.abs(g.sim.drive!.speeds()[g.n('prop')]); assert.ok(Math.abs(f[g.n('prop')].speed - real) < real * 0.05, `${f[g.n('prop')].speed} and ${real}`);
});
test('the weight is where it is, and the wheels share it as they do on the ground', () => {
  for (const e of EXAMPLES) if (e.parts.some(p => defOf(p).wheel)) {
    const s = start(e.name), b = balance(s.b.parts, p => !!s.m.nodes[s.m.shaft(p.uid, 0)]?.loose), mass = s.sim.bodies.reduce((t, q) => t + q.mass(), 0); assert.ok(Math.abs(b.mass - mass) < 0.01 * mass, `${e.name} weighs ${b.mass}, really ${mass}`); if (b.lift) continue;
    assert.equal(b.falls, null, `${e.name} stands`); const c = [0, 0]; for (const q of s.sim.bodies) { const p = q.worldCom(); c[0] += (p.x * q.mass()) / mass; c[1] += (p.z * q.mass()) / mass; } assert.ok(Math.hypot(c[0] - b.at[0], c[1] - b.at[2]) < 0.15, `${e.name}: ${c} and ${b.at}`);
    s.run(4); const total = s.sim.wheels.reduce((t, w) => t + w.press, 0) / GRAVITY; if (Math.abs(total - mass) > 0.05 * mass || s.m.bodies.length > 1) continue;
    const f = (l: number[], at: number[]) => l.reduce((t, v, i) => t + v * at[i], 0) / l.reduce((t, v) => t + v, 0); assert.ok(Math.abs(f(b.feet.map(q => q.load), b.feet.map(q => q.x)) - f(s.sim.wheels.map(w => w.press), s.sim.wheels.map(w => w.centre[0]))) < (e.name.startsWith('Mallard') ? 0.6 : 0.3), `${e.name}: front and back`);
  }
});
test('a balance point outside the wheels is noticed, and which way it falls', () => {
  const feet = [[2, 1], [2, -1], [-2, 1], [-2, -1]].map(([a, b]) => ({ x: a, z: b })); assert.deepEqual(share(8, 0, 0, feet).loads.map(l => Math.round(l * 100) / 100), [2, 2, 2, 2]); assert.equal(share(8, 1, 0, feet).falls, null);
  const f = share(8, 3, 0, feet).falls!; assert.ok(f[0] > 0.9 && Math.abs(f[1]) < 0.1, `${f}`); assert.ok(share(5, 0, 0, []).falls === null);
});
