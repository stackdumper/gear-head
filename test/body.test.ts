import test from 'node:test';
import assert from 'node:assert/strict';
import { dragging, panels } from '../src/air.ts';
import { balance, massOf } from '../src/balance.ts';
import { BODY, kinOf, model } from '../src/blocks.ts';
import type { Size } from '../src/blocks.ts';
import { drawnOut, form, grown, middleOf, place, sizeOf, solidsOf, span, strike } from '../src/body.ts';
import { bevelled } from '../src/bodyview.ts';
import { same } from '../src/booklet.ts';
import type { PartSpec } from '../src/build.ts';
import { Build, cells, defOf, mirrored, moved, spec } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { face } from '../src/examples.ts';
import { buoyancy } from '../src/footing.ts';
import type { V3 } from '../src/math.ts';
import { ROTS, add, eq, key, sub } from '../src/math.ts';
import { PARTS, orientations } from '../src/parts.ts';
import type { Hit, Tool } from '../src/placement.ts';
import { carry, pick, propose } from '../src/placement.ts';
import { Sim, idle } from '../src/sim.ts';
import { Strain } from '../src/strain.ts';
import { CATS, trayOf } from '../src/ui.ts';
import { RAPIER, start } from './util.ts';

const x = face('x'), made = (...l: PartSpec[]) => { const b = new Build(); for (const p of l) { const why = b.blocked(p); assert.equal(why, null, `${p.id} at ${p.pos}: ${why}`); b.place([p]); } return b; };
const sized = (id: string, pos: V3, rot: number, [n, high, wide]: Size, more: Partial<PartSpec> = {}) => spec(id, pos, rot, { n, high, wide, ...more }), tool = (id: string, more: Partial<Tool> = {}): Tool => ({ id, n: PARTS[id].stretch!.initial, color: 0, turn: 0, ...more });
const drag = (...l: PartSpec[]) => dragging(panels(compile(made(...l).parts)), [1, 0, 0]).k;
/** Every size of a shape that is worth a look. */
const SIZES: Size[] = [[1, 1, 1], [3, 2, 3], [5, 1, 2], [1, 4, 2], [5, 3, 4]], sizeFor = (id: string, s: Size): Size => (PARTS[id].shape!.kind === 'sheet' ? [s[0], 1, s[2]] : id === 'tube' ? [s[0], s[2], s[2]] : s);
const ALL = BODY.flatMap(d => SIZES.map(s => [d.id, sizeFor(d.id, s)] as const));

