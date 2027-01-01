import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { Keepup } from '../src/keepup.ts';
import { crest, setWorld } from '../src/land.ts';
import { dice } from '../src/noises.ts';
import { H } from '../src/sim.ts';
import { Spd } from '../src/solver.ts';
import { Stage } from '../src/stage.ts';
import { groundAt } from '../src/world.ts';
import { field } from './robotplayer.ts';

test('the stage puts everything that shows where three.js would put it, and keeps only what draws nothing from the renderer', () => {
  const luck = dice(5), scene = new THREE.Scene(), all: THREE.Object3D[] = [scene]; for (let i = 0; i < 120; i++) { const o = i % 3 ? new THREE.Group() : new THREE.Mesh(); all[Math.floor(luck() * all.length)].add(o); all.push(o); }
  const stage = new Stage(), shows = (o: THREE.Object3D | null): boolean => !o || (o.visible && shows(o.parent)), one = () => all[1 + Math.floor(luck() * (all.length - 1))];
  for (let k = 0; k < 60; k++) {
    for (let i = 0; i < 6; i++) { const o = one(); o.position.set(luck(), luck(), luck()); o.rotation.set(luck(), luck(), luck()); one().visible = luck() > 0.3; const a = one(), b = one(); let up: THREE.Object3D | null = b; while (up && up !== a) up = up.parent; if (!up) b.add(a); }
    stage.settle(scene); const got = all.map(o => o.matrixWorld.clone()), seen = all.map(shows), meshes = () => { const l: THREE.Object3D[] = []; scene.traverseVisible(o => { if ((o as THREE.Mesh).isMesh) l.push(o); }); return l; }, before = meshes();
    stage.show(() => assert.deepEqual(meshes().map(o => o.id), before.map(o => o.id))); assert.deepEqual(all.map(shows), seen);
    scene.updateMatrixWorld(true); all.forEach((o, i) => { if (seen[i]) assert.deepEqual(got[i].elements, o.matrixWorld.elements, `look ${k}, thing ${i}`); });
  }
  stage.settle(scene); stage.settle(scene); assert.equal(stage.worked, 0);
});
test('no ground near a place is higher than its crest', () => {
  for (const n of [1, 7]) { setWorld(n); const luck = dice(n); for (let i = 0; i < 400; i++) { const x = (luck() - 0.5) * 1600, z = (luck() - 0.5) * 1600, r = 0.5 + luck() * 6, top = crest(x, z, r); for (let k = 0; k < 12; k++) { const a = luck() * 7, d = luck() * r, h = groundAt(x + Math.cos(a) * d, z + Math.sin(a) * d); assert.ok(h <= top + 1e-4, `world ${n} at ${x}, ${z}: ${h} over ${top}`); } } } setWorld(1);
});
test('the exact solver finds what it is asked for, also when most joints have nothing to do with each other', () => {
  const luck = dice(3), n = 24, A = new Float64Array(n * n), B = new Float64Array(n * n); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i === j || (i + j) % 7 === 0) B[i * n + j] = luck() - 0.5 + (i === j ? 2 : 0);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) A[i * n + j] += B[i * n + k] * B[j * n + k]; const x = Array.from({ length: n }, () => luck() - 0.5), b = Float64Array.from(x, (_, i) => x.reduce((s, v, j) => s + A[i * n + j] * v, 0));
  new Spd(A.slice(), n).solve(b).forEach((v, i) => assert.ok(Math.abs(v - x[i]) < 1e-9));
});
test('a computer that keeps up gets every step, and one that does not runs slower instead of falling further behind', () => {
  const run = (ms: number, dt: number) => { const k = new Keepup(); let n = 0; for (let i = 0; i < 300; i++) { const due = k.due(dt); for (let s = 0; s < due; s++) k.done(); assert.ok(k.debt >= 0 && k.debt < H + 1e-9); k.took(due * ms, due); if (i >= 100) n += due; } return n / 200; };
  assert.ok(Math.abs(run(1, 1 / 60) - 2) < 0.02); assert.ok(Math.abs(run(3, 1 / 20) - 6) < 0.05); assert.equal(run(8, 1 / 20), 3); assert.equal(run(40, 1 / 20), 2);
  const k = new Keepup(); for (let i = 0; i < 50; i++) k.took(6, 6); k.took(90, 6); assert.ok(k.cost < 1.2, 'one long step is not a slow computer');
});
test('robots that come near at the same time wake up one after the other', () => {
  const s = field(['scamp', 'pip', 'stilts', 'haulier'], { company: 'peaceful', gap: 50 }); let about = 0; s.run(5, { brake: true }, () => { const now = s.list.filter(r => r.awake).length; assert.ok(now <= about + 1, `${now} after ${about}`); about = now; return about === 4; }); assert.equal(about, 4); s.sim.free();
});
