import test from 'node:test';
import assert from 'node:assert/strict';
import { BOUNDS } from '../src/benchsize.ts';
import type { PartSpec } from '../src/build.ts';
import { Build, cells, spec, standing } from '../src/build.ts';
import { SIDE, aim } from '../src/benchview.ts';
import { compile } from '../src/drivetrain.ts';
import { ARCH, CIRCUIT } from '../src/course.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import type { V3 } from '../src/math.ts';
import { qrot } from '../src/math.ts';
import { Carry, gather } from '../src/group.ts';
import { SIGNS } from '../src/range.ts';
import { setDown } from '../src/rescue.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { Strain } from '../src/strain.ts';
import { toughen } from '../src/toughness.ts';
import { groundUnder } from '../src/undertyre.ts';
import { COGS, DECK, EXITS, FOOT, GOAL, JOBS, LANTERNS, LINK, POND, PROPS, RAMP, ROAD, TREES, benchGap, floorAt, groundAt, treeSize } from '../src/world.ts';
import { giant } from './giant.ts';
import { RAPIER, start } from './util.ts';

const x = face('x'), y = face('y'), z = face('z'), corners = [-1, 1].flatMap(a => [-1, 1].map((b): [number, number] => [a * BOUNDS.x, b * BOUNDS.z]));
/** A little cart whose outermost stud is this corner. */
const cart = ([X, Z]: [number, number]): PartSpec[] => { const a = Math.sign(X), b = Math.sign(Z), mx = X - a * 4, mz = Z - b * 2; return [spec('beam', [mx - 4, 2, mz], x, { n: 9 }), ...[-3, 3].flatMap(d => [spec('axle', [mx + d, 2, mz - 2], z, { n: 5 }), spec('wheelM', [mx + d, 2, mz - 2], z), spec('wheelM', [mx + d, 2, mz + 2], z)]), spec('beam', [mx + a * 4, 3, mz], y, { n: 2 }), spec('beam', [mx + a * 4, 5, Math.min(mz, mz + b * 2)], z, { n: 3 })]; };
const load = (json: string) => { const b = new Build(); b.load(json); return b; };

