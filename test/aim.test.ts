import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Build, spec } from '../src/build.ts';
import { Drive, compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import type { V3 } from '../src/math.ts';
import { add, len, sub } from '../src/math.ts';
import { mountsOf } from '../src/mounts.ts';
import { H, idle } from '../src/sim.ts';
import { UP, built, direct, helmed, lifted, out, servos, shot, turret, twoTurrets } from './aimbench.ts';

const garage = (name: string) => { const b = new Build(); b.load(EXAMPLES.find(e => e.name === name)!.json()); return b; };
const saved = (name: string, sight?: V3) => { const b = new Build(); b.load(readFileSync(new URL(`./machines/${name}.json`, import.meta.url), 'utf8')); if (sight) { const p = spec('sight', sight, face('x')); assert.equal(b.blocked(p), null); b.place([p]); } return b; };
const ids = (b: Build) => { const m = compile(b.parts); return mountsOf(m, new Drive(m)).map(o => o.movers.map(k => k.part.id)); };
/** How far it points to the side of a place, in degrees, which is all a turret can do about it that does not raise its gun. */
const aside = (o: ReturnType<typeof out>) => { const { dir } = o.sim.aim.muzzle(o.mount()), w = o.mount().want; return Math.abs(Math.atan2(dir[0] * w[2] - dir[2] * w[0], dir[0] * w[0] + dir[2] * w[2])) * 57.3; };
const on = (x: number, y: number, z: number): V3 => [x, y + UP, z];

test('a Gun sight finds the motors that turn its gun, through worms, rings, servos, pistons and gears', () => {
  assert.deepEqual(ids(turret()), [['emotor']]); assert.deepEqual(ids(servos()).map(l => l.sort()), [['servo', 'servo']]); assert.deepEqual(ids(lifted()), [['piston']]); assert.deepEqual(ids(helmed()), [['helm']]);
  assert.deepEqual(ids(saved('aimtank', [3, 7, 1])), [['emotor', 'emotor']]); assert.deepEqual(ids(saved('turrettank-cannon', [3, 6, 0])), [['emotor']]); assert.deepEqual(ids(garage('Bullseye')), [['emotor', 'servo']]);
});
test('motors that drive the wheels are left alone', () => {
  for (const b of [saved('aimtank', [3, 7, 1]), garage('Bullseye')]) { const o = out(b); o.aim(on(0, 2, -80), 1.5); const mine = new Set(o.mount().movers.map(k => k.part.uid)); assert.ok(o.sim.aim.hands.size); for (const u of o.sim.aim.hands.keys()) assert.ok(mine.has(u)); const v = o.sim.bodies[o.m.main].linvel(); assert.ok(Math.hypot(v.x, v.z) < 0.5, 'it stays where it is'); o.sim.free(); }
});
test('a fixed gun says why it does not move, and still shows where it shoots', () => {
  const o = out(saved('offtank-gun', [4, 4, 0])); o.aim(on(0, 2, -80), 1); assert.equal(o.mount().trouble, 'Nothing here turns this gun'); assert.ok(o.sim.aim.lands(o.mount()).every(Number.isFinite)); assert.equal(o.sim.aim.hands.size, 0); assert.equal(o.sim.aim.ready, false); o.sim.free();
});
test('turrets come round, settle on the target and stay there', () => {
  for (const [name, b, to, sec] of [['ring', turret(), on(0, 2, -80), 5], ['full speed', turret({ tune: 0 }), on(-80, 2, 5), 4], ['loaded', turret({}, 5), on(0, 2, 80), 6], ['servos', servos(), on(60, 20, 70), 4], ['turned round', servos({ spin: 'ccw', channel: 'steer' }), on(80, 12, -40), 4], ['straight on the motor', direct(), on(0, 3, -80), 8], ['aimtank', saved('aimtank', [3, 7, 1]), on(0, 5, -80), 6], ['Bullseye', garage('Bullseye'), on(-60, 8, 50), 5]] as [string, Build, V3, number][]) {
    const o = out(b); o.aim(null, 1); let worst = 0, n = 0; o.aim(to, sec, {}, () => { if (++n * H > sec - 1) worst = Math.max(worst, aside(o)); }); assert.ok(worst < 0.3, `${name}: ${worst} degrees aside`); if (o.mount().movers.length > 1) assert.ok(o.mount().ready, name); o.sim.free();
  }
});
test('the shell goes where the sight says, near and far', () => {
  for (const to of [on(40, 0.5, -10), on(90, 12, -40), on(150, 0.5, 60)]) { const o = out(servos()); o.aim(null, 1); o.aim(to, 4); assert.ok(o.sim.aim.ready); if (to[1] < UP + 1) assert.ok(len(sub(o.sim.aim.lands(o.mount()), to)) < 9); const d = shot(o.sim, to); assert.ok(d < 1.2, `${to}: ${d}`); o.sim.free(); }
});
test('a better motor brings it round faster, and a heavy turret is slower', () => {
  const time = (b: Build) => { const o = out(b); o.aim(null, 1); let t = Infinity, n = 0; o.aim(on(0, 3, -80), 12, {}, () => { n++; if (t === Infinity && aside(o) < 1) t = n * H; }); o.sim.free(); return t; }; const quick = time(turret({ tune: 0 })), slow = time(turret()); assert.ok(quick < slow * 0.8, `${quick} ${slow}`); const light = time(direct()), heavy = time(direct(10)); assert.ok(light < heavy, `${light} ${heavy}`);
});
test('it stays on target while the machine drives, turns and looks along with it', () => {
  for (const b of [garage('Bullseye'), saved('aimtank', [3, 7, 1])]) {
    const o = out(b); o.aim(on(200, 5, -250), 6); for (const input of [{ drive: 1 }, { drive: 1, steer: 1 }]) { const r = o.aim(on(200, 5, -250), 4, input); assert.ok(r.worst < 1, `${b.name}: ${r.worst}`); } o.sim.free();
    // A place that moves along with the machine, as when somebody looks to the side while driving.
    const k = out(b), side = (): V3 => { const p = k.sim.pose(k.m.main).p; return [p[0] + 60, UP + 2, p[2] - 60]; }; k.aim(null, 1); let worst = 0; for (let i = 0; i < 9 / H; i++) { if (i % 2 === 0) k.sim.aim.at(side()); k.sim.step({ ...idle(), drive: 1 }); if (i * H > 6) worst = Math.max(worst, k.mount().off); } assert.ok((worst * 180) / Math.PI < 1.5, `${b.name}: ${(worst * 180) / Math.PI}`); k.sim.free();
  }
});
test('on the bumpy meadow it holds on too', () => {
  const o = out(garage('Bullseye'), { floor: false }), sim = o.sim; sim.spawn(o.m, [0, 4, 0]); let sum = 0, n = 0; for (let i = 0; i < 9 / H; i++) { const p = sim.pose(o.m.main).p; sim.aim.at([p[0] + 70, 3, p[2] + 70]); sim.step({ ...idle(), drive: 1 }); if (i * H > 4) { sum += o.mount().off; n++; } } assert.ok((sum / n) * 57.3 < 2, `${(sum / n) * 57.3}`); sim.free();
});
test('at its stops it waits, and says so', () => {
  const o = out(helmed()); const r = o.aim(on(-80, 3, 3), 5); assert.equal(r.when, Infinity); assert.equal(o.mount().trouble, 'It cannot turn that far round'); o.sim.free();
  const s = out(servos()); s.aim(on(20, 90, 0), 4); assert.match(s.mount().trouble!, /high/); s.sim.free(); const t = out(turret()); t.aim(on(4000, 0, 0), 2); assert.equal(t.mount().trouble, 'Too far for this gun'); t.sim.free();
});
test('every turret aims by itself', () => {
  const o = out(twoTurrets()); assert.equal(o.sim.aim.mounts.length, 2); o.aim(null, 1); o.aim(on(10, 2, -60), 5); for (const m of o.sim.aim.mounts) assert.ok(m.off < 0.06 && m.movers.length === 1, `${m.off}`); assert.notEqual(o.sim.aim.mounts[0].movers[0].part, o.sim.aim.mounts[1].movers[0].part); assert.ok(Math.abs(o.points(0).round - o.points(1).round) > 4, 'each from where it stands'); o.sim.free();
  assert.equal(out(twoTurrets(1)).sim.aim.mounts.length, 1); const all = out(twoTurrets(0), { every: true }); assert.equal(all.sim.aim.mounts.length, 2, 'a robot needs no sights'); all.aim(on(10, 2, -60), 5); assert.ok(all.sim.aim.mounts.every(m => m.off < 0.06)); all.sim.free();
});
test('a key that is held wins, and the sight takes over again after it', () => {
  const o = out(turret()); o.aim(null, 1); o.aim(on(80, 2, 0), 2); const was = o.points().round; o.aim(on(80, 2, 0), 1, { b: 1 }); assert.ok(Math.abs(o.points().round - was) > 15); assert.ok(o.mount().byHand); o.aim(on(80, 2, 0), 5); assert.ok(aside(o) < 0.3);
  o.sim.aim.rest(); const at = o.points().round; o.aim(null, 1); assert.ok(Math.abs(o.points().round - at) < 1, 'it stays'); o.aim(null, 1, { b: -1 }); assert.ok(Math.abs(o.points().round - at) > 15, 'the keys work as ever'); o.sim.free();
});
test('told how fast a target goes, it hits it on the move', () => {
  const o = out(servos({ tune: 4 })), v: V3 = [0, 0, 12]; let p = on(70, 8, -40); o.aim(null, 1); for (let i = 0; i < 3 / H; i++) { p = add(p, [0, 0, 12 * H]); o.sim.aim.at(p, v); o.sim.step(idle()); } assert.ok(o.sim.aim.ready); o.sim.guns.fire('fire'); let best = Infinity; for (let i = 0; i < 2 / H; i++) { p = add(p, [0, 0, 12 * H]); o.sim.aim.at(p, v); o.sim.step(idle()); for (const s of o.sim.guns.shells) { const a = s.body.translation(); best = Math.min(best, len(sub([a.x, a.y, a.z], p))); } } assert.ok(best < 1.8, `${best}`); o.sim.free();
});
test('a sight is saved like any part, and machines without one have nothing of it', () => {
  const b = turret(), c = new Build(); c.load(b.serialize()); assert.equal(c.serialize(), b.serialize()); assert.ok(c.parts.some(p => p.id === 'sight')); const o = out(saved('aimtank')); assert.equal(o.sim.aim.mounts.length, 0); o.aim(on(0, 2, -80), 1); assert.equal(o.sim.aim.hands.size, 0); o.sim.free();
  const lone = built([spec('beam', [0, 0, 0], face('x'), { n: 3 }), spec('sight', [0, 1, 0], face('x'))]); assert.ok(compile(lone.parts).notes.some(n => /gun/i.test(n.text)));
});
test('Bullseye is in the Garage, ready to go', () => { const b = garage('Bullseye'), m = compile(b.parts); assert.deepEqual(m.notes, []); const o = out(b); o.aim(null, 1); const r = o.aim(on(0, 3, -80), 4); assert.ok(r.when < 2.2, `${r.when}`); o.aim(on(300, 3, 0), 4, { drive: 1 }); const v = o.sim.bodies[m.main].linvel(); assert.ok(Math.hypot(v.x, v.z) > 15); o.sim.free(); });
