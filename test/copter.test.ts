import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { PartSpec } from '../src/build.ts';
import { Build, liftNeeded, spec } from '../src/build.ts';
import { copterHints, flyKeys } from '../src/copterview.ts';
import { compile, pair, sheared } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import type { V3 } from '../src/math.ts';
import { qrot } from '../src/math.ts';
import { PARTS } from '../src/parts.ts';
import type { Column } from '../src/rotors.ts';
import { copterFacts, copterNotes, shareOut } from '../src/rotors.ts';
import type { Input } from '../src/sim.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { Strain } from '../src/strain.ts';
import { RAPIER } from './util.ts';

const X = face('x'), Z = face('z'), UP = face('y');
const made = (l: PartSpec[]) => { const b = new Build(); for (const p of l) { const why = b.blocked(p); assert.equal(why, null, `${p.id} at ${p.pos}: ${why}`); b.place([p]); } return b; };
type Spot = [x: number, z: number, motor?: string, prop?: string];
/** Upright motors with a propeller on each, on beams across one long beam. All blades are as they come out of the box, and so turn the same way. */
function rig(spots: Spot[], more: PartSpec[] = [], motor = 'emotor', prop = 'prop') {
  const l = [spec('beam', [-7, 1, 0], X, { n: 15 })], rows = new Map<number, [number, number]>(); for (const [x, z] of spots) { const r = rows.get(x) ?? [0, 0]; rows.set(x, [Math.min(r[0], z), Math.max(r[1], z)]); }
  for (const [x, [a, b]] of rows) { if (b > 0) l.push(spec('beam', [x, 1, 1], Z, { n: b })); if (a < 0) l.push(spec('beam', [x, 1, a], Z, { n: -a })); }
  for (const [x, z, m = motor, p = prop] of spots) { const high = PARTS[m].cells.reduce((k, c) => Math.max(k, c[0] + 1), 0); l.push(spec(m, [x, 2, z], UP), spec(p, [x, 2 + high, z], UP)); } return made([...l, spec('pilot', [0, 2, 0], X), ...more]);
}
const FOUR: Spot[] = [[6, 4], [6, -4], [-6, 4], [-6, -4]], SIX: Spot[] = [...FOUR, [0, 5], [0, -5]], EIGHT: Spot[] = [[7, 4], [7, -4], [3, 5], [3, -5], [-3, 5], [-3, -5], [-7, 4], [-7, -4]], weights = (from: number, n: number) => Array.from({ length: n }, (_, i) => spec('ballast', [from + i, 2, 0], X));
const player = () => { const b = new Build(); b.load(readFileSync(new URL('./machines/quad.json', import.meta.url), 'utf8')); return b; };
/** As pressing Space does it. */
const dressed = (b: Build) => { const f = copterFacts(compile(b.parts))!; b.rework(new Map([...f.blades].map(([u, tune]) => [u, { ...b.parts.find(p => p.uid === u)!, tune }]))); return b; };
const facts = (b: Build) => copterFacts(compile(b.parts))!;
/** On a flat plate high over the meadow. */
function out(b: Build) {
  const m = compile(b.parts), sim = new Sim(RAPIER); sim.spawn(m, [0, 5, 0]); sim.world.createCollider(RAPIER.ColliderDesc.cuboid(4000, 1, 4000).setTranslation(0, 99, 0).setCollisionGroups((1 << 16) | 0xffff)); sim.world.step(); sim.spawn(m, [0, 100 + liftNeeded(b.parts) + 0.02, 0]);
  const body = () => sim.bodies[sim.m!.bodyOf.get(sim.copter.part!.uid)!], at = (): V3 => { const c = body().worldCom(); return [c.x, c.y, c.z]; }, v = (): V3 => { const u = body().linvel(); return [u.x, u.y, u.z]; }, lean = () => (Math.acos(Math.max(-1, Math.min(1, qrot(sim.pose(sim.m!.bodyOf.get(sim.copter.part!.uid)!).q, [0, 1, 0])[1]))) * 180) / Math.PI;
  const run = (sec: number, i: Partial<Input> = {}, each?: () => void) => { let most = 0; for (let k = 0; k < sec / H; k++) { sim.step({ ...idle(), ...i }); most = Math.max(most, lean()); each?.(); } return most; };
  /** Hands off for a few seconds: how far does it wander, and how far does it lean? */
  const still = (name: string, sec = 4, far = 0.5) => { const a = at(), most = run(sec), b = at(); assert.ok(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) < far && most < 3, `${name}: from ${a} to ${b}, leans ${most}`); assert.equal(sim.copter.mode, 'fly', name); };
  return { sim, m, at, v, lean, run, still, lose: (u: number) => { const p = b.parts.find(q => q.uid === u)!; sim.reform(compile(b.parts, new Set([...b.parts.filter(q => q !== p).map(q => pair(p.uid, q.uid)), sheared([p.pos[0], p.pos[1] - 1, p.pos[2]], 1)]))); } };
}

