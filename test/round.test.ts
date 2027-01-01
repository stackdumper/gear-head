import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Chart } from '../src/chart.ts';
import { CLEAR, SEA, at, landAt, planks, roadsIn, sample, setWorld, tile } from '../src/land.ts';
import { padsNow } from '../src/pads.ts';
import { hollowOf, placeBeside, placesIn, reached, ridgeOf } from '../src/places.ts';
import { SORTS, fences, gone, plants, poles, signs, spot } from '../src/plants.ts';
import { HALF, Onward, ROUND, apart, beside, onto, short, turn } from '../src/round.ts';
import { Ruts } from '../src/ruts.ts';
import { softAt } from '../src/soft.ts';
import { TILE, frame, groundAt } from '../src/world.ts';
import { start } from './util.ts';

// All of this has to hold for any land that comes round, however it is made.
const WORLDS = [1, 42, 777], all = (f: (w: number) => void) => { for (const w of WORLDS) { setWorld(w); f(w); } setWorld(1); };
const ONCE: [number, number][] = [[ROUND, 0], [-ROUND, 0], [0, ROUND], [0, -ROUND], [ROUND, -ROUND], [3 * ROUND, 2 * ROUND]];
/** Places near the far side, along both axes and in the corner, and some anywhere. */
const spots = (n: number) => Array.from({ length: n }, (_, i): [number, number] => { const a = ((i * 7919) % 900) - 450 + 0.25 * (i % 7), b = ((i * 104729) % ROUND) - HALF + 0.5; return i % 4 === 0 ? [onto(HALF + a), b] : i % 4 === 1 ? [b, onto(HALF + a)] : i % 4 === 2 ? [onto(HALF + a), onto(HALF + b % 400)] : [b, ((i * 7919 * 31) % ROUND) - HALF]; });

