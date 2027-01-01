import test from 'node:test';
import assert from 'node:assert/strict';
import type { Part, PartSpec } from '../src/build.ts';
import { BOUNDS, Build, cells, defOf, liftNeeded, spec, standing } from '../src/build.ts';
import { Drive, compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { Carry, about, around, gather, pivotOf } from '../src/group.ts';
import type { V3 } from '../src/math.ts';
import { cross, key } from '../src/math.ts';
import { PARTS, orientations } from '../src/parts.ts';
import { proposeKit } from '../src/kits.ts';
import { pick, propose } from '../src/placement.ts';
import { Sim, idle } from '../src/sim.ts';
import { RAPIER } from './util.ts';

const load = (name: string) => { const b = new Build(); b.load(EXAMPLES.find(e => e.name === name)!.json()); return b; };
const at = (id: string, x: number, y: number, z: number, dir = 'x', o: Partial<PartSpec> = {}) => spec(id, [x, y, z], face(dir), o);
const uids = (b: Build, f: (p: Part) => boolean = () => true) => b.parts.filter(f).map(p => p.uid);
/** Move these, the way the bench does. */
const move = (b: Build, who: number[], q: number, t: V3, mirror = false, tag?: string): string | null => {
  const c = new Carry(b, gather(b, who, mirror), q), { why } = c.try(t); if (!why) b.rework(c.next(t), [], { ...(c.g.whole ? { mid: c.middle(t), up: t[1] } : {}), tag }); return why;
};
const turn = (b: Build, q: number) => { const c = new Carry(b, gather(b, uids(b), false), q), t = about(pivotOf(b.parts), q); return { c, t }; };
/** Two shafts with a chain between them, one wheel each, on one long beam. */
const chained = () => { const b = new Build(); b.place([at('beam', -4, 3, 0, 'x', { n: 9 }), at('axle', -3, 3, -1, 'z', { n: 3 }), at('axle', 2, 3, -1, 'z', { n: 3 }), at('gear16', -3, 3, 1, 'z'), at('gear8', 2, 3, 1, 'z'), spec('chain', [-3, 3, 1], face('z'), { to: [5, 0, 0] })]); assert.equal(b.parts.length, 6); return b; };

test('raising a chained machine keeps every part, chain and setting, and is one step to undo', () => {
  for (const { name } of EXAMPLES) {
    const b = load(name), before = b.serialize(), old = b.parts.map(p => ({ ...p })), all = uids(b), t: V3 = [0, 2, 0];
    for (let i = 0; i < 2; i++) assert.equal(move(b, all, 0, [0, 1, 0], true, 'a'), null, name);
    assert.deepEqual(b.parts, old.map(p => ({ ...p, pos: [p.pos[0], p.pos[1] + t[1], p.pos[2]] })), name); assert.equal(b.raised, 2); assert.equal(compile(b.parts).notes.length, compile(old).notes.length);
    b.undo(); assert.equal(b.serialize(), before, name); assert.ok(!b.canUndo); assert.equal(b.raised, 0); b.redo(); assert.equal(b.parts[0].pos[1], old[0].pos[1] + 2);
  }
});
test('steps that come back to the start leave nothing to undo, and another change begins a new step', () => {
  const b = chained(), n = () => { let k = 0; const c = new Build(); c.load(b.serialize()); while (b.canUndo) { b.undo(); k++; } while (b.canRedo) b.redo(); return k; }, all = uids(b);
  move(b, all, 0, [1, 0, 0], false, 'a'); move(b, all, 0, [-1, 0, 0], false, 'a'); assert.equal(n(), 1);
  const now = uids(b); move(b, now, 0, [1, 0, 0], false, 'a'); b.edit(now[0], { color: 3 }); move(b, now, 0, [1, 0, 0], false, 'a'); assert.equal(n(), 4);
});
test('turning a machine changes nothing about how it works, whichever way it faces', () => {
  for (const { name } of EXAMPLES) for (const q of [1, 2, 3]) {
    const b = load(name); b.parts.filter(p => defOf(p).engine).forEach((p, i) => b.edit(p.uid, { spin: i % 2 ? 'cw' : 'ccw' })); const a = new Build(); a.load(b.serialize());
    const { c, t } = turn(b, q); const next = c.next(t); assert.equal(next.size, b.parts.length); b.rework(next);
    const m = compile(a.parts), n = compile(b.parts); assert.deepEqual(n.notes.map(x => x.text), m.notes.map(x => x.text), `${name} ${q}`);
    assert.equal(n.bodies.length, m.bodies.length); assert.equal(n.constraints.length, m.constraints.length); assert.equal(n.chains.length, m.chains.length); assert.equal(new Drive(n).dof, new Drive(m).dof);
    const e = m.parts.findIndex(p => defOf(p).engine); if (e < 0) continue;
    const go = (x: typeof m) => { const f = new Drive(x).effect(x.shaft(x.parts[e].uid, 0)); return x.parts.map(p => (defOf(p).shafts.length ? Math.abs(f[x.shaft(p.uid, 0)]) : 0)); }, u = go(m), v = go(n); u.forEach((x, i) => assert.ok(Math.abs(x - v[i]) < 1e-9, `${name} ${q}`));
  }
});
test('a turned and shifted machine drives just the same, towards where its driver looks', () => {
  const run = (b: Build) => { const m = compile(b.parts), s = new Sim(RAPIER); s.spawn(m, [0, liftNeeded(b.parts) + 0.02, 0]); const c = () => { const w = s.bodies[m.main].worldCom(); return [w.x, w.y, w.z] as V3; }; for (let i = 0; i < 60; i++) s.step(idle()); const a = c(); for (let i = 0; i < 240; i++) s.step({ ...idle(), drive: 1, steer: 0.3 }); const z = c(), f = s.forward(), d: V3 = [z[0] - a[0], 0, z[2] - a[2]], side = cross(f, [0, 1, 0]); return [d[0] * f[0] + d[2] * f[2], d[0] * side[0] + d[2] * side[2]]; };
  for (const name of ['First Buggy', 'Homemade Buggy', 'Steam Tractor']) {
    const want = run(load(name)); assert.ok(want[0] > 3, `${name} ${want}`);
    for (const q of [1, 2, 3]) { const b = load(name), { c, t } = turn(b, q); b.rework(c.next(t)); const got = run(b); assert.ok(Math.hypot(got[0] - want[0], got[1] - want[1]) < 0.75, `${name} ${q}: ${got} against ${want}`); }
  }
});
test('four quarter turns come back to the same place, and so does an engine told which way to turn', () => {
  const b = chained(); b.place([at('emotor', 5, 3, 0, 'x', { spin: 'cw' })]); const before = b.serialize(), pivot = pivotOf(b.parts);
  for (let i = 0; i < 4; i++) { b.rework(new Carry(b, gather(b, uids(b), false), 1).next(about(pivot, 1))); if (!i) assert.equal(b.parts.at(-1)!.spin, 'ccw'); } assert.equal(b.serialize(), before);
});

/** The slow way: take the parts off, then ask about each one again. */
const slow = (b: Build, c: Carry, t: V3) => { const next = c.next(t), ids = [...next.keys()], order = [...next.values()].sort((x, y) => Number(!!x.to) - Number(!!y.to)); return b.without(ids, () => b.trial(order)); };
test('a group fits exactly where all of its parts would, by the rules for single parts', () => {
  let yes = 0, no = 0, seed = 7; const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (const { name } of EXAMPLES) for (let k = 0; k < 14; k++) {
    const b = load(name), one = b.parts[rnd(b.parts.length)]; if (one.to) continue; let who = new Set([one.uid]); for (let i = rnd(3); i > 0; i--) who = around(b, who);
    const mirror = !!rnd(2), g = gather(b, who, mirror), c = new Carry(b, g, rnd(3) ? 0 : rnd(4)), t = c.q ? about(pivotOf(g.own), c.q) : ([[0, 1, 0], [0, 0, 1], [1, 0, 0], [0, -1, 0], [0, 6, 0], [-1, 0, 0], [2, 1, 1]] as V3[])[rnd(7)];
    const fast = c.try(t).why, sure = slow(b, c, t); assert.equal(!fast, !sure, `${name}: ${one.id} and ${who.size}, q${c.q} ${t}: ${fast} / ${sure}`); if (fast) no++; else yes++;
    const before = b.serialize(); if (!fast) { b.rework(c.next(t)); const d = new Build(); d.load(b.serialize()); b.undo(); } assert.equal(b.serialize(), before);
  }
  assert.ok(yes > 40 && no > 40, `${yes} fitted, ${no} did not`);
});
test('a group is copied with its chain and settings, and a chain to the rest stretches or says no', () => {
  const b = chained(); b.edit(b.parts[0].uid, { color: 4 }); const c = new Carry(b, gather(b, uids(b), false), 0, true), r = c.try([0, 0, 4]); assert.equal(r.why, null);
  b.rework(new Map(), c.copies([0, 0, 4], false)); assert.equal(b.parts.length, 12); assert.equal(compile(b.parts).chains.filter(x => !x.why).length, 2); assert.equal(b.parts[6].color, 4); assert.equal(new Set(uids(b)).size, 12); b.undo(); assert.equal(b.parts.length, 6);
  assert.ok(c.try([0, 0, 1]).why); // on top of itself
  const d = new Build(); d.place([at('beam', -4, 3, 0, 'x', { n: 4 }), at('beam', 1, 3, 0, 'x', { n: 4 }), at('axle', -3, 3, -1, 'z', { n: 3 }), at('axle', 2, 3, -1, 'z', { n: 3 }), at('gear16', -3, 3, 1, 'z'), at('gear8', 2, 3, 1, 'z'), spec('chain', [-3, 3, 1], face('z'), { to: [5, 0, 0] })]);
  const right = uids(d, p => p.pos[0] > 0), was = d.serialize(); assert.equal(gather(d, right, false).loose.length, 1);
  assert.match(move(d, right, 0, [0, 0, 1])!, /chain .*would not reach/); assert.equal(d.serialize(), was); assert.ok(!d.canUndo || d.serialize() === was);
  assert.equal(move(d, right, 0, [2, 2, 0]), null); assert.deepEqual(d.parts.at(-1)!.to, [7, 2, 0]); assert.equal(d.parts.length, 7); d.undo(); assert.equal(d.serialize(), was);
});
test('a move that does not fit changes nothing at all', () => {
  const b = load('First Buggy'), before = b.serialize(), engine = b.parts.find(p => p.id === 'emotor')!;
  assert.ok(move(b, [engine.uid], 0, [0, -1, 0])); assert.match(move(b, uids(b), 0, [BOUNDS.x - 2, 0, 0])!, /edge of the workbench/); assert.match(move(b, uids(b), 0, [0, BOUNDS.y - 1, 0])!, /over the top/); assert.equal(b.serialize(), before);
});

test('below the bench there is room: the machine is raised, in the same step', () => {
  const b = new Build(); b.place([at('beam', 0, 0, 0, 'x', { n: 5 }), at('axle', 1, 0, -1, 'z', { n: 3 })]); const before = b.serialize(), ids = uids(b);
  const under = propose(b, { id: 'panel', n: 3, color: 0, turn: 0 }, pick(b, { o: [2, -9, 0], d: [0, 1, 0] })!); assert.equal(under.why, null); assert.equal(under.part.pos[1], -1);
  const [p] = b.place([under.part]); assert.equal(p.pos[1], 0); assert.equal(b.parts[0].pos[1], 1); assert.equal(b.raised, 1); assert.deepEqual(uids(b).slice(0, 2), ids); b.undo(); assert.equal(b.serialize(), before); assert.equal(b.raised, 0);
  b.place([at('beam', 4, -3, 0, 'y', { n: 3 })]); assert.equal(b.parts.at(-1)!.pos[1], 0); assert.equal(b.parts[0].pos[1], 3); // hangs from the end
  assert.equal(b.resize([{ uid: b.parts.at(-1)!.uid, end: -1 }], 1), null); assert.equal(b.parts.at(-1)!.n, 4); assert.equal(b.parts[0].pos[1], 4); assert.equal(Math.min(...b.parts.flatMap(q => cells(q).map(c => c[1]))), 0); b.undo(); assert.equal(b.parts[0].pos[1], 3);
  assert.match(b.blocked(at('beam', -3, 2 - BOUNDS.y, 0, 'y', { n: 15 }))!, /over the top/);
  const block = b.parts.at(-1)!.uid; assert.equal(move(b, [block], 0, [1, -2, 0]), null); assert.equal(b.parts.find(q => q.uid === block)!.pos[1], 0); assert.equal(b.parts[0].pos[1], 5);
});
test('an upright axle still ends at the bench when it can', () => {
  const b = new Build(); b.place([at('beam', 0, 2, 0, 'x', { n: 5 })]); const down = propose(b, { id: 'axle', n: 6, color: 0, turn: 0 }, { t: 1, point: [2, 1.5, 0], part: b.parts[0], cell: [2, 2, 0], normal: [0, -1, 0], rim: false }); assert.equal(down.why, null); assert.equal(Math.min(...cells(down.part).map(c => c[1])), 0);
});
test('a machine built up in the air is set down on its wheels to drive', () => {
  for (const { name } of EXAMPLES) { const b = load(name), s = standing(b.parts); assert.equal(s, liftNeeded(b.parts), name); move(b, uids(b), 0, [0, 3, 0]); assert.ok(standing(b.parts) <= s - 3 + 1e-9 && standing(b.parts) >= s - 3.25 - 1e-9, `${name}: ${standing(b.parts)} after ${s}`); }
});

test('mirror goes along with the whole machine, turned or not, and with its save', () => {
  const b = load('First Buggy'), plain = b.serialize(); assert.ok(!/mid/.test(plain)); const twins = (c: Build) => c.parts.filter(p => { const want = new Set(cells(c.mirrored(p)).map(key)); return c.parts.some(q => q.id === p.id && cells(q).every(x => want.has(key(x)))); }).length, all = twins(b); assert.ok(all > 20);
  for (const [q, t] of [[0, [0, 0, 3]], [1, [2, 0, -1]], [2, [0, 0, 1]], [1, [0, 0, 0]]] as [number, V3][]) {
    const u = turn(b, q); assert.equal(move(b, uids(b), q, [u.t[0] + t[0], 0, u.t[2] + t[2]], true), null); assert.equal(twins(b), all, `${q} ${t}`); const c = new Build(); c.load(b.serialize()); assert.deepEqual(c.mid, b.mid); assert.equal(twins(c), all);
  }
  while (b.canUndo) b.undo(); assert.equal(b.serialize(), plain); assert.deepEqual(b.mid, { axis: 2, at: 0 });
  // Every kind of part, every way round, has a mirror image that covers the reflected studs and mirrors back.
  const c = new Build(); for (const mid of [{ axis: 0, at: 2.5 }, { axis: 2, at: -3 }] as const) { c.mid = mid; for (const id of Object.keys(PARTS)) for (const r of orientations(PARTS[id])) { const p = spec(id, [3, 5, 1], r, PARTS[id].layer === 'link' ? { to: [3, 0, 2] } : {}), m = c.mirrored(p), want = cells(p).map(x => { const o: V3 = [...x]; o[mid.axis] = 2 * mid.at - o[mid.axis]; return key(o); }).sort(); assert.deepEqual(cells(m).map(key).sort(), want, id); } }
  for (const bad of ['[1,0]', '[2,0.3]', '"x"', '[2,99]', 'null']) { c.load(plain.replace(/}$/, `,"mid":${bad}}`)); assert.deepEqual(c.mid, { axis: 2, at: 0 }); }
});
test('with mirror on, the other side makes the mirrored move', () => {
  const b = load('First Buggy'), wheel = b.parts.find(p => defOf(p).wheel && p.pos[2] > 0)!, g = gather(b, [wheel.uid], true); assert.equal(g.twins.length, 1); const twin = g.twins[0];
  const out = new Carry(b, g, 0), t: V3 = [0, 0, 3]; const n = out.next(t); assert.equal(n.get(wheel.uid)!.pos[2], wheel.pos[2] + 3); assert.equal(n.get(twin.uid)!.pos[2], twin.pos[2] - 3);
  const half = gather(b, uids(b, p => p.pos[2] > 1), true), c = new Carry(b, half, 1), q = c.next(about(pivotOf(half.own), 1)); for (const p of half.twins) { const mate = half.own.find(o => o.id === p.id && o.pos[0] === p.pos[0] && o.pos[1] === p.pos[1] && o.pos[2] === -p.pos[2]); if (mate && p.n === 1) { const [x, y, z] = q.get(mate.uid)!.pos; assert.deepEqual(q.get(p.uid)!.pos, [x, y, -z + 0]); } }
});
test('kits still find the middle of a machine that was turned and moved', () => {
  const b = new Build(), hit = { t: 1, point: [0, -0.5, 0] as V3, part: null, cell: [0, -1, 0] as V3, normal: [0, 1, 0] as V3, rim: false }, f = proposeKit(b, { id: 'kit-frame', n: 1, color: 0, turn: 0 }, hit, true); b.place(f.parts);
  const u = turn(b, 1); assert.equal(move(b, uids(b), 1, [u.t[0] + 4, 0, u.t[2]], true), null); assert.deepEqual(b.mid, { axis: 0, at: 4 });
  const r = proposeKit(b, { id: 'kit-drive', n: 1, color: 0, turn: 0 }, pick(b, { o: [6.4, 0.2, 1], d: [-1, 0, 0] })!, true); assert.equal(r.why, null); assert.equal(r.parts.find(p => p.id === 'diff')!.pos[0], 4); b.place(r.parts);
  const w = proposeKit(b, { id: 'kit-driven', n: 1, color: 0, turn: 0 }, { t: 1, point: [6.5, 0, r.parts[0].pos[2]], part: b.parts.find(p => p.n === 11 && p.pos[0] === 6)!, cell: [6, 0, r.parts.find(p => p.id === 'diff')!.pos[2]], normal: [1, 0, 0], rim: false }, true); assert.equal(w.why, null); assert.match(w.say!, /joins/); assert.equal(w.twin.length, w.parts.length);
  const [x, y] = [w.parts, w.twin].map(l => l.find(p => p.id === 'wheelM')!.pos); assert.equal(x[0] + y[0], 8); assert.equal(x[2], y[2]);
});

