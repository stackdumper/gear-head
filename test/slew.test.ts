import test from 'node:test';
import assert from 'node:assert/strict';
import { Build } from '../src/build.ts';
import { Drive, compile } from '../src/drivetrain.ts';
import { bearing, isRing } from '../src/faces.ts';
import { gearFacts } from '../src/gearcard.ts';
import { LIMIT } from '../src/strain.ts';
import { TANK, at, load, made, out } from './gearbench.ts';

const near = (a: number, b: number, e = 1e-9, why = '') => assert.ok(Math.abs(a - b) <= e, `${why} ${a} should be ${b}`), D = Math.PI / 180;
const foot = () => [...[-2, 2].map(z => at('beam', -5, 0, z, 'x', { n: 11 })), ...[-5, -3, -1, 1, 3, 5].map(x => at('beam', x, 0, -1, 'z', { n: 3 })), ...[-4, -2, 0, 2, 4].flatMap(x => [-3, 3].map(z => at('ballast', x, 0, z)))];
const WORM = [at('screw', 3, 1, 0, 'z'), at('emotor', 3, 1, 1, 'z', { channel: 'a', tune: 1 })];
const pinion = (g: number) => [at(`gear${g}`, 2.5 + g / 16, 1, 0, 'y'), at('axle', 2.5 + g / 16, 0, 0, 'y', { n: 2 }), ...(g === 24 ? [at('beam', 4, 0, 0, 'x', { n: 1 })] : [])];
/** A crane on a slewing ring: a jib of eight studs or so with ballast near its tip. */
const crane = (loads: number, drive = WORM) => made(foot(), at('slew', 0, 1, 0, 'y'), drive, at('panel', -2, 2, 0, 'x', { n: 5 }), at('beam', 0, 3, 0, 'y', { n: 4 }), at('beam', -4, 7, 0, 'x', { n: 13 }), at('beam', 1, 6, 0, 'x', { n: 3 }), Array.from({ length: loads }, (_, i) => at('ballast', 8 - i, 8, 0)));
const ringOf = (o: ReturnType<typeof out>) => o.sim.joints.find(j => isRing(j.j.part))!;

