import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Build, liftNeeded, spec } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { treeStand } from '../src/breaks.ts';
import { EXAMPLES } from '../src/examples.ts';
import { Keepup } from '../src/keepup.ts';
import type { V3 } from '../src/math.ts';
import { HOLDS, Nose } from '../src/nose.ts';
import type { Ahead, News, Orbits } from '../src/orbit.ts';
import { G, Orbit, ROUND, ahead, beside, follow, needed, noteOrbit, orbitLines, tidyOrbits, turns, wayOf, words } from '../src/orbit.ts';
import { holdsBack } from '../src/rocketfacts.ts';
import { GRAVITY, H, Sim, idle } from '../src/sim.ts';
import { BIG, END, roundSpeed } from '../src/thinair.ts';
import { RAPIER, start } from './util.ts';

const near = (a: number, b: number, by: number, what = '') => assert.ok(Math.abs(a - b) <= by, `${what} ${a} is not ${b} ± ${by}`), C = roundSpeed(G);
const rocket = () => { const b = new Build(); b.load(EXAMPLES.find(e => e.name === 'Round the World')!.json()); return b; };
/** The last stage of the example by itself, going so fast at this height, nose first. */
function aloft(y: number, side: number, rise: number) {
  const m = compile(rocket().parts.filter(p => p.pos[1] >= 50)), sim = new Sim(RAPIER); sim.spawn(m, [0, y, 0]); const t = Math.atan2(side, rise);
  for (const q of sim.bodies) { q.setRotation({ x: 0, y: 0, z: Math.sin(-t / 2), w: Math.cos(t / 2) }, true); q.setLinvel({ x: side, y: rise, z: 0 }, true); }
  const o = sim.bodies[m.main], d = holdsBack(m.bodies[m.main]), kg = o.mass(), holds = { body: d.body / kg, wings: d.wings / kg }; return { sim, m, o, holds, y: () => o.worldCom().y, v: (): V3 => { const v = o.linvel(); return [v.x, v.y, v.z]; } };
}

