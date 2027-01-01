import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parcel, whole } from '../src/ahead.ts';
import { CLEAR, KINDS, SEA, TILE, at, landAt, waterLevel, lie, numberOf, planks, roadsIn, sample, setWorld, styleOf, tile, waterAt, wetNear, world } from '../src/land.ts';
import { countries } from '../src/names.ts';
import { SORTS, plants } from '../src/plants.ts';
import { setDown } from '../src/rescue.ts';
import { leadsTo, network } from '../src/roads.ts';
import { idle } from '../src/sim.ts';
import { DEFAULT, STYLES } from '../src/styles.ts';
import { HEIGHTS, SIZE, frame, groundAt, hills } from '../src/world.ts';
import { liftNeeded } from '../src/build.ts';
import { fresh } from './shelf.ts';
import { start } from './util.ts';

const finger = () => { let s = 0; for (let i = 0; i < 1500; i++) { const h = sample(((i * 7919) % 36000) - 18000, ((i * 104729) % 36000) - 18000, 2.5, false); s = (Math.imul(s, 31) + Math.round(h * 1000) + Math.round(at.water * 100)) | 0; } return s; };
test('the same number and style is the same land, whatever was looked at before, and any other is another land', () => {
  const all = STYLES.map((_, style) => { setWorld(1, style); return finger(); }); setWorld(1); const a = finger(); for (let i = 0; i < 300; i++) sample(9000 - i * 50, i * 40, 2.5); assert.equal(finger(), a); assert.equal(a, all[DEFAULT]); const b = fresh(() => { setWorld(2); const b = finger(); setWorld(1); assert.equal(finger(), a); return b; }); assert.equal(new Set([...all, b]).size, STYLES.length + 1);
  assert.deepEqual(all, [243715364, -536920119, -353654791], 'world 1 has changed: players share worlds by number and style, so that must be on purpose');
});
test('what is kept about a world is never mistaken for another one, nor for one from before there were styles', () => {
  const ids = new Set<number>(); for (const n of [1, 2, 999999]) for (let s = 0; s < STYLES.length; s++) { setWorld(n, s); assert.ok(world() > 999999); ids.add(world()); assert.equal(numberOf(), n); assert.equal(styleOf(), s); } assert.equal(ids.size, 3 * STYLES.length); setWorld(1);
});
test('a plan that was made on another thread gives just the same land and the same roads', () => {
  for (const style of [0, 2]) { setWorld(3, style); const a = fresh(finger), road = () => roadsIn(-3000, -3000, 3000, 3000).map(r => [r.id, r.x[9], r.h[9]].join()), b = road(); setWorld(1); setWorld(3, style, whole(structuredClone(parcel(3, style)), 3, style)); assert.equal(finger(), a); assert.deepEqual(road(), b); } setWorld(1);
});
test('a world has many kinds of country, and their names are all different', () => {
  for (let style = 0; style < STYLES.length; style++) for (const n of [1, 77]) { setWorld(n, style); const seen = new Set<number>(); for (let x = -19000; x < 19000; x += 700) for (let z = -19000; z < 19000; z += 700) { sample(x, z, 40, false); if (at.water > at.h) continue; lie(); seen.add(at.kind); } assert.ok(seen.size >= 6, `${n}/${style}: only ${[...seen].map(k => KINDS[k])}`); const all = countries().map(c => c.name); assert.ok(all.length > 10); assert.equal(new Set(all).size, all.length); } setWorld(1);
});
test('the meadow joins the wide land without a step, in every world', () => {
  for (const [n, style] of [[1, 0], [1, 1], [5, 2]]) { setWorld(n, style); for (let i = 0; i <= 120; i++) for (const s of [-1, 1]) for (const flip of [false, true]) {
    const a = i * 2.5 - SIZE / 2, e = (s * SIZE) / 2, p = (d: number) => (flip ? groundAt(e + s * d, a) : groundAt(a, e + s * d)); assert.ok(Math.abs(p(0) - p(0.01)) < 0.02); assert.ok(Math.abs(p(2.5) - 2 * p(0) + p(-2.5)) < 1.6, `a kink of ${p(2.5) - 2 * p(0) + p(-2.5)} at ${a}, ${e}`); } }
  setWorld(1); assert.equal(HEIGHTS.length, 121 * 121); assert.ok(Math.abs(hills(150, 0) - groundAt(150, 0)) < 3);
});
test('the level of water is there to ask for anywhere, and it is wet where that is above the ground', () => {
  for (let style = 0; style < STYLES.length; style++) { setWorld(1, style); let sea = 0, high = 0; for (let i = 0; i < 4000; i++) { const x = ((i * 7919) % 36000) - 18000, z = ((i * 104729) % 36000) - 18000, h = sample(x, z, 2.5, false), w = at.water; if (w <= h) continue; assert.ok(Math.abs(waterLevel(x, z) - w) < 2.5 || waterLevel(x, z) < landAt(x, z) + 3, `${w} or ${waterLevel(x, z)} at ${x}, ${z}`); const y = waterAt(x, z); if (y === null) continue; assert.ok(y > landAt(x, z)); assert.ok(wetNear(x, z, x, z)); if (Math.abs(y - SEA) < 0.01) sea++; else if (y > SEA + 3) high++; }
    assert.ok(sea > 100 && high > 3, `style ${style}: ${sea} in the sea, ${high} in rivers and lakes`); assert.equal(waterAt(40, 60), null); } setWorld(1);
});
test('squares of ground share their edges exactly', () => {
  const N = 31; for (const [i, j] of [[5, 5], [-20, 7], [30, -41], [1, 2]]) { const a = tile(i, j), b = tile(i + 1, j), c = tile(i, j + 1); for (let k = 0; k < N; k++) { assert.equal(a[(N - 1) * N + k], b[k]); assert.equal(a[k * N + N - 1], c[k * N]); } assert.equal(landAt(i * TILE, j * TILE), a[0]); }
});
test('roads lead from the meadow to all sides, are never too steep, and lie on the ground or on a bridge over dry feet', () => {
  let over = 0, seen = 0, all = 0; for (const [n, style] of [[1, 0], [1, 1], [9, 1], [1234, 2]]) { setWorld(n, style); assert.deepEqual([...new Set(network().ways.flatMap(w => [w.from, w.to]).map(s => network().stops[s]).filter(s => s.kind === 'exit').map(s => s.n))].sort(), [0, 1, 2, 3]);
    for (const r of roadsIn(-7000, -7000, 7000, 7000)) { let run = 0; for (let k = r.lead + 1; k < r.x.length - 1; k++) {
      const step = Math.hypot(r.x[k + 1] - r.x[k], r.z[k + 1] - r.z[k]), grade = Math.abs(r.h[k + 1] - r.h[k]) / step; all++; if (grade > 0.2) over++; assert.ok(grade < 0.45, `${n}/${style} ${r.id} climbs ${grade}`); assert.ok(step < 30); run = r.bridge[k] ? run + step : 0; assert.ok(run < 1000, `${n}/${style} ${r.id}: a bridge without an end`);
      if (!r.bridge[k] && !r.bridge[k - 1]) { seen++; const y = landAt(r.x[k], r.z[k]); assert.ok(Math.abs(y - r.h[k]) < 4, `${n}/${style} ${r.id}: the road is at ${r.h[k]} and the ground at ${y}`); assert.ok(waterLevel(r.x[k], r.z[k]) < y, `${n}/${style} ${r.id} is under water at ${r.x[k]}, ${r.z[k]}`); } }
      for (const p of planks(r)) assert.ok(p.y > waterLevel(p.x, p.z) + 1.5, `${n}/${style} ${r.id}: a bridge in the water`); } }
  assert.ok(seen > 5000 && over / all < 0.01, `${over} of ${all} too steep`); setWorld(1);
});
test('most villages have a road, every sign knows where it goes, and a road goes on where the last piece of it ended', () => {
  for (const [n, style] of [[1, 0], [1, 1], [1, 2], [7, 1]]) { setWorld(n, style); const { villages, apart } = network(); assert.ok(villages.length >= 15, `${villages.length}`); if (style < 2) assert.ok(apart <= 3, `${apart} without a road`);
    for (const r of roadsIn(-5000, -5000, 5000, 5000)) { const q = r.next; if (q) { assert.equal(r.x.at(-1), q.x[0]); assert.equal(r.h.at(-1), q.h[0]); assert.ok(!r.last && !q.first); } for (const back of [false, true]) { const to = leadsTo(r, back); if (to) assert.ok(to.far > 0 && to.stop.kind !== 'fork'); } } } setWorld(1);
});
test('no tree stands on a road, in the water or in the meadow', () => {
  let many = 0; for (const s of SORTS) plants(s, -2500, -2500, 2500, 2500, (x, y, z) => { many++; if (many % 7) return; sample(x, z, 2.5, false); assert.ok(Math.min(at.road, at.span) > CLEAR + (s.low ? 2 : 4) && y > waterLevel(x, z) - 1 && Math.max(Math.abs(x), Math.abs(z)) > SIZE / 2); }); assert.ok(many > 5000);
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
  assert.ok(most < 60, `${most} squares at once`);
});