test("the player's own quad lifts off, hovers, goes where it is told and lands", () => {
  const raw = player(), before = facts(raw); assert.equal(before.lift.lifters.length, 4); assert.equal(before.mirrors, 2); assert.equal(before.trims, 4); const b = dressed(raw), f = facts(b); assert.equal(f.blades.size, 0); assert.ok(f.carries > f.mass * 1.4 && !f.bad, f.says);
  const r = out(b); r.run(1); assert.equal(r.sim.copter.mode, 'rest'); const floor = r.at()[1]; r.run(1, { a: 1 }); r.run(5); assert.ok(r.at()[1] > floor + 4); r.still('hover', 20, 0.15);
  const a = r.at(), lean = r.run(4, { drive: 1 }); assert.ok(r.v()[0] > 20 && lean < 45, `${r.v()}, ${lean}`); assert.ok(r.at()[1] > floor + 3 && Math.abs(r.at()[2] - a[2]) < 1.5); r.run(5); r.still('after W');
  r.run(2, { side: 1 }); assert.ok(r.v()[2] > 8, 'E goes to the right'); r.run(5); r.still('after E'); r.run(2, { drive: -1 }); assert.ok(r.v()[0] < -8); r.run(5); r.still('after S');
  const h = r.at()[1]; r.run(3, { a: 1 }); assert.ok(r.at()[1] > h + 12); r.run(3); r.still('higher'); r.run(1, { steer: 1 }); r.run(2, { drive: 1, steer: 0 }); assert.ok(r.v()[2] < -8, 'A turned it to the left'); r.run(6); r.run(14, { a: -1 }); assert.equal(r.sim.copter.mode, 'rest'); assert.ok(Math.abs(r.at()[1] - floor) < 0.1 && r.lean() < 2);
});
test('three, six and eight propellers, lopsided ones, and big and small together all fly', () => {
  for (const [name, b] of [['three', rig([[6, 4], [6, -4], [-6, 0]])], ['cross', rig([[7, 0], [-7, 0], [0, 5], [0, -5]])], ['six', rig(SIX)], ['eight', rig(EIGHT)], ['lopsided', rig([[6, 4], [6, -4], [-4, 6], [-6, -4], [0, -6]], weights(4, 1))], ['mixed', rig([[6, 4, 'bigmotor', 'propL'], [6, -4, 'bigmotor', 'propL'], [-6, 4], [-6, -4]])], ['petrol', rig(FOUR, [], 'petrol', 'propL')]] as [string, Build][]) {
    const r = out(dressed(b)); r.run(1.2, { a: 1 }); r.run(7); r.still(name); const lean = r.run(3, { drive: 1 }); assert.ok(Math.hypot(r.v()[0], r.v()[2]) > 15 && lean < 50, `${name}: ${r.v()}, ${lean}`); r.run(name === 'petrol' ? 14 : 7); r.still(`${name}, after W`, 3, 1);
  }
});
test('two propellers on one shaft are one thing to it, and both push up', () => {
  const b = rig(SIX.slice(0, 4).map(([x, z]): Spot => [x, z, 'bigmotor'])), top = b.parts.filter(p => p.id === 'prop'); for (const p of top) b.place([spec('prop', [p.pos[0], p.pos[1] + 1, p.pos[2]], UP)]);
  const f = facts(dressed(b)); assert.equal(f.lift.lifters.length, 4); assert.ok(f.lift.lifters.every(l => l.rotors.length === 2)); const r = out(b); r.run(1, { a: 1 }); r.run(6); r.still('double');
});
test('blades that all turn it the same way: it says so, sets them right, and flies even when told not to', () => {
  const b = rig(FOUR), p = b.parts.find(q => q.id === 'pilot')!; for (const q of b.parts) if (q.id === 'prop') q.tune = 6; b.edit(p.uid, { tune: 1 }); const f = facts(b); assert.ok(f.bad && /[Mm]irror/.test(f.says), f.says); assert.equal(f.mirrors, 2); assert.equal(copterNotes(compile(b.parts)).length, 1);
  const r = out(b); r.run(1, { a: 1 }); r.run(8); const spin = Math.abs(r.sim.bodies[0].angvel().y); assert.ok(spin > 0.5, `${spin}`); r.still('round and round'); r.run(3, { drive: 1 }); assert.ok(r.v()[0] > 15 && Math.abs(r.v()[2]) < 3, `W goes the same way however it spins: ${r.v()}`);
  const s = out(dressed(b)); s.run(1, { a: 1 }); s.run(8); assert.ok(Math.abs(s.sim.bodies[0].angvel().y) < 0.02); const json = b.serialize(), c = new Build(); c.load(json); assert.equal(c.serialize(), json);
});
test('six fly on without one propeller, and four come down', () => {
  for (const [spots, stays] of [[SIX, true], [EIGHT, true], [FOUR, false]] as [Spot[], boolean][]) {
    const b = dressed(rig(spots)), r = out(b); r.run(3, { a: 1 }); r.run(4); const h = r.at()[1]; r.lose(b.parts.find(p => p.id === 'prop')!.uid); assert.equal(r.sim.copter.mode, 'fly'); assert.equal(r.sim.copter.lifters.length, spots.length - 1); r.run(10);
    if (stays) { r.still(`${spots.length} less one`); assert.ok(Math.abs(r.at()[1] - h) < 1); } else assert.ok(r.at()[1] < h - 10, `${r.at()[1]} ${h}`);
  }
});
test('too heavy does not fly, and it says what it lifts and weighs; a load makes it slower', () => {
  const heavy = rig(FOUR, [...weights(-4, 4), ...weights(1, 4)]), f = facts(heavy); assert.ok(f.bad && /Too heavy.*lift 1,\d+ kg.*weighs 2,\d+ kg/.test(f.says), f.says); const r = out(dressed(heavy)), y = r.at()[1]; r.run(4, { a: 1 }); assert.ok(r.at()[1] < y + 0.2); assert.ok(r.sim.copter.stuck > 1 && r.sim.copter.able < r.sim.copter.weight);
  const climb = (b: Build) => { const s = out(dressed(b)); s.run(3, { a: 1 }); return s.at()[1]; }; assert.ok(climb(rig(FOUR, weights(-1, 1))) > climb(rig(FOUR, [...weights(-3, 2), ...weights(2, 1)])) + 2);
  assert.match(facts(rig(FOUR, weights(4, 3).concat(weights(-1, 1).slice(1)))).says, /./); assert.match(facts(rig([[6, 0], [-6, 0]])).says, /Two motors/); assert.match(facts(rig([])).says, /No propellers/); assert.match(facts(rig(FOUR, [], 'hubmotor')).says, /Battery pack/); assert.equal(copterFacts(compile(EXAMPLES[0] && made([spec('beam', [0, 0, 0], X)]).parts)), null);
});
test('motors that turn wheels are left alone, and W drives until it is in the air', () => {
  const low = (x: number, drive: boolean) => [1, -1].flatMap(s => { const way = face(s > 0 ? 'z' : '-z'); return [spec(drive ? 'hubmotor' : 'axle', [x, 1, s * (drive ? 2 : 1)], way, drive ? {} : { n: 2 }), spec('wheelM', [x, 1, s * 3], way)]; });
  const b = rig([[4, 6], [4, -6], [-4, 6], [-4, -6]], [...[7, -7].map(x => spec('beam', [x, 1, 1], Z, { n: 1 })), ...[7, -7].map(x => spec('beam', [x, 1, -1], Z, { n: 1 })), ...low(-7, true), ...low(7, false), spec('battery', [1, 2, 0], X)]), r = out(dressed(b)), { copter } = r.sim; assert.equal(copter.lifters.length, 4); assert.ok(copter.rolls);
  r.run(2, { drive: 1 }); assert.equal(copter.mode, 'rest'); assert.ok(r.sim.engines.filter(e => e.part.id === 'hubmotor').every(e => Math.abs(e.speed) > 3)); const y = r.at()[1]; r.run(1.5, { a: 1 }); r.run(3); assert.ok(r.at()[1] > y + 3); r.run(3, { drive: 1 }); assert.ok(Math.hypot(r.v()[0], r.v()[2]) > 12);
});
test('thrown over in the air it catches itself, and from its back it turns over', () => {
  const r = out(dressed(player())); r.run(7, { a: 1 }); r.sim.bodies[0].setAngvel({ x: 5, y: 1, z: 3 }, true); r.run(9); r.still('caught', 2);
  const o = out(dressed(player())); o.sim.bodies[0].setTranslation({ x: 0, y: 104, z: 0 }, true); o.sim.bodies[0].setRotation({ x: 1, y: 0, z: 0, w: 0 }, true); o.run(3); assert.ok(o.lean() > 170 && o.sim.copter.over); o.run(5, { a: 1 }); o.run(6); o.still('turned over');
});
test('with breaking on, a flight and a landing leave everything whole', () => {
  const b = dressed(player()), r = out(b), s = new Strain(r.sim, b.parts), broke: string[] = []; s.breaks = true; const look = () => { const e = s.after(); if (e) broke.push(e.what); }; for (const [sec, i] of [[3, { a: 1 }], [3, { drive: 1 }], [3, { drive: -1 }], [3, {}], [9, { a: -1 }]] as [number, Partial<Input>][]) r.run(sec, i, look); assert.deepEqual(broke, []); assert.equal(r.sim.copter.mode, 'rest');
});
test('the ones in the Garage fly as they are, and the Pelican carries the bench', () => {
  for (const name of ['Dragonfly', 'Pelican']) { const b = new Build(); b.load(EXAMPLES.find(e => e.name === name)!.json()); assert.equal(facts(b).blades.size, 0, name); const r = out(b); r.run(1, { a: 1 }); r.run(6); r.still(name); }
  const b = new Build(); b.load(EXAMPLES.find(e => e.name === 'Pelican')!.json()); const r = out(b), { sim } = r, k = sim.props.findIndex(p => p.def.mass === 5); assert.ok(k >= 0); const c = r.at(); sim.moveProp(k, [c[0], 101, c[2]]); r.run(0.5); assert.equal(sim.grip.toggle(), 'held'); r.run(1.5, { a: 1 }); r.run(8); r.still('loaded', 4, 1); assert.ok(sim.copter.weight * 25 > 1350, 'it feels the load'); r.run(3, { drive: 1 }); assert.ok(r.v()[0] > 12); r.run(7); sim.grip.toggle(); r.run(4); r.still('let go');
});
test('the keys on screen are those that fly it', () => {
  const r = out(dressed(player())), l = copterHints(r.sim, [['W S', 'drive'], ['C', 'magnet']], true); assert.deepEqual(l, [['R F', 'up, down'], ['W S', 'forwards, back'], ['A D', 'turn'], ['Q E', 'sideways'], ['C', 'magnet']]); assert.deepEqual(copterHints(r.sim, l), l);
  const i = { ...idle(), drive: 1, b: 1 }; flyKeys(r.sim, i, 0, { drive: 1, steer: 0, lift: -0.5, a: 0, b: 1, brake: false, look: [0, 0], pressed: new Set() }); assert.deepEqual([i.drive, i.a, i.b, i.side], [0.5, 1, 0, 1], 'triggers go up and down, the stick leans it, left and right go sideways');
  const car = new Sim(RAPIER), b = new Build(); b.load(EXAMPLES[0].json()); car.spawn(compile(b.parts), [0, 3, 0]); assert.deepEqual(copterHints(car, [['W S', 'drive']], true), [['W S', 'drive']]); car.step({ ...idle(), drive: 1 }); assert.equal(car.aim.hands.size, 0);
});
test('sharing out gives what is asked for, keeps to its ends, and staying level goes first', () => {
  const cols: Column[] = [[1, 4, 0.5, 6], [1, -4, -0.5, 6], [1, 4, -0.5, -6], [1, -4, 0.5, -6]], lo = [0, 0, 0, 0], hi = [100, 100, 100, 100], w: Column = [1, 10, 0.1, 10], get = (x: number[]) => [0, 1, 2, 3].map(k => x.reduce((s, v, i) => s + v * cols[i][k], 0));
  const want: Column = [200, 80, 10, -120]; get(shareOut(cols, want, lo, hi, w)).forEach((g, k) => assert.ok(Math.abs(g - want[k]) < 0.1, `${g} ${want[k]}`)); const much = shareOut(cols, [390, 400, 0, 0], lo, hi, w), g = get(much); assert.ok(much.every(x => x >= 0 && x <= 100)); assert.ok(Math.abs(g[1] - 400) < 8 && g[0] < 320, `${g}`);
});