test('the T-box turns both sides at the speed of its input, always together', () => {
  for (const r of orientations(PARTS.tee)) {
    const b = new Build(); b.place([spec('tee', [0, 6, 0], r)]); const m = compile(b.parts), e = new Drive(m).effect(m.shaft(b.parts[0].uid, 0)); assert.ok(Math.abs(Math.abs(e[m.shaft(b.parts[0].uid, 1)] / e[m.shaft(b.parts[0].uid, 0)]) - 1) < 1e-9); assert.equal(new Drive(m).dof, 1);
  }
  assert.equal(orientations(PARTS.tee).length, orientations(PARTS.worm).length);
  const b = new Build(); b.place([at('emotor', 0, 2, 0), at('tee', -1, 2, 0), at('axle', -1, 2, 1, 'z', { n: 2 }), at('axle', -1, 2, -2, 'z', { n: 2 })]); const m = compile(b.parts), w = b.parts.map(p => new Drive(m).effect(m.shaft(b.parts[0].uid, 0))[m.shaft(p.uid, 0)]); assert.deepEqual(m.notes, []); assert.equal(w[2], w[3]); assert.ok(Math.abs(Math.abs(w[2] / w[0]) - 1) < 1e-9);
  const p = propose(b, { id: 'tee', n: 1, color: 0, turn: 0 }, pick(b, { o: [9, 2.1, 0.1], d: [-1, 0, 0] })!); assert.equal(p.why, null); b.place([p.part]); const n = compile(b.parts); assert.equal(n.shaft(b.parts[0].uid, 0), n.shaft(b.parts.at(-1)!.uid, 0));
});
/** The First Buggy with a T-box where its differential was. */
export const teeCar = () => { const b = load('First Buggy'), d = b.parts.find(p => p.id === 'diff')!; b.parts = b.parts.map(p => (p === d ? { ...p, id: 'tee' } : p)); const c = new Build(); c.load(b.serialize()); return c; };
test('a car with a T-box drives forwards on Auto, both wheels the same way round', () => {
  const b = teeCar(), m = compile(b.parts), s = new Sim(RAPIER); assert.deepEqual(m.notes, []); s.spawn(m, [0, liftNeeded(b.parts) + 0.02, 0]); for (let i = 0; i < 240; i++) s.step({ ...idle(), drive: 1 });
  const tee = b.parts.find(p => p.id === 'tee')!, v = s.drive!.speeds(), [l, r] = b.parts.filter(p => defOf(p).wheel && p.pos[0] < 0).map(p => v[m.shaft(p.uid, 0)]), into = v[m.shaft(tee.uid, 0)]; if (process.env.SAY) console.log({ into, l, r, went: s.pose(m.main).p, turned: s.pose(m.main).q });
  assert.equal(l, r); assert.ok(Math.abs(Math.abs(l / into) - 1) < 1e-6, `${l} from ${into}`); assert.ok(s.pose(m.main).p[0] > 4 && Math.abs(s.pose(m.main).p[2]) < 0.3);
});

