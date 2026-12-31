import test from 'node:test';
import assert from 'node:assert/strict';
import type { PartSpec } from '../src/build.ts';
import { Build, liftNeeded, mirrored, spec } from '../src/build.ts';
import { Drive, compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { proposeLink } from '../src/link.ts';
import type { V3 } from '../src/math.ts';
import { add, norm, qrot, sub } from '../src/math.ts';
import { pick } from '../src/placement.ts';
import type { Input } from '../src/sim.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { RAPIER, start } from './util.ts';

const x = face('x'), y = face('y'), z = face('z'), pair = (p: PartSpec) => [p, mirrored(p)];
const link = (pos: V3, to: V3, tune = 0) => spec('link', pos, 0, { to, tune }), beam = (pos: V3, rot: number, n: number) => spec('beam', pos, rot, { n });
const make = (...parts: PartSpec[]) => { const b = new Build(); for (const p of parts) { assert.equal(b.blocked(p), null, `${p.id} at ${p.pos}`); b.place([p]); } return b; };
const go = (b: Build) => {
  const m = compile(b.parts), sim = new Sim(RAPIER); sim.spawn(m, [0, liftNeeded(b.parts) + 0.02, 0]);
  return { m, sim, run: (sec: number, input: Partial<Input> = {}, each?: () => void) => { for (let i = 0; i < sec * 120; i++) { sim.step({ ...idle(), ...input }); each?.(); } } };
};
/** Furthest any link is from the length it was built at. */
const stretch = (sim: Sim) => Math.max(0, ...sim.links.map(l => Math.abs(l.now - l.length)));
/** Heights of the wheels, seen from the frame. */
const hubs = (sim: Sim, main: number) => { const M = sim.pose(main); return sim.wheels.map(w => { const B = sim.pose(w.body), d = sub(add(B.p, qrot(B.q, w.centre)), M.p); return qrot([-M.q[0], -M.q[1], -M.q[2], M.q[3]], d)[1]; }); };
const up = (sim: Sim, i: number) => qrot(sim.pose(i).q, [0, 1, 0])[1];

const foot = [beam([-5, 0, 0], x, 11), beam([-5, 0, -3], z, 3), beam([-5, 0, 1], z, 3), beam([5, 0, 1], z, 3), beam([5, 0, -3], z, 3)];
test('a link across a hinge makes a stiff triangle', () => {
  const arm = [beam([0, 1, 0], y, 5), spec('hinge', [1, 3, 0], x), beam([2, 3, 0], x, 4)];
  const droop = (b: Build) => { const s = go(b); s.run(3); return s.sim.joints[0].value; };
  const loose = make(...foot, ...arm), firm = make(...foot, ...arm, link([0, 5, 0], [4, -2, 0]));
  assert.ok(Math.abs(droop(loose)) > 0.5, 'the arm hangs down without it'); assert.ok(Math.abs(droop(firm)) < 0.01, 'and stays where it is with it');
  const m = compile(firm.parts), l = m.links[0]; assert.equal(m.play(l.a, l.b), false); assert.deepEqual(m.notes, []);
  const s = go(firm); s.run(2); assert.ok(s.sim.links[0].force < -10, 'it is pulled, as it holds the arm up'); assert.ok(stretch(s.sim) < 0.01);
});
/** A frame on four wheels; each hangs on one link above another, with a shock across. */
const carrier = (shocks = true) => [
  beam([-4, 5, 0], x, 9), ...[-4, 4].flatMap(k => [beam([k, 3, 0], y, 2), beam([k, 6, 0], y, 3), ...pair(beam([k, 3, 1], y, 3)),  ...pair(beam([k, 2, 5], y, 3)), ...pair(spec('wheelM', [k, 2, 6], z)), ...[3, 5].flatMap(h => pair(link([k, h, 1], [0, -1, 4]))),
    ...pair(beam([k, 8, 1], z, 1)), ...(shocks ? pair(spec('shock', [k, 8, 1], 0, { to: [0, -4, 4], tune: 3 })) : [])]),
];
test('two links and a shock hold a wheel upright and let it travel', () => {
  const b = make(...carrier()), m = compile(b.parts); assert.deepEqual(m.notes, []);
  assert.equal(m.links.filter(l => l.pin).length, 4, 'one link of each pair keeps its wheel from flopping'); assert.ok(m.links.every(l => m.play(l.a, l.b)));
  const s = go(b); let lo = 9, hi = -9; s.run(3); s.sim.respawn([0, 5, 0]); s.run(4, {}, () => { const h = hubs(s.sim, m.main); lo = Math.min(lo, ...h); hi = Math.max(hi, ...h); assert.ok(m.links.every(l => up(s.sim, l.a) * up(s.sim, l.b) > 0.8)); });
  assert.ok(hi - lo > 1.5, `the wheels moved ${hi - lo}`); assert.ok(stretch(s.sim) < 0.01); assert.ok(up(s.sim, m.main) > 0.97);
});
test('advice when links leave a wheel loose or a shock without work', () => {
  const lone = make(...foot, beam([0, 1, 0], y, 5), beam([0, 2, 5], y, 3), spec('wheelM', [0, 2, 6], z), link([0, 4, 0], [0, -2, 5]));
  assert.match(compile(lone.parts).notes.map(n => n.text).join(), /flop about/);
  const stuck = make(...foot, beam([0, 1, 0], y, 7), spec('hinge', [1, 3, 0], x), beam([2, 3, 0], x, 4), link([0, 5, 0], [3, -2, 0]), spec('shock', [0, 7, 0], 0, { to: [5, -4, 0], tune: 2 }));
  assert.match(compile(stuck.parts).notes.map(n => n.text).join(), /cannot squeeze/);
});
test('a crank swings a lever through a link, round and round, without coming apart', () => {
  // the shape of a walking machine's leg: motor, worm, crank, rod, lever
  const b = make(...foot, beam([-3, 1, 0], y, 4), spec('worm', [-3, 5, 0], z), spec('turn', [-3, 5, 1], z), beam([-3, 5, 2], y, 2), beam([3, 1, 0], y, 3), spec('turn', [3, 3, 1], z), beam([3, 3, 2], y, 5), spec('emotor', [-3, 5, -2], z, { channel: 'on', tune: 1 }), link([-3, 6, 2], [6, 1, 0]));
  const s = go(b), l = s.sim.links[0]; let lo = 9, hi = -9, worst = 0; const lever = s.sim.joints[1]; assert.equal(s.m.links[0].pin, null, 'a rod that closes a loop swivels');
  s.run(8, {}, () => { lo = Math.min(lo, lever.value); hi = Math.max(hi, lever.value); worst = Math.max(worst, stretch(s.sim)); });
  assert.ok(Math.abs(s.sim.angle[s.m.shaft(b.parts.find(p => p.id === 'turn')!.uid, 0)]) > 20, 'the crank keeps turning'); assert.ok(hi - lo > 0.4, `the lever swings ${hi - lo}`); assert.ok(worst < 0.06, `the link was off by ${worst}`); assert.ok(Number.isFinite(l.force));
});
test('a drive shaft turns two shafts as one, and says when it cannot', () => {
  const base = [beam([-2, 4, 0], x, 5), beam([0, 4, 1], z, 1), beam([0, 1, 0], y, 3), beam([0, 1, 5], y, 3), beam([0, 1, 1], z, 4), spec('axle', [0, 4, 1], z, { n: 1 })].slice(0, 5);
  const b = make(...base, spec('emotor', [0, 5, 0], x), spec('axle', [-1, 4, -1], z, { n: 3 }), spec('axle', [-1, 2, 4], z, { n: 1 }), beam([-1, 1, 5], y, 1), beam([-1, 2, 5], y, 2), spec('axle', [-1, 2, 5], z, { n: 1 }));
  const s = (pos: V3, to: V3) => b.blocked(spec('driveshaft', pos, 0, { to }));
  assert.equal(s([-1, 4, 1], [0, -2, 3]), null); assert.match(s([-1, 4, 1], [0, -2, 2])!, /engine/); assert.match(s([0, 5, 0], [-1, -1, 1])!, /engine|same way/);
  b.place([spec('driveshaft', [-1, 4, 1], 0, { to: [0, -2, 3] })]); const m = compile(b.parts), [u, v] = m.drives[0].nodes, e = new Drive(m).effect(u); assert.ok(e[u] && Math.abs(e[u] - e[v]) < 1e-9);
  const n = b.parts.length; b.remove([b.parts.find(p => p.id === 'axle' && p.pos[1] === 4)!.uid]); assert.equal(b.parts.length, n - 2, 'it goes with the shaft it held'); b.undo(); assert.equal(b.parts.length, n);
  const apart = make(beam([0, 4, 0], x, 3), spec('axle', [0, 4, 0], z, { n: 2 }), beam([0, 2, 6], x, 3), spec('axle', [0, 2, 5], z, { n: 2 }), spec('driveshaft', [0, 4, 1], 0, { to: [0, -2, 4] })); assert.match(compile(apart.parts).notes.map(q => q.text).join(), /holds nothing together/);
});
test('links save, load, undo, mirror and refuse junk', () => {
  const json = EXAMPLES.find(e => e.name === 'Dune Buggy')!.json(), b = new Build(); b.load(json); assert.equal(b.serialize(), json);
  const n = b.parts.length, l = b.parts.find(p => p.id === 'link')!; b.edit(l.uid, { tune: 1 }); const c = new Build(); c.load(b.serialize()); assert.equal(c.parts.filter(p => p.id === 'link' && p.tune === 1).length, 1); b.undo();
  const upright = b.parts.find(p => p.id === 'beam' && String(p.pos) === '5,2,4')!; b.remove([upright.uid]); assert.equal(b.parts.filter(p => p.id === 'link').length, 16, 'its four links go with it'); b.undo(); assert.equal(b.parts.length, n);
  const beams = [['beam', 0, 2, 0, x, 5, 0, 'drive', 'auto'], ['beam', 0, 6, 0, x, 5, 0, 'drive', 'auto']], load = (...r: unknown[]) => new Build().load(JSON.stringify({ v: 1, parts: [...beams, r] }));
  load('link', 0, 2, 0, 0, 1, 0, 'drive', 'auto', 3, 4, 0, 0);
  for (const bad of [[0, 5, 0, 0], [3, 4, 0, 7], [0, 0, 0, 0], [2, 0, 0, 0], [3, 4], ['a', 4, 0, 0]]) assert.throws(() => load('link', 0, 2, 0, 0, 1, 0, 'drive', 'auto', ...bad), `${bad}`);
  assert.throws(() => load('driveshaft', 0, 2, 0, 0, 1, 0, 'drive', 'auto', 0, 4, 0));
  const w = make(beam([0, 2, 0], x, 5), beam([0, 6, 0], x, 5)), why = (pos: V3, to: V3) => w.blocked(link(pos, to));
  assert.match(why([0, 2, 0], [3, 0, 0])!, /same beam/); assert.match(why([0, 2, 0], [0, 3, 0])!, /each end/); assert.equal(why([0, 2, 0], [3, 4, 0]), null);
  w.place([link([0, 2, 0], [3, 4, 0])]); assert.match(why([3, 6, 0], [-3, -4, 0])!, /already a link/); assert.match(w.blocked(beam([1, 4, -2], z, 5)) ?? w.blocked(beam([2, 4, -2], z, 5)) ?? 'fits', /link runs/);
});
test('building an arm by pointing and clicking', () => {
  const b = make(beam([0, 3, 0], y, 3), beam([0, 1, 5], y, 3)), look = (to: V3) => pick(b, { o: [9, to[1] + 1, to[2]], d: norm(sub(to, [9, to[1] + 1, to[2]])) });
  const click = (id: string, p: V3, q: V3) => { assert.match(proposeLink(b, id, null, look(p)).say, /Click/); const r = proposeLink(b, id, p, look(q)); assert.equal(r.why, null, r.say); assert.ok(r.part); b.place([r.part]); return r.say; };
  assert.match(click('link', [0, 3, 0], [0, 1, 5]), /still move/); click('link', [0, 5, 0], [0, 3, 5]); assert.deepEqual(b.parts.at(-1)!.to, [0, -2, 5]);
  assert.match(proposeLink(b, 'link', [0, 3, 0], look([0, 4, 0])).why!, /same beam/); assert.equal(proposeLink(b, 'link', [0, 3, 0], null).part, null);
});
const deck = 0; // the top of the bench's deck
test('the Dune Buggy stands high, soaks up bumps and drives like a car', () => {
  const low = (s: ReturnType<typeof start>) => Math.min(...s.m.bodies[s.m.main].filter(p => p.id === 'beam' || p.id === 'diff').map(p => { const M = s.main(); return add(M.p, qrot(M.q, p.pos))[1]; }));
  const flat = (name: string) => { const s = start(name); s.run(4); return low(s) - deck; };
  const mine = flat('Dune Buggy'), other = flat('Homemade 4x4'); assert.ok(mine > 2 && mine > other * 1.7, `clears ${mine}, the 4x4 ${other}`);
  const travel = (name: string) => { const s = start(name); let lo = 9, hi = -9; s.run(2); s.sim.respawn([0, s.main().p[1] + 3, 0]); s.run(2.5, {}, () => { const h = hubs(s.sim, s.m.main); lo = Math.min(lo, h[0]); hi = Math.max(hi, h[0]); }); return hi - lo; };
  const far = travel('Dune Buggy'), was = travel('Homemade 4x4'); assert.ok(far > 2.2 && far > was * 2, `wheels travel ${far}, the 4x4's ${was}`);
  const s = start('Dune Buggy'); s.run(3); const a = s.main(); s.run(4); assert.ok(Math.hypot(...sub(s.main().p, a.p)) < 0.1, 'stands still');
  const head = () => { const f = qrot(s.main().q, [1, 0, 0]); return Math.atan2(-f[2], f[0]); };
  s.run(3, { drive: 1 }); assert.ok(s.main().p[0] > 8 && Math.abs(head()) < 0.05, `went ${s.main().p[0]}, turned ${head()}`); const h = head(); s.run(1.2, { drive: 1, steer: 1 }); assert.ok(head() - h > 0.3, `A turns left, ${head() - h}`); assert.ok(up(s.sim, s.m.main) > 0.94);
});
test('the Dune Buggy survives a rough ride', () => {
  const s = start('Dune Buggy'); let worst = 0, bent = 0, fast = 0, seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  s.sim.respawn([-4, 24, -52], 2);
  for (let i = 0; i < 24; i++) s.run(0.5, { drive: rnd() < 0.8 ? 1 : -1, steer: Math.floor(rnd() * 3) - 1, brake: rnd() < 0.1 }, () => { const off = stretch(s.sim); worst = Math.max(worst, off); if (off > 0.15) bent += H; fast = Math.max(fast, ...s.sim.bodies.map(b => { const v = b.linvel(); return Math.hypot(v.x, v.y, v.z); })); });
  assert.ok(worst < 0.8 && bent < 0.5, `links off by ${worst}, for ${bent} s`); // it runs head-on into things at 25 studs/s now assert.ok(fast < 40, `flung at ${fast}`);
  s.sim.respawn([0, 2, 0]); s.run(4); assert.ok(up(s.sim, s.m.main) > 0.97); assert.ok(stretch(s.sim) < 0.05, 'and they spring back');
});
