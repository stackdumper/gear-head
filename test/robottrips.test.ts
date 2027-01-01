import assert from 'node:assert/strict';
import test from 'node:test';
import { DECK_HALF, SEA, at, sample, setWorld } from '../src/land.ts';
import { placesIn } from '../src/places.ts';
import { KINDS, KIND_NAMES, LEVELS, SHY, fromHome, levelAt } from '../src/robotplan.ts';
import type { Crew, Spot } from '../src/robottrips.ts';
import { CELL, PIECE, crewOf, crewsNear, laid, pieces, spotAt, tripOf } from '../src/robottrips.ts';
import { HALF, ROUND, apart, onto, short } from '../src/round.ts';

const WORLDS = [1, 2, 42], all = (f: (w: number) => void) => { for (const w of WORLDS) { setWorld(w); f(w); } setWorld(1); };
/** Everything there is to know about a crew and its round. */
const looks = (c: Crew) => { const t = tripOf(c); return [c.id, c.x, c.z, c.level, c.errand, c.from, c.plans, t && [...t.x, ...t.z, ...t.t, ...t.h].map(v => Math.round(v * 100))]; };

test('the further from home, the tougher they are, and there is somebody for every distance', () => {
  let was = 0; for (let d = 0; d < 6000; d += 50) { const l = levelAt(d * 0.6, d * 0.8); assert.ok(l >= was && l <= was + 1); was = l; } assert.equal(was, LEVELS.length); assert.equal(levelAt(500, 0), 1); assert.equal(levelAt(ROUND - 500, 0), 1, 'and the same coming home the other way');
  for (let i = 1; i < LEVELS.length; i++) { const a = LEVELS[i - 1], b = LEVELS[i]; assert.ok(b.holds > a.holds && b.wears > a.wears && b.aims < a.aims && b.calm < a.calm); } for (let l = 1; l <= LEVELS.length; l++) assert.ok(KIND_NAMES.filter(k => KINDS[k].levels[0] <= l && KINDS[k].levels[1] >= l).length > 3 || l < 2, `level ${l}`);
});
test('who is about follows from the world number alone: all kinds, in crews as large as they should be', () => {
  const seen = new Set<string>(); all(w => {
    const list = crewsNear(0, 0, 5000); assert.ok(list.length > 130, `world ${w}: ${list.length}`); for (const c of list) { assert.equal(c.level, levelAt(c.x, c.z)); assert.ok(fromHome(c.x, c.z) > SHY + 80); const many = c.codes?.length ?? c.plans.length; assert.ok(many >= 1 && many <= 4); for (const p of c.plans) { seen.add(p.kind); assert.equal(p.level, c.level); assert.ok(p.level >= KINDS[p.kind].levels[0], p.name); } }
    const near = crewsNear(0, 0, 1100); assert.ok(near.length >= 3, `world ${w}: ${near.length} near home`); });
  // Four crews in five are the inventor's, so one has to look further for the rarest of the others.
  for (let w = 3; w < 12; w++) { setWorld(w); for (const c of crewsNear(0, 0, 2000)) for (const p of c.plans) seen.add(p.kind); } setWorld(1);
  assert.deepEqual([...seen].sort(), [...KIND_NAMES].sort());
});
test('rounds are fixed by the world number: the same again after another world, and in whatever order they are laid', () => {
  setWorld(7); const list = crewsNear(900, 400, 1300), a = list.map(looks); assert.ok(a.length > 7); setWorld(8); crewsNear(0, 0, 1000).forEach(looks); setWorld(7); assert.deepEqual([...crewsNear(900, 400, 1300)].reverse().map(looks).reverse(), a); setWorld(1);
});
test('rounds keep clear of water, steep places, home and places worth going to, and close upon themselves', () => {
  let many = 0, none = 0; all(w => { for (const c of crewsNear(300, -200, 2300)) {
    const t = tripOf(c); if (!t) { none++; continue; } many++; const m = t.x.length, name = `world ${w}, crew ${c.id}`; assert.ok(t.time > 20 && t.long > 300, name); assert.ok(t.stops.length >= 2, name); let wet = 0;
    for (let k = 0; k < m; k++) { const x: number = t.x[k], z: number = t.z[k], b = (k + 1) % m; assert.ok(fromHome(x, z) > SHY, `${name} comes ${fromHome(x, z)} near home`); assert.ok(Math.hypot(t.x[b] - x, t.z[b] - z) < 45, `${name} has a gap at ${x}, ${z}`); assert.ok(t.t[k + 1] > t.t[k]); const h = sample(x, z, 5, false); if (h < SEA + 0.5 && at.span > DECK_HALF + 3) wet++; } assert.equal(wet, 0, `${name}: ${wet} points in the water`);
    for (const p of placesIn(c.x - 1500, c.z - 1500, c.x + 1500, c.z + 1500)) { let n = 0; for (let k = 0; k < m; k++) if (t.way[k] !== 2 && Math.hypot(t.x[k] - p.x, t.z[k] - p.z) < p.r) n++; assert.ok(n < 2, `${name} runs through ${p.name}`); } } });
  assert.ok(many > 80, `${many}`); assert.ok(none < many * 0.3, `${none} without a round, ${many} with one`);
});
test('where somebody is on its round never jumps, and who comes behind comes the same way', () => {
  setWorld(1); let n = 0; for (const c of crewsNear(0, 0, 1800)) { const t = tripOf(c); if (!t) continue; n++; let was = { ...spotAt(t, 0) }, tail = { ...spotAt(t, 0, undefined, 20) }; for (let s = 0.25; s < t.time + 20; s += 0.25) { const p: Spot = { ...spotAt(t, s) }, q: Spot = { ...spotAt(t, s, undefined, 20) }; for (const [a, b] of [[was, p], [tail, q]]) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 45 * 0.25 + 1, `${c.id} at ${s}`); assert.ok(Math.hypot(p.x - q.x, p.z - q.z) < 21); was = p; tail = q; } const end = spotAt(t, t.time + 3); assert.ok(Math.hypot(end.x - spotAt(t, 3).x, end.z - spotAt(t, 3).z) < 0.1); } assert.ok(n > 10);
});
test('over the far side of the world there are the same crews on the same rounds, seen from either side', () => {
  const n = ROUND / CELL; for (const w of [1, 42]) { setWorld(w); let over = 0; for (const [x, z] of [[HALF, 3000], [-9000, HALF], [HALF, -HALF]]) {
    const here = crewsNear(x - 40, z - 40, 1500), there = crewsNear(onto(x + 40), onto(z + 40), 1500), ids = new Set(there.map(c => c.id)), both = here.filter(c => ids.has(c.id)); assert.ok(both.length > 9, `${both.length}`); assert.ok(here.length - both.length < 7); assert.equal(new Set(here.map(c => c.id)).size, here.length, 'nobody twice');
    for (const c of here) { assert.ok(Math.abs(c.x) <= HALF && Math.abs(c.z) <= HALF); const t = tripOf(c); if (!t) continue; const m = t.x.length; let crosses = false; for (let k = 0; k < m; k++) { const b = (k + 1) % m; assert.ok(Math.hypot(t.x[b] - t.x[k], t.z[b] - t.z[k]) < 45, 'no gap at the line'); if (Math.abs(t.x[k]) > HALF || Math.abs(t.z[k]) > HALF) crosses = true; assert.ok(apart(t.x[k], t.z[k], c.x, c.z) < 2200); } if (crosses) over++; } }
    assert.ok(over > 2, `world ${w}: ${over} rounds lead over the line`);
    for (const [i, j] of [[n / 2, 4], [-n / 2, 4], [n / 2 + 3, -n / 2 - 1]]) assert.equal(crewOf(i, j), crewOf(i - n, j + n)); }
  setWorld(1); assert.equal(short(HALF + 5), -HALF + 5);
});
test('no piece of laying a round takes more than its share of work', () => {
  pieces.most = 0; let n = 0; all(() => { for (const c of crewsNear(-700, 900, 1600)) { const g = laid(c); for (let r = g.next(); !r.done; r = g.next()) n++; } }); assert.ok(n > 2000, `${n} pieces`); assert.ok(pieces.most > PIECE && pieces.most < PIECE * 2, `${pieces.most} at once, where ${PIECE} is meant`);
});
