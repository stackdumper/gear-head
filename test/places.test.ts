import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spec } from '../src/build.ts';
import { soil } from '../src/footing.ts';
import { KINDS, SEA, at, roadsIn, sample, setWorld } from '../src/land.ts';
import { placeOfRegion, placesIn, reached } from '../src/places.ts';
import { groundAt } from '../src/world.ts';
import { start } from './util.ts';

const eight = () => [-1, 0, 1].flatMap(j => [-1, 0, 1].map(i => placeOfRegion(i, j)));
test('every region has one place worth going to, away from the road, the same whatever was looked at before', () => {
  for (const w of [1, 42]) { setWorld(w); const a = JSON.stringify(eight()); setWorld(5); eight(); setWorld(w); placesIn(3000, 3000, 9000, 9000); assert.equal(JSON.stringify(eight()), a);
    const all = eight(); assert.equal(new Set(all.map(p => p.kind)).size, KINDS.length); for (const p of all) { sample(p.x, p.z, 2.5, false); if (p.id !== '0,0') assert.ok(at.road > 40, `${p.name} stands on the road`); assert.ok(reached(p, p.x, p.y + p.up + 1, p.z, p.pace)); assert.ok(!reached(p, p.x + p.r + 5, p.y + p.up + 1, p.z, 99)); assert.deepEqual(placesIn(p.x - 1, p.z - 1, p.x + 1, p.z + 1).map(q => q.id), [p.id]); } }
  setWorld(1);
});
test('holding W from the bench brings any ordinary car out onto the open road, in every world', () => {
  for (const w of [1, 42, 77]) { setWorld(w); const open = placeOfRegion(0, 0); for (const name of ['Sunday Roadster', 'Dune Buggy', 'First Buggy', 'Steam Tractor', 'Homemade 4x4']) { const s = start(name); let there = false; for (let t = 0; t < 40 && !there; t += 0.1) { const { p } = s.run(0.1, { drive: 1 }); there = reached(open, p[0], p[1], p[2], s.speed()); } assert.ok(there, `${name} in world ${w} got to ${s.main().p}`); } }
  setWorld(1);
});
test('sand and mud hold a car back, the road and the meadow do not', () => {
  setWorld(1); const run = (k: string) => { const p = eight().find(q => KINDS[q.kind] === k)!, x = p.x + 40, z = p.z; return { ...soil(x, groundAt(x, z), z) }; };
  assert.ok(run('desert').drag > 4 && run('desert').hold < 0.8); assert.ok(run('flats').drag < 1); assert.deepEqual({ ...soil(30, groundAt(30, 30), 30) }, { hold: 1, drag: 1, dust: '#ead8b4' });
  { const p = eight().find(q => KINDS[q.kind] === 'marsh')!, x = p.x + 40, y = groundAt(x, p.z), light = { ...soil(x, y, p.z, 2) }, heavy = { ...soil(x, y, p.z, 7) }; assert.ok(light.drag < heavy.drag * 0.6 && light.hold > heavy.hold, 'light on big wheels sinks in least'); }
  const r = roadsIn(-400, -400, 400, 400)[0], n = r.x.length >> 1; assert.equal(soil(r.x[n], r.h[n], r.z[n]).drag, 1);
});
test('a light machine with wide panels floats, and a heavy crane goes to the bottom', () => {
  setWorld(1); const p = eight().find(q => KINDS[q.kind] === 'lakes')!, x = p.x + 40, z = p.z; assert.ok(groundAt(x, z) < SEA - 3);
  const raft = start('First Buggy', b => { b.clear(); b.place([spec('panel', [0, 1, -3], 0, { n: 9 }), spec('panel', [0, 1, 0], 0, { n: 9 }), spec('panel', [0, 1, 3], 0, { n: 9 }), spec('panel', [0, 2, -2], 0, { n: 9 }), spec('panel', [0, 2, 1], 0, { n: 9 }), spec('v8', [4, 3, 0], 0), spec('seat', [0, 3, 0], 0)]); }), crane = start('Crane Truck'); assert.equal(raft.m.bodies.length, 1); const y = [raft, crane].map(s => { s.sim.respawn([x, SEA + 2, z]); return s.run(s === crane ? 30 : 12).p[1]; });
  assert.ok(y[0] > SEA - 1.6, `the raft lies at ${y[0]}`); assert.ok(y[1] < SEA - 8, `the crane lies at ${y[1]}, the ground at ${groundAt(x, z)}`);
});
