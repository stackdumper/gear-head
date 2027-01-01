import test from 'node:test';
import assert from 'node:assert/strict';
import type { PartSpec } from '../src/build.ts';
import { Build, cells, defOf, dirOf, mirrored, spec, standing } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { setWorld } from '../src/land.ts';
import { sideOf } from '../src/park.ts';
import { PARTS, PART_LIST, sizesOf } from '../src/parts.ts';
import type { Input } from '../src/sim.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { Strain } from '../src/strain.ts';
import { toughen } from '../src/toughness.ts';
import { halfOf, isTrack, proposeTrack } from '../src/track.ts';
import type { Surface } from '../src/tyres.ts';
import { KINDS, TYRES } from '../src/tyres.ts';
import { inMud, wheelFacts } from '../src/wheelcard.ts';
import { WHEEL_PARTS, WHEEL_SIZES, tyresOf } from '../src/wheelparts.ts';
import { roomOf } from '../src/wheelroom.ts';
import { groundAt } from '../src/world.ts';
import { RAPIER } from './util.ts';
import { car, road } from './boxcar.ts';
import { openGround } from './where.ts';

/** Out on a salt pan. */
setWorld(1); const SALT = openGround(200, 'flats');
const at = (id: string, x: number, y: number, z: number, dir: Parameters<typeof face>[0] = 'x', o: Partial<PartSpec> = {}) => spec(id, [x, y, z], face(dir), o), two = (p: PartSpec) => [p, mirrored(p)];
const by = (list: PartSpec[]) => { const b = new Build(); for (const p of list) { const why = b.blocked(p); assert.equal(why, null, `${p.id} at ${p.pos}: ${why}`); b.place([p]); } return b; };
const idOf = (size: string, tyre: string) => (tyre === 'all' ? size : `${size}-${tyre}`);
/** A frame without an engine on four wheels: `out` is how far from its middle the hubs are. */
const trolley = (wheel: string, { hub = 'steer', out = 5, y = 4, load = 0 } = {}) => by([at('beam', -7, y, 0, 'x', { n: 15 }), ...[-7, 7].flatMap(x => [...two(at('beam', x, y, 1, 'z', { n: out - 1 })), ...two(at(x > 0 ? hub : 'spring', x, y, out, 'z')), ...two(at(wheel, x, y, out + 1, 'z'))]), at('seat', 0, y + 1, 0), ...Array.from({ length: load }, (_, i) => at('ballast', -6 + i, y + 1, 0)).filter(p => p.pos[0] < 0 || p.pos[0] > 0)]);
/** Put down somewhere in the wide land, and left to settle. */
function out(b: Build, x: number, z: number) {
  setWorld(1); const sim = new Sim(RAPIER), m = compile(b.parts); sim.spawn(m, [0, standing(b.parts), 0]); sim.respawn([x, groundAt(x, z) + standing(b.parts) + 0.3, z], 0); const main = () => sim.bodies[sim.m!.main];
  const run = (sec: number, input: Partial<Input> = {}, each?: () => boolean | void) => { for (let i = 0; i < sec / H; i++) { sim.step({ ...idle(), ...input }); if (each?.()) return i * H; } return sec; }; run(1);
  return { sim, m, run, main, speed: () => { const v = main().linvel(); return Math.hypot(v.x, v.z); }, shove(v: number) { for (const q of sim.bodies) q.setLinvel({ x: v, y: 0, z: 0 }, true); } };
}

