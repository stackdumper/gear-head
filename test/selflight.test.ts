import assert from 'node:assert/strict';
import test from 'node:test';
import type { PartSpec } from '../src/build.ts';
import { Build, cells, spec } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { face } from '../src/examples.ts';
import { ROTS, axisOf } from '../src/math.ts';
import { PARTS, orientations } from '../src/parts.ts';
import { propose } from '../src/placement.ts';
import { isMotor } from '../src/rocketparts.ts';
import { standing } from '../src/rocketplace.ts';
import { planOf } from '../src/rocketfacts.ts';
import type { Input } from '../src/sim.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { RAPIER } from './util.ts';

const up = (id: string, x: number, y: number, z = 0, n = 1, more: Partial<PartSpec> = {}) => standing(id, [x, y, z], [0, 1, 0], n, 1, more);
const clip = (y: number) => spec('release', [0, y, 0], face('y'), { channel: 'x' });
const built = (list: PartSpec[]) => { const b = new Build(); for (const p of list) { const why = b.blocked(p); assert.equal(why, null, `${p.id} at ${p.pos}`); b.place([p]); } return b; };
/** Nozzle and tank, again and again, all on R. */
const stack = (autos: number[], clips = false, n = 3): PartSpec[] => { let y = 0; return autos.flatMap((auto, i) => { const c = clips && i ? [clip(y++)] : [], out = [...c, up('nozzle', 0, y, 0, 1, { channel: 'a', ...(auto ? { auto } : {}) }), up('tank', 0, y + 1, 0, n)]; y += n + 1; return out; }); };
/** Four fins at the foot of every stage. */
const fins = (list: PartSpec[]) => list.filter(p => p.id === 'tank').flatMap(({ pos: [x, y, z] }) => [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => spec('fin', [x + a, y, z + b], orientations(PARTS.fin).find(q => axisOf(ROTS[q][0]) === (a ? 0 : 2) && axisOf(ROTS[q][2]) === 1)!)));
/** Flies it, and tells when each motor, from the lowest to the highest, was first lit and last burnt, and how high it came. */
function fly(b: Build, keys: (t: number) => Partial<Input> = t => ({ a: t < 1 ? 1 : 0 }), long = 30, press?: 'x') {
  const sim = new Sim(RAPIER), m = compile(b.parts); sim.spawn(m, [0, 2, 0]); for (let i = 0; i < 60; i++) sim.step(idle()); if (press) sim.rockets.press(press);
  const list = b.parts.filter(p => isMotor(p.id)), on = list.map(() => -1), off = list.map(() => -1); let top = 0;
  for (let t = 0; t < long; t += H) { sim.step({ ...idle(), ...keys(t) }); list.forEach((p, i) => { if (sim.rockets.level.get(p.uid)! > 0) { if (on[i] < 0) on[i] = t; off[i] = t; } }); const y = sim.bodies[sim.m!.main].worldCom().y; if (y > top) top = y; else if (y < top - 5) break; }
  const pieces = sim.m!.bodies.length; sim.free(); return { on, off, top, pieces };
}
const near = (a: number, b: number, by: number, what: string) => assert.ok(Math.abs(a - b) < by, `${what}: ${a.toFixed(2)}, not ${b.toFixed(2)}`);

