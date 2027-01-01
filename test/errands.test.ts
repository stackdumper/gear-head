import test from 'node:test';
import assert from 'node:assert/strict';
import { Errands, OFFER } from '../src/errands.ts';
import type { Build } from '../src/build.ts';
import { spec } from '../src/build.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { noseUp, whatItMoves } from '../src/rescue.ts';
import type { V3 } from '../src/math.ts';
import { clamp, len, qrot } from '../src/math.ts';
import type { Input } from '../src/sim.ts';
import { H, idle } from '../src/sim.ts';
import { RINGS, RING_R } from '../src/course.ts';
import { FOOT, JOBS, PROPS, groundAt, roadAt } from '../src/world.ts';
import { start } from './util.ts';

const job = (id: string) => JOBS.find(j => j.id === id)!, angle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** A machine out on an errand, with an autopilot that only uses the keys a player has. */
function outing(name: string, id: string, change?: (b: Build) => void) {
  const s = start(name, change), e = new Errands(), j = job(id), { sim } = s, { grip } = sim; e.begin(sim); e.current = JOBS.indexOf(j);
  const run = (sec: number, input: () => Partial<Input>, stop: () => boolean = () => false) => {
    for (let t = 0; t < sec; t += H) { if (stop()) return true; sim.step({ ...idle(), ...input() }); e.update(H, sim); }
    return stop();
  };
  const facing = () => { const f = qrot(s.main().q, [1, 0, 0]); return Math.atan2(-f[2], f[0]); };
  const toward = (x: number, z: number, top = 8) => () => { const p = s.main().p, err = angle(Math.atan2(p[2] - z, x - p[0]) - facing()); return { drive: clamp(top - s.speed(), -1, 1), steer: clamp(err * 2.5, -1, 1) }; };
  const cargo = () => e.where(sim, JOBS.indexOf(j)), magnet = () => grip.face(grip.magnets[0]).at;
  const near = (x: number, z: number, r: number, of: () => V3 = () => s.main().p) => () => Math.hypot(of()[0] - x, of()[2] - z) < r;
  const wait = (sec: number) => run(sec, () => ({ brake: true })), sees = () => grip.reach().some(r => r.prop === j.prop);
  return { ...s, e, j, grip, run, toward, cargo, magnet, near, wait, sees, facing };
}
/** Flies the magnet to a spot with the keys a player has. */
const pilot = (o: ReturnType<typeof outing>, top = 7) => (to: V3) => () => { // point at it, go, and tap the climb keys
    const m = o.magnet(), v = o.sim.bodies[o.m.main].linvel(), w = o.sim.bodies[o.m.main].angvel(), yaw = o.facing(), dist = Math.hypot(to[0] - m[0], to[2] - m[2]);
    const err = dist > 1 ? angle(Math.atan2(m[2] - to[2], to[0] - m[0]) - yaw) : 0, ahead = v.x * Math.cos(yaw) - v.z * Math.sin(yaw);
    return { drive: Math.abs(err) > 0.5 ? 0 : key(clamp(dist * 0.35, 0, top) - ahead, 0.5), steer: key(err * 1.5 - w.y * 1.2, 0.15), a: key((to[1] - m[1]) * 0.8 - v.y, 0.4) };
  };
const key = (x: number, d: number) => (Math.abs(x) < d ? 0 : Math.sign(x));
const steady = (gap: V3, what: string, most = 0.12) => assert.ok(len(gap) < most, `${what} hangs loose by ${len(gap)}`);

