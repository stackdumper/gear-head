import test from 'node:test';
import assert from 'node:assert/strict';
import type { Part, PartSpec } from '../src/build.ts';
import { Build, after, carried, cells, defOf, dirOf, moved, quarter, reflected, spec, undone } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { Carry, about, gather, pivotOf } from '../src/group.ts';
import { spanLine } from '../src/link.ts';
import type { V3 } from '../src/math.ts';
import { ROTS, eq, key, len, mul, sub } from '../src/math.ts';
import { PARTS, orientations, signature } from '../src/parts.ts';
import type { Hit, Tool } from '../src/placement.ts';
import { propose } from '../src/placement.ts';
import type { Turn } from '../src/turning.ts';
import { looksSame, pinFor, quarterTurns, sides, stand, turned, turnOnce } from '../src/turning.ts';

const FLOOR: Hit = { t: 1, point: [0, -0.5, 0], part: null, cell: [0, -1, 0], normal: [0, 1, 0], rim: false }, WAYS: Turn[] = ['spin', 'tip', 'roll'], YAWS = [0.72, 2.3, -2.4, -0.8];
const load = (name: string) => { const b = new Build(); b.load(EXAMPLES.find(e => e.name === name)!.json()); return b; };
const at = (id: string, x: number, y: number, z: number, dir = 'x', o: Partial<PartSpec> = {}) => spec(id, [x, y, z], face(dir), o);
/** The part in hand after a press, the way the bench does it. */
const press = (b: Build, tool: Tool, hit: Hit, turn: Turn, yaw: number, back = false) => { const now = propose(b, tool, hit).part, r = turnOnce(now, pinFor(turn, yaw, back), rot => propose(b, { ...tool, rot }, hit).part); return 'why' in r ? r : { ...tool, rot: r.rot }; };
const tool = (id: string, n = PARTS[id].stretch ? 4 : 1): Tool => ({ id, n, color: 0, turn: 0 });

