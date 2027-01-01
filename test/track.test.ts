import test from 'node:test';
import assert from 'node:assert/strict';
import type { PartSpec } from '../src/build.ts';
import { Build, mirrored, spec, standing } from '../src/build.ts';
import { instructions, progress } from '../src/booklet.ts';
import { Drive, compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { frame } from '../src/world.ts';
import type { Input } from '../src/sim.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { qinv, qmul, qrot } from '../src/math.ts';
import { SHOCK_PUSH, shockSag } from '../src/shock.ts';
import { Strain } from '../src/strain.ts';
import { TOUGH } from '../src/toughness.ts';
import { courseOf, lay, proposeTrack, retie, tiedTo, trackMass, widthBlocked } from '../src/track.ts';
import { marshGain, trackFacts, trackNote } from '../src/tracktalk.ts';
import { TREAD } from '../src/treads.ts';
import { RAPIER } from './util.ts';

const x = face('x'), y = face('y'), z = face('z'), pair = (p: PartSpec) => [p, mirrored(p)];
const make = (...l: PartSpec[]) => { const b = new Build(); for (const p of l) { const why = b.blocked(p); assert.equal(why, null, `${p.id} at ${p.pos}`); b.place([p]); } return b; };
const belt = (from: [number, number, number], to: [number, number, number], tune = 0) => spec('track', from, z, { to, tune });
/** Small wheels in two rows, a motor at the back of each. */
const crawler = ({ n = 5, tracks = true, motor = 'bigmotor', load = 0, tune = 0, gap = 2, out = 1 } = {}) => {
  const L = (n - 1) * gap, o = -L / 2, big = motor === 'bigmotor', w = big ? 4 : 3, beams = (Z: number) => [0, 15].filter(k => k < L).map(k => spec('beam', [o + k, 1, Z], x, { n: Math.min(15, L + 1 - k) }));
  return make(...beams(w).flatMap(pair), ...Array.from({ length: Math.floor(L / 4) }, (_, i) => spec('beam', [o + 2 + i * 4, 2, -w], z, { n: 2 * w + 1 })), spec('beam', [o + L, 2, -w], z, { n: 2 * w + 1 }), spec('seat', [o + L, 3, 0], x), spec('beam', [o + 1, 1, 1 - w], z, { n: 2 * w - 1 }),
    ...pair(spec(motor, [o, 1, 1], z)), ...(out > 1 ? Array.from({ length: n - 1 }, (_, i) => pair(spec('axle', [o + (i + 1) * gap, 1, w], z, { n: 1 + out }))).flat() : []), ...pair(spec('axle', [o, 1, w], z, { n: 1 + out })), ...Array.from({ length: n }, (_, i) => pair(spec('wheelS', [o + i * gap, 1, w + out], z))).flat(),
    ...Array.from({ length: load }, (_, i) => spec('ballast', [o + 2 + (i % 2) * 4, 3 + (i >> 1), 0], x)), ...(tracks ? pair(belt([o, 1, w + out], [L, 0, 0], tune)) : []));
};
/** One V8, a gearbox and a differential between the tracks, with sprung wheels. */
const tank = ({ diff = 'diff', ends = true } = {}) => make(spec(diff, [-6, 2, 0], x), spec('autobox', [-3, 2, 0], face('-x')), spec('v8', [-2, 2, 0], x), ...pair(spec('axle', [-6, 2, 1], z, { n: 4 })), ...pair(spec('gear16', [-6, 2, 4], z)), ...pair(spec('beam', [-6, 2, 2], x, { n: 13 })), spec('beam', [1, 2, -1], z, { n: 3 }), spec('beam', [4, 2, -1], z, { n: 3 }), spec('seat', [2, 2, 0], x),
  ...pair(spec('beam', [-4, 1, 2], x, { n: 9 })), ...pair(spec('axle', [6, 2, 2], z, { n: 3 })), ...pair(spec('wheelS', [6, 2, 4], z)), ...[-4, -2, 0, 2, 4].flatMap(X => [...pair(spec('spring', [X, 1, 3], z)), ...pair(spec('wheelS', [X, 1, 4], z))]), ...(ends ? pair(belt([-6, 2, 4], [12, 0, 0], 1)) : []));
const FLOOR = (1 << 16) | 0xffff;
const start = (b: Build, ground: ((s: Sim) => void) | null = null, at = [0, 0]) => {
  const m = compile(b.parts), sim = new Sim(RAPIER); if (ground) ground(sim); else sim.world.createCollider(RAPIER.ColliderDesc.cuboid(4000, 1, 4000).setTranslation(0, 299, 0).setCollisionGroups(FLOOR)); sim.world.step(); sim.spawn(m, [at[0], 300 + at[1] + standing(b.parts) + 0.02, 0]);
  const main = () => sim.pose(m.main), run = (sec: number, input: Partial<Input> = {}, each?: () => void) => { for (let i = 0; i < sec / H; i++) { sim.step({ ...idle(), ...input }); each?.(); } return main(); }, speed = () => { const v = sim.bodies[m.main].linvel(); return Math.hypot(v.x, v.z); }, mass = () => sim.bodies.reduce((s, q) => s + q.mass(), 0);
  const yaw = () => { const q = main().q; return Math.atan2(2 * (q[3] * q[1] + q[0] * q[2]), 1 - 2 * (q[1] ** 2 + q[2] ** 2)); }, turned = (sec: number, input: Partial<Input>) => { let all = 0, last = yaw(); run(sec, input, () => { const w = yaw(); all += Math.atan2(Math.sin(w - last), Math.cos(w - last)); last = w; }); return all; };
  return { b, m, sim, run, main, speed, mass, turned };
};
const block = (s: Sim, x0: number, x1: number, top: number) => s.world.createCollider(RAPIER.ColliderDesc.cuboid((x1 - x0) / 2, 20, 40).setTranslation((x0 + x1) / 2, top - 20, 0).setCollisionGroups(FLOOR));
const hit = (b: Build, p: PartSpec) => ({ t: 1, point: p.pos, part: b.parts.find(q => q.id === p.id && q.pos.join() === p.pos.join())!, cell: p.pos, normal: [0, 0, 1] as [number, number, number], rim: false });

test('one click lays a track round every wheel in line, and it says why when it cannot', () => {
  const b = tank({ ends: false }), wheel = spec('wheelS', [0, 1, 4], z), r = proposeTrack(b, null, hit(b, wheel)); assert.equal(r.why, null); assert.match(r.say, /7 wheels/); assert.deepEqual([r.part!.pos, r.part!.to], [[-6, 2, 4], [12, 0, 0]]);
  const drag = proposeTrack(b, b.parts.find(p => p.id === 'wheelS' && p.pos.join() === '-4,1,4')!.uid, hit(b, spec('wheelS', [2, 1, 4], z))); assert.deepEqual([drag.part!.pos, drag.part!.to], [[-4, 1, 4], [6, 0, 0]]);
  b.place(pair(r.part!)); assert.equal(b.parts.filter(p => p.id === 'track').length, 2); assert.match(proposeTrack(b, null, hit(b, wheel)).why!, /already/);
  assert.match(proposeTrack(make(spec('axle', [0, 1, 0], z), spec('wheelS', [0, 1, 0], z)), null, hit(make(spec('axle', [0, 1, 0], z), spec('wheelS', [0, 1, 0], z)), spec('wheelS', [0, 1, 0], z))).why!, /second wheel/);
  const s = make(spec('beam', [-3, 1, 0], x, { n: 7 }), spec('steer', [3, 1, 1], z), spec('wheelS', [3, 1, 2], z), spec('wheelS', [-3, 1, 1], z)); assert.match(proposeTrack(s, null, hit(s, spec('wheelS', [3, 1, 2], z))).why!, /steers/);
  const w = make(spec('beam', [-3, 1, 0], x, { n: 7 }), spec('wheelS', [-3, 1, 1], z), spec('wheelS', [3, 1, 1], z), spec('beam', [0, 2, 0], z, { n: 3 })); assert.match(w.blocked(belt([-3, 1, 1], [6, 0, 0]))!, /beam is in the way/);
  assert.match(b.blocked(spec('beam', [0, 3, 4], x, { n: 1 }))!, /track runs through/);
});
test('a track follows its wheels: added, taken away, moved, another size', () => {
  const b = tank(), track = () => b.parts.find(p => p.id === 'track' && p.pos[2] > 0), at = (id: string, k: string) => b.parts.find(p => p.id === id && p.pos.join() === k)!; const on = () => courseOf(track()!, b.parts)!.rollers.length;
  b.remove([at('wheelS', '0,1,4').uid]); assert.equal(on(), 6); assert.equal(b.blocked(spec('wheelS', [0, 1, 4], z)), null); b.place([spec('wheelS', [0, 1, 4], z)]); assert.equal(on(), 7);
  b.remove([at('wheelS', '6,2,4').uid]); assert.deepEqual([track()!.pos, track()!.to], [[-6, 2, 4], [10, -1, 0]]); b.undo(); assert.deepEqual(track()!.to, [12, 0, 0]);
  // in the hand and down again: the track goes round it where it is now, in a single step
  const d = make(spec('beam', [-5, 2, 0], x, { n: 11 }), ...[-4, 0, 3].map(X => spec('wheelS', [X, 2, 1], z)), belt([-4, 2, 1], [7, 0, 0])), run = () => d.parts.find(p => p.id === 'track')!, end = d.parts[3], tied = tiedTo(d.parts, [end.uid]); d.remove([end.uid]); assert.deepEqual(run().to, [4, 0, 0]); const put = d.place([spec('wheelS', [5, 2, 1], z)]); assert.equal(put.length, 1); assert.equal(retie(d, tied, put), null); d.joinLast(); assert.deepEqual(run().to, [9, 0, 0]); d.undo(); assert.deepEqual(run().to, [7, 0, 0]);
  const c = make(spec('beam', [-3, 2, 0], x, { n: 7 }), spec('wheelS', [-3, 2, 1], z), spec('wheelS', [3, 2, 1], z), belt([-3, 2, 1], [6, 0, 0])), long = () => courseOf(c.parts.find(p => p.id === 'track')!, c.parts)!.loop.length, was = long(); assert.equal(c.regear([c.parts[1].uid], 'wheelM'), null); assert.ok(long() > was + 1.5); c.remove([c.parts[1].uid]); assert.equal(c.parts.some(p => p.id === 'track'), false);
});
test('the loop has the length geometry says, and a wide one weighs more and needs room', () => {
  const l = lay([{ x: 0, y: 1, r: 1 }, { x: 8, y: 1, r: 1 }], [0, 1], 0.1); assert.ok(Math.abs(l.length - (16 + 2 * Math.PI * 1.1)) < 1e-9); const b = tank(), t = b.parts.find(p => p.id === 'track')!; assert.ok(trackMass(t, b.parts) > trackMass({ ...t, tune: 0 }, b.parts) * 1.5);
  const n = make(spec('beam', [-3, 1, 0], x, { n: 7 }), spec('wheelS', [-3, 1, 1], z), spec('wheelS', [3, 1, 1], z), belt([-3, 1, 1], [6, 0, 0]), spec('beam', [0, 3, 0], x, { n: 1 }), spec('beam', [0, 2, 0], x, { n: 1 })), uid = n.parts.find(p => p.id === 'track')!.uid; assert.match(widthBlocked(n, [uid], 1)!, /beam/); assert.equal(widthBlocked(b, [t.uid], 0), null);
});
test('saved and loaded again it is the same machine, and nonsense is turned away', () => {
  const b = tank(), json = b.serialize(), c = new Build(); c.load(json); assert.equal(c.serialize(), json); const d = JSON.parse(json); d.parts = d.parts.filter((p: unknown[]) => p[0] !== 'gear16'); assert.throws(() => c.load(JSON.stringify(d)));
  const steps = instructions(b.parts), all = steps.flatMap(s => s.parts); assert.equal(all.length, b.parts.length); assert.ok(all.findIndex(p => p.id === 'track') > all.map(p => p.id).lastIndexOf('wheelS')); const again = new Build(); for (const s of steps) assert.equal(again.place(s.parts).length, s.parts.length); assert.equal(progress(steps, again.parts).step, steps.length);
});
test('every wheel runs at exactly the speed of the track, and the ground passes at the same', () => {
  const s = start(tank()); assert.deepEqual(s.m.notes, []); s.run(4, { drive: 0.4 }); const w = s.sim.drive!.speeds(); for (const t of s.sim.treads.list) { const v = w[t.node] * t.r; for (const r of t.on) assert.ok(Math.abs(w[r.node] * r.r - v) < 1e-6 * Math.abs(v)); }
  assert.ok(s.speed() > 5); assert.ok(Math.abs(Math.abs(s.sim.treads.list[0].speed) - s.speed()) < 0.05 * s.speed());
});
test('at rest nothing moves, also on a slope, and it stands on its tracks', () => {
  for (const b of [tank(), crawler()]) { const s = start(b); s.run(3); const p = s.main().p; let most = 0; s.run(3, {}, () => { const v = s.sim.bodies[s.m.main].angvel(); most = Math.max(most, Math.hypot(v.x, v.y, v.z)); }); const q = s.main().p; assert.ok(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 0.01); assert.ok(most < 0.01, `${most}`); const load = s.sim.treads.list.reduce((t, x) => t + x.load, 0); assert.ok(Math.abs(load / (s.mass() * 20) - 1) < 0.03, `${load}`); }
  const a = 0.6, hill = start(tank(), s => s.world.createCollider(RAPIER.ColliderDesc.cuboid(400, 1, 40).setTranslation(0, 298.5, 0).setRotation({ x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2) }).setCollisionGroups(FLOOR)), [0, 3]); hill.run(4, { brake: true }); const p = hill.main().p; hill.run(5, { brake: true }); const q = hill.main().p; assert.ok(Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.12, `${q[0] - p[0]}`);
});
test('it climbs a step and crosses a ditch that its wheels alone cannot', () => {
  const over = (tracks: boolean, ground: (s: Sim) => void) => { const s = start(crawler({ tracks }), ground); s.run(1); return s.run(5, { drive: 0.4 }).p; };
  const step = (s: Sim) => { block(s, -100, 10, 300); block(s, 10, 200, 301.5); }, ditch = (s: Sim) => { block(s, -100, 10, 300); block(s, 16, 200, 300); };
  assert.ok(over(true, step)[0] > 20); assert.ok(over(false, step)[0] < 10); assert.ok(over(true, ditch)[0] > 25); const w = over(false, ditch); assert.ok(w[0] < 18, `${w}`);
});
test('in a marsh tracks pull more than wheels under the same weight', () => {
  const b = crawler({ load: 6 }), m = compile(b.parts); assert.ok(marshGain(m, m.tracks[0], 100) > 1.3); assert.ok(marshGain(m, m.tracks[0], 250) > marshGain(m, m.tracks[0], 60)); const f = trackFacts(m.tracks[0].part, m, new Drive(m)); assert.equal(f.length, 3); assert.match(f[0].small, /5 wheels/); assert.ok(frame.x === 0);
  const wide = compile(crawler({ load: 6, tune: 1, out: 2 }).parts); assert.ok(marshGain(wide, wide.tracks[0], 250) > marshGain(m, m.tracks[0], 250));
});
test('A turns it left on the spot with a motor on each side, and brakes one track behind a differential', () => {
  const s = start(crawler()); s.run(1); const p = s.main().p, a = s.turned(3, { steer: 1 }), q = s.main().p; assert.equal(s.sim.treads.steers, 'motors'); assert.ok(a > 1.5, `${a}`); assert.ok(Math.hypot(q[0] - p[0], q[2] - p[2]) < 2.5); assert.ok(s.turned(3, { steer: -1 }) < -1.5);
  const t = start(tank()); t.run(1); const l = t.turned(3, { steer: 1 }); assert.equal(t.sim.treads.steers, 'brakes'); assert.ok(l > 1, `${l}`); t.run(2, { brake: true }); assert.ok(t.turned(3, { drive: 1, steer: -1 }) < -0.6); t.run(3, { brake: true }); t.run(3, { drive: -1 }); assert.ok(t.turned(2, { drive: -1, steer: 1 }) > 0.4, 'the nose goes left in reverse too');
  const one = tank({ diff: 'tee' }), m = compile(one.parts); assert.match(trackNote(m, new Drive(m))!.text, /differential/); const k = start(one); k.run(1); assert.ok(Math.abs(k.turned(2, { drive: 0.5, steer: 1 })) < 0.05); assert.equal(k.sim.treads.steers, 'stuck'); const ok = compile(tank().parts); assert.equal(trackNote(ok, new Drive(ok)), null);
});
/** Three road wheels a side on arms with hinges and shock absorbers. */
const arms = (tune = 4) => make(spec('beam', [-8, 3, 0], x, { n: 15 }), ...[-7, -1, 6].flatMap(X => pair(spec('beam', [X, 3, 1], z, { n: 1 }))), ...pair(spec('beam', [-8, 3, 2], x, { n: 15 })), spec('seat', [2, 4, 0], x),
  ...[-6, -2, 2].flatMap(X => [...pair(spec('beam', [X, 2, 2], y, { n: 1 })), ...pair(spec('beam', [X, 4, 2], z, { n: 2 })), ...pair(spec('hinge', [X, 2, 3], x)), ...pair(spec('beam', [X + 1, 2, 3], x, { n: 2 })), ...pair(spec('shock', [X, 4, 3], x, { to: [2, -2, 0], tune })), ...pair(spec('wheelS', [X + 2, 2, 4], z))]),
  spec('beam', [-8, 4, -2], z, { n: 5 }), spec('beam', [-9, 5, -2], z, { n: 5 }), spec('beam', [-9, 4, -2], z, { n: 5 }), ...pair(spec('emotor', [-8, 5, 1], z)), ...pair(spec('axle', [-8, 5, 3], z, { n: 2 })), ...pair(spec('wheelS', [-8, 5, 4], z)), ...pair(spec('axle', [6, 3, 2], z, { n: 3 })), ...pair(spec('wheelS', [6, 3, 4], z)), ...pair(belt([-8, 5, 4], [14, -2, 0])));
