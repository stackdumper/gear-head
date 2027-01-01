import assert from 'node:assert/strict';
import { test } from 'node:test';
import { plan } from '../src/plan.ts';
import { STYLES } from '../src/styles.ts';
import { country, terrain } from '../src/terrain.ts';
import type { Terrain } from '../src/terrain.ts';

/**
 * The land round home was a wide plain once, and everything good lay minutes away. These figures keep it lively, in every style and not only on average: how much the height changes within 180 studs,
 * in every direction out of the meadow, and what stands on the horizon for somebody at the bench. The plain had 12 to 14 in the middle, where at least `MIDDLE` is asked for now.
 */
const WORLDS = [1, 2, 5, 7, 42], WAYS = 24, MIDDLE = 45, EVERY = 20, ways = Array.from({ length: WAYS }, (_, k) => [Math.cos((k / WAYS) * Math.PI * 2), Math.sin((k / WAYS) * Math.PI * 2)]), AROUND = Array.from({ length: 24 }, (_, j) => { const a = ((j % 8) / 8) * Math.PI * 2, r = 60 * (1 + Math.floor(j / 8)); return [Math.cos(a) * r, Math.sin(a) * r]; });
/** The top of the ground or the water. */
const top = (t: Terrain, x: number, z: number) => Math.max(t.sample(x, z, 5, false), t.at.water);
const relief = (t: Terrain, x: number, z: number) => { let low = top(t, x, z), high = low; for (const [u, v] of AROUND) { const h = top(t, x + u, z + v); low = Math.min(low, h); high = Math.max(high, h); } return high - low; };
const middle = (l: number[]) => l.sort((a, b) => a - b)[l.length >> 1];
export interface Look { all: number; ways: number[]; most: number[]; kinds: number[]; rise: number[] }
export function look(t: Terrain): Look {
  const all: number[] = [], out: Look = { all: 0, ways: [], most: [], kinds: [], rise: [] };
  for (const [u, v] of ways) {
    const l: number[] = [], dry: number[] = []; for (let r = 600; r <= 1500; r += 100) { const d = relief(t, u * r, v * r); l.push(d); if (t.sample(u * r, v * r, 5, false) >= t.at.water) dry.push(d); } all.push(...dry); out.most.push(Math.max(...l)); out.ways.push(middle(dry.length > 4 ? dry : [99])); // a way that soon leads out to sea has the sea to show
    const seen = new Set<number>(); for (let r = 300; r <= 3000; r += 75) { t.sample(u * r, v * r, 10); seen.add(country(t)); } out.kinds.push(seen.size);
    let up = 0; for (let r = 600; r <= 5000; r += 40) up = Math.max(up, (t.sample(u * r, v * r, 20, false) - 8) / r); out.rise.push((Math.atan(up) * 180) / Math.PI);
  }
  out.all = middle(all); return out;
}
test('a minute from the gate the land is up and down, whichever way one drives, in every style', () => {
  for (const s of STYLES) for (const n of WORLDS) {
    const { all, ways: each, most, kinds, rise } = look(terrain(plan(n, s))), name = `${s.name}, world ${n}`, list = (l: number[]) => l.map(v => v.toFixed(0)).join(' '); if (process.env.SHOW) console.log(name, 'middle', all.toFixed(0), '| ways', list(each), '| most', Math.min(...most).toFixed(0), '| kinds', list(kinds), '| horizon', list(rise));
    assert.ok(all >= MIDDLE, `${name}: the height changes by only ${all.toFixed(0)} studs within 180`);
    assert.ok(Math.min(...each) >= EVERY, `${name}: one way out is dull: ${list(each)}`); assert.ok(Math.min(...most) >= 35, `${name}: nothing at all to see on one way out: ${list(most)}`);
    assert.ok(Math.min(...kinds) >= 2, `${name}: the same country for 3,000 studs: ${list(kinds)}`); assert.ok(kinds.filter(k => k >= 3).length >= WAYS / 2, `${name}: ${list(kinds)}`);
    assert.ok(rise.filter(d => d > 3.5).length >= 8, `${name}: low horizon: ${list(rise)}`); assert.ok(rise.filter(d => d > 6).length >= 3, `${name}: nothing big to be seen from the bench: ${list(rise)}`);
  }
});
