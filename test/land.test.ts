import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLEAR, DECK_HALF, KINDS, RAIL, SEA, TILE, at, kindOf, landAt, planks, roadsIn, sample, setWorld, stopOf, tile } from '../src/land.ts';
import { SORTS, plants } from '../src/plants.ts';
import { setDown } from '../src/rescue.ts';
import { idle } from '../src/sim.ts';
import { HEIGHTS, SIZE, frame, groundAt, hills } from '../src/world.ts';
import { liftNeeded } from '../src/build.ts';
import { start } from './util.ts';

const finger = () => { let s = 0; for (let i = 0; i < 400; i++) s = (Math.imul(s, 31) + Math.round(sample(((i * 7919) % 9000) - 4500, ((i * 104729) % 9000) - 4500, 2.5, false) * 1000)) | 0; return s; };
test('the same number is the same land, whatever was looked at before, and another number is another land', () => {
  setWorld(1); const a = finger(); for (let i = 0; i < 300; i++) sample(9000 - i * 50, i * 40, 2.5); assert.equal(finger(), a); setWorld(2); const b = finger(); assert.notEqual(a, b); setWorld(1); assert.equal(finger(), a);
  assert.equal(a, 795953250, 'world 1 has changed: players share worlds by number, so that must be on purpose');
});
test('every kind of country lies next to the meadow in every world', () => {
  for (const n of [1, 2, 3, 77, 999999]) { setWorld(n); assert.equal(new Set([-1, 0, 1].flatMap(i => [-1, 0, 1].map(j => kindOf(i, j)))).size, KINDS.length); } setWorld(1);
});
test('the meadow joins the wide land without a step, in every world', () => {
  for (const n of [1, 5]) { setWorld(n); for (let i = 0; i <= 120; i++) for (const s of [-1, 1]) for (const flip of [false, true]) {
    const a = i * 2.5 - SIZE / 2, e = (s * SIZE) / 2, p = (d: number) => (flip ? groundAt(e + s * d, a) : groundAt(a, e + s * d)); assert.ok(Math.abs(p(0) - p(0.01)) < 0.02); assert.ok(Math.abs(p(2.5) - 2 * p(0) + p(-2.5)) < 1.6, `a kink of ${p(2.5) - 2 * p(0) + p(-2.5)} at ${a}, ${e}`); } }
  setWorld(1); assert.equal(HEIGHTS.length, 121 * 121); assert.ok(Math.abs(hills(150, 0) - groundAt(150, 0)) < 3);
});
test('squares of ground share their edges exactly', () => {
  const N = 31; for (const [i, j] of [[5, 5], [-20, 7], [30, -41], [1, 2]]) { const a = tile(i, j), b = tile(i + 1, j), c = tile(i, j + 1); for (let k = 0; k < N; k++) { assert.equal(a[(N - 1) * N + k], b[k]); assert.equal(a[k * N + N - 1], c[k * N]); } assert.equal(landAt(i * TILE, j * TILE), a[0]); }
});
test('roads lead from the meadow to all sides, are never too steep, and lie on the ground or on a bridge over dry feet', () => {
  for (const n of [1, 9, 1234]) { setWorld(n); for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) assert.ok(roadsIn(-200, -200, 200, 200).some(r => r.from.i === 0 && r.from.j === 0 && r.to.i === i && r.to.j === j));
    for (const r of roadsIn(-3000, -3000, 3000, 3000)) { let off = 0, seen = 0; for (let k = r.lead + 1; k < r.x.length - 1; k++) {
      const run = Math.hypot(r.x[k + 1] - r.x[k], r.z[k + 1] - r.z[k]), grade = Math.abs(r.h[k + 1] - r.h[k]) / run; assert.ok(grade < 0.34, `${r.id} climbs ${grade}`); assert.ok(run < 30);
      if (!r.bridge[k] && !r.bridge[k - 1]) { seen++; if (Math.abs(landAt(r.x[k], r.z[k]) - r.h[k]) > 1) off++; } }
      assert.ok(off / seen < 0.06, `${r.id}: ${off} of ${seen} points off the ground`); for (const p of planks(r)) assert.ok(p.y > SEA + 2); } } setWorld(1);
});
test('no tree stands on a road, in the water or in the meadow', () => {
  let many = 0; for (const s of SORTS) plants(s, -2500, -2500, 2500, 2500, (x, y, z) => { many++; if (many % 7) return; sample(x, z, 2.5, false); assert.ok(Math.min(at.road, at.span) > CLEAR + (s.low ? 2 : 4) && y > SEA - 1 && Math.max(Math.abs(x), Math.abs(z)) > SIZE / 2); }); assert.ok(many > 5000);
});
test('a car drives on solid ground anywhere, also so far out that places are counted anew, and comes home', () => {
  const s = start('Sunday Roadster'), up = liftNeeded(s.b.parts), jumps: number[][] = []; s.sim.onRecentre = (x, z) => jumps.push([x, z]);
  s.sim.respawn([2300, groundAt(2300, 700) + up + 1, 700]); let p = s.run(2).p; assert.ok(p[1] > groundAt(p[0], p[2]) - 1 && p[1] < groundAt(p[0], p[2]) + 4, 'it rests on the ground');
  s.sim.respawn([12000, groundAt(12000, -9000) + up + 1, -9000]); p = s.run(2, { drive: 1 }).p;
  assert.equal(jumps.length, 1); assert.ok(frame.x && Math.abs(p[0]) >= 2600 && Math.abs(p[0]) < 9600, `counted from ${frame.x}`); assert.ok(Math.hypot(p[0] + frame.x - 12000, p[2] + frame.z + 9000) < 60, 'it is still where it was'); assert.ok(p[1] > groundAt(p[0], p[2]) - 1 && p[1] < groundAt(p[0], p[2]) + 5);
  const d = setDown(p, 0, 4, false, s.sim); assert.ok(Math.hypot(d.x - p[0], d.z - p[2]) < 30, 'set upright where it stands'); const e = setDown(p, 0, 4, true, s.sim); sample(e.x + frame.x, e.z + frame.z, 2.5, false); assert.ok(at.road < 3, 'and on the second try on the nearest road');
  const home = start('Sunday Roadster'); assert.equal(frame.x, 0); assert.ok(home.run(1).p[1] > -0.5); // a new outing starts from the bench
});
test('at 100 studs a second the ground is always there, and what is behind is taken away', () => {
  const s = start('Sunday Roadster'); s.sim.respawn([400, 60, 400]); let most = 0;
  s.run(40, idle(), () => { const { p } = s.main(), y = groundAt(p[0], p[2]) + 40; for (const b of s.sim.bodies) b.setLinvel({ x: 80, y: (y - p[1]) * 4, z: 60 }, true); most = Math.max(most, s.sim.roam.count); const hit = s.sim.world.castRay(new s.sim.R.Ray({ x: p[0] + 0.013, y: p[1] + 200, z: p[2] + 0.017 }, { x: 0, y: -1, z: 0 }), 900, true, undefined, (2 << 16) | 1); assert.ok(hit, `nothing below ${p}`); });
  assert.ok(most < 60, `${most} squares at once`); const { x } = stopOf(1, 0); assert.ok(x > 900);
});
