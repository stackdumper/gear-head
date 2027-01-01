import test from 'node:test';
import assert from 'node:assert/strict';
import { airFacts } from '../src/airfacts.ts';
import { balance } from '../src/balance.ts';
import { budget, feed, packsFor, pulls, together } from '../src/battery.ts';
import type { PartSpec } from '../src/build.ts';
import { Build, defOf, dirOf, mirrored, spec } from '../src/build.ts';
import { turning } from '../src/direction.ts';
import { Drive, compile, pair as tie } from '../src/drivetrain.ts';
import { face } from '../src/examples.ts';
import type { V3 } from '../src/math.ts';
import { axisOf, qrot } from '../src/math.ts';
import { PARTS, orientations } from '../src/parts.ts';
import { propose } from '../src/placement.ts';
import { figures, pull, rated, strongest } from '../src/power.ts';
import { gridOf } from '../src/supply.ts';
import { trayOf } from '../src/ui.ts';
import { HP } from '../src/units.ts';
import { car, road } from './boxcar.ts';

const x = face('x'), z = face('z'), both = (p: PartSpec) => [p, mirrored(p)], NEW = ['hubmotor', 'fastmotor', 'twinmotor'];
const packs = (n: number) => Array.from({ length: n }, (_, i) => spec('battery', [-7 + 2 * (i >> 1), 3, i % 2 ? -2 : 2], x));
const make = (...l: PartSpec[]) => { const b = new Build(); for (const p of l) { const why = b.blocked(p); assert.equal(why, null, `${p.id} ${p.pos}: ${why}`); b.place([p]); } return b; };
/** Four wheels with a motor each, the front ones on steering hubs: `inside` puts the motor between frame and hub, otherwise it sits in the wheel. */
const quad = (n = 1, inside = false) => make(spec('beam', [-6, 1, 0], x, { n: 13 }), ...both(spec('hubmotor', [-6, 1, 1], z)), ...both(spec('wheelM', [-6, 1, 2], z)), ...both(spec(inside ? 'hubmotor' : 'steer', [6, 1, 1], z)), ...both(spec(inside ? 'steer' : 'hubmotor', [6, 1, 2], z)), ...both(spec('wheelM', [6, 1, 3], z)), spec('seat', [0, 2, 0], x), ...Array.from({ length: n }, (_, i) => spec('battery', [-4 + 2 * i, 2, 0], x)));
/** A motor on each side, straight on the back wheel of a track. */
const tank = (n: number) => make(...both(spec('beam', [-6, 1, 5], x, { n: 13 })), ...both(spec('twinmotor', [-5, 1, 2], z)), spec('beam', [-3, 1, -4], z, { n: 9 }), spec('beam', [2, 1, -4], z, { n: 9 }), ...both(spec('axle', [-5, 1, 5], z, { n: 2 })), ...[-5, -2, 1, 5].flatMap(X => both(spec('wheelS', [X, 1, 6], z))), ...both(spec('track', [-5, 1, 6], z, { to: [10, 0, 0] })), spec('seat', [2, 2, 0], x), ...Array.from({ length: n }, (_, i) => spec('battery', [-2 + 2 * (i % 2), 1, (i >> 1) - 1], x)));
const bench = (b: Build) => { const m = compile(b.parts), D = new Drive(m), at = balance(b.parts), runs = turning(m, D, [1, 0, 0], at.at); return { m, runs, air: airFacts(m, D, runs, at, [1, 0, 0]) }; };
const drawn = (r: ReturnType<typeof road>) => r.sim.engines.reduce((s, e) => s + Math.max(0, e.give * e.speed), 0);

