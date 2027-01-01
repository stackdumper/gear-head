import assert from 'node:assert/strict';
import test from 'node:test';
import type { PartSpec } from '../src/build.ts';
import { Build, dirOf, liftNeeded, spec } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { face } from '../src/examples.ts';
import { BLAST, MOST, flight, gunWith, gunsOf, muzzleSpeed, reloadTime, shellMass } from '../src/guns.ts';
import type { V3 } from '../src/math.ts';
import { ROTS, axisOf } from '../src/math.ts';
import { propose } from '../src/placement.ts';
import { pair } from '../src/drivetrain.ts';
import { PARTS, orientations } from '../src/parts.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { Strain } from '../src/strain.ts';
import { TOUGH } from '../src/toughness.ts';
import { groundAt } from '../src/world.ts';
import { RAPIER } from './util.ts';

const x = face('x'), y = face('y'), W = (1 << 16) | 0xffff, UP = 300 /* higher than the hills round home */;
const built = (list: PartSpec[]) => { const b = new Build(); for (const p of list) { const why = b.blocked(p); if (why) throw new Error(`${p.id} at ${p.pos}: ${why}`); b.place([p]); } return b; };
/** A gun on a block, on a flat floor high above the meadow. `tune` is the load: charge times two, plus one for explosive. */
const gun = (tune = 2, n = 5, more: PartSpec[] = []) => [spec('ballast', [0, 0, 0], 0), spec('ballast', [1, 0, 0], 0), spec('breech', [0, 1, 0], x, { tune }), spec('barrel', [2, 1, 0], x, { n }), ...more];
function out(list: PartSpec[], floor = true) {
  const b = built(list), sim = new Sim(RAPIER), m = compile(b.parts);
  if (floor) sim.world.createCollider(RAPIER.ColliderDesc.cuboid(1500, 1, 1500).setTranslation(0, UP - 1, 0).setCollisionGroups(W)); sim.world.step();
  sim.spawn(m, [0, UP + liftNeeded(b.parts) + 0.02, 0]); const step = (n = 1, fire = false) => { for (let i = 0; i < n; i++) { if (fire) sim.guns.fire('fire'); sim.step(idle()); } };
  return { b, m, sim, step };
}
const moving = (sim: Sim) => { let p: V3 = [0, 0, 0]; for (const b of sim.bodies) { const v = b.linvel(), w = b.mass(); p = [p[0] + v.x * w, p[1] + v.y * w, p[2] + v.z * w]; } return p; };

