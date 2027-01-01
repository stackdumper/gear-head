import assert from 'node:assert/strict';
import test from 'node:test';
import { Build, liftNeeded, spec } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { face } from '../src/examples.ts';
import { at, roadsIn, sample, setWorld } from '../src/land.ts';
import { placesIn } from '../src/places.ts';
import { LAYOUT, SIGNS, TOTAL } from '../src/range.ts';
import { RANGE, RANGE_YAW, WAY, fromRange, offRange, onRange } from '../src/rangeground.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { JOBS, PROPS, TREES, groundAt } from '../src/world.ts';
import { RAPIER } from './util.ts';

const x = face('x');
/** A heavy sledge with a gun on it, `u` studs down the range. */
function sledge(u: number, v = 0, tune = 2) {
  const b = new Build(); b.place([...[0, 1, 2, 3, 4, 5].flatMap(i => [0, 1, 2, 3].map(k => spec('ballast', [i, k >> 1, k & 1], 0))), spec('breech', [2, 2, 0], x, { tune }), spec('barrel', [4, 2, 0], x, { n: 6 })]);
  const sim = new Sim(RAPIER), [X, Z] = onRange(u, v); sim.roam.ready(X, Z); sim.spawn(compile(b.parts), [X, groundAt(X, Z) + liftNeeded(b.parts) + 0.05, Z], RANGE_YAW);
  return { sim, run: (sec: number) => { for (let i = 0; i < sec / H; i++) sim.step(idle()); } };
}
test('the range lies level, and away from roads and places in every world', () => {
  for (const w of [1, 2, 3, 7, 19, 42, 77, 123, 999]) { setWorld(w); let near = 1e9; for (let u = -10; u <= RANGE.long; u += 40) for (const v of [-40, 0, 40]) { const [a, b] = onRange(u, v); if (Math.abs(v) < 40) assert.ok(Math.abs(groundAt(a, b)) < 0.05, `world ${w}: ${groundAt(a, b)} high at ${u}`); sample(a, b, 2.5, false); near = Math.min(near, at.road); }
    assert.ok(near > 20, `world ${w}: a road ${near} studs away`); for (const p of placesIn(-700, -200, 0, 700)) assert.ok(p.id === '0,0' || offRange(p.x, p.z) > p.r + 20, `${p.name} is in the way`); }
  setWorld(1); assert.ok(roadsIn(-400, -400, 400, 400).length > 0); const [u, v] = fromRange(...onRange(33, -7)); assert.ok(Math.abs(u - 33) < 1e-9 && Math.abs(v + 7) < 1e-9);
});
test('the way there is free: no tree, skittle or errand on it', () => {
  const off = (a: number, b: number) => Math.min(...WAY.slice(1).map((q, i) => { const p = WAY[i], u = q[0] - p[0], w = q[1] - p[1], t = Math.max(0, Math.min(1, ((a - p[0]) * u + (b - p[1]) * w) / (u * u + w * w))); return Math.hypot(p[0] + u * t - a, p[1] + w * t - b); }));
  for (const t of TREES) assert.ok(off(t.x, t.z) > 5, `a tree ${off(t.x, t.z)} off at ${t.x}, ${t.z}`); for (const p of PROPS) assert.ok(off(p.pos[0], p.pos[2]) > 5, `${p.kind} at ${p.pos}`);
  for (const s of SIGNS) for (const j of JOBS) for (const e of [j.from, j.to]) assert.ok(Math.hypot(e[0] - s.x, e[2] - s.z) > 5, `a sign stands on an errand at ${e}`);
});
test('everything on the range stands by itself, falls when it is hit, stands again when asked, and goes when nobody is near', () => {
  const { sim, run } = sledge(75, -6, 3); assert.equal(sim.range.live.length, 0); run(0.2); const { live } = sim.range; assert.equal(live.length, LAYOUT.reduce((n, s) => n + s.pieces.length, 0)); assert.ok(sim.range.near);
  for (const l of live) l.body.wakeUp(); run(3); assert.deepEqual([...sim.range.down], []);
  for (const l of live) { const t = l.body.translation(); assert.ok(Math.hypot(t.x - l.rest[0], t.y - l.rest[1], t.z - l.rest[2]) < 0.3, `${l.s.name} does not stand still`); }
  sim.guns.fire('fire'); run(5); assert.ok(sim.range.down.has('tower') && sim.range.news.some(n => n.of.id === 'tower'), 'the tower still stands');
  const bodies = sim.world.bodies.len(); assert.ok(sim.range.again()); assert.equal(sim.range.down.size, 0); run(0.1); assert.ok(sim.world.bodies.len() <= bodies);
  sim.respawn([0, 5, 0], 0); run(0.3); assert.equal(sim.range.live.length, 0); assert.ok(!sim.range.near);
});
test('a solid shell knocks the last and biggest board over', () => {
  const { sim, run } = sledge(300, 0); run(0.3); sim.guns.fire('fire'); run(3); assert.ok(sim.range.down.has('t330'), `down: ${[...sim.range.down]}`); assert.equal(TOTAL, 6);
});