test('wheels on arms move under the track, and it stays on over bumps', () => {
  const s = start(arms(), sim => { block(sim, -200, 400, 300); for (let i = 0; i < 6; i++) sim.world.createCollider(RAPIER.ColliderDesc.cuboid(0.7, 0.5, 30).setTranslation(10 + i * 7, 300.1, 0).setCollisionGroups(FLOOR)); }); assert.deepEqual(s.m.notes, []); assert.ok(s.sim.treads.list.every(t => t.bends));
  s.run(2); s.sim.loads = []; const strain = new Strain(s.sim, s.b.parts); let far = 0, broke = null as unknown; s.run(8, { drive: 1 }, () => { broke ??= strain.after(); for (const t of s.sim.treads.list) far = Math.max(far, Math.abs(t.stretch)); }); assert.equal(broke, null); assert.ok(far > 0.004 && far < 0.05, `${far}`); assert.ok(s.main().p[0] > 14, `${s.main().p}`);
});
/** Road wheels on short beams that each hang on one link and one shock absorber, which lean inwards: free to turn over. */
const loose = (wheel: 'wheelS' | 'wheelM') => make(spec('beam', [-8, 3, 0], x, { n: 15 }), ...[-7, -1, 6].flatMap(X => pair(spec('beam', [X, 3, 1], z, { n: 1 }))), ...pair(spec('beam', [-8, 3, 2], x, { n: 15 })), spec('seat', [2, 4, 0], x),
  ...[-5, -1, 3].flatMap(X => [...pair(spec('beam', [X, 2, 3], z, { n: 1 })), ...pair(spec('beam', [X - 1, 4, 2], x, { n: 1 })), ...pair(spec('link', [X, 2, 3], x, { to: [2, 1, -1] })), ...pair(spec('shock', [X, 2, 3], x, { to: [-1, 2, -1], tune: 4 })), ...pair(spec(wheel, [X, 2, 4], z))]),
  spec('beam', [-8, 4, -2], z, { n: 5 }), spec('beam', [-9, 5, -2], z, { n: 5 }), spec('beam', [-9, 4, -2], z, { n: 5 }), ...pair(spec('emotor', [-8, 5, 1], z)), ...pair(spec('axle', [-8, 5, 3], z, { n: 2 })), ...pair(spec('wheelS', [-8, 5, 4], z)), ...pair(spec('axle', [6, 3, 2], z, { n: 3 })), ...pair(spec('wheelS', [6, 3, 4], z)), ...pair(belt([-8, 5, 4], [14, -2, 0])), ...Array.from({ length: 7 }, (_, i) => spec('ballast', [-7 + i, 4, 0], x)));
