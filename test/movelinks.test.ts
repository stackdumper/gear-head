import test from 'node:test';
import assert from 'node:assert/strict';
import type { Mid, Motion, Part, PartSpec } from '../src/build.ts';
import { Build, carried, cells, defOf, liftNeeded, moved, spec } from '../src/build.ts';
import { Drive, compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { Carry, about, around, gather, pivotOf } from '../src/group.ts';
import { isDriveshaft, isLink, spanLine } from '../src/link.ts';
import type { V3 } from '../src/math.ts';
import { cross, key, len, sub } from '../src/math.ts';
import { Sim, idle } from '../src/sim.ts';
import { RAPIER } from './util.ts';

const load = (name: string) => { const b = new Build(); b.load(EXAMPLES.find(e => e.name === name)!.json()); return b; };
const dune = () => load('Dune Buggy');
const at = (id: string, x: number, y: number, z: number, dir = 'x', o: Partial<PartSpec> = {}) => spec(id, [x, y, z], face(dir), o);
const uids = (b: Build, f: (p: Part) => boolean = () => true) => b.parts.filter(f).map(p => p.uid);
const again = (b: Build) => { const c = new Build(); c.load(b.serialize()); return c; };
const move = (b: Build, who: number[], q: number, t: V3, mirror = false): string | null => { const c = new Carry(b, gather(b, who, mirror), q), { why } = c.try(t); if (!why) b.rework(c.next(t), [], c.g.whole ? { mid: c.middle(t), up: t[1] } : {}); return why; };
/** A whole machine turned about its middle and then shifted, as far as the bench allows. */
const send = (b: Build, q: number, t: V3) => { const c = new Carry(b, gather(b, uids(b), false), q), a = about(pivotOf(b.parts), q), m: Motion = { q, t: [a[0] + t[0], t[1], a[2] + t[2]] }; assert.equal(c.try(m.t).why, null, `${q} ${t}`); b.rework(c.next(m.t), [], { mid: c.middle(m.t), up: t[1] }); return m; };
const near = (a: V3, b: V3, say: string) => assert.ok(len(sub(a, b)) < 1e-9, `${say}: ${a} against ${b}`);
const stretched = (p: PartSpec) => isLink(p) || isDriveshaft(p);
/** Everything of one corner at the front: its wheel, axle and upright, and what is on them. */
const corner = (b: Build) => uids(b, p => !p.to && p.pos[0] > 1 && p.pos[2] > 2);

test('links lie on the same side of the same holes, and hold the same way, wherever the machine goes', () => {
  for (const [q, t] of [[0, [0, 2, 0]], [0, [6, 0, 0]], [0, [-6, 0, 5]], [0, [0, 0, -5]], [1, [0, 0, 0]], [2, [3, 1, -4]], [3, [-5, 0, 2]]] as [number, V3][]) {
    const a = dune(), b = dune(), m = send(b, q, t), c = again(b), A = compile(a.parts).links, B = compile(c.parts).links; assert.equal(a.parts.filter(stretched).length, 24); assert.equal(c.parts.length, a.parts.length);
    a.parts.forEach((p, i) => { if (!stretched(p)) return; const was = spanLine(p, a.parts), now = spanLine(c.parts[i], c.parts); for (const e of [0, 1]) near(now[e], carried(was[e], m), `${p.id} ${i}, ${q} ${t}`); });
    A.forEach((l, i) => { const w = l.pin, n = B[i].pin; assert.equal(!w, !n, `${i}, ${q} ${t}`); if (w && n) assert.deepEqual(n.map(Math.abs), carried(w, { q, t: [0, 0, 0] }).map(Math.abs)); });
    b.undo(); assert.equal(b.serialize(), a.serialize());
  }
  // There and back again, and all the way round, nothing is left to remember.
  const b = dune(), was = b.serialize(); send(b, 0, [6, 0, 3]); assert.ok(b.parts.some(p => p.pin)); send(b, 0, [-6, 0, -3]); assert.equal(b.serialize(), was); for (let i = 0; i < 4; i++) { const a = about([0, 0, 0], 1), c = new Carry(b, gather(b, uids(b), false), 1); b.rework(c.next(a), [], { mid: c.middle(a) }); } assert.equal(b.serialize(), was);
});
test('every way a bar can lie survives any move and mirrors to its reflection, about any middle line', () => {
  const tos: V3[] = [[3, 0, 0], [0, 3, 0], [0, 0, 3], [2, 2, 0], [0, -2, 3], [3, 0, -1], [2, 1, -3]], mids: Mid[] = [{ axis: 2, at: 0 }, { axis: 2, at: -3 }, { axis: 0, at: 2.5 }, { axis: 0, at: 0 }];
  for (const to of tos) for (const pos of [[1, 5, 2], [-4, 5, -1], [0, 5, 0]] as V3[]) for (const mid of mids) {
    const b = new Build(); b.mid = mid; const start = b.anew(spec('link', pos, 0, { to, tune: 0 }));
    for (const q of [0, 1, 2, 3]) for (const t of [[0, 0, 0], [-3, 1, 2], [5, 0, -4]] as V3[]) {
      const p = moved(start, { q, t }), was = spanLine(start, []), now = spanLine(p, []), say = `${to} at ${pos}, ${q} ${t}`; for (const e of [0, 1]) near(now[e], carried(was[e], { q, t }), say);
      const f = b.mirrored(p), r = (c: V3) => { const o: V3 = [...c]; o[mid.axis] = 2 * mid.at - o[mid.axis]; return o; }, im = spanLine(f, []); for (const e of [0, 1]) near(im[e], r(now[e]), `mirror of ${say}, ${JSON.stringify(mid)}`); assert.deepEqual({ ...b.mirrored(f), rot: 0 }, { ...p, rot: 0 }, say);
    }
  }
});
test('the Dune Buggy drives the same after it was raised, slid and turned', () => {
  const run = (b: Build) => { const m = compile(b.parts), s = new Sim(RAPIER); assert.deepEqual(m.notes, []); s.spawn(m, [0, liftNeeded(b.parts) + 0.02, 0]); const c = () => { const w = s.bodies[m.main].worldCom(); return [w.x, w.y, w.z] as V3; }, low = Math.min(...b.parts.flatMap(p => cells(p).map(x => x[1]))); for (let i = 0; i < 150; i++) s.step(idle()); const a = c(); for (let i = 0; i < 120; i++) s.step({ ...idle(), drive: 1, steer: 0.3 }); const z = c(), f = s.forward(), d: V3 = [z[0] - a[0], 0, z[2] - a[2]], side = cross(f, [0, 1, 0]); return [d[0] * f[0] + d[2] * f[2], d[0] * side[0] + d[2] * side[2], a[1], low]; };
  // One second keeps it on the bench: further on, each start leads over different ground.
  const want = run(dune()); assert.ok(want[0] > 3, `${want}`);
  for (const [q, t] of [[0, [5, 0, 4]], [1, [2, 0, 0]], [2, [-4, 0, -3]], [3, [0, 0, 1]]] as [number, V3][]) { const b = dune(); send(b, q, t); const got = run(again(b)); if (process.env.SAY) console.log(q, t, got, want); assert.ok(Math.hypot(got[0] - want[0], got[1] - want[1]) < 0.3, `${q}: ${got} against ${want}`); assert.ok(Math.abs(got[2] - want[2]) < 0.05, `stands at ${got[2]}, not ${want[2]}`); }
});
test('one corner of the Dune Buggy can be moved, copied and removed', () => {
  const b = dune(), was = b.serialize(), who = corner(b), g = gather(b, who, false), kinds = (l: Part[]) => l.filter(p => p.to).map(p => p.id).sort().join(); assert.ok(who.length >= 4);
  assert.equal(kinds(g.loose), 'driveshaft,link,link,link,link,link,shock'); assert.equal(kinds(g.own), '');
  assert.equal(move(b, who, 0, [0, 0, 1]), null); assert.equal(b.parts.length, g.stay.length + g.own.length + g.loose.length); for (const l of g.loose) assert.equal(b.parts.find(p => p.uid === l.uid)!.to![2], l.to![2] + 1); assert.deepEqual(compile(again(b).parts).notes, []); b.undo(); assert.equal(b.serialize(), was);
  assert.match(move(b, corner(b), 0, [0, 0, 6])!, /to the rest of the machine cannot follow\. /); assert.equal(b.serialize(), was);
  const both = gather(b, corner(b), true); assert.equal(both.twins.length, both.own.length); assert.equal(both.loose.length, 14); assert.equal(move(b, corner(b), 0, [0, 0, 1], true), null); assert.equal(again(b).parts.length, b.parts.length); b.undo(); assert.equal(b.serialize(), was);
  // A copy takes along only what is fastened at both ends; together with the frame beside it that is all of them.
  const c = new Carry(b, gather(b, corner(b), false), 0, true), up: V3 = [0, 12, 0]; assert.equal(c.try(up).why, null); assert.equal(c.copies(up, false).length, who.length);
  b.remove(corner(b)); assert.ok(!b.parts.some(p => p.to && g.loose.some(l => key(l.pos) === key(p.pos) && l.id === p.id && key(l.to!) === key(p.to!)))); assert.equal(again(b).parts.length, b.parts.length); b.undo(); assert.equal(b.serialize(), was);
});
test('half the Dune Buggy is copied with all its links and drive shafts, turned and mirrored too', () => {
  const b = dune(), half = uids(b, p => !p.to && p.pos[2] > 0), g = gather(b, half, false), n = g.own.filter(stretched).length; assert.equal(n, 11); // the steering rod of this side hangs on a beam across the middle
  for (const [q, t] of [[0, [0, 11, 0]], [2, [0, 11, 0]]] as [number, V3][]) { const c = new Carry(b, g, q, true), r = c.try(t), list = c.copies(t, false); assert.equal(r.why, null); b.rework(new Map(), list); const d = again(b); assert.equal(d.parts.length, b.parts.length); assert.equal(d.parts.filter(stretched).length, 24 + n);
    g.own.forEach((p, i) => { if (!stretched(p)) return; const x = spanLine(p, b.parts), y = spanLine(list[i], d.parts); for (const e of [0, 1]) near(y[e], carried(x[e], { q, t }), p.id); }); b.undo(); }
});
test('moving part of a machine judges links and drive shafts by the rules for single parts', () => {
  let yes = 0, no = 0, seed = 11; const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (let k = 0; k < 160; k++) {
    const b = dune(); if (k % 2) send(b, rnd(4), [rnd(3) - 1, 0, rnd(3) - 1]); const one = b.parts[rnd(b.parts.length)]; if (one.to) continue; let who = new Set([one.uid]); for (let i = rnd(3); i > 0; i--) who = around(b, who);
    const g = gather(b, who, !!rnd(2)), c = new Carry(b, g, 0), t = ([[0, 1, 0], [0, 0, 1], [1, 0, 0], [0, -1, 0], [0, 6, 0], [-1, 0, 0], [0, 0, -1]] as V3[])[rnd(7)]; if (g.whole) continue;
    const fast = c.try(t).why, next = c.next(t), order = [...next.values()].sort((x, y) => Number(!!x.to) - Number(!!y.to)), sure = b.without([...next.keys()], () => b.trial(order)); assert.equal(!fast, !sure, `${one.id} at ${one.pos} and ${who.size}, ${t}: ${fast} / ${sure}`); if (fast) no++; else { yes++; b.rework(next); again(b); }
  }
  assert.ok(yes > 15 && no > 15, `${yes} fitted, ${no} did not`);
});
test('a T-box drives both wheels through a drive shaft on each side, also after a move', () => {
  const b = dune(); b.parts = b.parts.map(p => (p.id === 'diff' ? { ...p, id: 'tee' } : p)); const start = again(b); assert.equal(start.parts.filter(p => p.id === 'tee').length, 2);
  for (const q of [0, 1]) {
    const c = again(start); if (q) send(c, q, [1, 0, 1]); const m = compile(c.parts), s = new Sim(RAPIER); assert.deepEqual(m.notes, []); s.spawn(m, [0, liftNeeded(c.parts) + 0.02, 0]); for (let i = 0; i < 240; i++) s.step({ ...idle(), drive: 1 });
    const v = s.drive!.speeds(), w = c.parts.filter(p => defOf(p).wheel).map(p => v[m.shaft(p.uid, 0)]), into = v[m.shaft(c.parts.find(p => p.id === 'tee')!.uid, 0)]; assert.equal(w.length, 4); assert.equal(new Drive(m).dof, 1); assert.ok(Math.abs(into) > 0.5); for (const x of w) assert.ok(Math.abs(Math.abs(x / into) - 1) < 1e-6, `${w} from ${into}`);
    const a = s.pose(m.main).p; assert.ok(Math.hypot(a[0], a[2]) > 3, `${a}`);
  }
});
test('saves from before load as they are, and a bad pin is refused', () => {
  const b = dune(), old = b.serialize(); assert.ok(!/"mid"/.test(old)); assert.ok(b.parts.every(p => p.pin === undefined)); send(b, 1, [3, 0, 0]); const now = b.serialize(), c = again(b); assert.equal(c.serialize(), now); assert.deepEqual(c.mid, b.mid);
  const d = JSON.parse(now), i = d.parts.findIndex((r: unknown[]) => r[0] === 'link' && r.length === 14); assert.ok(i >= 0); for (const bad of [0, -5, 5, 1.5, 'x', null]) { d.parts[i][13] = bad; assert.throws(() => new Build().load(JSON.stringify(d)), /Not a Gearhead machine/, `${bad}`); }
});
