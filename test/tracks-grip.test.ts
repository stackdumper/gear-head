import test from 'node:test';
import assert from 'node:assert/strict';
import { Build, standing } from '../src/build.ts';
import { Drive, compile } from '../src/drivetrain.ts';
import { EXAMPLES } from '../src/examples.ts';
import { landAt } from '../src/land.ts';
import { cross, dot, qmul, qrot, sub } from '../src/math.ts';
import type { Quat, V3 } from '../src/math.ts';
import type { Input } from '../src/sim.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { trackFacts } from '../src/tracktalk.ts';
import { TREAD, digsAt, digsIn, dugIn } from '../src/treads.ts';
import { DECK } from '../src/world.ts';
import { RAPIER } from './util.ts';

const badger = (tune = 1) => { const b = new Build(); b.load(EXAMPLES.find(e => e.name === 'Mud Badger')!.json()); for (const p of b.parts) if (p.id === 'track') p.tune = tune; return b; };
const FLOOR = (1 << 16) | 0xffff, around = (k: 0 | 1 | 2, a: number): Quat => { const q: Quat = [0, 0, 0, Math.cos(a / 2)]; q[k] = Math.sin(a / 2); return q; };
/** On a slope of `deg` that goes up along x, of earth or of something hard. `yaw` turns the machine on it; `load` puts dead weight in the middle. */
function slope(b: Build, deg: number, { earth = true, yaw = 0, load = 0 } = {}) {
  const a = (deg * Math.PI) / 180, m = compile(b.parts), sim = new Sim(RAPIER), tip = around(2, a), rot = { x: 0, y: 0, z: tip[2], w: tip[3] };
  if (earth) { sim.world.createCollider(RAPIER.ColliderDesc.heightfield(40, 40, new Float32Array(41 * 41), { x: 1200, y: 1, z: 1200 }).setTranslation(0, 300, 0).setRotation(rot).setCollisionGroups(FLOOR)); sim.treads.digs = () => 1; }
  else sim.world.createCollider(RAPIER.ColliderDesc.cuboid(600, 1, 600).setTranslation(Math.sin(a), 300 - Math.cos(a), 0).setRotation(rot).setCollisionGroups(FLOOR));
  sim.world.step(); sim.spawn(m, [0, 300, 0]); const q = qmul(tip, around(1, yaw)), o = qrot(q, [0, standing(b.parts) + 0.05, 0]);
  for (const p of sim.bodies) { p.setTranslation({ x: o[0], y: 300 + o[1], z: o[2] }, true); p.setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }, true); }
  if (load) { const p = sim.bodies[m.main]; sim.world.createCollider(RAPIER.ColliderDesc.ball(1).setTranslation(0, 1, 0).setMass(load).setCollisionGroups(0), p); p.recomputeMassPropertiesFromColliders(); }
  sim.world.propagateModifiedBodyPositionsToColliders();
  const see = () => { const c = sim.bodies[m.main].worldCom(), v = sim.bodies[m.main].linvel(), w = sim.bodies[m.main].angvel(), p = sim.pose(m.main).q; return { c: [c.x, c.y, c.z] as V3, v: [v.x, v.y, v.z] as V3, f: qrot(p, sim.forward()), up: qrot(p, [0, 1, 0]), w: [w.x, w.y, w.z] as V3 }; };
  const run = (sec: number, input: () => Partial<Input>, each?: () => void) => { for (let i = 0; i < sec / H; i++) { sim.step({ ...idle(), ...input() }); each?.(); } };
  return { m, sim, see, run, down: [-Math.cos(a), -Math.sin(a), 0] as V3 };
}
/** How far it slips down while it drives across for four seconds, holding its line. */
function slips(b: Build, deg: number, o: { earth?: boolean; load?: number } = {}) {
  const s = slope(b, deg, { ...o, yaw: -Math.PI / 2 }), way: V3 = [0, 0, 1]; s.run(1, () => ({ brake: true })); const from = s.see().c;
  s.run(4, () => { const n = s.see(), off = dot(cross(way, n.f), n.up); return { drive: dot(n.v, way) < 8 ? 0.8 : 0, steer: Math.abs(off) < 0.03 ? 0 : Math.max(-1, Math.min(1, -off * 5)) }; }); return dot(sub(s.see().c, from), s.down);
}

