import test from 'node:test';
import assert from 'node:assert/strict';
import { Build, cells, dirOf, liftNeeded, spec } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import type { V3 } from '../src/math.ts';
import { norm, sub } from '../src/math.ts';
import { propose, stretch } from '../src/placement.ts';
import { Sim, idle } from '../src/sim.ts';
import { RAPIER } from './util.ts';

const axle = (b: Build, n: number, at: V3, normal: V3) => propose(b, { id: 'axle', n, color: 0, turn: 0 }, { cell: at, normal, part: b.parts[0], point: at, rim: false, t: 1 });
test('an axle fits itself to the gap between two engines, from either side, and joins them', () => {
  for (const gap of [1, 2, 3, 5]) for (const side of [1, -1]) {
    const b = new Build(); b.place([spec('emotor', [0, 1, 0], 0)]); b.place([spec('emotor', side > 0 ? [2 + gap, 1, 0] : [-2 - gap, 1, 0], 0)]);
    const { part, why } = axle(b, 5, side > 0 ? [1, 1, 0] : [0, 1, 0], [side, 0, 0]); assert.equal(why, null); assert.equal(part.n, gap); b.place([part]);
    const m = compile(b.parts), [p, q] = b.parts.filter(x => x.id === 'emotor').map(x => m.shaft(x.uid, 0)); assert.equal(p, q, `gap ${gap}: one shaft`);
  }
  const b = new Build(); b.place([spec('emotor', [0, 1, 0], 0), spec('emotor', [2, 1, 0], 0)]); assert.ok(axle(b, 3, [1, 1, 0], [1, 0, 0]).why, 'no room at all is still refused');
});
test('two engines on one shaft pull harder than one, whichever way round the second one is', () => {
  const run = (second: string | null) => {
    const b = new Build(); b.load(EXAMPLES[0].json()); b.remove(b.parts.filter(p => p.id === 'seat').map(p => p.uid)); // makes room behind the motor
    b.place([spec('ballast', [-4, 2, 2], 0), spec('ballast', [-4, 2, -2], 0), spec('ballast', [0, 2, 2], 0), spec('ballast', [0, 2, -2], 0)]);
    if (second) { const put = b.place([spec('axle', [2, 3, 0], 0, { n: 1 }), spec('emotor', second === 'x' ? [3, 3, 0] : [4, 3, 0], face(second)), spec('beam', [4, 2, 0], 0, { n: 1 })]); assert.equal(put.length, 3); }
    const m = compile(b.parts), sim = new Sim(RAPIER); sim.spawn(m, [0, liftNeeded(b.parts) + 0.02, 0]); for (let i = 0; i < 120; i++) sim.step(idle()); const a = sim.pose(m.main).p[0]; for (let i = 0; i < 180; i++) sim.step({ ...idle(), drive: 1 }); return sim.pose(m.main).p[0] - a;
  };
  const one = run(null), two = run('x'), back = run('-x'); assert.ok(two > one * 1.25 && Math.abs(two - back) < 0.3, `one ${one}, two ${two}, turned round ${back}`);
});
test('placed parts can be made longer and shorter at either end, in one undo step', () => {
  const b = new Build(); b.place([spec('beam', [0, 2, 2], 0, { n: 4 }), spec('beam', [0, 2, -2], 0, { n: 4 }), spec('ballast', [5, 2, 2], 0)]); const [p, q] = b.parts.map(x => x.uid), before = b.serialize();
  assert.equal(b.resize([{ uid: p, end: 1 }, { uid: q, end: 1 }], 1), null); assert.deepEqual(b.parts.slice(0, 2).map(x => x.n), [5, 5]); assert.match(b.resize([{ uid: p, end: 1 }, { uid: q, end: 1 }], 1)!, /already there/); assert.deepEqual(b.parts.slice(0, 2).map(x => x.n), [5, 5], 'both or neither');
  assert.equal(b.resize([{ uid: p, end: -1 }], 1), null); assert.deepEqual(cells(b.parts[0])[0], [-1, 2, 2]); b.undo(); b.undo(); assert.equal(b.serialize(), before); b.redo(); assert.equal(b.parts[0].n, 5);
  const c = new Build(); c.place([spec('beam', [0, 2, 0], 0, { n: 1 }), spec('emotor', [0, 4, 0], 0)]); assert.match(c.resize([{ uid: c.parts[0].uid, end: 1 }], -1)!, /shorter/); assert.match(c.resize([{ uid: c.parts[1].uid, end: 1 }], 1)!, /only one length/); assert.ok(!c.canRedo);
  const d = new Build(); d.place([spec('beam', [0, 1, 0], 0, { n: 5 }), spec('beam', [0, 5, 0], 0, { n: 5 })]); d.place([spec('shock', [4, 1, 0], 0, { to: [0, 4, 0] })]); if (d.parts.length === 3) { assert.match(d.resize([{ uid: d.parts[0].uid, end: 1 }], -1)!, /fastened/); assert.equal(d.resize([{ uid: d.parts[0].uid, end: -1 }], -1), null); }
});
test('on the bare bench an axle follows a drag in any direction, as a beam does', () => {
  const from = spec('axle', [0, 0, 0], face('z'), { n: 3 }), look = (o: V3, to: V3) => ({ o, d: norm(sub(to, o)) });
  const p = stretch(from, [0, 0, 0], look([5, 9, 4], [5, 0, 0]), true); assert.equal(p.n, 6); assert.equal(Math.abs(dirOf(p)[0]), 1); const q = stretch(from, [0, 0, 0], look([4, 9, 6], [0, 0, 6])); assert.equal(q.n, 7); assert.equal(Math.abs(dirOf(q)[2]), 1);
});
