import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { Part, PartSpec } from '../src/build.ts';
import { Build, cells, dirOf, liftNeeded, spec } from '../src/build.ts';
import { couplings } from '../src/couplings.ts';
import { Drive, compile, stripped } from '../src/drivetrain.ts';
import { face } from '../src/examples.ts';
import { Carry, gather } from '../src/group.ts';
import { collarAdvice, collared, filled } from '../src/inbox.ts';
import { driveEnds } from '../src/link.ts';
import type { V3 } from '../src/math.ts';
import { axisOf, eq, norm, sub } from '../src/math.ts';
import { PARTS, orientations } from '../src/parts.ts';
import { carry, pick, propose } from '../src/placement.ts';
import { PLAYERS } from '../src/players.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { Strain } from '../src/strain.ts';
import type { Step } from '../src/toughness.ts';
import { toughen } from '../src/toughness.ts';
import { RAPIER } from './util.ts';

const x = face('x'), z = face('z'), made = (...l: PartSpec[]) => { const b = new Build(); for (const p of l) { assert.equal(b.blocked(p), null, `${p.id} at ${p.pos}`); b.place([p]); } return b; };
const tool = (id: string, n = 3, rot?: number) => ({ id, n, color: 0, turn: 0, rot }), axle = (at: V3, rot: number, n: number) => spec('axle', at, rot, { n }), joins = (b: Build) => couplings(b.parts).length;
const point = (b: Build, from: V3, to: V3) => pick(b, { o: from, d: norm(sub(to, from)) })!;
const click = (b: Build, id: string, from: V3, to: V3, n = 3, rot?: number): Part => { const r = propose(b, tool(id, n, rot), point(b, from, to)); assert.equal(r.why, null, `${id} at ${to}`); return b.place([r.part])[0]; };
/** What one turn of this shaft does to that one. */
const turns = (b: Build, from: [Part, number], to: [Part, number]) => { const m = compile(b.parts), n = m.shaft(from[0].uid, from[1]), e = new Drive(m).effect(n); return e[m.shaft(to[0].uid, to[1])] / e[n]; };
const CORNERS = ['corner', 'tee', 'heavytee'];

