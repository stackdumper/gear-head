import test from 'node:test';
import assert from 'node:assert/strict';
import { BOUNDS, Build, cells, spec } from '../src/build.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { centreLine, lineSays, snapLine } from '../src/mirrorline.ts';

const x = face('x');
test('the mirror line moves by half studs, can be undone and is saved, and nothing else moves', () => {
  const b = new Build(); b.place([spec('beam', [0, 0, 3], x, { n: 3 })]); const was = JSON.stringify(b.parts.map(p => p.pos));
  assert.equal(b.line({ axis: 2, at: 1.5 }), true); assert.equal(b.line({ axis: 2, at: 1.5 }), false, 'already there'); assert.equal(JSON.stringify(b.parts.map(p => p.pos)), was);
  assert.deepEqual(cells(b.mirrored(b.parts[0]))[0], [0, 0, 0], 'the twin goes across the new line');
  const c = new Build(); c.load(b.serialize()); assert.deepEqual(c.mid, { axis: 2, at: 1.5 });
  b.line({ axis: 0, at: -2 }); assert.deepEqual(cells(b.mirrored(b.parts[0])).map(q => q[0]).sort((p, q) => p - q), [-6, -5, -4]);
  b.undo(); assert.deepEqual(b.mid, { axis: 2, at: 1.5 }); b.undo(); assert.deepEqual(b.mid, { axis: 2, at: 0 }); assert.equal(b.parts.length, 1); b.redo(); assert.deepEqual(b.mid, { axis: 2, at: 1.5 });
});
test('an empty bench takes a line too, and forgets it when cleared', () => {
  const b = new Build(); b.line({ axis: 2, at: 0.5 }); b.place([spec('beam', [0, 0, 0], x, { n: 1 })]); assert.equal(b.mid.at, 0.5); assert.equal(cells(b.mirrored(b.parts[0]))[0][2], 1);
  const c = new Build(); c.line({ axis: 0, at: 3 }); c.clear(); assert.deepEqual(c.mid, { axis: 2, at: 0 });
});
test('it snaps to a stud or between two, and stays on the bench', () => {
  assert.equal(snapLine(2, 1.3), 1.5); assert.equal(snapLine(2, 1.2), 1); assert.equal(snapLine(2, -0.1), 0); assert.ok(!Object.is(snapLine(2, -0.1), -0)); assert.equal(snapLine(2, 99), BOUNDS.z); assert.equal(snapLine(0, -99), -BOUNDS.x);
});
test('the middle of the machine is where it is the same on both sides', () => {
  const b = new Build(), at = (z: number, n = 3) => spec('beam', [0, 0, z], x, { n }); b.place([at(2), at(5)]); assert.deepEqual(centreLine(b, 2), { axis: 2, at: 3.5 }); assert.match(lineSays(b, { axis: 2, at: 3.5 }), /Between two studs, in the middle of the machine/);
  b.place([spec('lamp', [0, 0, 9], x)]); assert.equal(centreLine(b, 2).at, 3.5, 'a lamp on one side does not count'); assert.equal(centreLine(b, 0).at, 1);
  assert.deepEqual(centreLine(new Build(), 0), { axis: 0, at: 0 });
  for (const e of EXAMPLES) { const g = new Build(); g.load(e.json()); if (g.parts.some(p => p.id === 'steer')) assert.equal(centreLine(g, 2).at, g.mid.at, e.name); }
});