test('three stages on one key light one after the other, each when the one below is empty', () => {
  const f = fly(built(stack([0, 1, 1]))); assert.ok(f.on[0] < 0.1); near(f.on[1], f.off[0], 0.05, 'second'); near(f.on[2], f.off[1], 0.05, 'third'); assert.equal(f.pieces, 3, 'the spent ones are burnt off');
});
test('it waits as long as it is told, and a Release in between lets go first', () => {
  for (const [auto, wait] of [[2, 0.5], [3, 1], [4, 2]]) for (const clips of [false, true]) { const f = fly(built(stack([0, auto], clips))); near(f.on[1] - f.off[0], wait, 0.05, `${wait} s${clips ? ' with a Release' : ''}`); assert.equal(f.pieces, 2); }
  const f = fly(built(stack([0, 1, 1], true))); near(f.on[2], f.off[1], 0.05, 'at once'); assert.equal(f.pieces, 3);
});
test('the bench knows when they light, and how high that goes', () => {
  for (const autos of [[0, 1], [0, 4], [0, 1, 2]]) for (const clips of [false, true]) { const list = stack(autos, clips), b = built([...list, ...fins(list)]), top = b.parts.reduce((t, p) => Math.max(t, p.pos[1]), 0) + 3; b.place([up('nosecone', 0, top, 0, 2)]); const p = planOf(compile(b.parts))!, f = fly(b); assert.equal(p.stages.length, autos.length); near(f.top / p.high[1], 1, 0.2, `${autos}${clips ? ' with Releases' : ''}: ${f.top.toFixed(0)} of ${p.high[1].toFixed(0)}`); }
});
test('the middle waits for all the boosters at its sides, and drops them', () => {
  const side = (x: number, n: number): PartSpec[] => [spec('release', [x, 2, 0], face(x > 0 ? 'x' : '-x'), { channel: 'z' }), up('booster', 2 * x, 0, 0, n, { channel: 'x' })], b = built([up('nozzle', 0, 0, 0, 1, { channel: 'on', auto: 1 }), up('tank', 0, 1, 0, 6), ...side(1, 4), ...side(-1, 6)]);
  const f = fly(b, () => ({}), 30, 'x'), [mid, a, c] = [0, 1, 2]; assert.ok(f.off[c] > f.off[a] + 0.1, 'one burns longer'); near(f.on[mid], Math.max(f.off[a], f.off[c]), 0.05, 'after the last one'); assert.equal(f.pieces, 3);
});
test('a booster hands over to a nozzle that lights by itself, after its wait', () => {
  const f = fly(built([up('booster', 0, 0, 0, 5, { channel: 'x' }), up('nozzle', 0, 5, 0, 1, { channel: 'b', auto: 3 }), up('tank', 0, 6, 0, 3)]), () => ({}), 30, 'x'); near(f.on[1] - f.off[0], 1, 0.05, 'a second later');
});
test('its own key lights it early, and shuts it down', () => {
  const list = stack([0, 1]); list[2] = { ...list[2], channel: 'b' }; const early = fly(built(list), t => ({ a: t < 1 ? 1 : 0, b: t > 0.5 && t < 1 ? 1 : 0 })); near(early.on[1], 0.5, 0.05, 'early');
  const shut = fly(built(list), t => ({ a: t < 1 ? 1 : 0, b: t > 2 ? -1 : 0 })), free = fly(built(list)); assert.ok(shut.off[1] < free.off[1] - 0.3 || free.on[1] < 0, `${shut.off[1]} against ${free.off[1]}`);
});
test('it stays dark on the ground, and when nothing below it ever burnt', () => { const f = fly(built(stack([0, 1])), () => ({}), 3); assert.deepEqual(f.on, [-1, -1]); });
test('the setting is saved, and machines from before are what they were', () => {
  const b = built(stack([0, 3])), c = new Build(); c.load(b.serialize()); assert.deepEqual(c.parts.filter(p => isMotor(p.id)).map(p => p.auto), [undefined, 3]); assert.equal(c.serialize(), b.serialize());
  const old = built(stack([0, 0])).serialize(); assert.ok(!old.includes('auto":')); assert.equal(JSON.parse(old).parts[2].length, 10); const row = JSON.parse(old); row.parts[2][10] = 9; assert.throws(() => c.load(JSON.stringify(row)));
});
test('the bench says when there is nothing to wait for', () => {
  const alone = compile(built(stack([1])).parts), pair = compile(built(stack([0, 1])).parts), same = compile(built(stack([0, 0])).parts); assert.ok(alone.notes.some(n => /waits for its key/.test(n.text))); assert.ok(!pair.notes.some(n => /its key|same key/.test(n.text))); assert.ok(same.notes.some(n => /light by itself/.test(n.text)));
});
test('a nozzle put on top of a stage lights by itself, like one on a solid booster, and the first one does not', () => {
  const b = new Build(), put = (id: string, n: number, on = b.parts.at(-1)) => { const top = on ? cells(on).reduce((t, c) => Math.max(t, c[1]), 0) : -1, tool = { id, n, color: 0, turn: 0 }; const r = propose(b, tool, { t: 0, point: [0, top + 1, 0], part: on ?? null, cell: [0, on ? top : -1, 0], normal: [0, 1, 0], rim: false }); assert.equal(r.why, null, id); const u = b.place([r.part])[0].uid; return b.parts.find(p => p.uid === u)!; };
  const tank = put('tank', 3), first = put('nozzle', 1); assert.ok(!first.auto, 'the first one'); const low = b.parts.find(p => p.uid === tank.uid)!; const second = put('nozzle', 1, low); assert.equal(second.auto, 1, 'on a tank'); assert.ok(second.pos[1] > low.pos[1]); put('tank', 3); put('release', 1); const third = put('nozzle', 1); assert.equal(third.auto, 1, 'on a Release'); put('tank', 3);
  const f = fly(b); near(f.on[b.parts.filter(p => isMotor(p.id)).findIndex(p => p.uid === second.uid)], f.off[b.parts.filter(p => isMotor(p.id)).findIndex(p => p.uid === first.uid)], 0.05, 'second'); assert.ok(f.on.every(t => t >= 0), 'all three on one key');
});
