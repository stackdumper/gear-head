import test from 'node:test';
import assert from 'node:assert/strict';
import type { PartSpec } from '../src/build.ts';
import { Build, meshes, spec } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { face } from '../src/examples.ts';
import { besideOffsets, pick, propose } from '../src/placement.ts';
import { join, notTouching } from '../src/join.ts';
import { norm, sub } from '../src/math.ts';
import type { V3 } from '../src/math.ts';

const Zs = face('z'), SIZES = [8, 16, 24, 32, 40, 48];
/** A beam with an axle and a gear on it, and a second axle some holes along that ends inside the beam. */
const bench = (gear: number, holes: number, y = 5) => { const b = new Build(); b.place([spec('beam', [-7, y, 0], face('x'), { n: 15 }), spec('axle', [0, y, -1], Zs, { n: 3 }), spec(`gear${gear}`, [0, y, 1], Zs), spec('axle', [holes, y, -1], Zs, { n: 2 })]); assert.equal(b.parts.length, 4); return b; };
const hover = (b: Build, id: string, to: V3, from: V3 = [to[0], to[1], 20], carried = false) => { const ray = { o: from, d: norm(sub(to, from)) }, h = pick(b, ray); return join(b, id, h, ray, h && propose(b, { id, n: 1, color: 0, turn: 0 }, h), carried)!; };

test('an 8T beside a 16T one hole along: the gear a click offers does join on the ring', () => {
  const b = bench(16, 1), r = hover(b, 'gear8', [1.2, 5, 0.5]); assert.match(r.why!, /never join directly, only with a chain/); assert.match(r.why!, /8Ts for both/); assert.equal(r.take, 'gear16');
  assert.deepEqual(r.rings[0].pos, [2, 5, 1]); const next = hover(b, r.take!, r.rings[0].pos); assert.equal(next.why, null); assert.match(next.say!, /Joins the 16T/);
  b.place([next.part]); assert.equal(compile(b.parts).constraints.length, 1);
  assert.equal(hover(b, 'gear16', [2, 5, 1.5]).say, null); // still pointing at it: nothing that sounds as if it did not work
  assert.equal(hover(bench(16, 1), 'gear8', [1.2, 5, 0.5], undefined, true).take, null); // a gear being moved is not swapped for another
});
test('rings show where a gear joins, and pointing at one puts it there', () => {
  const b = bench(16, 1), r = hover(b, 'gear16', [1, 5, 0.5]); assert.ok(r.rings.some(p => String(p.pos) === '-2,5,1'));
  for (const p of r.rings) { const at = hover(b, 'gear16', p.pos); assert.equal(at.why, null); assert.deepEqual(at.part.pos, p.pos); assert.ok(meshes(at.part, b.parts[2])); assert.match(at.say!, /^Joins the 16T gear$/); }
});
test('gears that do not quite reach say so, before and after', () => {
  const b = bench(16, 2), r = hover(b, 'gear8', [2, 5, 0.5]); assert.equal(r.why, null); assert.match(r.say!, /A 16T would join it here/);
  b.place([r.part]); assert.match(notTouching(b, b.parts[4])!, /16T/); assert.equal(notTouching(bench(16, 2), b.parts[0]), null);
  const c = bench(24, 4); assert.match(hover(c, 'gear24', [4, 5, 0.5]).say!, /Too far.*ring.*chain/);
});
test('16T gears beside other sizes ask for a chain, whichever of the two is in hand', () => {
  for (const [have, hold] of [[16, 8], [16, 24], [16, 40], [8, 16], [24, 16], [40, 16]]) { const holes = Math.ceil((have + hold) / 16), b = bench(have, holes), r = hover(b, `gear${hold}`, [holes, 5, 0.5]); assert.equal(r.why, null); assert.match(r.say!, /only with a chain/, `${have} ${hold}`); b.place([r.part]); assert.match(notTouching(b, b.parts.at(-1)!)!, /need a chain/); }
  const b = bench(24, 4); b.place([spec('gear24', [4, 5, 1], Zs)]); assert.doesNotMatch(notTouching(b, b.parts.at(-1)!)!, /chain/);
});
test('every suggestion is true, for every pair and distance', () => {
  let asked = 0;
  for (const have of SIZES) for (const hold of SIZES) for (let holes = 1; holes < 7; holes++) {
    const b = new Build(); b.place([spec('beam', [-7, 5, 0], face('x'), { n: 15 }), spec(`gear${have}`, [0, 5, 1], Zs)]);
    const before = b.serialize(), g = b.parts[1], id = `gear${hold}`, r = hover(b, id, [holes, 5, 0.5]), text = `${have} ${hold} ${holes}: ${r.why ?? r.say}`, words = r.why ?? r.say ?? ''; assert.equal(b.serialize(), before);
    const joins = (p: PartSpec) => !b.blocked(p) && meshes(p, g);
    for (const p of r.rings) assert.ok(joins(p), text);
    if (joins(r.part)) { assert.match(words, /^Joins/, text); assert.equal(r.why, null); continue; }
    if (!words) continue; asked++;
    assert.match(words, /ring|here|both|change|room/, text);
    if (/never/.test(words)) assert.equal(besideOffsets((have + hold) / 16, 2).length, 0, text); else assert.ok(besideOffsets((have + hold) / 16, 2).length, text);
    const here = /(\d+)T(?: here|, which fits here| would join it here)/.exec(words); if (here) assert.ok(joins(spec(`gear${here[1]}`, r.part.pos, Zs)), text);
    if (r.take) assert.ok(r.why && r.rings.every(p => p.id === r.take) && r.rings.length, text);
    if (/8Ts for both|16Ts for both|24Ts for both|40Ts for both/.test(words)) assert.ok(meshes(spec(id, g.pos, Zs), r.part), text);
    const to = /change the \d+T to an? (\d+)T/.exec(words); if (to) assert.ok(meshes(spec(`gear${to[1]}`, g.pos, Zs), r.part), text);
  }
  assert.ok(asked > 25);
});
test('other parts in the hand are left alone', () => { for (const id of ['bevel16', 'screw', 'wheelS', 'sprocket16']) { const r = hover(bench(16, 1), id, [4, 5, 0.5]); assert.equal(r.say, null); assert.equal(r.rings.length, 0); } });
