import test from 'node:test';
import assert from 'node:assert/strict';
import { Chart, SIDE, grain, square, stepFor } from '../src/chart.ts';
import { REGION, roadsIn, setWorld } from '../src/land.ts';
import { placesIn } from '../src/places.ts';

const box = (x: number, z: number, span: number) => ({ x0: x - span / 2, x1: x + span / 2, z0: z - span / 3.1, z1: z + span / 3.1 }), all = (c: Chart, b: ReturnType<typeof box>, step: number, flags = true) => { let n = 0; while (c.work(b, step, 1e9, flags) && n++ < 50); };
const spread = (a: number, b: number) => Math.max(...[0, 8, 16].map(s => Math.abs(((a >> s) & 255) - ((b >> s) & 255))));

test('every zoom step has squares of its own, close to what the map shows', () => { for (let span = 1500; span <= 24000; span *= 1.1) { const k = span / 310, g = grain(stepFor(k)); assert.ok(g / k < 1.2 && k / g < 1.2, `${span}`); } });
test('squares of the map meet without a seam, near home and far from it', () => {
  for (const [u, v] of [[-1, 0], [40, -31], [900, 700]]) for (const step of [0, 4, 7]) {
    const a = square(step, u, v), b = square(step, u + 1, v), c = square(step, u, v + 1); let across = 0, along = 0, in1 = 0, in2 = 0;
    for (let i = 0; i < SIDE; i++) { across += spread(a[i * SIDE + SIDE - 1], b[i * SIDE]); in1 += spread(a[i * SIDE + SIDE - 2], a[i * SIDE + SIDE - 1]) + spread(b[i * SIDE], b[i * SIDE + 1]); along += spread(a[(SIDE - 1) * SIDE + i], c[i]); in2 += spread(a[(SIDE - 2) * SIDE + i], a[(SIDE - 1) * SIDE + i]) + spread(c[i], c[SIDE + i]); }
    assert.ok(across < in1 + 40 && along < in2 + 40, `${u},${v} step ${step}: ${across} ${in1} ${along} ${in2}`); assert.ok(a.every(p => p >>> 24 === 255));
  }
});
test('dragging the map only works out what comes into view, a little at a time, and coarse land comes first', () => {
  const c = new Chart(), b = box(0, 0, 6000), step = stepFor(6000 / 310); let t = 0; const clock = () => (t += 1); assert.ok(c.work(b, step, 3, true, clock)); assert.ok(c.size > 0 && c.size < 6, `${c.size}`); const s = grain(step + 4) * SIDE; assert.ok(c.square(step + 4, Math.floor(0 / s), Math.floor(0 / s)) || c.square(step + 4, -1, -1));
  all(c, b, step); const had = c.size, { version } = c; assert.equal(c.work(b, step, 1e9, true), false); assert.equal(c.version, version); all(c, box(200, 100, 6000), step); assert.ok(c.size - had < had / 5, `${had} ${c.size}`);
});
test('no road and no flag is missing from the map, and it never keeps more than so much', () => {
  const c = new Chart(); for (const [x, z, span] of [[0, 0, 6000], [31000, -17000, 9000]]) {
    const b = box(x, z, span); all(c, b, stepFor(span / 310)); const near = c.around(b).map(([i, j]) => c.region(i, j)!), roads = new Set(near.flatMap(r => r.roads.map(q => q.id))), places = new Set(near.map(r => r.place!.id));
    for (const r of roadsIn(b.x0, b.z0, b.x1, b.z1)) assert.ok(roads.has(r.id), r.id); for (const p of placesIn(b.x0, b.z0, b.x1, b.z1)) assert.ok(places.has(p.id), p.id);
  }
  for (let i = 0; i < 14; i++) all(c, box(i * 5 * REGION, 0, 9000), 6, false); assert.ok(c.size <= 1600, `${c.size}`);
});
test('another world has another map', () => { const c = new Chart(), b = box(0, 0, 1500); all(c, b, 0); const { version } = c; assert.ok(c.size); setWorld(7); assert.equal(c.square(0, 0, 0), undefined); assert.equal(c.size, 0); assert.ok(c.version > version); setWorld(1); });
