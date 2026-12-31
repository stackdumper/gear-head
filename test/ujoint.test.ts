import test from 'node:test';
import assert from 'node:assert/strict';
import type { PartSpec } from '../src/build.ts';
import { Build, liftNeeded, mirrored, spec } from '../src/build.ts';
import { Drive, compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import type { V3 } from '../src/math.ts';
import { ROTS, add, axisOf, norm, qrot, sub } from '../src/math.ts';
import { pick, propose } from '../src/placement.ts';
import type { Input } from '../src/sim.ts';
import { Sim, idle } from '../src/sim.ts';
import { ROAD } from '../src/world.ts';
import { RAPIER, start } from './util.ts';

const x = face('x'), y = face('y'), z = face('z'), pair = (p: PartSpec) => [p, mirrored(p)];
const make = (...parts: PartSpec[]) => { const b = new Build(); for (const p of parts) { assert.equal(b.blocked(p), null, `${p.id} at ${p.pos}`); b.place([p]); } return b; };
const heading = (q: [number, number, number, number]) => { const f = qrot(q, [1, 0, 0]); return Math.atan2(-f[2], f[0]); };
const go = (b: Build) => { const m = compile(b.parts), sim = new Sim(RAPIER); sim.spawn(m, [0, liftNeeded(b.parts) + 0.02, 0]); return { m, sim, run: (sec: number, i: Partial<Input> = {}, each?: () => void) => { for (let k = 0; k < sec * 120; k++) { sim.step({ ...idle(), ...i }); each?.(); } return sim.pose(m.main); } }; };
/** How far each floating axle is from the length it was built at. */
const stretch = (sim: Sim) => { const m = sim.m!, at = (p: PartSpec & { uid: number }) => { const q = sim.pose(m.bodyOf.get(p.uid)!); return add(q.p, qrot(q.q, [p.pos[0], p.pos[1] + 0.5, p.pos[2]])); }; return Math.max(0, ...m.floats.map(f => Math.abs(Math.hypot(...sub(at(f.ends[0]), at(f.ends[1]))) - Math.hypot(...sub(f.ends[0].pos, f.ends[1].pos))))); };
/** A motor on a post, a hinge beside its shaft, and an arm with a shaft of its own. `at` is where the joint goes. */
const arm = (hinge: V3 = [2, 2, 1], rot = x) => [spec('beam', [0, 0, -1], z, { n: 4 }), spec('beam', [0, 1, 0], y, { n: 1 }), spec('emotor', [0, 2, 0], x, { channel: 'a' }), spec('beam', [1, 2, 1], x, { n: 1 }), spec('hinge', hinge, rot), spec('ujoint', [2, 2, 0], x),
  spec('beam', [3, 2, 1], x, { n: 2 }), spec('beam', [4, 2, 0], z, { n: 1 }), spec('axle', [3, 2, 0], x, { n: 3 })];
const ratio = (b: Build) => { const m = compile(b.parts), n = m.shaft(b.parts.find(p => p.id === 'emotor')!.uid, 0), e = new Drive(m).effect(n); return e[m.shaft(b.parts.at(-1)!.uid, 0)] / e[n]; };

test('turning passes a hinge at the same speed and the same way round, without welding the arm to the frame', () => {
  const b = make(...arm()), m = compile(b.parts); assert.deepEqual(m.notes, []); assert.equal(m.bodies.length, 2); assert.equal(ratio(b), 1);
  const g = go(b); g.run(1); g.run(1, { a: 1 }); const w = g.sim.drive!.speeds(), [a, c] = [0, 1].map(i => w[g.m.shaft(b.parts[5].uid, i)]); assert.ok(Math.abs(a) > 5 && Math.abs(a - c) < 1e-9);
  assert.ok(Math.abs(g.sim.joints[0].value) > 0.2, 'the arm hangs down on its hinge'); 
});
test('where it cannot work it says why, and no power gets past it', () => {
  const off = make(spec('beam', [0, 0, -1], z, { n: 4 }), spec('beam', [0, 1, 0], y, { n: 1 }), spec('emotor', [0, 2, 0], x), spec('beam', [1, 2, 1], x, { n: 2 }), spec('hinge', [3, 2, 1], x), spec('ujoint', [2, 2, 0], x), spec('beam', [4, 2, 1], x, { n: 2 }), spec('beam', [5, 2, 0], z, { n: 1 }), spec('axle', [3, 2, 0], x, { n: 3 }));
  assert.match(compile(off.parts).notes[0].text, /in line with the hinge/); assert.ok(!ratio(off));
  const says = (...p: PartSpec[]) => compile(make(...p).parts).notes.map(n => n.text).join(' | '), motor = [spec('beam', [0, 1, 0], y, { n: 1 }), spec('emotor', [0, 2, 0], x)];
  assert.match(says(...motor, spec('ujoint', [2, 2, 0], x)), /a shaft on both sides/);
  assert.match(says(...motor, spec('ujoint', [2, 2, 0], x), spec('axle', [3, 2, 0], x)), /holds nothing up/);
  assert.match(says(...motor, spec('ujoint', [2, 2, 0], x), spec('axle', [3, 2, 0], x), spec('beam', [4, 2, 0], z, { n: 3 })), /separate pieces/);
  const b = make(spec('beam', [0, 2, 0], x, { n: 5 }), spec('ujoint', [0, 4, 0], z), spec('axle', [0, 4, 1], z));
  assert.match(b.blocked(spec('ujoint', [2, 2, 0], z))!, /cannot go inside/); assert.match(b.blocked(spec('beam', [0, 4, 0], x))!, /needs that spot free/); assert.match(b.blocked(spec('gear8', [0, 4, 0], z))!, /Nothing can sit/);
  b.place([spec('gear8', [0, 8, 0], z)]); assert.ok(b.blocked(spec('ujoint', [0, 8, 0], z)));
});
test('two joints side by side drive a leading arm that also steers, and all four wheels pull the same way', () => {
  const s = start('Homemade 4x4'); assert.equal(s.m.floats.length, 2); assert.equal(s.m.bends.length, 6); assert.equal(s.m.bodies.length, 7);
  const e = new Drive(s.m).effect(s.m.shaft(s.b.parts[0].uid, 0)), w = s.sim.wheels.map(k => e[k.node]); assert.ok(w.every(v => Math.sign(v) === Math.sign(w[0]) && Math.abs(v) > 1e-3), `all four pull the same way: ${w}`);
});
test('the 4x4 drives as well as the First Buggy: still, straight, both ways round, and up a steeper hill', () => {
  const drive = (name: string) => {
    const s = start(name); s.track(); s.run(4); const a = s.main(); s.run(10); const b = s.main(); s.run(3, { drive: 1 }); const c = s.main(), h = heading(c.q); s.run(1.5, { drive: 1, steer: 1 }); const left = heading(s.main().q) - h;
    const r = start(name); r.track(); r.run(1); r.run(3, { drive: 1 }); const k = heading(r.main().q); r.run(1.5, { drive: 1, steer: -1 });
    const up = start(name), t = 30 / 57.3; up.sim.world.createCollider(RAPIER.ColliderDesc.cuboid(40, 0.5, 8).setRotation({ x: 0, y: 0, z: Math.sin(t / 2), w: Math.cos(t / 2) }).setTranslation(8 + 40 * Math.cos(t) + 0.5 * Math.sin(t), 40 * Math.sin(t) - 0.5 * Math.cos(t), 0).setCollisionGroups((1 << 16) | 0xffff)); up.run(1); up.run(6, { drive: 1 });
    return { creep: Math.hypot(...sub(a.p, b.p)), far: c.p[0] - b.p[0], drift: Math.abs(c.p[2] - b.p[2]), left, right: heading(r.main().q) - k, climb: up.main().p[1] };
  };
  const ready = drive('First Buggy'), own = drive('Homemade 4x4');
  assert.ok(own.creep < 0.01, `creeps ${own.creep}`); assert.ok(own.drift < 0.05, `drifts ${own.drift}`); assert.ok(own.far > ready.far * 0.95, `${own.far} vs ${ready.far}`);
  assert.ok(own.left > ready.left * 0.7 && Math.abs(own.left + own.right) < 0.1, `${own.left}, ${own.right} vs ${ready.left}`); assert.ok(own.climb > ready.climb * 0.9, `${own.climb} vs ${ready.climb}`);
});
test('a longer half-shaft, with an axle floating between its joints, works too', () => {
  const b = new Build(); b.load(EXAMPLES.find(e => e.name === 'Homemade 4x4')!.json());
  b.remove(b.parts.filter(p => p.pos[0] >= 0 && Math.abs(p.pos[2]) >= 1 && !(p.id === 'beam' && p.pos[0] === 4) && p.id !== 'lamp').map(p => p.uid));
  for (const p of [...[spec('beam', [0, 4, 1], z, { n: 2 }), spec('beam', [0, 3, 2], y, { n: 1 }), spec('beam', [0, 5, 2], y, { n: 1 }), spec('hinge', [0, 3, 3], x), spec('beam', [1, 3, 3], x, { n: 2 }), spec('servo', [3, 3, 3], face('-y')), spec('beam', [3, 2, 3], z, { n: 2 }), spec('beam', [3, 1, 4], x, { n: 1 }),
    spec('shock', [0, 5, 2], x, { to: [2, -2, 1], tune: 3 }), spec('ujoint', [3, 1, 1], z), spec('axle', [3, 1, 2], z, { n: 1 }), spec('ujoint', [3, 1, 3], z), spec('axle', [3, 1, 4], z, { n: 2 }), spec('wheelM', [3, 1, 5], z)].flatMap(pair)]) { assert.equal(b.blocked(p), null, `${p.id} ${p.pos}: ${b.blocked(p)}`); b.place([p]); }
  const g = go(b); assert.deepEqual(g.m.notes, []); assert.deepEqual(g.m.floats.map(f => f.parts.length), [1, 1]); let far = 0; const a = g.run(2), c = g.run(3, { drive: 1 }, () => { far = Math.max(far, stretch(g.sim)); }); assert.ok(c.p[0] - a.p[0] > 11 && Math.abs(c.p[2]) < 0.1); assert.ok(far < 0.45, `${far}`);
});
test('the 4x4 follows the lane past the lanterns without touching one', () => {
  const s = start('Homemade 4x4'); let i = 0;
  for (let t = 0; t < 34; t += 1 / 30) {
    const { p, q } = s.main(), off = (j: number) => Math.hypot(ROAD[j % ROAD.length][0] - p[0], ROAD[j % ROAD.length][1] - p[2]);
    let best = i; for (let k = i; k < i + 30; k++) if (off(k) < off(best)) best = k; if (off(best) < 8) i = best;
    const to = ROAD[(i + 4) % ROAD.length], e = Math.atan2(p[2] - to[1], to[0] - p[0]) - heading(q), err = Math.atan2(Math.sin(e), Math.cos(e));
    s.run(1 / 30, { drive: 1, steer: Math.abs(err) > 0.08 ? Math.max(-1, Math.min(1, err * 3)) : 0 });
  }
  assert.ok(i > 115, `reached ${i}`);
});
test('the 4x4 survives a rough ride with its half-shafts in one piece', () => {
  const s = start('Homemade 4x4'); let far = 0, fast = 0, seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  s.sim.respawn([-4, 24, -52], 2);
  for (let i = 0; i < 24; i++) s.run(0.5, { drive: rnd() < 0.8 ? 1 : -1, steer: Math.floor(rnd() * 3) - 1, brake: rnd() < 0.1 }, () => { far = Math.max(far, stretch(s.sim)); fast = Math.max(fast, ...s.sim.bodies.map(b => { const v = b.linvel(); return Math.hypot(v.x, v.y, v.z); })); });
  assert.ok(far < 1.1, `a half-shaft changed by ${far}`); assert.ok(fast < 40, `${fast}`);
  s.sim.respawn([0, 1.5, 0]); s.run(4); const a = s.main(); s.run(5); assert.ok(Math.hypot(...sub(s.main().p, a.p)) < 0.02, 'restless after being set upright');
});
test('the front wheels of the Homemade Buggy can be powered', () => {
  const b = new Build(); b.load(EXAMPLES.find(e => e.name === 'Homemade Buggy')!.json());
  const off = b.parts.filter(p => (p.id === 'beam' && String(p.pos) === '2,1,0') || (p.pos[0] < 0 && ['diff', 'axle'].includes(p.id))); assert.equal(off.length, 4); b.remove(off.map(p => p.uid));
  // the back wheels now roll freely on their own axle stubs, and the motor turns the front ones
  for (const p of [...pair(spec('axle', [-2, 1, 2], z, { n: 3 })), spec('axle', [0, 1, 0], x, { n: 3 }), spec('beam', [3, 2, 0], x, { n: 1 }), spec('diff', [3, 1, 0], x), ...pair(spec('ujoint', [3, 1, 1], z)), ...pair(spec('ujoint', [3, 1, 2], z)), ...pair(spec('axle', [3, 1, 3], z, { n: 2 }))]) { assert.equal(b.blocked(p), null, `${p.id} ${p.pos}: ${b.blocked(p)}`); b.place([p]); }
  const g = go(b); assert.deepEqual(g.m.notes, []); const a = g.run(2), c = g.run(3, { drive: 1 }); assert.ok(c.p[0] - a.p[0] > 7, `went ${c.p[0] - a.p[0]}`); assert.ok(Math.abs(c.p[2]) < 0.1);
  const h = heading(c.q), d = g.run(1.5, { drive: 1, steer: 1 }); assert.ok(heading(d.q) - h > 0.35, `turned ${heading(d.q) - h}`);
});
test('pointing at a hinge pin or a shaft puts it in the right place', () => {
  const b = make(spec('beam', [0, 2, 0], y, { n: 3 }), spec('hinge', [1, 2, 0], x), spec('axle', [0, 8, 0], x, { n: 4 })), put = (from: V3, to: V3) => propose(b, { id: 'ujoint', n: 1, color: 0, turn: 0 }, pick(b, { o: from, d: norm(sub(to, from)) })!);
  const side = put([1.2, 2.3, 9], [1, 2, 0.5]); assert.equal(side.why, null); assert.deepEqual(side.part.pos, [1, 2, 1]); assert.equal(axisOf(ROTS[side.part.rot][0]), 0, 'lies across the pin');
  const end = put([9, 8, 0.05], [3.5, 8, 0]); assert.deepEqual(end.part.pos, [4, 8, 0]); assert.equal(axisOf(ROTS[end.part.rot][0]), 0);
  assert.deepEqual(put([3, 8, 9], [3, 8, 0.2]).part.pos, [4, 8, 0]); assert.deepEqual(put([0, 8, 9], [0, 8, 0.2]).part.pos, [-1, 8, 0]);
  const c = new Build(); c.load(EXAMPLES.find(e => e.name === 'Homemade 4x4')!.json()); const json = c.serialize(), d = new Build(); d.load(json); assert.equal(d.serialize(), json);
  const o = JSON.parse(json), row = o.parts.find((r: unknown[]) => r[0] === 'ujoint'); assert.ok(row);
  for (const [k, bad] of [[1, 'x'], [2, -1], [4, 24], [5, 0]] as const) { const was = row[k]; row[k] = bad; assert.throws(() => new Build().load(JSON.stringify(o)), /Not a Gearhead machine/); row[k] = was; }
});
