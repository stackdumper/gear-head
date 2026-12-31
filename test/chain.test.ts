import test from 'node:test';
import assert from 'node:assert/strict';
import type { PartSpec } from '../src/build.ts';
import { Build, liftNeeded, mirrored, spec } from '../src/build.ts';
import { chainRadius, gripAt, loop, mirrorChain, proposeChain } from '../src/chain.ts';
import { Drive, compile } from '../src/drivetrain.ts';
import { face } from '../src/examples.ts';
import type { V3 } from '../src/math.ts';
import { norm, sub } from '../src/math.ts';
import { pick } from '../src/placement.ts';
import { Sim, idle } from '../src/sim.ts';
import { RAPIER, start } from './util.ts';

const x = face('x'), y = face('y'), z = face('z');
const near = (a: number, b: number, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);
const make = (...parts: PartSpec[]) => { const b = new Build(); for (const p of parts) { assert.equal(b.blocked(p), null, `${p.id} at ${p.pos}`); b.place([p]); } return b; };
const link = (a: V3, to: V3, rot = z) => spec('chain', a, rot, { to });
const ratio = (b: Build, from: number, to: number) => { const m = compile(b.parts), n = m.shaft(b.parts[from].uid, 0), e = new Drive(m).effect(n); return e[m.shaft(b.parts[to].uid, 0)] / e[n]; };
const look = (from: V3, to: V3) => ({ o: from, d: norm(sub(to, from)) });

