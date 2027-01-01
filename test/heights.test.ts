import test from 'node:test';
import assert from 'node:assert/strict';
import { Build, liftNeeded } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { Ladder, MARKS, heightOf, meaning, upThere } from '../src/heights.ts';
import { PLAYERS } from '../src/players.ts';
import { planOf } from '../src/rocketfacts.ts';
import { isBooster } from '../src/rocketparts.ts';
import { GRAVITY, H, Sim, idle } from '../src/sim.ts';
import { BIG, END, LOW, above, airAt, bendAt, breathOf, fall, floatAt, pullAt, relief, roundSpeed } from '../src/thinair.ts';
import { RAPIER, start } from './util.ts';
import type { V3 } from '../src/math.ts';

const near = (a: number, b: number, by: number, what = '') => assert.ok(Math.abs(a - b) <= by, `${what} ${a} is not ${b} ± ${by}`), len = (v: V3) => Math.hypot(...v);
/** Flies a rocket, one stage after the other, and says how high it got. */
function ascend(b: Build): { top: number; plan: number; leans: boolean } {
  const sim = new Sim(RAPIER), m = compile(b.parts), p = planOf(m)!, held = new Set<string>(); sim.spawn(m, [0, liftNeeded(b.parts) + 0.03, 0]); let k = 0, next = 0.3, top = 0;
  for (let t = 0; t < 200; t += H) {
    const list = p.stages[k]?.motors; if (list && t >= next) { for (const q of list) if (!isBooster(q.id)) held.add(q.channel); else if (!sim.rockets.lit.has(q.uid) && sim.rockets.has(q) > 0) sim.rockets.press(q.channel); if (list.every(q => (isBooster(q.id) ? sim.rockets.has(q) : sim.rockets.left(q)) <= 0)) { k++; next = t + 0.15; } }
    const i = idle() as unknown as Record<string, number>; for (const c of held) i[c] = 1; sim.step(i as never); const o = sim.bodies[sim.m!.main], y = o.worldCom().y; assert.ok(Number.isFinite(y)); top = Math.max(top, y); if (k >= p.stages.length && o.linvel().y < -5) break;
  }
  sim.free(); return { top, plan: p.high[1], leans: p.leans };
}
const needle = () => { const b = new Build(); b.load(PLAYERS.find(p => p.name === 'Sky Needle')!.json()); return b; };

