import test from 'node:test';
import assert from 'node:assert/strict';
import { Build, spec } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { face } from '../src/examples.ts';
import type { V3 } from '../src/math.ts';
import { norm, sub } from '../src/math.ts';
import { pick, propose, stretch } from '../src/placement.ts';

const look = (from: V3, to: V3) => ({ o: from, d: norm(sub(to, from)) });
const tool = (id: string, n = 5, turn = 0) => ({ id, n, color: 0, turn });

test('build a driven wheel purely by pointing and clicking', () => {
  const b = new Build(), click = (id: string, from: V3, to: V3, n = 5, turn = 0) => {
    const h = pick(b, look(from, to)); assert.ok(h, `${id}: nothing under the cursor`);
    const { part, why } = propose(b, tool(id, n, turn), h); assert.equal(why, null, `${id}: ${why}`); b.place([part]); return part;
  };
  click('beam', [0, 9, 9], [0, -0.5, 0]); assert.deepEqual(b.parts[0].pos, [0, 0, 0]);
  click('emotor', [0, 9, 0.1], [0, 0.5, 0]); assert.deepEqual(b.parts[1].pos, [0, 1, 0]);
  const g = click('gear8', [9, 1.2, 0.1], [1.5, 1, 0]); assert.deepEqual(g.pos, [2, 1, 0]); // end of the crankshaft
  const big = click('gear24', [2.1, 9, 0.02], [2, 1.5, 0]); assert.deepEqual(big.pos, [2, 3, 0]); // meshes on the rim
  const m = compile(b.parts); assert.equal(m.constraints.length, 1);
});
test('axles go into beam holes and gears thread onto axles', () => {
  const b = new Build(); b.place([spec('beam', [0, 2, 0], face('x'), { n: 5 })]);
  const a = propose(b, tool('axle', 4), pick(b, look([2, 2, 9], [2, 2, 0.5]))!); assert.equal(a.why, null); assert.deepEqual(a.part.pos, [2, 2, 0]); b.place([a.part]);
  const g = propose(b, tool('gear24'), pick(b, look([2, 9, 2], [2, 2.2, 2]))!); assert.equal(g.why, null); assert.deepEqual(g.part.pos, [2, 2, 2]);
  const back = propose(b, tool('axle', 4), pick(b, look([1, 2, -9], [1, 2, -0.5]))!); assert.equal(back.why, null); assert.deepEqual(back.part.pos, [1, 2, -3]); // grows towards the viewer
});
test('mismatched gears explain themselves', () => {
  const b = new Build(); b.place([spec('gear16', [0, 4, 0], face('z'))]);
  assert.match(propose(b, tool('gear24'), pick(b, look([0, 12, 0.1], [0, 5, 0]))!).why!, /never line up/);
  assert.equal(propose(b, tool('gear16'), pick(b, look([0, 12, 0.1], [0, 5, 0]))!).why, null);
});
test('boxes line their shaft up with the engine they touch', () => {
  for (const id of ['gearbox', 'diff', 'worm', 'corner', 'turn', 'slide']) {
    const b = new Build(); b.place([spec('emotor', [0, 0, 0], face('x'))]);
    const { part, why } = propose(b, tool(id), pick(b, look([9, 0.1, 0.1], [1.5, 0, 0]))!); assert.equal(why, null); b.place([part]);
    const m = compile(b.parts); assert.equal(m.shaft(b.parts[0].uid, 0), m.shaft(b.parts[1].uid, 0), id);
  }
});
test('dragging stretches both ways', () => {
  const from = spec('beam', [0, 0, 0], face('x'), { n: 5 });
  const p = stretch(from, [0, 0, 0], look([4, 9, 5], [4, 0, 0])); assert.equal(p.n, 5);
  const q = stretch(from, [0, 0, 0], look([-3, 9, 5], [-3, 0, 0])); assert.equal(q.n, 4); assert.equal(Math.min(q.pos[0], q.pos[0] + 3), -3);
  const z = stretch(from, [0, 0, 0], look([4, 9, 6], [0, 0, 6])); assert.equal(z.n, 7);
});