test('box first: a click on its side puts the axle into it, without a collar, and it turns with the right shaft', () => {
  for (const id of ['tee', 'corner', 'heavytee', 'diff', 'lockdiff']) {
    const b = made(spec(id, [0, 4, 0], x)), box = b.parts[0], far = id === 'heavytee' ? 1 : 0, a = click(b, 'axle', [9, 4.1, 0.1], [far + 0.5, 4, 0]);
    assert.ok(cells(a).some(c => eq(c, [far, 4, 0])) && cells(a).some(c => c[0] === far + 2), id); assert.equal(joins(b), 0, id); assert.equal(turns(b, [a, 0], [box, 0]), 1, id);
    assert.equal(b.resize([{ uid: a.uid, end: -1 }], far + 2), null, `${id}: right through`); assert.equal(joins(b), 0); assert.ok(Math.abs(turns(b, [a, 0], [box, 1])) > 0.4); assert.match(filled(box, b.axle), /mid0/);
  }
});
test('axle first: a click on the axle threads the box onto it, and G, a turn and a push along it follow the same rules', () => {
  for (const id of CORNERS) {
    const b = made(axle([-4, 4, 0], x, 9)), a = b.parts[0], box = click(b, id, [0.1, 9, 0.1], [0, 4.2, 0]); assert.ok(eq(box.pos, [0, 4, 0]), id); assert.equal(joins(b), 0); assert.equal(Math.abs(turns(b, [a, 0], [box, 0])), 1);
    // picked up and put down again further along
    const held = { ...box }, at = (X: number) => b.without([box.uid], () => carry(b, tool(id), { like: held, cell: 0 }, point(b, [X + 0.1, 9, 0.1], [X, 4.2, 0]))); const r = at(2); assert.equal(r.why, null); assert.ok(eq(r.part.pos, [2, 4, 0]));
    const c = new Carry(b, gather(b, new Set([box.uid]), false), 0); assert.equal(c.try([1, 0, 0]).why, null, 'along the axle');
  }
  const s = made(axle([-4, 4, 0], x, 9)), t = click(s, 'tee', [0.1, 9, 0.1], [0, 4.2, 0], 1, z); assert.equal(axisOf(dirOf(t)), 2, 'the way round that was chosen is kept when it goes, with the axle in its outputs'); assert.equal(Math.abs(turns(s, [s.parts[0], 0], [t, 1])), 1);
});
test('longer, shorter, mirrored, copied and undone', () => {
  const b = made(spec('tee', [0, 4, 3], x), axle([0, 4, 4], z, 2)), a = b.parts[1]; assert.equal(joins(b), 1); assert.equal(b.resize([{ uid: a.uid, end: -1 }], 1), null); assert.equal(joins(b), 0); const two = b.parts.map(p => b.mirrored(p));
  assert.equal(b.trial(two), null); b.place(two); assert.equal(b.parts.length, 4); assert.equal(joins(b), 0); const all = gather(b, new Set(b.parts.map(p => p.uid)), false), c = new Carry(b, all, 0, true, false); assert.equal(c.try([5, 0, 0]).why, null); b.rework(new Map(), c.copies([5, 0, 0], false)); assert.equal(b.parts.length, 8); assert.equal(joins(b), 0);
  b.undo(); b.undo(); b.undo(); assert.equal(joins(b), 1); b.redo(); assert.equal(joins(b), 0); const long = b.parts.find(p => p.id === 'axle')!; assert.equal(b.resize([{ uid: long.uid, end: -1 }], -1), null); assert.equal(joins(b), 1);
  const again = new Build(); again.load(b.serialize()); assert.equal(again.serialize(), b.serialize());
});
test('the other way out of a box takes a joined axle, a gear or a drive shaft while an axle runs through it', () => {
  for (const id of ['tee', 'heavytee']) {
    const e = id === 'tee' ? 1 : 2, b = made(spec(id, [0, 4, 0], x), axle([-3, 4, 0], x, 7)), [box, a] = b.parts; b.place([axle([0, 4, e], z, 2), spec('gear8', [0, 4, -e], z), axle([-9, 4, 2], x, 2)]); assert.equal(b.parts.length, 5); assert.equal(joins(b), 2);
    for (const i of [2, 3]) assert.ok(Math.abs(Math.abs(turns(b, [a, 0], [b.parts[i], 0])) - 1) < 1e-9); b.remove([b.parts[3].uid]); b.place([spec('beam', [0, 5, -e - 4], x, { n: 1 }), axle([0, 5, -e - 4], z, 2)]); const far = b.parts.at(-1)!, d = spec('driveshaft', [0, 4, 1 - e], 0, { to: [0, 1, -4] });
    assert.equal(b.blocked(d), null); const [p, q] = driveEnds(d, b.parts)!, m = compile(b.parts); assert.equal(q.part.uid, far.uid); assert.equal(m.shaft(p.part.uid, p.i), m.shaft(box.uid, 1)); assert.equal(turns(b, [a, 0], [box, 0]), 1);
  }
});
test('a Heavy T-box takes an axle from every side at once, every way round', () => {
  assert.equal(orientations(PARTS.heavytee).length, 12);
  const b = made(spec('heavytee', [0, 4, 0], x), axle([-4, 4, 0], x, 9), axle([0, 4, 1], z, 4), axle([0, 4, -4], z, 4)), [, a, l, r] = b.parts; assert.equal(joins(b), 0); assert.equal(turns(b, [l, 0], [r, 0]), 1); assert.equal(Math.abs(turns(b, [a, 0], [l, 0])), 1);
  for (const rot of orientations(PARTS.heavytee)) { const c = made(spec('heavytee', [0, 8, 0], rot)), m = b.mirrored(c.parts[0]), cs = new Set(cells(m).map(String)); assert.ok(cells(c.parts[0]).every(q => cs.has(String([q[0], q[1], -q[2] + 0])))); }
});
test('what would lock up or cannot pass is refused, and says why', () => {
  const no = (id: string, l: PartSpec, why: RegExp) => { const b = made(spec(id, [0, 4, 0], x)); assert.match(b.blocked(l) ?? '', why, id); const c = made(l); assert.match(c.blocked(spec(id, [0, 4, 0], x)) ?? '', why, `${id} second`); };
  for (const id of ['diff', 'lockdiff']) no(id, axle([0, 4, -2], z, 5), /lock them together/); no('corner', axle([0, 4, -2], z, 5), /closed/); assert.equal(made(spec('corner', [0, 4, 0], x)).blocked(axle([0, 4, 0], z, 3)), null);
  no('worm', axle([-2, 4, 0], x, 5), /worm/); assert.equal(made(spec('worm', [0, 4, 0], x)).blocked(axle([0, 4, -2], z, 5)), null); no('twospeed', axle([0, 4, 0], x, 3), /join its two ends/); no('gearbox', axle([-2, 4, 0], x, 6), /Push one in at each end/); no('tee', axle([0, 2, 0], face('y'), 5), /in line/);
  for (const id of ['clutch', 'freewheel', 'steer', 'emotor']) assert.ok(made(spec(id, [0, 4, 0], x)).blocked(axle([-2, 4, 0], x, 5)), id);
});
test('axles pushed into both ends of a gearbox stay apart inside it, and so do two at the closed side of a corner box', () => {
  for (const [id, n] of [['gearbox', 2], ['lowrange', 2], ['heavybox', 3]] as const) { const b = made(spec(id, [0, 4, 0], x), axle([-2, 4, 0], x, 3), axle([n - 1, 4, 0], x, 3)), [box, i, o] = b.parts, m = compile(b.parts); assert.equal(joins(b), 0, id); assert.notEqual(m.shaft(i.uid, 0), m.shaft(o.uid, 0)); assert.equal(m.shaft(i.uid, 0), m.shaft(box.uid, 0)); assert.equal(m.shaft(o.uid, 0), m.shaft(box.uid, 1)); }
  const c = made(spec('corner', [0, 4, 0], x), axle([0, 4, 0], z, 3), axle([0, 4, -3], z, 3)); assert.equal(joins(c), 0); const m = compile(c.parts); assert.notEqual(m.shaft(c.parts[1].uid, 0), m.shaft(c.parts[2].uid, 0));
});
test('the advice for a sheared collar names something that really fits', () => {
  const at = (b: Build) => { const [c] = couplings(b.parts); return collarAdvice(b.parts, c.cell, c.dir); };
  const a = made(spec('tee', [0, 4, 0], x), axle([0, 4, 1], z, 3)); assert.match(at(a), /Click the axle and press Longer: then it runs into the T-box/); assert.equal(a.resize([{ uid: a.parts[1].uid, end: -1 }], 1), null); assert.equal(joins(a), 0);
  const crossed = made(spec('tee', [0, 4, 0], x), axle([-2, 4, 0], x, 5), axle([0, 4, 1], z, 3)); assert.match(at(crossed), /Heavy T-box/); crossed.remove([crossed.parts[0].uid, crossed.parts[2].uid]); assert.equal(crossed.trial([spec('heavytee', [0, 4, 0], x), axle([0, 4, 1], z, 3)]), null);
  const gear = made(spec('heavybox', [0, 4, 0], x), spec('gear8', [-1, 4, 0], x)); assert.match(at(gear), /through the 8T gear and into the heavy gearbox/i); assert.equal(gear.blocked(axle([-1, 4, 0], x, 2)), null);
  const twice = made(spec('beam', [0, 4, 0], x, { n: 1 }), axle([-1, 4, 0], x, 2), spec('wheelM', [1, 4, 0], x), spec('wheelM', [2, 4, 0], x)), outer = couplings(twice.parts).find(c => c.cell[0] === 1)!; assert.match(collarAdvice(twice.parts, outer.cell, outer.dir), /press Longer twice/); assert.deepEqual(collared(twice.parts, twice.parts[1]), [1]);
  assert.equal(twice.resize([{ uid: twice.parts[1].uid, end: 1 }], 2), null); assert.equal(joins(twice), 0); const hidden = made(spec('beam', [0, 4, 0], x, { n: 1 }), axle([0, 4, 0], x, 1), spec('tee', [-1, 4, 0], x), spec('wheelM', [1, 4, 0], x)), c = couplings(hidden.parts).find(q => q.cell[0] === -1)!; assert.match(collarAdvice(hidden.parts, c.cell, c.dir), /Put in an axle that is one stud longer/);
  assert.match(at(made(axle([0, 4, 0], x, 3), axle([3, 4, 0], x, 3))), /one axle through both/); const long = at(made(axle([-7, 4, 0], x, 9), axle([2, 4, 0], x, 9))); assert.match(long, /Gear down after/); assert.doesNotMatch(long, /one axle/);
  const diff = at(made(spec('diff', [0, 4, 0], x), axle([0, 4, 1], z, 3))); assert.match(diff, /Gear down after/); assert.doesNotMatch(diff, /Longer/);
});