test('chains keep direction and trade speed by teeth, whichever way each part faces', () => {
  for (const [p, q] of [[z, z], [face('-z'), z], [z, face('-z')]]) {
    const b = make(spec('sprocket8', [0, 5, 0], p), spec('sprocket24', [7, 7, 0], q), spec('sprocket16', [-6, 5, 0], z), link([0, 5, 0], [7, 2, 0], q));
    near(ratio(b, 0, 1), 8 / 24); near(ratio(b, 1, 0), 3); assert.equal(ratio(b, 0, 2), 0);
  }
  const up = make(spec('sprocket40', [0, 2, 0], y), spec('sprocket16', [5, 2, 6], y), link([0, 2, 0], [5, 0, 6], y)); near(ratio(up, 0, 1), 2.5);
});
test('two chains between the same shafts must agree, or the train is jammed', () => {
  const two = (n: number) => make(spec('emotor', [0, 4, -2], z), spec('axle', [0, 4, 0], z, { n: 3 }), spec('axle', [7, 4, 0], z, { n: 3 }),
    spec('sprocket8', [0, 4, 0], z), spec('sprocket24', [7, 4, 0], z), link([0, 4, 0], [7, 0, 0]), spec('sprocket8', [0, 4, 2], z), spec(`sprocket${n}`, [7, 4, 2], z), link([0, 4, 2], [7, 0, 0]));
  const jam = (b: Build) => compile(b.parts).notes.some(n => n.text.startsWith('Jammed'));
  assert.equal(jam(two(24)), false); assert.equal(jam(two(16)), true);
});
test('the loop closes, joins up smoothly and has the length of a real open belt', () => {
  for (const [r1, r2, d] of [[0.4, 1.3, 5], [1.3, 0.4, 5], [0.85, 0.85, 12], [2.1, 0.42, 3]]) {
    const l = loop(1, 2, r1, 1 + d * 0.6, 2 + d * 0.8, r2, Math.atan2(4, 3) + 2.7), g = Math.asin((r1 - r2) / d);
    near(l.length, 2 * Math.sqrt(d * d - (r1 - r2) ** 2) + Math.PI * (r1 + r2) + 2 * g * (r1 - r2), 1e-9);
    const N = 4000; for (let i = 0; i < N; i++) { const a = l.at((i / N) * l.length), b = l.at(((i + 1) / N) * l.length); near(Math.hypot(a.u - b.u, a.v - b.v), l.length / N, 1e-5); }
  }
  near(chainRadius(24) / chainRadius(8), 3);
});
test('chains go round things, not through them, and nothing can be built through a chain', () => {
  const ends = [spec('sprocket8', [0, 5, 0], z), spec('sprocket8', [8, 5, 0], z)], run = link([0, 5, 0], [8, 0, 0]);
  const why = (p: PartSpec) => make(...ends, p).blocked(run), later = make(...ends, run);
  for (const p of [spec('beam', [4, 3, 0], y, { n: 5 }), spec('axle', [4, 5, -1], face('y'), { n: 1, pos: [4, 5, 0] }), spec('gear16', [4, 6, 0], z), spec('wheelM', [4, 5, 0], x)]) {
    assert.match(why(p)!, /in the way of the chain/, p.id); assert.match(later.blocked(p)!, /chain runs through/, p.id);
  }
  for (const p of [spec('beam', [2, 6, 0], x, { n: 4 }), spec('beam', [4, 3, 1], y, { n: 5 }), spec('wheelM', [4, 5, 1], z)]) { assert.equal(why(p), null, p.id); assert.equal(later.blocked(p), null, p.id); }
  assert.match(later.blocked(run)!, /already has a chain/);
  const cross = make(...ends, spec('sprocket8', [4, 1, 0], z), spec('sprocket8', [4, 9, 0], z), run); assert.match(cross.blocked(link([4, 1, 0], [0, 8, 0]))!, /Another chain/);
  assert.match(make(ends[0]).blocked(run)!, /both ends/);
});
test('undo, redo, remove, save and mirror all know about chains', () => {
  const b = make(spec('sprocket8', [0, 5, 3], z), spec('sprocket24', [6, 6, 3], z)), run = link([0, 5, 3], [6, 1, 0]);
  const list = [run, ...mirrorChain(b, [run], mirrored)]; assert.equal(list.length, 1); // no sprockets on the far side to join
  b.place(list); assert.equal(b.parts.length, 3);
  const text = b.serialize(), c = new Build(); c.load(text); assert.equal(c.serialize(), text); near(ratio(c, 0, 1), 1 / 3);
  b.remove([b.parts[0].uid]); assert.deepEqual(b.parts.map(p => p.id), ['sprocket24']); b.undo(); assert.equal(b.serialize(), text); b.redo(); assert.equal(b.parts.length, 1);
  b.undo(); b.remove([b.parts[2].uid]); assert.equal(b.parts.length, 2);
  const shaft = (x0: number, y0: number, z0: number) => spec('axle', [x0, y0, z0], z, { n: 2 });
  const e = make(shaft(0, 5, 2), shaft(6, 6, 2)), all = [spec('sprocket8', [0, 5, 3], z), spec('sprocket24', [6, 6, 3], z), run], twin = mirrorChain(e, all, mirrored);
  assert.equal(twin.length, 0); // no shafts over there yet
  e.place([shaft(0, 5, -3), shaft(6, 6, -3)]); const both = mirrorChain(e, all, mirrored); assert.equal(both.length, 3);
  e.place([...all, ...both]); assert.equal(e.parts.length, 10); assert.deepEqual(e.parts[9].pos, [0, 5, -3]); near(ratio(e, 7, 8), 1 / 3);
  e.undo(); assert.equal(e.parts.length, 4); // one step
  const across = link([0, 5, 3], [0, 1, -6], x); assert.deepEqual(mirrored(across).to, [0, 1, 6]);
});
test('broken chains are not loaded; machines from before chains still are', () => {
  const ok = make(spec('sprocket8', [0, 5, 0], z), spec('sprocket8', [5, 5, 0], z), link([0, 5, 0], [5, 0, 0])).serialize(), b = new Build(); b.load(ok);
  for (const [from, to] of [['5,0,0]]', ']]'], ['5,0,0]]', '4,0,0]]'], ['5,0,0]]', '0,0,0]]'], ['5,0,0]]', '5,0,1]]'], ['5,0,0]]', '5,0.5,0]]'], ['5,0,0]]', '"5",0,0]]'], ['5,0,0]]', 'null,0,0]]'], ['5,0,0]]', '1e9,0,0]]'], ['["sprocket8",5', '["gear8",5']]) {
    const bad = ok.replace(from, to).replace(',]]', ']]'); assert.notEqual(bad, ok); assert.throws(() => b.load(bad), /Not a Gearhead machine/, bad); assert.equal(b.serialize(), ok);
  }
  const old = '{"v":1,"name":"Old","parts":[["beam",0,0,0,0,5,2,"drive","auto"],["emotor",0,1,0,0,1,0,"a","cw"]]}'; b.load(old); assert.equal(b.serialize(), old);
});