test('the forecast and the flight itself agree: rising through thin air, going round, and at the speed nothing goes beyond', () => {
  assert.equal(G, GRAVITY); for (const [y, side, rise, secs] of [[3000, 60, 250, 20], [6000, 150, 200, 30], [8000, 200, 170, 40], [10500, 300, 30, 60], [11000, 347, 0, 130], [15000, 350, 100, 250], [20000, 200, 250, 200]]) {
    const s = aloft(y, side, rise), a = ahead(s.y(), [side, rise, 0], false, s.holds), what = `${y}, ${side} along and ${rise} up`; let high = 0, low = Infinity, fast = 0; const path: [number, number][] = []; let far = 0;
    for (let t = 0; t < secs; t += H) { s.sim.step(idle()); const v = s.v(); high = Math.max(high, s.y()); low = Math.min(low, s.y()); fast = Math.max(fast, Math.hypot(...v)); far += Math.hypot(v[0], v[2]) * H; path.push([far, s.y()]); }
    near(a.high, high, high * 0.004, `${what}: highest`); if (a.low > END) near(a.low, low, 40, `${what}: lowest`); if (y === 20000) near(fast, 400, 0.5);
    for (const k of [0.25, 0.5, 0.75]) { const [d, h] = path[Math.floor(path.length * k)], i = a.path.points.findIndex(p => p[0] >= d), p = a.path.points[Math.max(0, i)]; near(p[1], h, Math.max(200, h * 0.03), `${what}: after ${Math.round(d)} studs`); } s.sim.free();
  }
});
test('highest and lowest by rule are those of the path followed step by step', () => {
  for (const [y, side, rise] of [[10500, 330, 0], [11000, 345, 60], [14000, 320, -40], [12000, 360, 20]]) { const a = turns(y, side, rise), p = follow(y, side, rise); near(p.high, a.high, 25); near(p.low, Math.max(a.low, 0), 25); }
  const t = turns(11000, C, 0); near(t.high, 11000, 1); near(t.low, 11000, 1); for (const y of [10200, 11000, 14000]) { const n = needed(y); near(turns(y, n, 0).low, END, 2, `${y}`); assert.ok(n < C); } assert.equal(needed(9000), Infinity);
});
const at = (y: number, side: number, rise: number, pushed = false) => ahead(y, [side, rise, 0], pushed), told = (a: Ahead, o: Partial<Parameters<typeof words>[1]> = {}) => words(a, { y: 11000, pushed: false, level: 0, turner: 'pilot', round: false, laps: 0, last: 0, left: false, dry: false, ...o });
test('it says what is missing, when to stop, and nothing with a hard name', () => {
  assert.equal(at(3000, 0, 200, true).stage, 'up'); assert.equal(at(8000, 100, 240, true).stage, 'more'); assert.equal(at(11000, 250, 5).stage, 'more'); assert.equal(at(11000, 345, 0, true).stage, 'stop'); assert.equal(at(11000, 345, 0).stage, 'round'); assert.equal(at(5000, 50, -80).stage, 'down');
  assert.equal(ahead(11000, [320, 0, 0], true, undefined, 40).stage, 'stop', 'a throttle needs a moment to close'); assert.equal(ahead(11000, [320, 0, 0], false, undefined, 40).stage, 'more'); const a = at(11000, 250, 5); near(a.then[0], 250, 1e-9); near(a.lacks, needed(11000) - 250, 1e-9); assert.match(told(a).text, /^\d+ studs\/s more\. The lowest point is still in the/); assert.equal(told(a).title, 'Burn sideways now');
  assert.match(told(at(8000, 100, 240, true), { y: 8000, pushed: true }).title, /stop burning/); assert.equal(told(at(11000, 345, 0, true), { pushed: true }).title, 'Stop burning now'); assert.equal(told(at(11000, 345, 0), { round: true }).title, "You're in orbit"); assert.match(told(a, { turner: 'none' }).text, /Flight controller/); assert.match(told(a, { level: 1 }).text, /level/); assert.equal(told(a, { dry: true }).title, 'Out of fuel'); assert.match(told(at(5000, 50, -80)).text, /parachute/); assert.doesNotMatch(told(at(5000, 50, -80), { chute: false }).text, /parachute/);
  for (const s of [told(a), told(at(3000, 0, 200)), told(at(11000, 345, 0), { round: true, laps: 2, last: 100 }), told(at(11000, 300, 0), { left: true })]) assert.doesNotMatch(`${s.title} ${s.text}`, /apogee|perigee|delta|prograde|retrograde/i);
});
test('the ways along the axes come round over home, and a slanting one does not', () => {
  assert.deepEqual([wayOf(1, 0), wayOf(0, -1), wayOf(-1, 0), wayOf(0, 1), wayOf(1, -1)], ['east', 'north', 'west', 'south', 'north-east']); near(ROUND, 2 * Math.PI * BIG, 1000);
  near(beside(5000, 0, 340, 0), 0, 1e-6); near(beside(0, -900, 0, -340), 0, 1e-6); near(beside(0, 700, 340, 0), 700, 1e-6); near(beside(0, 0, 300, 30), ROUND / 10, 1e-6); near(beside(0, 0, -300, 30), ROUND / 10, 1e-6);
});
test('an orbit begins with the motors off, counts its laps along the ground, and ends when it dips into the air', () => {
  const go = (steps: [secs: number, low: number, pushed: boolean, up?: number][]) => { const o = new Orbit(), out: News[] = []; for (const [secs, low, pushed, up = 11000] of steps) for (let t = 0; t < secs; t += 0.1) { const n = o.update(0.1, up, [340, 0, 0], low, pushed); if (n) out.push(n); } return { o, out }; }, lap = ROUND / 340;
  assert.deepEqual(go([[20, 10500, true]]).out, []); assert.deepEqual(go([[20, 9900, false]]).out, []); assert.deepEqual(go([[0.4, 10500, false], [1, 10500, true]]).out, []); assert.deepEqual(go([[5, 10500, false]]).out, [{ kind: 'in' }]);
  const r = go([[60, 5000, true], [lap * 2.5, 10500, false]]); assert.deepEqual(r.out.map(n => n.kind), ['in', 'lap', 'lap']); for (const n of r.out) if (n.kind === 'lap') near(n.time, lap, 0.3); assert.equal(r.o.laps, 2);
  const e = go([[lap * 1.2, 10500, false], [2, 9000, true], [3, 9000, false]]).out; assert.deepEqual(e.map(n => n.kind), ['in', 'lap', 'out']); const last = e[2]; assert.ok(last.kind === 'out' && last.laps === 1 && last.burnt); assert.equal(go([[5, 10500, false], [2, END - 5, false]]).o.round, true, 'a stud or two is nothing');
  const back = new Orbit(); let laps = 0; for (let t = 0; t < 400; t += 0.1) if (back.update(0.1, 11000, [t % 40 < 20 ? 340 : -340, 0, 0], 10500, false)?.kind === 'lap') laps++; assert.equal(laps, 0, 'to and fro is no lap');
});
test('the last stage goes round for a lap, and a push backwards ends it', () => {
  const s = aloft(11200, 343, 0), o = new Orbit(), news: string[] = []; let laps = 0; const step = (low?: number) => { s.sim.step(idle()); const v = s.v(), n = o.update(H, s.y(), v, low ?? turns(s.y(), Math.hypot(v[0], v[2]), v[1]).low, false); if (n) news.push(n.kind); if (n?.kind === 'lap') laps = n.laps; };
  for (let t = 0; t < 115; t += H) step(); assert.deepEqual(news, ['in', 'lap']); assert.equal(laps, 1); near(o.far, ROUND, ROUND * 0.1); const v = s.v(); for (const b of s.sim.bodies) b.setLinvel({ x: v[0] * 0.9, y: v[1], z: v[2] * 0.9 }, true); for (let t = 0; t < 1; t += H) step(); assert.equal(news.at(-1), 'out'); s.sim.free();
});
test('high up W leans the nose over as long as it is held, and it stays there when let go', () => {
  const s = aloft(9000, 1, 150), nose = () => s.sim.rockets.heading()!.nose, run = (secs: number, keys = {}) => { for (let t = 0; t < secs; t += H) s.sim.step({ ...idle(), ...keys }); }; assert.equal(s.sim.rockets.turner, 'pilot'); run(1); assert.ok(nose()[1] > 0.99); run(1.5, { drive: 1 }); run(3); const held = nose(); assert.ok(held[0] > 0.3 && held[0] < 0.97, `${held}`); run(6); near(nose()[0], held[0], 0.03); run(6, { drive: 1 }); near(nose()[1], 0, 0.02, 'level'); run(5); near(nose()[0], 1, 0.01); assert.ok(Math.abs(nose()[2]) < 0.01);
  run(9, { drive: -1 }); near(nose()[0], -1, 0.02, 'the other way round'); s.sim.free(); const low = new Nose(); low.keys([0, 1, 0], [1, 0, 0], HOLDS - 1, 1, 0, H); assert.equal(low.aim, null, 'further down everything is as it was');
});
/** Flies like somebody who does what the card says, a little late. */
function byTheCard(lean: number, from: number) {
  const b = rocket(), sim = new Sim(RAPIER), orbit = new Orbit(), had = new Map<unknown, { body: number; wings: number }>(), late: string[] = []; sim.spawn(compile(b.parts), [0, liftNeeded(b.parts) + 0.03, 0]); let title = '', got: { t: number; low: number; fuel: number } | null = null;
  for (let t = 0, n = 0; t < 130 && !got; t += H, n++) {
    const m = sim.m!, r = sim.rockets, o = sim.bodies[m.main], y = o.worldCom().y, l = o.linvel(), v: V3 = [l.x, l.y, l.z], side = Math.hypot(l.x, l.z), mine = r.motors.filter(q => m.bodyOf.get(q.part.uid) === m.main), left = (c: string) => { const q = mine.find(q => q.part.channel === c); return q ? r.left(q.part) : 0; }, stage = (['a', 'b', 'c'] as const).find(c => left(c) > 0), nose = r.heading()?.nose[1] ?? 1, keys = idle(); if (!n) r.press('x');
    if (orbit.update(H, y, v, y < END ? -1 : turns(y, side, l.y).low, r.pushing)?.kind === 'in') got = { t, low: turns(y, side, l.y).low, fuel: stage ? left(stage) : 0 };
    if (n % 12 === 0) { let d = had.get(m); if (!d) had.set(m, d = holdsBack(m.bodies[m.main])); const kg = o.mass(), a = ahead(y, v, r.pushing, { body: d.body / kg, wings: d.wings / kg }); late.push(told(a, { y, pushed: r.pushing, level: nose, turner: r.turner, dry: !stage }).title); if (late.length > 4) title = late.shift()!; }
    const say = y > 2000 ? title : 'Higher first', boosting = mine.some(q => q.part.channel === 'x' && r.has(q.part) > 0); if (say === 'Higher first' ? !boosting : /sideways/.test(say)) { if (stage) keys[stage] = 1; } else for (const c of ['a', 'b', 'c'] as const) if (r.lever[c] > 0) keys[c] = -1;
    keys.drive = say === 'Higher first' ? +(y > from && nose > Math.cos(lean)) : +(nose > 0.02); sim.step(keys);
  } sim.free(); return got;
}
for (const [lean, from] of [[0.7, 5000], [0.5, 6000]]) test(`the rocket in the Garage reaches orbit when it is flown by the card: leaning ${lean} from ${from}`, () => { const g = byTheCard(lean, from); assert.ok(g && g.low > END && g.fuel > 0.02, JSON.stringify(g)); });
test('that rocket has nothing to complain about on the bench, and fits there', () => { const b = rocket(); assert.deepEqual(compile(b.parts).notes, []); const c = new Build(); for (const { uid: _, ...p } of b.parts) { assert.equal(c.blocked(p), null, p.id); c.place([p]); } });
test('what one piece knocks down does not hold up another that has come off it', () => {
  const s = start('First Buggy', b => b.place([spec('beam', [0, 40, 0], 0, { n: 3 })])), { sim } = s; assert.equal(sim.bodies.length > 1, true); s.run(1); const x = 9; sim.breaks.put(treeStand(x, 0, 0, 0.95, 0, 0, 0, 0.4, 3)); const loose = s.m.bodies.findIndex(l => l.some(p => p.id === 'beam' && p.pos[1] === 40)), o = sim.bodies[loose]; assert.ok(loose >= 0 && loose !== s.m.main);
  o.setTranslation({ x: 0, y: 3000, z: 0 }, true); sim.bodies.forEach((b, i) => b.setLinvel({ x: i === loose ? 0 : 20, y: 0, z: 0 }, true)); s.run(0.8, {}, () => assert.ok(Math.abs(o.linvel().x) < 0.5, `${o.linvel().x}`)); assert.equal(sim.breaks.fallen.length, 1);
});
test('the best orbit of each machine is kept, and nonsense is thrown away', () => {
  const all: Orbits = {}; assert.ok(noteOrbit(all, 'A', 0, 30, 10100, 12000)); assert.ok(noteOrbit(all, 'A', 2, 220, 10100.4, 12000)); assert.ok(!noteOrbit(all, 'A', 1, 900, 10100, 12000)); assert.ok(noteOrbit(all, 'B', 3, 330, 10100, 12000)); assert.deepEqual(orbitLines(all).map(o => o.name), ['B', 'A']); assert.equal(orbitLines(all)[1].text, '2 laps, 3:40 minutes, between 10,100 and 12,000 studs high');
  assert.deepEqual(tidyOrbits({ ...all, C: { laps: 1 }, D: null }), all); for (const x of [null, 3, 'x', undefined]) assert.deepEqual(tidyOrbits(x), {});
});
test('faster time is more of the same steps', () => { const k = new Keepup(); let n = 0; for (let i = 0; i < 60; i++) { const d = k.due(1 / 60, 5); n += d; for (let j = 0; j < d; j++) k.done(); k.took(d * 0.01, d); } near(n, 5 / H, 10); });
