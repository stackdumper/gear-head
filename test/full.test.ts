import test from 'node:test';
import assert from 'node:assert/strict';
import type { PartSpec } from '../src/build.ts';
import { Build, liftNeeded, spec } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { face } from '../src/examples.ts';
import { PARTS, PART_LIST } from '../src/parts.ts';
import { pull } from '../src/power.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { Strain, WARN } from '../src/strain.ts';
import { RAPIER, car, geared } from './util.ts';

const x = face('x'), y = face('y'), z = face('z'), engines = PART_LIST.filter(p => p.engine).map(p => p.id);
/** A heavy wagon: the engine lies across it and turns the back axle through a gear right at its end and a 24T, or a bigger one. */
function wagon(engine: string, small = 8, big = 24): Build {
  const b = new Build(), long = Math.max(...PARTS[engine].cells.map(c => c[0])) + 1, at = long - 2, up = (small + big) / 16, put = (...l: PartSpec[]) => { for (const p of l) { assert.equal(b.blocked(p), null, `${engine}: ${p.id} at ${p.pos}: ${b.blocked(p)}`); b.place([p]); } };
  const B = at - 1, A = Math.min(-2, B - 4), side = B - A;
  put(spec('beam', [-6, 2, A], x, { n: 15 }), spec('beam', [-6, 2, B], x, { n: 15 }), spec('beam', [6, 3, A], z, { n: side + 1 }), spec('beam', [-6, 3, A], z, { n: side + 1 }));
  for (const X of [0, 7]) put(spec('axle', [X, 2, A - 4], z, { n: side + 9 }), ...[A - 4, A - 3, B + 3, B + 4].map(Z => spec('wheelL', [X, 2, Z], z)));
  for (const Z of new Set([B, -2])) if (up > 1) put(...(engine === 'twinmotor' ? [-1, 0, 1] : [0]).map(X => spec('beam', [X, 3, Z], y, { n: up - 1 }))); // the widest one pulls hard enough to want its whole foot held
  put(spec(`gear${big}`, [0, 2, at], z), spec(engine, [0, 2 + up, -2], z), spec(`gear${small}`, [0, 2 + up, at], z));
  put(...[-3, -2, 2, 3, 7, 8].flatMap(X => [spec('ballast', [X, 3, A], x), spec('ballast', [X, 3, B], x)]));
  if (PARTS[engine].engine!.packs) put(...[-5, 4].flatMap(X => [spec('battery', [X, 3, A], x), spec('battery', [X, 3, B], x)]));
  return b;
}
function flatOut(b: Build, sec = 14, v = 0) {
  const sim = new Sim(RAPIER); sim.world.createCollider(RAPIER.ColliderDesc.cuboid(6000, 1, 6000).setTranslation(0, 299, 0).setCollisionGroups((1 << 16) | 0xffff)); sim.world.step(); sim.spawn(compile(b.parts), [0, 300 + liftNeeded(b.parts) + 0.02, 0]); if (v) for (const q of sim.bodies) q.setLinvel({ x: v, y: 0, z: 0 }, true);
  const s = new Strain(sim, b.parts), peak: Record<string, number> = {}, broke: string[] = []; let share = 0, why = ''; for (let k = 0; k < sec / H; k++) { sim.step({ ...idle(), drive: v || k * H > 1 ? 1 : 0 }); const r = s.after(); if (r) { broke.push(r.what); why ||= r.why; } for (const q of s.bonds) peak[q.kind] = Math.max(peak[q.kind] ?? 0, q.load); for (const e of sim.engines) { let most = 0; for (let w = 0; w < 80; w++) most = Math.max(most, pull(e, w)); share = Math.max(share, e.give / most); } }
  sim.free(); return { peak, broke, share, why };
}
test('a gear right at the engine holds the full pull of that engine, whichever engine and size', () => {
  for (const id of engines) for (const [a, c] of id === 'twinmotor' ? [[24, 24], [24, 40], [40, 24]] : id === 'v12' ? [[8, 24], [16, 16], [24, 24]] : [[8, 24]]) {
    const runs = [0, 15, (100 * a) / c].map(v => flatOut(wagon(id, a, c), 7, v)), say = `${id} on ${a}T: ${JSON.stringify(runs)}`; assert.ok(Math.max(...runs.map(r => r.share)) > 0.93, say); // it did pull with all it has
    for (const r of runs) { assert.deepEqual(r.broke, [], say); assert.ok(r.peak.teeth < WARN, say); }
  }
});
test('the car with two V12s holds at every speed: as built, and geared down by a chain with big enough gears', () => {
  const both = car(true); both.place([spec('axle', [-1, 3, 0], x), spec('driveshaft', [-1, 3, 0], 0, { to: [-2, -1, 0] })]); // both axles driven
  for (const [name, b] of [['as built', both], ['16T to 24T', geared('gear16', 'gear24')], ['16T to 40T', geared('gear16', 'gear40', 7)]] as const) for (const v of [0, 30, 60, 90]) {
    const m = compile(b.parts); assert.equal(m.bodies.length, 7, name); assert.deepEqual(m.notes, [], name); const r = flatOut(b, 11, v), say = `${name} at ${v}: ${JSON.stringify(r)}`; assert.deepEqual(r.broke, [], say); for (const k of ['teeth', 'chain', 'shaft', 'stud', 'link']) assert.ok(r.peak[k] < WARN + 0.05, say);
  }
});
test('a chain on its small 8T snaps under both engines, and says what would hold', () => { const r = flatOut(geared('gear8', 'gear16'), 8, 25); assert.equal(r.broke[0], 'The chain snapped'); assert.match(r.why, /bigger gears at both ends, or two chains/); });