test('First Buggy takes the picnic basket from start to finish', () => {
  const o = outing('First Buggy', 'picnic');
  assert.ok(o.run(20, o.toward(o.j.from[0], o.j.from[2]), o.sees), 'gets to the basket');
  assert.equal(o.grip.toggle(), 'held'); o.wait(2); steady(o.grip.gap(o.grip.holds[0]), 'basket');
  for (const [x, z] of [[57, 14], [70, 9]]) assert.ok(o.run(20, o.toward(x, z), o.near(x, z, 4)), `gets to ${x},${z}`);
  assert.ok(o.run(20, o.toward(o.j.to[0], o.j.to[2], 5), o.near(o.j.to[0], o.j.to[2], 2.5, o.cargo)), 'gets to the blanket');
  o.wait(1.5); assert.equal(o.e.goal(o.sim)!.stage, 'letgo'); assert.equal(o.e.done.size, 0, 'not while it is still held');
  assert.equal(o.grip.toggle(), 'released'); o.wait(2); assert.ok(o.e.done.has('picnic'));
});
test('Crane Truck puts the bird house on the stump', () => {
  const o = outing('Crane Truck', 'birdhouse'), boom = o.sim.joints[1];
  o.sim.spawn(o.m, [o.j.from[0] - 9, 2, o.j.from[2] - 2], 0); o.wait(2);
  assert.equal(o.grip.toggle(), 'held'); o.wait(1.5); assert.ok(o.run(3, () => ({ b: 1, brake: true }), () => o.sim.joints[1].value > 0.8)); o.wait(1);
  steady(o.grip.gap(o.grip.holds[0]), 'bird house'); assert.ok(boom);
  o.sim.respawn([o.j.to[0] - 15, 1.8, o.j.to[2] - 2], 0); assert.equal(o.grip.holds.length, 1, 'keeps hold when set upright');
  assert.ok(o.run(3, () => ({ b: 1, brake: true }), () => o.sim.joints[1].value > 0.8)); o.wait(1.5);
  assert.ok(o.run(12, () => ({ drive: o.speed() > 2.5 ? 0 : Math.sign(o.j.to[0] - o.cargo()[0]) * 0.6 }), () => Math.abs(o.j.to[0] - o.cargo()[0]) < 0.5)); o.wait(1.5);
  o.run(3, () => ({ b: -1, brake: true }), () => o.cargo()[1] - o.j.size[1] < o.j.to[1] + 0.4); o.wait(1);
  o.grip.toggle(); o.wait(2); assert.ok(o.e.done.has('birdhouse'), `ended at ${o.cargo()}`);
});
test('Steam Tractor carries the heavy bench on its tail', () => {
  const o = outing('Steam Tractor', 'bench');
  o.sim.spawn(o.m, [o.j.from[0] + 4, 2, o.j.from[2] + 6], -1); o.wait(1);
  assert.ok(o.run(6, () => ({ drive: -0.4 }), o.sees)); o.grip.toggle(); o.wait(2); steady(o.grip.gap(o.grip.holds[0]), 'bench');
  assert.ok(o.run(15, o.toward(-38, 14, 7), o.near(-38, 14, 4)), 'round the corner of the bench');
  assert.ok(o.run(30, o.toward(o.j.to[0], o.j.to[2] + 4, 7), o.near(o.j.to[0], o.j.to[2], 2.5, o.cargo)), `reaches the knoll, got to ${o.main().p}`);
  o.wait(2); o.grip.toggle(); o.wait(2); assert.ok(o.e.done.has('bench'));
});
test('Delivery Airship brings the lantern up to the lighthouse', () => {
  const o = outing('Delivery Airship', 'lantern'), fly = pilot(o);
  const [x, y, z] = o.j.from; o.sim.spawn(o.m, [x, y + 6, z], 0);
  assert.ok(o.run(20, fly([x, y + 2.9, z]), o.sees)); o.grip.toggle(); o.run(3, fly([x, y + 14, z])); steady(o.grip.gap(o.grip.holds[0]), 'lantern');
  const [u, v, w] = o.j.to; assert.ok(o.run(40, fly([u, v + 6, w]), o.near(u, w, 1.6, o.cargo)), `crosses the pond, got to ${o.magnet()}`);
  assert.ok(o.run(15, fly([u, v + 2.6, w]), () => o.cargo()[1] - o.j.size[1] < v + 0.8)); o.grip.toggle(); o.run(2.5, () => ({ a: 1 })); assert.ok(o.e.done.has('lantern'), `ended at ${o.cargo()}`);
});
test('a load has weight, and lets go cleanly', () => {
  const hover = (load: boolean) => { const o = outing('Delivery Airship', 'lantern'); o.sim.spawn(o.m, [40, 14, 60], 0); if (load) { o.sim.moveProp(o.j.prop, [40, 12, 60]); o.grip.take(o.grip.magnets[0], o.j.prop); } o.run(20, () => ({})); return o.main().p[1]; };
  const light = hover(false), heavy = hover(true); assert.ok(heavy < light - 2, `floats at ${heavy} with a load, ${light} without`);
});
test('any loose thing can be held without shaking the machine', () => {
  for (const name of ['First Buggy', 'Crane Truck', 'Steam Tractor']) for (const kind of ['crate', 'ball', 'pin']) {
    const o = outing(name, 'picnic'), prop = PROPS.findIndex(p => p.kind === kind), m = o.grip.magnets[0]; o.sim.spawn(o.m, [84, 2.5, -24], 0); o.run(1.8, () => ({ b: 1, brake: true })); o.wait(1);
    const f = o.grip.face(m), r = 2.6; o.sim.moveProp(prop, [f.at[0] + f.dir[0] * r, f.at[1] + f.dir[1] * r + (m.hang ? 0.5 : 0), f.at[2] + f.dir[2] * r]); o.grip.take(m, prop); o.wait(2);
    let spin = 0; o.run(4, () => ({ drive: 0.35, steer: 0.4, a: 1, b: 0.3 }), () => { for (const b of o.sim.bodies.slice(0, 1)) { const w = b.angvel(); spin = Math.max(spin, Math.hypot(w.x, w.z)); } return false; });
    assert.equal(o.grip.holds.length, 1, `${name} dropped the ${kind}`); steady(o.grip.gap(o.grip.holds[0]), `${name}: ${kind}`, 0.25);
    assert.ok(spin < 2.5, `${name} with ${kind} rocks at ${spin}`); assert.ok(qrot(o.main().q, [0, 1, 0])[1] > 0.85, `${name} with ${kind} tipped over`);
  }
});
test('lost cargo comes back, and progress is remembered', () => {
  const o = outing('First Buggy', 'bench'), i = JOBS.indexOf(o.j);
  o.sim.moveProp(o.j.prop, [145, 30, 0]); assert.deepEqual(o.e.update(H, o.sim), [{ kind: 'returned', index: i }]); assert.ok(Math.hypot(o.cargo()[0] - o.j.from[0], o.cargo()[2] - o.j.from[2]) < 0.1);
  o.sim.moveProp(o.j.prop, [10, groundAt(10, 47) + 1, 47]); assert.ok(o.e.goal(o.sim)!.away, 'can be fetched back by hand'); o.e.sendHome(o.sim, i); assert.ok(!o.e.goal(o.sim)!.away);
  const again = new Errands(['picnic', 'nonsense', 7]); assert.deepEqual([...again.done], ['picnic']); assert.equal(JOBS[again.current].id, 'seeds'); again.begin(o.sim); o.wait(1);
  assert.ok(Math.abs(again.where(o.sim, 0)[0] - job('picnic').to[0]) < 0.3, 'a finished delivery stays where it was brought');
  for (const junk of [null, {}, 'picnic', 3]) assert.equal(new Errands(junk).done.size, 0);
});
test('First Buggy can do the two errands offered after the picnic, all the way from the bench', () => {
  const e = new Errands(['picnic']); assert.equal(JOBS[e.current].id, 'seeds'); e.next(); assert.equal(JOBS[e.current].id, 'market'); assert.deepEqual([...OFFER].sort(), JOBS.map((_, i) => i), 'every errand gets its turn');
  for (const [id, there, on] of [['seeds', [[FOOT + 5, 0], [58, 2], [84, 1]], [[74, -31]]], ['market', [[FOOT + 5, 0], [48, 17], [38, 27], [20, 27.5], [-26, 27.5], [-38, 16]], [[-64, 8]]]] as [string, [number, number][], [number, number][]][]) {
    const o = outing('First Buggy', id);
    for (const [x, z] of there) assert.ok(o.run(30, o.toward(x, z), o.near(x, z, 4)), `${id}: gets to ${x},${z}, not ${o.main().p}`);
    assert.ok(o.run(20, o.toward(o.j.from[0], o.j.from[2], 5), o.sees), `${id}: finds it`); assert.equal(o.grip.toggle(), 'held'); o.wait(1);
    for (const [x, z] of on) assert.ok(o.run(40, o.toward(x, z), o.near(x, z, 3)), `${id}: gets to ${x},${z}, not ${o.main().p}`);
    assert.ok(o.run(20, o.toward(o.j.to[0], o.j.to[2], 4), o.near(o.j.to[0], o.j.to[2], 1, o.cargo)), `${id}: brings it, not ${o.cargo()}`);
    o.wait(1); assert.equal(o.e.goal(o.sim)!.stage, 'letgo'); o.grip.toggle(); o.wait(2); assert.ok(o.e.done.has(id), id);
  }
});
/** Up to the millstone from below, or from above for a magnet on the tail, and off with it. */
function haul(name: string, top = 8, askew = 0) {
  const o = outing(name, 'millstone'), tail = name === 'Steam Tractor', [x, y, z] = o.j.from, yaw = Math.atan2(z - o.j.to[2], o.j.to[0] - x) + askew, d = tail ? 6.1 : -8.1;
  o.sim.spawn(o.m, [x + Math.cos(yaw) * d, y + 2.5, z - Math.sin(yaw) * d], yaw); o.wait(1);
  assert.ok(o.run(6, () => ({ drive: tail ? -0.35 : 0.35 }), o.sees), `${name} reaches the stone`); o.grip.toggle(); o.wait(1.5); assert.equal(o.grip.holds.length, 1);
  const home = o.run(40, o.toward(o.j.to[0], o.j.to[2], top), o.near(o.j.to[0], o.j.to[2], 2.6, o.cargo)); o.wait(1.5); if (o.grip.holds.length) o.grip.toggle(); o.wait(2);
  return { ...o, home };
}
test('the Steam Tractor and the 4x4 bring the millstone up to the mill, First Buggy cannot', () => {
  for (const name of ['Steam Tractor', 'Homemade 4x4']) { const o = haul(name); assert.ok(o.home && o.e.done.has('millstone'), `${name} ended at ${o.cargo()}`); }
  for (const askew of [-0.7, 0.7]) { const o = haul('Steam Tractor', 6, askew); assert.ok(o.home && o.e.done.has('millstone'), `starting ${askew} off line it ended at ${o.cargo()}`); } // so it must steer with the stone on
  for (const top of [3, 8]) { const o = haul('First Buggy', top); assert.ok(!o.e.done.has('millstone')); assert.ok(Math.hypot(o.cargo()[0] - o.j.from[0], o.cargo()[2] - o.j.from[2]) < 10, `got to ${o.cargo()}`); }
});
test('the stock airship cannot lift the millstone, nor drag it into the yard; one more balloon and two more propellers do it', () => {
  for (const via of [[], [[-52, 66]], [[-14, 46], [2, 60], [-2, 68]]] as [number, number][][]) {
    const o = outing('Delivery Airship', 'millstone'), fly = pilot(o), [x, y, z] = o.j.from, [u, v, w] = o.j.to; o.sim.spawn(o.m, [x, y + 5, z], 0);
    assert.ok(o.run(20, fly([x, y + 1.4, z]), o.sees)); o.grip.toggle(); let most = 0; o.run(5, () => ({ a: 1 }), () => { most = Math.max(most, o.cargo()[1] - y); return false; }); assert.ok(most < 1.2, `lifts it by ${most}`);
    for (const [a, b] of via) o.run(40, () => ({ ...fly([a, v, b])(), a: 1 }), o.near(a, b, 3, o.cargo));
    assert.ok(!o.run(50, () => ({ ...fly([u, v, w])(), a: 1 }), () => o.e.over(o.sim, o.e.current)), 'stays outside the hedge'); o.grip.release(); o.wait(2); assert.ok(!o.e.done.has('millstone'));
  }
  // One more balloon, and a second and third propeller to climb with.
  const o = outing('Delivery Airship', 'millstone', b => { const { rot } = b.parts.find(q => q.id === 'balloon')!; assert.equal(b.place([spec('balloon', [1, 5, 0], rot), ...[5, -5].flatMap(x => [spec('emotor', [x, 3, 0], face('-y'), { channel: 'a' }), spec('prop', [x, 1, 0], face('y'))])]).length, 5); });
  const fly = pilot(o), [x, y, z] = o.j.from, [u, v, w] = o.j.to; o.sim.spawn(o.m, [x, y + 5, z], 0); assert.ok(o.run(30, fly([x, y + 1.4, z]), o.sees)); o.grip.toggle(); o.run(12, fly([x, y + 16, z]));
  assert.ok(o.run(40, fly([u, v + 14, w]), o.near(u, w, 1.5, o.cargo)), `comes over the hedge, got to ${o.cargo()}`); assert.ok(o.run(15, fly([u, v + 1, w]), () => o.cargo()[1] < v + 0.8)); o.grip.toggle(); o.run(2.5, () => ({ a: 1 })); assert.ok(o.e.done.has('millstone'), `ended at ${o.cargo()}`);
});
test('nothing that hovers gets the apples under the market roof', () => {
  const [u, v, w] = JOBS.find(j => j.id === 'market')!.to;
  for (let k = 0; k < 8; k++) for (const low of [true, false]) {
    const o = outing('Delivery Airship', 'market'), fly = pilot(o, low ? 7 : 14), a = (k / 8) * Math.PI * 2, x = u + Math.cos(a) * 12.5, z = w + Math.sin(a) * 12.5, y = groundAt(x, z);
    o.sim.moveProp(o.j.prop, [x, y + 0.6, z]); o.sim.spawn(o.m, [x, y + 5, z], Math.atan2(z - w, u - x)); assert.ok(o.run(20, fly([x, y + 1.8, z]), o.sees)); o.grip.toggle();
    // Skimming the grass, or falling in from above; and letting go at the last moment, in case it slides the rest of the way.
    const over = o.run(25, fly([u, v + (low ? 1.9 : 9), w]), () => o.e.over(o.sim, o.e.current) || (low && k % 2 === 1 && o.near(u, w, 7.5, o.cargo)())); assert.ok(!over || (low && k % 2 === 1), `gets in from ${k}`);
    o.grip.toggle(); o.run(3, () => ({ a: 1 })); assert.ok(!o.e.done.has('market'), `from ${k}: ends at ${o.cargo()}`);
  }
});
test('old saves still load, new errands come last in the list, and the new places keep clear of the lane and the rings', () => {
  const old = ['picnic', 'birdhouse', 'bench', 'lantern']; assert.deepEqual(JOBS.slice(0, 4).map(j => j.id), old);
  const e = new Errands(old), sim = start('First Buggy').sim; assert.equal(e.done.size, 4); assert.ok(!e.finished); e.begin(sim);
  assert.equal(e.goal(sim)!.job.id, 'seeds'); assert.equal(e.goal(sim)!.place, 2); assert.equal(new Errands(JOBS.map(j => j.id)).finished, true);
  for (const p of PROPS.slice(JOBS[3].prop + 1)) {
    if (p.kind !== 'site') continue;
    const wide = p.shape === 'cyl' ? p.size[0] : Math.hypot(p.size[0], p.size[2]);
    if (p.size[1] < 2 || p.shape === 'cyl') assert.ok(roadAt(p.pos[0], p.pos[2]).d - wide > 5, `${p.pos} is ${roadAt(p.pos[0], p.pos[2]).d - wide} from the lane`);
    for (const r of RINGS) assert.ok(Math.hypot(r.pos[0] - p.pos[0], r.pos[2] - p.pos[2]) > wide + RING_R || p.pos[1] + p.size[1] < r.pos[1] - RING_R - 1, 'under a ring');
  }
});
test('the hint for a crane says which way it really swings', () => {
  for (const e of EXAMPLES) {
    const s = start(e.name);
    for (const [i, x] of (['a', 'b', 'c'] as const).entries()) for (const g of s.sim.engines.filter(q => q.part.channel === x)) {
      const said = whatItMoves(s.sim, g.node); if (!said.startsWith('swing')) continue;
      const j = s.m.joints.find(q => q.node >= 0 && q.kind === 'turn' && Math.abs(q.dir[1]) === 1 && Math.abs(s.sim.drive!.effect(g.node)[q.node]) > 1e-6)!, b = j.b === s.m.main ? j.a : j.b;
      const way = (n: number) => { const f = qrot(s.sim.pose(n).q, [1, 0, 0]); return Math.atan2(-f[2], f[0]); }, rel = () => angle(way(b) - way(s.m.main)); s.sim.spawn(s.m, [0, 2, 0], 0); s.run(1, { brake: true });
      const r0 = rel(); s.run(0.8, { [x]: 1, brake: true }); assert.equal(said, angle(rel() - r0) > 0 ? 'swing left, right' : 'swing right, left', `${e.name} ${i}`);
    }
  }
});
test('a heavy tail that lifts the steering wheels is noticed, and the tractor stands up to it', () => {
  const light = (b: Build) => { b.remove([b.parts.find(q => q.id === 'ballast')!.uid]); };
  for (const [change, up] of [[light, true], [undefined, false]] as [((b: Build) => void) | undefined, boolean][]) {
    const o = outing('Steam Tractor', 'millstone', change), [x, y, z] = o.j.from; o.sim.spawn(o.m, [x + 6.1, y + 2.5, z], 0); o.wait(2); assert.ok(!noseUp(o.sim));
    assert.ok(o.run(6, () => ({ drive: -0.35 }), o.sees)); o.grip.toggle(); o.wait(1); const a = o.facing(); let air = 0; o.run(4, () => ({ drive: 1, steer: -1 }), () => { if (noseUp(o.sim)) air++; return false; });
    assert.equal(air > 240, up); assert.equal(Math.abs(angle(o.facing() - a)) > 0.5, !up);
  }
});
