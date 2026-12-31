import test from 'node:test';
import assert from 'node:assert/strict';
import { Build, dirOf } from '../src/build.ts';
import { propose } from '../src/placement.ts';
import { Bumps } from '../src/bumps.ts';
import { H, idle } from '../src/sim.ts';
import { setDown, stuckOn, whyStill } from '../src/rescue.ts';
import type { Records } from '../src/records.ts';
import { KEPT, STEP, Tracker, board, enter, ghostAt, sameWay, verdict } from '../src/records.ts';
import { JOBS, groundAt } from '../src/world.ts';
import { start } from './util.ts';

test('lap times belong to machines and say how they compare', () => {
  const all: Records = {}; assert.match(verdict(all, 'A', 80), /change a gear/); assert.ok(enter(all, 'A', 80, []));
  assert.equal(verdict(all, 'A', 70), '10.0 s faster than before'); assert.match(verdict(all, 'A', 90), /Best with A: 1:20\.0/); assert.equal(verdict(all, 'B', 70.5), '9.5 s faster than A'); assert.equal(verdict(all, 'B', 85), '5.0 s behind A');
  assert.ok(!enter(all, 'A', 90, []) && all.A.time === 80); assert.ok(enter(all, 'A', 42.2, [])); assert.deepEqual(board(all)[0], { name: 'A', time: 42.2, mine: true }); assert.equal(board({}).length, 3);
  for (let i = 0; i < 30; i++) enter(all, `m${i}`, 100 + i, []); assert.ok(Object.keys(all).length <= KEPT && all.A && all.m29, 'the newest and the fastest stay');
});
test('the ghost drives the lap it was given, then leaves', () => {
  const t = new Tracker(); for (let s = 0; s <= 20; s += 1 / 60) t.add(s, [s * 5, groundAt(s * 5, 60) + 2, 60]);
  const b = { time: 20, path: t.path }; assert.ok(t.path.length / 3 <= 20 / STEP + 2);
  const g = ghostAt(b, 10.1)!; assert.ok(Math.abs(g.p[0] - 50.5) < 0.3 && Math.abs(g.p[1] - 2) < 0.2 && Math.abs(g.yaw) < 0.05); assert.equal(ghostAt(b, 20.5), null); assert.ok(sameWay(b, 1, 0) && !sameWay(b, -1, 0));
});
test('knocks are heard when things hit, and driving about is quiet', () => {
  const s = start('First Buggy'), ear = new Bumps(), heard = (sec: number, i = {}) => { const out: string[] = []; for (let k = 0; k < sec * 60; k++) { s.run(H * 2, i); out.push(...ear.update(H * 2, s.sim).map(b => b.kind)); } return out; };
  heard(1); assert.deepEqual(heard(2), []); assert.ok(heard(3, { drive: 1 }).length <= 1);
  const tower = s.sim.props.filter(p => p.def.kind === 'crate'), b = tower[0].body!, before = b.translation(); b.setTranslation({ x: before.x, y: before.y + 2.5, z: before.z + 2.9 }, true); assert.ok(heard(3).includes('wood'), 'a dropped crate knocks');
  const pin = s.sim.props.find(p => p.def.kind === 'pin')!.body!; pin.applyImpulse({ x: 6 * pin.mass(), y: 0, z: 0 }, true); assert.ok(heard(2).includes('pin'));
  s.sim.respawn([40, groundAt(40, 60) + 6, 60]); ear.reset(); assert.ok(heard(3).includes('frame'), 'landing thumps');
});
test('one press of R turns any engine a quarter turn, and no press does nothing', () => {
  for (const id of ['emotor', 'petrol', 'v8', 'steam']) {
    const at = (turn: number) => propose(new Build(), { id, n: 1, color: 0, turn }, { cell: [0, -1, 0], normal: [0, 1, 0], part: null, point: [0, -0.5, 0], rim: false, t: 1 }).part;
    assert.deepEqual([0, 1, 2, 3].map(t => dirOf(at(t)).map(x => x + 0)), [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1]], id); assert.ok(Math.abs(dirOf(at(4))[1]) === 1);
  }
});
test('cargo caught underneath is noticed, and the machine is set down beside it', () => {
  const s = start('First Buggy'), j = JOBS[0], x = 40, z = 60; s.sim.respawn([x, groundAt(x, z) + 2.4, z]); s.sim.moveProp(j.prop, [x, groundAt(x, z) + j.size[1], z]); s.run(0.5, { brake: true });
  assert.equal(stuckOn(s.sim), j.item); assert.match(whyStill(s.m, s.sim), /caught underneath/);
  const to = setDown(s.main().p, 0, 5, false, s.sim), at = s.sim.props[j.prop].body!.translation(); assert.ok(Math.hypot(to.x - at.x, to.z - at.z) > 5);
  s.sim.respawn([to.x, groundAt(to.x, to.z) + 2, to.z], to.yaw); s.run(1); assert.equal(stuckOn(s.sim), null); const a = s.main().p; s.run(4, { drive: 1 }); assert.ok(Math.hypot(s.main().p[0] - a[0], s.main().p[2] - a[2]) > 8);
});
test('balloons turn for home at the edge of the meadow as well', () => {
  for (const name of ['Little Airship', 'Delivery Airship']) {
    const s = start(name); let far = 0; s.run(4, { a: 1 });
    for (let t = 0; t < 70; t += H) { const { p } = s.main(); s.sim.step(s.sim.homeward({ ...idle(), drive: 1, a: p[1] < 24 ? 1 : 0 })); far = Math.max(far, Math.hypot(p[0], p[2])); }
    assert.ok(far > 90 && far < 145, `${name} went ${far}`);
  }
});
