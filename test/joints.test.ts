import test from 'node:test';
import { quarterTurns, turned } from '../src/turning.ts';
import assert from 'node:assert/strict';
import type { PartSpec } from '../src/build.ts';
import { Build, liftNeeded, mirrored, spec } from '../src/build.ts';
import { Drive, compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import type { V3 } from '../src/math.ts';
import { ROTS, add, axisOf, norm, qrot, sub } from '../src/math.ts';
import { PARTS, orientations } from '../src/parts.ts';
import { pick, propose } from '../src/placement.ts';
import { proposeShock } from '../src/shock.ts';
import type { Input } from '../src/sim.ts';
import { DECK } from '../src/world.ts';
import { Sim, idle } from '../src/sim.ts';
import { steeringSense } from '../src/steering.ts';
import { RAPIER, start } from './util.ts';

const x = face('x'), y = face('y'), z = face('z'), pair = (p: PartSpec) => [p, mirrored(p)];
const make = (...parts: PartSpec[]) => { const b = new Build(); for (const p of parts) { assert.equal(b.blocked(p), null, `${p.id} at ${p.pos}`); b.place([p]); } return b; };
const go = (b: Build) => {
  const m = compile(b.parts), sim = new Sim(RAPIER); sim.spawn(m, [0, liftNeeded(b.parts) + 0.02, 0]);
  return { m, sim, main: () => sim.pose(m.main), run: (sec: number, input: Partial<Input> = {}, each?: () => void) => { for (let i = 0; i < sec * 120; i++) { sim.step({ ...idle(), ...input }); each?.(); } } };
};
const heading = (q: [number, number, number, number]) => { const f = qrot(q, [1, 0, 0]); return Math.atan2(-f[2], f[0]); };
const up = (q: [number, number, number, number]) => qrot(q, [0, 1, 0])[1];
/** Furthest any joint has come apart. */
const gap = (sim: Sim) => Math.max(0, ...sim.joints.filter(j => j.j.kind !== 'slide').map(j => { const A = sim.pose(j.j.a), B = sim.pose(j.j.b); return Math.hypot(...sub(add(A.p, qrot(A.q, j.anchor)), add(B.p, qrot(B.q, j.anchor)))); }));

test('the homemade front end feels like the ready-made one', () => {
  const drive = (name: string) => {
    const s = start(name); s.track(); s.run(4); const a = s.main(); s.run(10); const b = s.main(), creep = Math.hypot(...sub(a.p, b.p));
    s.run(3, { drive: 1 }); const c = s.main(), h = heading(c.q); s.run(1.5, { drive: 1, steer: 1 });
    return { creep, far: c.p[0] - b.p[0], drift: Math.abs(c.p[2] - b.p[2]), left: heading(s.main().q) - h, gap: gap(s.sim) };
  };
  const ready = drive('First Buggy'), own = drive('Homemade Buggy');
  assert.ok(own.creep < 0.01, `creeps ${own.creep}`); assert.ok(own.drift < 0.05, `drifts ${own.drift}`);
  assert.ok(Math.abs(own.far / ready.far - 1) < 0.15, `${own.far} vs ${ready.far}`); assert.ok(Math.abs(own.left / ready.left - 1) < 0.6, `${own.left} vs ${ready.left}`);
  assert.ok(own.gap < 0.03, `joints open by ${own.gap}`);
  const r = start('Homemade Buggy'); r.run(1); r.run(1, { drive: 1 }); r.run(1.5, { drive: 1, steer: -1 }); assert.ok(heading(r.main().q) < -0.3, 'D turns right');
  r.run(1); assert.ok(r.sim.joints.filter(j => j.j.kind === 'servo').every(j => Math.abs(j.value) < 0.02), 'servos come back to the middle');
});
test('homemade cars survive a rough ride', () => {
  for (const name of ['Homemade Buggy', 'Diff Lock Buggy']) {
    const s = start(name); let worst = 0, fast = 0, seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    s.sim.respawn([-4, 24, -52], 2); // dropped onto the hill
    for (let i = 0; i < 24; i++) { const input = { drive: rnd() < 0.8 ? 1 : -1, steer: Math.floor(rnd() * 3) - 1, brake: rnd() < 0.1 }; if (rnd() < 0.3) s.sim.toggleClutch('v'); s.run(0.5, input, () => { worst = Math.max(worst, gap(s.sim)); fast = Math.max(fast, ...s.sim.bodies.map(b => { const v = b.linvel(); return Math.hypot(v.x, v.y, v.z); })); }); }
    assert.ok(worst < 0.25, `${name}: joints opened by ${worst}`); assert.ok(fast < 40, `${name}: flung at ${fast}`);
    s.sim.respawn([0, 1.5, 0]); s.run(3); const a = s.main(); s.run(5); assert.ok(up(a.q) > 0.98); assert.ok(Math.hypot(...sub(s.main().p, a.p)) < 0.01, `${name}: restless after being set upright`);
  }
});
test('a locked differential pulls out a car with one wheel on ice; an open one does not', () => {
  const far = (lock: boolean) => {
    const s = start('Diff Lock Buggy'); s.run(1.5);
    const sim = s.sim as unknown as { touch(c: V3, a: V3, w: object): unknown[] }, touch = sim.touch.bind(s.sim), icy = s.sim.wheels.find(w => w.part.pos[0] < 0 && w.part.pos[2] < 0)!;
    sim.touch = (c, a, w) => (w === icy ? [] : touch(c, a, w)); // its bare rim still holds it up, nearly without friction
    if (lock) assert.equal(s.sim.toggleClutch('v').length, 1);
    s.run(3, { drive: 1 }); return s.main().p[0];
  };
  const open = far(false), locked = far(true); assert.ok(open < 0.5, `open went ${open}`); assert.ok(locked > 7, `locked went ${locked}`);
});
test('it also helps in the real meadow, hung up on the edge of the deck', () => {
  const far = (lock: boolean) => { const s = start('Diff Lock Buggy'); if (lock) s.sim.toggleClutch('v'); s.sim.respawn([0, 0.9, DECK.hz + 2], 2.4); s.run(1.5); const a = s.main().p; s.run(4, { drive: 1 }); const b = s.main().p; return Math.hypot(b[0] - a[0], b[2] - a[2]); };
  const open = far(false), locked = far(true); assert.ok(open < 1.5, `open went ${open}`); assert.ok(locked > 8, `locked went ${locked}`);
});
test('the Diff Lock Buggy differential still works while unlocked, and the clutch choice survives being set upright', () => {
  const s = start('Diff Lock Buggy'), wheels = () => { const w = s.sim.drive!.speeds(); return s.sim.wheels.filter(k => k.part.pos[0] < 0).map(k => w[k.node]); };
  s.run(1); s.run(2, { drive: 0.6, steer: 1 }); const [a, b] = wheels(); assert.ok(Math.abs(a - b) > 0.4, `${a} ${b}`);
  s.sim.toggleClutch('v'); s.run(0.5, { drive: 0.6, steer: 1 }); const [c, d] = wheels(); assert.ok(Math.abs(c - d) < 1e-6, `${c} ${d}`);
  s.sim.respawn([0, 1.5, 0]); s.run(0.5, { drive: 0.6, steer: 1 }); const [e, f] = wheels(); assert.ok(Math.abs(e - f) < 1e-6);
});
test('two clutches on one key make a gearbox', () => {
  // the same two shafts, joined by an 8:24 pair or a 16:16 pair, whichever clutch is in
  const b = make(spec('beam', [0, 2, 0], x, { n: 5 }), spec('beam', [0, 2, 4], x, { n: 5 }), spec('beam', [0, 0, 0], z, { n: 5 }), spec('beam', [0, 1, 0], y, { n: 1 }), spec('beam', [0, 1, 4], y, { n: 1 }),
    spec('emotor', [1, 2, -2], z), spec('axle', [1, 2, 0], z, { n: 5 }), spec('gear16', [1, 2, 1], z), spec('gear8', [1, 2, 3], z),
    spec('axle', [3, 2, -1], z, { n: 3 }), spec('gear16', [3, 2, 1], z), spec('clutch', [3, 2, 2], z, { tune: 0 }), spec('gear24', [3, 2, 3], z), spec('axle', [3, 2, 3], z, { n: 3 }));
  const at = (id: string, pos: V3) => b.parts.find(p => p.id === id && String(p.pos) === String(pos))!;
  const m = compile(b.parts), d = new Drive(m), n = m.shaft(at('emotor', [1, 2, -2]).uid, 0), slow = m.shaft(at('gear24', [3, 2, 3]).uid, 0), quick = m.shaft(at('gear16', [3, 2, 1]).uid, 0);
  assert.deepEqual(m.notes.filter(k => k.text.startsWith('Jammed')), []);
  const e = d.effect(n); assert.ok(Math.abs(e[slow] / e[n] + 1 / 3) < 1e-9); assert.ok(Math.abs(e[quick] / e[n] + 1) < 1e-9);
  d.clutches.set(at('clutch', [3, 2, 2]).uid, true); d.rebuild(); assert.ok(d.effect(n).every(v => Math.abs(v) < 1e-9), 'joining two different ratios locks the shafts');
  d.clutches.set(at('clutch', [3, 2, 2]).uid, false); d.rebuild(); assert.ok(Math.abs(d.effect(n)[slow] / d.effect(n)[n] + 1 / 3) < 1e-9);
});
test('W goes forwards even if the clutch starts open', () => {
  const b = new Build(); b.load(EXAMPLES[0].json());
  for (const [mirrorIt, dir] of [[false, x], [true, face('-x')]] as const) {
    const c = make(spec('beam', [-3, 1, 1], x, { n: 7 }), spec('beam', [-3, 1, -1], x, { n: 7 }), spec('beam', [3, 1, 0], x, { n: 1 }), spec('emotor', mirrorIt ? [1, 1, 0] : [0, 1, 0], dir), spec('clutch', [-1, 1, 0], dir, { tune: 0 }), spec('diff', [-2, 1, 0], dir),
      ...pair(spec('axle', [-2, 1, 1], z, { n: 2 })), ...pair(spec('wheelM', [-2, 1, 2], z)), ...pair(spec('wheelM', [3, 1, 2], z)));
    const g = go(c); g.run(1); g.run(1, { drive: 1 }); assert.ok(Math.abs(g.main().p[0]) < 0.2, 'nothing reaches the wheels yet'); g.sim.toggleClutch('v'); g.run(1.5, { drive: 1 }); assert.ok(g.main().p[0] > 2, `went ${g.main().p[0]}`);
  }
});

/** One servo turns the left wheel; a rod on two hinges brings the right one along. */
const tieRod = (flip: 1 | -1) => {
  const inward = (s: number) => orientations(PARTS.hinge).find(r => String(ROTS[r][0]) === String([0, 0, -Math.sign(s)]) && axisOf(ROTS[r][2]) === 1)!;
  const X = 3 * flip, along = flip > 0 ? [1, 2] : [-2, -1];
  return [spec('beam', [-3, 3, 0], x, { n: 7 }), spec('seat', [0, 4, 0], x), spec('beam', [X, 2, -1], z, { n: 3 }), spec('servo', [X, 2, 2], face('-y')), spec('turn', [X, 2, -2], face('-y')),
    ...[2, -2].flatMap(s => [spec('beam', [X, 1, s], x, { n: 1 }), spec('beam', [along[0], 1, s], x, { n: 2 }), spec('wheelM', [X, 1, s + Math.sign(s)], z), spec('hinge', [0, 1, s], inward(s))]),
    spec('beam', [0, 1, -1], z, { n: 3 }), spec('beam', [-X, 2, -2], z, { n: 5 }), ...[2, -2].flatMap(s => [spec('beam', [-X, 1, s], x, { n: 1 }), spec('wheelM', [-X, 1, s + Math.sign(s)], z)])];
};
test('which way is left is worked out from what the servo moves, even through a tie rod', () => {
  for (const flip of [1, -1] as const) {
    const b = make(...tieRod(flip)), g = go(b); assert.deepEqual(g.m.notes, []);
    const s = [...steeringSense(g.m, [1, 0, 0]).values()][0]; assert.equal(s.wheels.size, 2, 'both wheels follow'); assert.equal(s.sign, flip, flip > 0 ? 'front wheels turn left' : 'back wheels turn the other way');
    g.run(1); g.run(1.5, { steer: 1 }); const [servo, turn] = ['servo', 'turn'].map(k => g.sim.joints.find(j => j.j.kind === k)!.value);
    assert.ok(Math.abs(servo) > 0.4, `servo ${servo}`); assert.ok(Math.abs(turn - servo) < 0.06, `rod ${turn} vs ${servo}`); assert.ok(gap(g.sim) < 0.03);
    g.run(12); const a = g.main(); g.run(5); assert.ok(Math.hypot(...sub(a.p, g.main().p)) < 0.01, 'rolls to a stop and stays');
  }
  const [auto, other] = ['auto', 'ccw'].map(spin => { const g = go(make(...tieRod(1).map(p => (p.id === 'servo' ? { ...p, spin: spin as 'auto' } : p)))); g.run(1, { steer: 1 }); return g.sim.joints.find(j => j.j.kind === 'servo')!.value; });
  assert.ok(auto > 0.3 && other < -0.3);
});
test('a servo that moves no wheels lifts its load, and steering stays with the motors', () => {
  for (const dir of [1, -1]) {
    const b = make(spec('beam', [-3, 0, 0], x, { n: 7 }), spec('beam', [0, 0, 1], z, { n: 4 }), spec('beam', [0, 0, -4], z, { n: 4 }), spec('beam', [0, 1, 0], y, { n: 3 }), spec('servo', [0, 4, 0], z, { channel: 'a', tune: 3 }), spec('beam', [dir > 0 ? 0 : -4, 4, 1], x, { n: 5 }));
    const g = go(b), tip = () => { const q = g.sim.pose(g.m.joints[0].b); return add(q.p, qrot(q.q, [4 * dir, 4, 1]))[1]; };
    g.run(1); const low = tip(); g.run(1.5, { a: 1 }); assert.ok(tip() > low + 2.5, `rose ${tip() - low}`); g.run(2); assert.ok(Math.abs(tip() - low) < 0.1, 'comes back');
  }
});
test('shocks hold up a load, settle, and are firmer at higher settings', () => {
  const sag = (tune: number) => {
    const b = make(spec('beam', [-3, 0, 0], x, { n: 7 }), spec('beam', [-3, 0, 1], z, { n: 3 }), spec('beam', [-3, 0, -3], z, { n: 3 }), spec('beam', [-3, 1, 0], y, { n: 4 }), spec('hinge', [-2, 4, 0], x), spec('beam', [-1, 4, 0], x, { n: 4 }), spec('ballast', [3, 4, 0]), spec('shock', [2, 0, 0], 0, { to: [0, 4, 0], tune }));
    const g = go(b); assert.deepEqual(g.m.notes, []); g.run(6); const v = g.sim.shocks[0].value; let shake = 0; g.run(2, {}, () => { shake = Math.max(shake, Math.abs(g.sim.shocks[0].value - v)); }); assert.ok(shake < 0.003, `still moving ${shake}`);
    return g.sim.shocks[0].length - v;
  };
  const s = [0, 2, 4].map(sag); assert.ok(s[0] > s[1] && s[1] > s[2], s.join()); assert.ok(s[0] < 1.6);
});
test('refusals and advice are in plain words', () => {
  const beam = spec('beam', [0, 2, 0], x, { n: 5 }), b = make(beam, spec('beam', [0, 6, 0], x, { n: 5 }), spec('beam', [0, 14, 0], x, { n: 1 }));
  const sh = (pos: V3, to: V3) => b.blocked(spec('shock', pos, 0, { to }));
  assert.equal(sh([0, 2, 0], [0, 4, 0]), null); assert.match(sh([0, 2, 0], [4, 0, 0])!, /same beam/); assert.match(sh([0, 2, 0], [0, 3, 0])!, /at each end/); assert.match(sh([0, 6, 0], [0, 8, 0])!, /Too far/);
  b.place([spec('beam', [2, 4, 0], x, { n: 1 })]); assert.match(sh([2, 2, 0], [0, 4, 0])!, /beam is in the way/); assert.match(sh([2, 6, 0], [0, -2, 0]) ?? 'fits', /fits/);
  b.place([spec('shock', [0, 2, 0], 0, { to: [0, 4, 0] })]); assert.match(b.blocked(spec('beam', [0, 4, -2], z, { n: 5 }))!, /shock absorber/); assert.match(sh([0, 6, 0], [0, -4, 0])!, /already/);
  const c = make(beam, spec('beam', [0, 3, 0], y, { n: 4 }), spec('shock', [0, 6, 0], 0, { to: [3, -4, 0] })); assert.match(compile(c.parts).notes[0].text, /Put a hinge/);
  const d = make(spec('beam', [0, 0, 0], z, { n: 5 }), ...[0, 2].map(k => spec('hinge', [1, 0, k], x)), spec('hinge', [1, 0, 4], face('x', 'z')), spec('beam', [2, 0, 0], z, { n: 5 })); assert.equal(compile(d.parts).notes.length, 1); assert.match(compile(d.parts).notes[0].text, /different line/);
});
test('new parts save, load, undo and reject junk', () => {
  const b = new Build(); b.load(EXAMPLES.find(e => e.name === 'Diff Lock Buggy')!.json()); const json = b.serialize(), c = new Build(); c.load(json); assert.equal(c.serialize(), json);
  const shock = c.parts.find(p => p.id === 'shock')!, servo = c.parts.find(p => p.id === 'servo')!; c.edit([shock.uid, servo.uid], { tune: 4 }); assert.equal(c.parts.filter(p => p.tune === 4).length, 2); c.undo(); assert.equal(c.serialize(), json);
  c.remove([c.parts.find(p => p.id === 'hinge')!.uid]); assert.equal(c.parts.filter(p => p.id === 'shock').length, 2); // a shock holds the arm, not the hinge
  const arm = c.parts.find(p => p.id === 'beam' && String(p.pos) === '1,2,3')!; c.remove([arm.uid]); assert.equal(c.parts.filter(p => p.id === 'shock').length, 1, 'a shock goes with what it held');
  const base = [['beam', 0, 2, 0, x, 5, 0, 'drive', 'auto'], ['beam', 0, 6, 0, x, 5, 0, 'drive', 'auto']], load = (...r: unknown[]) => new Build().load(JSON.stringify({ v: 1, parts: [...base, r] }));
  load('shock', 0, 2, 0, 0, 1, 0, 'drive', 'auto', 0, 4, 0, 2); load('servo', 0, 3, 0, 0, 1, 0, 'steer', 'auto', 2);
  for (const bad of [['shock', 0, 2, 0, 0, 1, 0, 'drive', 'auto', 0, 4, 0], ['shock', 0, 2, 0, 0, 1, 0, 'drive', 'auto', 0, 4, 0, 9], ['shock', 0, 2, 0, 0, 1, 0, 'drive', 'auto', 0, 0, 0, 2], ['shock', 0, 2, 0, 0, 1, 0, 'drive', 'auto', 0, 1.5, 0, 2],
    ['shock', 0, 2, 0, 0, 1, 0, 'drive', 'auto', 3, 0, 0, 2], ['shock', 0, 2, 0, 0, 1, 0, 'drive', 'auto', 0, 5, 0, 2], ['servo', 0, 3, 0, 0, 1, 0, 'steer', 'auto'], ['servo', 0, 3, 0, 0, 1, 0, 'steer', 'auto', -1], ['clutch', 0, 3, 0, 0, 1, 0, 'v', 'auto', 2], ['clutch', 0, 3, 0, 0, 1, 0, 'v', 'auto', '1']]) assert.throws(() => load(...bad), Error, JSON.stringify(bad));
});
test('building a sprung arm by pointing and clicking', () => {
  const b = make(spec('beam', [0, 2, 0], y, { n: 4 })), look = (from: V3, to: V3) => pick(b, { o: from, d: norm(sub(to, from)) })!;
  const put = (id: string, from: V3, to: V3, n = 3, turn = 0) => { const r = propose(b, { id, n, color: 0, turn }, look(from, to)); assert.equal(r.why, null, `${id}: ${r.why}`); b.place([r.part]); return r.part; };
  const h = put('hinge', [9, 3, 2], [0.5, 2, 0]); assert.deepEqual(h.pos, [1, 2, 0]); assert.deepEqual(ROTS[h.rot][0], [1, 0, 0]); assert.equal(axisOf(ROTS[h.rot][2]), 2, 'bends up and down unless turned');
  const swung = propose(b, { id: 'hinge', n: 1, color: 0, turn: 0, rot: turned(h.rot, quarterTurns([1, 0, 0])) }, look([9, 5, 2], [0.5, 4, 0])).part; assert.deepEqual(ROTS[swung.rot][0], [1, 0, 0]); assert.equal(axisOf(ROTS[swung.rot][2]), 1, 'rolled over it swings sideways like a door');
  put('beam', [9, 2.3, 1], [1.5, 2, 0], 3);
  const first = look([1, 5, 9], [0, 5, 0.5]); assert.equal(proposeShock(b, null, first).why, null); const far = look([4, 9, 3], [4, 2.5, 0]);
  const r = proposeShock(b, first.cell, far); assert.equal(r.why, null, r.why ?? ''); assert.match(r.say, /^Click to fit it here$/); b.place([r.part!]);
  const m = compile(b.parts); assert.deepEqual(m.notes, []); assert.equal(m.shocks.length, 1); assert.equal(m.bodies.length, 2);
  const again = pick(b, { o: [2, 3.5, 9], d: [0, 0, -1] }, false); assert.equal(again?.part?.id, 'shock', 'a shock can be clicked');
});
