import test from 'node:test';
import assert from 'node:assert/strict';
import type { Part, PartSpec } from '../src/build.ts';
import { Build, defOf, liftNeeded, spec } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { add, len, mul, qrot, sub } from '../src/math.ts';
import type { V3 } from '../src/math.ts';
import type { Input } from '../src/sim.ts';
import { H, Sim, idle } from '../src/sim.ts';
import type { Broken } from '../src/strain.ts';
import { Strain, WARN } from '../src/strain.ts';
import { shadeOf } from '../src/strainview.ts';
import { Settings } from '../src/switches.ts';
import { drives } from '../src/driven.ts';
import type { Step } from '../src/toughness.ts';
import { toughen } from '../src/toughness.ts';
import { RAPIER, car, heavy } from './util.ts';

const x = face('x'), y = face('y'), z = face('z');
const made = (...list: (PartSpec | PartSpec[])[]) => { const b = new Build(); for (const p of list.flat()) { assert.equal(b.blocked(p), null, `${p.id} at ${p.pos}`); b.place([p]); } return b; };
const wagon = () => [spec('beam', [-6, 1, -2], x, { n: 13 }), spec('beam', [-6, 1, 2], x, { n: 13 }), spec('beam', [-3, 1, -1], z, { n: 3 }), spec('beam', [3, 1, -1], z, { n: 3 }),
  ...[-5, 5].flatMap(X => [spec('axle', [X, 1, -4], z, { n: 9 }), spec('wheelL', [X, 1, -5], z), spec('wheelL', [X, 1, 5], z)])];
/** A long arm on one stud, with three ballasts at its end. */
const arm = (brace = false) => made(wagon(), spec('beam', [-6, 2, 2], y, { n: 4 }), spec('beam', [-6, 5, 1], x, { n: 14 }), ...[1, 2, 3].map(k => spec('ballast', [8 - k, 6, 1], x)), ...(brace ? [spec('beam', [6, 2, 2], y, { n: 4 })] : []));
/** The first buggy with a V12 on its small gear at the end of an axle, weighed down so that the tyres hold. */
const hot = (out = 3, engine = 'v12') => { const b = garage('First Buggy'); b.remove(b.parts.filter(p => ['emotor', 'seat'].includes(p.id)).map(p => p.uid)); b.place([spec(engine, [out, 3, 0], x), ...(out ? [spec('axle', [-1, 3, 0], x, { n: out + 1 }), spec('beam', [2, 2, 0], x, { n: 2 })] : []), ...[-3, -1, 0, 1].flatMap(X => [2, 3].flatMap(Y => [spec('ballast', [X, Y, 2], x), spec('ballast', [X, Y, -2], x)]))]); return b; };
const garage = (name: string) => { const b = new Build(); b.load(EXAMPLES.find(e => e.name === name)!.json()); return b; };
function out(b: Build, { drop = 0, breaks = true, wall = 0, speed = 0, step = 'realistic' as Step } = {}) {
  const sim = new Sim(RAPIER), box = (h: V3, at: V3) => sim.world.createCollider(RAPIER.ColliderDesc.cuboid(...h).setTranslation(...at).setCollisionGroups((1 << 16) | 0xffff));
  box([6000, 1, 6000], [0, 299, 0]); if (wall) box([1, 20, 60], [wall, 310, 0]); sim.world.step(); sim.spawn(compile(b.parts), [0, 300 + liftNeeded(b.parts) + 0.02 + drop, 0]); for (const q of sim.bodies) q.setLinvel({ x: speed, y: 0, z: 0 }, true);
  const s = new Strain(sim, b.parts), broke: Broken[] = []; toughen(s, step); s.breaks &&= breaks; let most = 0, warned = -1, t = 0, at = -1;
  return { sim, s, broke, get most() { return most; }, /** seconds of warning before the first thing broke */ get notice() { return at - warned; },
    run(sec: number, input: Partial<Input> = {}, until = false) { for (let k = 0; k < sec / H; k++) { sim.step({ ...idle(), ...input }); t += H; const r = s.after(), top = s.top()?.load ?? 0; most = Math.max(most, top); if (top > WARN && warned < 0) warned = t; if (r) { if (at < 0) at = t; broke.push(r); if (until) return; } } } };
}

