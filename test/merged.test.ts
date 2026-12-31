import test from 'node:test';
import assert from 'node:assert/strict';
import { Build, dirOf, liftNeeded, spec } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import type { V3 } from '../src/math.ts';
import { norm, sub } from '../src/math.ts';
import { pick, propose } from '../src/placement.ts';
import { Sim, idle } from '../src/sim.ts';
import { RAPIER } from './util.ts';

test('a chain-driven machine can carry something on a magnet', () => {
  const b = new Build(); b.load(EXAMPLES.find(e => e.name === 'First Motorbike')!.json());
  const at: V3 = [-5, 1, 2]; b.place([spec('magnet', at, face('-x'))]); assert.equal(b.parts.at(-1)!.id, 'magnet');
  const c = new Build(); c.load(b.serialize()); const m = compile(c.parts); assert.deepEqual(m.notes, []);
  const sim = new Sim(RAPIER); sim.spawn(m, [0, liftNeeded(c.parts) + 0.02, 0]);
  const run = (sec: number, drive: number) => { for (let i = 0; i < sec * 120; i++) sim.step({ ...idle(), drive }); };
  run(1, 0); const i = sim.props.findIndex(p => p.def.kind === 'cargo' && p.def.mass! < 2), p = sim.pose(m.main).p;
  sim.moveProp(i, [p[0] - 7, p[1] + 1.5, p[2] + 2]); sim.step(idle()); assert.equal(sim.grip.toggle(), 'held');
  run(2, 1); assert.equal(sim.grip.holds.length, 1); const q = sim.pose(m.main).p, k = sim.props[i].body!.translation();
  assert.ok(q[0] > p[0] + 3, `drove ${q[0] - p[0]}`); assert.ok(Math.hypot(k.x - q[0], k.z - q[2]) < 10, 'cargo came along');
});
test('a magnet clicked onto a side faces away from it', () => {
  const b = new Build(); b.place([spec('beam', [0, 2, 0], face('x'), { n: 1 })]);
  const o: V3 = [0, 2, 9], h = pick(b, { o, d: norm(sub([0, 2, 0.5], o)) })!, r = propose(b, { id: 'magnet', n: 1, color: 0, turn: 0 }, h);
  assert.equal(r.why, null); assert.deepEqual(r.part.pos, [0, 2, 1]); assert.deepEqual(dirOf(r.part), [0, 0, 1]);
});