/** A motor at one end of a bench and a bare axle at the other. */
const cart = () => make(spec('beam', [-5, 1, 2], x, { n: 11 }), spec('beam', [-5, 1, -2], x, { n: 11 }), spec('axle', [-5, 1, -3], z, { n: 7 }), spec('beam', [4, 1, -1], z, { n: 2 }), spec('emotor', [4, 2, -1], z));
test('two clicks link distant shafts, sprockets included', () => {
  const b = cart(), axle = pick(b, look([-5, 9, 0.2], [-5, 1, 0.1])), motor = pick(b, look([4.1, 9, -0.6], [4, 2, -0.6]));
  assert.equal(motor!.part!.id, 'emotor');
  for (const [p, q] of [[axle, motor], [motor, axle]]) {
    const first = proposeChain(b, null, p); assert.equal(first.why, null);
    const r = proposeChain(b, gripAt(b, p), q); assert.equal(r.why, null); assert.equal(r.parts.length, 3); assert.match(r.say, /same speed/);
    const c = new Build(); c.load(b.serialize()); assert.equal(c.place(r.parts).length, 3); near(ratio(c, 4, 2), 1); assert.deepEqual(compile(c.parts).notes, []);
  }
});
test('a sprocket that is already there is used, and sets the ratio', () => {
  const b = cart(); b.place([spec('sprocket24', [-5, 1, 1], z), spec('sprocket8', [4, 2, 1], z)]);
  const r = proposeChain(b, gripAt(b, pick(b, look([4, 9, 1], [4, 2, 1]))), pick(b, look([-5, 9, 1], [-5, 1, 1])));
  assert.equal(r.why, null); assert.deepEqual(r.parts.map(p => p.id), ['chain']); b.place(r.parts); near(ratio(b, 4, 2), 1 / 3);
});
test('links that cannot be made explain themselves', () => {
  const b = cart(), g = gripAt(b, pick(b, look([-5, 9, 0.2], [-5, 1, 0.1])))!, why = (from: V3, to: V3) => proposeChain(b, g, pick(b, look(from, to))).why;
  b.place([spec('axle', [0, 6, 0], x, { n: 3 }), spec('axle', [0, 9, 8], z, { n: 2 }), spec('axle', [-5, 1, 6], z, { n: 2 })]);
  assert.match(why([1, 12, 0], [1, 6, 0])!, /different ways/); assert.match(why([0, 15, 8], [0, 9, 8])!, /never come level/);
  assert.match(why([-5, 9, 6], [-5, 1, 6])!, /in line/); assert.match(proposeChain(b, g, pick(b, look([0, 9, 2], [0, 1, 2]))).say, /axles, engine shafts/);
  assert.equal(why([-5, 9, 1], [-5, 1, 1]) ?? null, null); // the same shaft again is a hint, not an error
});
test('ends that move apart: turntables and steering hubs', () => {
  const b = make(spec('beam', [0, 0, 0], x, { n: 3 }), spec('emotor', [2, 1, 0], x), spec('steer', [0, 1, 0], z), spec('axle', [0, 1, 1], z, { n: 3 }), spec('axle', [6, 1, 1], z, { n: 3 }), spec('beam', [3, 0, 0], x, { n: 5 }), spec('beam', [6, 1, 0], y, { n: 2 }));
  const r = proposeChain(b, { uid: b.parts[4].uid, shaft: 0, near: 2 }, pick(b, look([0, 9, 2], [0, 1, 2]))); assert.match(r.why!, /steering hub/);
});
test('a chain across a turntable is refused, and one left there is reported', () => {
  const b = make(spec('beam', [-3, 0, 0], x, { n: 7 }), spec('emotor', [0, 1, 0], y), spec('turn', [0, 3, 0], y), spec('beam', [0, 4, 0], z, { n: 4 }), spec('beam', [0, 5, 2], y, { n: 2 }), spec('axle', [0, 6, 2], x, { n: 3 }), spec('beam', [-3, 1, 0], y, { n: 3 }), spec('axle', [-3, 3, 0], z, { n: 2 }),
    spec('beam', [3, 1, 0], y, { n: 2 }), spec('beam', [3, 2, 1], z, { n: 2 }), spec('axle', [2, 2, 2], x, { n: 2 }));
  const r = proposeChain(b, gripAt(b, pick(b, look([2, 4, 2], [2, 2, 2]))), pick(b, look([2, 12, 2], [2, 6, 2]))); assert.match(r.why!, /move apart/);
  b.place([spec('sprocket8', [2, 2, 2], x), spec('sprocket8', [2, 6, 2], x), link([2, 2, 2], [0, 4, 0], x)]);
  const m = compile(b.parts); assert.equal(m.constraints.length, 0); assert.ok(m.notes.some(n => /move apart/.test(n.text)));
});

