import test from 'node:test';
import assert from 'node:assert/strict';
import type { PartSpec } from '../src/build.ts';
import { Build, dirOf, liftNeeded, spec } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import type { V3 } from '../src/math.ts';
import { ROTS, norm, qrot, sub } from '../src/math.ts';
import { pick, propose } from '../src/placement.ts';
import { PARTS } from '../src/parts.ts';
import type { Input } from '../src/sim.ts';
import { GRAVITY, H, Sim, idle } from '../src/sim.ts';
import { setWorld } from '../src/land.ts';
import { rated } from '../src/power.ts';
import { groundAt } from '../src/world.ts';
import { RAPIER, start } from './util.ts';

const make = (parts: PartSpec[], at: V3 = [0, 60, 0]) => {
  const b = new Build(); assert.equal(b.place(parts).length, parts.length);
  const sim = new Sim(RAPIER), m = compile(b.parts); sim.spawn(m, at); return { sim, m, body: sim.bodies[m.main] };
};
const seen = (s: ReturnType<typeof start>) => {
  const { p, q } = s.main(), f = qrot(q, [1, 0, 0]), v = s.sim.bodies[s.m.main].linvel();
  return { p, up: qrot(q, [0, 1, 0])[1], climb: Math.asin(f[1]), heading: Math.atan2(-f[2], f[0]), high: p[1] - groundAt(p[0], p[2]), v: Math.hypot(v.x, v.y, v.z), sink: -v.y, down: s.sim.wheels.filter(w => w.grounded).length };
};
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

test('a wing lifts towards its curved side, whichever way it is blown, and only when moving', () => {
  const lift = (up: string, speed: number) => {
    const { sim, body } = make([spec('beam', [0, 1, -3], face('z'), { n: 7 }), spec('wing', [0, 2, -3], face('z', up), { n: 7 })]);
    body.setLinvel({ x: speed, y: 0, z: 0 }, true); sim.step(idle()); return body.linvel().y / H + GRAVITY;
  };
  assert.ok(Math.abs(lift('y', 0)) < 0.3); assert.ok(lift('y', 20) > 15); assert.ok(lift('y', -20) > 15); assert.ok(lift('-y', 20) < -15);
  assert.ok(lift('y', 20) > 3 * lift('y', 10)); // speed squared
});
test('air never gives a wing energy', () => {
  const { sim, body } = make([spec('beam', [0, 1, -3], face('z'), { n: 7 }), spec('wing', [0, 2, -3], face('z'), { n: 7 }), spec('flap', [-2, 2, -3], face('z'), { n: 7 })]);
  for (const v of [[20, 0, 0], [15, 9, 3], [-12, -20, 6], [2, 30, 0]] as V3[]) {
    body.setTranslation({ x: 0, y: 60, z: 0 }, true); body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true); body.setLinvel({ x: v[0], y: v[1], z: v[2] }, true); body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    const mass = body.mass(), before = 0.5 * mass * (v[0] ** 2 + v[1] ** 2 + v[2] ** 2) + mass * GRAVITY * body.worldCom().y; sim.step(idle());
    const u = body.linvel(); assert.ok(0.5 * mass * (u.x ** 2 + u.y ** 2 + u.z ** 2) + mass * GRAVITY * body.worldCom().y <= before + 0.01 * mass, String(v));
  }
});
test('flaps find their own job from where they sit', () => {
  const s = start('Mallard Mk I'), at = (id: V3) => s.sim.flaps.find(f => String(f.part.pos) === String(id))!;
  const tail = s.sim.flaps.find(f => f.part.pos[0] === -10 && f.part.pos[1] === 4 && f.part.pos[2] > 0)!, tip = s.sim.flaps.find(f => f.part.pos[0] === 1 && f.part.pos[2] > 0)!, twin = s.sim.flaps.find(f => f.part.pos[0] === 1 && f.part.pos[2] < 0)!, fin = at([-10, 5, 0]);
  assert.ok(tail.pitch < -0.9); assert.ok(tip.bank > 0.9 && twin.bank < -0.9 && Math.abs(tip.pitch) < 0.3); assert.ok(Math.abs(fin.turn) > 0.9 && Math.abs(fin.pitch) < 0.05);
});
test('wings reach out sideways and flaps stand up as fins when clicked on', () => {
  const b = new Build(); b.place([spec('beam', [-3, 2, 0], face('x'), { n: 7 })]);
  const click = (id: string, o: V3, to: V3) => propose(b, { id, n: 4, color: 0, turn: 0 }, pick(b, { o, d: norm(sub(to, o)) })!);
  const w = click('wing', [1, 2, 9], [1, 2, 0.5]); assert.equal(w.why, null); assert.equal(Math.abs(dirOf(w.part)[2]), 1); assert.equal(ROTS[w.part.rot][1][1], 1);
  const l = click('wing', [1, 2, -9], [1, 2, -0.5]); assert.equal(l.why, null); assert.ok(l.part.pos[2] < 0);
  const f = click('flap', [-3, 9, 0.1], [-3, 2.5, 0]); assert.equal(f.why, null); assert.equal(Math.abs(dirOf(f.part)[1]), 1); assert.equal(Math.abs(ROTS[f.part.rot][1][2]), 1);
});
test('the big propeller pushes harder, given an engine that can turn it', () => {
  const pull = (prop: string) => {
    const { sim, body, m } = make([spec('beam', [0, 0, 0], face('x'), { n: 3 }), spec('v8', [0, 1, 0], face('x')), spec(prop, [3, 1, 0], face('x')), spec('ballast', [-1, 0, 0])]);
    let v = 0; for (let i = 0; i < 120; i++) { const a = body.linvel().x; sim.step({ ...idle(), drive: 1 }); v = body.linvel().x - a; } return (v / H) * sim.bodies.reduce((s, b) => s + b.mass(), 0) / Math.max(1, m.bodies.length);
  };
  const small = pull('prop'), big = pull('propL'); assert.ok(big > small * 1.4, `${small} then ${big}`); assert.ok(PARTS.propL.prop!.r > PARTS.prop.prop!.r);
});

