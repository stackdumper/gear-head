import test from 'node:test';
import assert from 'node:assert/strict';
import { groundAt } from '../src/world.ts';
import { Build, liftNeeded, spec } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { face } from '../src/examples.ts';
import { Sim, idle } from '../src/sim.ts';
import { RAPIER, start } from './util.ts';

test('windmill turns steadily at the worm ratio', () => {
  const s = start('Windmill'); s.run(2); const a = s.sim.joints[0].value; s.run(3);
  const rate = (s.sim.joints[0].value - a) / 3, engine = s.sim.engines[0].speed;
  assert.ok(Math.abs(rate - engine / 24) < 0.05, `${rate} vs ${engine / 24}`);
});
test('crane slews, lifts and holds its boom', () => {
  const s = start('Crane Truck'); s.run(2); s.run(1.5, { a: 1 }); assert.ok(Math.abs(s.sim.joints[0].value) > 0.6, `slew ${s.sim.joints[0].value}`);
  s.run(1, { b: 1 }); const v = s.sim.joints[1].value; assert.ok(v > 0.5, `boom ${v}`);
  s.run(5); assert.ok(Math.abs(s.sim.joints[1].value - v) < 0.2, `sagged from ${v} to ${s.sim.joints[1].value}`);
});
test('airship climbs, steers and comes back down', () => {
  const s = start('Little Airship'); s.run(2); const y = s.main().p[1]; s.run(5, { a: 1 }); const top = s.main().p[1]; assert.ok(top > y + 5, `climbed ${top - y}`);
  s.run(2, { a: 1, steer: 1 }); assert.ok(Math.abs(s.main().q[1]) > 0.1, 'turned'); s.run(14); assert.ok(s.main().p[1] < top - 3, `sank to ${s.main().p[1]}`);
});
test('actuator extends to its stop and returns', () => {
  const b = new Build(); b.place([spec('beam', [-3, 0, 0], face('x'), { n: 7 }), spec('beam', [0, 0, 1], face('z'), { n: 4 }), spec('beam', [0, 0, -4], face('z'), { n: 4 }), spec('beam', [0, 1, 0], face('y'), { n: 1 }),
    spec('emotor', [0, 2, 0], face('x'), { channel: 'a' }), spec('slide', [2, 2, 0], face('x')), spec('beam', [4, 2, 0], face('y'), { n: 1 })]);
  assert.equal(b.parts.length, 7); const m = compile(b.parts); assert.deepEqual(m.notes, []);
  const sim = new Sim(RAPIER); sim.spawn(m, [0, liftNeeded(b.parts) + 0.02, 0]);
  const go = (sec: number, a: number) => { for (let i = 0; i < sec * 120; i++) sim.step({ ...idle(), a }); return sim.joints[0].value; };
  const out = go(3, 1); assert.ok(out > 2.2 && out < 2.7, `out ${out}`); const back = go(3, -1); assert.ok(back < 0.3 && back > -0.2, `back ${back}`);
});
test('what lies still and is then hit is drawn from where it lay to where it is, and not from where it first lay', () => {
  const s = start('First Buggy'), { sim } = s, i = sim.props.findIndex(p => p.def.kind === 'ball'), b = sim.props[i].body!, at = () => { const p = b.translation(); return [p.x, p.y, p.z]; };
  for (let k = 0; k < 40 && !b.isSleeping(); k++) s.run(0.5); assert.ok(b.isSleeping(), 'it comes to rest'); s.run(0.1); sim.alpha = 0;
  for (const v of [4, -3]) { b.setLinvel({ x: v, y: 0, z: 0 }, true); for (let k = 0; k < 30; k++) { const was = at(); sim.step(idle()); assert.deepEqual(sim.propPose(i).p, was); } }
});
test('the ground you see is the ground you drive on', () => {
  const sim = new Sim(RAPIER);
  for (let i = 0; i < 2000; i++) {
    const x = ((i * 73) % 281) - 140.37, z = ((i * 131) % 277) - 138.21; if (Math.abs(x) < 27 && Math.abs(z) < 16) continue;
    const h = sim.world.castRay(new RAPIER.Ray({ x, y: 90, z }, { x: 0, y: -1, z: 0 }), 200, true, undefined, undefined, undefined, undefined, c => c.shape.type === RAPIER.ShapeType.HeightField);
    assert.ok(h && Math.abs(90 - h.timeOfImpact - groundAt(x, z)) < 0.002, `at ${x},${z}`);
  }
});
test('skittles, crates and ball wait for the player', () => {
  const s = start('First Buggy'), at = () => s.sim.props.filter(p => p.body).map(p => p.body!.translation()), a = at(); s.run(15);
  at().forEach((q, i) => { const d = Math.hypot(q.x - a[i].x, q.y - a[i].y, q.z - a[i].z); assert.ok(d < 0.25, `${s.sim.props.filter(p => p.body)[i].def.kind} moved ${d.toFixed(2)}`); });
});
