import test from 'node:test';
import assert from 'node:assert/strict';
import { Build, meshes } from '../src/build.ts';
import { Drive, compile } from '../src/drivetrain.ts';
import type { V3 } from '../src/math.ts';
import { add } from '../src/math.ts';
import { PARTS, toothed } from '../src/parts.ts';
import { besideOffsets, propose } from '../src/placement.ts';
import { at, made, out } from './gearbench.ts';

const near = (a: number, b: number, e = 1e-9, why = '') => assert.ok(Math.abs(a - b) <= e, `${why} ${a} should be ${b}`);
/** How fast the second gear turns for one turn of the first, or null when they do not mesh. */
const ratio = (a: number, b: number, off: V3) => { const c = new Build(); c.place([at(`gear${a}`, 0, 5, 1, 'z'), at(`gear${b}`, ...add([0, 5, 1], off), 'z')]); const m = compile(c.parts), n = m.parts.map(p => m.shaft(p.uid, 0)), e = new Drive(m).effect(n[0]); return m.constraints.length ? Math.abs(e[n[1]] / e[n[0]]) : null; };

test('the two families between them give 1, 1.25, 1.5, 1.67, 2, 3 and 5 to 1, and only where the rims meet', () => {
  for (const [a, b, off] of [[8, 24, [2, 0, 0]], [8, 40, [3, 0, 0]], [24, 40, [4, 0, 0]], [16, 32, [3, 0, 0]], [16, 48, [4, 0, 0]], [32, 48, [5, 0, 0]], [32, 48, [-3, 0, 0]], [32, 32, [4, 0, 0]], [48, 48, [6, 0, 0]], [24, 48, [4, 2, 0]], [32, 40, [4, 2, 0]]] as [number, number, V3][])
    if (off[0] < 0) assert.equal(meshes(at(`gear${a}`, 0, 5, 1, 'z') as never, at(`gear${b}`, -3, 5, 1, 'z') as never), false); else near(ratio(a, b, off)!, a / b, 1e-9, `${a} on ${b}`);
  for (const off of [[2, 1, 0], [3, 0, 0], [2, 2, 0]] as V3[]) assert.equal(ratio(8, 32, off), null);
});
test('plain gears are exactly the sizes that can be used, and nothing says that a 16T only joins itself', () => {
  assert.deepEqual(Object.keys(PARTS).filter(id => /^gear\d/.test(id)).map(id => PARTS[id].gear!.teeth), [8, 16, 24, 32, 40, 48]); for (const id of ['gear32', 'gear48']) { assert.equal(PARTS[id].gear!.r, PARTS[id].gear!.teeth / 16); assert.equal(toothed(id), PARTS[id].gear!.teeth); }
  for (const p of Object.values(PARTS)) assert.doesNotMatch(p.desc, /only with other 16|Meshes only/); assert.match(PARTS.gear16.desc, /32T and 48T/);
});
test('clicking a gear offers every place where another one meets it', () => {
  for (const [a, b] of [[16, 32], [16, 48], [32, 48], [48, 48], [24, 48], [32, 40]]) for (const point of [[a / 16, 9, 0.5], [0, 9 + a / 16, 0.5], [-a / 16, 9, 0.5]] as V3[]) {
    const c = made(at(`gear${a}`, 0, 9, 0, 'z')), g = c.parts[0], r = propose(c, { id: `gear${b}`, n: 1, color: 0, turn: 0 }, { t: 1, point, part: g, cell: g.pos, normal: [0, 0, 1], rim: true }); assert.equal(r.why, null, `${b} on ${a}: ${r.why}`); assert.ok(meshes(g, { ...r.part, uid: 99 } as never), `${b} on ${a}`); assert.ok(besideOffsets((a + b) / 16, 2).length >= 4);
  }
});
test('changing the size, a chain, the mirror and a save all know the new gears', () => {
  const b = made(at('beam', -7, 5, 0, 'x', { n: 15 }), at('gear16', -4, 5, 1, 'z'), at('axle', -4, 5, 0, 'z', { n: 2 }), at('gear16', 4, 5, 1, 'z'), at('axle', 4, 5, 0, 'z', { n: 2 })), [g, h] = b.parts.filter(p => p.id === 'gear16');
  assert.equal(b.regear([h.uid], 'gear48'), null); assert.equal(b.parts.find(p => p.uid === h.uid)!.id, 'gear48'); b.place([at('chain', ...g.pos, 'z', { to: [8, 0, 0] })]); const m = compile(b.parts), D = new Drive(m), e = D.effect(m.shaft(g.uid, 0)); assert.equal(m.chains.length, 1); near(e[m.shaft(h.uid, 0)] / e[m.shaft(g.uid, 0)], 1 / 3);
  const c = new Build(); c.load(b.serialize()); assert.equal(c.serialize(), b.serialize()); assert.equal(b.mirrored(at('gear48', 1, 5, 3, 'z')).id, 'gear48'); assert.equal(b.regear([h.uid], 'gear32'), null); near((() => { const m = compile(b.parts), e = new Drive(m).effect(m.shaft(g.uid, 0)); return e[m.shaft(h.uid, 0)] / e[m.shaft(g.uid, 0)]; })(), 1 / 2);
});
test('the big bevel turns a corner at 3, 1.5 and 1 to 1', () => {
  for (const t of [16, 32, 48]) { const g = made(at(`bevel${t}`, 0, 5, 0, 'x')).parts[0]; let found = 0;
    for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) { const q = at('bevel48', x, 5, z, 'z'); if (!meshes(g, { ...q, uid: 99 } as never)) continue; found++; const c = new Build(); c.place([at(`bevel${t}`, 0, 5, 0, 'x'), q]); const m = compile(c.parts), e = new Drive(m).effect(m.shaft(c.parts[0].uid, 0)); near(Math.abs(e[m.shaft(c.parts[1].uid, 0)] / e[m.shaft(c.parts[0].uid, 0)]), t / 48, 1e-9, `${t}`); }
    assert.ok(found >= 2, `${t} on 48: ${found} places`); }
});
test('a motor pulls three times as hard through a 48T, and nothing is won for free', () => {
  const o = out(made(at('beam', -7, 0, 0, 'x', { n: 15 }), at('beam', -7, 0, -2, 'x', { n: 15 }), at('beam', -7, 0, -1, 'z', { n: 1 }), at('beam', -4, 1, 0, 'y', { n: 5 }), at('beam', 0, 1, 0, 'y', { n: 5 }), at('emotor', -4, 5, -2, 'z', { channel: 'a' }), at('axle', -4, 5, 0, 'z', { n: 2 }), at('gear16', -4, 5, 1, 'z'), at('axle', 0, 5, 0, 'z', { n: 2 }), at('gear48', 0, 5, 1, 'z')));
  const n = o.m.parts.filter(p => p.id.startsWith('gear')).map(p => o.m.shaft(p.uid, 0)), w = () => { const s = o.sim.drive!.speeds(); return n.map(i => s[i]); }; o.run(2, { a: 1 }); const [a, b] = w(); assert.ok(Math.abs(a) > 5); near(Math.abs(b / a), 1 / 3, 1e-6); assert.equal(o.broke.length, 0); let was = o.energy(), up = 0; o.run(1, {}, () => { const e = o.energy(); up = Math.max(up, e - was); was = e; }); assert.ok(up < 0.05, `${up}`); o.sim.free();
});
