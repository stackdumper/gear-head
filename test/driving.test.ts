import test from 'node:test';
import assert from 'node:assert/strict';
import { qrot } from '../src/math.ts';
import { liftNeeded } from '../src/build.ts';
import { JOBS, groundAt } from '../src/world.ts';
import { RAPIER, start } from './util.ts';

const up = (q: [number, number, number, number]) => qrot(q, [0, 1, 0])[1];
const heading = (q: [number, number, number, number]) => { const f = qrot(q, [1, 0, 0]); return Math.atan2(-f[2], f[0]); };

for (const name of ['First Buggy', 'Sunday Roadster', 'Steam Tractor']) test(`${name}: rests, goes, steers and stops`, () => {
  const s = start(name);
  const rest = s.run(3).p; s.run(2);
  assert.ok(Math.hypot(s.main().p[0] - rest[0], s.main().p[2] - rest[2]) < 0.05, 'creeps while parked');
  s.run(3, { drive: 1 });
  assert.ok(s.main().p[0] > 8, `W should go forwards, reached x=${s.main().p[0]}`);
  assert.ok(Math.abs(s.main().p[2]) < 0.6, `should track straight, drifted ${s.main().p[2]}`);
  const h = heading(s.main().q); s.run(1.5, { drive: 1, steer: 1 });
  const turned = heading(s.main().q) - h; assert.ok(turned > 0.4, `A should turn left, turned ${turned}`);
  s.run(3, { brake: true }); assert.ok(s.speed() < 0.4, `handbrake should stop it, still ${s.speed()}`);
  assert.ok(up(s.main().q) > 0.9, 'stays upright');
});
test('reversible engines reverse; petrol needs the gearbox', () => {
  const b = start('First Buggy'); b.run(1); b.run(2, { drive: -1 }); assert.ok(b.main().p[0] < -2, `buggy ${b.main().p[0]}`);
  const r = start('Sunday Roadster'); r.run(1); r.run(2, { drive: -1 }); assert.ok(Math.abs(r.main().p[0]) < 0.3, `brakes only ${r.main().p[0]}`);
  assert.ok(r.sim.shift(-1)); r.run(2, { drive: 1 }); assert.ok(r.main().p[0] < -2, `reverse gear ${r.main().p[0]}`);
});
test('higher gears are faster', () => {
  const top = (g: number) => { const r = start('Sunday Roadster'); r.track(); r.run(0.5); r.sim.shift(g - 1); let v = 0; r.run(9, { drive: 1 }, () => { v = Math.max(v, r.speed()); }); return v; };
  const a = top(1), b = top(2); assert.ok(b > a * 1.35, `${a} then ${b}`);
});
test('locking the differential gets the Diff Lock Buggy over bumps that stop it with the differential open', () => {
  const far = (locked: boolean, off: number) => {
    const s = start('Diff Lock Buggy'), w = s.sim.world, box = (x: number, y: number, z: number, a: number, b: number, c: number) => w.createCollider(RAPIER.ColliderDesc.cuboid(a, b, c).setTranslation(x, y, z).setCollisionGroups((1 << 16) | 0xffff));
    box(0, 99.5, 0, 60, 0.5, 30); for (let i = 0; i < 12; i++) box(8 + i * 5, 100, (i % 2 ? 1 : -1) * 4, 1.2, 0.8, 2);
    s.sim.respawn([off, 101.5, off / 3]); s.run(1.5); if (locked) s.sim.toggleClutch('v'); return s.run(12, { drive: 1 }).p[0];
  };
  const all = (locked: boolean) => [-0.6, -0.2, 0.2].reduce((n, off) => n + far(locked, off), 0) / 3; // where the wheels happen to land makes a lot of difference
  const open = all(false), locked = all(true); assert.ok(locked > open + 5, `locked ${locked}, open ${open}`);
});
test('the starter car seldom gets stuck on the way to the market with one wheel in the air', () => {
  const j = JOBS.find(q => q.id === 'market')!, bad: string[] = [];
  for (const x of [-56, -54, -52, -50]) for (const z of [6, 8, 10]) {
    const s = start('First Buggy'); s.sim.respawn([x, groundAt(x, z) + liftNeeded(s.b.parts) + 0.4, z], Math.PI); s.run(1, { brake: true });
    for (let d = 3; d < 8 && !s.sim.grip.holds.length; d += 0.4) { const { p, q } = s.main(), f = qrot(q, [1, 0, 0]), u = p[0] + f[0] * d, w = p[2] + f[2] * d; s.sim.moveProp(j.prop, [u, groundAt(u, w) + j.size[1] + 0.05, w]); s.run(0.05, { brake: true }); if (s.sim.grip.reach().some(r => r.prop === j.prop)) s.sim.grip.toggle(); }
    assert.ok(s.sim.grip.holding(j.prop)); s.run(0.6, { brake: true }); const a = s.main().p, b = s.run(3, { drive: 1 }).p; if (Math.hypot(b[0] - a[0], b[2] - a[2]) < 3) bad.push(`${x},${z}`);
  }
  assert.ok(bad.length <= 1, `slow at ${bad.join(' ')}`);
});
