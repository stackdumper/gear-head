import test from 'node:test';
import assert from 'node:assert/strict';
import { BOUNDS, Build, mirrored, spec } from '../src/build.ts';
import { Drive, compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { PART_LIST, orientations, signature } from '../src/parts.ts';
import { key } from '../src/math.ts';
import { cells } from '../src/build.ts';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≈ ${b}`);
const ratio = (b: Build, from: number, to: number, shaft = 0) => {
  const m = compile(b.parts), d = new Drive(m), n = m.shaft(b.parts[from].uid, 0), e = d.effect(n);
  return e[m.shaft(b.parts[to].uid, shaft)] / e[n];
};
const z = face('z');

test('gears trade speed by tooth count and reverse direction', () => {
  const b = new Build();
  assert.equal(b.place([spec('gear8', [0, 5, 0], z), spec('gear24', [2, 5, 0], z), spec('gear40', [2, 9, 0], z)]).length, 3);
  near(ratio(b, 0, 1), -8 / 24); near(ratio(b, 0, 2), 8 / 40);
});
test('compound reduction through shared axles multiplies', () => {
  const b = new Build();
  assert.equal(b.place([spec('gear8', [0, 5, 0], z), spec('gear24', [2, 5, 0], z), spec('axle', [2, 5, 0], z, { n: 2 }), spec('gear8', [2, 5, 1], z), spec('gear40', [5, 5, 1], z)]).length, 5);
  near(ratio(b, 0, 4), (8 / 24) * (8 / 40));
});
test('three gears in a triangle are reported as jammed', () => {
  const b = new Build();
  // 40+40 at distance 5 along a 3-4-5 triangle closes an odd loop.
  b.place([spec('gear16', [0, 5, 0], z), spec('gear16', [2, 5, 0], z), spec('gear16', [2, 7, 0], z), spec('gear16', [0, 7, 0], z)]);
  assert.notEqual(new Drive(compile(b.parts)).dof, 0); // an even loop still turns
  const c = new Build();
  c.place([spec('emotor', [0, 4, -2], z), spec('axle', [0, 4, 0], z, { n: 2 }), spec('gear8', [0, 4, 0], z), spec('gear24', [2, 4, 0], z),
    spec('axle', [2, 4, 0], z, { n: 2 }), spec('gear24', [2, 4, 1], z), spec('gear8', [0, 4, 1], z)]);
  assert.ok(!compile(c.parts).notes.some(n => n.text.startsWith('Jammed'))); // matching ratios agree
  const d = new Build();
  d.place([spec('emotor', [0, 6, -2], z), spec('axle', [0, 6, 0], z, { n: 2 }), spec('gear8', [0, 6, 0], z), spec('gear40', [3, 6, 0], z),
    spec('axle', [3, 6, 0], z, { n: 2 }), spec('gear24', [3, 6, 1], z), spec('gear24', [0, 6, 1], z)]);
  assert.equal(d.parts.length, 7);
  assert.ok(compile(d.parts).notes.some(n => n.text.startsWith('Jammed')));
});
test('differential averages its outputs', () => {
  const b = new Build();
  b.place([spec('diff', [0, 5, 0], face('x'))]);
  const m = compile(b.parts), d = new Drive(m), u = b.parts[0].uid;
  assert.equal(d.dof, 2);
  d.q = [0.7, -1.9];
  const w = d.speeds();
  near(-w[m.shaft(u, 0)], w[m.shaft(u, 1)] + w[m.shaft(u, 2)]);
});
test('misfits are refused', () => {
  const b = new Build();
  b.place([spec('beam', [0, 2, 0], face('x'), { n: 5 }), spec('axle', [2, 2, -2], z, { n: 5 })]);
  assert.equal(b.parts.length, 2); // an axle passes through the beam
  assert.ok(b.blocked(spec('beam', [2, 2, 0], z, { n: 2 })));
  assert.ok(b.blocked(spec('gear24', [2, 2, 0], z))); // inside the beam
  assert.equal(b.blocked(spec('gear24', [2, 2, 1], z)), null);
  assert.equal(b.blocked(spec('beam', [2, -1, 0])), null); // the machine makes room
  assert.match(b.blocked(spec('beam', [2, 1 - BOUNDS.y, 0], face('x'), { n: 1 }))!, /over the top/);
});
test('mirroring reflects every part in every orientation', () => {
  for (const def of PART_LIST) for (const r of orientations(def)) {
    const p = spec(def.id, [3, 4, 2], r, { n: def.stretch ? 3 : 1 }), m = mirrored(p);
    assert.deepEqual(cells(m).map(key).sort(), cells(p).map(c => key([c[0], c[1], -c[2]])).sort(), `${def.id} ${r}`);
    assert.equal(signature(def, m.rot), signature(def, p.rot, true), `${def.id} ${r}`);
  }
});
test('every example fits together, saves, loads and has no complaints', () => {
  for (const e of EXAMPLES) {
    const b = new Build();
    for (const p of e.parts) { const why = b.blocked(p); assert.equal(why, null, `${e.name}: ${p.id} at ${p.pos}: ${why}`); b.place([p]); }
    const c = new Build(); c.load(b.serialize());
    assert.equal(c.serialize(), b.serialize());
    assert.deepEqual(compile(b.parts).notes, [], e.name);
  }
});
test('undo and redo; junk is rejected', () => {
  const b = new Build();
  b.place([spec('beam', [0, 0, 0])]); b.remove([b.parts[0].uid]); b.undo();
  assert.equal(b.parts.length, 1); b.undo(); assert.equal(b.parts.length, 0); b.redo(); assert.equal(b.parts.length, 1);
  for (const bad of ['{}', '[]', '{"v":1,"parts":[["constructor",0,0,0,0,1,0]]}', '{"v":1,"parts":[["beam",0,0,0,99,1,0]]}']) assert.throws(() => b.load(bad));
  assert.equal(b.parts.length, 1);
});