test('fighter plane: takes off, climbs, turns both ways, and levels out', () => {
  const s = start('Mallard Mk I'), p0 = s.run(1).p, p1 = s.run(4).p; assert.ok(Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) < 0.05, 'creeps while parked');
  let off = 0; s.run(6, { drive: 1, a: 1 }, () => { if (!off && !seen(s).down && seen(s).high > 1.5) off = s.main().p[0]; });
  assert.ok(off > 5 && off < 40, `left the ground at x=${off}`); assert.ok(seen(s).high > 7, `climbed to ${seen(s).high}`);
  const turn = (steer: number) => { const h = seen(s).heading; let least = 1; s.run(2.5, { drive: 1, steer }, () => { least = Math.min(least, seen(s).up); }); assert.ok(least > 0.35, `tipped to ${least}`); return wrap(seen(s).heading - h); };
  const left = turn(1); assert.ok(left > 0.8, `left ${left}`); s.run(1.5, { drive: 1 }); assert.ok(seen(s).up > 0.95, 'levels out'); const y = seen(s).high; assert.ok(y > 5);
  const right = turn(-1); assert.ok(right < -0.8, `right ${right}`);
});
test('fighter plane: takes off on the throttle alone, and lands itself when you let go', () => {
  setWorld(6); // a world with no tree where it comes down
  const w = start('Mallard Mk I'); w.run(1); w.run(4.5, { drive: 1 }); assert.ok(seen(w).high > 2.5 && !seen(w).down, `only ${seen(w).high} up`);
  const s = start('Mallard Mk I'); s.run(1); s.run(5, { drive: 1, a: 1 }); s.run(5.5, { drive: 1, steer: 1 }); assert.ok(seen(s).high > 8);
  let sink = 0; for (let t = 0; t < 25 && seen(s).down < 2; t += 0.1) { sink = seen(s).sink; s.run(0.1); }
  assert.ok(seen(s).down >= 2, 'comes back down'); assert.ok(sink < 7, `touches down gently, sank at ${sink}`);
  s.run(4, { brake: true }); assert.ok(seen(s).up > 0.85, 'the right way up'); assert.ok(seen(s).v < 1, 'stops'); setWorld(1);
});
test('fighter plane dives with F, pulls out again, and flies on level with nothing but the throttle', () => {
  const s = start('Mallard Mk I'); s.run(9, { drive: 1, a: 1 }); s.run(1.2, { drive: 1, a: -1 }); assert.ok(seen(s).climb < -0.1, `nose ${seen(s).climb}`);
  s.run(3, { drive: 1, a: 1 }); for (const q of s.sim.bodies) { const t = q.translation(); q.setTranslation({ x: t.x, y: t.y + 400, z: t.z }, true); } /* over the hills */ s.run(6, { drive: 1 }); const h = s.main().p[1], way = seen(s).heading; let low = 99, high = 0; s.run(25, { drive: 1 }, () => { const y = s.main().p[1] - h; low = Math.min(low, y); high = Math.max(high, y); });
  assert.ok(low > -12 && high < 25, `between ${low} and ${high}`); assert.ok(Math.abs(wrap(seen(s).heading - way)) < 0.3 && seen(s).up > 0.95, 'straight on');
});
test('race car: the fastest thing on wheels, and it keeps them on the ground', () => {
  // A flat test track high above the meadow.
  const track = (name: string) => {
    const s = start(name); s.sim.world.createCollider(RAPIER.ColliderDesc.cuboid(2000, 1, 2000).setTranslation(0, 99, 0).setCollisionGroups((1 << 16) | 0xffff)); s.sim.world.step();
    s.sim.spawn(s.m, [0, 100 + liftNeeded(s.b.parts) + 0.02, 0]); s.run(0.5); let best = 0, early = 0;
    for (let t = 0; t < 9; t += 0.1) { s.run(0.1, { drive: 1 }); if (s.sim.engines[0].speed > rated(s.sim.engines[0]).speed * 0.85) s.sim.shift(1); best = Math.max(best, s.speed()); if (t < 4) early = best; }
    return { s, best, early };
  };
  const car = track('Red Comet'); assert.ok(car.best > 35, `top ${car.best}`); assert.ok(Math.abs(car.s.main().p[2]) < 2, 'runs straight');
  for (const e of EXAMPLES) if (!e.show && e.parts.some(p => PARTS[p.id].wheel)) { const o = track(e.name); assert.ok(car.best > o.best * 1.15 && car.early > o.early * 1.05, `${e.name}: ${o.best}, ${o.early} against ${car.best}, ${car.early}`); }
  let least = 1; car.s.run(2, { drive: 1, steer: 1 }, () => { least = Math.min(least, qrot(car.s.main().q, [0, 1, 0])[1]); }); assert.ok(least > 0.9, `leaned to ${least}`);
  car.s.run(3, { brake: true }); assert.ok(car.s.speed() < 1);
  const r = start('Red Comet'); r.run(0.5); r.sim.shift(-1); r.run(2, { drive: 1 }); assert.ok(r.main().p[0] < -2, 'reverse gear');
});
test('Meadow Express pulls its wagon down the ramp and round a bend, and backs up', () => {
  const s = start('Meadow Express'); s.run(1); s.run(3, { drive: 1 }); assert.ok(s.main().p[0] > 24, `reached ${s.main().p[0]}`); const h = seen(s).heading;
  s.run(3, { drive: 1, steer: 1 }); assert.ok(wrap(seen(s).heading - h) > 0.6, `turned ${wrap(seen(s).heading - h)}`); assert.ok(Math.abs(s.sim.joints[0].value) > 0.2, 'the wagon trails');
  s.sim.bodies.forEach((_, i) => assert.ok(qrot(s.sim.pose(i).q, [0, 1, 0])[1] > 0.9, `body ${i} upright`));
  const r = start('Meadow Express'); r.run(1); r.run(3, { drive: -1 }); assert.ok(r.main().p[0] < -2, `backs up ${r.main().p[0]}`);
});
test('Duck Wheel turns at its gearing, both ways, and every cabin hangs level', () => {
  const s = start('Duck Wheel'); s.run(1); assert.equal(s.sim.bodies.length, 10);
  const hub = s.sim.joints.find(j => s.m.bodyOf.get(j.j.part.uid) === s.m.main)!, wheel = hub.j.b, cabins = s.sim.bodies.map((_, i) => i).filter(i => i !== s.m.main && i !== wheel);
  s.run(3, { drive: 1 }); const a = hub.value; let least = 1; s.run(6, { drive: 1 }, () => { for (const c of cabins) least = Math.min(least, qrot(s.sim.pose(c).q, [0, 1, 0])[1]); });
  const rate = Math.abs(hub.value - a) / 6, want = s.sim.engines[0].speed / 15; assert.ok(Math.abs(rate - want) < 0.03, `${rate} against ${want}`); assert.ok(least > 0.75, `a cabin tipped to ${least}`);
  const b = hub.value; s.run(4, { drive: -1 }); assert.ok(Math.abs(hub.value - a) < Math.abs(b - a), 'and back'); assert.ok(Math.hypot(...s.main().p) < 0.2, 'stands still');
});
