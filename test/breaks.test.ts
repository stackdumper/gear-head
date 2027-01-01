import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Kind } from '../src/breaks.ts';
import { LOOSE, plainStand, treeStand } from '../src/breaks.ts';
import { Errands } from '../src/errands.ts';
import { gone } from '../src/plants.ts';
import { H, idle } from '../src/sim.ts';
import { LANTERNS, TREES, groundAt, treeSize } from '../src/world.ts';
import { start } from './util.ts';

/** Rolls a machine at something on the bench deck: how fast it went just before and just after. */
function hit(name: string, fast: number, what: Exclude<Kind, 'rock'> | 'oak' | 'nothing') {
  const s = start(name), { sim } = s; s.run(1); const x = 9;
  if (what === 'oak') sim.breaks.put(treeStand(x, 0, 0, 2.4, 0, 0, 0, 1, 6)); else if (what === 'tree') sim.breaks.put(treeStand(x, 0, 0, 0.95, 0, 0, 0, 0.4, 3)); else if (what !== 'nothing') sim.breaks.put(plainStand(what, x, 0, 0, Math.PI * 0, what === 'fence' ? [0.15, 0.95, 1.6] : [0.16, 3.2, 0]));
  for (const b of sim.bodies) b.setLinvel({ x: fast, y: 0, z: 0 }, true); let most = 0, last = fast; s.run(0.8, {}, () => { const v = sim.bodies[s.m.main].linvel().x; most = Math.max(most, last - v); last = v; }); return { sim, v: last, x: s.main().p[0], most };
}
test('a lantern, a fence and a young tree give way and only slow a car a little; a big tree stops it', () => {
  for (const [name, fast] of [['First Buggy', 10], ['First Buggy', 20], ['Crane Truck', 10]] as [string, number][]) {
    const free = hit(name, fast, 'nothing').v;
    for (const k of ['lantern', 'fence', 'tree'] as const) { const r = hit(name, fast, k); assert.equal(r.sim.breaks.fallen.length, 1, `${name} breaks the ${k}`); assert.ok(r.v > free * 0.5 && r.v < free + 0.5, `${name} at ${fast}: ${r.v} after the ${k}, ${free} without`); }
    const oak = hit(name, fast, 'oak'); assert.equal(oak.sim.breaks.fallen.length, 0); assert.ok(oak.v < 1 && oak.x < 9, `${name} stops at a big tree`);
  }
});
test('a gentle touch only leans on a lantern', () => { const r = hit('First Buggy', 1, 'lantern'); assert.equal(r.sim.breaks.fallen.length, 0); });
/** The same on an endless flat track, with something `z` studs off the middle, where a wheel on links meets it first. */
function aside(fast: number, what: 'lantern' | 'tree' | 'oak' | 'nothing', z: number) {
  const s = start('Dune Buggy'), { sim } = s; s.track(); s.run(0.8); const x = Math.max(...s.b.parts.map(p => p.pos[0])) + 5; let off = 0, back = 0;
  if (what === 'lantern') sim.breaks.put(plainStand(what, x, 100, z, 0, [0.16, 3.2, 0])); else if (what !== 'nothing') sim.breaks.put(what === 'oak' ? treeStand(x, 100, z, 2.4, 0, 0, 0, 1, 6) : treeStand(x, 100, z, 0.95, 0, 0, 0, 0.4, 3));
  for (const b of sim.bodies) b.setLinvel({ x: fast, y: 0, z: 0 }, true);
  s.run(fast < 3 ? 6 : 0.8, {}, () => { off = Math.max(off, ...sim.links.map(l => Math.abs(l.now - l.length))); back = Math.min(back, sim.bodies[s.m.main].linvel().x); });
  return { broke: sim.breaks.fallen.length, v: sim.bodies[s.m.main].linvel().x, off, back };
}
test('a wheel that hangs on links breaks things as well as a bumper does, for the same price', () => {
  for (const z of [4, 5, -4]) {
    for (const fast of [10, 20]) { const free = aside(fast, 'nothing', z).v; for (const k of ['lantern', 'tree'] as const) { const r = aside(fast, k, z), say = `${k} at z ${z}, ${fast}: ${JSON.stringify(r)}, ${free} without`; assert.equal(r.broke, 1, say); assert.ok(r.v > free * 0.85 && r.v < free + 0.1, say); assert.ok(r.off < 0.1, say); } }
    for (const k of ['lantern', 'tree'] as const) { const r = aside(1, k, z); assert.equal(r.broke, 0, `a gentle touch only leans on a ${k} at z ${z}`); }
    for (const fast of [10, 20]) { const r = aside(fast, 'oak', z), say = `big tree at z ${z}, ${fast}: ${JSON.stringify(r)}`; assert.equal(r.broke, 0, say); assert.ok(r.v < fast * 0.4 && r.back > -fast && r.off < 0.35, say); }
  }
});
test('a loose thing thrown at a lantern breaks it too, and all of it stands again on the next outing', () => {
  const s = start('First Buggy'), [x, , z] = LANTERNS[0], y = groundAt(x, z), ball = s.sim.props.find(p => p.def.kind === 'ball')!.body!;
  ball.setTranslation({ x: x + 3, y: y + 2.2, z }, true); ball.setLinvel({ x: -25, y: 0, z: 0 }, true); s.run(0.5); assert.deepEqual(s.sim.breaks.fallen.map(f => [f.s.kind, f.s.i]), [['lantern', 0]]); assert.ok(gone.size === 1);
  const t = start('First Buggy'); assert.equal(gone.size, 0); assert.equal(t.sim.breaks.fallen.length, 0);
});
test('with the whole meadow flattened there is a limit to what lies about, and the errands go on', () => {
  const s = start('First Buggy'), e = new Errands(); e.begin(s.sim); s.run(0.5); const b = s.sim.bodies[0]; let most = 0;
  const spots = [...LANTERNS.map(l => [l[0], l[2]]), ...TREES.filter(t => treeSize(t) < 1.25).map(t => [t.x, t.z])]; assert.ok(spots.length > LOOSE);
  for (const [x, z] of spots) { s.sim.respawn([x - 5.2, groundAt(x - 5.2, z) + 1.2, z], 0); for (const q of s.sim.bodies) q.setLinvel({ x: 24, y: 0, z: 0 }, true); for (let t = 0; t < 0.4; t += H) { s.sim.step(idle()); e.update(H, s.sim); } most = Math.max(most, s.sim.breaks.fallen.filter(f => f.body).length); }
  assert.ok(gone.size > LOOSE, `${gone.size} broke`); assert.ok(most <= LOOSE && b); assert.equal(e.goal(s.sim)!.job.id, 'picnic'); assert.equal(e.goal(s.sim)!.stage, 'collect');
});