test('what links hold in earth grows with the ground they cover, falls off with pressure, and has an end', () => {
  assert.ok(Math.abs(dugIn(20, 2000, 1) - 2 * dugIn(10, 2000, 1)) < 1e-9); assert.ok(Math.abs(dugIn(10, 2000, 1) - 2 * dugIn(10, 4000, 1)) < 1e-9); assert.equal(dugIn(50, 100, 1), TREAD.most); assert.equal(dugIn(10, 2000, 0), 0);
});
test('links dig into earth, sand, mud and snow, and not into decks, planks or salt', () => {
  for (const k of ['grass', 'road', 'sand', 'gravel', 'marsh', 'snow', 'mud']) assert.ok(digsIn(k) > 0, k); for (const k of ['deck', 'planks', 'salt', 'water', 'nonsense']) assert.equal(digsIn(k), 0, k);
  assert.equal(digsAt(0, 0, 0), 0, `the deck, ${DECK.hx} studs wide`); assert.equal(digsAt(60, landAt(60, 60) + 6, 60), 0, 'high above the grass there can only be something built');
});
test('under the same weight wide tracks hold across a slope of earth where narrow ones slide, and on a hard one both slide', () => {
  const load = 100, wide = slips(badger(), 31, { load }), slim = slips(badger(0), 31, { load }); assert.ok(wide < 5, `${wide}`); assert.ok(slim > 15, `${slim}`); for (const t of [0, 1]) assert.ok(slips(badger(t), 31, { load, earth: false }) > 15);
});
test('a very heavy machine on narrow tracks gains little', () => { const [soft, hard] = [true, false].map(earth => slips(badger(0), 31, { load: 250, earth })); assert.ok(soft > hard * 0.9, `${soft} of ${hard}`); });
test('it still turns on the spot in earth as fast as on a hard floor', () => {
  const turn = (earth: boolean, tune: number) => { const s = slope(badger(tune), 0, { earth }); let all = 0; s.run(1, () => ({})); s.run(4, () => ({ steer: 1 }), () => { all += s.see().w[1] * H; }); return all; };
  for (const t of [0, 1]) { const soft = turn(true, t), hard = turn(false, t); assert.ok(hard > 2 && soft > hard * 0.97, `${soft} of ${hard}`); }
});
test('left standing across a slope of earth it stays where it is', () => {
  for (const deg of [20, 30]) { const s = slope(badger(), deg, { yaw: -Math.PI / 2 }); s.run(2, () => ({ brake: true })); s.run(2, idle); const a = s.see().c; s.run(8, idle); assert.ok(Math.hypot(...sub(s.see().c, a)) < 0.03, `${deg}°: ${sub(s.see().c, a)}`); }
});
test('sliding and spinning over earth without a push, it only loses energy', () => {
  const s = slope(badger(), 0), e = () => s.sim.bodies.reduce((t, b) => { const v = b.linvel(), w = b.angvel(), I = b.principalInertia(); return t + (b.mass() * (v.x ** 2 + v.y ** 2 + v.z ** 2) + Math.max(I.x, I.y, I.z) * w.y ** 2) / 2 + b.mass() * 20 * b.worldCom().y; }, 0); s.run(1, () => ({}));
  for (const b of s.sim.bodies) { const w = b.linvel(); b.setLinvel({ x: w.x + 8, y: w.y, z: w.z + 9 }, true); } let last = e(), up = 0; const first = last; s.run(5, () => ({}), () => { const n = e(); up += Math.max(0, n - last); last = n; }); assert.ok(last < first - 100); assert.ok(up < (first - last) * 0.03, `${up} of ${first - last}`);
});
test('the bench says in plain words when wide tracks help', () => { const m = compile(badger().parts); assert.ok(trackFacts(m.tracks[0].part, m, new Drive(m)).some(f => /Wide or double tracks hold better on grass/.test(f.small))); });