test('gears at the rim turn a ring at 5, 1.67 and 1 to 1, and a worm at 40 to 1', () => {
  for (const [parts, by] of [[pinion(8), 5], [pinion(24), 5 / 3], [pinion(40), 1], [WORM, 40]] as const) { const m = compile(crane(0, [...parts]).parts), ring = m.shaft(m.parts.find(isRing)!.uid, 0), e = new Drive(m).effect(ring), g = m.shaft(m.parts.find(p => p.id.startsWith('gear') || p.id === 'screw')!.uid, 0); near(Math.abs(e[g] / e[ring]), by, 1e-9); assert.equal(m.bodies.length, 2); }
});
test('all that stands on the yellow side is one piece, whatever is beside or under the ring is not part of it', () => {
  const m = compile(made(foot(), at('slew', 0, 1, 0, 'y'), WORM, at('beam', 3, 1, -2, 'x', { n: 1 }), at('beam', -2, 2, -2, 'x', { n: 2 }), at('beam', 1, 2, 2, 'x', { n: 2 })).parts), of = (i: number) => m.bodyOf.get(m.parts.at(i)!.uid); assert.equal(m.bodies.length, 2); assert.equal(of(-1), of(-2)); assert.notEqual(of(-1), of(0)); assert.equal(of(-3), of(0)); assert.equal(m.main, of(0));
});
test('a crane with a worm turns while its key is held and then stays exactly where it is, with a heavy load far out', () => {
  const o = out(crane(4)), j = ringOf(o); o.run(1.5); near(j.value, 0, 0.002); o.run(2, { a: 1 }); assert.ok(Math.abs(j.value) > 40 * D, `${j.value / D}`); o.run(1); const stop = j.value; o.run(8); near(j.value, stop, 0.0005); assert.ok(o.lean() < 2); assert.deepEqual(o.broke, []); o.sim.free();
});
test('turning the top pushes back on what is below: in the air they turn against each other and gain no spin', () => {
  const o = out(crane(0)); for (const q of o.sim.bodies) { const p = q.translation(); q.setTranslation({ x: p.x, y: p.y + 60, z: p.z }, true); }
  /** spin about the upright through the middle of it all */
  const spin = () => { const all = o.sim.bodies, M = all.reduce((s, q) => s + q.mass(), 0), mid = (f: (q: (typeof all)[0]) => number) => all.reduce((s, q) => s + q.mass() * f(q), 0) / M, X = mid(q => q.worldCom().x), Z = mid(q => q.worldCom().z), U = mid(q => q.linvel().x), W = mid(q => q.linvel().z); return all.map(q => { const c = q.worldCom(), v = q.linvel(), w = q.angvel(), e = q.effectiveAngularInertia().elements; return q.mass() * ((c.z - Z) * (v.x - U) - (c.x - X) * (v.z - W)) + e[1] * w.x + e[3] * w.y + e[4] * w.z; }); };
  o.run(0.05); let most = 0, sum = 0; const was = spin().reduce((a, b) => a + b); o.run(0.6, { a: 1 }, () => { const l = spin(); most = Math.max(most, Math.abs(l[1])); sum = Math.max(sum, Math.abs(l[0] + l[1] - was)); }); assert.ok(most > 50, `${most}`); assert.ok(sum < most * 0.05, `${sum} of ${most}`); o.sim.free();
});
test('a gear that rides along on top is told that it cannot turn the ring, and a ring without a gear that it swings', () => {
  const notes = (b: Build) => compile(b.parts).notes.map(n => n.text).join(' | '); assert.match(notes(crane(0, [])), /Nothing turns this ring yet/); assert.doesNotMatch(notes(crane(0)), /ring/);
  const rides = made(foot(), at('slew', 0, 1, 0, 'y'), at('panel', -2, 2, 0, 'x', { n: 6 }), at('axle', 3, 1, 1, 'y', { n: 3 }), at('beam', 3, 3, 0, 'y'), at('axle', 3, 1, 0, 'y', { n: 2 }), at('gear8', 3, 1, 0, 'y')); assert.match(notes(rides), /rides along/);
});
test('when its bearing goes the top is loose, and the rest still works', () => {
  const o = out(crane(4)), k = o.strain.bonds.find(b => b.kind === 'ring')!; assert.equal(k.key, bearing(o.m.parts.find(isRing)!.uid)); o.run(1); { const top = o.sim.bodies[ringOf(o).j.b], w = top.mass() * 20, arm = top.worldCom().x - o.sim.pose(o.sim.m!.main).p[0]; near(k.load, Math.hypot((w * arm) / LIMIT.tip, w / LIMIT.ring), 0.01); } o.strain.bonds.find(b => b.kind === 'ring')!.hurt = 99; o.run(0.1); assert.equal(o.broke.length, 1); assert.match(o.broke[0].what, /slewing ring came apart/); assert.equal(o.sim.joints.length, 0); assert.equal(o.sim.m!.bodies.length, 2); o.run(2, { a: 1 }); for (const q of o.sim.bodies) assert.ok(Number.isFinite(q.translation().y)); o.sim.free();
});
test('the tank turns its turret with a key while its gun has its own, and salvos over the side neither tip it nor move the turret', () => {
  const b = load(TANK), o = out(b), j = ringOf(o); assert.equal(o.m.bodyOf.get(b.parts.find(p => p.id === 'slew')!.uid), o.m.main); assert.notEqual(o.m.bodyOf.get(b.parts.find(p => p.id === 'autocannon')!.uid), o.m.main); o.run(1.5);
  for (let k = 0; k < 120 && Math.abs(j.value) < 88 * D; k++) o.run(0.05, { b: 1 }); o.run(1); const side = j.value, at0 = o.sim.pose(o.m.main).p; near(Math.abs(side), 92 * D, 6 * D); let lean = 0; for (let k = 0; k < 4 * 120; k++) { o.sim.guns.fire('fire'); o.run(1 / 120, {}, () => { lean = Math.max(lean, o.lean()); }); }
  assert.ok(o.sim.guns.shots > 8, `${o.sim.guns.shots}`); near(j.value, side, 0.1 * D); assert.ok(lean < 5, `${lean}`); const p = o.sim.pose(o.m.main).p; assert.ok(Math.hypot(p[0] - at0[0], p[2] - at0[2]) < 0.1); assert.deepEqual(o.broke, []); o.sim.free();
});
test('a ring needs room, comes back the same from a save, is mirrored in place and says what it carries', () => {
  const b = crane(4), c = new Build(); c.load(b.serialize()); assert.equal(c.serialize(), b.serialize()); assert.ok(b.blocked(at('beam', 2, 1, 2, 'y'))); const m = compile(b.parts), p = m.parts.find(isRing)!; assert.equal(b.mirrored(p).pos.join(), '0,1,0'); const f = gearFacts(m, new Drive(m), p)!; assert.match(f.says, /worm holds it|far out/); assert.deepEqual(f.lines.map(l => l[0]).slice(0, 2), ['Stands on it', 'Its weight sits']); assert.ok(f.lines.some(l => l[0] === 'One full turn in'));
});
test('a steering motor goes to its angle, waits there, and comes back', () => {
  const b = made(at('beam', -4, 0, 0, 'x', { n: 9 }), at('beam', -4, 0, 1, 'x', { n: 9 }), at('beam', 0, 1, 0, 'y', { n: 3 }), at('helm', 0, 3, 1, 'z', { channel: 'a', tune: 2 }), at('gear24', 0, 3, 2, 'z'), at('axle', 0, 3, 2, 'z', { n: 1 })), o = out(b), n = o.m.shaft(b.parts.find(p => p.id === 'helm')!.uid, 0), a = () => o.sim.angle[n] / D; o.run(0.5); near(a(), 0, 0.5); o.run(1.5, { a: 1 }); near(Math.abs(a()), 90, 1.5); const s = a(); o.run(1.5, { a: -1 }); near(a(), -s, 3); o.run(1.5); near(a(), 0, 1); o.sim.free();
});
