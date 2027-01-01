import test from 'node:test';
import assert from 'node:assert/strict';
import { VOICE, choirs, drawMotor, shares, voiceOf } from '../src/enginesound.ts';
import type { News } from '../src/hearing.ts';
import { GROUNDS, groundUnder } from '../src/undertyre.ts';
import { Hearing, MURMUR, groanOf, skidOf, windOf } from '../src/hearing.ts';
import { FOREST, KINDS, MARSH, MEADOW } from '../src/land.ts';
import { NORMAL, volumesFrom } from '../src/mixer.ts';
import type { LoopName, ShotName } from '../src/noises.ts';
import { LOOPS, SHOTS, drawLoop, drawShot } from '../src/noises.ts';
import { PARTS } from '../src/parts.ts';
import type { Input } from '../src/sim.ts';
import { H, idle } from '../src/sim.ts';
import { CALLERS, callsOf, sideOf } from '../src/surroundings.ts';
import { DECK, POND, groundAt } from '../src/world.ts';
import { car, road } from './boxcar.ts';
import { start } from './util.ts';

type S = ReturnType<typeof start>['sim'];
/** Listens to a machine while it runs, one look for every step of the physics. */
const listen = (sim: S) => {
  const ear = new Hearing(), news: News['kind'][] = [];
  return { ear, news, now: ear.now, run: (sec: number, input: Partial<Input> = {}) => { for (let i = 0; i < sec / H; i++) { const all = { ...idle(), ...input }; sim.step(all); ear.look(H, sim, all, null); news.push(...ear.news.map(n => n.kind)); } } };
};
const engines = (...ids: string[]) => ids.map((id, i) => ({ node: i, part: { ...start0, id, uid: i } })) as unknown as Parameters<typeof choirs>[0];
const start0 = { pos: [0, 0, 0], rot: 0, color: 0, n: 1 };

