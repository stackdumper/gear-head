import test from 'node:test';
import assert from 'node:assert/strict';
import { Build, mirrored, spec } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import type { PartSpec } from '../src/build.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { RPM } from '../src/units.ts';
import { qrot } from '../src/math.ts';
import { PARTS, PART_LIST } from '../src/parts.ts';
import { curves, figures, pull, rated, steerLimit } from '../src/power.ts';
import { GRIP } from '../src/tyre.ts';
import { GRAVITY, H, Sim, idle } from '../src/sim.ts';
import { RAPIER, start } from './util.ts';

const ENGINES = PART_LIST.filter(p => p.engine).map(p => p.id), up = (s: ReturnType<typeof start>) => qrot(s.main().q, [0, 1, 0])[1];

test('twelve engines from about 10 to about 800 horsepower, and every step up costs weight', () => {
  assert.equal(ENGINES.length, 12); for (const old of ['emotor', 'petrol', 'v8', 'steam']) assert.ok(ENGINES.includes(old));
  for (const row of [['emotor', 'bigmotor'], ['hubmotor', 'fastmotor', 'twinmotor'], ['single', 'petrol', 'four', 'v8', 'v12']]) for (let i = 1; i < row.length; i++) { const [a, b] = [figures(row[i - 1]), figures(row[i])]; assert.ok(b.hp > a.hp * 1.4 && b.nm > a.nm && b.kg > a.kg, `${row[i]} over ${row[i - 1]}`); }
  const hp = ENGINES.map(id => figures(id).hp); assert.ok(Math.min(...hp) >= 8 && Math.min(...hp) <= 16, `${hp}`); assert.ok(Math.max(...hp) > 700 && Math.max(...hp) < 900, `${hp}`);
  for (const id of ENGINES) assert.equal(figures(id).kg, Math.round(PARTS[id].mass * 25));
});
test('they pull in their own way: electric at once, petrol once it revs, steam hardest standing still', () => {
  const best = (a: number[]) => a.indexOf(Math.max(...a)) / (a.length - 1);
  for (const id of ['emotor', 'bigmotor', 'hubmotor', 'fastmotor', 'twinmotor', 'steam']) assert.equal(curves(id).torque[0], 1, id);
  for (const id of ['single', 'petrol', 'four', 'v8', 'v12']) { const c = curves(id); assert.ok(c.torque[0] < 0.9 && best(c.torque) > 0.3, id); assert.ok(best(c.power) > 0.7 && c.power.at(-1)! < 0.05, `${id} is strongest near the top, and has nothing beyond it`); }
  assert.ok(figures('steam').rpm < 200 && figures('steam').nm > figures('v8').nm);
});
test('an engine gives all it has to wheels, and keeps a steady working speed for a crane', () => {
  const car = start('First Buggy').sim.engines[0], crane = start('Crane Truck').sim.engines.filter(e => e.part.channel !== 'drive');
  assert.ok(car.road); assert.ok(crane.length > 0 && crane.every(e => !e.road)); assert.ok(rated(car).speed > rated(crane[0]).speed * 2); assert.equal(pull(car, rated(car).speed), 0);
});
test('every engine turns a shaft, runs both ways round when mirrored, and loads again', () => {
  for (const id of ENGINES) {
    const b = new Build(), e = spec(id, [0, 2, 0], face('x'), { channel: 'on' }); assert.equal(b.place([e]).length, 1, id); assert.ok(mirrored(e)); const again = new Build(); again.load(b.serialize()); assert.equal(again.parts[0].id, id);
    if (PARTS[id].engine!.packs) b.place([spec('battery', [0, PARTS[id].cells.some(c => c[1]) ? 4 : 3, 0], face('x'))]); const sim = new Sim(RAPIER), m = compile(b.parts); sim.spawn(m, [0, 1, 0]); for (let t = 0; t < 2; t += H) sim.step(idle()); assert.ok(sim.engines[0].speed > PARTS[id].engine!.speed * 0.6, `${id} turns at ${sim.engines[0].speed}`);
  }
});
test('asking too much spins the wheels, and a power slide can be caught', () => {
  const s = start('Sunday Roadster'); s.track(); s.run(1); let spin = 0; s.run(1.5, { drive: 1, steer: 1 }, () => { spin = Math.max(spin, ...s.sim.wheels.map(w => w.slip)); }); assert.ok(spin > 3, `${spin}`);
  s.run(1.5, { drive: 0.4 }); const v = s.sim.bodies[s.m.main].linvel(), f = qrot(s.main().q, [1, 0, 0]); assert.ok(Math.abs(Math.atan2(f[2] * v.x - f[0] * v.z, f[0] * v.x + f[2] * v.z)) < 0.15, 'straight again'); assert.ok(up(s) > 0.95);
});
test('nothing goes through a thin wall or the ground at top speed', () => {
  for (const name of ['Red Comet', 'Sunday Roadster', 'First Motorbike', 'Dune Buggy', 'Homemade 4x4']) {
    const s = start(name); s.track(); const at = 420; s.sim.world.createCollider(RAPIER.ColliderDesc.cuboid(0.15, 4, 60).setTranslation(at, 104, 0).setCollisionGroups((1 << 16) | 0xffff)); s.run(0.5);
    let fast = 0, low = 999; for (let t = 0; t < 26 && s.main().p[0] < at - 12; t += 0.1) { s.run(0.1, { drive: 1 }); if (s.sim.engines[0].speed > rated(s.sim.engines[0]).speed * 0.85) s.sim.shift(1); fast = Math.max(fast, s.speed()); }
    s.run(3, { drive: 1 }, () => { low = Math.min(low, ...s.sim.bodies.map(b => b.worldCom().y)); });
    assert.ok(Math.max(...s.sim.bodies.map(b => b.worldCom().x)) < at + 1, `${name} went through at ${fast}`); assert.ok(low > 98.5, `${name} sank to ${low}`); assert.ok(Math.hypot(...s.main().p) < 1000);
  }
  for (const name of ['Red Comet', 'Dune Buggy']) { const s = start(name); s.track(); s.sim.spawn(s.m, [0, 240, 0]); let low = 999; s.run(6, {}, () => { low = Math.min(low, s.sim.bodies[s.m.main].worldCom().y); }); assert.ok(low > 98.5 && Number.isFinite(low), `${name} fell to ${low}`); }
});
test('steering help leaves everyday speeds alone, follows the wheelbase, and can be switched off', () => {
  const at = (v: number, l: number) => (steerLimit(v, l, GRIP * GRAVITY) * 180) / Math.PI;
  for (const l of [5, 7, 10]) assert.ok(at(10, l) > 34.4, `all the way at 10 studs/s with ${l} between the axles`); assert.ok(at(20, 7) > 24 && at(20, 14) > at(20, 7) + 10 && at(60, 7) < 8);
  const turned = (help: boolean) => { const s = start('Red Comet'); s.sim.help = help; s.track(); s.run(1); s.run(1, { drive: 1 }, () => { for (const b of s.sim.bodies) b.setLinvel({ x: 45, y: b.linvel().y, z: 0 }, true); }); let most = 0, up = 1; const flat = s.speed(); s.run(0.5, { drive: 1, steer: 1 }, () => { most = Math.max(most, Math.abs(s.sim.steer)); up = Math.min(up, qrot(s.main().q, [0, 1, 0])[1]); }); return { flat, most, up }; };
  const on = turned(true), off = turned(false); assert.ok(on.flat > 35 && on.most < off.most, `${on.most} at ${on.flat}, ${off.most} without`); assert.ok(on.up > 0.95 && off.up > 0.95);
});
test('an engine gives what its card says on any shafts, and Steady is a setting that old machines get where they need it', () => {
  const run = (tune: number, gears: boolean) => { const b = new Build(), z = face('z'), y = face('y'); b.place([spec('beam', [0, 0, 2], y, { n: 6 }), spec('petrol', [0, 4, 0], z, { tune }), spec('axle', [0, 4, 2], z, { n: 3 })]); if (gears) b.place([spec('beam', [3, 0, 2], y, { n: 6 }), spec('beam', [1, 0, 2], face('x'), { n: 2 }), spec('axle', [3, 4, 2], z, { n: 3 }), spec('gear40', [0, 4, 3], z), spec('gear8', [3, 4, 3], z)]); const s = new Sim(RAPIER); s.spawn(compile(b.parts), [0, 0.03, 0]); for (let i = 0; i < 1200; i++) s.step({ ...idle(), drive: 1 }); return Math.max(...s.drive!.speeds().map(Math.abs)) * RPM; };
  const top = figures('petrol').rpm, slow = figures('petrol', false).rpm; assert.ok(slow < top / 2); for (const [tune, want] of [[0, top], [1, slow]]) { const bare = run(tune, false), up = run(tune, true); assert.ok(Math.abs(bare / want - 1) < 0.06, `${bare} against ${want}`); assert.ok(Math.abs(up / want / 5 - 1) < 0.08, `five times ${want}, got ${up}`); }
  const bare = (parts: PartSpec[]) => { const b = new Build(); b.place(parts); const d = JSON.parse(b.serialize()); for (const p of d.parts) if (PARTS[p[0]].engine) p.length = 9; const o = new Build(); o.load(JSON.stringify(d)); return o; };
  for (const e of EXAMPLES) if (e.name !== 'Bullseye') /* newer than Steady, and its turret runs at full on purpose */ assert.equal(bare(e.parts).serialize().replace(/"name":"[^"]*"/, ''), e.json().replace(/"name":"[^"]*"/, ''), `${e.name}: an old save gets the settings the example has now`);
  assert.equal(bare([spec('petrol', [0, 1, 0], face('x')), spec('gear40', [2, 1, 0], face('x'))]).parts[0].tune, 0, 'gears for speed run at full');
});