test('each key turns things the way it looks from the camera, and Shift turns them back', () => {
  for (const yaw of YAWS) {
    const { near, right } = sides(yaw), to = (t: Turn, v: V3, back = false) => carried(v, { q: quarterTurns(pinFor(t, yaw, back)), t: [0, 0, 0] }), up: V3 = [0, 1, 0]; assert.ok(near[0] * Math.cos(yaw) + near[2] * Math.sin(yaw) > 0.7);
    assert.deepEqual(to('tip', up), near); assert.deepEqual(to('roll', up), right); assert.deepEqual(to('spin', near), right); assert.deepEqual(to('spin', up), up); assert.deepEqual(to('tip', right), right); assert.deepEqual(to('roll', near), near);
    for (const t of WAYS) for (const v of [up, near, right]) assert.deepEqual(to(t, to(t, v), true), v);
  }
});
test('no press is dead: it changes what you see, or it says why it cannot; and one press back always undoes one press', () => {
  const b = new Build(); let turnsMade = 0;
  for (const id of Object.keys(PARTS)) { if (PARTS[id].layer === 'link') continue; for (const yaw of YAWS) { const start = propose(b, tool(id), FLOOR).part; let t: Tool = { ...tool(id), rot: start.rot };
    for (let i = 0; i < 12; i++) for (const turn of WAYS) for (const back of [false, true]) {
      const was = propose(b, t, FLOOR).part, next = press(b, t, FLOOR, turn, yaw, back); if ('why' in next) { assert.ok(next.why.length > 10, id); continue; }
      const now = propose(b, next, FLOOR).part; assert.ok(!looksSame(was, now), `${id} ${turn}`); assert.notEqual(stand(PARTS[id], now.rot), null, id); const home = press(b, next, FLOOR, turn, yaw, !back); assert.ok(!('why' in home), id); assert.ok(looksSame(propose(b, home as Tool, FLOOR).part, was), `${id} ${turn} there and back`); turnsMade++; if ((i + turnsMade) % 3 === 0) t = next;
    } } }
  assert.ok(turnsMade > 500);
  for (const id of ['seat', 'lamp']) { const r = press(b, tool(id), FLOOR, 'tip', 0.72); assert.match((r as { why: string }).why, /only stands upright\. R spins it round/); assert.ok(!('why' in press(b, tool(id), FLOOR, 'spin', 0.72))); }
});
test('any way round is at most a few presses from any other', () => {
  const out: string[] = []; for (const id of ['v8', 'hinge', 'corner', 'petrol', 'emotor', 'wedge']) {
    const def = PARTS[id]; if (!def || def.layer !== 'solid') continue; const list = orientations(def), cls = (r: number) => list.find(q => signature(def, q) === signature(def, r)) ?? stand(def, r); let worst = 0, sum = 0, n = 0;
    for (const from of list) { const seen = new Map<number, number>([[from, 0]]), line = [from]; while (line.length) { const r = line.shift()!; for (const t of WAYS) for (const back of [false, true]) { const q = stand(def, turned(r, quarterTurns(pinFor(t, 0.72, back)))), c = q === null ? null : cls(q); if (c !== null && !seen.has(c)) { seen.set(c, seen.get(r)! + 1); line.push(c); } } } assert.equal(seen.size, list.length, id); for (const [r, k] of seen) if (r !== from) { worst = Math.max(worst, k); sum += k; n++; } }
    out.push(`${id}: ${list.length} ways, before at most ${list.length - 1} and ${(list.length / 2).toFixed(1)} on average, now at most ${worst} and ${(sum / n).toFixed(2)}`); assert.ok(worst <= 3, out.at(-1));
  }
  if (process.env.SAY) console.log(out.join('\n'));
});
test('motions join, go back and mirror as they should', () => {
  for (let a = 0; a < 24; a++) { assert.equal(after(a, undone(a)), 0); for (let c = 0; c < 24; c += 5) assert.deepEqual(carried(carried([1, 2, 3], { q: a, t: [0, 0, 0] }), { q: c, t: [0, 0, 0] }), carried([1, 2, 3], { q: after(a, c), t: [0, 0, 0] }));
    for (const m of [0, 2] as const) { const f = (v: V3) => v.map((x, i) => (i === m ? -x + 0 : x)) as V3; assert.deepEqual(carried(f([1, 2, 3]), { q: reflected(a, m), t: [0, 0, 0] }), f(carried([1, 2, 3], { q: a, t: [0, 0, 0] }))); } }
  assert.deepEqual([0, 1, 2, 3].map(q => quarter(q)[0]), [[1, 0, 0], [0, 0, -1], [-1, 0, 0], [0, 0, 1]]);
  // Links keep the side they lie on when they are tipped over, too.
  for (const to of [[3, 0, 0], [0, 3, 0], [0, 0, 3], [2, 2, 0], [0, -2, 3], [3, 0, -1], [2, 1, -3]] as V3[]) for (const pos of [[1, 5, 2], [-4, 5, -1]] as V3[]) for (let q = 0; q < 24; q++) { const p = spec('link', pos, 0, { to, tune: 0 }), m = { q, t: [1, 9, -2] as V3 }, was = spanLine(p, []), now = spanLine(moved(p, m), []); for (const e of [0, 1]) assert.ok(len(sub(now[e], carried(was[e], m))) < 1e-9, `${to} ${q}`); }
});
test('a part on the bench turns where it is, with its twin and what hangs on it, or says why it cannot', () => {
  const b = new Build(); b.place([at('beam', 0, 5, 5, 'x', { n: 4 }), at('beam', 0, 5, -5, 'x', { n: 4 })]); const before = b.serialize(), turn = (uid: number, cell: V3, pin: V3) => { const p = b.parts.find(q => q.uid === uid)!, r = turnOnce(p, pin, (rot, q) => ({ ...moved(p, { q, t: about(cell, q) }), rot })); assert.ok(!('why' in r)); const c = new Carry(b, gather(b, [uid], true), r.q), t = about(cell, r.q), { why } = c.try(t); if (!why) b.rework(c.next(t), [], { tag: 'a' }); return why; };
  const [p, twin] = b.parts, cell: V3 = [1, 5, 5]; assert.equal(turn(p.uid, cell, [0, 1, 0]), null); const now = b.parts[0], other = b.parts[1]; assert.ok(cells(now).some(c => eq(c, cell))); assert.equal(Math.abs(dirOf(now)[2]), 1);
  assert.deepEqual(cells(other).map(key).sort(), cells(b.mirrored(now)).map(key).sort()); assert.equal(other.uid, twin.uid); assert.equal(turn(p.uid, cell, [0, -1, 0]), null); assert.equal(b.serialize(), before); assert.ok(b.canUndo); // only the placing is left to undo
  b.undo(); assert.equal(b.parts.length, 0);
  const d = load('First Buggy'), wheel = d.parts.find(q => defOf(q).wheel)!, was = d.serialize(), c = new Carry(d, gather(d, [wheel.uid], false), quarterTurns([0, 1, 0])); assert.ok(c.try(about(wheel.pos, c.q)).why); assert.equal(d.serialize(), was);
});
test('a group tips over as one and comes back, but nobody has to drive lying down', () => {
  const b = new Build(); b.place([at('beam', -2, 6, 0, 'x', { n: 5 }), at('axle', 0, 6, -1, 'z', { n: 3 }), at('gear16', 0, 6, 1, 'z'), at('emotor', 0, 6, -2, '-z', { spin: 'cw' })]); const was = b.serialize(), ids = b.parts.map(p => p.uid), notes = compile(b.parts).notes.length;
  for (const pin of [[1, 0, 0], [0, 0, 1], [0, 0, -1]] as V3[]) { const go = (p: V3, at: V3) => { const c = new Carry(b, gather(b, ids, false), quarterTurns(p), false), t = about(at, c.q); b.rework(c.next(t), [], { tag: 'x' }); return c; }, a = pin.findIndex(v => v) as 0 | 2, mid = pivotOf(b.parts, a); go(pin, mid); assert.equal(compile(b.parts).notes.length, notes); const c = new Build(); c.load(b.serialize()); assert.equal(c.parts.length, 4); go(mul(pin, -1), mid); assert.deepEqual(b.parts.map(p => [p.id, cells(p).map(key).sort(), p.spin]), JSON.parse(was).parts.map((r: unknown[]) => { const p = new Build(); p.load(JSON.stringify({ v: 1, parts: [r] })); return [p.parts[0].id, cells(p.parts[0]).map(key).sort(), p.parts[0].spin]; })); }
  const car = load('First Buggy'), all = car.parts.map((p: Part) => p.uid), c = new Carry(car, gather(car, all, true), quarterTurns([0, 0, 1])); assert.match(c.try([0, 0, 0]).why!, /only stands upright/);
  const flat = new Carry(b, gather(b, ids, true), quarterTurns([1, 0, 0])); assert.match(flat.try([0, 0, 0]).why!, /middle line would lie flat/); assert.equal(new Carry(b, gather(b, ids, true), quarterTurns([0, 0, 1])).fixed, null);
  assert.equal(ROTS.length, 24);
});