test('the body pieces have a tab of their own that the number keys reach, and the small slope is only kept for old machines', () => {
  assert.ok(CATS.some(c => c[0] === 'body')); const tray = trayOf('body').map(p => p.id); assert.deepEqual(tray, BODY.map(p => p.id)); assert.ok(tray.length <= 9);
  assert.equal(PARTS.wedge.old, true); assert.deepEqual([PARTS.wedge.mass, PARTS.wedge.cells, PARTS.wedge.stretch], [0.3, [[0, 0, 0]], undefined]);
  const old = '{"v":1,"name":"Old","parts":[["beam",0,1,0,0,5,0,"drive","auto"],["wedge",5,1,0,0,1,2,"drive","auto"]]}', b = new Build(); b.load(old); assert.equal(b.serialize(), old);
});
test('every shape is closed, weighs what it holds, and fills the studs it reaches into', () => {
  const part: Record<string, number> = { slope: 1 / 2, slopeout: 1 / 3, slopein: 2 / 3, block: 1, plate: 0.3, window: 0.3 };
  for (const [id, s] of ALL) {
    const m = model(PARTS[id].shape!.kind, s), box = s[0] * s[1] * s[2], ends = new Map<string, number>(); if (part[id]) assert.ok(Math.abs(m.volume / box - part[id]) < 1e-9, `${id} ${s}: ${m.volume / box}`); else assert.ok(m.volume > box * 0.45 && m.volume < box * 0.8, `${id} ${m.volume / box}`);
    for (const f of m.skin.faces) f.at.forEach((v, i) => { const w = f.at[(i + 1) % f.at.length], e = `${v}>${w}`; ends.set(e, (ends.get(e) ?? 0) + 1); assert.ok(Math.abs(v[0] * f.n[0] + v[1] * f.n[1] + v[2] * f.n[2] - f.d) < 1e-6, 'flat'); });
    for (const [e, n] of ends) { assert.equal(n, 1, `${id} ${e}`); assert.equal(ends.get(e.split('>').reverse().join('>')), 1, `${id} ${s} is open at ${e}`); }
    assert.ok(m.cells.length && m.has.has('0,0,0'));
    for (const edge of [0, 0.12]) { const g = bevelled(m.skin, 0.03, edge); for (const q of [g.shape, ...(edge ? [g.panes] : [])]) { const p = q.attributes.position.array as Float32Array, n = q.attributes.normal.array as Float32Array; assert.ok(p.length && p.every(Number.isFinite) && n.every(Number.isFinite), `${id} ${s}`); for (let i = 0; i < p.length; i++) assert.ok(p[i] > -0.501 && p[i] < s[i % 3] - 0.499, `${id} ${s} stays in its studs`); } }
  }
});
test('a piece goes round every way, mirrors, turns back, saves and loads as the same thing', () => {
  for (const [id, s] of ALL) for (const r of orientations(PARTS[id])) {
    const p = sized(id, [3, 6, 2], r, s, PARTS[id].tune ? { tune: 1 } : {}), m = mirrored(p), flip = (v: V3): V3 => [v[0], v[1], -v[2]];
    assert.deepEqual(cells(m).map(key).sort(), cells(p).map(c => key(flip(c))).sort(), `${id} ${s} ${r}`); assert.equal(form(mirrored(m)), form(p)); assert.ok(same(p, mirrored(m)));
    assert.ok(Math.hypot(...sub(middleOf(m), flip(middleOf(p)))) < 1e-9, `${id} ${s} ${r} slants the other way`);
    const b = new Build(); b.place([p]); const c = new Build(); c.load(b.serialize()); assert.equal(c.serialize(), b.serialize()); assert.deepEqual(sizeOf(c.parts[0]), s); assert.equal(c.parts[0].tune, b.parts[0].tune);
    const t = moved(p, { q: 1, t: [0, 0, 0] }); assert.equal(cells(t).length, cells(p).length); assert.equal(form(moved(t, { q: 3, t: [0, 0, 0] })), form(p));
  }
  for (const bad of ['["slope",0,1,0,0,3,0,"drive","auto",0,99,1]', '["slope",0,1,0,0,3,0,"drive","auto",0]', '["tube",0,1,0,0,3,0,"drive","auto",1,2]', '["plate",0,1,0,0,3,0,"drive","auto",2,2]']) assert.throws(() => new Build().load(`{"v":1,"name":"x","parts":[${bad}]}`), bad);
});
test('what it bumps into and what the mouse touches is what you see, and a neighbour goes on a free stud', () => {
  for (const [id, s] of ALL) for (const r of orientations(PARTS[id]).slice(0, 7)) {
    const p = { ...sized(id, [0, 5, 0], r, s), uid: 1 }, { lo, hi } = span(p), has = new Set(cells(p).map(key)); for (const q of solidsOf(p)) for (const v of q.points) for (let i = 0; i < 3; i++) assert.ok(v[i] > lo[i] - 0.5 + (i === 1 ? 0.5 : 0) && v[i] < hi[i] + 0.5 + (i === 1 ? 0.5 : 0));
    for (const from of [[9, 14, 7], [-9, 13, 6], [1, 20, 1], [8, -6, -9]] as V3[]) for (const c of cells(p)) { const h = strike(p, { o: from, d: sub(c, from) }); if (!h) continue; assert.ok(has.has(key(h.cell)), id); assert.ok(!has.has(key(add(h.cell, h.normal))), `${id} ${s}`); }
  }
  const s = made(sized('slope', [0, 0, 0], x, [4, 4, 1]), sized('block', [-1, 0, 0], x, [1, 5, 1])), over = pick(s, { o: [9, 3, 0], d: [-1, 0, 0] })!; assert.equal(over.part!.id, 'slope'); assert.ok(over.t > 8); assert.equal(pick(s, { o: [9, 3.7, 0], d: [-1, 0, 0] })!.part!.id, 'block', 'over the slope'); assert.equal(s.blocked(spec('beam', [3, 2, 0], x, { n: 1 })), null, 'the studs above a slope are free');
});
const beside = (b: Build, uid: number, cell: V3, normal: V3): Hit => ({ t: 1, point: cell, part: b.parts.find(p => p.uid === uid)!, cell, normal, rim: false });
test('slopes and corners carry on the slant of their neighbour, all the way round', () => {
  for (const [line, corner] of [['slope', 'slopeout'], ['curve', 'dome'], ['slope', 'slopein']]) for (const s of [[4, 3, 3], [2, 1, 2]] as Size[]) for (const r of [face('x'), face('-x'), face('z'), face('y', 'x')]) for (const side of [1, -1]) {
    const p = sized(line, [0, 6, 0], r, s), b = made(p), Z = ROTS[r][2].map(v => v * side + 0) as V3, at = cells(p).find(c => !cells(p).some(q => eq(q, add(c, Z))))!, first = propose(b, tool(corner), beside(b, b.parts[0].uid, at, Z)); assert.equal(first.why, null); b.place([first.part]);
    // Both show the same outline on the side where they meet.
    const edge = (q: PartSpec, far: number) => { const ax = [0, 1, 2].find(i => Z[i])!, out = new Set<string>(), m = model(defOf(q).shape!.kind, sizeOf(q)); for (const v of m.skin.points) { const w = place(q, v); if (Math.abs(w[ax] - far) < 1e-6) out.add(w.map((c, i) => (i === ax ? 0 : Math.round(c * 1000))).join()); } return [...out].filter(k => k).sort(); }, ax = [0, 1, 2].find(i => Z[i])!, far = at[ax] + Z[ax] * 0.5;
    assert.deepEqual(edge(first.part, far), edge(p, far), `${corner} on side ${side} of a ${line} ${s}`);
    // And a slope beside that corner lines up with it once more.
    if (corner === 'slopein') continue; const R = ROTS[first.part.rot], along = eq(R[0], ROTS[r][0]) ? R[0] : R[2], back = along.map(v => -v + 0) as V3, c = cells(first.part).find(q => !cells(first.part).some(w => eq(w, add(q, back))))!, next = propose(b, tool(line), beside(b, b.parts[1].uid, c, back)); assert.equal(next.why, null); assert.deepEqual([ROTS[next.part.rot][0], next.part.n, next.part.high], [Z, s[0], s[1]]);
  }
});
test('a piece faces a sensible way, takes the size of the side it goes on, and a drag makes it any size', () => {
  const b = made(sized('block', [0, 0, -2], x, [4, 3, 5])), uid = b.parts[0].uid, nose = propose(b, tool('slope'), beside(b, uid, [3, 1, 0], [1, 0, 0])).part; assert.deepEqual([ROTS[nose.rot][0], nose.high, nose.wide, nose.pos], [[1, 0, 0], 3, 5, [4, 0, -2]]);
  assert.deepEqual(ROTS[propose(b, tool('slope'), beside(b, uid, [0, 1, 0], [-1, 0, 0])).part.rot][0], [-1, 0, 0]); const own = propose(b, tool('slope', { n: 2, high: 1, wide: 1, sized: true }), beside(b, uid, [3, 1, 0], [1, 0, 0])).part; assert.deepEqual(sizeOf(own), [2, 1, 1]); assert.deepEqual(own.pos, [4, 1, 0]);
  for (const n of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, -1]] as V3[]) { const c: V3 = [n[0] ? 3 : 1, n[1] ? 2 : 1, n[2] * 2 + 0], p = propose(b, tool('plate'), beside(b, uid, c, n)); assert.equal(p.why, null); assert.deepEqual(ROTS[p.part.rot][1], n, 'flat against it'); }
  const floor: Hit = { t: 1, point: [0, -0.5, 0], part: null, cell: [6, -1, 4], normal: [0, 1, 0], rim: false }, p = propose(b, tool('slope'), floor).part, out = drawnOut(p, [6, 0, 4], [0, 1, 0], { o: [2, 10, 9], d: [0, -1, 0] }); assert.deepEqual([span(out).lo, span(out).hi, sizeOf(out)], [[2, 0, 4], [6, 1, 9], [5, 2, 6]]); assert.equal(out.rot, p.rot);
  const got = carry(b, { ...tool('slope'), n: out.n, high: out.high, wide: out.wide }, { like: out, cell: 0 }, floor); assert.equal(got.why, null); assert.deepEqual(sizeOf(got.part), sizeOf(out));
});
test('it grows at either end, swaps for its kin and undoes, and an axle runs through blocks and plates but not slopes', () => {
  const b = made(sized('slope', [0, 0, 0], x, [3, 2, 2])), { uid } = b.parts[0]; assert.equal(b.resize([{ uid, end: 1, dim: 2 }], 1), null); assert.deepEqual(sizeOf(b.parts[0]), [3, 2, 3]); assert.equal(b.resize([{ uid, end: -1, dim: 0 }], 1), null); assert.deepEqual(b.parts[0].pos, [-1, 0, 0]); assert.match(b.resize([{ uid, end: 1, dim: 1 }], 9)!, /most/);
  assert.equal(b.become(new Map([[uid, { ...b.parts[0], id: 'curve' }]])), null); assert.equal(b.parts[0].id, 'curve'); for (let i = 0; i < 3; i++) b.undo(); assert.deepEqual([b.parts[0].id, ...sizeOf(b.parts[0])], ['slope', 3, 2, 2]); assert.ok(kinOf('plate').includes('window')); assert.equal(typeof grown(b.parts[0], 1, -2, 1), 'string');
  const z = face('z'); for (const [id, ok] of [['block', true], ['slope', false]] as const) assert.equal(made(sized(id, [0, 0, 0], x, [3, 3, 1])).blocked(spec('axle', [0, 0, -1], z, { n: 3 })) === null, ok, id);
  const wall = made(sized('plate', [0, 0, 0], face('x', 'z'), [3, 1, 3])); assert.equal(wall.blocked(spec('axle', [1, 1, -1], z, { n: 3 })), null); assert.ok(wall.blocked(spec('axle', [-1, 1, 0], x, { n: 5 })));
});
test('the air rewards a long low nose, a blunt block and a flat beam are the same to it, and round beats steep', () => {
  const body = sized('block', [-4, 0, -1], x, [5, 2, 3]), nose = (id: string, n: number) => drag(body, sized(id, [1, 0, -1], x, [n, 2, 3])), flat = drag(body), slopes = [1, 2, 4, 8].map(n => nose('slope', n)); if (process.env.SAY) console.log({ flat, slopes, curve1: nose('curve', 1), curve2: nose('curve', 2) });
  assert.ok(Math.abs(nose('block', 2) - flat) < 1e-9); assert.ok(slopes[1] < flat * 0.6); for (let i = 1; i < 4; i++) assert.ok(slopes[i] <= slopes[i - 1]); assert.ok(nose('curve', 1) < slopes[0]);
  const small = drag(spec('beam', [-3, 0, 0], x, { n: 7 }), spec('wedge', [4, 0, 0], x)), like = drag(spec('beam', [-3, 0, 0], x, { n: 7 }), sized('slope', [4, 0, 0], x, [1, 1, 1])); assert.ok(Math.abs(small - like) < small * 0.05, `${small} ${like}`);
  // Out in the simulation the sloped one rolls on further too, by as much as the drag says.
  const speed = (...l: PartSpec[]) => { const sim = new Sim(RAPIER); sim.spawn(compile(made(body, ...l).parts), [0, 900, 0]); sim.bodies[0].setLinvel({ x: 60, y: 0, z: 0 }, true); for (let i = 0; i < 120; i++) sim.step(idle()); return sim.bodies[0].linvel().x; }; assert.ok(speed(sized('slope', [1, 0, -1], x, [4, 2, 3])) > speed(sized('block', [1, 0, -1], x, [2, 2, 3])) + 1);
});
test('weight and balance point are the same on the bench and on the road, and a hull floats', () => {
  const b = made(...['slope', 'curve', 'slopeout', 'slopein', 'dome', 'block', 'tube', 'plate'].map((id, i) => sized(id, [0, i * 3, 0], face(i % 2 ? '-z' : 'x'), sizeFor(id, [4, 2, 2]))), sized('block', [-1, 0, 0], x, [1, 8, 1]), sized('block', [-1, 8, 0], x, [1, 8, 1]), sized('block', [-1, 16, 0], x, [1, 7, 1]));
  for (const p of b.parts.slice(0, 8)) { const sim = new Sim(RAPIER), one = Build.of([p]), at = balance(one.parts).at; sim.spawn(compile(one.parts), [0, 0, 0]); const c = sim.bodies[0].localCom(); assert.ok(Math.abs(sim.bodies[0].mass() - massOf(p)) < 1e-3, p.id); assert.ok(Math.hypot(c.x - at[0], c.y - at[1], c.z - at[2]) < 0.06, `${p.id} ${[c.x, c.y, c.z]} ${at}`); }
  const hull = made(sized('block', [-5, 0, -2], x, [9, 2, 5]), sized('slope', [4, 0, -2], face('x', 'y'), [3, 2, 5]), spec('ballast', [-2, 2, 0], x)), m = compile(hull.parts); assert.equal(m.bodies.length, 1); assert.ok(buoyancy(m, balance(hull.parts).mass) > 1.5); assert.deepEqual(m.notes, []);
});
test('a car with a body drives, nothing works loose, and a hundred pieces are no trouble', () => {
  const s = start('First Buggy', b => { b.place([sized('block', [-4, 4, -2], x, [5, 1, 5]), sized('slope', [1, 4, -2], x, [3, 1, 5]), sized('slope', [-5, 4, 2], face('-x'), [2, 1, 5]), sized('block', [-4, 2, 2], x, [2, 2, 1]), sized('block', [-4, 2, -2], x, [2, 2, 1])]); }), strain = new Strain(s.sim, s.b.parts); assert.equal(s.m.bodies.filter(b => b.some(p => defOf(p).shape)).length, 1); let broke: string | null = null; s.track(); s.run(5, { drive: 1 }, () => { broke ??= strain.after()?.what ?? null; }); assert.equal(broke, null); assert.ok(s.speed() > 10);
  const wall: PartSpec[] = []; for (let i = 0; i < 100; i++) wall.push(sized(BODY[i % 6].id, [(i % 5) * 4 - 8, 1 + Math.floor(i / 25) * 2, (Math.floor(i / 5) % 5) * 4 - 9], x, [4, 2, 4])); const b = made(...wall), t = performance.now(), m = compile(b.parts), sim = new Sim(RAPIER); sim.spawn(m, [0, 5, 0]); const set = performance.now() - t, u = performance.now(); for (let i = 0; i < 240; i++) sim.step(idle()); const step = (performance.now() - u) / 240; if (process.env.SAY) console.log({ set, step }); assert.ok(step < 4, `${step} ms a step`);
});