test('six sizes with five tyres each, and the tray shows each size once', () => {
  assert.equal(WHEEL_PARTS.length, WHEEL_SIZES.length * KINDS.length); assert.equal(PART_LIST.filter(p => p.wheel && !p.of).length, 6); assert.equal(new Set(PART_LIST.map(p => p.id)).size, PART_LIST.length);
  assert.deepEqual(sizesOf('wheelM-mud'), WHEEL_SIZES.map(s => `${s.id}-mud`)); assert.deepEqual(tyresOf('wheelT-road'), ['wheelT', 'wheelT-road', 'wheelT-mud', 'wheelT-balloon', 'wheelT-steel']); for (const p of WHEEL_PARTS) assert.ok(p.wheel!.w <= p.cells.length, p.id);
});
test('the wheels there always were are as they were', () => {
  for (const [id, r, w, mass] of [['wheelS', 1, 0.8, 0.7], ['wheelM', 1.8, 0.9, 1.3], ['wheelL', 2.25, 0.95, 2.6]] as const) { const d = PARTS[id]; assert.deepEqual([d.wheel!.r, d.wheel!.w, d.mass, d.cells.length, d.wheel!.tyre], [r, w, mass, 1, 'all']); }
  const T = TYRES.all; for (const v of [T.mass, T.roll, T.foot, T.bounce, T.hub, T.damp, T.reach, T.wallow, T.float, T.row, ...Object.values(T.holds), ...Object.values(T.mud), ...Object.values(T.sand)]) assert.equal(v, 1); assert.equal(T.fast, 0);
});
test('no tyre is best everywhere, and each is best somewhere', () => {
  const grounds = Object.keys(TYRES.all.holds).filter(g => g !== 'slick') as Surface[]; for (const k of KINDS) { assert.ok(grounds.some(g => KINDS.some(o => TYRES[o].holds[g] > TYRES[k].holds[g])), `${k} is best on everything`); if (k !== 'all') assert.ok(grounds.some(g => KINDS.every(o => TYRES[o].holds[g] <= TYRES[k].holds[g])), `${k} is best on nothing`); }
  for (const k of KINDS) assert.ok(TYRES[k].holds.slick <= 1, 'the Slab stays too slippery for all of them');
});
test('a broad wheel takes as many studs as it is wide, reaches outwards, and mirrors, saves and undoes like any part', () => {
  const b = trolley('wheelX-mud'), w = b.parts.find(p => p.id === 'wheelX-mud' && p.pos[2] > 0)!; assert.deepEqual(cells(w).map(c => c[2]), [6, 7, 8]); assert.ok(b.blocked(at('beam', w.pos[0], 4, 8, 'x', { n: 1 }))); assert.equal(b.blocked(at('beam', 7, 4, 9, 'x', { n: 1 })), null);
  const twin = b.parts.find(p => p.id === 'wheelX-mud' && p.pos[2] < 0 && p.pos[0] === w.pos[0])!; assert.deepEqual(cells(twin).map(c => c[2]), [-6, -7, -8]); const text = b.serialize(), c = new Build(); c.load(text); assert.equal(c.serialize(), text); assert.equal(c.parts.filter(p => p.id === 'wheelX-mud').length, 4);
});
test('sizes and tyres are changed on the machine, and a wheel that grows reaches away from what holds it', () => {
  const b = trolley('wheelL', { out: 6 }), left = b.parts.find(p => defOf(p).wheel && p.pos[2] < 0)!; const was = b.serialize(); left.rot = face('z'); // one that was put on facing inwards
  const uids = b.parts.filter(p => defOf(p).wheel && p.pos[0] === left.pos[0]).map(p => p.uid); assert.equal(b.regear(uids, 'wheelT'), null); for (const u of uids) { const p = b.parts.find(q => q.uid === u)!; assert.equal(p.id, 'wheelT'); assert.equal(Math.sign(dirOf(p)[2]), Math.sign(p.pos[2])); }
  assert.equal(b.regear(uids, 'wheelT-steel'), null); b.undo(); b.undo(); assert.equal(b.parts.filter(p => p.id === 'wheelL').length, 4); assert.equal(b.serialize().length, was.length);
});
test('a broad wheel steers only as far as there is room, says so, and goes round the frame with room enough', () => {
  const near = trolley('wheelX', { out: 2 }), far = trolley('wheelX', { out: 6 }), room = (b: Build) => { const m = compile(b.parts); return { m, r: roomOf(m, b.parts.find(p => defOf(p).wheel && p.pos[0] > 0)!) }; }, a = room(near), c = room(far);
  assert.ok(a.r.turn < 0.5, `${a.r.turn}`); assert.ok(c.r.turn > 0.55, `${c.r.turn}`); assert.equal(c.m.notes.length, 0); const tight = by([...near.parts.map(({ uid: _, ...p }) => p), ...two(at('beam', 3, 4, 2, 'x', { n: 3 }))]), t = room(tight); assert.ok(t.r.turn < 0.3); assert.match(t.m.notes.map(n => n.text).join(), /steers only \d+° before its tyre rubs on the/);
  const s = out(tight, -318, 234); s.run(1, { steer: 1 }); assert.ok(Math.max(...s.sim.wheels.map(w => Math.abs((s.sim as unknown as { steer: number }).steer) * +!!w.steerSign)) <= t.r.turn + 1e-6);
});
test('the card tells what a wheel is for', () => {
  const b = trolley('wheelT-balloon'), m = compile(b.parts), f = wheelFacts(b.parts.find(p => defOf(p).wheel && p.pos[0] > 0)!, m); assert.ok(f.lines.some(([a]) => a === 'It carries')); assert.ok(f.lines.some(([a]) => a === 'Steers')); assert.equal(f.grip.find(g => g[0] === 'Road')![1], 93);
  assert.ok(inMud('wheelT', 40).sinks < inMud('wheelL', 40).sinks * 0.6); assert.ok(inMud('wheelL-steel', 20).sinks > inMud('wheelL', 20).sinks); assert.ok(inMud('wheelL-balloon', 20).sinks < inMud('wheelL', 20).sinks); assert.ok(inMud('wheelL-mud', 20).holds > 1.25); assert.ok(inMud('wheelL-road', 20).holds < 0.8);
});
test('on the salt steel rolls furthest, and balloons and paddles stop soonest', () => {
  const far = (k: string) => { const t = out(trolley(idOf('wheelL', k), { load: 5, y: 1, out: 3 }), ...SALT), x = t.main().translation().x; t.shove(18); t.run(16); return t.main().translation().x - x; }, d = Object.fromEntries(KINDS.map(k => [k, far(k)])); assert.ok(d.steel > d.road && d.road > d.all && d.all > d.mud * 1.1 && d.all > d.balloon * 1.1, JSON.stringify(d));
});
test('paddles pull away in mud and road tyres on the road', () => {
  const far = (k: string, x: number, z: number) => { const t = out(car(['v8'], ['autobox'], { wheel: idOf('wheelL', k) }), x, z), a = t.main().translation(); t.run(5, { drive: 1 }); const e = t.main().translation(); return Math.hypot(e.x - a.x, e.z - a.z); };
  const mud = [far('road', 375, sideOf() * 280), far('all', 375, sideOf() * 280), far('mud', 375, sideOf() * 280)]; assert.ok(mud[2] > mud[1] * 1.4 && mud[1] > mud[0], `${mud}`); const hard = [far('mud', ...SALT), far('all', ...SALT), far('road', ...SALT)]; assert.ok(hard[2] > hard[1] && hard[1] > hard[0], `${hard}`);
});
test('a broad wheel stands level by itself, and one that carries too much far out breaks off its axle', () => {
  const t = road(trolley('wheelX')); t.run(2); assert.ok(Math.abs(t.sim.pose(t.m.main).q[0]) < 0.01); assert.equal(t.broke.length, 0);
  const heavy = road(by([at('beam', -7, 6, 0, 'x', { n: 15 }), ...[-7, 7].flatMap(x => [at('beam', x, 4, -3, 'z', { n: 7 }), at('beam', x, 5, -3, 'z', { n: 7 }), ...two(at('spring', x, 4, 4, 'z')), ...two(at('wheelG', x, 4, 5, 'z'))]), ...Array.from({ length: 39 }, (_, i) => at('ballast', (i % 13) - 6, 7 + Math.floor(i / 13), 0)), at('seat', 0, 10, 0)]), 'realistic'); heavy.run(3); const w = heavy.s.bonds.filter(b => b.kind === 'wheel'); assert.equal(w.length, 4); assert.ok(w.every(b => b.worst > 0.4 && b.worst < 0.7), `${w.map(b => b.worst)}`); assert.equal(heavy.broke.length, 0);
  const b = heavy.sim.pose(heavy.m.main).p; heavy.sim.respawn([b[0], b[1] + 7, b[2]]); heavy.run(3); assert.match(heavy.broke.join(), /The Giant wheel broke off its axle|The giant wheel broke off its axle/);
});
test('a track goes round big wheels as wide as they are', () => {
  const b = trolley('wheelX', { hub: 'spring' }), w = b.parts.find(p => defOf(p).wheel && p.pos[2] > 0)!, r = proposeTrack(b, null, { part: w, cell: w.pos, normal: [0, 1, 0], point: w.pos, rim: true } as never, 2); assert.equal(r.why ?? null, null); assert.ok(isTrack(r.part!)); assert.ok(halfOf(r.part!) > 1.3); b.place([r.part!]); const t = road(b); t.run(2); assert.equal(t.sim.treads.list.length, 1); assert.equal(t.broke.length, 0);
});
test('the two showpieces go together by hand, keep their shape in a save, and drive without breaking', () => {
  for (const [name, fast] of [['Puddle Jumper', 25], ['Quarry Hauler', 12]] as const) {
    const e = EXAMPLES.find(q => q.name === name)!; by(e.parts); const b = new Build(); b.load(e.json()); assert.equal(b.parts.length, e.parts.length); const m = compile(b.parts); assert.equal(m.notes.length, 0, JSON.stringify(m.notes)); for (const p of b.parts) if (defOf(p).wheel) assert.equal(roomOf(m, p).turn, 0.6);
    const t = out(b, ...SALT), s = new Strain(t.sim, b.parts); toughen(s, 'sturdy'); const broke: string[] = [], check = () => { const x = s.after(); if (x) broke.push(x.what); }; t.run(12, { drive: 1 }, check); assert.ok(t.speed() > fast, `${name} ${t.speed()}`); t.run(3, { drive: 1, steer: 1 }, check); t.run(5, { brake: true }, check); assert.ok(t.speed() < 1); assert.deepEqual(broke, [], name);
  }
});