test('chain examples run', () => {
  const s = start('First Motorbike'); s.run(3); const rest = s.main().p; s.run(1); assert.ok(Math.hypot(s.main().p[0] - rest[0], s.main().p[2] - rest[2]) < 0.05, 'creeps');
  s.run(3, { drive: 1 }); assert.ok(s.main().p[0] > 8, `went ${s.main().p[0]}`);
  const m = s.m, c = m.chains[0], w = s.sim.drive!.speeds(); near(w[m.shaft(c.a.uid, 0)] * 8, w[m.shaft(c.b.uid, 0)] * 24, 1e-6); assert.ok(Math.abs(w[m.shaft(c.b.uid, 0)]) > 3);
  const mill = start('Tall Mill'); mill.run(2); const a = mill.sim.joints[0].value; mill.run(2);
  near(Math.abs(mill.sim.joints[0].value - a) / 2, mill.sim.engines[0].speed / 24, 0.06);
});
test('motorbike steers and stays up', () => {
  const s = start('First Motorbike'); s.run(3); s.run(2, { drive: 1 }); s.run(2, { drive: 0.6, steer: 1 });
  const q = s.main().q; assert.ok(1 - 2 * (q[0] ** 2 + q[2] ** 2) > 0.85, 'fell over'); assert.ok(2 * (q[3] * q[1] + q[0] * q[2]) > 0.25 || Math.abs(q[1]) > 0.4, `turned ${q}`);
});
test('a chain to a spring hub drives a cart', () => {
  const b = make(spec('beam', [-4, 1, 1], x, { n: 9 }), spec('beam', [-4, 1, -1], x, { n: 9 }), spec('beam', [0, 1, 0], x, { n: 1 }), spec('emotor', [0, 2, -1], z), spec('axle', [0, 2, 1], z, { n: 3 }), spec('axle', [-4, 1, -1], z, { n: 3 }),
    spec('spring', [-4, 1, 2], z), spec('spring', [-4, 1, -2], face('-z')), spec('sprocket24', [-4, 1, 3], z), spec('wheelM', [-4, 1, 4], z), spec('wheelM', [-4, 1, -3], z), spec('sprocket8', [0, 2, 3], z), link([0, 2, 3], [-4, -1, 0]),
    ...[1, -1].flatMap(s => [spec('steer', [4, 1, 2 * s], face(s > 0 ? 'z' : '-z')), spec('wheelM', [4, 1, 3 * s], z)]));
  const m = compile(b.parts), sim = new Sim(RAPIER); assert.deepEqual(m.notes, []); assert.ok(m.hubOf.has(b.parts[8].uid)); assert.ok(!m.hubOf.has(b.parts[12].uid));
  sim.spawn(m, [0, liftNeeded(b.parts) + 0.02, 0]); for (let i = 0; i < 480; i++) sim.step({ ...idle(), drive: i > 120 ? 1 : 0 });
  assert.ok(sim.pose(m.main).p[0] > 8, `went ${sim.pose(m.main).p[0]}`);
});
