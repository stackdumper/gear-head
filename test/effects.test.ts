import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Effects } from '../src/effects.ts';
import { sideOf } from '../src/park.ts';
import { GRIME } from '../src/grime.ts';
import { landAt, setWorld, waterLevel } from '../src/land.ts';
import type { Kind } from '../src/puffs.ts';
import { MANY, Puffs } from '../src/puffs.ts';
import { H } from '../src/sim.ts';
import { waterAt } from '../src/wet.ts';
import { luck, start } from './util.ts';

const FOCUS = new THREE.Vector3(), FORD = shallow(), BOG = [320, sideOf() * 360], ROAD = [200, 0];
interface Bit { kind: Kind; x: number; y: number; z: number; v: number[]; far: number }
/** An example out in the land, with everything it throws up written down. */
function out(name: string, [x, z]: number[], up = 1.6) {
  luck(); setWorld(1); const t = start(name), puffs = new Puffs(new THREE.Scene()), fx = new Effects(new THREE.Scene(), puffs), seen: Bit[] = [], put = puffs.put.bind(puffs), at = () => t.sim.bodies[t.m.main].translation();
  puffs.put = (kind, px, py, pz, vx, vy, vz, ...rest) => { seen.push({ kind, x: px, y: py, z: pz, v: [vx, vy, vz], far: Math.hypot(px - at().x, pz - at().z) }); put(kind, px, py, pz, vx, vy, vz, ...rest); };
  t.sim.respawn([x, Math.max(-9, landAt(x, z)) + up, z], 0); let i = 0; const go = (sec: number, input = {}) => { seen.length = 0; t.run(sec, input, () => { if (++i % 2 === 0) fx.update(H * 2, t.sim, FOCUS, 1, () => null); }); return [...seen]; };
  return { ...t, fx, puffs, go };
}
const many = (l: Bit[], ...k: Kind[]) => l.filter(b => k.includes(b.kind)).length;

test('effects only look: a machine drives exactly the same with and without them', () => {
  for (const place of [BOG, FORD]) { const [a, b] = [true, false].map(on => { setWorld(1); const t = start('Dune Buggy'), fx = new Effects(new THREE.Scene(), new Puffs(new THREE.Scene())); t.sim.respawn([place[0], Math.max(-9, landAt(place[0], place[1])) + 1.6, place[1]], 0); let i = 0; t.run(5, { drive: 1, steer: 0.3 }, () => { if (on && ++i % 2 === 0) fx.update(H * 2, t.sim, FOCUS, 1, () => null); }); return t.sim.bodies.map((_, k) => t.sim.pose(k)); }); assert.deepEqual(a, b); }
});
test('a tracked machine throws mud, right where it is, a little when slow and a lot when its tracks spin', () => {
  const t = out('Mud Badger', BOG); t.go(1); const slow = t.go(2, { drive: 0.6 }), fast = t.go(3, { drive: 1, steer: 1 }).slice(); assert.ok(many(slow, 'clod', 'drop') >= 4, `slow: ${slow.length}`); assert.ok(many(fast, 'clod', 'drop') / 3 > (many(slow, 'clod', 'drop') / 2) * 1.5, `${many(fast, 'clod', 'drop')} against ${many(slow, 'clod', 'drop')}`);
  for (const b of [...slow, ...fast]) assert.ok(b.far < 14, `${b.kind} at ${b.far} studs from the machine`); assert.ok(GRIME.low.value > 0.2); t.fx.clear(); assert.equal(GRIME.low.value, 0);
});
test('standing still is calm, and a dry road gives dust but no water', () => {
  const t = out('Mud Badger', ROAD); t.go(1.5); assert.equal(t.go(1).length, 0); const l = t.go(4, { drive: 1 }); assert.ok(many(l, 'dust') > 20); assert.equal(many(l, 'drop', 'mist'), 0);
});
test('water splashes when something falls in, sprays with speed, and washes mud off', () => {
  const t = out('Dune Buggy', FORD, 9), l = t.go(1.6); assert.ok(many(l, 'drop') > 20 && many(l, 'mist') > 3, `${many(l, 'drop')} drops`); t.go(1); GRIME.low.value = 0.8; assert.ok(many(t.go(2, { drive: 1 }), 'drop') > 20); assert.ok(GRIME.low.value < 0.6, `${GRIME.low.value}`);
  assert.equal(waterAt(8, 47), -1.5); assert.equal(waterAt(0, 0), null);
});
test('drops and clods come down and are gone, and there are never more than there is room for', () => {
  const t = out('Mud Badger', ROAD), { fx, puffs } = t; for (let i = 0; i < 60; i++) { fx.blast([210, -1.5, 0], 9); fx.crash([205, -1, 3], [0, 0, 1], 10); fx.impact([204, -1, 0], [1, 0, 0], 1); fx.muzzle([206, 0, 0], [1, 0, 0], 1); fx.rocket([206, 3, 0], [30, 0, 0], 0.016); fx.snap([200, 1, 0]); fx.splash([329, -8, -190], 1); fx.update(1 / 60, null, FOCUS, 1, () => null); assert.ok(fx.count <= MANY); }
  const a = (puffs.mesh.geometry.attributes.where.array as Float32Array).subarray(0, fx.count * 4); assert.ok(a.every(Number.isFinite)); for (let i = 0; i < 400; i++) fx.update(1 / 60, null, FOCUS, 1, () => null); assert.equal(fx.count, 0);
});
test('a slow computer gets less of it', () => {
  const n = [1, 0.45].map(k => { const t = out('Mud Badger', BOG); t.fx.thin(k); t.go(1); return t.go(4, { drive: 1, steer: 1 }).length; }); assert.ok(n[1] < n[0] * 0.65, `${n}`);
});
/** Water that a car can drive through, a few lengths of it, nearest to home first. */
function shallow(): [number, number] {
  setWorld(1); for (let r = 300; r < 9000; r += 60) for (let a = -r; a <= r; a += 60) for (const [x, z] of [[a, r], [a, -r], [r, a], [-r, a]]) if ([-10, 0, 20, 40, 60].every(u => { const d = waterLevel(x + u, z) - landAt(x + u, z); return d > 1.2 && d < 2.6; })) return [x, z];
  throw new Error('no ford');
}
