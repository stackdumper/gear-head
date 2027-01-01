import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lanes } from '../src/lanes.ts';
import { CELL, N, SEA, STRETCH, plan, planning } from '../src/plan.ts';
import { ROUND, onto } from '../src/round.ts';
import { STYLES } from '../src/styles.ts';
import { terrain } from '../src/terrain.ts';
import { hills, rng } from '../src/world.ts';

const worlds = STYLES.flatMap((s, i) => [1, 2, 7].map(n => ({ name: `${s.name}, world ${n}`, i, n, t: terrain(plan(n, s)) })));
const spots = (seed: number, many: number) => { const R = rng(seed); return Array.from({ length: many }, () => [(R() - 0.5) * ROUND, (R() - 0.5) * ROUND] as const); };
const finger = (t: (typeof worlds)[0]['t']) => { let s = 0; for (const [x, z] of spots(3, 3000)) { s = (Math.imul(s, 31) + Math.round(t.sample(x, z, 2.5) * 1000) + Math.round(t.at.water * 10) + Math.round(t.at.g * 1e4)) | 0; } return s; };

test('the same number is the same land, whatever was asked before, and another number or style is another one', () => {
  const all = worlds.map(w => finger(w.t)); assert.equal(new Set(all).size, all.length); assert.equal(finger(terrain(plan(1, STYLES[0]))), all[0]); const u = terrain(plan(7, STYLES[1])); for (const [x, z] of spots(8, 500)) u.sample(x, z, 40); assert.equal(finger(u), all[5]);
});
test('it comes round exactly after one trip, along both axes', () => {
  for (const { t, name } of worlds) for (const [x0, z0] of spots(4, 300)) { const x = Math.round(x0 * 4) / 4, z = Math.round(z0 * 4) / 4, h = t.sample(x, z, 2.5), w = t.at.water, g = t.at.g; for (const [a, b] of [[1, 0], [0, -1], [-2, 1]]) { assert.equal(t.sample(x + a * ROUND, z + b * ROUND, 2.5), h, name); assert.equal(t.at.water, w); assert.equal(t.at.g, g); } }
});
test('there is no step in it anywhere, not even where it comes round', () => {
  for (const { t, name } of worlds) { let most = 0, where = ''; const go = (x: number, z: number, u: number, v: number) => { let was = t.sample(x, z, 2.5, false); for (let k = 1; k <= 400; k++) { const h = t.sample(x + u * k * 0.05, z + v * k * 0.05, 2.5, false), d = Math.abs(h - was); if (d > most) { most = d; where = `${x + u * k * 0.05}, ${z + v * k * 0.05}`; } was = h; } };
    for (const [x, z] of spots(5, 500)) { go(x, z, 1, 0); go(x, z, 0, 1); } for (let i = 0; i < 60; i++) { go(ROUND / 2 - 10, (i - 30) * 600, 1, 0); go((i - 30) * 600, ROUND / 2 - 10, 0, 1); } assert.ok(most < 1.2, `${name}: ${most.toFixed(2)} studs within a twentieth of one at ${where}`); }
});
test('right beside the meadow it is gentle and dry, and the meadow goes over into it', () => {
  for (const { t, name } of worlds) { let steep = 0, n = 0; for (let a = -700; a <= 700; a += 25) for (let b = -700; b <= 700; b += 25) { const r = Math.sqrt(a * a + b * b); if (r > 700) continue; const h = t.sample(a, b, 2.5, false), w = t.at.water, s = Math.abs(t.sample(a + 8, b, 2.5, false) - h) / 8; if (r > 160 && r < 450) { n++; if (s > 0.25) steep++; assert.ok(s < 0.9, `${name}: ${s} at ${a}, ${b}`); } if (r < 700 && r > 160) assert.ok(w < h || t.at.bank < 1, `${name}: water at ${a}, ${b}`); }
    assert.ok(steep / n < 0.05, `${name}: ${(100 * steep / n).toFixed(1)}% steep`); for (const [x, z] of [[150, 0], [0, 150], [-150, -60], [90, -150]]) assert.ok(Math.abs(t.sample(x, z, 2.5, false) - hills(x, z)) < 0.01, name); }
});
test('rivers never run uphill, and every one of them ends in the sea or in a lake', () => {
  for (const { t: { plan: p }, name } of worlds) { let many = 0; for (let k = 0; k < p.rivers.length; k += STRETCH) assert.ok(p.rivers[k + 8] < 1e-3, `${name}: up by ${p.rivers[k + 8]}`);
    for (let i = 0; i < N * N; i++) { if (!p.river[i]) continue; many++; let k = i, n = 0; while (p.river[k] && n++ < 4000) { const to = p.to[k]; assert.ok(to !== k, `${name}: stops at ${k}`); assert.ok(p.level[to] <= p.level[k] + 1e-3, `${name}: ${p.level[k]} then ${p.level[to]}`); k = to; } assert.ok(n < 4000); assert.ok(p.high[k] < SEA || p.lake[k] && !p.off[k] || p.river[k] === 0 && ending(p, k), `${name}: river ${i} ends on dry land at ${k}`); } assert.ok(many > 150, `${name}: ${many}`); }
});
/** From here the water goes on below ground to the sea or a lake; landmarks stand on such places. */
const ending = (p: ReturnType<typeof plan>, k: number) => { for (let n = 0; n < 4000; n++) { if (p.high[k] < SEA || p.lake[k] && !p.off[k] || p.river[k]) return true; if (p.to[k] === k) return false; k = p.to[k]; } return false; };
test('no water stands above its banks', () => {
  for (const { t, name } of worlds) { // wherever there is water, and none a little way on, the ground there has to be higher than the water was
    let wet = 0, bad = 0, first = ''; for (const [x0, z0] of near(t.plan)) { const h = t.sample(x0, z0, 2.5, false), w = t.at.water; if (w <= h) continue; for (const [u, v] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) { let was = w; for (let d = 1; d < 90; d++) { const g = t.sample(x0 + u * d, z0 + v * d, 2.5, false), q = t.at.water; if (q > g) { was = q; continue; } if (t.at.kind === 3) break; /* it seeps away into a dry bed */ wet++; if (g < was - 0.6) { bad++; first ||= `${g.toFixed(1)} beside ${was.toFixed(1)} at ${Math.round(x0 + u * d)}, ${Math.round(z0 + v * d)}`; } break; } } }
    assert.ok(wet > 500, name); assert.ok(bad / wet < 0.004, `${name}: ${bad} of ${wet}, ${first}`); }
});
function near(p: ReturnType<typeof plan>) { const out: [number, number][] = [], R = rng(6); for (let k = 0; k < 2500; k++) { const o = Math.floor(R() * (p.rivers.length / STRETCH)) * STRETCH, t = R(); out.push([p.rivers[o] + p.rivers[o + 2] * t + (R() - 0.5) * 60, p.rivers[o + 1] + p.rivers[o + 3] * t + (R() - 0.5) * 60]); } for (let i = 0; i < N * N; i++) if (p.lake[i] && p.off[i] < 2 && R() < 0.3) out.push([onto((i % N) * CELL), onto(Math.floor(i / N) * CELL)]); return out; }
test('the plan is made in small steps, and roads find their way between the villages', () => {
  let n = 0; for (const g = planning(3, STYLES[0]); !g.next().done;) n++; assert.ok(n > 60); for (const { t, name, i } of worlds.filter(w => w.n === 1)) { const l = lanes(t); assert.ok(l.villages.length > 9, name); assert.ok(l.ways.length >= (i === 2 ? 9 : 20), `${name}: ${l.ways.length}`); }
});