test('a long arm with a heavy load gives way at its root, with a warning first and a reason after', () => {
  const o = out(arm()); o.run(4); assert.ok(o.broke.length); const { what, why } = o.broke[0]; assert.equal(what, 'The joint between two beams gave way'); assert.match(why, /bent too far.*link across the corner/); assert.ok(o.notice > 0.4, `${o.notice}`); assert.equal(o.sim.bodies.length, 2); o.sim.free();
});
test('a post under the other end takes most of that load', () => { const a = out(arm(), { breaks: false }), b = out(arm(true)); a.run(3); b.run(3); assert.equal(b.broke.length, 0); assert.ok(a.most > 1 && b.s.top()!.load < a.s.top()!.load / 5, `${a.s.top()!.load} ${b.s.top()!.load}`); a.sim.free(); b.sim.free(); });
test('a V12 tears the teeth off a small gear far out on its axle, but not right at the engine, and a V8 does not', () => {
  const o = out(hot()); o.run(1); o.run(4, { drive: 1 }); assert.match(o.broke[0]?.what ?? '', /^The teeth between the 8T gear and the 24T gear broke off/); assert.match(o.broke[0].why, /stuck out past its beam/); o.sim.free();
  for (const calm of [hot(0), hot(3, 'v8')]) { const p = out(calm); p.run(1); p.run(4, { drive: 1 }); assert.equal(p.broke.length, 0); p.sim.free(); }
});
test('a shaft that is only joined end to end shears off, and the wheel behind it stops being driven', () => {
  const b = made(spec('v12', [0, 4, -2], z), spec('axle', [0, 4, 3], z, { n: 2 }), spec('gear8', [0, 4, 3], z), spec('gear8', [0, 4, 4], z), spec('beam', [2, 4, 2], x, { n: 5 }), spec('axle', [3, 4, 2], z, { n: 4 }), spec('gear40', [3, 4, 3], z), spec('gear40', [3, 4, 4], z), spec('beam', [2, 4, 5], x, { n: 5 }), spec('beam', [2, 4, 6], x, { n: 5 }), spec('beam', [7, 4, 2], z, { n: 5 }),
    spec('axle', [3, 4, 6], z, { n: 3 }), spec('wheelL', [3, 4, 7], z), spec('wheelL', [3, 4, 8], z), spec('beam', [2, 4, -2], x, { n: 5 }), spec('axle', [3, 4, -4], z, { n: 3 }), spec('wheelL', [3, 4, -3], z), spec('wheelL', [3, 4, -4], z),
    spec('beam', [-6, 4, -2], x, { n: 5 }), spec('beam', [-6, 4, 2], x, { n: 5 }), spec('axle', [-5, 4, -4], z, { n: 9 }), spec('wheelL', [-5, 4, -3], z), spec('wheelL', [-5, 4, 3], z), ...[2, 3, 4, 5, 6].flatMap(X => [2, 5, 6, -2].map(Z => spec('ballast', [X, 5, Z], x))));
  const near = (p: Part) => p.id === 'axle' && p.pos[2] === 2, far = (p: Part) => p.id === 'axle' && p.pos[2] === 6, one = compile(b.parts), shaft = (m: typeof one, f: (p: Part) => boolean) => m.shaft(b.parts.find(f)!.uid, 0); assert.equal(shaft(one, near), shaft(one, far));
  const o = out(b, { breaks: false }); o.run(1.5); o.s.breaks = true; for (const q of o.s.bonds) q.hurt = q.kind === 'shaft' ? 0 : -99; o.run(6, { drive: 1 }, true); assert.match(o.broke[0]?.what, /^A joined shaft sheared off/); assert.notEqual(shaft(o.sim.m!, near), shaft(o.sim.m!, far)); o.sim.free();
});
/** seventy tonnes of full tanks, as high as a house: nobody drops that */ const TALL = 'Round the World';
test('machines from the Garage take a drop of four studs, those without wheels two, and full throttle', () => {
  for (const e of EXAMPLES) { const b = new Build(); b.load(e.json()); const o = out(b, { drop: b.parts.some(p => defOf(p).wheel) ? 4 : e.name === TALL ? 0 : 2 }); o.run(2.5); o.run(3, { drive: 1 }); assert.deepEqual(o.broke.map(r => r.what), [], e.name); o.sim.free(); }
});
test('the car with two V12s on links takes full throttle on a flat track once it is braced', () => { const o = out(car(true)); o.run(1); o.run(9, { drive: 1 }); assert.deepEqual(o.broke.map(r => r.what), []); assert.ok(o.most < 1, `${o.most}`); o.sim.free(); });
test('a hard crash breaks something, and what comes off keeps moving', () => {
  const b = garage('First Buggy'), json = b.serialize(), o = out(b, { wall: 22, speed: 45 }); o.run(1.5, {}, true); assert.ok(o.broke.length); assert.equal(o.broke[0].hit, true); assert.match(o.broke[0].why, /hit too hard/);
  assert.equal(o.sim.bodies.length, 2); assert.equal(o.sim.m!.bodies.flat().length, b.parts.length); assert.equal(b.serialize(), json); assert.equal(compile(b.parts).bodies.length, 1); o.run(1); for (const q of o.sim.bodies) assert.ok(q.translation().y > 295); o.sim.free();
});
test('at the moment it lets go nothing jumps and no speed is lost or won', () => {
  const o = out(arm(), { speed: 9 }), P = (sim: Sim): V3 => sim.bodies.reduce((s, q) => { const v = q.linvel(); return add(s, mul([v.x, v.y, v.z], q.mass())); }, [0, 0, 0] as V3), where = (sim: Sim) => o.s.parts.map(p => { const q = sim.pose(sim.m!.bodyOf.get(p.uid)!); return add(q.p, qrot(q.q, p.pos)); });
  let was = P(o.sim), at = where(o.sim); for (let k = 0; k < 4 / H && !o.broke.length; k++) { o.sim.step(idle()); was = P(o.sim); at = where(o.sim); const r = o.s.after(); if (r) o.broke.push(r); }
  assert.ok(o.broke.length); assert.ok(len(sub(P(o.sim), was)) < 0.02 * len(was) + 0.5, `${P(o.sim)} ${was}`); where(o.sim).forEach((p, i) => assert.ok(len(sub(p, at[i])) < 1e-3)); o.sim.free();
});
test('pieces that came off stay with the ground when the world is counted from another place, and when the rest is set upright', () => {
  const b = arm(), sim = new Sim(RAPIER); sim.spawn(compile(b.parts), [0, liftNeeded(b.parts) + 0.02, 0]); const s = new Strain(sim, b.parts); let broke = false; for (let k = 0; k < 8 / H; k++) { sim.step(idle()); if (s.after()) broke = true; } assert.ok(broke);
  const gap = () => { const [p, q] = sim.bodies.map(c => c.translation()); return [p.x - q.x, p.y - q.y, p.z - q.z] as V3; }; let moved = false; sim.onRecentre = () => { moved = true; };
  const far = 9000; for (const q of sim.bodies) { const t = q.translation(); q.setTranslation({ x: t.x + far, y: t.y + 400, z: t.z }, true); q.setLinvel({ x: 0, y: 0, z: 0 }, true); } const was = gap(); sim.step(idle()); s.after(); assert.ok(moved); assert.ok(len(sub(gap(), was)) < 0.05, `${gap()} ${was}`);
  const loose = sim.whole().indexOf(false), lies = sim.bodies[loose].translation(), t = sim.bodies[sim.m!.main].translation(); sim.respawn([t.x + 9, t.y, t.z]); const now = sim.bodies[loose].translation(); assert.ok(Math.hypot(now.x - lies.x, now.y - lies.y, now.z - lies.z) < 1e-3); sim.step(idle()); s.after(); sim.free();
});
test('with breaking switched off everything is measured and nothing lets go', () => { const o = out(arm(), { breaks: false }); o.run(4); assert.equal(o.broke.length, 0); assert.ok(o.most > 1.2); o.sim.free(); });
test('how much a machine takes is remembered: Sturdy unless chosen, and Off for whoever had switched breaking off', () => {
  const open = (kept: Record<string, unknown>) => new Settings((k, v) => { kept[k] = v; }, (k, d) => kept[k] ?? d, () => {});
  assert.equal(open({}).tough, 'sturdy'); assert.equal(open({ breaks: true }).tough, 'sturdy'); assert.equal(open({ breaks: false }).tough, 'off'); assert.equal(open({ tough: 'nonsense' }).tough, 'sturdy');
  const kept: Record<string, unknown> = { breaks: false }, a = open(kept); a.choose('realistic'); assert.equal(open(kept).tough, 'realistic'); assert.equal(open(kept).steer, true); assert.equal(open(kept).colours, false); a.choose('off'); assert.equal(open(kept).breaks, false);
});
test('Sturdy: machines from the Garage take a drop of eight studs, and the braced car full throttle, the handbrake and hard bumps', () => {
  for (const e of EXAMPLES) { const b = new Build(); b.load(e.json()); const o = out(b, { drop: e.name === TALL ? 1 : 8, step: 'sturdy' }); o.run(3); assert.deepEqual(o.broke.map(r => r.what), [], e.name); o.sim.free(); }
  const o = out(car(true), { step: 'sturdy', drop: 6 }); o.run(2); o.run(5, { drive: 1 }); o.run(3, { brake: true }); assert.deepEqual(o.broke.map(r => r.what), []); o.sim.free();
});
test('Sturdy: a wall at 45 still breaks something', () => { for (const b of [garage('First Buggy'), car(true)]) { const o = out(b, { wall: 30, speed: 45, step: 'sturdy' }); o.run(2, {}, true); assert.ok(o.broke.length); assert.ok(o.broke[0].hit); o.sim.free(); } });
test('another choice while driving counts at once, and its percentages are of the new strength', () => {
  const o = out(arm(), { step: 'off' }); o.run(3); assert.equal(o.broke.length, 0); assert.ok(o.s.quiet); const was = o.s.top()!.load; toughen(o.s, 'realistic'); o.run(0.5, {}, false); assert.ok(o.broke.length || o.s.top()!.load > was * 2); o.run(3); assert.ok(o.broke.length); o.sim.free();
});
test('being set down breaks nothing, not even from a few studs up, and nor does being set upright at speed', () => {
  for (const step of ['sturdy', 'realistic'] as const) for (const [b, drop] of [[heavy(), 0], [car(true), 0], [car(true), 3.5]] as [Build, number][]) {
    const o = out(b, { step, drop }); o.run(2); assert.deepEqual(o.broke.map(r => r.what), [], `${step} ${drop}`); for (const q of o.sim.bodies) q.setLinvel({ x: 40, y: 0, z: 0 }, true); o.run(0.1); o.sim.respawn([0, 300 + liftNeeded(b.parts) + 0.6, 0]); o.run(2); assert.deepEqual(o.broke.map(r => r.what), [], `${step} upright`); o.sim.free();
  }
});
test('when the chain that drives the wheels snaps, the message says that the drive is gone', () => {
  const o = out(heavy(), { step: 'realistic' }); o.run(1.2); assert.ok(drives(o.sim)); o.run(4, { drive: 1 }, true); assert.equal(o.broke[0]?.what, 'The chain snapped, and the machine lost its drive'); assert.ok(!drives(o.sim)); o.sim.free();
});
test('strain colours get darker all the way, so they do not depend on telling red from green', () => { let last = 2; for (let l = 0; l <= 1.0001; l += 0.05) { const c = shadeOf(l), bright = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; assert.ok(bright < last, `${l}`); last = bright; } });