test('carrying 300 parts takes little time for each move of the mouse', () => {
  const b = new Build(), list: PartSpec[] = []; for (let x = -12; x <= 12; x += 2) for (let y = 0; y < 12; y++) for (const z of [-2, 1]) list.push(at(y % 3 ? 'beam' : 'emotor', x, y, z, 'x', y % 3 ? { n: 1 } : {})); b.rework(new Map(), list); assert.ok(b.parts.length >= 300);
  const c = new Carry(b, gather(b, uids(b, p => p.pos[2] > 0), false), 0), t0 = performance.now(); for (let i = 0; i < 40; i++) c.try([0, i % 5, 1 + (i % 4)]); const each = (performance.now() - t0) / 40; assert.ok(each < 25, `${each} ms`);
});
test('a tall rocket fits on the bench, and is the same after saving and loading', () => {
  const b = new Build(); b.place([at('beam', 0, 0, 0, 'y', { n: 15 })]); for (let y = 15; y + 15 <= BOUNDS.y; y += 15) { const p = at('beam', 0, y, 0, 'y', { n: 15 }); assert.equal(b.blocked(p), null, String(y)); b.place([p]); }
  assert.ok(b.parts.at(-1)!.pos[1] >= 60); const c = new Build(); c.load(b.serialize()); assert.equal(c.serialize(), b.serialize()); assert.match(b.blocked(at('beam', 0, BOUNDS.y + 1, 0, 'x'))!, /Outside/);
});