test('every engine there is has a voice, and one nobody thought of gets a fitting one', () => {
  for (const p of Object.values(PARTS)) if (p.engine) { const v = voiceOf(p.id); assert.ok(v.loud > 0, p.id); assert.equal(v.kind === 'fires', !p.engine.reversible && v.kind !== 'puffs', p.id); }
  assert.equal(voiceOf('nobody-knows').kind, 'hums'); for (const v of Object.values(VOICE)) if (v.kind === 'hums') { const o = drawMotor(v, 3); let most = 0; for (const x of o) { assert.ok(Number.isFinite(x)); most = Math.max(most, Math.abs(x)); } assert.ok(most > 0.3 && most <= 1.001, `${most}`); assert.ok(v.tones.every(([k]) => Number.isInteger(k * 2)), 'tones that close the loop'); } assert.equal(voiceOf('v12'), VOICE.v12);
});
test('engines that turn as one sound as one, however many, and a big machine is only a little louder', () => {
  const all = engines(...Array(12).fill('v12'), ...Array(7).fill('v8')), two = choirs(all); assert.equal(two.length, 2); assert.equal(two[0].of.length, 12); assert.equal(two[0].id, 'v12');
  const apart = choirs(engines('v8', 'v8'), [[1, 0], [0, 1]]), joined = choirs(engines('v8', 'v8'), [[1, 0], [-1, 0]]); assert.equal(apart.length, 2); assert.equal(joined.length, 1, 'backwards is as good');
  const many = Array.from({ length: 15 }, (_, i) => Array.from({ length: 15 }, (_, k) => +(k === i))), most = choirs(engines(...Array(15).fill('petrol')), many); assert.ok(most.length <= 6); assert.equal(most.reduce((n, c) => n + c.of.length, 0), 15, 'nobody is forgotten');
  const loud = (l: typeof two) => Math.hypot(...shares(l)); assert.ok(loud(two) > loud(choirs(engines('petrol')))); assert.ok(loud(two) < 2.1 * loud(choirs(engines('petrol'))));
});
test('tyres on the move creep in silence, and only a real slide is heard', () => { assert.equal(skidOf(1.5), 0); assert.ok(skidOf(6) > 0.2); assert.equal(skidOf(20), 1); assert.equal(windOf(3), 0); assert.ok(windOf(60) > 4 * windOf(25)); });
test('a machine creaks before it breaks: sooner, more often and louder with every bit of load', () => {
  assert.equal(groanOf(MURMUR - 0.01), null); let last = groanOf(MURMUR)!; for (let k = MURMUR + 0.1; k < 1.25; k += 0.1) { const g = groanOf(k)!; assert.ok(g.every < last.every && g.loud > last.loud); last = g; } assert.ok(groanOf(9)!.every > 0.1);
});
test('every tyre knows what it stands on', () => {
  assert.equal(groundUnder(DECK.hx - 1, 0, 0), 'deck'); assert.equal(groundUnder(POND.x, POND.level - 1, POND.z), 'water'); const grass = [[-60, 70], [70, -60], [55, 90]].map(([x, z]) => groundUnder(x, groundAt(x, z), z)); assert.ok(grass.includes('grass'), `${grass}`);
  for (let x = -9000; x < 9000; x += 1370) for (let z = -9000; z < 9000; z += 1490) assert.ok(GROUNDS[groundUnder(x, 0, z)]);
});
test('volumes are remembered, and nonsense is not', () => {
  assert.deepEqual(volumesFrom(null), NORMAL); assert.deepEqual(volumesFrom('?'), NORMAL); assert.deepEqual(volumesFrom({ all: 0.3, engines: 'loud', effects: 7, around: NaN }), { ...NORMAL, all: 0.3, effects: volumesFrom({ effects: 1 }).effects }); assert.equal(volumesFrom({ music: 0 }).music, 0);
});
test('birds by day, crickets and owls by night, frogs only near water', () => {
  const at = (k: number) => KINDS.map((_, i) => +(i === k)), sum = (dusk: number, wet: number, k = MEADOW) => Object.values(CALLERS).reduce((n, c) => n + callsOf(c!, at(k), dusk, wet), 0);
  assert.ok(sum(0, 0) > 0); for (const [n, c] of Object.entries(CALLERS)) if (c!.wet) assert.equal(callsOf(c!, at(MARSH), 1, 0), 0, n); assert.ok(sum(1, 1, MARSH) > sum(1, 0, MARSH));
  assert.ok(callsOf(CALLERS.owl!, at(MEADOW), 1, 0) + callsOf(CALLERS.owl!, at(FOREST), 1, 0) > 0); assert.equal(callsOf(CALLERS.owl!, at(FOREST), 0, 0), 0);
});
test('left is left, wherever the camera stands', () => { for (const yaw of [0, 1, 2.5, 4]) { const l = sideOf(Math.sin(yaw), -Math.cos(yaw), yaw); assert.ok(l > 0.99); assert.ok(sideOf(-Math.sin(yaw), Math.cos(yaw), yaw) < -0.99); assert.ok(Math.abs(sideOf(Math.cos(yaw), Math.sin(yaw), yaw)) < 1e-9); } });
test('every sound can be drawn, is never silent, never broken and never too loud', () => {
  const ok = (o: Float32Array, name: string) => { let most = 0; for (const x of o) { assert.ok(Number.isFinite(x), name); most = Math.max(most, Math.abs(x)); } assert.ok(most > 0.3 && most <= 1.001, `${name} ${most}`); };
  for (const n of Object.keys(SHOTS) as ShotName[]) for (let t = 0; t < SHOTS[n].takes; t++) ok(drawShot(n, t), n); for (const n of Object.keys(LOOPS) as LoopName[]) ok(drawLoop(n), n);
});
test('listening never changes what a machine does, on the meadow or far out', () => {
  for (const [name, at] of [['Dune Buggy', null], ['Mud Badger', null], ['Dune Buggy', [2300, 700]], ['Mud Badger', [12000, -9000]]] as const) {
    const go = (hear: boolean) => { const s = start(name); if (at) s.sim.respawn([at[0], groundAt(at[0], at[1]) + 6, at[1]]); const ear = new Hearing(); for (let i = 0; i < 4 / H; i++) { const input = { ...idle(), drive: 1, steer: i > 2 / H ? 1 : 0 } as Input; s.sim.step(input); if (hear) ear.look(H, s.sim, input, null); } const p = s.main(); s.sim.free(); return JSON.stringify([p.p, p.q]); };
    assert.equal(go(true), go(false), name);
  }
});
test('driving off is heard: rolling, wind and what the tyres stand on, and it all dies away again', () => {
  const s = start('Dune Buggy'); s.track(); const l = listen(s.sim); l.run(1); assert.ok(l.now.roll < 0.05 && l.now.wind === 0); l.run(5, { drive: 1 }); assert.ok(l.now.roll > 0.2, `${l.now.roll}`); assert.ok(l.now.wind > 0); assert.ok(l.now.whine > 0); l.run(8, { brake: true }); assert.ok(l.now.roll < 0.05, `${l.now.roll}`); s.sim.free();
  const t = start('Mud Badger'); t.track(); const q = listen(t.sim); q.run(5, { drive: 1 }); assert.ok(q.now.roll > 0.1, `tracks ${q.now.roll}`); t.sim.free();
});
test('a landing thuds, and a hard one sends the springs to their stops', () => {
  const s = start('Dune Buggy'); s.track(); const l = listen(s.sim); l.run(1.5); l.news.length = 0; for (const b of s.sim.bodies) b.setLinvel({ x: 12, y: 18, z: 0 }, true); l.run(4); assert.ok(l.news.includes('thud'), `${l.news}`); assert.ok(l.news.includes('clunk'), `${l.news}`); s.sim.free();
});
test('gears, the low range, a lock and a freewheel each say what they do', () => {
  const r = road(car(['petrol'], ['gearbox', 'lowrange'])), l = listen(r.sim as S); l.run(1); r.sim.shift(1); l.run(0.2); assert.deepEqual(l.news, ['gear']); r.sim.toggleClutch('x'); l.run(0.2); assert.deepEqual(l.news, ['gear', 'range']); r.sim.free();
  const f = road(car(['emotor'], ['freewheel'])), w = listen(f.sim as S); w.run(1); w.run(3, { drive: 1 }); assert.equal(w.now.tick, 0); w.run(0.5); assert.equal(w.now.tick, 1, 'off the pedal it ticks'); assert.ok(w.now.tickAt > 2); f.sim.free();
  const d = start('Diff Lock Buggy'); d.track(); const k = listen(d.sim); k.run(1); k.run(1, { drive: 1 }); k.news.length = 0; d.sim.toggleClutch('v'); k.run(1.5); assert.ok(k.news.includes('lock'), `${k.news}`); d.sim.toggleClutch('v'); k.run(0.2); assert.equal(k.news.at(-1), 'open'); d.sim.free();
});
test('driving into the pond splashes, once or twice and not all the time', () => {
  const s = start('Dune Buggy'); s.sim.respawn([POND.x - POND.r - 2, groundAt(POND.x - POND.r - 2, POND.z) + 2.5, POND.z], 0); const l = listen(s.sim); l.run(0.6); for (const b of s.sim.bodies) b.setLinvel({ x: 16, y: 0, z: 0 }, true); let wet = 0; for (let i = 0; i < 30; i++) { l.run(0.1); wet = Math.max(wet, l.now.water); } const times = l.news.filter(n => n === 'splash').length; assert.ok(times >= 1 && times <= 4, `${times} splashes`); assert.ok(wet > 0.1); s.sim.free();
});
