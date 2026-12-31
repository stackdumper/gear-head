import test from 'node:test';
import assert from 'node:assert/strict';
import { Build, spec } from '../src/build.ts';
import { instructions, progress } from '../src/booklet.ts';
import { ARCH, CIRCUIT, Lap, RINGS, RING_R, RingRun, START } from '../src/course.ts';
import { compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { cells, dirOf, liftNeeded } from '../src/build.ts';
import { clamp, qrot } from '../src/math.ts';
import { readPad } from '../src/pad.ts';
import { carry } from '../src/placement.ts';
import type { Hit } from '../src/placement.ts';
import { setDown, whyStill } from '../src/rescue.ts';
import { JOBS, LANTERNS, ROAD, TREES, floorAt } from '../src/world.ts';
import { RAPIER, start } from './util.ts';

test('every example can be built by following its booklet', () => {
  for (const e of EXAMPLES) {
    const goal = new Build(); goal.load(e.json());
    const steps = instructions(goal.parts), b = new Build();
    assert.equal(steps.reduce((n, s) => n + s.parts.length, 0), goal.parts.length, `${e.name} leaves parts out`);
    for (let i = 0; i < steps.length; i++) {
      assert.equal(progress(steps, b.parts).step, i, `${e.name} step ${i + 1}`);
      for (const p of steps[i].parts) assert.equal(b.blocked(p), null, `${e.name} step ${i + 1}: ${p.id}: ${b.blocked(p)}`), b.place([p]);
    }
    assert.equal(progress(steps, b.parts).step, steps.length); assert.deepEqual(compile(b.parts).notes, [], e.name);
    b.remove([b.parts[0].uid]); assert.equal(progress(steps, b.parts).step, 0, 'taking a part off goes back to its step');
  }
});
test('moving a part undoes in one go', () => {
  const b = new Build(); b.place([spec('beam', [0, 0, 0], face('x'))]); const before = b.serialize();
  b.remove([b.parts[0].uid]); b.place([spec('beam', [0, 2, 0], face('x'))]); b.joinLast(); b.undo(); assert.equal(b.serialize(), before);
});
test('a lap counts either way round, shortcuts do not', () => {
  const N = ROAD.length, drive = (l: Lap, from: number, to: number) => { const out: string[] = [], s = Math.sign(to - from); for (let i = from; i !== to; i += s) { const [x, z] = ROAD[((i % N) + N) % N], e = l.update(0.1, x, z); if (e) out.push(e.kind); } return out; };
  assert.deepEqual(drive(new Lap(), START - 5, START + N + 3), ['start', 'lap']);
  assert.deepEqual(drive(new Lap(), START + 5, START - N - 3), ['start', 'lap']);
  const c = new Lap(); assert.deepEqual([...drive(c, START - 5, START + 60), ...drive(c, START + 200, START + N + 2)].slice(0, 2), ['start', 'left']);
  const d = new Lap(); drive(d, START - 5, START + 40); let gone = false; for (let i = 0; i < 60; i++) gone ||= d.update(0.1, 0, 0)?.kind === 'left'; assert.ok(gone && !d.running);
});
test('rings and arch stand clear of trees', () => {
  for (const a of ARCH) assert.ok(TREES.every(t => Math.hypot(t.x - a[0], t.z - a[2]) > 3), 'arch');
  for (const r of RINGS) assert.ok(TREES.every(t => Math.hypot(t.x - r.pos[0], t.z - r.pos[2]) > 8 || t.y + 8 * t.s < r.pos[1] - RING_R), 'ring');
  const run = new RingRun(); RINGS.forEach((r, i) => assert.equal(run.update(r.pos), i)); assert.equal(run.hit.size, 8);
});
test('a loose balloon drifts up gently', () => {
  const b = new Build(); b.place([spec('beam', [0, 0, 0], face('x')), spec('balloon', [0, 5, 0])]); const sim = new Sim(RAPIER); sim.spawn(compile(b.parts), [0, 0.02, 0]); let top = 0;
  for (let i = 0; i < 600; i++) { sim.step(idle()); for (const q of sim.bodies) top = Math.max(top, q.linvel().y); } assert.ok(top > 2 && top < 12, `${top}`);
});
test('a carried part keeps its orientation, settings and the stud it was picked up by', () => {
  const b = new Build(), like = spec('beam', [0, 0, 0], face('z'), { n: 5, color: 3 }), tool = { id: 'beam', n: 5, color: 3, turn: 0 };
  const floor: Hit = { t: 1, point: [4, -0.5, 2], part: null, cell: [4, -1, 2], normal: [0, 1, 0], rim: false };
  const p = carry(b, tool, { like, cell: 2 }, floor); assert.equal(p.why, null); assert.deepEqual(dirOf(p.part), [0, 0, 1]); assert.deepEqual(p.part.pos, [4, 0, 0]); assert.equal(p.part.color, 3);
  const up = carry(b, { ...tool, rot: face('y') }, { like, cell: 2 }, floor); assert.equal(up.why, null, 'still fits when turned'); assert.deepEqual(dirOf(up.part), [0, 1, 0]);
  const motor = carry(b, { id: 'emotor', n: 1, color: 0, turn: 0 }, { like: spec('emotor', [0, 0, 0], face('-x'), { channel: 'b', spin: 'cw' }), cell: 0 }, floor); assert.equal(motor.part.channel, 'b'); assert.equal(motor.part.spin, 'cw'); assert.deepEqual(dirOf(motor.part), [-1, 0, 0]);
});
test('a game controller: triggers drive, sticks have a dead zone, buttons fire once', () => {
  const pad = (axes: number[], down: Record<number, number> = {}) => [null, { mapping: 'standard' as const, axes, buttons: Array.from({ length: 16 }, (_, i) => ({ value: down[i] ?? 0, pressed: (down[i] ?? 0) > 0.5, touched: false })) }];
  assert.equal(readPad([null]), null); const a = readPad(pad([0.05, 0, 0, 0], { 7: 1, 0: 1 }))!; assert.equal(a.drive, 1); assert.ok(a.steer === 0); assert.ok(a.pressed.has('magnet'));
  assert.ok(!readPad(pad([-1, 0, 0, 0], { 0: 1 }))!.pressed.has('magnet')); assert.equal(readPad(pad([-1, 0, 0, 0]))!.steer, 1);
});
test('the first buggy can drive a whole lap: under the arch, over the hump and round the bend', () => {
  // Flat out it is too fast for the bends now, so this driver looks ahead and lifts off for them.
  const s = start('First Buggy'), lap = new Lap(), N = CIRCUIT.length; let time = 0;
  const way = (i: number) => { const [a, b] = [CIRCUIT[i % N], CIRCUIT[(i + 3) % N]]; return Math.atan2(a[1] - b[1], b[0] - a[0]); }, turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  for (let t = 0; t < 110 && !time; t += H) {
    const { p, q } = s.main(), f = qrot(q, [1, 0, 0]); let best = Infinity, k = 0;
    CIRCUIT.forEach(([x, z], i) => { const d = (x - p[0]) ** 2 + (z - p[2]) ** 2; if (d < best) { best = d; k = i; } });
    const ahead = 3 + Math.round(s.speed() * 0.15), [x, z] = CIRCUIT[(k + ahead) % N], off = turn(Math.atan2(p[2] - z, x - p[0]) - Math.atan2(-f[2], f[0]));
    const bend = Math.max(...[0, 3, 6].map(i => Math.abs(turn(way(k + i + 3) - way(k + i))))), top = bend > 0.35 ? 9 : bend > 0.15 ? 14 : 30;
    s.sim.step({ ...idle(), drive: clamp((top - s.speed()) * 0.5, -1, 1), steer: clamp(off * 2.5, -1, 1) });
    const e = lap.update(H, s.main().p[0], s.main().p[2]); assert.notEqual(e?.kind, 'left'); if (e?.kind === 'lap') time = e.time;
  }
  assert.ok(time > 20 && time < 70, `lap took ${time}`);
});
test('undo keeps the name you gave, and swaps the name with the machine', () => {
  const b = new Build(); b.load(EXAMPLES[0].json()); b.remove([b.parts[0].uid]); b.name = 'My Car'; b.undo(); assert.equal(b.name, 'My Car'); b.redo(); assert.equal(b.name, 'My Car');
  const era = b.era; b.swap(EXAMPLES[1].json()); assert.equal(b.name, EXAMPLES[1].name); assert.notEqual(b.era, era); b.undo(); assert.equal(b.name, 'My Car'); assert.equal(b.era, era); b.redo(); assert.equal(b.name, EXAMPLES[1].name);
});
test('a move that is called off leaves nothing to redo', () => {
  const b = new Build(); b.load(EXAMPLES[0].json()); const n = b.parts.length; b.remove([b.parts[0].uid]); b.cancel(); assert.equal(b.parts.length, n); assert.equal(b.redo(), false);
});
test('no lantern stands between the two ends of an errand', () => {
  for (const j of JOBS) for (let t = 0; t <= 1; t += 0.02) { const x = j.from[0] + (j.to[0] - j.from[0]) * t, z = j.from[2] + (j.to[2] - j.from[2]) * t; assert.ok(LANTERNS.every(l => Math.hypot(l[0] - x, l[2] - z) > 6.5), j.id); }
});
test('a machine stuck against a tree gets going again after one press', () => {
  const near = TREES.filter(t => Math.hypot(t.x, t.z) < 105), stuck: string[] = [];
  for (const name of ['First Motorbike', 'Sunday Roadster', 'Red Comet']) for (let i = 0; i < near.length; i += 7) {
    const s = start(name), t = near[i], yaw = i, wide = Math.max(...s.b.parts.flatMap(p => cells(p).map(c => Math.hypot(c[0], c[2])))) + 1.2, down = (x: number, z: number, y: number) => { let h = -99; for (let u = -4; u <= 4; u += 2) for (let w = -4; w <= 4; w += 2) h = Math.max(h, floorAt(x + u, z + w)); s.sim.respawn([x, h + liftNeeded(s.b.parts) + 0.6, z], y); };
    const to = setDown([t.x - Math.cos(yaw) * 5, 0, t.z + Math.sin(yaw) * 5], yaw, wide); down(to.x, to.z, to.yaw); s.run(1); const a = s.main().p; s.run(5, { drive: 1 }); const b = s.main().p;
    if (Math.hypot(a[0] - b[0], a[2] - b[2]) < 12) stuck.push(`${name} by tree ${i}: ${Math.hypot(a[0] - b[0], a[2] - b[2]).toFixed(1)}`);
  }
  assert.deepEqual(stuck, []); const lane = setDown([64, 0, -32], 0, 6, true); assert.ok(CIRCUIT.some(([x, z]) => x === lane.x && z === lane.z));
});
test('a machine that will not go says why', () => {
  const say = (...p: ReturnType<typeof spec>[]) => { const b = new Build(); b.place(p); const m = compile(b.parts), sim = new Sim(RAPIER); sim.spawn(m, [0, 1, 0]); return whyStill(m, sim); };
  const beam = spec('beam', [0, 0, 0], face('x'), { n: 5 });
  assert.match(say(beam), /no engine/); assert.match(say(beam, spec('emotor', [0, 1, 0], face('x'), { channel: 'a' })), /R \/ F/); assert.match(say(beam, spec('emotor', [0, 1, 0], face('x'))), /./);
});
