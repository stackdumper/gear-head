import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spec } from '../src/build.ts';
import { soil } from '../src/footing.ts';
import { CLEAR, LAKES, at, waterLevel, planned, roadsIn, sample, setWorld } from '../src/land.ts';
import type { Kind } from '../src/land.ts';
import { greatNames, greatPlaces, placeOfRegion, placesIn, reached } from '../src/places.ts';
import { groundAt } from '../src/world.ts';
import { start } from './util.ts';
import { placesNear, spotsIn, waterNear } from './where.ts';

const around = () => placesNear(7000), exact = (x: number, z: number) => placesIn(x - 1, z - 1, x + 1, z + 1).map(q => q.id);
test('there are places worth going to all over, away from the road, the same whatever was looked at before', () => {
  for (const style of [0, 1, 2]) for (const w of [1, 42]) { setWorld(w, style); const a = JSON.stringify(around()); setWorld(5); around(); setWorld(w, style); placesIn(3000, 3000, 9000, 9000); assert.equal(JSON.stringify(around()), a);
    const all = around(); assert.ok(all.length > 20, `${all.length}`); assert.equal(new Set(all.map(p => p.id)).size, all.length); for (const p of all) { if (p.id === 'hollow' || p.id === 'ridge') continue; sample(p.x, p.z, 2.5, false); if (p.id !== '0,0' && !p.village) assert.ok(at.road > 40, `${p.name} stands on the road`); if (!p.village && p.kind !== LAKES) assert.ok(at.h > at.water, `${p.name} stands in the water`); assert.ok(reached(p, p.x, p.y + p.up + 1, p.z, p.pace)); assert.ok(!reached(p, p.x + p.r + 5, p.y + p.up + 1, p.z, 99)); assert.ok(exact(p.x, p.z).includes(p.id)); } }
  setWorld(1);
});
test('every landmark and every village is a place with a name of its own, dry, and in one piece', () => {
  for (const style of [0, 1, 2]) for (const w of [1, 7]) { setWorld(w, style); const all = greatPlaces(), names = greatNames(); assert.ok(all.length > names.length - 3, `${names.length - all.length} missing`); assert.equal(new Set(names.filter(n => n.village).map(n => n.name)).size, names.filter(n => n.village).length);
    for (const p of all) { sample(p.x, p.z, 2.5, false); assert.ok(at.h > at.water, `${p.name} in world ${w}/${style} is under water`); assert.ok(p.ask && p.flag[1] > 5); if (p.village) for (const b of p.blocks) { const x = p.x + b.at[0], z = p.z + b.at[2]; sample(x, z, 2.5, false); assert.ok(at.road > CLEAR && at.span > CLEAR, `a house of ${p.name} stands on the road`); } } } setWorld(1);
});
test('holding W from the bench brings any ordinary car out onto the open road, in every world', () => {
  for (const [w, style] of [[1, 1], [42, 0], [77, 2]]) { setWorld(w, style); const open = placeOfRegion(0, 0)!; for (const name of ['Sunday Roadster', 'Dune Buggy', 'First Buggy', 'Steam Tractor', 'Homemade 4x4']) { const s = start(name); let there = false; for (let t = 0; t < 40 && !there; t += 0.1) { const { p } = s.run(0.1, { drive: 1 }); there = reached(open, p[0], p[1], p[2], s.speed()); } assert.ok(there, `${name} in world ${w}/${style} got to ${s.main().p}`); } }
  setWorld(1);
});
test('sand and mud hold a car back, the road and the meadow do not', () => {
  setWorld(1); const run = (k: Kind) => { const [x, z] = spotsIn(k, 0.9)[0]; return { ...soil(x, groundAt(x, z), z) }; };
  assert.ok(run('flats').drag < 1.3); setWorld(1, 0); assert.ok(run('desert').drag > 4 && run('desert').hold < 0.8); assert.deepEqual({ ...soil(30, groundAt(30, 30), 30) }, { hold: 1, drag: 1, dust: '#ead8b4' });
  { setWorld(1, 0); const [x, z] = spotsIn('marsh')[0], y = groundAt(x, z), light = { ...soil(x, y, z, 2) }, heavy = { ...soil(x, y, z, 7) }; setWorld(1); assert.ok(light.drag < heavy.drag * 0.6 && light.hold > heavy.hold, 'light on big wheels sinks in least'); }
  const r = roadsIn(-400, -400, 400, 400)[0], n = r.x.length >> 1; assert.equal(soil(r.x[n], r.h[n], r.z[n]).drag, 1);
});
test('a light machine with wide panels floats at the height of the water there, in the sea and in a lake high up, and a heavy crane goes to the bottom', () => {
  for (const style of [1, 0]) { setWorld(1, style); const lake = planned().plan.marks.find(m => m.mark === 'caldera')!, [x, z] = style ? waterNear(7) : waterNear(7, lake.x, lake.z), top = waterLevel(x, z); if (!style) assert.ok(top > 50, `a lake at ${top}`);
  const raft = start('First Buggy', b => { b.clear(); b.place([spec('panel', [0, 1, -3], 0, { n: 9 }), spec('panel', [0, 1, 0], 0, { n: 9 }), spec('panel', [0, 1, 3], 0, { n: 9 }), spec('panel', [0, 2, -2], 0, { n: 9 }), spec('panel', [0, 2, 1], 0, { n: 9 }), spec('v8', [4, 3, 0], 0), spec('seat', [0, 3, 0], 0)]); }), crane = start('Crane Truck'); assert.equal(raft.m.bodies.length, 1); const y = [raft, crane].map(s => { s.sim.respawn([x, top + 2, z]); return s.run(s === crane ? 30 : 12).p[1]; });
  assert.ok(y[0] > top - 1.6 && y[0] < top + 6, `the raft lies at ${y[0]}`); assert.ok(y[1] < top - 5, `the crane lies at ${y[1]}, the water at ${top}`); } setWorld(1);
});