test('the gun gets back exactly the push it gives the shell', () => {
  for (const tune of [0, 3, 4, 7]) for (const n of [3, 9]) {
    const { sim, step, b } = out(gun(tune, n), false); step(1); const was = moving(sim); step(1, true); const s = sim.guns.shells[0], v = s.v; assert.ok(s, 'it fired'); step(9);
    const now = moving(sim), kick = was[0] - now[0], j = shellMass({ tune }) * muzzleSpeed({ tune }, n); assert.ok(Math.abs(kick - j) < j * 0.03, `load ${tune}: kick ${kick.toFixed(1)}, shell ${j.toFixed(1)}`);
    assert.ok(Math.abs(v[0] - muzzleSpeed(b.parts.find(p => p.id === 'breech')!, n)) < 1, 'and leaves as fast as the bench says'); sim.free();
  }
});
test('a longer barrel and a bigger charge shoot faster, and a moving gun gives the shell its own speed', () => {
  for (let c = 0; c < 4; c++) for (let n = 2; n < 14; n++) assert.ok(muzzleSpeed({ tune: c * 2 }, n + 1) > muzzleSpeed({ tune: c * 2 }, n)); assert.ok(muzzleSpeed({ tune: 6 }, 5) > muzzleSpeed({ tune: 4 }, 5));
  assert.ok(reloadTime({ tune: 6 }) > reloadTime({ tune: 0 }) + 1);
  const { sim, step } = out(gun(), false); step(1); for (const b of sim.bodies) b.setLinvel({ x: 0, y: 0, z: 20 }, true); step(1, true); assert.ok(Math.abs(sim.guns.shells[0].v[2] - 20) < 1, String(sim.guns.shells[0].v)); sim.free();
});
test('the range on the card is where a real shot comes down', () => {
  for (const tune of [2, 5]) {
    const up = spec('breech', [0, 1, 0], y, { tune }), { sim, step, m } = out([spec('ballast', [0, 0, 0], 0), spec('ballast', [1, 0, 0], 0), spec('ballast', [2, 0, 0], 0), spec('ballast', [0, 0, 1], 0), spec('ballast', [0, 0, -1], 0), up, spec('barrel', [0, 3, 0], y, { n: 5 })]); step(30);
    // Tip the whole thing to 40 degrees, fire at once, and watch.
    const a = -(50 * Math.PI) / 180, body = sim.bodies[m.main]; body.setTranslation({ x: 0, y: UP + 6, z: 0 }, true); body.setRotation({ x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2) }, true); body.setLinvel({ x: 0, y: 0, z: 0 }, true); body.setAngvel({ x: 0, y: 0, z: 0 }, true); step(1, true);
    const s = sim.guns.shells[0], from = s.body.translation(); let hit: V3 | null = null; for (let i = 0; i < 30 / H && !hit; i++) { sim.step(idle()); const h = sim.guns.news.find(q => q.kind === 'hit'); if (h) hit = h.at; }
    assert.ok(hit); const want = flight(muzzleSpeed({ tune }, 5), shellMass({ tune }), Math.asin(s.v[1] > 0 ? 0 : 0) + (40 * Math.PI) / 180, from.y - UP).range, got = hit[0] - from.x; assert.ok(Math.abs(got - want) < want * 0.05, `${got.toFixed(0)} against ${want.toFixed(0)}`); sim.free();
  }
});
test('nothing is too thin to stop a shell, not even at full speed', () => {
  for (const thick of [0.04, 0.2]) for (const tune of [6, 7]) for (const off of [0, 0.37, 0.81]) {
    const { sim, step } = out(gun(tune, 12), false); step(1); const X = 40 + off; sim.world.createCollider(RAPIER.ColliderDesc.cuboid(thick / 2, 8, 8).setTranslation(X, UP + 4, 0).setCollisionGroups(W)); step(1, true); let most = 0;
    for (let i = 0; i < 60; i++) { sim.step(idle()); for (const s of sim.guns.shells) most = Math.max(most, s.body.translation().x); } const h = sim.guns.news.find(n => n.kind === 'hit'); assert.ok(h && Math.abs(h.at[0] - X) < 1.5, `hit at ${h?.at}`); assert.ok(most < X + 0.1, `got to ${most} of ${X}`); sim.free();
  }
});
test('what is hit takes over the push of the shell', () => {
  const { sim, step } = out(gun(2, 6)); step(20); const body = sim.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(30, UP + 1.65, 0).setGravityScale(0)); sim.world.createCollider(RAPIER.ColliderDesc.cuboid(1.5, 1.5, 1.5).setMass(6).setFriction(0).setCollisionGroups(W), body); step(1, true);
  const j = sim.guns.shells[0].v[0] * 0.8; for (let i = 0; i < 60 && !sim.guns.news.some(n => n.kind === 'hit'); i++) step(); step(2); const v = body.linvel().x * 6, left = sim.guns.shells[0].body.linvel().x * 0.8; assert.ok(Math.abs(v + left - j) < j * 0.08, `${v.toFixed(1)} + ${left.toFixed(1)} of ${j.toFixed(1)}`); assert.ok(v > j * 0.8); sim.free();
});
test('at a shallow angle a shell bounces off and keeps most of its speed', () => {
  const { sim, step } = out(gun(4, 8)); step(20); const a = 0.2; sim.world.createCollider(RAPIER.ColliderDesc.cuboid(12, 0.5, 6).setTranslation(34, UP + 1.6, 0).setRotation({ x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2) }).setCollisionGroups(W)); step(1, true); const was = sim.guns.shells[0].v[0];
  for (let i = 0; i < 50; i++) step(); const v = sim.guns.shells[0].body.linvel(); assert.ok(v.x > was * 0.7 && v.y > 5, `${v.x} ${v.y} of ${was}`); sim.free();
});
test('a blast throws light things about, breaks a lantern, and hardly moves something heavy', () => {
  const { sim, step } = out(gun()); step(20); const put = (X: number, m: number) => { const b = sim.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(X, UP + 0.55, 0)); sim.world.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 0.5, 0.5).setMass(m).setCollisionGroups(W), b); return b; }, light = put(32, 1), heavy = put(28, 60), far = put(30 + BLAST.reach + 1.5, 1); step(5);
  sim.guns.blast([30, UP + 0.2, 0]); assert.ok(light.linvel().x > 8, String(light.linvel().x)); assert.ok(Math.abs(heavy.linvel().x) < 2); assert.equal(Math.round(far.linvel().x * 100), 0); sim.free();
  const s2 = out(gun(), false).sim, l = [...(s2.breaks as unknown as { cells: Map<number, { kind: string; x: number; y: number; z: number }[]> }).cells.values()].flat().find(s => s.kind === 'lantern')!; s2.guns.blast([l.x + 1, l.y + 1, l.z]); assert.ok(s2.breaks.news.some(n => n.kind === 'lantern')); s2.free();
});
test('a shell that is not quite aimed at a fence still fells it, and keeps going', () => {
  const b = built(gun(2, 8)), sim = new Sim(RAPIER), l = [...(sim.breaks as unknown as { cells: Map<number, { kind: string; x: number; y: number; z: number }[]> }).cells.values()].flat().find(s => s.kind === 'lantern')!; sim.spawn(compile(b.parts), [l.x - 24, l.y + 0.4 + Math.max(0, groundAt(l.x - 24, l.z) - l.y), l.z]);
  sim.guns.fire('fire'); for (let i = 0; i < 40; i++) sim.step(idle()); const h = sim.guns.news.find(n => n.kind === 'hit'); assert.ok(h); assert.ok(sim.breaks.news.some(n => n.kind === 'lantern'), JSON.stringify(sim.guns.news)); assert.ok(sim.guns.shells[0].body.linvel().x > 20); sim.free();
});
test('holding the key fires again as soon as it is loaded, and old shells go away', () => {
  const { sim, step } = out(gun(0, 3)); step(10); const sec = 12; let most = 0; for (let i = 0; i < sec / H; i++) { step(1, true); most = Math.max(most, sim.guns.shells.length); } const want = Math.floor(sec / reloadTime({ tune: 0 })) + 1; assert.ok(Math.abs(sim.guns.shots - want) <= 1, `${sim.guns.shots} of ${want}`); assert.ok(most <= MOST); step(8 / H); assert.equal(sim.guns.shells.length, 0); sim.free();
});
test('two guns on two keys fire on their own', () => {
  const { sim, step } = out([...gun(), spec('ballast', [0, 0, 3], 0), spec('beam', [0, 0, 1], face('z'), { n: 2 }), spec('breech', [0, 1, 3], x, { channel: 'v' }), spec('barrel', [2, 1, 3], x)]); step(5); sim.guns.fire('v'); step(1); assert.equal(sim.guns.shots, 1); assert.equal(sim.guns.wait.size, 1); sim.guns.fire('fire'); sim.guns.fire('v'); step(1); assert.equal(sim.guns.shots, 2); sim.free();
});
test('the bench says what a gun is missing', () => {
  const says = (list: PartSpec[]) => compile(built(list).parts).notes.map(n => n.text).join('|'), base = [spec('ballast', [0, 0, 0], 0), spec('breech', [0, 1, 0], x)];
  assert.match(says(base), /no barrel yet/); assert.match(says([spec('beam', [0, 0, 0], x), spec('barrel', [0, 1, 0], x)]), /needs a Breech/); assert.match(says(gun(2, 5, [spec('ballast', [3, 0, 0], 0), spec('beam', [9, 1, 0], y, { n: 1 }), spec('beam', [2, 0, 0], x, { n: 1 }), spec('beam', [4, 0, 0], x, { n: 6 })])), /front of the muzzle/); assert.equal(says(gun()), '');
  const blocked = out(gun(2, 5, [spec('beam', [2, 0, 0], x, { n: 8 }), spec('beam', [9, 1, 0], y, { n: 1 })])); blocked.step(5, true); assert.equal(blocked.sim.guns.shots, 0); blocked.sim.free();
});
test('every way round of the new parts is one of a kind, and a mirrored gun still finds its barrel', () => {
  assert.equal(orientations(PARTS.barrel).length, 3); assert.equal(orientations(PARTS.rail).length, 12); assert.ok(orientations(PARTS.release).length >= 6); assert.ok(orientations(PARTS.breech).length >= 6);
  for (const d of ['x', 'y', 'z', '-x', '-z'] as const) { const b = new Build(), v = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], '-x': [-1, 0, 0], '-z': [0, 0, -1] }[d] as V3; b.place([spec('breech', [0, 6, 3], face(d)), spec('barrel', [v[0] * 2, 6 + v[1] * 2, 3 + v[2] * 2], face(d))]); const twins = b.parts.map(p => b.mirrored(p)); if (d === 'z' || d === '-z') b.clear?.(); const c = new Build(); c.place(twins); const g = gunsOf(compile(c.parts)); assert.equal(g.length, 1); assert.equal(g[0].length, 5, d); }
  const b = built(gun()), again = new Build(); b.edit?.(b.parts[2].uid, { channel: 'x', tune: 5 }); again.load(b.serialize()); const p = again.parts.find(q => q.id === 'breech')!; assert.equal(p.tune, b.parts[2].tune); assert.equal(p.channel, b.parts[2].channel); assert.ok(gunWith(compile(again.parts), p));
});

