import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { Build, defOf, spec } from '../src/build.ts';
import type { Coupling } from '../src/couplings.ts';
import { across, couplings, fitCouplings } from '../src/couplings.ts';
import { compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { makeView } from '../src/meshes.ts';
import type { V3 } from '../src/math.ts';
import { signOf } from '../src/math.ts';

const x = face('x'), y = face('y'), z = face('z');
const made = (...parts: ReturnType<typeof spec>[]) => { const b = new Build(); b.place(parts); return b.parts; };
const count = (...parts: ReturnType<typeof spec>[]) => couplings(made(...parts)).length;

test('a shaft shows where two ends meet', () => {
  assert.equal(count(spec('v12', [0, 0, 0], x), spec('gear8', [-1, 0, 0], x), spec('gear8', [5, 0, 0], x)), 2, 'a gear on each end of an engine');
  assert.equal(count(spec('gear24', [0, 2, 0], x), spec('gear24', [1, 2, 0], x)), 1, 'two gears side by side');
  assert.equal(count(spec('petrol', [0, 0, 0], x), spec('petrol', [2, 0, 0], x)), 1, 'engine to engine');
  assert.equal(count(spec('axle', [0, 2, 0], x, { n: 3 }), spec('wheelM', [3, 2, 0], x)), 1, 'a wheel on the end of an axle');
  assert.equal(count(spec('axle', [0, 2, 0], x, { n: 3 }), spec('corner', [3, 2, 0], x)), 1, 'an axle into a corner box');
});
test('no shaft shows where nothing is joined, or where an axle can be seen', () => {
  assert.equal(count(spec('gear8', [0, 2, 0], x), spec('gear8', [0, 2, 1], x)), 0, 'gears that mesh');
  assert.equal(count(spec('gear24', [0, 4, 0], x), spec('gear24', [2, 4, 0], x)), 0, 'a stud apart');
  assert.equal(count(spec('v8', [0, 0, 0], x), spec('gear8', [0, 0, 2], z)), 0, 'beside an engine');
  assert.equal(count(spec('axle', [0, 2, 0], x, { n: 4 }), spec('gear8', [1, 2, 0], x), spec('gear8', [2, 2, 0], x)), 0, 'on one axle');
  assert.equal(count(spec('gear8', [0, 2, 0], x), spec('axle', [1, 2, 0], y, { n: 1 })), 0, 'lines that cross');
});
test('every coupling joins what turns together, in every machine of the garage, and is drawn on its line', () => {
  let seen = 0;
  for (const e of EXAMPLES) {
    const b = new Build(); b.load(e.json()); const m = compile(b.parts), list = couplings(b.parts), views = new Map(b.parts.filter(p => defOf(p).layer !== 'link').map(p => [p.uid, makeView(p)] as const));
    const had = new Map([...views].map(([u, v]) => [u, v.spinners.length])); fitCouplings(list, u => views.get(u)); let drawn = 0;
    for (const c of list) assert.equal(new Set([...c.a, ...c.b].map(s => m.shaft(s.part.uid, s.shaft))).size, 1, `${e.name}: one shaft`);
    for (const [uid, v] of views) {
      v.group.updateMatrixWorld(true);
      v.group.traverse(o => {
        const c = o.userData.joins as Coupling | undefined; if (!c) return; drawn++;
        const at = o.getWorldPosition(new Vector3()).toArray(), way = new Vector3(1, 0, 0).transformDirection(o.matrixWorld).toArray();
        at.forEach((q, i) => assert.ok(Math.abs(q - c.cell[i] - c.dir[i] / 2 - (i === 1 ? 0.5 : 0)) < 1e-6, `${e.name}: in place`)); way.forEach((q, i) => assert.ok(Math.abs(q - c.dir[i]) < 1e-6, `${e.name}: in line`));
      });
      for (const s of v.spinners.slice(had.get(uid))) { const way = new Vector3(1, 0, 0).transformDirection(s.obj.matrixWorld).toArray(); assert.equal(Math.round(signOf(way as V3)), s.sign, `${e.name}: turns the right way`); }
    }
    assert.equal(drawn, list.length, e.name); seen += drawn;
  }
  assert.ok(seen > 50, `${seen}`);
});
test('what is held apart from the rest is found', () => {
  const parts = made(spec('gear24', [0, 2, 0], x), spec('gear24', [1, 2, 0], x), spec('gear24', [2, 2, 0], x)), list = couplings(parts), last = parts[2].uid;
  assert.equal(list.length, 2); assert.equal(across(list, u => (u === last ? 1 : 0)).length, 1);
});