test('numbers come round, and every difference goes the short way', () => {
  assert.equal(onto(0), 0); assert.equal(onto(HALF), -HALF); assert.equal(onto(-HALF), -HALF); assert.equal(onto(ROUND * 3 + 5.25), 5.25); assert.equal(onto(-ROUND - 7), -7); assert.equal(short(ROUND - 100), -100); assert.equal(short(-ROUND + 100), 100);
  assert.equal(apart(HALF - 30, 0, -HALF + 10, 30), 50); assert.equal(beside(-HALF + 10, HALF - 5), HALF + 10); assert.equal(beside(10, 3 * ROUND), 3 * ROUND + 10); for (const n of [9, 10]) { const seen = new Set<number>(); for (let i = -25; i < 25; i++) { const k = turn(i, n); assert.ok(k >= -n / 2 && k < n / 2 && (i - k) % n === 0); seen.add(k); } assert.equal(seen.size, n); }
  for (const grid of [TILE, 128, 2.5, 10, 480, 640]) assert.equal(ROUND % grid, 0, `a grid of ${grid}`);
  const o = new Onward(); o.go(12288, 0); assert.equal(o.x, 12288); o.go(-24576, 0); assert.equal(o.x, ROUND - 24576); o.go(-12288, 0); assert.equal(o.x, ROUND - 12288); o.go(0, 0); assert.equal(o.x, ROUND); o.go(0, 0); assert.equal(o.x, ROUND);
});
test('the land is the same again after one trip round: height, colour, roads, mud and solid ground', () => all(w => {
  spots(160).forEach(([x, z], i) => { const look = (x: number, z: number) => { const h = sample(x, z, i % 3 ? 2.5 : 80); return [h, at.r, at.g, at.b, at.rockR, at.sandy, at.road, at.span, at.soft, at.kind]; }, a = look(x, z); for (const [dx, dz] of ONCE) { assert.deepEqual(look(x + dx, z + dz), a, `world ${w} at ${x}, ${z}`); if (i < 40) { assert.equal(landAt(x + dx, z + dz), landAt(x, z)); assert.equal(softAt(x + dx, z + dz), softAt(x, z)); } } });
  const n = ROUND / TILE; assert.equal(tile(n / 2, 3), tile(-n / 2, 3));
}));
test('there is no step in the land where it comes round, neither in height nor in colour', () => all(w => {
  for (const flip of [false, true]) for (const cell of [2.5, 20, 80, 160]) { let across = 0, beside = 0; const see = (d: number, along: number) => { const h = flip ? sample(along, HALF + d, cell) : sample(HALF + d, along, cell); return [h, at.r * 200, at.g * 200, at.b * 200]; };
    for (let i = 0; i < 300; i++) { const along = Math.round((((i * 9973) % ROUND) - HALF) / cell) * cell, [a, b, c, d] = [-1.5, -0.5, 0.5, 1.5].map(k => see(k * cell, along)), gap = (p: number[], q: number[]) => Math.max(...p.map((v, k) => Math.abs(v - q[k]))); across += gap(b, c); beside += (gap(a, b) + gap(c, d)) / 2; const near = gap(see(-0.001, along), see(0.001, along)); assert.ok(near < 0.15, `world ${w}: a step of ${near} at ${along}`); }
    assert.ok(across < beside * 1.45 + 30 /* one cliff along the line makes it a third more; a real step is found just above */, `world ${w}, on a grid of ${cell}: ${across} across, ${beside} beside it`); }
}));
test('roads that cross to the other side meet there, and the ground carries them', () => all(w => {
  let crossings = 0; for (const flip of [false, true]) for (let m = -HALF; m < HALF; m += 2400) {
    const box = (d: number): [number, number, number, number] => (flip ? [m, d - 900, m + 2400, d + 900] : [d - 900, m, d + 900, m + 2400]), a = roadsIn(...box(HALF)), b = roadsIn(...box(-HALF)), off = flip ? [0, ROUND] : [ROUND, 0], name = (x: number, z: number) => `${Math.round(onto(x) * 100)},${Math.round(onto(z) * 100)}`;
    assert.deepEqual(new Set(a.map(r => name(r.x[9], r.z[9]))), new Set(b.map(r => name(r.x[9], r.z[9]))), 'the same roads from either side');
    for (const r of a) { const q = b.find(q => q.root === r.root)!; assert.ok(Math.abs(q.x[5] + off[0] - r.x[5]) < 1e-6 && Math.abs(q.z[5] + off[1] - r.z[5]) < 1e-6); const V = flip ? r.z : r.x;
      for (let k = 0; k < V.length - 1; k++) if ((V[k] < HALF) !== (V[k + 1] < HALF)) { crossings++; for (let i = Math.max(1, k - 3); i <= Math.min(V.length - 2, k + 3); i++) { sample(r.x[i], r.z[i], 2.5, false); assert.ok(Math.min(at.road, at.span) < 1, `world ${w}: ${r.id} has gone`); if (!r.bridge[i] && !r.bridge[i - 1]) assert.ok(Math.abs(landAt(r.x[i], r.z[i]) - r.h[i]) < 1.5, `world ${w}: ${r.id} is ${landAt(r.x[i], r.z[i]) - r.h[i]} off the ground`); } } } }
  assert.ok(crossings > 6, `world ${w}: only ${crossings} roads cross`);
}));
test('what stands on the land is the same from both sides: trees, places, tracks, bridges, poles and fences', () => all(() => {
  const list = (x0: number, z0: number) => { const out: string[] = [], note = (kind: string) => (x: number, y: number, z: number) => { if (x >= x0 && x < x0 + 600 && z >= z0 && z < z0 + 600) out.push(`${kind} ${(x - x0).toFixed(3)} ${y.toFixed(3)} ${(z - z0).toFixed(3)}`); }; SORTS.forEach((s, i) => plants(s, x0, z0, x0 + 600, z0 + 600, note(`plant${i}`))); for (const r of roadsIn(x0, z0, x0 + 600, z0 + 600)) { poles(r, note('pole')); fences(r, note('fence')); signs(r, note('sign')); for (const p of planks(r)) { note('plank')(p.x, p.y, p.z); p.legs.forEach(l => note('leg')(l.x, l.foot, l.z)); } } return out.sort(); };
  let many = 0; for (const m of [-17000, -9000, 400, 8300]) { const a = list(HALF - 300, m), b = list(-HALF - 300, m), c = list(m, HALF - 300), d = list(m, -HALF - 300); assert.deepEqual(a, b); assert.deepEqual(c, d); many += a.length + c.length; } assert.ok(many > 200);
  const near = (x: number) => placesIn(x - 3000, -HALF - 3000, x + 3000, -HALF + 3000), a = near(HALF), b = near(-HALF); assert.ok(a.length > 3); assert.deepEqual(a.map(p => p.id).sort(), b.map(p => p.id).sort()); assert.equal(new Set(a.map(p => p.id)).size, a.length, 'none of them twice');
  for (const p of a) { const q = b.find(o => o.id === p.id)!; assert.ok(Math.abs(p.x - q.x - ROUND) < 1e-6); assert.ok(reached(p, q.x, p.y + p.up + 1, q.z, p.pace), 'there is there, by either number'); }
}));
test('home, the hollow, the ridge and the landing pads are there again after one trip round', () => all(() => {
  for (const p of [hollowOf(), ridgeOf()]) { if (!p) continue; const q = placesIn(p.x + ROUND - 5, p.z - 5, p.x + ROUND + 5, p.z + 5); assert.ok(q.some(o => o.id === p.id)); assert.equal(placeBeside(p, 2 * ROUND + 50, -ROUND).x, p.x + 2 * ROUND); }
  assert.ok(placesIn(ROUND + 300, -50, ROUND + 360, 50).some(p => p.id === '0,0')); for (const p of padsNow()) assert.equal(landAt(p.x + ROUND, p.z - ROUND), landAt(p.x, p.z)); for (const [x, z] of [[10, 30], [-95, 3], [60, -60]]) assert.ok(Math.abs(landAt(x + ROUND, z) - groundAt(x, z)) < 1e-4);
}));
test('what was knocked over is down from whichever side somebody comes, and ruts stay', () => {
  setWorld(1); let t: number[] | null = null; plants(SORTS[0], HALF - 2000, 0, HALF, 3000, (x, _, z) => { t ??= [x, z]; }); const [x, z] = t!; const there = (dx: number) => { let n = 0; plants(SORTS[0], x + dx - 1, z - 1, x + dx + 1, z + 1, () => { n++; }); return n; };
  assert.equal(there(-ROUND), 1); gone.add(spot(x, z)); assert.equal(there(-ROUND), 0); assert.equal(there(0), 0); assert.equal(there(ROUND), 0); gone.clear();
  let m: number[] | null = null; for (let a = -3000; a < 3000 && !m; a += 7) for (let b = -HALF; b < HALF && !m; b += 611) if (softAt(HALF + a, b) > 0.5 && softAt(HALF + a + 3, b) > 0.5) m = [HALF + a, b]; const r = new Ruts(); r.press(m![0], m![1], 1, 0, 1, 1.5, 0, 0.4, 0.2, 1, 0); assert.ok(r.rut(m![0], m![1]) > 0.1); assert.equal(r.rut(m![0] - ROUND, m![1] + ROUND), r.rut(m![0], m![1]));
});
/** Carries a machine along at this height and speed, and looks at every step for anything that jumps. */
function carry(from: [number, number], v: [number, number], sec: number, up: (x: number, z: number) => number) {
  const s = start('Sunday Roadster'), laps: number[] = [], main = () => s.main().p; let last: number[] | null = null, d = [0, 0], went = [0, 0]; s.sim.onRecentre = (x, z) => { d = [x, z]; laps.push(frame.x, frame.z); };
  s.sim.respawn([from[0], up(from[0], from[1]), from[1]]); s.run(0.05); d = [0, 0]; const most = Math.hypot(...v) / 60 + 0.5;
  s.run(sec, {}, () => { const p = main(), w = [p[0] + frame.x, p[2] + frame.z]; if (last) { const a = p[0] - last[0] - d[0], b = p[2] - last[1] - d[1]; assert.ok(Math.hypot(a, b) < most * 1.3, `it jumped by ${a}, ${b} at ${w}`); went = [went[0] + a, went[1] + b]; } last = [p[0], p[2]]; d = [0, 0];
    const h = up(p[0], p[2]); for (const b of s.sim.bodies) b.setLinvel({ x: v[0], y: (h - p[1]) * 5, z: v[1] }, true); });
  return { s, went, at: () => [main()[0] + frame.x, main()[2] + frame.z], laps };
}
test('something in orbit crosses to the other side without a jump, in both directions and at the corner, and is counted from there', () => {
  for (const [x, z, vx, vz] of [[HALF - 1500, 300, 346, 0], [-HALF + 1500, 300, -346, 0], [-900, HALF - 1500, 0, 346], [HALF - 1200, -HALF + 1200, 245, -245]]) { const c = carry([x, z], [vx, vz], 26, () => 12000), [X, Z] = c.at(); assert.ok(apart(X, Z, x + c.went[0], z + c.went[1]) < 1, 'it is where it went'); assert.ok(Math.hypot(...c.went) > 8000); assert.ok(Math.abs(X) < HALF && Math.abs(Z) < HALF, `it is counted from the bench the short way: ${X}, ${Z}`); }
});
test('a machine on the ground crosses on solid ground, and one that has been once round comes home to its own bench', () => {
  const low = (x: number, z: number) => groundAt(x, z) + 40, c = carry([HALF - 900, 500], [95, 20], 50, low); assert.ok(c.s.sim.roam.count > 4 && c.s.sim.roam.count < 70); const { p } = c.s.main(), { sim } = c.s;
  const hit = sim.world.castRay(new sim.R.Ray({ x: p[0] + 0.013, y: p[1] + 200, z: p[2] + 0.017 }, { x: 0, y: -1, z: 0 }), 900, true, undefined, (2 << 16) | 1); assert.ok(hit, 'there is ground below'); const X = p[0] + frame.x, Z = p[2] + frame.z; assert.ok(Math.abs(p[1] + 200 - hit!.timeOfImpact - groundAt(p[0], p[2])) < 6 && X < 0, `${X}, ${Z}`);
  // From 6,300 studs short of home on the far side, as somebody who has come all the way: home is the home it left.
  const d = carry([ROUND - 6300, 40], [200, 0], 29, low), [x] = d.at(); assert.equal(frame.x, 0); assert.ok(Math.abs(x) < 800, `${x}`); const bench = d.s.sim.props[0].body ?? null; assert.ok(!bench || Math.hypot(bench.translation().x, bench.translation().z) < 1); for (const { def, body } of d.s.sim.props) if (body?.isDynamic()) { const t = body.translation(); assert.ok(Math.hypot(t.x - def.pos[0], t.z - def.pos[2]) < 6, 'everything in the meadow is where it was'); }
  d.s.sim.respawn([0, 3, 0]); assert.ok(Math.abs(d.s.run(1).p[1]) < 3, 'and it stands on the bench');
});
test('an ordinary car drives over the line, on a road', () => {
  let best: { x: number; z: number; yaw: number; h: number } | null = null; for (let w = 1; w < 9 && !best; w++) for (const r of (setWorld(w),  roadsIn(HALF - 400, -HALF, HALF + 400, HALF))) for (let k = 8; k < r.x.length - 12 && !best; k++) if (r.x[k] < HALF - 20 && r.x[k + 3] > HALF - 20 && !r.bridge.slice(k - 2, k + 12).some(Boolean)) best = { x: r.x[k], z: r.z[k], h: r.h[k], yaw: Math.atan2(r.z[k] - r.z[k + 2], r.x[k + 2] - r.x[k]) };
  const s = start('Sunday Roadster'); s.sim.respawn([best!.x, best!.h + 2.5, best!.z], best!.yaw); const { p } = s.run(7, { drive: 1 }), X = p[0] + frame.x, Z = p[2] + frame.z; assert.ok(short(X - HALF) > 10, `it got to ${X}`); sample(X, Z, 2.5, false); assert.ok(p[1] > groundAt(p[0], p[2]) - 0.5 && p[1] < groundAt(p[0], p[2]) + 4); assert.ok(at.road < CLEAR + 60 && groundAt(p[0], p[2]) > SEA);
});
test('the map shows each place once, and home where it is nearest', () => {
  const c = new Chart(); for (const [x, z] of [[0, 0], [HALF, 3000], [HALF - 2000, -HALF]]) { const b = { x0: x - 4000, x1: x + 4000, z0: z - 2600, z1: z + 2600 }; for (let i = 0; i < 50 && c.work(b, 6, 1e9, true); i++); const seen = c.flags(b).filter(p => p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1).map(p => p.id); assert.ok(seen.length > 6); assert.equal(new Set(seen).size, seen.length); }
  const far = { x0: ROUND - 3000, x1: ROUND + 3000, z0: -2000, z1: 2000 }; const hollow = c.flags(far).find(p => p.id === 'hollow')!; assert.ok(hollow.x > ROUND);
});
