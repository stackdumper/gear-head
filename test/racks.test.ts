import test from 'node:test';
import assert from 'node:assert/strict';
import { Build } from '../src/build.ts';
import { Drive, compile } from '../src/drivetrain.ts';
import { gearFacts } from '../src/gearcard.ts';
import type { V3 } from '../src/math.ts';
import { propose } from '../src/placement.ts';
import { isRack, onRack, rackSay, teethSide } from '../src/racks.ts';
import { BUGGY, at, lift, load, made, out, table, turned } from './gearbench.ts';

const near = (a: number, b: number, e = 1e-9, why = '') => assert.ok(Math.abs(a - b) <= e, `${why} ${a} should be ${b}`);
const slid = (o: ReturnType<typeof out>) => o.sim.joints.find(j => j.j.part.id === 'guide')!.value;

test('a gear drives a rack its own rim along for every turn, and it stops where its teeth end', () => {
  const o = out(table()), k = o.m.racks[0], n = k.node; assert.deepEqual(o.m.notes, []); near(Math.abs(k.c), 0.5); assert.deepEqual([...o.m.travel.values()], [[-3, 3]]); o.run(0.5); near(slid(o), 0, 0.01);
  o.run(0.12, { a: 1 }, () => near(slid(o) - o.sim.angle[n] * k.c, 0, 0.02)); assert.ok(Math.abs(slid(o)) > 0.2); o.run(1.5, { a: 1 }); const end = slid(o); near(Math.abs(end), 3, 0.02); o.run(2); near(slid(o), end, 0.02); o.run(2, { a: -1 }); near(slid(o), -end, 0.02); assert.deepEqual(o.broke, []); o.sim.free();
});
test('a bigger gear moves it further and pushes less, with the same push both ways', () => {
  const push = (g: number) => { const y = 2.5 + g / 16, o = out(table(7, [at(`gear${g}`, 0, y, 0, 'z'), at('axle', 0, y, 0, 'z', { n: 2 }), at('beam', 0, 4, 1, 'y', { n: 3 }), at('emotor', 0, y, 2, 'z', { channel: 'a' })])), n = o.m.racks[0].node; o.run(3, { a: 1 }); const f = o.sim.racks.list[0].force, turns = o.sim.drive!.speeds()[n]; near(turns, 0, 0.05); o.sim.free(); return Math.abs(f); };
  const a = push(8), b = push(24); assert.ok(a > 300); near(a / b, 3, 0.15);
});
test('racks end to end are one long rack, and a gear runs from one onto the next', () => {
  const b = table(); b.place([{ ...at('rack', 4, 2, 0), rot: turned([1, 0, 0], [0, 1, 0]), n: 3 }]); const o = out(b); assert.deepEqual([...o.m.travel.values()], [[-6, 3]]); assert.equal(o.m.racks.length, 1); let far = 0; o.run(4, { a: 1 }, () => { far = Math.min(far, slid(o)); }); o.run(4, { a: -1 }, () => { far = Math.min(far, slid(o)); }); near(far, -6, 0.03); assert.deepEqual(o.broke, []); o.sim.free();
});
test('pushing the rack turns the gear', () => {
  const o = out(table(7, [at('gear8', 0, 3, 0, 'z'), at('axle', 0, 3, 0, 'z', { n: 2 })])), k = o.m.racks[0]; o.run(0.5); const q = o.sim.bodies[k.b], v = q.linvel(); q.setLinvel({ x: v.x + 4, y: v.y, z: v.z }, true); o.run(0.1); assert.ok(slid(o) > 0.2); near(o.sim.angle[k.node] * k.c, slid(o), 0.03); o.sim.free();
});
test('a worm lifts a heavy load on an upright rack and holds it anywhere; a small motor alone does not, and the bench knows', () => {
  const worm = [at('gear8', 3, 8, 2, 'z'), at('axle', 3, 8, 2, 'z', { n: 1 }), at('screw', 3, 7, 2, 'x'), at('emotor', 2, 7, 2, '-x', { channel: 'a' }), at('beam', 2, 8, 2, 'x', { n: 1 })], o = out(lift(8, 4, worm)), at0 = o.sim.pose(o.m.racks[0].b).p[1];
  o.run(1.5, { a: -1 }); const up = slid(o); assert.ok(up > 3, `${up}`); o.run(1); const held = slid(o); o.run(6); near(slid(o), held, 0.005); assert.ok(o.sim.pose(o.m.racks[0].b).p[1] > at0 + 3); assert.deepEqual(o.broke, []); o.sim.free();
  const weak = out(lift(8, 4, [at('emotor', 3, 8, 2, 'z', { channel: 'a' })])); weak.run(2, { a: 1 }); assert.ok(slid(weak) < -0.9); weak.run(2, { a: -1 }); assert.ok(slid(weak) < 0); weak.sim.free();
  const m = (b: Build) => { const c = compile(b.parts); return gearFacts(c, new Drive(c), c.parts.find(isRack)!)!; }; assert.match(m(lift(8, 4, worm)).says, /worm holds it/i); assert.match(m(lift(8, 4)).says, /pushing the rack turns it/);
});
test('a load that sinks on a rack spins up its gear and makes no energy, not even when it lands', () => {
  for (const n of [4, 12]) { const o = out(lift(8, n, [at('gear40', 3, 8, 2, 'z')]), { step: 'off' as never }); let was = o.energy(), up = 0, fast = 0; const first = was; o.run(3, {}, () => { const e = o.energy(); up = Math.max(up, e - was); was = e; fast = Math.max(fast, Math.abs(o.sim.drive!.speeds()[o.m.racks[0].node])); }); assert.ok(fast > 3, `${fast}`); assert.ok(up < 0.5, `${n}: ${up}`); assert.ok(was < first); near(slid(o), -1, 0.05); o.sim.free(); }
});
test('the push on the gear and the push on the rack cancel out: a machine does not shove itself along', () => {
  const o = out(table()), P = () => o.sim.bodies.reduce((s, q) => s + q.mass() * q.linvel().x, 0); for (const q of o.sim.bodies) q.setTranslation({ x: q.translation().x, y: q.translation().y + 60, z: q.translation().z }, true);
  o.run(0.05); const was = P(); let most = 0, own = 0; o.run(0.45, { a: 1 }, () => { most = Math.max(most, Math.abs(P() - was)); own = Math.max(own, Math.abs(o.sim.bodies[o.m.racks[0].b].linvel().x * 3.5)); }); assert.ok(own > 5, `${own}`); assert.ok(most < own * 0.03, `${most} of ${own}`); o.sim.free();
});
test('a rack that is blocked too hard loses its teeth, and is free after that', () => {
  const o = out(table()), bond = o.strain.bonds.find(b => b.kind === 'teeth' && [b.a, b.b].includes(o.m.racks[0].rack.uid))!; assert.ok(bond); o.run(0.5); bond.hurt = 99; o.run(0.1); assert.equal(o.broke.length, 1); assert.match(o.broke[0].what, /teeth/i); assert.equal(o.sim.m!.racks.length, 0); o.run(1, { a: 1 }); near(slid(o), 0, 0.1); assert.equal(o.sim.m!.travel.size, 1); o.sim.free();
});
test('the bench says what is missing: a guide, a rack, room to slide, or a quarter turn', () => {
  const notes = (b: Build) => compile(b.parts).notes.map(n => n.text).join(' | '), lay = (x: V3, y: V3) => turned(x, y);
  assert.match(notes(made(at('guide', 0, 3, 0, 'y'), at('beam', 0, 4, 0, 'x', { n: 3 }))), /holds no rack yet/); assert.match(notes(made({ ...at('guide', 0, 3, 0), rot: lay([0, 1, 0], [1, 0, 0]) }, { ...at('rack', -1, 4, 0), rot: lay([1, 0, 0], [0, 1, 0]), n: 3 })) + notes(made({ ...at('guide', 0, 3, 0), rot: lay([0, 1, 0], [0, 0, 1]) }, { ...at('rack', 0, 4, -1), rot: lay([0, 0, 1], [0, 1, 0]), n: 3 })), /Turn it a quarter/);
  const fast = table(); fast.place([at('beam', 4, 1, 0, 'y', { n: 2 })]); assert.match(notes(fast), /fast to the same piece/); const loose = table(); loose.remove([loose.parts.find(p => p.id === 'guide')!.uid]); assert.match(notes(loose), /Put a Rack guide between/); assert.match(notes(table(1)), /too short/);
});
test('what is beside a rack does not hold it, what is on its ends and back does', () => {
  const b = table(); b.place([at('beam', -3, 2, -1, 'x', { n: 3 })]); assert.equal(compile(b.parts).bodies.length, 3); b.place([at('beam', 4, 2, 0, 'x', { n: 1 })]); const m = compile(b.parts), r = m.parts.find(isRack)!; assert.equal(m.bodyOf.get(m.parts.at(-1)!.uid), m.bodyOf.get(r.uid));
});
test('a click puts a gear on the teeth, a rack on a guide or a gear, and makes a rack longer; other gears are told why not', () => {
  const b = table(7, []), rack = b.parts.find(isRack)!, click = (id: string, on: number, cell: V3, normal: V3, n = 1, point = cell) => propose(b, { id, n, color: 0, turn: 0 }, { t: 1, point, part: b.parts[on], cell, normal, rim: false }), i = b.parts.indexOf(rack);
  for (const id of ['gear8', 'gear24', 'gear40']) { const r = click(id, i, [1, 2, 0], [0, 1, 0]); assert.equal(r.why, null, r.why!); assert.ok(onRack(r.part, rack)); assert.match(rackSay(b, r.part)!, /On the rack: one turn/); } for (const id of ['gear16', 'gear32', 'gear48']) assert.match(click(id, i, [1, 2, 0], [0, 1, 0]).why!, /takes 8T, 24T and 40T/);
  const more = click('rack', i, [3, 2, 0], [1, 0, 0], 3); assert.equal(more.why, null); assert.deepEqual(teethSide(more.part), [0, 1, 0]); b.place([more.part]); assert.equal(compile(b.parts).racks.length, 0); b.remove([b.parts.at(-1)!.uid, rack.uid]);
  const g = b.parts.findIndex(p => p.id === 'guide'), r = click('rack', g, [0, 1, 0], [0, 1, 0], 5); assert.equal(r.why, null); b.place([r.part]); assert.match(rackSay(b, r.part)!, /slides on its guide/); b.place([at('gear8', 0, 3, 0, 'z')]); assert.ok(onRack(b.parts.at(-1)!, b.parts.at(-2)!));
});
test('the rack buggy turns both wheels with A and D, comes back by itself, drives straight, and is the same after a save', () => {
  const b = load(BUGGY), again = new Build(); again.load(b.serialize()); assert.equal(again.serialize(), b.serialize()); const o = out(b), wheels = () => o.sim.joints.filter(j => j.j.kind === 'hinge').map(j => (j.value * 180) / Math.PI); assert.deepEqual(o.m.notes, []); o.run(1); o.run(0.8, { steer: 1 }); const [p, q] = wheels(); assert.ok(p > 22 && q > 22 && p < 40, `${p} ${q}`); o.run(1); for (const w of wheels()) near(w, 0, 0.5);
  o.run(2.5, { drive: 1 }); near(o.yaw(), 0, 2); o.run(1.5, { drive: 0.4, steer: 1 }); assert.ok(o.yaw() > 20, `${o.yaw()}`); o.run(1); const left = o.yaw(); o.run(1.5, { drive: 0.4, steer: -1 }); assert.ok(o.yaw() < left - 10); assert.deepEqual(o.broke, []); o.sim.free();
  const m = compile(b.parts), f = gearFacts(m, new Drive(m), m.parts.find(p => p.id === 'helm')!)!; assert.ok(f.lines.some(l => l[0] === 'Swings the wheels'), JSON.stringify(f)); const s = f.lines.find(l => l[0] === 'Swings the wheels')![1]; near(+s.match(/\d+/)![0], (p + q) / 2, 7);
});
test('mirrored, a rack still runs on its gear', () => { const b = table(), c = new Build(); c.place(b.parts.map(p => b.mirrored(p))); const m = compile(c.parts); assert.equal(m.racks.length, 1); assert.deepEqual([...m.travel.values()], [[-3, 3]]); });
