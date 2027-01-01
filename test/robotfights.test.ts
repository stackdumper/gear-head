import assert from 'node:assert/strict';
import test from 'node:test';
import { standing } from '../src/build.ts';
import { len } from '../src/math.ts';
import type { KindName } from '../src/robotplan.ts';
import { KINDS } from '../src/robotplan.ts';
import { groundAt } from '../src/world.ts';
import type { Idea } from './robotplayer.ts';
import { bout, field, ramOnce } from './robotplayer.ts';
import { RAPIER } from './util.ts';

// ---- what a ram does ----------------------------------------------------------------------------------------
/** What may be left after one good ram into the nose, the side and the back. Zero: that is the end of it. */
const RAMS: [KindName, [number, number], [number, number], [number, number]][] = [
  ['pip', [0, 0], [0, 0], [0, 0]], ['scamp', [0.35, 0.75], [0.35, 0.75], [0.3, 0.7]], ['doorstop', [0.85, 1], [0.35, 0.8], [0.2, 0.75]], ['stilts', [0.35, 0.8], [0.3, 0.75], [0.2, 0.7]], ['whirligig', [0.4, 0.8], [0.4, 0.8], [0.3, 0.75]],
  ['bruiser', [0.9, 1], [0.75, 0.97], [0.5, 0.85]], ['haulier', [0.6, 0.95], [0.5, 0.9], [0.5, 0.95]], ['longshot', [0.6, 0.95], [0.6, 0.92], [0.6, 0.92]], ['oldiron', [0.93, 1], [0.8, 0.97], [0.65, 0.92]], ['duke', [0.97, 1], [0.9, 1], [0.85, 0.98]],
];
for (const [kind, ...most] of RAMS) test(`${KINDS[kind].name}: one ram costs it what it is meant to, by the side that takes it`, () => {
  const left = (['nose', 'side', 'back'] as const).map(w => ramOnce(kind, w, KINDS[kind].levels[0])), says = left.map(r => `${r.left.toFixed(2)} ${r.state}`).join(', ');
  left.forEach((r, i) => assert.ok(r.left >= most[i][0] - 1e-9 && r.left <= most[i][1], `${['nose', 'side', 'back'][i]}: ${says}`)); if (kind !== 'pip') assert.ok(left.every(r => r.state === 'about'), `it goes on after one: ${says}`);
  if (most[0][0] > most[2][1]) assert.ok(left[0].left > left[2].left + 0.03, `its back is softer than its nose: ${says}`);
});
test('Fizz: whoever runs into it sets it off', () => { const r = ramOnce('fizz', 'side', 2); assert.equal(r.state === 'about', false); });

// ---- each is beaten by what the game says about it -------------------------------------------------------------
const WAYS: [KindName, string, Idea][] = [['scamp', 'rammer', 'behind'], ['doorstop', 'rammer', 'behind'], ['stilts', 'rammer', 'ram'], ['wasp', 'Bullseye', 'shoot'], ['whirligig', 'rammer', 'ram'], ['bruiser', 'rammer', 'behind'], ['haulier', 'rammer', 'ram'], ['longshot', 'rammer', 'behind'], ['oldiron', 'Bullseye', 'circle'], ['duke', 'Bullseye', 'circle']];
/** Which of the fights to try first: one that is known to be won. The others only come when that one is lost, so a change in the robots does not fail this at once. */
const FIRST: Partial<Record<KindName, number>> = { scamp: 2, doorstop: 2, stilts: 3, wasp: 4, whirligig: 2, bruiser: 5, haulier: 5, longshot: 4, oldiron: 2, duke: 2 };
for (const [kind, mach, idea] of WAYS) test(`${KINDS[kind].name} can be beaten in two minutes with its weakness in mind: ${idea}`, () => {
  const all: string[] = []; for (const seed of new Set([FIRST[kind] ?? 1, 1, 2, 3, 4])) { const r = bout(kind, mach, idea, { seed }); all.push(r.won ? `won in ${r.won.toFixed(0)} s, ${r.why}` : `left ${r.left.toFixed(2)}`); if (r.won) { assert.ok(r.won > 3, `not at the first touch: ${all}`); return; } } assert.fail(all.join('; '));
});