// ---- recoil slide --------------------------------------------------------------------------------------
const sprung = (rail: boolean, stiff = 3) => [...[0, 1, 2, 3, 4, 5, 6].map(i => spec('ballast', [i, 0, 0], 0)), rail ? spec('rail', [3, 1, 0], orientations(PARTS.rail).find(r => PARTS.rail && spec('rail', [0, 0, 0], r) && upSlidesX(r))!) : spec('beam', [3, 1, 0], y, { n: 1 }), spec('breech', [2, 2, 0], x, { tune: 4 }), spec('barrel', [4, 2, 0], x, { n: 6 }), ...(rail ? [spec('beam', [-1, 0, 0], x, { n: 1 }), spec('beam', [-1, 1, 0], y, { n: 2 }), spec('shock', [-1, 2, 0], 0, { to: [3, 0, 0], tune: stiff })] : [])];
const upSlidesX = (r: number) => ROTS[r][0][1] === 1 && axisOf(ROTS[r][2]) === 0;
test('on a recoil slide with a shock absorber the gun goes back and comes home, and the frame feels a softer push', () => {
  const peak = (rail: boolean, stiff = 3) => { const { sim, step, m } = out(sprung(rail, stiff)); assert.deepEqual(m.notes, []); step(240); let most = 0, back = 0, was = moving1(sim, m.main); step(1, true); for (let i = 0; i < 240; i++) { const v = moving1(sim, m.main); most = Math.max(most, Math.abs(v - was)); was = v; back = Math.min(back, sim.joints[0]?.value ?? 0); step(); } const end = sim.joints[0]?.value ?? 0; sim.free(); return { most, back, end }; };
  const hard = peak(false), soft = peak(true, 1); assert.ok(soft.back < -0.6 && soft.back > -2.4, `slid ${soft.back}`); assert.ok(Math.abs(soft.end) < 0.35, `came back to ${soft.end}`); assert.ok(soft.most < hard.most * 0.6, `${soft.most} against ${hard.most}`);
});
const moving1 = (sim: Sim, i: number) => sim.bodies[i].linvel().x;

