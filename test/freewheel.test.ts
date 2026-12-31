import test from 'node:test';
import assert from 'node:assert/strict';
import type { Part, PartSpec } from '../src/build.ts';
import { Build, mirrored, spec } from '../src/build.ts';
import { balance } from '../src/balance.ts';
import { airFacts } from '../src/airfacts.ts';
import { jointHints, lockText, seized, wayBack, wayText } from '../src/controls.ts';
import { turning } from '../src/direction.ts';
import { driven } from '../src/driven.ts';
import { Drive, compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { flatOut } from '../src/flow.ts';
import { RUB, driving, oneWays, senses } from '../src/freewheel.ts';
import { LOW } from '../src/gearbox.ts';
import type { V3 } from '../src/math.ts';
import { ROTS } from '../src/math.ts';
import { PARTS, orientations, signature } from '../src/parts.ts';
import { propose } from '../src/placement.ts';
import { pull, rated } from '../src/power.ts';
import { H } from '../src/sim.ts';
import { car, road } from './boxcar.ts';
import { start } from './util.ts';

const x = face('x'), nx = face('-x'), z = face('z'), nz = face('-z');
const put = (b: Build, ...l: PartSpec[]) => { for (const p of l) { const why = b.blocked(p); assert.equal(why, null, `${p.id} ${p.pos}: ${why}`); b.place([p]); } return b; };
type Road = ReturnType<typeof road>;
const ways = (r: Road) => r.sim.ways!.list.map(f => { const w = r.sim.drive!.speeds(), s = r.sim.ways!.sense.get(f.part.uid)!; return { uid: f.part.uid, into: w[f.into] * s, out: w[f.out] * s, on: !!r.sim.drive!.clutches.get(f.part.uid), t: r.sim.ways!.torque.get(f.part.uid) ?? 0 }; });
const along = (r: Road) => r.sim.bodies[r.sim.m!.main].linvel().x;
/** One engine on a frame, then a freewheel, then a shaft with a big gear on it. */
const bench = (engine: string, more: PartSpec[] = []) => put(new Build(), spec('beam', [-3, 1, 0], x, { n: 9 }), spec('beam', [-3, 2, 0], z, { n: 1 }), spec(engine, [0, 2, 0], x), spec('freewheel', [-1, 2, 0], nx), spec('axle', [-5, 2, 0], x, { n: 4 }), spec('gear24', [-5, 2, 0], x), ...more);
/** Two engines on one shaft, one of them behind a freewheel. */
const two = (a: string, b: string) => put(new Build(), spec('beam', [-6, 1, 0], x, { n: 15 }), spec(a, [-Math.max(...PARTS[a].cells.map(c => c[0] + 1)), 2, 0], x), spec('freewheel', [0, 2, 0], nx), spec(b, [1, 2, 0], x));

test('one stud, light, with a key of its own, and six ways round that all differ', () => {
  const d = PARTS.freewheel; assert.equal(d.cells.length, 1); assert.ok(d.mass < 1); assert.equal(d.channels![0], 'z'); assert.equal(d.tune!.initial, 0); assert.ok(d.desc.includes('winch')); assert.equal(orientations(d).length, 6); assert.equal(orientations(PARTS.clutch).length, 3);
  assert.notEqual(signature(d, x), signature(d, nx)); const m = mirrored(spec('freewheel', [0, 0, 2], z)); assert.deepEqual(ROTS[m.rot][0], [0, 0, -1]);
});
test('while it drives, both sides turn at exactly the same speed, whichever way the car and its engine point', () => {
  for (const turned of [false, true]) {
    const b = car(['bigmotor'], ['freewheel']); if (turned) for (const p of b.parts) if (p.id === 'bigmotor') p.spin = 'auto'; if (turned) { const e = b.parts.find(p => p.id === 'bigmotor')!; b.remove([e.uid]); put(b, spec('bigmotor', [0, 2, 0], nx)); }
    const r = road(b); assert.deepEqual(r.m.notes, []); r.run(1); r.run(0.3, { drive: 1 }); let worst = 0, on = 0, n = 0; r.run(2, { drive: 1 }, () => { const [w] = ways(r); n++; if (w.on) { on++; worst = Math.max(worst, Math.abs(w.into - w.out)); } });
    assert.ok(along(r) > 8, `${along(r)}`); assert.equal(on, n); assert.ok(worst < 1e-9, `${worst}`); assert.ok(ways(r)[0].t > 100); assert.equal(wayText(r.sim), 'Driving');
  }
});
test('it goes as fast as a plain shaft would', () => { const far = (box: string[]) => { const r = road(car(['bigmotor'], box)); r.run(1); r.run(4, { drive: 1 }); return along(r); }; const a = far([]), b = far(['freewheel']); assert.ok(Math.abs(a - b) < a * 0.01, `${a} ${b}`); });
test('off the pedal the car runs ahead of its motor, and nothing but a little friction goes through', () => {
  const roll = (box: string[]) => { const r = road(car(['emotor'], box)); r.run(1); r.run(3, { drive: 1 }); const v0 = along(r); r.run(0.2); let most = 0; r.run(4, {}, () => { for (const w of ways(r)) most = Math.max(most, w.out > 1 ? Math.abs(w.t) : 0); }); return { r, v0, v: along(r), most }; };
  const free = roll(['freewheel']), fast = roll([]); assert.ok(free.most <= RUB + 1e-6, `${free.most}`); assert.ok(free.v >= fast.v, `${free.v} ${fast.v}`); const [w] = ways(free.r); assert.ok(w.out > 5 && Math.abs(w.into) < 0.5, JSON.stringify(w)); assert.equal(wayText(free.r.sim), 'Running free');
  let flips = 0, was = false; free.r.run(3, { drive: 1 }, () => { const [q] = ways(free.r); if (q.on !== was) flips++; was = q.on; }); assert.equal(flips, 1, 'it takes hold once and stays'); assert.ok(along(free.r) > free.v);
});
test('S goes nowhere while it is open, the driver hears why, and locked it drives back', () => {
  const r = road(car(['bigmotor'], ['freewheel'])); r.run(1); assert.equal(r.sim.locks(r.m.parts.find(p => p.id === 'freewheel')!), false); r.run(2, { drive: -1 }); assert.ok(Math.abs(along(r)) < 0.3, `${along(r)}`); assert.ok(ways(r)[0].into < -20, 'the motor itself does turn back'); assert.match(wayBack(r.sim)!, /Press Z to lock it/);
  assert.ok(jointHints(r.sim, []).some(h => h[0] === 'Z' && h[1] === 'freewheel open')); r.run(1); assert.equal(r.sim.toggleClutch('z').length, 1); r.run(1); assert.equal(r.sim.closing.size, 0); assert.equal(wayText(r.sim), 'Locked'); assert.equal(wayBack(r.sim), null); assert.equal(seized(r.sim), false);
  r.run(2, { drive: -1 }); assert.ok(along(r) < -5, `${along(r)}`); const [w] = ways(r); assert.ok(Math.abs(w.into - w.out) < 1e-9 && w.t < -50); r.sim.toggleClutch('z'); r.run(2, { drive: 1 }); r.run(1.5, { drive: 1 }); assert.ok(along(r) > 3); assert.equal(lockText(r.sim), null);
});
test('locking while the car runs far ahead slips first, and jolts nobody', () => {
  const go = (lock: boolean) => { const r = road(car(['bigmotor'], ['freewheel'])); r.run(1); r.run(5, { drive: 1 }); r.run(0.5); r.jolt = 0; if (lock) { r.sim.toggleClutch('z'); assert.equal(r.sim.closing.size, 1); } r.run(1); assert.equal(r.sim.closing.size, 0); assert.deepEqual(r.broke, []); return r; };
  const open = go(false), shut = go(true); assert.ok(shut.jolt < open.jolt + 0.5, `${shut.jolt} g, open ${open.jolt} g`); const [w] = ways(shut); assert.ok(Math.abs(w.into - w.out) < 1e-9 && w.into > 5); shut.sim.respawn([0, 302, 0]); shut.run(0.5); assert.equal(shut.sim.locks(shut.m.parts.find(p => p.id === 'freewheel')!), true, 'still locked after being set upright');
});
test('two engines with different top speeds: at every speed the pull is at least that of the better one alone', () => {
  for (const [a, b] of [['v12', 'bigmotor'], ['bigmotor', 'v12'], ['v8', 'emotor'], ['steam', 'emotor']]) {
    const r = road(two(a, b)), { sim } = r, f = sim.ways!.list[0]; sim.m!.nodes[f.out].inertia = 5000; sim.drive!.rebuild(); r.run(1.5, { drive: 1 }); const s = sim.ways!.sense.get(f.part.uid)!, [ea, eb] = [a, b].map(id => sim.engines.find(e => e.part.id === id)!), top = rated(ea).speed * 0.97;
    for (let w = 1; w < top; w += top / 25) { let sum = 0; for (let i = 0; i < 40; i++) { const v = sim.drive!.speeds(), D = sim.drive!; v[f.out] = w * s; v[f.into] = Math.min(v[f.into] * s, w) * s; D.adopt(v); r.run(H, { drive: 1 }); sum = ea.give + ways(r)[0].t; } const end = ways(r)[0].out, best = Math.max(...[ea, eb].map(e => Math.min(pull(e, w), pull(e, end)))); assert.ok(sum >= best * 0.985 - RUB - 2, `${a}+${b} at ${w.toFixed(0)}: ${sum.toFixed(0)} against ${best.toFixed(0)}`); }
  }
});
test('no energy comes from nowhere: shafts left alone only ever slow down, whatever is locked or opened', () => {
  const b = bench('emotor', [spec('beam', [-3, 3, 0], z, { n: 1 }), spec('axle', [-5, 4, 0], x, { n: 2 }), spec('gear8', [-5, 4, 0], x), spec('freewheel', [-3, 4, 0], x), spec('axle', [-2, 4, 0], x, { n: 5 }), spec('beam', [-1, 4, 0], z, { n: 1 }), spec('gear8', [2, 4, 0], x)]); const r = road(b), { sim } = r; assert.equal(sim.ways!.list.length, 2);
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, energy = () => sim.drive!.speeds().reduce((t, w, i) => t + sim.m!.nodes[i].inertia * w * w, 0);
  for (let k = 0; k < 25; k++) { sim.drive!.adopt(sim.m!.nodes.map(() => (rnd() - 0.5) * 120)); let was = energy(); for (let i = 0; i < 60; i++) { if (rnd() < 0.05) sim.toggleClutch('z'); r.run(H); const now = energy(); assert.ok(now <= was * (1 + 1e-9) + 1e-9, `${was} to ${now}`); was = now; } }
});
test('no chatter where a faster engine leaves a slower one behind, not even held right at that speed', () => {
  const r = road(two('v12', 'bigmotor')), { sim } = r, f = sim.ways!.list[0]; let flips = 0, was = true; const look = () => { const on = !!sim.drive!.clutches.get(f.part.uid); if (on !== was) flips++; was = on; };
  r.run(6, { drive: 1 }, look); assert.ok(ways(r)[0].out > 75 && !was); assert.ok(flips <= 2, `${flips}`); flips = 0; const s = sim.ways!.sense.get(f.part.uid)!, hold = rated({ part: { id: 'bigmotor' } as Part, road: true }).speed;
  for (let i = 0; i < 600; i++) { const v = sim.drive!.speeds(); v[f.out] = (hold - 0.3 + 0.6 * i / 600) * s; if (was) v[f.into] = v[f.out]; sim.drive!.adopt(v); r.run(H, { drive: 1 }, look); } assert.ok(flips <= 6, `${flips} changes in five seconds`);
});
test('a freewheel behind every engine, with a gearbox: smooth, whole, and as strong as without', () => {
  const run = (list: string[]) => { const b = car(['four'], ['gearbox', ...list], { more: [...(list.length ? [spec('freewheel', [2, 2, 0], nx)] : [spec('axle', [2, 2, 0], x, { n: 1 })]), spec('bigmotor', [3, 2, 0], x)] }), r = road(b, 'realistic'); r.run(1); r.jolt = 0; let flips = 0; const st = new Map<number, boolean>(); for (let g = 0; g < 3; g++) { r.run(1.5, { drive: 1 }, () => { for (const w of ways(r)) { if (st.has(w.uid) && st.get(w.uid) !== w.on) flips++; st.set(w.uid, w.on); } }); r.sim.shift(1); } return { r, v: along(r), flips }; };
  const a = run([]), b = run(['freewheel']); assert.deepEqual(b.r.broke, []); assert.ok(b.v > a.v * 0.97, `${b.v} ${a.v}`); assert.ok(b.r.jolt < a.r.jolt + 0.15, `${b.r.jolt} ${a.r.jolt}`); assert.ok(b.flips < 24, `${b.flips}`);
});

// ---- which way is forwards ------------------------------------------------------------------------------------
test('W gets through in every gear, reverse as well, and the automatic can turn the car back', () => {
  for (const order of [['gearbox', 'freewheel'], ['freewheel', 'gearbox']]) { const r = road(car(['petrol'], order)); r.run(1); r.sim.shift(-1); r.run(2.5, { drive: 1 }); assert.ok(along(r) < -2, `${order}: ${along(r)}`); r.run(1, { brake: true }); for (let i = 0; i < 2; i++) r.sim.shift(1); r.run(2.5, { drive: 1 }); assert.ok(along(r) > 4, `${order}: ${along(r)}`); }
  for (const order of [['autobox', 'freewheel'], ['freewheel', 'autobox']]) { const r = road(car(['four'], order)); assert.deepEqual(r.m.notes, []); r.run(1); r.run(2.5, { drive: -1 }); assert.ok(along(r) < -2, `${order}: ${along(r)}`); r.run(8, { drive: 1 }); assert.ok(along(r) > 15 && r.sim.shifter.self > 1, `${order}: ${along(r)}`); }
});
test('gears that turn a shaft the other way are taken into account', () => {
  const list = (more: PartSpec[]) => { const m = compile(more.map((p, uid) => ({ ...p, uid }))), D = new Drive(m), e = turning(m, D, [1, 0, 0], [0, 0, 0]); return { m, e, f: oneWays(m)[0], s: senses(m, D.gears, e) }; };
  const a = list([spec('emotor', [0, 2, 0], x), spec('freewheel', [-1, 2, 0], nx)]), b = list([spec('emotor', [0, 2, 0], x), spec('gear16', [-1, 2, 0], x), spec('gear16', [-1, 4, 0], x), spec('freewheel', [-2, 4, 0], nx)]); assert.equal(a.s.get(a.f.part.uid), a.e[0].sign); assert.equal(b.s.get(b.f.part.uid), -b.e[0].sign);
});
test('the arrow lands pointing away from an engine, and towards wheels that have none', () => {
  const b = put(new Build(), spec('emotor', [0, 2, 0], x)), hit = (id: string, cell: V3, normal: V3) => ({ t: 0, point: cell, part: b.parts.find(p => p.id === id)!, cell, normal, rim: false }), tool = { id: 'freewheel', n: 1, color: 0, turn: 0 };
  const p = propose(b, tool, hit('emotor', [1, 2, 0], [1, 0, 0])); assert.equal(p.why, null); assert.deepEqual(ROTS[p.part.rot][0], [1, 0, 0]); const q = propose(b, tool, hit('emotor', [0, 2, 0], [-1, 0, 0])); assert.deepEqual(ROTS[q.part.rot][0], [-1, 0, 0]);
  put(b, spec('axle', [-6, 2, 0], x, { n: 3 }), spec('wheelM', [-6, 2, 0], x)); const w = propose(b, tool, hit('axle', [-4, 2, 0], [1, 0, 0])); assert.equal(w.why, null); assert.deepEqual(ROTS[w.part.rot][0], [-1, 0, 0]); assert.match(propose(b, tool, hit('axle', [-5, 2, 0], [0, 1, 0])).why!, /freewheel goes at the end/);
});

// ---- beyond cars ---------------------------------------------------------------------------------------------------
test('with nothing on its yellow side it keeps a shaft from running back, and lets it turn forwards', () => {
  const b = put(new Build(), spec('beam', [-2, 1, 0], x, { n: 8 }), spec('emotor', [0, 2, 0], x), spec('freewheel', [2, 2, 0], nx), spec('axle', [-4, 2, 0], x, { n: 4 }), spec('beam', [-2, 2, 0], z, { n: 1 }), spec('gear24', [-4, 2, 0], x)), r = road(b), { sim } = r; assert.deepEqual(r.m.notes.filter(n => b.parts.find(p => p.uid === n.uid)!.id === 'freewheel'), []); assert.equal(oneWays(r.m)[0].stop, true);
  const e = sim.engines[0], way = () => sim.drive!.speeds()[e.node] * e.sign; r.run(1, { drive: 1 }); assert.ok(way() > 40, `${way()}`); r.run(2, { drive: -1 }); assert.ok(Math.abs(way()) < 0.02, `${way()}`); assert.match(wayBack(sim)!, /turning back/); assert.equal(seized(sim), false); r.run(1, { drive: 1 }); assert.ok(way() > 40); sim.toggleClutch('z'); r.run(1); assert.equal(way(), 0, 'locked it holds the shaft');
});
test('a mill keeps turning when its engine stops', () => {
  const r = road(bench('emotor')); r.run(2, { drive: 1 }); r.run(3); const [w] = ways(r); assert.ok(w.out > 20 && w.into < w.out - 5, JSON.stringify(w));
});

// ---- everything that works out drive ----------------------------------------------------------------------------------
test('the figures on the bench follow the engines that really drive', () => {
  const look = (b: Build) => { const m = compile(b.parts), D = new Drive(m), at = balance(b.parts, () => false), runs = turning(m, D, [1, 0, 0], at.at); return { m, D, runs, flat: flatOut(m, D, runs), facts: () => airFacts(m, D, runs, at, [1, 0, 0]) }; }, b = two('v12', 'bigmotor'), a = look(b), f = oneWays(a.m)[0], top = (id: string) => rated({ part: { id } as Part, road: true }).speed;
  assert.ok(Math.abs(a.flat[f.out].speed - top('v12')) < 1 && Math.abs(a.flat[f.into].speed - top('bigmotor')) < 1, JSON.stringify(a.flat)); assert.ok(Math.abs(a.flat[f.out].pull - 1990) < 1, `${a.flat[f.out].pull}`); assert.ok(Math.abs(a.flat[f.into].pull - 650) < 1, 'held on its own side the V12 cannot reach it');
  const c = look(car(['v12'], ['gearbox', 'freewheel'])), d = look(car(['v12'], ['gearbox'])), ce = c.facts().top!.each, de = d.facts().top!.each; assert.equal(ce.length, 4); ce.forEach((v, i) => assert.ok(Math.abs(v - de[i]) < de[i] * 0.02, `${ce} ${de}`)); assert.ok(driving(c.m, c.D, c.runs[0].node).dof < c.D.dof);
});
test('top speed: the slower motor behind a freewheel does not hold the car back, on the bench or on the road', () => {
  const make = (id: string) => car(['v12'], ['lowrange'], { tune: 0, more: [spec(id, [3, 2, 0], id === 'axle' ? x : nx, { n: 1 }), spec('bigmotor', [4, 2, 0], x)] }), seen = (id: string) => { const b = make(id), m = compile(b.parts), at = balance(b.parts, () => false), D = new Drive(m), r = road(b); r.run(1); r.run(14, { drive: 1 }); return { road: along(r), head: airFacts(m, D, turning(m, D, [1, 0, 0], at.at), at, [1, 0, 0], LOW).top!.speed }; };
  const a = seen('axle'), b = seen('freewheel'); assert.ok(b.road > a.road * 1.04, `${b.road} ${a.road}`); assert.ok(b.head > a.head * 1.04, `${b.head} ${a.head}`); assert.ok(Math.abs(b.head - b.road) < b.road * 0.12, `${b.head} said, ${b.road} on the road`);
});
test('an engine that the wheels can run away from does not forbid a low gear', () => {
  const low = (boxes: string[]) => { const r = road(car(['petrol'], boxes)); r.run(1); for (let i = 0; i < 3; i++) { r.run(2, { drive: 1 }); r.sim.shift(1); } r.run(3, { drive: 1 }); r.sim.shift(-1); r.sim.shift(-1); return r.sim.shift(-1); }; assert.equal(low(['sixspeed']), false); assert.equal(low(['freewheel', 'sixspeed']), true);
});
test('strain and drive messages see through it', () => {
  const r = road(car(['bigmotor'], ['freewheel'])); r.run(1); r.run(1.5, { drive: 1 }); const d = driven(r.sim); assert.equal(d.pulls, true); assert.equal(d.on.size, 2); const shaft = r.s.bonds.filter(b => b.kind === 'shaft'), [near, far] = [1, 0].map(k => shaft.filter(b => (k ? b.at[0] > -3 : b.at[0] < -3)).reduce((m, b) => Math.max(m, b.load), 0)); assert.ok(near > 0.03 && Math.abs(near - far) < near * 0.35, `${near} ${far}`);
});
test('the bench says when it can never pass drive, and is quiet otherwise', () => {
  const told = (b: Build) => compile(b.parts).notes.filter(n => b.parts.find(p => p.uid === n.uid)?.id === 'freewheel').map(n => n.text), turnIt = (b: Build) => { const f = b.parts.find(p => p.id === 'freewheel')!; b.remove([f.uid]); return put(b, spec('freewheel', f.pos, f.rot === x ? nx : x)); };
  assert.deepEqual(told(car(['bigmotor'], ['freewheel'])), []); assert.deepEqual(told(car(['v12'], ['freewheel', 'gearbox'])), []); assert.deepEqual(told(two('v12', 'bigmotor')), []); assert.deepEqual(told(turnIt(two('v12', 'bigmotor'))), [], 'then the V12 is the one that can be left behind');
  const wrong = told(turnIt(car(['bigmotor'], ['freewheel']))); assert.equal(wrong.length, 1); assert.match(wrong[0], /wrong way round.*Turn it round/); const early = car(['bigmotor'], ['freewheel']); early.parts = early.parts.filter(p => p.id !== 'bigmotor'); assert.deepEqual(told(early), []);
  const lone = car(['bigmotor'], ['freewheel']); lone.parts = lone.parts.filter(p => p.id !== 'axle' || p.pos[0] !== -7); assert.match(told(lone)[0], /Nothing is joined to its orange side/);
  const held = bench('emotor'); assert.deepEqual(told(held), []); const past = put(new Build(), spec('emotor', [0, 2, 0], x), spec('freewheel', [-3, 2, 0], nx), spec('axle', [-2, 2, 0], x, { n: 2 }), spec('axle', [-6, 2, 0], x, { n: 3 }), spec('gear8', [-2, 2, 0], x), spec('gear8', [-4, 2, 0], x), spec('axle', [-5, 3, 0], x, { n: 5 }), spec('gear8', [-2, 3, 0], x), spec('gear8', [-4, 3, 0], x)); assert.match(told(past)[0], /together with/);
  for (const e of EXAMPLES) { const b = new Build(); b.load(e.json()); assert.deepEqual(told(b), []); }
});

// ---- saving --------------------------------------------------------------------------------------------------------------
test('it survives saving with its key and how it starts; machines without one are untouched', () => {
  const b = car(['bigmotor'], ['freewheel']); Object.assign(b.parts.find(p => p.id === 'freewheel')!, { channel: 'x', tune: 1 }); const json = b.serialize(), c = new Build(); c.load(json); assert.equal(c.serialize(), json); const p = c.parts.find(q => q.id === 'freewheel')!; assert.deepEqual([p.channel, p.tune], ['x', 1]); const r = road(c); assert.equal(r.sim.locks(p), true); r.run(1); r.run(2, { drive: -1 }); assert.ok(along(r) < -5);
  const s = start('First Buggy'); assert.equal(s.sim.ways!.own, null); assert.equal(driving(s.m, s.sim.drive!), s.sim.drive, 'not even worked out');
});