test('three new motors and a pack, in a tray where every part has a number key', () => {
  const hp = NEW.map(id => figures(id).hp); assert.ok(Math.abs(hp[0] - 25) < 3 && Math.abs(hp[1] - 250) < 10 && Math.abs(hp[2] - 550) < 15, `${hp}`); assert.equal(figures('fastmotor').rpm, 1200); assert.ok(figures('fastmotor').nm < figures('bigmotor').nm); assert.equal(figures('twinmotor').kg, 500);
  for (const c of ['power', 'electric'] as const) assert.ok(trayOf(c).length <= 9 && trayOf(c).length > 4); assert.deepEqual([figures('emotor').hp, figures('bigmotor').hp], [53, 141]);
  assert.ok(pull({ part: { id: 'fastmotor' } as never, road: true }, rated({ part: { id: 'v12' } as never, road: true }).speed) > 200, 'still helps where a V12 is done');
  for (const id of [...NEW, 'battery']) for (const rot of orientations(PARTS[id])) {
    const b = make(spec(id, [2, 5, 4], rot, id === 'battery' ? {} : { channel: 'a', tune: 1, spin: 'cw' })), was = b.serialize(), c = new Build(); c.load(was); assert.equal(c.serialize(), was); assert.equal(b.place([b.mirrored(b.parts[0])]).length, 1, `${id} ${rot} mirrored`); b.undo(); assert.equal(b.serialize(), was); b.redo(); assert.equal(b.parts.length, 2);
  }
  const b = make(spec('bigmotor', [0, 2, 0], x, { channel: 'b', spin: 'ccw', tune: 1 })), was = b.serialize(); assert.equal(b.exchange([b.parts[0].uid], 'fastmotor'), null); assert.deepEqual([b.parts[0].id, b.parts[0].channel, b.parts[0].spin, b.parts[0].tune], ['fastmotor', 'b', 'ccw', 1]); b.undo(); assert.equal(b.serialize(), was); assert.ok(b.exchange([b.parts[0].uid], 'twinmotor'));
});
test('without a pack nothing moves and the bench says what to add; one pack anywhere is enough to go', () => {
  const dry = quad(0), m = compile(dry.parts); assert.match(m.notes.map(n => n.text).join(), /no power.*Battery pack.*Electric tab/); assert.equal(m.notes.length, 1); assert.equal(bench(dry).air.top, null);
  const r = road(dry); r.run(3, { drive: 1 }); assert.ok(r.speed() < 0.1); const s = road(quad(1)); s.run(3, { drive: 1 }); assert.ok(s.speed() > 10, `${s.speed()}`); assert.deepEqual(s.m.notes, []);
  const old = make(spec('beam', [0, 0, 0], x, { n: 3 }), spec('emotor', [0, 1, 0], x)); assert.equal(gridOf(compile(old.parts)), null, 'the old motors need nothing'); old.place([spec('battery', [0, 2, 0], x)]); assert.match(compile(old.parts).notes.map(n => n.text).join(), /their own small battery/);
});
test('short of power every motor gets the same part of it, and pulling away takes hardly any', () => {
  const b = car(['fastmotor', 'fastmotor'], [], { more: packs(1) }), m = compile(b.parts), e = b.parts.filter(p => defOf(p).engine).map((part, i) => ({ part, road: i === 0 })), gives = PARTS.battery.supply!;
  const at = [60, 15], free = e.map((q, i) => pull(q, at[i])), got = pulls(m, e, at); assert.ok(Math.abs(got[0] / free[0] - got[1] / free[1]) < 1e-9 && got[0] < free[0]); assert.ok(Math.abs(got[0] * at[0] + got[1] * at[1] - gives) < 1e-6);
  assert.deepEqual(pulls(m, e, [5, 5]), e.map(q => pull(q, 5))); assert.deepEqual(feed(m, e, [5, 5]), [null, null]);
  const full = e.map(q => ({ ...q, road: true })); assert.ok(Math.abs(together(m, full) - gives) < 1e-6); const w = budget(m, full)!; assert.deepEqual([w.motors, w.packs, packsFor(w.wants)], [2, 1, 4]); assert.ok(Math.abs(w.wants - 2 * strongest(full[0])) < 1e-6);
  let most = 0, last = 0, shake = 0; const r = road(b); r.run(1); r.run(12, { drive: 1 }, () => { const p = drawn(r); if (r.t > 3) most = Math.max(most, p); if (r.t > 6) { shake = Math.max(shake, Math.abs(p - last)); } last = p; }); assert.ok(most < gives * 1.03 && most > gives * 0.97, `${most * HP} of ${gives * HP} hp`); assert.ok(shake < gives * 0.02, `it does not flutter: ${shake * HP}`);
});
test('the top speed the bench names is what it then does, held back by its packs or not', () => {
  for (const [name, b, by] of [['one pack', car(['fastmotor'], [], { more: packs(1) }), 'packs'], ['two packs', car(['fastmotor'], [], { more: packs(2) }), 'air'], ['twin', car(['twinmotor'], [], { more: packs(1) }), 'revs'], ['two motors', car(['fastmotor', 'fastmotor'], [], { more: packs(2) }), 'packs'], ['a motor in each wheel', quad(1), null]] as const) {
    const { top } = bench(b).air, r = road(b); r.settle(45, { drive: 1 }); assert.ok(Math.abs(top!.speed / r.speed() - 1) < 0.05, `${name}: ${top!.speed} expected, ${r.speed()} driven`); if (by) assert.equal(top!.by, by, name); assert.deepEqual(r.broke, [], name);
  }
});
test('a click puts a Hub motor on a beam or a hub with its shaft outwards, and the wheel straight on it', () => {
  const b = make(spec('beam', [0, 1, 0], x, { n: 5 }), spec('steer', [4, 1, 1], z)), hit = (id: string, cell: V3, normal: V3) => ({ t: 0, point: cell, part: b.parts.find(p => p.id === id)!, cell, normal, rim: false }), tool = (id: string) => ({ id, n: 1, color: 0, turn: 0 });
  for (const s of [1, -1]) { const p = propose(b, tool('hubmotor'), hit('beam', [0, 1, 0], [0, 0, s])); assert.equal(p.why, null); assert.equal(axisOf(dirOf(p.part)), 2); assert.deepEqual(p.part.pos, [0, 1, s]); }
  const p = propose(b, tool('hubmotor'), hit('steer', [4, 1, 1], [0, 0, 1])); assert.equal(p.why, null); b.place([p.part]); const w = propose(b, tool('wheelM'), hit('hubmotor', [4, 1, 2], [0, 0, 1])); assert.equal(w.why, null); b.place([w.part]);
  const m = compile(b.parts), motor = b.parts.find(q => q.id === 'hubmotor')!, wheel = b.parts.find(q => q.id === 'wheelM')!; assert.equal(m.shaft(motor.uid, 0), m.shaft(wheel.uid, 0)); assert.equal(m.hubOf.get(wheel.uid)!.id, 'steer'); assert.equal(m.hubOf.get(motor.uid)!.id, 'steer');
  b.place([spec('battery', [0, 2, 0], x)]); assert.deepEqual(compile(b.parts).notes, []); b.place([spec('beam', [3, 1, 1], z, { n: 2 })]); assert.match(compile(b.parts).notes.map(n => n.text).join(), /touches more than its hub/);
});
test('it drives steered wheels, on either side of the hub, and wheels on an arm with a spring', () => {
  for (const inside of [false, true]) { const r = road(quad(1, inside)); r.run(1); r.run(2, { drive: 0.5 }); r.run(1.5, { drive: 0.4, steer: 1 }); const f = qrot(r.sim.pose(r.m.main).q, [1, 0, 0]); assert.ok(f[2] < -0.3, `${inside}: heads ${f}`); assert.deepEqual(r.broke, []); assert.equal(r.sim.wheels.filter(w => w.steerSign).length, 2); }
  const arm = (X: number): PartSpec[] => [...both(spec('hinge', [X, 3, 1], z)), ...both(spec('beam', [X, 3, 2], z, { n: 3 })), ...both(spec('hubmotor', [X, 3, 5], z)), ...both(spec('wheelM', [X, 3, 6], z)), ...both(spec('shock', [X, 6, 1], z, { to: [0, -3, 2], tune: 4 }))];
  const b = make(spec('beam', [-6, 3, 0], x, { n: 13 }), ...[-6, 6].flatMap(X => [spec('beam', [X, 4, 0], face('y'), { n: 3 }), ...both(spec('beam', [X, 6, 1], z, { n: 1 })), ...arm(X)]), spec('battery', [0, 4, 0], x)), r = road(b); assert.deepEqual(r.m.notes, []); r.run(1.5); r.run(4, { drive: 1 }); assert.ok(r.speed() > 12, `${r.speed()}`); assert.equal(r.sim.wheels.filter(w => w.arm).length, 4);
});
test('one motor for each track: A and D turn it on the spot, both ways', () => {
  const b = tank(4), r = road(b); assert.deepEqual(r.m.notes, []); r.run(1); const yaw = () => { const f = qrot(r.sim.pose(r.m.main).q, [1, 0, 0]); return Math.atan2(f[2], f[0]); }; r.run(0.6, { steer: 1 }); const left = yaw(); assert.ok(left < -0.15, `${left}`); r.run(1); const now = yaw(); r.run(0.6, { steer: -1 }); assert.ok(yaw() > now + 0.15); assert.deepEqual(r.broke, []);
  const s = road(tank(4)); s.run(1); s.run(3, { drive: 1 }); assert.ok(s.sim.bodies[s.m.main].linvel().x > 12); const t = road(tank(4)); t.run(1); t.run(2, { drive: -1 }); assert.ok(t.sim.bodies[t.m.main].linvel().x < -5);
});
test('a pack that breaks off takes its power along', () => {
  const b = car(['fastmotor'], [], { more: packs(2) }), all = compile(b.parts), lost = b.parts.find(p => p.id === 'battery')!, cuts = new Set(b.parts.filter(p => p !== lost).map(p => tie(p.uid, lost.uid))), less = compile(b.parts, cuts), e = b.parts.filter(p => defOf(p).engine).map(part => ({ part, road: true })), gives = PARTS.battery.supply!;
  assert.equal(budget(all, e, e[0].part)!.gives, 2 * gives); assert.equal(budget(less, e, e[0].part)!.gives, gives);
  const r = road(b); r.run(1); r.run(14, { drive: 1 }); assert.ok(drawn(r) > gives * 1.3); r.sim.reform(less); r.sim.step({ ...{ drive: 1, steer: 0, a: 0, b: 0, c: 0, brake: false } }); r.run(1, { drive: 1 }); assert.ok(drawn(r) < gives * 1.03, `${drawn(r) * HP}`);
  const none = compile(b.parts, new Set(b.parts.flatMap(p => b.parts.filter(q => q.id === 'battery').map(q => tie(p.uid, q.uid))))); r.sim.reform(none); r.run(0.5, { drive: 1 }); assert.equal(drawn(r), 0);
});