// ---- release ----------------------------------------------------------------------------------------------
const holding = (tune = 0, more: PartSpec[] = []) => [spec('ballast', [0, 3, 0], 0), spec('beam', [0, 0, 0], y, { n: 3 }), spec('release', [1, 3, 0], x, { tune }), spec('ballast', [2, 3, 0], 0), ...more];
test('a release holds firmly until its key, and then lets go of just that', () => {
  const { sim, step, m } = out(holding()); assert.equal(m.bodies.length, 1); assert.deepEqual(m.notes, []); step(60); assert.equal(sim.bodies.length, 1); assert.equal(sim.releases.press('fire'), 0); assert.equal(sim.releases.press('x'), 1); step(1); assert.equal(sim.bodies.length, 2); assert.equal(sim.releases.press('x'), 0, 'only once'); const i = sim.m!.bodyOf.get(4)!; step(60); assert.ok(sim.pose(i).p[1] < sim.pose(sim.m!.main).p[1] + 1); assert.equal(sim.releases.news.length, 1); sim.free();
});
test('what is let go keeps its speed', () => {
  const { sim, step } = out(holding(), false); step(2); sim.bodies[0].setLinvel({ x: 9, y: 4, z: 0 }, true); sim.bodies[0].setAngvel({ x: 0, y: 0, z: -3 }, true); step(1); const was = moving(sim); sim.releases.press('x'); step(1); const now = moving(sim); for (const k of [0, 2]) assert.ok(Math.abs(was[k] - now[k]) < 0.5, `${was} ${now}`); sim.free();
});
test('one that waits lets go later, and the bench warns when a release cannot free its load', () => {
  const { sim, step } = out(holding(5)); step(5); sim.releases.press('x'); step(Math.round(0.4 / H)); assert.equal(sim.bodies.length, 1); step(Math.round(0.2 / H)); assert.equal(sim.bodies.length, 2); sim.free();
  assert.match(compile(built(holding(0, [spec('beam', [0, 4, 0], x, { n: 3 })])).parts).notes.map(n => n.text).join(), /will not come off/); assert.match(compile(built([spec('beam', [0, 0, 0], x), spec('release', [0, 1, 0], y)]).parts).notes.map(n => n.text).join(), /nothing to let go of/);
});
test('an arm that only a release holds down is no mistake, and swings once it is free', () => {
  const list = [spec('beam', [0, 0, 0], x, { n: 8 }), spec('beam', [0, 1, 0], y, { n: 4 }), spec('hinge', [1, 4, 0], x), spec('beam', [2, 4, 0], x, { n: 5 }), spec('beam', [6, 1, 0], y, { n: 2 }), spec('release', [6, 3, 0], y), ...[2, 3, 4, 5].map(i => spec('ballast', [i, 5, 0], 0))]; const { sim, step, m } = out(list); assert.deepEqual(m.notes, []); assert.equal(sim.joints.length, 0); sim.releases.press('x'); step(1); assert.equal(sim.joints.length, 1); step(60); assert.ok(Math.abs(sim.joints[0].value) > 0.3, String(sim.joints[0].value)); sim.free();
});

