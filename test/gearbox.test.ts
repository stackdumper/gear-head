import test from 'node:test';
import assert from 'node:assert/strict';
import { Build, spec } from '../src/build.ts';
import { boxInShort } from '../src/boxcard.ts';
import { Drive, compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { boxOf } from '../src/gearbox.ts';
import { GEARS, PARTS, ratioOf, swapsOf } from '../src/parts.ts';
import { H } from '../src/sim.ts';
import type { Step } from '../src/toughness.ts';
import { car, road } from './boxcar.ts';

const ALL = ['twospeed', 'gearbox', 'sixspeed', 'heavybox', 'autobox', 'lowrange'], near = (a: number, b: number, e: number, why = '') => assert.ok(Math.abs(a - b) <= e, `${why} ${a} should be ${b}`);
/** How fast the far end turns for one turn of the near end. */
const turns = (D: Drive, b: Build, uid: number) => { const e = D.effect(D.m.shaft(b.parts.find(p => PARTS[p.id].engine)!.uid, 0)); return e[D.m.shaft(uid, 1)] / e[D.m.shaft(uid, 0)]; };
const box = (b: Build, id: string) => b.parts.find(p => p.id === id)!;

test('every gearbox turns its far end by exactly the ratio of the gear it is in', () => {
  for (const id of ALL) {
    const { gears, back } = boxOf({ id })!, b = car(['v8'], [id]), D = new Drive(compile(b.parts)), p = box(b, id); assert.ok(gears.every((g, i) => !i || g > gears[i - 1]), `${id} goes up`);
    for (let g = back ? 0 : 1; g <= gears.length; g++) { D.gears.set(p.uid, g); D.rebuild(); near(turns(D, b, p.uid), g ? gears[g - 1] : back!, 1e-12, `${id} ${g}`); assert.equal(ratioOf(boxOf(p)!, g), g ? gears[g - 1] : back); }
  }
});
test('the ends keep to it while driving, to a millionth of a turn', () => {
  for (const id of ALL) { const b = car(['petrol'], [id]), r = road(b), p = box(b, id), D = () => r.sim.drive!; r.run(1); r.run(5, { drive: 1 }, () => { if (Math.round(r.t / H) % 200 === 0) r.sim.shift(1); const w = D().speeds(), k = ratioOf(boxOf(p)!, D().gears.get(p.uid)!); near(w[D().m.shaft(p.uid, 1)], k * w[D().m.shaft(p.uid, 0)], 1e-6, id); }); r.sim.free(); }
});
test('the four-speed gearbox is what it always was, and old machines have it as before', () => {
  assert.deepEqual(GEARS, [-1 / 3, 1 / 3, 1 / 1.8, 1, 1.45]); const d = PARTS.gearbox; assert.equal(d.mass, 1.6); assert.equal(d.cells.length, 2); assert.deepEqual([d.box!.back, ...d.box!.gears], GEARS);
  const old = EXAMPLES.map(e => e.json()).find(j => j.includes('"gearbox"'))!, b = new Build(); b.load(old); const was = b.serialize(); assert.ok(b.parts.some(p => p.id === 'gearbox')); const c = new Build(); c.load(was); assert.equal(c.serialize(), was); assert.deepEqual(compile(b.parts).notes, []);
  const two = car(['v12'], ['gearbox', 'gearbox']), r = road(two), D = r.sim.drive!; for (let g = 0; g < 5; g++) { r.sim.shift(-9); r.sim.shift(g); for (const p of two.parts) if (p.id === 'gearbox') near(turns(D, two, p.uid), GEARS[g], 1e-12); } assert.ok(r.m.notes.some(n => /drive forwards/.test(n.text))); r.sim.free();
});
test('shifting at full power throws nothing about and breaks nothing', () => {
  for (const [eng, id] of [['four', 'twospeed'], ['petrol', 'gearbox'], ['v8', 'sixspeed'], ['v12', 'heavybox'], ['v8', 'autobox']]) {
    const r = road(car([eng], [id])); r.run(1); r.jolt = 0; r.run(12, { drive: 1 }, () => { if (Math.round(r.t / H) % 60 === 0) r.sim.shift(Math.round(r.t / H) % 960 < 480 ? 1 : -1); }); assert.deepEqual(r.broke, [], `${eng} ${id}`); assert.ok(r.jolt < 1.5, `${id} ${r.jolt} g`); r.sim.free();
  }
});
test('it does not go into a gear that would tear the engine apart, and says so', () => {
  const r = road(car(['v8'], ['sixspeed'])); r.run(1); for (let i = 0; i < 4; i++) { r.run(2.5, { drive: 1 }); r.sim.shift(1); } r.run(4, { drive: 1 }); const g = r.sim.gear; let n = 0; while (r.sim.shift(-1)) n++; assert.ok(r.sim.gear > 1 && r.sim.gear <= g, `stopped at ${r.sim.gear}`); assert.match(r.sim.shifter.why, /Too fast/); r.sim.free();
});

/** Lets the automatic drive; every change of gear, and how often it turned back within three seconds. */
function self(eng: string[], secs: number, hill = 0, more: string[] = ['autobox']) {
  const r = road(car(eng, more), 'sturdy', () => hill), list: { t: number; g: number }[] = []; let last = 1; const see = () => { const g = r.sim.shifter.self; if (g !== last) list.push({ t: r.t, g }); last = g; }; r.run(1); r.run(secs, { drive: 1 }, see);
  const quick = () => list.filter((x, i) => i > 1 && Math.sign(x.g - list[i - 1].g) !== Math.sign(list[i - 1].g - list[i - 2].g) && x.t - list[i - 1].t < 3).length; return { r, list, see, quick, get g() { return last; } };
}
test('the automatic goes up through its gears and ends in the fastest one, without hunting', () => {
  for (const [eng, want] of [['petrol', 3], ['four', 4], ['v8', 4]] as const) { const a = self([eng], 30); assert.ok(a.quick() === 0 && a.list.length <= 5, JSON.stringify(a.list)); assert.equal(a.g, want, eng); assert.deepEqual(a.r.broke, []); a.r.sim.free(); }
});
test('the automatic picks the gear that climbs a hill best and keeps it', () => {
  for (const [eng, hill] of [['four', 0.3], ['v8', 0.3], ['emotor', 0.1]] as const) {
    const a = self([eng], 40, hill), v = a.r.speed(); assert.ok(a.list.filter(x => x.t > 12).length <= 2, JSON.stringify(a.list)); let best = 0; a.r.sim.free();
    for (let g = 1; g <= 5; g++) { const b = self([eng], 13, hill); b.r.settle(22, { drive: 1 }, () => { b.r.sim.shifter.mine = 9; if (b.r.sim.shifter.self !== g) b.r.sim.shifter.shift(Math.sign(g - b.r.sim.shifter.self)); }, v); best = Math.max(best, b.r.speed()); b.r.sim.free(); }
    assert.ok(v > best * 0.93, `${eng}: ${v} against ${best}`);
  }
});
test('the automatic is calm when coasting, goes down when braking, and turns back with S', () => {
  const a = self(['v8'], 14), { r } = a, n = a.list.length, top = a.g; r.run(3, {}, a.see); assert.ok(a.list.length <= n + 1, 'coasting'); r.run(6, { drive: -1 }, a.see); assert.ok(a.g < top, `gear ${a.g} after braking`);
  r.run(5, { drive: -1 }, a.see); const v = () => r.sim.bodies[r.m.main].linvel().x; assert.equal(a.g, 0); assert.ok(v() < -4, `backwards ${v()}`); assert.equal(r.sim.shifter.shown()!.says, 'Auto, Reverse'); r.run(6, { drive: 1 }, a.see); assert.ok(a.g > 0 && v() > 4, `forwards again ${v()}`); assert.deepEqual(r.broke, []); r.sim.free();
});
test('Q and E take over from the automatic for a while', () => {
  const a = self(['v8'], 10), g = a.g, s = a.r.sim; assert.ok(s.shift(1)); assert.equal(s.shifter.self, g + 1); assert.match(s.shifter.shown()!.says, /your choice/); a.r.run(3, { drive: 1 }); assert.equal(s.shifter.self, g + 1); a.r.run(12, { drive: 1 }); assert.equal(s.shifter.self, g, 'back to its own'); s.free();
});

test('too much for a small box strips its teeth, on Sturdy too, and the message says what to do; the right box holds', () => {
  const pull = (eng: string[], id: string, step: Step) => { const r = road(car(eng, [id], { wheel: 'wheelL' }), step); r.run(1); for (let i = 0; i < 6; i++) r.sim.shift(1); r.run(8, { drive: 1 }, () => {}); const { broke } = r; r.sim.free(); return broke; };
  for (const step of ['sturdy', 'realistic'] as const) {
    assert.match(pull(['v12'], 'twospeed', step)[0] ?? '', /two-speed gearbox stripped its teeth/, step); for (const [eng, id] of [['emotor', 'twospeed'], ['petrol', 'twospeed'], ['v8', 'gearbox'], ['v12', 'sixspeed']]) assert.deepEqual(pull([eng], id, step), [], `${eng} ${id} ${step}`);
    assert.deepEqual(pull(['v12', 'v12', 'v12'], 'heavybox', step), []);
  }
  assert.match(pull(['v12', 'v12', 'v12'], 'gearbox', 'realistic')[0] ?? '', /four-speed gearbox stripped/); assert.deepEqual(pull(['v12', 'v12', 'v12'], 'twospeed', 'off'), []);
  const r = road(car(['v12', 'v12'], ['twospeed'], { wheel: 'wheelL' }), 'realistic'); let why = ''; r.run(1); r.sim.shift(1); for (let i = 0; i < 900 && !why; i++) { r.sim.step({ drive: 1, steer: 0, brake: false } as never); why = r.s.after()?.why ?? ''; } assert.match(why, /N m.*stronger one/); r.sim.free();
});
test('a stripped box no longer carries anything, and the rest drives on', () => {
  const r = road(car(['v12', 'v12'], ['twospeed'], { wheel: 'wheelL' }), 'realistic'); r.run(1); r.sim.shift(1); r.run(8, { drive: 1 }); assert.equal(r.broke.length, 1); assert.ok(!r.s.bonds.some(b => b.kind === 'box')); const v = r.speed(); r.run(2, { drive: 1 }); assert.ok(r.speed() < v + 0.5); r.sim.free();
});

test('two boxes together: their ratios multiply, Q and E move both, and only one turns back', () => {
  const b = car(['v8'], ['twospeed', 'sixspeed']), r = road(b), D = r.sim.drive!, all = () => turns(D, b, box(b, 'twospeed').uid) * turns(D, b, box(b, 'sixspeed').uid), shown = () => r.sim.shifter.shown()!.says;
  near(all(), 0.4 / 3, 1e-9); assert.equal(shown(), '1 of 6'); r.sim.shift(1); near(all(), 0.5, 1e-9); r.sim.shift(1); near(all(), 0.7, 1e-9); r.sim.shift(-9); assert.equal(shown(), 'Reverse'); assert.ok(all() < 0); r.sim.free();
  const c = car(['v12'], ['sixspeed', 'gearbox']), q = road(c), E = q.sim.drive!; q.sim.shift(-1); assert.ok(turns(E, c, box(c, 'sixspeed').uid) * turns(E, c, box(c, 'gearbox').uid) < 0, 'back is back'); q.run(4, { drive: 1 }); assert.ok(q.sim.bodies[q.m.main].linvel().x < -1); q.sim.free();
});
test('the low range has a key of its own, goes with any other box, and crawls up what nothing else climbs', () => {
  const b = car(['petrol'], ['gearbox', 'lowrange']), r = road(b), low = box(b, 'lowrange'), D = r.sim.drive!; assert.equal(low.channel, 'x'); near(turns(D, b, low.uid), 1, 1e-12); r.sim.shift(1); assert.equal(r.sim.shifter.shown()!.says, '2 of 4'); assert.equal(r.sim.shifter.range('x').length, 1); near(turns(D, b, low.uid), 0.25, 1e-12); near(turns(D, b, box(b, 'gearbox').uid), GEARS[2], 1e-12); assert.equal(r.sim.shifter.shown()!.says, '2 of 4, Low'); r.sim.shifter.range('x'); assert.equal(r.sim.shifter.shown()!.low, false);
  r.run(1); r.sim.shift(1); r.run(10, { drive: 1 }); assert.deepEqual(r.sim.shifter.range('x'), []); assert.match(r.sim.shifter.why, /Too fast for Low/); r.sim.free();
  const climb = (tune: number) => { const q = road(car(['petrol'], ['lowrange'], { tune, wheel: 'wheelL' }), 'sturdy', () => 0.45); q.run(1); q.run(30, { drive: 1 }); const h = q.sim.pose(q.m.main).p[1]; q.sim.free(); return h; }, a = climb(0), n = climb(1); assert.ok(a > n + 100, `low ${a}, normal ${n}`);
});

test('one gearbox takes the place of another, longer or shorter, and back again in one step', () => {
  assert.deepEqual([...swapsOf('gearbox')].sort(), ALL.filter(i => i !== 'lowrange').sort());
  for (const from of swapsOf('gearbox')) for (const to of swapsOf(from)) if (from !== to) {
    const b = car(['petrol'], [from]), uid = box(b, from).uid, was = b.serialize(), why = b.exchange([uid], to); assert.equal(why, null, `${from} ${to}`); assert.equal(b.parts.find(p => p.uid === uid)!.id, to); const json = b.serialize(), D = new Drive(compile(b.parts)), wheels = b.parts.filter(p => p.id === 'wheelM' && p.pos[0] < 0), e = D.effect(D.m.shaft(box(b, 'petrol').uid, 0));
    assert.ok(wheels.length === 2 && wheels.every(w => Math.abs(e[D.m.shaft(w.uid, 0)]) > 1e-6), `${from} ${to} still drives`); const c = new Build(); c.load(json); assert.equal(c.serialize(), json); assert.equal(c.parts.length, b.parts.length); b.undo(); assert.equal(b.serialize(), was); b.redo(); assert.equal(b.serialize(), json);
  }
});
test('a box that does not fit in the machine is refused and leaves everything as it was', () => {
  const b = car(['petrol'], ['gearbox'], { more: [spec('ballast', [-4, 3, 0], face('x'))] }), was = b.serialize(); assert.equal(typeof b.exchange([box(b, 'gearbox').uid], 'heavybox'), 'string'); assert.equal(b.serialize(), was);
});
test('all of them come back out of a save with their key and how they start', () => {
  const b = car(['petrol'], ['twospeed', 'lowrange'], { tune: 0 }); assert.ok(b.parts.find(p => p.id === 'lowrange')!.tune === 0); const c = new Build(); c.load(b.serialize()); assert.equal(c.serialize(), b.serialize()); assert.equal(c.parts.find(p => p.id === 'lowrange')!.tune, 0); const r = road(c); assert.equal(r.sim.shifter.shown()!.says, '1 of 2, Low'); r.sim.free(); for (const id of ALL) assert.match(boxInShort(id), /N m.*kg/);
});
test('the bench says when a box is the wrong way round', () => {
  const b = car(['petrol'], ['gearbox']), p = box(b, 'gearbox'); assert.deepEqual(compile(b.parts).notes, []); const q = compile(b.parts.map(x => (x === p ? { ...x, rot: face('x'), pos: [x.pos[0] - 1, x.pos[1], x.pos[2]] as [number, number, number] } : x))); assert.ok(q.notes.some(n => /wrong way round/.test(n.text)));
});
