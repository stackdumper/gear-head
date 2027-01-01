import assert from 'node:assert/strict';
import test from 'node:test';
import type { Stand } from '../src/breaks.ts';
import { LOOSE, plainStand, rockStand, treeHolds, treeStand } from '../src/breaks.ts';
import { spec } from '../src/build.ts';
import { BLAST } from '../src/guns.ts';
import type { V3 } from '../src/math.ts';
import { qrot } from '../src/math.ts';
import { gone } from '../src/plants.ts';
import { FAR_SIGNS } from '../src/range.ts';
import { RANGE_YAW, onRange } from '../src/rangeground.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { JOBS, POND, TREES, frame, groundAt, treeSize } from '../src/world.ts';
import { RAPIER, start } from './util.ts';

const all = (sim: Sim) => [...(sim.breaks as unknown as { cells: Map<number, Stand[]> }).cells.values()].flat();
const oak = (sim: Sim, size: number, x = 60, z = 0) => sim.breaks.put(treeStand(x, 100, z, size, 0, 0, 0, 0.42 * size, 4 * size))!;
const put = () => { const s = start('Crane Truck'); s.track(); s.run(0.3); return s; };
/** A shell on its way, as a gun would have sent it. */
function shell(sim: Sim, at: V3, v: V3, blast: boolean, mass = 0.8) {
  const body = sim.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(...at).setLinvel(...v).setCcdEnabled(true)); sim.world.createCollider(RAPIER.ColliderDesc.ball(0.28).setMass(mass).setCollisionGroups((1 << 16) | 0xffff), body); sim.guns.shells.push({ body, blast, age: 0, hit: -1, v });
}

