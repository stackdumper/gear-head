import test from 'node:test';
import assert from 'node:assert/strict';
import { Build, cells, spec } from '../src/build.ts';
import { Drive, compile } from '../src/drivetrain.ts';
import { unlike } from '../src/diffs.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { driveEnds, isDriveshaft } from '../src/link.ts';
import { swapsOf } from '../src/parts.ts';
import { heavy } from './util.ts';

const SPLITS = ['tee', 'diff', 'lockdiff'], boxes = (b: Build) => b.parts.filter(p => SPLITS.includes(p.id)), shafts = (b: Build) => b.parts.filter(isDriveshaft);
/** Speed of each wheel for one turn of the first engine, both sides of an axle held alike. */
const turns = (b: Build) => { const m = compile(b.parts), D = new Drive(m), e = D.effect(m.shaft(b.parts.find(p => p.id === 'v12')!.uid, 0)), one = e[m.shaft(b.parts.find(p => p.id === 'v12')!.uid, 0)]; return b.parts.filter(p => p.id === 'wheelL').map(p => Math.abs(e[m.shaft(p.uid, 0)] / one)); };

test('a T-box, a differential and a locking one take each other\'s place, with every drive shaft still on', () => {
  const b = heavy(), before = b.serialize(), first = turns(b); assert.equal(boxes(b).length, 2); assert.ok(shafts(b).some(s => driveEnds(s, b.parts)!.some(e => swapsOf(e.part.id).length)), 'some shafts hang on the boxes themselves');
  for (const id of ['diff', 'lockdiff', 'tee', 'lockdiff', 'diff', 'tee']) {
    const was = b.serialize(), at = boxes(b).map(p => [p.uid, p.pos.join(), p.rot, p.color].join()), n = b.parts.length, list = b.parts.map(p => p.uid); assert.equal(b.exchange(boxes(b).map(p => p.uid), id), null); assert.equal(b.parts.length, n); assert.deepEqual(b.parts.map(p => p.uid), list); assert.deepEqual(boxes(b).map(p => [p.uid, p.pos.join(), p.rot, p.color].join()), at); assert.ok(boxes(b).every(p => p.id === id));
    if (id === 'lockdiff') assert.ok(boxes(b).every(p => p.channel === 'v' && p.tune === 0)); else assert.ok(boxes(b).every(p => p.tune === undefined && p.channel === 'drive'));
    const json = b.serialize(), c = new Build(); c.load(json); assert.equal(c.serialize(), json, 'loads again'); assert.equal(c.parts.length, n);
    const now = turns(b); now.forEach((w, i) => assert.ok(Math.abs(w * (id === 'tee' ? 1 : 2) / first[i] - 1) < 1e-6 && w > 0, `${id}: ${w} was ${first[i]}`)); assert.deepEqual(compile(b.parts).notes, []);
    b.undo(); assert.equal(b.serialize(), was, 'one step back'); b.redo(); assert.equal(b.serialize(), json);
  }
  assert.equal(b.serialize(), before);
});
test('only one of them, in the machine it stands in, and only for its own kind', () => {
  const b = heavy(), [a, c] = boxes(b); assert.equal(b.exchange([a.uid], 'diff'), null); assert.equal(boxes(b).find(p => p.uid === c.uid)!.id, 'tee'); assert.equal(b.parts.find(p => p.uid === a.uid)!.id, 'diff');
  const now = b.serialize(), beam = b.parts.find(p => p.id === 'beam')!.uid; assert.ok(b.exchange([beam], 'diff')); assert.ok(b.exchange([a.uid], 'gearbox')); assert.ok(b.exchange([a.uid, beam], 'tee')); assert.equal(b.serialize(), now); assert.ok(!swapsOf('gearbox').includes('diff'), 'a gearbox only for another gearbox'); assert.deepEqual(swapsOf('corner'), []);
});
test('it works in every garage machine and every way round', () => {
  for (const e of EXAMPLES) { const b = new Build(); b.load(e.json()); const n = b.parts.length; for (const p of boxes(b)) for (const id of swapsOf(p.id)) { assert.equal(b.exchange([p.uid], id), null, e.name); assert.equal(b.parts.length, n); const c = new Build(); c.load(b.serialize()); } }
  for (let rot = 0; rot < 24; rot++) { const b = new Build(); b.place([spec('lockdiff', [0, 4, 0], rot, { channel: 'x', tune: 1 })]); const u = b.parts[0].uid; b.exchange([u], 'tee'); b.exchange([u], 'lockdiff'); assert.deepEqual([b.parts[0].rot, b.parts[0].channel, b.parts[0].tune], [rot, 'v', 0]); }
});
/** Two rows of two boxes, one on each side, with a drive shaft along each row and a beam to hold it. */
const rows = () => { const b = new Build(), x = face('x'); for (const z of [3, -3]) { b.place([spec('beam', [0, 3, z], x, { n: 6 })]); for (const X of [0, 5]) b.place([spec('tee', [X, 4, z], x, { color: 2 })]); b.place([spec('driveshaft', [0, 4, z], 0, { to: [5, 0, 0] })]); } return b; };
test('a mirrored pair is swapped together in one step, and both drive shafts stay on', () => {
  const b = rows(), was = b.serialize(); assert.equal(b.parts.length, 8); const one = boxes(b)[0], over = cells(b.mirrored(one)).join(), two = b.parts.find(p => p.id === 'tee' && cells(p).join() === over)!; assert.notEqual(two.uid, one.uid);
  assert.equal(b.exchange([one.uid, two.uid], 'lockdiff'), null); assert.equal(shafts(b).length, 2); assert.deepEqual(boxes(b).map(p => p.id).sort(), ['lockdiff', 'lockdiff', 'tee', 'tee']);
  const [p, q] = b.parts.filter(p => p.id === 'lockdiff'); assert.equal(cells(b.mirrored(p)).join(), cells(q).join(), 'still each other\'s mirror image'); for (const r of [p, q]) assert.deepEqual([r.channel, r.tune, r.color], ['v', 0, 2]);
  const c = new Build(); c.load(b.serialize()); assert.equal(c.serialize(), b.serialize()); assert.equal(shafts(c).length, 2);
  assert.ok(b.undo()); assert.equal(b.serialize(), was); assert.equal(b.canUndo, true); assert.ok(b.redo()); assert.equal(b.serialize(), c.serialize());
});
test('two axles on one shaft that are geared differently are noticed, one behind the other is not', () => {
  const b = rows(), box = (X: number, z: number) => boxes(b).find(p => p.pos[0] === X && p.pos[2] === z)!.uid, a = box(0, 3), c = box(5, 3); assert.equal(unlike(compile(b.parts), a), false);
  b.exchange([a], 'diff'); assert.equal(unlike(compile(b.parts), a), true); assert.equal(unlike(compile(b.parts), box(0, -3)), false, 'the other row has nothing to do with it'); b.exchange([c], 'lockdiff'); assert.equal(unlike(compile(b.parts), a), false);
  // One in the middle that hands its drive to another through its side: that one gets half of everything, and nothing fights.
  const d = new Build(); d.place([spec('beam', [0, 3, 0], face('z'), { n: 6 }), spec('tee', [0, 4, 0], face('x')), spec('tee', [0, 4, 5], face('z')), spec('driveshaft', [0, 4, 0], 0, { to: [0, 0, 5] })]); assert.equal(d.parts.length, 4); const mid = boxes(d)[0].uid; for (const id of ['diff', 'tee', 'lockdiff']) { d.exchange([mid], id); const m = compile(d.parts); assert.equal(m.drives.length, 1); assert.equal(unlike(m, mid), false, id); d.exchange([boxes(d)[1].uid], id); }
});