test('there is room for a machine 60 studs long and 40 wide, and the deck goes on a little round it', () => {
  assert.ok(BOUNDS.x * 2 >= 60 && BOUNDS.z * 2 >= 40 && BOUNDS.y === 160); assert.ok(DECK.hx > BOUNDS.x + 2 && DECK.hz > BOUNDS.z + 2 && Number.isInteger(DECK.hz)); assert.ok(RAMP.half > BOUNDS.z + 1 && RAMP.half <= DECK.hz);
  const v = { yaw: 0, pitch: 0, dist: 30, target: { x: 0, y: 0, z: 0 } }; aim(v, BOUNDS.x, 4, -BOUNDS.z); assert.deepEqual([v.target.x, v.target.z], [BOUNDS.x, -BOUNDS.z], 'the camera can turn round the outermost stud'); assert.ok(SIDE < 2 * BOUNDS.x);
});
test('a machine in any corner can be built, kept, mirrored, moved and undone, and stands on the deck', () => {
  for (const at of corners) {
    const b = new Build(); for (const p of cart(at)) { assert.equal(b.blocked(p), null, `${p.id} at ${p.pos}`); b.place([p]); } const was = b.serialize(), out = Math.sign(at[0]);
    assert.match(b.blocked(spec('beam', [at[0] + out, 9, at[1]], x, { n: 1 }))!, /Outside/); assert.match(b.blocked(spec('beam', [at[0], 9, at[1] + Math.sign(at[1])], x, { n: 1 }))!, /Outside/); assert.equal(load(was).serialize(), was);
    const ids = b.parts.map(p => p.uid), shift = (t: V3) => new Carry(b, gather(b, ids, false), 0).try(t); assert.match(shift([out, 0, 0]).why!, /edge of the workbench/); assert.equal(shift([-out * 50, 0, 0]).why, null);
    for (const p of [...b.parts]) { const q = b.mirrored(p); if (!b.blocked(q)) b.place([q]); } assert.ok(b.parts.length > ids.length); while (b.serialize() !== was && b.undo()); assert.equal(b.serialize(), was);
    const sim = new Sim(RAPIER), m = compile(b.parts); sim.spawn(m, [0, standing(b.parts) + 0.03, 0]); for (let t = 0; t < 2; t += H) sim.step({ ...idle(), brake: true }); const { p, q } = sim.pose(m.main); assert.ok(Math.abs(p[1] - standing(b.parts)) < 0.3 && qrot(q, [0, 1, 0])[1] > 0.99, `${at}: ${p}`); sim.free();
  }
});
test('machines from before load as they were, also from the edge of the old bench and beyond it', () => {
  for (const e of EXAMPLES) { const was = e.json(); assert.equal(load(was).serialize(), was, e.name); }
  const beam = (X: number, Z: number) => JSON.stringify({ v: 1, name: 'Aside', parts: [['beam', X, 0, Z, 0, 1, 0, 'drive', 'auto']] }); for (const [X, Z] of [[-14, -11], [14, 11], [-40, 40]]) assert.equal(load(beam(X, Z)).serialize(), beam(X, Z)); assert.throws(() => load(beam(400, 0)));
  const big = giant(), json = big.serialize(); assert.equal(load(json).serialize(), json);
});
test('the largest machines, long or wide, drive off the deck and down the ramp in one piece, and back up it', () => {
  for (const o of [{}, { long: 56, out: 20 }]) {
    const b = giant(o), m = compile(b.parts), sim = new Sim(RAPIER), cs = b.parts.flatMap(p => cells(p)); assert.deepEqual(m.notes, []); assert.equal(m.bodies.length, 1); assert.ok(Math.max(...cs.map(c => c[0])) - Math.min(...cs.map(c => c[0])) >= 54);
    sim.spawn(m, [0, standing(b.parts) + 0.03, 0]); const strain = new Strain(sim, b.parts), broke: string[] = []; toughen(strain, 'sturdy');
    const go = (drive: number, sec: number, there: (x: number) => boolean) => { for (let t = 0; t < sec; t += H) { const v = sim.bodies[m.main].linvel().x; sim.step({ ...idle(), drive: Math.max(-1, Math.min(1, drive * 7 - v)) }); const r = strain.after(); if (r) broke.push(r.what); assert.ok(qrot(sim.pose(m.main).q, [0, 1, 0])[1] > 0.97); if (there(sim.pose(m.main).p[0])) return true; } return false; };
    assert.ok(go(1, 25, X => X > 46), `got to ${sim.pose(m.main).p}`); for (let t = 0; t < 3; t += H) { sim.step({ ...idle(), brake: true }); strain.after(); } assert.ok(go(-1, 35, X => X < 6), `came back to ${sim.pose(m.main).p}`); assert.deepEqual(broke, []); sim.free();
  }
});
test('nothing of the meadow stands in the deck or its ramp, or leans over them, and the way off is clear', () => {
  const clear = (what: string, X: number, Z: number, r: number, least: number) => assert.ok(benchGap(X, Z) - r > least, `${what} at ${X.toFixed(1)}, ${Z.toFixed(1)} is ${(benchGap(X, Z) - r).toFixed(1)} from the bench`);
  for (const t of TREES) clear('tree', t.x, t.z, treeSize(t) * 2.5, 2); for (const [X, , Z] of [...LANTERNS, ...ARCH]) clear('post', X, Z, 0.3, 3); for (const s of SIGNS) clear('sign', s.x, s.z, 2.6, 3);
  for (const p of PROPS) if (p.kind !== 'deck' && !(p.kind === 'plank' && p.pos[0] > 0)) clear(p.kind, p.pos[0], p.pos[2], p.shape === 'box' ? Math.hypot(p.size[0], p.size[2]) : p.size[0], 3);
  for (const j of JOBS) { clear(j.id, j.from[0], j.from[2], 2.6, 5); clear(j.id, j.to[0], j.to[2], j.r + 1, 5); clear(j.id, j.duck[0], j.duck[2], 1, 5); } for (const c of COGS) assert.ok(benchGap(c.pos[0], c.pos[2]) > 4 || c.pos[1] > 10, c.hint);
  clear('goal', GOAL.x, GOAL.z, GOAL.half, 5); clear('pond', POND.x, POND.z, POND.r, 7); for (const [X, Z] of CIRCUIT) clear('lap', X, Z, 4, 3); for (const [X, Z] of [...ROAD, ...LINK]) assert.ok(benchGap(X, Z) >= 3, `lane at ${X}, ${Z}`);
  for (let X = FOOT; X < FOOT + 2 * BOUNDS.x - 5; X++) for (let Z = -BOUNDS.z - 1; Z <= BOUNDS.z + 1; Z++) for (const p of PROPS) if (!['plank', 'deck'].includes(p.kind)) assert.ok(Math.hypot(p.pos[0] - X, p.pos[2] - Z) > p.size[0], `${p.kind} at ${p.pos} is in the way straight ahead`);
});
test('the ground lies under the deck, meets the ramp, and goes over into the hills without a step', () => {
  for (let X = -DECK.hx - 1; X <= DECK.hx; X++) for (let Z = -DECK.hz - 1; Z <= DECK.hz + 1; Z++) assert.ok(groundAt(X, Z) < -0.6, `${X}, ${Z}: ${groundAt(X, Z)}`);
  for (let Z = -RAMP.half; Z <= RAMP.half; Z++) { assert.ok(Math.abs(groundAt(FOOT, Z) - floorAt(FOOT - 0.01, Z)) < 0.05); for (let X = DECK.hx + 0.6; X < FOOT; X += 0.5) assert.ok(floorAt(X, Z) >= groundAt(X, Z) - 0.02, `the grass comes up through the ramp at ${X}, ${Z}`); }
  for (let X = -60; X <= 70; X++) for (let Z = -60; Z <= 25; Z++) if (benchGap(X, Z) < 11) assert.ok(Math.hypot(groundAt(X + 1, Z) - groundAt(X - 1, Z), groundAt(X, Z + 1) - groundAt(X, Z - 1)) / 2 < 0.5, `steep at ${X}, ${Z}`);
  assert.equal(groundUnder(DECK.hx - 1, 0, DECK.hz - 1), 'deck'); assert.equal(groundUnder(DECK.hx + 3, floorAt(DECK.hx + 3, 5), 5), 'planks');
});
test('a machine in trouble close to the bench is set down beside it or on it, never half in the boards', () => {
  for (const name of ['First Buggy', 'Sunday Roadster']) for (const [X, Z, yaw] of [[DECK.hx + 2, DECK.hz + 1, 2], [-DECK.hx - 1, 0, 0], [0, DECK.hz + 2, 1.5], [FOOT - 2, -5, 3], [-DECK.hx + 1, -DECK.hz + 1, 4]]) {
    const s = start(name), wide = Math.max(...s.b.parts.flatMap(p => cells(p).map(c => Math.hypot(c[0], c[2])))) + 1.2, to = setDown([X, 0, Z], yaw, wide); let h = benchGap(to.x, to.z) < wide ? 0 : -99; for (let u = -4; u <= 4; u += 2) for (let w = -4; w <= 4; w += 2) h = Math.max(h, floorAt(to.x + u, to.z + w));
    s.sim.respawn([to.x, h + standing(s.b.parts) + 0.6, to.z], to.yaw); s.run(1); const a = s.main(); assert.ok(qrot(a.q, [0, 1, 0])[1] > 0.9, `${name} at ${X}, ${Z}`); s.run(5, { drive: 1 }); const b = s.main(); assert.ok(Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]) > 8, `${name} set down at ${to.x}, ${to.z} got no further than ${b.p}`); s.sim.free();
  }
});
test('the tracks out of the meadow are where the wider land expects them', () => {
  assert.deepEqual(EXITS.map(e => [e.pts[0], e.pts.at(-1)]), [[[52, -4], [190, 0]], [[20, -98], [40, -186]], [[-90, -36], [-186, -52]], [[0, 85], [-6, 186]]]);
});