// ---- what they do -------------------------------------------------------------------------------------------
test('nobody is stood over for long: whoever drives away gets away', () => {
  for (const kind of ['stilts', 'whirligig'] as const) for (const seed of [1, 2]) {
    const s = field([kind], { seed, mach: 'rammer' }); s.up(); let under = 0, worst = 0, from = s.me(); s.run(50, () => ({ drive: under % 3 < 2 ? 1 : -1, steer: 0.3 }), () => { if (s.r.state !== 'about') return true; const p = s.me(); if (Math.hypot(p[0] - from[0], p[2] - from[2]) > 6 || s.r.far > 12) { from = p; under = 0; } else worst = Math.max(worst, under += 1 / 120); return false; });
    assert.ok(worst < 15, `${kind} ${seed}: ${worst.toFixed(0)} s`); s.sim.free();
  }
});
test('a Pip follows, comes close, and never touches anybody', () => {
  const s = field(['pip'], { gap: 55 }); s.up(); let near = Infinity, moved = 0; s.run(20, { brake: true }, t => { near = Math.min(near, s.r.far); if (t > 3) moved = Math.max(moved, s.pace()); }); assert.ok(near < 28 && near > 6, `${near}`); assert.ok(moved < 0.6, `${moved}`); assert.equal(s.r.wits.mood, 'follows'); assert.equal(s.r.left, 1); s.sim.free();
});
test('a Fizz comes and goes off: a good push, and nobody is counted as beaten', () => {
  const s = field(['fizz'], { gap: 55 }); let push = 0; assert.ok(s.run(40, { brake: true }, t => { if (t > 3) push = Math.max(push, s.pace()); return s.r.state === 'beaten'; })); s.run(0.5, {}, () => { push = Math.max(push, s.pace()); }); assert.ok(push > 1, `${push}`); assert.ok(s.news.some(n => n.kind === 'spent'), s.news.map(n => n.kind).join()); assert.equal(s.all.beaten, 0); assert.equal(s.r.sim.rockets.gone.size, 1); s.sim.free();
});
test('it gives warning before every shot, misses at first, and hits somebody who just stands there', () => {
  const s = field(['oldiron'], { gap: 60 }); let warned = -1, shots = 0, hits = 0, first = -1, soonest = Infinity, warnings = 0; s.run(45, { brake: true }, t => { const { gunner } = s.r; if (gunner.warnings > warnings) { warnings = gunner.warnings; warned = t; } if (gunner.shots > shots) { shots = gunner.shots; soonest = Math.min(soonest, t - warned); } for (const b of s.sim.guns.blows) { hits += len(b.j); if (first < 0) first = shots; } });
  assert.ok(shots >= 4, `${shots} shots`); assert.ok(soonest > 0.5, `${soonest} s of warning`); assert.ok(hits > 50, `${hits}`); assert.ok(first > 1, `hit by shot ${first}`); assert.ok(s.news.some(n => n.kind === 'warned')); s.sim.free();
});
test('whoever keeps driving and turns when the eye flashes is hit much less', () => {
  const hit = (dodge: boolean) => { let sum = 0; for (const kind of ['oldiron', 'duke'] as const) { const s = field([kind], { gap: 60 }); let turn = 1, n = 0; s.run(40, () => (dodge ? { drive: 1, steer: 0.4 * turn } : { brake: true }), () => { if (s.r.gunner.warnings > n) { n = s.r.gunner.warnings; turn = -turn; } for (const b of s.sim.guns.blows) sum += len(b.j); }); s.sim.free(); } return sum; }, still = hit(false), quick = hit(true); assert.ok(quick < still * 0.5, `${quick} against ${still}`);
});
test('behind a wall nobody is shot at', () => {
  const s = field(['oldiron'], { gap: 50 }); s.up(); const a = s.r.at, me = s.me(), x = (a[0] + 2 * me[0]) / 3, z = (a[2] + 2 * me[2]) / 3, yaw = Math.atan2(-(me[2] - a[2]), me[0] - a[0]); s.sim.world.createCollider(RAPIER.ColliderDesc.cuboid(1, 30, 70).setTranslation(x, a[1], z).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }).setCollisionGroups((1 << 16) | 0xffff));
  s.run(4, { brake: true }); const { shots } = s.r.gunner; let most = 0; s.run(8, { brake: true }, () => { most = Math.max(most, s.sim.guns.blows.length); }); assert.ok(s.r.gunner.shots - shots <= 1, `${s.r.gunner.shots - shots} shots at a wall`); assert.equal(most, 0); s.sim.free();
});
test('once the player lies on its side they cheer and leave, and they wait a while after it was set upright', () => {
  const s = field(['oldiron'], { gap: 50 }); assert.ok(s.run(25, { brake: true }, () => s.r.gunner.shots > 0)); const b = s.sim.bodies[0], t = b.translation(); b.setTranslation({ x: t.x, y: t.y + 2, z: t.z }, true); b.setRotation({ x: 1, y: 0, z: 0, w: 0 }, true); s.run(4); assert.equal(s.all.truce, true); assert.ok(s.news.some(n => n.kind === 'cheers')); const { shots } = s.r.gunner; s.run(8); assert.equal(s.r.gunner.shots, shots); assert.equal(s.r.stirred, false);
  const c = s.me(); s.sim.respawn([c[0], groundAt(c[0], c[2]) + standing(s.b.parts) + 0.3, c[2]]); s.run(3, { brake: true }); assert.equal(s.all.truce, true); s.run(4, { brake: true }); assert.equal(s.all.truce, false); s.sim.free();
});
test('a peaceful one that is hit runs away, and does not hit back', () => {
  const s = field(['oldiron'], { gap: 40, company: 'peaceful' }); s.up(); s.run(2, { brake: true }); assert.equal(s.r.stirred, false); const g = s.r.sim; g.guns.blows.push({ uid: g.m!.parts[0].uid, at: s.r.at, j: [0, 0, 20] }); s.run(0.3, { brake: true }); assert.equal(s.r.wits.mood, 'flees'); const { far } = s.r; s.run(6, { brake: true }); assert.ok(s.r.far > far + 15, `${far} to ${s.r.far}`); assert.equal(s.r.gunner.shots, 0); s.sim.free();
});
test('enough hits and it falls apart, with pieces flying, and is beaten once', () => {
  const s = field(['scamp'], { gap: 40, company: 'peaceful' }); s.up(); s.run(1.5, { brake: true }); const g = s.r.sim; for (let i = 0; i < 400 && s.r.awake; i++) { g.guns.blows.push({ uid: g.m!.parts[0].uid, at: s.r.at, j: [0, 40, 0] }); s.run(0.05, { brake: true }); } assert.equal(s.r.state, 'beaten'); assert.ok(g.bodies.length >= 4, `${g.bodies.length} pieces`); assert.ok(g.bodies.some(b => b.linvel().y > 3)); s.run(3); assert.equal(s.all.beaten, 1); assert.equal(s.news.filter(n => n.kind === 'beaten').length, 1); s.sim.free();
});
test('on its back it is beaten, if the player had a hand in it', () => {
  const s = field(['longshot'], { gap: 40, company: 'peaceful' }); s.up(); s.r.touched = true; const p = s.r.at, all = s.r.sim.bodies.map(b => ({ b, t: b.translation(), q: b.rotation() })); for (const { b, t, q } of all) { b.setTranslation({ x: t.x, y: 2 * p[1] - t.y + 3, z: 2 * p[2] - t.z }, true); b.setRotation({ x: q.w, y: -q.z, z: q.y, w: -q.x }, true); b.setLinvel({ x: 0, y: 0, z: 0 }, true); } // half a turn about X for everything it is made of
  assert.ok(s.run(25, { brake: true }, () => s.r.state === 'beaten'), s.r.state); assert.ok(s.news.some(n => n.kind === 'beaten')); s.sim.free();
});
