import test from 'node:test';
import assert from 'node:assert/strict';
import { Build, cells, defOf, dirOf, liftNeeded, spec } from '../src/build.ts';
import { Drive, compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { KITS, kitParts, proposeKit } from '../src/kits.ts';
import type { V3 } from '../src/math.ts';
import { axisOf, norm, qrot, sub } from '../src/math.ts';
import { pick } from '../src/placement.ts';
import type { Input } from '../src/sim.ts';
import { Sim, idle } from '../src/sim.ts';
import { RAPIER } from './util.ts';

const aim = (b: Build, id: string, from: V3, to: V3, turn = 0, mirror = true) => proposeKit(b, { id, n: 1, color: 2, turn }, pick(b, { o: from, d: norm(sub(to, from)) })!, mirror);
const click = (b: Build, id: string, from: V3, to: V3, turn = 0, mirror = true) => { const r = aim(b, id, from, to, turn, mirror); assert.equal(r.why, null, `${id}: ${r.why}`); assert.equal(b.place([...r.parts, ...r.twin]).length, r.parts.length + r.twin.length); return r; };
/** Four clicks: a frame, a motor kit, and two pairs of corners. */
const car = (motor = 'kit-drive') => {
  const b = new Build();
  click(b, 'kit-frame', [0, 12, 5], [0, -0.5, 0]); click(b, motor, [0, 9, 6], [-2, 0.5, 2]);
  assert.match(click(b, 'kit-driven', [-2, 5, 12], [-2, 0, 2.5]).say!, /joins/); click(b, 'kit-steered', [1, 5, 12], [1, 0, 2.5]);
  return b;
};
const go = (b: Build, x = 0) => {
  const m = compile(b.parts), sim = new Sim(RAPIER); assert.deepEqual(m.notes, []); sim.spawn(m, [x, liftNeeded(b.parts) + 0.02, 0]);
  const run = (sec: number, i: Partial<Input> = {}, each?: () => void) => { for (let k = 0; k < sec * 120; k++) { sim.step({ ...idle(), ...i }); each?.(); } return sim.pose(m.main); };
  return { m, sim, run };
};
const heading = (q: [number, number, number, number]) => { const f = qrot(q, [1, 0, 0]); return Math.atan2(-f[2], f[0]); };

test('a car built from kits in four clicks drives, steers, reverses and stops, not far behind the First Buggy', () => {
  const trip = (b: Build) => {
    const g = go(b, -25), up = () => qrot(g.sim.pose(g.m.main).q, [0, 1, 0])[1]; g.run(4); const a = g.run(0), c = g.run(6), d = g.run(3, { drive: 1 }); let least = 1;
    const e = g.run(1.5, { drive: 1, steer: 1 }, () => { least = Math.min(least, up()); }); g.run(3, { brake: true }); const v = g.sim.bodies[g.m.main].linvel();
    const r = go(b, -25); r.run(1); const k = r.run(3, { drive: 1 }), l = r.run(1.5, { drive: 1, steer: -1 }), w = go(b); w.run(1);
    return { creep: Math.hypot(...sub(a.p, c.p)), far: d.p[0] - c.p[0], drift: Math.abs(d.p[2] - c.p[2]), left: heading(e.q) - heading(d.q), right: heading(l.q) - heading(k.q), least, stop: Math.hypot(v.x, v.z), back: w.run(2, { drive: -1 }).p[0] };
  };
  const first = new Build(); first.load(EXAMPLES[0].json()); const buggy = trip(first);
  for (const motor of ['kit-drive', 'kit-lock']) {
    const b = car(motor), t = trip(b), all = compile(b.parts); assert.equal(b.parts.filter(p => p.id === 'steer' || p.id === 'spring').length, 0, 'no ready-made hubs'); assert.equal(all.shocks.length, 4);
    assert.ok(t.creep < 0.02, `creeps ${t.creep}`); assert.ok(t.drift < t.far * 0.01, `drifts ${t.drift} in ${t.far}`); assert.ok(t.far > buggy.far * 0.7, `${t.far} against ${buggy.far}`); assert.ok(t.back < -3, `back ${t.back}`);
    assert.ok(t.left > 0.45 && Math.abs(t.left + t.right) < 0.25, `${t.left}, ${t.right} against ${buggy.left}`); assert.ok(t.least > 0.95 && t.stop < 0.3);
  }
});
test('the kit car takes a rough landing and settles again', () => {
  const { sim, run, m } = go(car()); sim.respawn([-4, 8, -30], 1); run(4, { drive: 1 }); run(3, { drive: 1, steer: 1 }); run(3, { drive: -1, steer: -1 }); assert.ok(qrot(sim.pose(m.main).q, [0, 1, 0])[1] > 0.8);
  sim.respawn([0, 1.5, 0]); const a = run(4), b = run(4); assert.ok(Math.hypot(...sub(a.p, b.p)) < 0.02);
});
test('the lockable differential lets the wheels differ until its clutch is joined', () => {
  const { m, sim } = go(car('kit-lock')), d = new Drive(m), at = m.parts.filter(p => defOf(p).wheel && p.pos[0] < 0).map(p => m.shaft(p.uid, 0)), spare = d.dof;
  assert.equal(at.length, 2); d.clutches.set(m.parts.find(p => p.id === 'clutch')!.uid, true); d.rebuild(); assert.equal(d.dof, spare - 1); const e = d.effect(m.shaft(m.parts.find(p => p.id === 'emotor')!.uid, 0)); assert.ok(Math.abs(e[at[0]]) > 1e-4 && Math.abs(e[at[0]] - e[at[1]]) < 1e-9); assert.equal(sim.toggleClutch('v').length, 1);
});
test('every kit stands on the bench, every way round, as ordinary parts with one undo and no trace in the save', () => {
  for (const k of KITS) {
    const seen = new Set<string>();
    for (let turn = 0; turn < 4; turn++) for (const mirror of [false, true]) {
      const b = new Build(); b.place([spec('beam', [-12, 0, -9], 0, { n: 2 })]); const before = b.serialize(), r = aim(b, k.id, [3, 12, 6], [3, -0.5, 5], turn, mirror); assert.equal(r.why, null, `${k.id} ${turn}: ${r.why}`); assert.equal(b.serialize(), before, 'pointing changes nothing');
      if (!mirror) seen.add(r.parts.flatMap(cells).map(String).sort().join()); b.place([...r.parts, ...r.twin]); assert.ok(b.parts.slice(1).every(p => Math.min(...cells(p).map(c => c[1])) >= 0));
      const json = b.serialize(), c = new Build(); c.load(json); assert.equal(c.serialize(), json); assert.ok(!/kit/.test(json)); b.undo(); assert.equal(b.serialize(), before);
    }
    assert.ok(seen.size >= (k.id === 'kit-frame' ? 2 : 4), `${k.id}: R shows ${seen.size} ways`); assert.ok(k.desc.length > 40 && kitParts(k).every(p => p.color >= 0));
  }
});
test('kits find their own place, and say so plainly when they cannot', () => {
  const b = new Build(); click(b, 'kit-frame', [0, 12, 5], [0, -0.5, 0]);
  for (const to of [[0, 0.5, 2], [0, 0, 1.5], [0, 0, 2.5], [0, -0.5, 0.2]] as V3[]) { const r = aim(b, 'kit-drive', [0, 9, to[2] === 1.5 ? -6 : 7], to); assert.equal(r.why, null, String(to)); assert.equal(r.parts.find(p => p.id === 'diff')!.pos[2], 0, 'in the middle'); }
  const loose = aim(b, 'kit-driven', [-2, 5, 12], [-2, 0, 2.5]); assert.equal(loose.why, null); assert.match(loose.say!, /no shaft/);
  for (const x of [-4, 4]) { const w = aim(b, 'kit-steered', [x, 5, 12], [x, 0, 2.5]).parts.find(p => p.id === 'wheelM')!; assert.equal(Math.sign(w.pos[0] - x), Math.sign(x), 'wheels go towards the ends'); assert.ok(w.pos[2] > 2); }
  click(b, 'kit-drive', [0, 9, 6], [-2, 0.5, 2]); for (const x of [-3, -2, -1]) { const r = aim(b, 'kit-driven', [x, 5, 12], [x, 0, 2.5]); assert.match(r.say!, /joins/, `near ${x}`); assert.equal(r.parts.find(p => p.id === 'wheelM')!.pos[0], -2); }
  const taken = aim(b, 'kit-drive', [0, 9, 6], [-2, 0.5, 2]); assert.ok(taken.why); assert.equal(taken.twin.length, 0);
  const one = new Build(); one.place([spec('beam', [-3, 0, 0], 0, { n: 7 })]); assert.match(aim(one, 'kit-drive', [0, 9, 1], [0, 0.5, 0]).why!, /between two rails/);
  one.clear(); one.place([spec('beam', [0, 0, 0], face('y'), { n: 1 })]); assert.equal(aim(one, 'kit-frame', [0, 9, 1], [0, 0.5, 0]).why === null, true);
});
test('a corner drive takes a motor round a bend, and a crane arm lifts and holds', () => {
  const b = new Build(); b.place([spec('emotor', [0, 0, 0], 0)]); const r = click(b, 'kit-bevel', [9, 0.2, 0.1], [1.5, 0, 0], 0, false); assert.match(r.say!, /joins/);
  const m = compile(b.parts), e = new Drive(m).effect(m.shaft(b.parts[0].uid, 0)), out = b.parts.find(p => p.id === 'axle' && axisOf(dirOf(p)) !== 0)!; assert.deepEqual(m.notes, []); assert.ok(Math.abs(Math.abs(e[m.shaft(out.uid, 0)] / e[m.shaft(b.parts[0].uid, 0)]) - 1) < 1e-9);
  const c = car(); click(c, 'kit-crane', [9, 12, 0], [5, 0.5, 0]); const g = go(c), arm = () => g.sim.joints.find(j => j.j.kind === 'turn')!.value; g.run(3); const low = arm(); g.run(1, { a: 1 }); g.run(0.5); const high = arm(); assert.ok(high > low + 0.4, `rose ${high - low}`); g.run(4); assert.ok(Math.abs(arm() - high) < 0.03, `sagged ${arm() - high}`);
  assert.ok(g.run(3, { drive: 1 }).p[0] > 5); assert.ok(qrot(g.sim.pose(g.m.main).q, [0, 1, 0])[1] > 0.95);
});
