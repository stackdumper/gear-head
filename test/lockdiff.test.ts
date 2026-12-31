import test from 'node:test';
import assert from 'node:assert/strict';
import type { Part, PartSpec } from '../src/build.ts';
import { Build, spec } from '../src/build.ts';
import { jointHints, lockText } from '../src/controls.ts';
import { Drive, compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import type { V3 } from '../src/math.ts';
import { PARTS, orientations } from '../src/parts.ts';
import { H } from '../src/sim.ts';
import { Strain } from '../src/strain.ts';
import { start } from './util.ts';

const x = face('x'), z = face('z'), nz = face('-z');
const swap = (b: Build, more: Partial<Part> = {}) => { b.parts = b.parts.map(p => (p.id === 'diff' ? { ...p, id: 'lockdiff', channel: 'v' as const, tune: 0, ...more } : p)); };
const sides = (s: ReturnType<typeof start>) => { const w = s.sim.drive!.speeds(); return s.b.parts.filter(p => p.id === 'lockdiff').map(p => [1, 2].map(i => w[s.m.shaft(p.uid, i)])); };

test('it takes the place of a differential: same size, same sides, same ways round, a bit heavier', () => {
  const a = PARTS.diff, b = PARTS.lockdiff; assert.deepEqual(b.cells, a.cells); assert.deepEqual(b.shafts, a.shafts); assert.deepEqual(orientations(b), orientations(a)); assert.ok(b.mass > a.mass && b.mass < a.mass * 1.5);
});
test('open it drives like a differential', () => {
  const go = (lock: boolean) => { const s = start('First Buggy', lock ? b => swap(b) : undefined); s.run(1); s.run(3, { drive: 1 }); s.run(2, { drive: 1, steer: 1 }); return s; };
  const a = go(false), b = go(true), d = a.main().p.map((v, i) => v - b.main().p[i]), far = Math.hypot(...a.main().p); assert.ok(Math.hypot(...d) < far * 0.06, `${d} after ${far}`);
  const [l, r] = sides(b)[0]; assert.ok(Math.abs(l - r) > 0.4, `${l} ${r}`); assert.equal(lockText(b.sim), 'Open');
});
test('locked, both sides turn at exactly the same speed and the ratio stays 2:1', () => {
  const s = start('First Buggy', b => swap(b)), m = s.m, p = s.b.parts.find(q => q.id === 'lockdiff')!, D = new Drive(m), dof = D.dof; D.clutches.set(p.uid, true); D.rebuild(); assert.equal(D.dof, dof - 1);
  const e = D.effect(m.shaft(p.uid, 0)); assert.ok(Math.abs(e[m.shaft(p.uid, 1)] - e[m.shaft(p.uid, 2)]) < 1e-9); assert.ok(Math.abs(Math.abs(e[m.shaft(p.uid, 0)] / e[m.shaft(p.uid, 1)]) - 2) < 1e-9);
  s.run(1); s.run(1.5, { drive: 1, steer: 1 }); assert.equal(s.sim.toggleClutch('v').length, 1); s.run(1, { drive: 1, steer: 1 }); assert.equal(s.sim.closing.size, 0); const [l, r] = sides(s)[0]; assert.ok(Math.abs(l) > 1 && Math.abs(l - r) < 1e-9, `${l} ${r}`); assert.equal(lockText(s.sim), 'Locked');
  s.sim.respawn([0, 1.5, 0]); s.run(0.5, { drive: 1, steer: 1 }); const [a, b] = sides(s)[0]; assert.ok(Math.abs(a - b) < 1e-9, 'still locked after being set upright'); s.sim.toggleClutch('v'); s.run(1.5, { drive: 1, steer: 1 }); const [c, d] = sides(s)[0]; assert.ok(Math.abs(c - d) > 0.4, 'and opens again');
});
test('with one driven wheel in the air the car is stuck while open and drives off once locked', () => {
  const far = (lock: boolean) => {
    const s = start('First Buggy', b => swap(b)); s.run(1.5); const sim = s.sim as unknown as { touch(c: V3, a: V3, w: object): unknown[] }, touch = sim.touch.bind(s.sim), up = s.sim.wheels.find(w => w.part.pos[0] < 0 && w.part.pos[2] < 0)!; sim.touch = (c, a, w) => (w === up ? [] : touch(c, a, w));
    if (lock) s.sim.toggleClutch('v'); const from = s.main().p[0]; s.run(3, { drive: 1 }); return s.main().p[0] - from;
  };
  const open = far(false), locked = far(true); assert.ok(open < 1.5, `open went ${open}`); assert.ok(locked > 6, `locked went ${locked}`);
});
test('locking at speed in a bend is smooth: no jolt, nothing breaks, and it takes hold within a second', () => {
  const go = (lock: boolean) => {
    const s = start('Red Comet', b => swap(b)); s.track(); const st = new Strain(s.sim, s.b.parts), each = (sec: number, input: object) => s.run(sec, input, () => { assert.equal(st.after(), null); }); each(1, {}); each(2.5, { drive: 1 }); each(0.6, { drive: 0.3, steer: 1 }); const fast = s.speed(), [l, r] = sides(s)[0]; st.bonds.forEach(b => { b.worst = 0; });
    if (lock) s.sim.toggleClutch('v'); let push = 0, before = s.sim.bodies[s.m.main].linvel(), shut = 0; each(0.001, {});
    s.run(1, { drive: 0.3, steer: 1 }, () => { assert.equal(st.after(), null); const v = s.sim.bodies[s.m.main].linvel(); push = Math.max(push, Math.hypot(v.x - before.x, v.y - before.y, v.z - before.z) / H / 20); before = v; if (s.sim.closing.size) shut += H; }); return { fast, apart: Math.abs(l - r), push, shut, worst: Math.max(...st.bonds.map(b => b.worst)), closing: s.sim.closing.size };
  };
  const open = go(false), shut = go(true); assert.ok(shut.fast > 25 && shut.apart > 0.8, `${shut.fast}, ${shut.apart}`); assert.equal(shut.closing, 0, 'it has locked'); assert.ok(shut.shut < 0.9 && shut.shut > 0.01, `${shut.shut} s`); assert.ok(shut.push < open.push + 0.6, `${shut.push} g, open ${open.push} g`); assert.ok(shut.worst < 1, `load ${shut.worst}`);
});
test('locks on one key go together, and front and rear can have keys of their own', () => {
  const s = start('Homemade 4x4', b => swap(b)); assert.equal(s.b.parts.filter(p => p.id === 'lockdiff').length, 2); const [a, b] = s.b.parts.filter(p => p.id === 'lockdiff'); s.sim.drive!.clutches.set(a.uid, true);
  s.sim.toggleClutch('v'); assert.ok(s.sim.locks(a) && s.sim.locks(b), 'one was open, so both lock'); s.sim.toggleClutch('v'); assert.ok(!s.sim.locks(a) && !s.sim.locks(b));
  const two = start('Homemade 4x4', b => { swap(b); b.parts.find(p => p.id === 'lockdiff')!.channel = 'x'; }); two.sim.toggleClutch('x'); two.run(1); assert.equal(two.sim.locks(two.b.parts.find(p => p.id === 'lockdiff')!), true); assert.equal(lockText(two.sim), 'X on, V off');
  const hints = jointHints(two.sim, []); assert.deepEqual(hints.filter(h => 'XV'.includes(h[0])), [['X', 'differential locked'], ['V', 'differential open']]);
});
test('it survives saving with its key and how it starts, and starting locked works', () => {
  const b = new Build(); b.load(EXAMPLES.find(e => e.name === 'First Buggy')!.json()); swap(b, { channel: 'z', tune: 1 }); const json = b.serialize(), c = new Build(); c.load(json); assert.equal(c.serialize(), json); const p = c.parts.find(q => q.id === 'lockdiff')!; assert.equal(p.channel, 'z'); assert.equal(p.tune, 1); const m = compile(c.parts), D = new Drive(m); assert.equal(D.clutches.get(p.uid), true); assert.deepEqual(m.notes, []);
});

// ---- differentials that cannot pass the drive on ---------------------------------------------------------------
/** A frame on three free wheels, with an engine, a differential in the middle and whatever hangs on it. */
const rig = (rot: number, engine: PartSpec[], ...more: PartSpec[]) => {
  const b = new Build(); const list = [spec('beam', [-6, 1, -4], x, { n: 13 }), spec('beam', [-6, 1, 4], x, { n: 13 }), spec('beam', [-6, 1, -3], z, { n: 7 }), spec('beam', [6, 1, -3], z, { n: 7 }), ...[[-6, -5], [6, -5], [6, 5], [-6, 5]].map(([a, c]) => spec('wheelM', [a, 1, c], c < 0 ? nz : z)), ...engine, ...more, spec('diff', [0, 1, 0], rot)];
  for (const p of list) { const why = b.blocked(p); assert.equal(why, null, `${p.id} ${p.pos}: ${why}`); b.place([p]); } return b;
};
const told = (b: Build) => compile(b.parts).notes.filter(n => /orange/.test(n.text)), both = (b: Build): string[] => { const open = told(b).map(n => n.text); swap(b); const lock = told(b).map(n => n.text); assert.equal(lock.length, open.length); return open; };
const motor = [spec('emotor', [2, 1, 0], x), spec('axle', [1, 1, 0], x, { n: 1 }), spec('beam', [3, 1, 1], z, { n: 3 })], hub = (s: number) => [spec('axle', [0, 1, s], s < 0 ? nz : z, { n: 3 }), spec('wheelS', [0, 1, 2 * s], s < 0 ? nz : z)];

test('the bench says when one output of a differential is free, and when it sits sideways', () => {
  const free = both(rig(x, motor, ...hub(1))); assert.equal(free.length, 1); assert.match(free[0], /One orange side is free/);
  const across = both(rig(z, motor, ...hub(1), ...hub(-1))); assert.equal(across.length, 1); assert.match(across[0], /sits sideways/);
  const turned = both(rig(z, motor, ...hub(1))); assert.equal(turned.length, 1); assert.match(turned[0], /sits sideways/);
  assert.deepEqual(both(rig(x, motor, ...hub(1), ...hub(-1))), []);
  const row = both(rig(z, [...motor, spec('axle', [-1, 1, 0], x, { n: 1 }), spec('axle', [-2, 1, 0], x, { n: 1 }), spec('axle', [-3, 1, 0], x, { n: 1 })], ...hub(1), ...hub(-1), spec('diff', [-4, 1, 0], z), ...[1, -1].flatMap(s => [spec('axle', [-4, 1, s], s < 0 ? nz : z, { n: 3 }), spec('wheelS', [-4, 1, 2 * s], s < 0 ? nz : z)]))); assert.equal(row.length, 2); assert.match(row[0], /so does the next one/); assert.match(row[1], /its free side/);
  const locked = rig(x, motor, ...hub(1)); swap(locked, { tune: 1 }); assert.deepEqual(told(locked), [], 'locked from the start it does drive one side');
});
test('it keeps quiet about unfinished builds, centre differentials and two engines that share one', () => {
  assert.deepEqual(both(rig(x, motor)), []); assert.deepEqual(both(rig(x, [], ...hub(1))), []);
  const early = rig(x, motor, ...hub(1)); early.parts = early.parts.filter(p => p.id !== 'wheelM'); assert.deepEqual(both(early), [], 'it does not stand on its wheels yet');
  const second = [spec('axle', [0, 1, 1], z, { n: 1 }), spec('emotor', [0, 1, 2], z)], sum = both(rig(z, [...motor, spec('axle', [-1, 1, 0], face('-x'), { n: 3 }), spec('gear24', [-3, 1, 0], x)], ...second)); assert.deepEqual(sum, [], 'nothing to drive yet');
  for (const e of EXAMPLES) { const b = new Build(); b.load(e.json()); assert.deepEqual(told(b), [], e.name); swap(b); assert.deepEqual(told(b), [], e.name); }
});
test('a differential that adds up two engines, and one between two axles, are as they should be', () => {
  // two engines on the orange sides, the wheels behind the yellow one
  const adds = rig(x, [spec('emotor', [0, 1, 1], z), spec('emotor', [0, 1, -1], nz)], spec('axle', [1, 1, 0], x, { n: 2 }), spec('prop', [3, 1, 0], x)); assert.deepEqual(both(adds), []);
  const one = rig(x, [spec('emotor', [0, 1, 1], z)], spec('axle', [1, 1, 0], x, { n: 2 }), spec('prop', [3, 1, 0], x)); assert.equal(both(one).length, 1);
  // a centre differential lies along the car and feeds one at each end
  const between = rig(z, [spec('emotor', [0, 1, 1], z)], spec('axle', [1, 1, 0], x, { n: 3 }), spec('axle', [-1, 1, 0], face('-x'), { n: 3 }), spec('diff', [4, 1, 0], x), spec('diff', [-4, 1, 0], x), ...[4, -4].flatMap(a => [1, -1].flatMap(s => [spec('axle', [a, 1, s], s < 0 ? nz : z, { n: 3 }), spec('wheelS', [a, 1, 2 * s], s < 0 ? nz : z)]))); assert.deepEqual(both(between), []);
});