/** The same with both in line with the wheel, so that it is balanced, but nothing keeps its beam from going round and round. */
const balanced = () => make(...pair(spec('beam', [-3, 2, 2], x, { n: 11 })), ...[-3, 7].flatMap(X => [...pair(spec('beam', [X, 1, 2], x, { n: 1 })), ...pair(spec('wheelS', [X, 1, 3], z))]), ...[-1, 5].map(X => spec('beam', [X, 2, -1], z, { n: 3 })), spec('seat', [5, 3, 0], x), ...[1, 2, 3].map(X => spec('ballast', [X, 2, 0], x)), spec('beam', [0, 2, 0], x, { n: 1 }), spec('beam', [4, 2, 0], x, { n: 1 }),
  ...[-1, 1, 3, 5].flatMap(X => [...pair(spec('beam', [X, 0, 2], x, { n: 1 })), ...pair(spec('wheelS', [X, 0, 3], z)), ...pair(spec('link', [X, 0, 2], x, { to: [2, 2, 0] })), ...pair(spec('shock', [X, 0, 2], x, { to: [-1, 2, 0], tune: 1 }))]), ...pair(belt([-3, 1, 3], [10, 0, 0])));
/** Radians a second that the pieces with the road wheels turn at most. */
const whirl = (s: ReturnType<typeof start>) => Math.max(...s.sim.treads.list.flatMap(t => t.on.filter(r => r.body !== t.frame).map(r => { const w = s.sim.bodies[r.body].angvel(); return Math.hypot(w.x, w.y, w.z); })));
test('left alone, loosely held wheels in a track come to rest instead of whirling for ever', () => {
  for (const [name, b, wait] of [['balanced', balanced(), 1], ['leaning', loose('wheelM'), 12]] as const) {
    const s = start(b); assert.ok(s.sim.treads.list.length === 2 && s.sim.treads.list.every(t => t.bends)); s.run(wait); let most = 0; const p = s.main().p; s.run(3, {}, () => { most = Math.max(most, whirl(s)); });
    assert.ok(most < 1, `${name}: ${most}`); assert.ok(Math.hypot(...s.main().p.map((v, i) => v - p[i])) < 0.02, `${name}: ${s.main().p} from ${p}`);
  }
});
test('a track never gives a loose machine energy, however its wheels flop about', () => {
  const s = start(loose('wheelM')), e = () => s.sim.bodies.reduce((t, b) => { const v = b.linvel(), w = b.angvel(), q = b.rotation(), f = b.principalInertiaLocalFrame(), I = b.principalInertia(), l = qrot(qinv(qmul([q.x, q.y, q.z, q.w], [f.x, f.y, f.z, f.w])), [w.x, w.y, w.z]); return t + b.mass() * ((v.x ** 2 + v.y ** 2 + v.z ** 2) / 2 + 20 * (b.worldCom().y - 300)) + (I.x * l[0] ** 2 + I.y * l[1] ** 2 + I.z * l[2] ** 2) / 2; }, 0) + s.sim.shocks.reduce((t, k) => { const sag = shockSag(k.length); return t + (SHOCK_PUSH[k.s.part.tune!] / sag) * Math.max(0, k.length + sag - k.value) ** 2 / 2; }, 0);
  const seen: number[] = []; for (let i = 0; i < 10; i++) { let sum = 0, n = 0; s.run(1, {}, () => { sum += e(); n++; }); seen.push(sum / n); } seen.forEach((v, i) => { if (i) assert.ok(v < seen[i - 1] + seen[0] * 0.002, `${seen.map(x => x.toFixed(0))}`); });
});
test('with every wheel on a turntable of its own the machine holds the track, and does not drive off by itself', () => {
  const s = start(make(spec('beam', [-6, 3, 0], x, { n: 13 }), spec('seat', [0, 4, 0], x), ...pair(spec('beam', [-6, 3, 1], x, { n: 13 })), ...[-4, 0, 4].flatMap(X => [...pair(spec('beam', [X, 2, 1], x, { n: 1 })), ...pair(spec('turn', [X, 2, 2], z)), ...pair(spec('beam', [X, 2, 3], x, { n: 1 })), ...pair(spec('wheelS', [X, 2, 4], z))]), ...pair(belt([-4, 2, 4], [8, 0, 0]))));
  assert.ok(s.sim.treads.list.every(t => t.frame === s.m.main)); s.run(4); assert.ok(whirl(s) < 0.1 && s.speed() < 0.1 && Math.abs(s.main().p[0]) < 0.1, `${whirl(s)} ${s.speed()} ${s.main().p}`);
});
test('pieces that rub on the ground under a loose machine hold it where it is', () => {
  const s = start(loose('wheelS')); s.run(3); const p = s.main().p; s.run(5); const q = s.main().p; assert.ok(Math.hypot(...q.map((v, i) => v - p[i])) < 0.015, `${q} from ${p}`);
});
test('rolling on without a push it only ever loses energy', () => {
  const s = start(tank()); s.run(5, { drive: 1 }); const e = () => s.sim.bodies.reduce((t, b) => { const v = b.linvel(); return t + b.mass() * ((v.x ** 2 + v.y ** 2 + v.z ** 2) / 2 + 20 * b.worldCom().y); }, 0); let last = e(), up = 0; const first = last; s.run(6, {}, () => { const n = e(); up += Math.max(0, n - last); last = n; }); assert.ok(last < first * 0.99999); assert.ok(up < (first - last) * 0.02, `${up}`);
});
test('it stays calm at the speeds these machines reach, and scrubs speed off in a bend', () => {
  const s = start(tank()); s.run(14, { drive: 1 }); assert.ok(s.speed() > 40, `${s.speed()}`); const h = s.main().p[1]; let far = 0; s.run(3, { drive: 1 }, () => { far = Math.max(far, Math.abs(s.main().p[1] - h)); }); assert.ok(far < 0.15, `${far}`); const v = s.speed(); s.run(2, { drive: 1, steer: 1 }); assert.ok(s.speed() < v);
});
test('a track snaps when it pulls too hard, says why, and leaves the rest running', () => {
  const s = start(tank()); s.run(1); s.sim.loads = []; const strain = new Strain(s.sim, s.b.parts); strain.how = { ...TOUGH.realistic }; assert.equal(strain.bonds.filter(b => b.kind === 'track').length, 2);
  let said = null as { what: string; why: string } | null; s.run(3, { drive: 1 }, () => { said ??= strain.after(); }); assert.equal(said, null, 'a V8 is no trouble for a wide track'); strain.how = { ...TOUGH.realistic, strength: 0.04 }; const only = strain.bonds.filter(b => b.kind === 'track'); strain.bonds = only; s.run(5, { brake: true }); s.run(3, { drive: 1 }, () => { said ??= strain.after(); });
  assert.ok(said); const { what, why } = said as { what: string; why: string }; assert.match(what, /^A track snapped/); assert.match(why, /pulled harder/); assert.equal(s.sim.treads.list.length, 1); s.run(1, { drive: 1 }); assert.ok(Number.isFinite(s.main().p[0]));
});
test('two tracks with twelve wheels each cost less than a millisecond a step', () => {
  const s = start(make(...[-11, 4].flatMap(X => pair(spec('beam', [X, 1, 3], x, { n: X < 0 ? 15 : 8 }))), ...pair(spec('beam', [2, 2, 3], x, { n: 5 })), ...[-10, 0, 10].map(X => spec('beam', [X, 1, -2], z, { n: 5 })), spec('seat', [0, 2, 0], x), ...pair(spec('emotor', [-11, 1, 1], z)), ...pair(spec('axle', [-11, 1, 3], z, { n: 2 })), ...Array.from({ length: 12 }, (_, i) => pair(spec('wheelS', [-11 + i * 2, 1, 4], z))).flat(), ...pair(belt([-11, 1, 4], [22, 0, 0])))); s.run(1, { drive: 1 }); const t = performance.now(); s.run(2, { drive: 1 }); const each = (performance.now() - t) / 240; assert.ok(each < 1.5, `${each} ms`);
});
test('the Mud Badger is in the Garage and drives', () => {
  const b = new Build(); b.load(EXAMPLES.find(e => e.name === 'Mud Badger')!.json()); const s = start(b); assert.deepEqual(s.m.notes, []); s.run(3, { drive: 1 }); assert.ok(s.speed() > 15); assert.ok(TREAD.grip > 1);
});
test('a track is drawn round its wheels in the right order, whatever order they were placed in', async () => {
  const { runTracks, fitTrack } = await import('../src/trackview.ts'), b = new Build(); b.load(EXAMPLES.find(e => e.name === 'Mud Badger')!.json()); const m = compile(b.parts), t = m.tracks[0], v = fitTrack(t.part, b.parts)!; let drawn: number[] = [];
  const real = v.lay.bind(v); v.lay = (rings, travel, speed, seq) => { drawn = (seq ?? v.seq).map(i => rings[i].x); real(rings, travel, speed, seq); };
  runTracks(m, new Map([[t.part.uid, { track: v } as never]]), m.nodes.map(() => 0), null); const from = drawn.indexOf(-4); assert.deepEqual([...drawn.slice(from), ...drawn.slice(0, from)], [-4, -2, 0, 2, 4, 6, -6]);
});