test('near the ground nothing at all changes, and above that everything changes smoothly and only one way', () => {
  for (const y of [-50, 0, 100, 480, LOW]) { assert.equal(airAt(y), 1); assert.equal(pullAt(y), 1); assert.equal(bendAt(y), 0); assert.deepEqual(fall([3, 4, 5], y, 20, H), [3, 4 - 20 * H, 5]); }
  for (let y = LOW; y < 30000; y += 10) for (const f of [airAt, pullAt]) { const a = f(y), b = f(y + 10); assert.ok(b <= a && a - b < 0.005, `${y}`); }
  assert.equal(airAt(END), 0); assert.ok(pullAt(50000) > 0.05);
});
test('the bend of the ground turns a speed and never adds to it', () => {
  let v: V3 = [250, 120, -90], y = 11000; const g = 20, h = 1 / 2000, worth = () => len(v) ** 2 / 2 + g * BIG * Math.log(BIG + above(y)), was = worth(), ups: number[] = [];
  for (let i = 0; i < 60 / h && y > LOW + 1200; i++) { v = fall(v, y, g, h); y += v[1] * h; ups.push(y); } near(worth() / was, 1, 0.002);
});
test('what the physics engine pulls down by itself falls just the same', () => { const v: V3 = [30, 80, 5], a = fall(v, 6000, 20, H), b = relief(v, 6000, 20, H); near(b[1] - 20 * H, a[1], 1e-9); assert.equal(b[0], a[0]); });
test('however fast it is, it comes back', () => { for (const fast of [100, 200, 400]) { let y = 500, top = 0, v: V3 = [0, fast, 0], t = 0; while (y >= 500 && t < 2000) { v = fall(v, y, 20, 0.01); y += v[1] * 0.01; top = Math.max(top, y); t += 0.01; } assert.ok(y < 500 && top < 30000, `${fast}: ${top}`); } });
test('a stage in orbit stays up there, calm and in one piece', () => {
  const b = needle(), sim = new Sim(RAPIER), m = compile(b.parts.filter(p => p.pos[1] >= 67)); sim.spawn(m, [0, 11000, 0]); for (const o of sim.bodies) o.setLinvel({ x: roundSpeed(GRAVITY), y: 0, z: 0 }, true); const n = sim.bodies.length; let was = sim.bodies[m.main].worldCom().y;
  for (let t = 0; t < 60; t += H) { sim.step(idle()); const y = sim.bodies[sim.m!.main].worldCom().y; assert.ok(Math.abs(y - was) < 0.5 && y > 10900 && y < 11300, `${t}: ${y}`); was = y; } assert.equal(sim.bodies.length, n); sim.free();
});
test('engines that burn something gasp, electric ones do not, and balloons hold on a little', () => {
  assert.equal(breathOf({ id: 'v8' }, 0.5), 0.5); assert.equal(breathOf({ id: 'bigmotor' }, 0.5), 1); assert.equal(breathOf({ id: 'v8' }, 1), 1); assert.equal(floatAt(10), 1); near(floatAt(50), 1.15 - 50 / 90, 1e-9); assert.equal(floatAt(END), 0);
});
test('a copter and a plane that are set down high up sink, and lower down they do not', () => {
  for (const [name, high, input] of [['Dragonfly', 6000, { a: 1 }], ['Mallard Mk I', 6000, { drive: 1 }]] as const) { const s = start(name); s.sim.spawn(s.m, [0, high, 0]); s.run(25, input); const sunk = high - s.main().p[1]; s.sim.free(); const u = start(name); u.sim.spawn(u.m, [0, 600, 0]); u.run(25, input); const low = 600 - u.main().p[1]; u.sim.free(); assert.ok(sunk > 150 && low < sunk / 2, `${name}: ${sunk} high up, ${low} low down`); }
});
test('Sky Needle gets past the edge of space, about as high as the bench says', () => { const f = ascend(needle()); assert.ok(f.top > END, `${f.top}`); near(f.plan / f.top, 1, 0.16); });
test('a cluster of six boosters under three stages flies about as high as the bench says', () => {
  const o = JSON.parse(needle().serialize()) as { parts: (string | number)[][] }, boost = (x: number, y: number, c: string) => ['booster', x, y, 2, 8, 15, 0, c, 'auto', 0, 5, 5];
  const [tank, a, b] = [[35, 6], [51, 8], [67, 5]].map(([y, n]) => { const q = [...o.parts.find(p => String(p[0]).endsWith('tank') && p[2] === y)!]; q[5] = n; return q; }), part = (id: string, y: number, at: number, c: string) => { const q = [...o.parts.find(p => p[0] === id && p[2] === y)!]; q[2] = at; q[7] = c; return q; };
  tank[2] = 32; a[2] = 39; b[2] = 48; const c = new Build(); c.load(JSON.stringify({ ...o, parts: [...[-5, 0, 5].map(x => boost(x, 0, 'x')), ...[-5, 0, 5].map(x => boost(x, 15, 'fire')), part('bignozzle', 33, 30, 'a'), tank, part('nozzle', 50, 38, 'b'), a, part('smallnozzle', 66, 47, 'c'), b, part('nosecone', 78, 53, 'drive')] }));
  const f = ascend(c); assert.ok(f.top > 3000, `${f.top}`); near(f.plan / f.top, 1, 0.3);
});
test('heights with a name come once on the way up, and again after coming down', () => {
  const l = new Ladder(); assert.equal(l.pass(1199), null); assert.equal(l.pass(1201)?.id, 'peaks'); assert.equal(l.pass(1500), null); assert.equal(l.pass(6000)?.id, 'stars'); l.sink(3000); assert.equal(l.pass(6000), null); l.sink(100); assert.equal(l.pass(1300)?.id, 'peaks'); for (let i = 1; i < MARKS.length; i++) assert.ok(MARKS[i].high > MARKS[i - 1].high);
});
test('the words for it say nothing near the ground, and the height runs on without a step', () => {
  assert.equal(upThere(400), ''); assert.equal(meaning(538), ''); assert.match(upThere(5000), /^air \d+ % · weight \d+ %$/); assert.match(upThere(12000), /^air none/); for (let y = 0; y < 3000; y++) { const d = heightOf(y + 1, 300) - heightOf(y, 300); assert.ok(d > 0 && d < 2); } assert.equal(heightOf(80, 30), 50); assert.equal(heightOf(5000, 300), 5000);
});