const tank = () => { const b = new Build(); b.load(fs.readFileSync(new URL('./machines/corner-tank.json', import.meta.url), 'utf8')); return b; };
/** Flat ground, full throttle in first for `sec` seconds. */
function pull(b: Build, step: Step, sec = 6) {
  const sim = new Sim(RAPIER); sim.world.createCollider(RAPIER.ColliderDesc.cuboid(6000, 1, 6000).setTranslation(0, 299, 0).setCollisionGroups((1 << 16) | 0xffff)); sim.world.step(); const m = compile(b.parts); sim.spawn(m, [0, 300 + liftNeeded(b.parts) + 0.02, 0]);
  const s = new Strain(sim, b.parts), broke: { what: string; why: string }[] = []; toughen(s, step); for (let k = 0; k < (1.5 + sec) / H && !broke.length; k++) { sim.step({ ...idle(), drive: k * H > 1.5 ? 1 : 0 }); const r = s.after(); if (r) broke.push(r); }
  const v = sim.bodies[sim.m!.main].linvel(), box = Math.max(0, ...s.bonds.filter(q => q.kind === 'box' && /T-box/i.test(q.name ?? '')).map(q => q.worst)); const speed = Math.hypot(v.x, v.z); sim.free(); return { broke, box, speed };
}
/** E on the end of both sprocket axles that touches a box. */
const longer = (b: Build) => b.resize(b.parts.filter(p => p.id === 'axle' && p.pos[0] === 14).map(p => ({ uid: p.uid, end: 1 as const })).map(e => { const p = b.parts.find(q => q.uid === e.uid)!, c = cells(p); return { uid: e.uid, end: Math.abs(c[0][2] - 1) < Math.abs(c.at(-1)![2] - 1) ? -1 as const : 1 as const }; }), 1);
test('a tank with twelve V12s shears the collars at its T-boxes, and holds once the axles go into them as the message says', () => {
  const was = pull(tank(), 'sturdy'); assert.match(was.broke[0]?.what ?? '', /joined shaft sheared/); assert.match(was.broke[0].why, /press Longer: then it runs into the T-box/);
  const b = tank(); assert.equal(longer(b), null); const now = pull(b, 'sturdy'); assert.deepEqual(now.broke, []); assert.ok(now.box > 0.8 && now.box < 1, `${now.box}`); assert.ok(now.speed > 15, `${now.speed}`);
});
test('on Realistic the T-box itself strips, and a Heavy one in its place holds', () => {
  const b = tank(); assert.equal(longer(b), null); const weak = pull(b, 'realistic', 3); assert.match(weak.broke[0]?.what ?? '', /The T-box stripped its teeth/); assert.match(weak.broke[0].why, /Heavy T-box/);
  const h = tank(); h.remove(h.parts.filter(p => p.id === 'tee' || p.id === 'link' && p.pos[0] === 14).map(p => p.uid)); const put = (p: PartSpec) => { assert.equal(h.blocked(p), null, `${p.id} at ${p.pos}`); h.place([p]); };
  for (const s of [1, -1]) { put(spec('heavytee', [14, 8, 1 + 2 * s], z)); put(spec('driveshaft', [13, 8, 1 + 2 * s], 0, { to: [-2, 3, -s] })); put(h.anew(spec('link', [13, 8, 1 + s], 0, { to: [-3, 0, 0], tune: 2 }))); put(h.anew(spec('link', [13, 9, 1 + 3 * s], 0, { to: [-3, 2, s], tune: 2 }))); }
  assert.equal(longer(h), null); const ok = pull(h, 'realistic'); assert.deepEqual(ok.broke, []); assert.ok(ok.box < 0.8, `${ok.box}`);
});
test('a stripped T-box passes nothing round the corner, and what runs straight through it still turns', () => {
  const b = made(spec('tee', [0, 4, 0], x), axle([-2, 4, 0], x, 5)), [t, a] = b.parts, m = compile(b.parts, new Set([stripped(t.uid)])), e = new Drive(m).effect(m.shaft(a.uid, 0)); assert.equal(e[m.shaft(t.uid, 1)], 0); assert.ok(e[m.shaft(t.uid, 0)] > 0);
});
test('the tank from the Garage puts no more on its T-boxes than they take', () => { const b = new Build(); b.load(PLAYERS.find(p => p.name === 'TONK')!.json()); const r = pull(b, 'sturdy'); assert.deepEqual(r.broke, []); assert.ok(r.box > 0.5 && r.box < 0.75, `${r.box}`); });