test('trees of every size come down in the end, and the big ones take more', () => {
  const shots = (size: number, blast: boolean) => { const { sim, run } = put(), s = oak(sim, size); let n = 0; while (!gone.size && n < 60) { shell(sim, [40, 103, 0], [150, 0, 0], blast); run(0.3); n++; } assert.equal(gone.size, 1, `size ${size}`); assert.equal(sim.breaks.fallen[0].s.kind, s.kind); sim.free(); return n; };
  for (const blast of [true, false]) { const n = [0.8, 1.6, 2.4, 3.8].map(k => shots(k, blast)); assert.equal(n[0], 1, 'a small one goes at once'); for (let i = 1; i < 4; i++) assert.ok(n[i] >= n[i - 1], String(n)); assert.ok(n[2] >= 2 && n[3] > n[2] && n[3] <= 14, String(n)); }
});
test('a big warhead fells a big old tree at one go, and small shells need many', () => {
  const blasts = (power: number, size: number) => { const { sim } = put(); oak(sim, size); let n = 0; while (!gone.size && n < 200) { sim.guns.blast([59 - 0.42 * size + 0.9, 102, 0], [1, 0, 0], power); n++; } sim.free(); return n; };
  assert.equal(blasts(3, 2.5), 1); const usual = blasts(1, 2.5), small = blasts(0.1, 2.5); assert.ok(usual >= 3 && usual <= 5, String(usual)); assert.ok(small > usual * 5 && small < 200, String(small)); assert.equal(blasts(1, 1), 1);
});
test('reach, push and what breaks follow the power, and 1 is the blast it always was', () => {
  const thrown = (power: number, d: number) => { const { sim } = put(), b = sim.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(60 + d, 100.6, 0)); sim.world.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 0.5, 0.5).setMass(12), b); sim.world.step(); sim.guns.blast([60, 100.5, 0], [0, -1, 0], power); const v = b.linvel().x; sim.free(); return v; };
  assert.ok(thrown(0.1, 1.5) < thrown(1, 1.5) && thrown(1, 1.5) < thrown(3, 1.5)); assert.ok(thrown(1, 1.5) > 3); assert.equal(thrown(0.1, 4.5), 0); assert.ok(thrown(1, 4.5) > 0); assert.equal(thrown(1, BLAST.reach + 1.5), 0); assert.ok(thrown(3, BLAST.reach + 1.5) > 0);
});
test('a tree remembers its hits while its land is taken away, and leans on nothing but gunfire', () => {
  const { sim } = put(); const s = oak(sim, 2.5); sim.guns.blast([59, 102, 0], [1, 0, 0], 1.5); assert.equal(gone.size, 0); const c = sim.breaks.chips.find(q => q.on === s)!; assert.ok(c.worn > 0.2 && c.worn < 1); sim.breaks.lift(s); oak(sim, 2.5); sim.guns.blast([59, 102, 0], [1, 0, 0], 0.5); assert.ok(sim.breaks.chips.at(-1)!.worn > c.worn || sim.breaks.chips.some(q => q.on !== s && typeof q.on === 'object' && q.worn > c.worn)); sim.free();
});
test('a big tree that was shot at still stops a car', () => {
  const s = start('First Buggy'); s.run(1); s.sim.breaks.put(treeStand(9, 0, 0, 2.4, 0, 0, 0, 1, 6)); s.sim.guns.blast([7.6, 1.5, 0], [1, 0, 0], 1.5); s.run(1); for (const b of s.sim.bodies) b.setLinvel({ x: 20, y: 0, z: 0 }, true); s.run(0.8); assert.equal(gone.size, 0); assert.ok(s.main().p[0] < 9); s.sim.free();
});
test('a rock is as solid as ever to a car, cracks under fire, and its pieces come to rest', () => {
  const s = start('First Buggy'); s.run(1); const rock = () => s.sim.breaks.put(rockStand(9, 0.4, 0, 1.6, 1, 0.3), RAPIER.ColliderDesc.ball(1.6 * 0.92))!, r = rock(); assert.equal(r.c.collisionGroups(), (1 << 16) | 0xffff); assert.ok(Math.abs(r.c.friction() - 0.8) < 1e-5); for (const b of s.sim.bodies) b.setLinvel({ x: 20, y: 0, z: 0 }, true); s.run(0.8); assert.equal(gone.size, 0); s.sim.free();
  const { sim, run } = put(); sim.breaks.put(rockStand(60, 100.4, 0, 1.6, 1, 0.3), RAPIER.ColliderDesc.ball(1.6 * 0.92)); let n = 0; while (!gone.size && n++ < 20) sim.guns.blast([58.4, 101, 0], [1, 0, 0]); assert.ok(n >= 2 && n < 6, String(n)); const l = sim.breaks.fallen; assert.equal(l.length, 4); assert.equal(sim.breaks.news.length, 1); run(6);
  for (const f of l) { assert.ok(f.p[1] > 99.9 && f.p[1] < 102 && Math.hypot(f.p[0] - 60, f.p[2]) < 25, String(f.p)); assert.ok(Math.hypot(...Object.values(f.body!.linvel())) < 0.3); } sim.free();
});
test('whatever holds still shows that it was hit: ground, deck, bridges and buildings too', () => {
  const { sim } = start('First Buggy'); sim.guns.blast([12, 0.05, 6], [0, -1, 0]); let c = sim.breaks.chips.at(-1)!; assert.equal(c.on, 'hard'); assert.ok(c.wide > 1.5 && c.burnt && c.n[1] > 0.9, JSON.stringify(c)); // the deck
  const [x, z] = [30, 24]; sim.guns.blast([x, groundAt(x, z) + 0.1, z], [0, -1, 0]); c = sim.breaks.chips.at(-1)!; assert.equal(c.on, 'ground'); assert.ok(Math.abs(c.at[1] - groundAt(x, z)) < 0.1);
  const stump = JOBS.find(j => j.look === 'birdhouse')!.to; shell(sim, [stump[0] - 12, stump[1] - 1, stump[2]], [150, 0, 0], false); const n = sim.breaks.chips.length; for (let i = 0; i < 30; i++) sim.step(idle()); assert.ok(sim.breaks.chips.length > n); assert.equal(gone.size, 0); sim.free();
});
test('everything errands need still stands after a big blast at each of them', () => {
  const { sim } = start('First Buggy'), many = () => { let n = 0; sim.world.colliders.forEach(c => { if (!c.parent()) n++; }); return n; }, soft = all(sim).length, was = many(); for (const j of JOBS) for (let i = 0; i < 6; i++) sim.guns.blast([j.to[0], j.to[1] + 1, j.to[2]], [0, -1, 0], 3); assert.equal(was - many(), soft - all(sim).length, 'only things that may break are gone'); assert.ok(sim.breaks.fallen.every(f => ['tree', 'hedge', 'lantern', 'post', 'sign'].includes(f.s.kind))); sim.free();
});
test('no tree of the meadow comes down on a neighbour, an errand or the ducks on the pond', () => {
  for (let k = 0; k < 4; k++) {
    const { sim } = start('First Buggy'), a = (k * Math.PI) / 2; const spots: [number, number, number][] = [...JOBS.flatMap((j): [number, number, number][] => [[j.duck[0], j.duck[2], 1.5], [j.to[0], j.to[2], 2]]), [POND.x, POND.z, 9]];
    const near = TREES.map((t, i) => ({ t, i })).filter(({ t }) => spots.some(([x, z]) => Math.hypot(t.x - x, t.z - z) < 30)); assert.ok(near.length > 10);
    for (const { t } of near) { if (gone.size) sim.breaks.fallen.length = 0; const n = sim.breaks.fallen.length; for (let i = 0; i < 12 && sim.breaks.fallen.length === n; i++) sim.breaks.blast([t.x - Math.cos(a), t.y + 2, t.z - Math.sin(a)], 1.2, 900); const f = sim.breaks.fallen.at(-1)!; const w = f.body!.angvel(), l = Math.hypot(w.x, w.z), u = -w.z / l, v = w.x / l, long = treeSize(t) * 10;
      for (const [x, z, r] of spots) { const q = Math.max(0, Math.min(long, (x - t.x) * u + (z - t.z) * v)); assert.ok(Math.hypot(t.x + u * q - x, t.z + v * q - z) > r, `tree at ${t.x.toFixed()}, ${t.z.toFixed()} falls towards ${x.toFixed()}, ${z.toFixed()}`); } } sim.free();
  }
});
test('many trees at once: a limit to the bodies, and nothing is left hanging in the air', () => {
  const { sim } = start('First Buggy'); frame.x = frame.z = 0; const l = TREES.slice(0, 40); for (const t of l) for (let i = 0; i < 9; i++) sim.breaks.blast([t.x - 1, t.y + 2, t.z], 2, 300); assert.ok(sim.breaks.fallen.length >= 40); assert.equal(sim.breaks.fallen.filter(f => f.body).length, LOOSE); for (let i = 0; i < 9 / H; i++) sim.step(idle());
  for (const f of sim.breaks.fallen) { assert.equal(f.tips, null); const up = qrot(f.q, [0, 1, 0]); if (f.s.kind === 'tree') assert.ok(up[1] < 0.75, `${f.body ? 'body' : 'picture'} of size ${f.s.size.toFixed(1)} stands at ${up[1].toFixed(2)}`); assert.ok(f.p.every(Number.isFinite)); } sim.free();
  const t = start('First Buggy'); assert.equal(gone.size, 0); assert.equal(t.sim.breaks.fallen.length, 0); assert.ok(all(t.sim).length >= TREES.length); t.sim.free();
});
test('small knocks from a fast gun add up on posts and poles as well', () => {
  const { sim, run } = put(); sim.breaks.put(plainStand('pole', 60, 100, 0, 0, [0.35, 7.5, 0])); let n = 0; while (!gone.size && n < 90) { shell(sim, [52, 103, 0], [160, 0, 0], false, 0.1); run(0.08); n++; } assert.ok(n > 8 && n < 90, String(n)); sim.free(); // 50 to 78, as some are stopped by those that bounced off before
});
test('a shell finds trees far away from the machine that sent it, from the meadow too', () => {
  const { sim } = start('First Buggy'); shell(sim, [130, groundAt(130, -60) + 30, -60], [200, 8, 0], false); for (let i = 0; i < 90; i++) sim.step(idle()); const t = sim.guns.shells[0].body.translation(); assert.ok(t.x > 240); assert.ok(all(sim).some(s => s.x > 225 && s.x < 375 && s.z > -75 && s.z < 0) || sim.roam.count > 1); sim.free();
});
test('the distance boards on the range are met by shells and by nothing else', () => {
  const s = start('First Buggy'), { sim } = s, { d, v, size } = FAR_SIGNS[0], [X, Z] = onRange(d - 20, v); sim.roam.ready(X, Z); sim.respawn([X, groundAt(X, Z) + 2, Z], RANGE_YAW); s.run(1); const n = sim.breaks.chips.length, [a, b] = onRange(d - 9, v), y = 2.2 + size / 2, c = Math.cos(RANGE_YAW), w = -Math.sin(RANGE_YAW); shell(sim, [a, y, b], [c * 120, 0, w * 120], false); s.run(0.3); assert.ok(sim.breaks.chips.length > n); assert.equal(sim.breaks.chips.at(-1)!.on, 'hard');
  for (const q of sim.bodies) q.setLinvel({ x: c * 25, y: 0, z: w * 25 }, true); s.run(1.6); const p = s.main().p; assert.ok((p[0] - X) * c + (p[2] - Z) * w > 22, 'drove through'); sim.free();
});
test('treeHolds never falls as trees get bigger', () => { let was = 0; for (let k = 0.3; k < 4; k += 0.1) { assert.ok(treeHolds(k) > was); was = treeHolds(k); } void spec; });
