import test from 'node:test';
import assert from 'node:assert/strict';
import type { PartSpec, Spin } from '../src/build.ts';
import { Build, liftNeeded, spec } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { Sim, idle } from '../src/sim.ts';
import { RAPIER } from './util.ts';

const x = face('x');
/** Rows of four petrol engines in line, side by side, with meshing gears on their noses. */
const block = (rows: number, gear = 'gear16', apart = 2, set: (row: number) => Spin = () => 'auto', extra: PartSpec[] = []) => {
  const b = new Build(), parts = Array.from({ length: rows }, (_, r) => [...[0, 2, 4, 6].map(i => spec('petrol', [i - 6, 0, r * apart - 4], x, { spin: set(r) })), spec(gear, [2, 0, r * apart - 4], x)]).flat();
  assert.equal(b.place([...parts, ...extra]).length, parts.length + extra.length); return b;
};
const run = (b: Build) => { const m = compile(b.parts), sim = new Sim(RAPIER); sim.spawn(m, [0, liftNeeded(b.parts) + 0.5, 0]); for (let i = 0; i < 360; i++) sim.step({ ...idle(), drive: 1 }); return { m, sim, speeds: sim.engines.map(e => e.speed) }; };

test('engines left on Auto pull together through meshing gears, with nothing else attached', () => {
  for (const [gear, apart] of [['gear8', 1], ['gear16', 2]] as const) for (const rows of [2, 3, 4]) {
    const { m, sim, speeds } = run(block(rows, gear, apart)); assert.ok(!m.notes.some(n => /pushes against|Jammed/.test(n.text)));
    assert.ok(Math.min(...speeds) > 31, `${rows} rows of ${gear} turn at ${speeds.map(s => s.toFixed(1))}`);
    for (let r = 1; r < rows; r++) assert.equal(sim.engines[r * 4].sign, -sim.engines[(r - 1) * 4].sign, 'neighbours turn opposite ways');
  }
});
test('Auto follows a direction set by hand, and engines set to fight are noticed on the bench', () => {
  const one = run(block(3, 'gear8', 1, r => (r === 1 ? 'cw' : 'auto'))); assert.ok(Math.min(...one.speeds) > 31); assert.equal(one.sim.engines[0].sign, -1); assert.ok(!one.m.notes.some(n => /pushes against/.test(n.text)));
  const all = block(3, 'gear8', 1, () => 'cw'), said = compile(all.parts).notes.filter(n => /pushes against another engine/.test(n.text)); assert.ok(said.length > 0);
  // Meshing gears turn opposite ways, a chain makes them turn the same way: together nothing can move.
  const stuck = new Build(), list = [...[0, 2].flatMap(z => [spec('petrol', [0, 0, z], x), spec('gear16', [2, 0, z], x), spec('axle', [2, 0, z], x, { n: 3 }), spec('gear8', [4, 0, z], x)]), spec('chain', [4, 0, 0], x, { to: [0, 0, 2] })];
  assert.equal(stuck.place(list).length, list.length); assert.ok(compile(stuck.parts).notes.some(n => /Jammed/.test(n.text)));
});
test('nothing changes for a propeller on the block, or for the machines in the Garage', () => {
  const { sim, speeds } = run(block(3, 'gear8', 1, () => 'auto', [spec('prop', [4, 0, -3], x), spec('axle', [3, 0, -3], x, { n: 1 })])); assert.ok(Math.min(...speeds) > 15 && sim.engines[4].sign === 1 && sim.engines[0].sign === -1, 'the row with the propeller pulls forwards');
  for (const e of EXAMPLES) { const b = new Build(); b.load(e.json()); assert.deepEqual(compile(b.parts).notes, [], e.name); }
});
