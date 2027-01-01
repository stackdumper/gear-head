import test from 'node:test';
import assert from 'node:assert/strict';
import type { Part, PartSpec } from '../src/build.ts';
import { Build, defOf, liftNeeded, mirrored, moved, spec } from '../src/build.ts';
import { instructions } from '../src/booklet.ts';
import { compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { FIXED, linkSide, pinAxis, proposeLink } from '../src/link.ts';
import type { V3 } from '../src/math.ts';
import { add, len, norm, qrot, sub } from '../src/math.ts';
import { pick } from '../src/placement.ts';
import { H, Sim, idle } from '../src/sim.ts';
import type { Broken } from '../src/strain.ts';
import { Strain } from '../src/strain.ts';
import type { Step } from '../src/toughness.ts';
import { toughen } from '../src/toughness.ts';
import { RAPIER } from './util.ts';

const x = face('x'), y = face('y'), z = face('z');
const link = (pos: V3, to: V3, tune = FIXED) => spec('link', pos, 0, { to, tune }), beam = (pos: V3, rot: number, n: number) => spec('beam', pos, rot, { n });
const made = (...list: (PartSpec | PartSpec[])[]) => { const b = new Build(); for (const p of list.flat()) { assert.equal(b.blocked(p), null, `${p.id} at ${p.pos}`); b.place([p]); } return b; };
const bodies = (b: Build) => compile(b.parts).bodies.length, texts = (b: Build) => compile(b.parts).notes.map(n => n.text).join(' / '), links = (b: Build) => b.parts.filter(p => p.id === 'link');
const wagon = () => [beam([-6, 1, -2], x, 13), beam([-6, 1, 2], x, 13), beam([-3, 1, -1], z, 3), beam([3, 1, -1], z, 3), ...[-5, 5].flatMap(X => [spec('axle', [X, 1, -4], z, { n: 9 }), spec('wheelL', [X, 1, -5], z), spec('wheelL', [X, 1, 5], z)])];
/** A mast with a loaded beam `far` studs away from it, which only these links hold. */
const crane = (far: number, load: number, ...l: PartSpec[]) => made(wagon(), beam([-5, 2, 2], y, 9), beam([far - 5, 8, 2], x, 3), Array.from({ length: load }, (_, i) => spec('ballast', [far - 5 + (i % 3), 9 + Math.floor(i / 3), 2], x)), l);
function out(b: Build, { drop = 0, breaks = true, step = 'realistic' as Step } = {}) {
  const sim = new Sim(RAPIER); sim.world.createCollider(RAPIER.ColliderDesc.cuboid(6000, 1, 6000).setTranslation(0, 299, 0).setCollisionGroups((1 << 16) | 0xffff)); sim.world.step(); sim.spawn(compile(b.parts), [0, 300 + liftNeeded(b.parts) + 0.02 + drop, 0]);
  const s = new Strain(sim, b.parts), broke: Broken[] = []; toughen(s, step); s.breaks &&= breaks;
  const bar = () => Math.max(0, ...s.bonds.filter(q => q.kind === 'link').map(q => q.load)), at = (p: Part) => { const o = sim.pose(sim.m!.bodyOf.get(p.uid)!); return add(o.p, qrot(o.q, p.pos)); };
  return { sim, s, broke, bar, at, run(sec: number, until = false) { for (let k = 0; k < sec / H; k++) { sim.step(idle()); const r = s.after(); if (r) { broke.push(r); if (until) return; } } } };
}

test('one fixed link makes one piece of two at any angle, where other links let it swing', () => {
  for (const to of [[4, 0, 0], [0, 3, 4], [3, 4, 2], [-3, 2, -5], [2, 0, 3]] as V3[]) {
    const two = (tune: number) => made(beam([0, 2, 0], x, 1), beam(add([0, 2, 0], to), y, 2), link([0, 2, 0], to, tune));
    assert.equal(bodies(two(FIXED)), 1, `${to}`); assert.equal(texts(two(FIXED)), '', `${to}`); for (const t of [0, 1]) assert.equal(bodies(two(t)), 2);
    const m = compile(two(FIXED).parts); assert.equal(m.fixed.length, 1); assert.equal(m.links.length, 0);
  }
});
test('it holds still while driving, and weighs what a link weighs', () => {
  const b = crane(5, 1, link([-5, 8, 2], [5, 0, 0])), o = out(b, { breaks: false }), [p, q] = [b.parts.find(p => p.id === 'wheelL')!, b.parts.find(p => p.id === 'ballast')!]; o.run(2);
  assert.ok(Math.abs(len(sub(o.at(p), o.at(q))) - len(sub(p.pos, q.pos))) < 1e-3); const mass = (n: Build) => { const s = out(n), k = s.sim.bodies.reduce((t, c) => t + c.mass(), 0); s.sim.free(); return k; };
  assert.ok(Math.abs(mass(b) - mass(crane(5, 1, link([-5, 8, 2], [5, 0, 0], 0)))) < 1e-3); o.sim.free();
});
test('mirrored, turned, copied, undone, saved and switched there and back', () => {
  const bar = link([0, 2, 1], [3, 4, 2]), b = made(beam([0, 2, 1], x, 1), beam([3, 6, 3], y, 2), bar), two = [mirrored(bar), moved(bar, { q: 1, t: [2, 0, 1] }), moved(bar, { q: 7, t: [0, 9, 0] })]; for (const p of two) assert.equal(p.tune, FIXED);
  for (const f of [(p: PartSpec) => mirrored(p), (p: PartSpec) => moved(p, { q: 1, t: [2, 0, 1] }), (p: PartSpec) => moved(p, { q: 3, t: [0, 0, 0] })]) assert.equal(bodies(made(b.parts.map(({ uid: _, ...p }) => f(p)))), 1);
  const c = new Build(); c.load(b.serialize()); assert.equal(c.serialize(), b.serialize()); assert.equal(bodies(c), 1);
  const uid = links(b)[0].uid, was = b.serialize(); b.edit(uid, { tune: 0 }); assert.equal(bodies(b), 2); b.edit(uid, { tune: FIXED }); assert.equal(b.serialize(), was); b.undo(); assert.equal(bodies(b), 2); b.undo(); assert.equal(bodies(b), 1); b.redo(); assert.equal(bodies(b), 2);
  const on = spec('link', [0, 2, 1], 0, { to: [0, 3, 4] }); assert.equal(on.tune, 0, 'Automatic stays the default'); assert.equal(pinAxis({ ...on, tune: FIXED }), pinAxis(on)); assert.equal(linkSide({ ...on, tune: FIXED }), linkSide(on), 'its bar lies where it lay');
});
test('the link tool places the ends that were chosen, and says what they do', () => {
  const b = made(beam([0, 3, 0], y, 3), beam([0, 1, 5], y, 3)), look = (to: V3) => pick(b, { o: [9, to[1] + 1, to[2]], d: norm(sub(to, [9, to[1] + 1, to[2]])) });
  const firm = proposeLink(b, 'link', [0, 3, 0], look([0, 1, 5]), FIXED), loose = proposeLink(b, 'link', [0, 3, 0], look([0, 1, 5])); assert.equal(firm.part!.tune, FIXED); assert.match(firm.say, /one firm piece/); assert.equal(loose.part!.tune, 0); assert.match(loose.say, /still move/);
  const h = made(beam([0, 1, 0], y, 5), spec('hinge', [1, 3, 0], x), beam([2, 3, 0], x, 4)), at = pick(h, { o: [5, 9, 0.1], d: [0, -1, 0] }); assert.match(proposeLink(h, 'link', [0, 5, 0], at, FIXED).say, /The hinge could not move/);
});
test('across a moving joint it says so, and everything else goes on working', () => {
  for (const id of ['hinge', 'servo', 'turn', 'slide', 'piston', 'rail']) {
    const b = made(beam([0, 1, 0], y, 6), spec(id, [1, 3, 0], x), beam([1 + defOf({ id }).cells.length, 3, 0], x, 5)); assert.equal(bodies(b), 2, id);
    b.place([link([0, 6, 0], [5, -3, 0])]); assert.equal(bodies(b), 1, id); assert.match(texts(b), /A fixed link holds both its sides together, so it is stuck. Set the ends/, id);
    const o = out(b, { breaks: false }); o.run(0.5); assert.ok(o.at(b.parts[0]).every(Number.isFinite), id); o.sim.free();
  }
  const ring = made(beam([0, 1, 0], x, 8), beam([6, 2, 0], y, 4), spec('slew', [0, 2, 0], y), beam([0, 3, 0], x, 3)); assert.equal(bodies(ring), 2); ring.place([link([6, 5, 0], [-4, -2, 0])]); assert.equal(bodies(ring), 1); assert.match(texts(ring), /A fixed link holds both its sides together/);
  const s = made(beam([0, 1, 0], y, 7), spec('hinge', [1, 3, 0], x), beam([2, 3, 0], x, 4), spec('shock', [0, 7, 0], 0, { to: [5, -4, 0], tune: 2 })); assert.doesNotMatch(texts(s), /squeeze/); s.place([link([0, 5, 0], [3, -2, 0])]); assert.match(texts(s), /A fixed link holds both its ends still, so it cannot squeeze/);
  s.edit(links(s)[0].uid, { tune: 0 }); assert.doesNotMatch(texts(s), /fixed link/);
});
test('ends on one piece, chains of them and a wheel carrier are all fine', () => {
  const same = made(beam([0, 1, 0], y, 5), beam([1, 1, 0], x, 5), link([0, 5, 0], [4, -4, 0])); assert.equal(bodies(same), 1); assert.equal(texts(same), ''); const o = out(same); o.run(0.5); assert.equal(o.broke.length, 0); o.sim.free();
  const chain = made(beam([0, 1, 0], x, 1), beam([0, 4, 0], x, 1), beam([3, 6, 1], x, 1), beam([6, 4, 0], x, 1), link([0, 1, 0], [0, 3, 0]), link([0, 4, 0], [3, 2, 1]), link([3, 6, 1], [3, -2, -1])); assert.equal(bodies(chain), 1); const c = out(chain); c.run(0.5); assert.ok(c.s.bonds.every(q => Number.isFinite(q.load))); c.sim.free();
  const car = made(beam([-5, 4, 0], x, 11), spec('seat', [3, 5, 0], x), ...[-5, 5].flatMap(X => [1, -1].flatMap(s => [beam([X, 1, 4 * s], y, 3), spec('wheelL', [X, 1, 5 * s], z), link([X, 4, 0], [0, -3, 4 * s])]))); assert.equal(bodies(car), 1); assert.equal(texts(car), '');
  const d = out(car, { drop: 4 }); d.run(3); assert.equal(d.broke.length, 0); assert.ok(d.sim.wheels.every(w => w.grounded)); d.sim.free();
});
test('a long one that is bent carries far more than a triangle does, and the further out the load the worse', () => {
  const load = (b: Build) => { const o = out(b, { breaks: false }); o.run(2); const l = o.bar(); o.sim.free(); return l; }, one = (far: number) => load(crane(far, 2, link([-5, 8, 2], [far, 0, 0]))), near = one(3), long = one(8), two = load(crane(8, 2, link([-5, 8, 2], [8, 0, 0]), link([-5, 3, 2], [9, 5, 0])));
  assert.ok(long > near * 1.8, `${near} ${long}`); assert.ok(two < long / 4, `${long} ${two}`);
});
test('bent too far it snaps with a reason, the pieces come apart, and a triangle holds', () => {
  const o = out(crane(9, 5, link([-5, 8, 2], [9, 0, 0]))), ballast = o.s.parts.find(p => p.id === 'ballast')!; for (const q of o.s.bonds) if (q.kind === 'stud') q.hurt = -99; o.run(6, true); const was = o.at(ballast)[1];
  assert.equal(o.broke[0]?.what, 'A fixed link snapped'); assert.match(o.broke[0].why, /bent too far.*triangle/); assert.equal(o.broke[0].bond.by, 'bend'); assert.equal(o.sim.bodies.length, 2); assert.notEqual(o.sim.m!.bodyOf.get(ballast.uid), o.sim.m!.bodyOf.get(o.s.parts[0].uid)); o.run(1); assert.ok(o.at(ballast)[1] < was - 3, 'it falls'); o.sim.free();
  const t = out(crane(9, 5, link([-5, 8, 2], [9, 0, 0]), link([-5, 3, 2], [10, 5, 0]))); for (const q of t.s.bonds) if (q.kind === 'stud') q.hurt = -99; t.run(4); assert.equal(t.broke.length, 0); assert.ok(t.bar() < 0.5, `${t.bar()}`); t.sim.free();
});
test('across a corner it takes the load off the studs, and a hinge it held is free once it snaps', () => {
  const arm = (...l: PartSpec[]) => { const b = made(wagon(), beam([-6, 2, 2], y, 4), beam([-6, 5, 1], x, 14), ...[1, 2, 3].map(k => spec('ballast', [8 - k, 6, 1], x)), l), o = out(b, { breaks: false }), [p, q] = b.parts.filter(p => p.id === 'beam' && (p.n === 4 || p.n === 14)); o.run(2); const r = o.s.bonds.find(c => c.a === p.uid && c.b === q.uid)!.load; o.sim.free(); return r; };
  assert.ok(arm(link([-6, 3, 2], [4, 2, -1])) < arm() / 2);
  const b = made(beam([0, 1, 0], y, 5), spec('hinge', [1, 3, 0], x), beam([2, 3, 0], x, 4), link([0, 5, 0], [4, -2, 0])), m = compile(b.parts, new Set([`off:${links(b)[0].uid}`])); assert.equal(m.bodies.length, 2); assert.equal(m.joints.length, 1); assert.equal(m.fixed.length, 0); assert.doesNotMatch(m.notes.map(n => n.text).join(), /fixed link/);
});
test('machines from before have none, and the booklet tells the two kinds apart', () => {
  for (const e of EXAMPLES) { const b = new Build(); b.load(e.json()); assert.equal(compile(b.parts).fixed.length, 0); }
  const b = made(beam([0, 2, 0], x, 5), beam([0, 6, 0], x, 5), link([0, 2, 0], [0, 4, 0]), link([1, 2, 0], [3, 4, 0], 0)), says = instructions(b.parts).map(s => s.say).join(); assert.match(says, /bolted on/); assert.match(says, /pin at each end/);
});