// ---- breaking ----------------------------------------------------------------------------------------------
test('a shot at the machine itself breaks it only when things may break', () => {
  const shot = (off: boolean, how: 'sturdy' | 'realistic') => {
    const b = built([spec('ballast', [0, 0, 0], 0), spec('beam', [0, 1, 0], y, { n: 10 }), spec('beam', [1, 10, 0], x, { n: 4 }), spec('ballast', [4, 9, 0], 0)]), sim = new Sim(RAPIER); sim.world.createCollider(RAPIER.ColliderDesc.cuboid(500, 1, 500).setTranslation(0, UP - 1, 0).setCollisionGroups(W)); sim.world.step(); sim.spawn(compile(b.parts), [0, UP + 0.02, 0]); const s = new Strain(sim); s.how = TOUGH[how]; s.breaks = !off; let broken = 0; const go = (n: number) => { for (let i = 0; i < n; i++) { sim.step(idle()); if (s.after()) broken++; } }; go(180);
    const body = sim.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(-20, UP + 5.5, 0).setLinvel(190, 0, 0).setCcdEnabled(true)); sim.world.createCollider(RAPIER.ColliderDesc.ball(0.28).setMass(0.8).setCollisionGroups(W), body); sim.guns.shells.push({ body, blast: false, age: 0, hit: -1, v: [190, 0, 0] }); go(120); if (process.env.SAY) console.log(off, how, s.bonds.map(b => b.worst.toFixed(2)).join(' ')); sim.free(); return broken;
  };
  assert.equal(shot(true, 'realistic'), 0); assert.ok(shot(false, 'realistic') > 0); assert.ok(shot(false, 'sturdy') <= shot(false, 'realistic'));
});
test('letting go works while the strain is being watched, and both know the same connections', () => {
  const { sim, step, b } = out(holding()), s = new Strain(sim); step(5); sim.releases.press('x'); step(1); s.after(); assert.ok(s.cuts.has(pair(b.parts[2].uid, b.parts[3].uid))); assert.equal(s.cuts, sim.cuts); for (let i = 0; i < 60; i++) { step(); s.after(); } assert.equal(sim.bodies.length, 2); sim.free();
});
test('put on something, a barrel finds the ring, and a slide and a Release turn their yellow face outwards', () => {
  const b = built([spec('ballast', [0, 0, 0], 0)]); const click = (id: string, on: number, cell: V3, normal: V3, n = 5) => { const r = propose(b, { id, n, color: 0, turn: 0 }, { t: 0, point: cell, part: b.parts[on], cell, normal, rim: false }); assert.equal(r.why, null, `${id}: ${r.why}`); return r.part; };
  for (const d of ['x', '-x', 'y', 'z', '-z'] as const) { b.clear(); b.place([spec('breech', [0, 3, 0], face(d), {})]); const p = click('barrel', 0, [0, 3, 0], d === 'y' ? [1, 0, 0] : [0, 1, 0]); b.place([p]); assert.equal(gunsOf(compile(b.parts))[0].length, 5, `pointing ${d}`); }
  b.clear(); b.place([spec('ballast', [0, 3, 0], 0)]); for (const n of [[0, 1, 0], [-1, 0, 0], [0, 0, 1]] as V3[]) for (const id of ['release', 'rail']) assert.deepEqual(dirOf(click(id, 0, [0, 3, 0], n)), n);
  assert.equal(axisOf(ROTS[click('rail', 0, [0, 3, 0], [0, 1, 0]).rot][2]), 0);
});
