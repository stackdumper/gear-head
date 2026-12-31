import test from 'node:test';
import assert from 'node:assert/strict';
import type { Part, PartSpec } from '../src/build.ts';
import { Build, dirOf, liftNeeded, spec } from '../src/build.ts';
import { Drive, compile } from '../src/drivetrain.ts';
import { face } from '../src/examples.ts';
import type { V3 } from '../src/math.ts';
import { ROTS, add, axisOf, dot, mul, norm, signOf, sub } from '../src/math.ts';
import { alignTeeth } from '../src/meshes.ts';
import { PARTS } from '../src/parts.ts';
import { pick, propose } from '../src/placement.ts';
import { Sim, idle } from '../src/sim.ts';
import { RAPIER, start } from './util.ts';

const at = (id: string, x: number, y: number, z: number, dir: string, o: Partial<PartSpec> = {}) => spec(id, [x, y, z], face(dir), o);
const made = (...parts: PartSpec[]) => { const b = new Build(); for (const p of parts) { assert.equal(b.blocked(p), null, `${p.id} at ${p.pos}`); b.place([p]); } return b; };
const speeds = (b: Build, from = 0) => { const m = compile(b.parts), e = new Drive(m).effect(m.shaft(b.parts[from].uid, 0)); return b.parts.map(p => e[m.shaft(p.uid, 0)] / e[m.shaft(b.parts[from].uid, 0)]); };
const near = (a: number, b: number, why = '') => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≈ ${b} ${why}`);
const FACES = ['x', '-x', 'y', '-y', 'z', '-z'], GRID: V3 = [0, 8, 0];

/** How far, in teeth, the nearest tooth of p stands from the point where it meets q, worked out from the drawn model alone. */
const tooth = (p: Part, q: Part, turned: number): number => {
  const g = PARTS[p.id].gear!, R = ROTS[p.rot], a = axisOf(dirOf(p)), b = axisOf(dirOf(q)), pitch = (Math.PI * 2) / 16, worm = PARTS[q.id].gear!.kind === 'worm' || g.kind === 'worm';
  const run = a === b ? null : worm ? (g.kind === 'worm' ? a : b) : 3 - a - b, d = sub(q.pos, p.pos); d[a] = 0;
  const out = norm(d), along: V3 = [0, 0, 0]; along[run!] = 1;
  if (g.kind === 'worm') { const t = Math.atan2(dot(out, R[1]), -dot(out, R[2])) - turned; return ((t / (Math.PI * 2)) * signOf(dirOf(p))); }
  let best = Infinity;
  for (let i = 0; i < g.teeth; i++) {
    const t = (i / g.teeth) * Math.PI * 2 + turned, v = add(mul(R[1], Math.sin(t)), mul(R[2], -Math.cos(t)));
    if (dot(v, out) > 0.7) { const s = Math.asin(dot(v, along)) * g.r / pitch; if (Math.abs(s) < Math.abs(best)) best = s; }
  }
  return best;
};
const interlock = (b: Build, i: number, j: number) => {
  const [p, q] = [b.parts[i], b.parts[j]], w = speeds(b, i), phase = alignTeeth(b.parts);
  for (const angle of [0, 0.1, 0.25, 0.7, 1.9]) {
    const s = tooth(p, q, angle * signOf(dirOf(p)) + phase.get(p.uid)!), t = tooth(q, p, angle * w[j] * signOf(dirOf(q)) + phase.get(q.uid)!), gap = s - t;
    assert.ok(Math.abs(Math.abs(gap - Math.round(gap)) - 0.5) < 1e-6, `${p.id} ${FACES.find(f => face(f) === p.rot)} and ${q.id} at ${q.pos}: teeth ${gap} apart after ${angle}`);
  }
};

test('two bevels turn a corner by their teeth, which stay in each other’s gaps, every way round', () => {
  let n = 0;
  for (const [s, t] of [[16, 16], [16, 32], [32, 16], [32, 32]]) for (const f of FACES) for (const g of FACES) {
    const a = axisOf(ROTS[face(f)][0]), c = axisOf(ROTS[face(g)][0]); if (a === c) continue;
    for (const i of [1, -1]) for (const j of [1, -1]) {
      const pos: V3 = [...GRID]; pos[a] += (i * t) / 16; pos[c] += (j * s) / 16;
      const b = made(spec(`bevel${s}`, GRID, face(f)), spec(`bevel${t}`, pos, face(g))); assert.equal(compile(b.parts).constraints.length, 1);
      near(Math.abs(speeds(b)[1]), s / t); interlock(b, 0, 1); n++;
    }
  }
  assert.equal(n, 384);
});
test('one turn of the worm moves its gear by one tooth, whichever side the gear is on', () => {
  for (const t of [8, 24, 40]) for (const f of FACES) for (const g of FACES) {
    const a = axisOf(ROTS[face(f)][0]), c = axisOf(ROTS[face(g)][0]); if (a === c) continue;
    for (const j of [1, -1]) {
      const pos: V3 = [...GRID]; pos[3 - a - c] += j * (t / 16 + 0.5);
      const b = made(spec('screw', GRID, face(f)), spec(`gear${t}`, pos, face(g))); near(Math.abs(speeds(b)[1]), 1 / t); interlock(b, 0, 1); interlock(b, 1, 0);
    }
  }
});
test('bevels facing each other turn opposite ways, and a loop of four still turns', () => {
  const b = made(at('bevel16', 1, 5, 0, 'x'), at('bevel16', 0, 5, 1, 'z'), at('bevel16', -1, 5, 0, 'x'), at('bevel16', 0, 5, -1, 'z')), w = speeds(b);
  assert.equal(compile(b.parts).constraints.length, 4); near(w[0], -w[2]); near(w[1], -w[3]); near(Math.abs(w[1]), 1);
});
test('a bevel on both sides of the same gear locks one axle, and the note says which to take off', () => {
  const b = made(at('bevel16', 1, 5, 0, 'x'), at('axle', 0, 5, -2, 'z', { n: 5 }), at('bevel16', 0, 5, 1, 'z'), at('bevel16', 0, 5, -1, 'z')), notes = compile(b.parts).notes.filter(n => /fight/.test(n.text));
  assert.deepEqual(notes.map(n => n.uid), [b.parts[3].uid]);
  assert.ok(!compile(b.parts.slice(0, 3)).notes.some(n => /fight/.test(n.text)));
});
test('teeth that cannot mesh are refused, and say why', () => {
  const b = made(at('gear16', 0, 5, 0, 'z'), at('gear24', 0, 5, 3, 'z'));
  assert.match(b.blocked(at('bevel16', 2, 5, 0, 'z'))!, /round a corner/); assert.match(b.blocked(at('screw', 2, 5, 3, 'z'))!, /crosses/); assert.match(b.blocked(at('screw', 1, 7, 3, 'x'))!, /middle/);
  assert.match(made(at('bevel16', 0, 5, 0, 'z')).blocked(at('bevel16', 2, 5, 0, 'z'))!, /round a corner/);
  assert.equal(compile(made(at('bevel16', 0, 5, 0, 'z'), at('gear16', 3, 5, 0, 'z')).parts).constraints.length, 0);
});

const click = (b: Build, id: string, from: V3, to: V3, turn = 0) => { const h = pick(b, { o: from, d: norm(sub(to, from)) }); assert.ok(h, `${id}: nothing there`); return propose(b, { id, n: 1, color: 0, turn }, h); };
test('clicking the teeth puts the other gear in mesh', () => {
  const linked = (b: Build, p: PartSpec) => { const n = compile(b.parts).constraints.length; b.place([p]); return compile(b.parts).constraints.length > n; };
  const b = made(at('bevel16', 0, 5, 0, 'x')), r = click(b, 'bevel16', [5, 12, 0], [0.2, 6, 0]); assert.equal(r.why, null); assert.deepEqual(r.part.pos, [1, 6, 0]); assert.ok(linked(b, r.part));
  const c = made(at('bevel16', 0, 5, 0, 'x')), ways = new Set<string>();
  for (let turn = 0; turn < 8; turn++) { const p = click(c, 'bevel32', [5, 12, 0], [0.2, 6, 0], turn); assert.equal(p.why, null); ways.add(String(p.part.pos)); } assert.equal(ways.size, 8);
  const walled = made(at('bevel16', 0, 5, 0, 'x'), at('beam', 2, 6, 0, 'z', { n: 1 })), w = click(walled, 'bevel16', [5, 12, 0], [0.2, 6, 0]); assert.equal(w.why, null); assert.equal(w.part.pos[0], -1); // the other side is free
  const g = made(at('gear24', 0, 5, 0, 'z')), s = click(g, 'screw', [0, 12, 0.1], [0, 6.5, 0]); assert.equal(s.why, null); assert.deepEqual(s.part.pos, [0, 7, 0]); assert.equal(axisOf(dirOf(s.part)), 0); assert.ok(linked(g, s.part));
  for (const id of ['gear8', 'gear24', 'gear40']) { const e = made(at('screw', 0, 5, 0, 'x')), p = click(e, id, [0.1, 12, 0], [0.1, 5.4, 0]); assert.equal(p.why, null, id); assert.ok(linked(e, p.part), id); }
  assert.match(click(made(at('gear16', 0, 5, 0, 'z')), 'screw', [0, 12, 0.1], [0, 6, 0]).why!, /never line up/); assert.match(click(made(at('gear24', 0, 5, 0, 'z')), 'bevel16', [0, 12, 0.1], [0, 6.5, 0]).why!, /round a corner/);
  const x = made(at('axle', -2, 5, 0, 'x', { n: 5 })), t = click(x, 'screw', [1, 9, 0], [1, 5, 0]); assert.equal(t.why, null); assert.deepEqual(t.part.pos, [1, 5, 0]); // threads on, along the axle
});

/** A stand with a heavy arm on a turntable. The turntable hangs on a gear, and only a worm on a loose axle touches that gear. */
const arm = (gear: number, load: number, ...rest: PartSpec[]) => {
  const y = 8.5 + gear / 16;
  const b = made(at('beam', -6, 0, 1, 'x', { n: 15 }), at('beam', -6, 0, 2, 'z', { n: 5 }), at('beam', -6, 0, 0, '-z', { n: 6 }), at('beam', 8, 0, 2, 'z', { n: 5 }), at('beam', 8, 0, 0, '-z', { n: 6 }), at('beam', -1, 1, 1, 'y', { n: 8 }), at('beam', 3, 0, 0, 'y', { n: y + 1 }),
    at('turn', 0, 8, 1, 'z'), at(`gear${gear}`, 0, 8, 0, 'z'), at('axle', 0, y, 0, 'x', { n: 4 }), at('beam', 0, 8, 2, 'x', { n: 6 }), ...Array.from({ length: load }, (_, i) => at('ballast', 6 + i, 8, 2, 'x')), ...rest.map(p => ({ ...p, pos: add(p.pos, [0, y, 0]) })));
  const m = compile(b.parts), sim = new Sim(RAPIER); sim.spawn(m, [0, liftNeeded(b.parts) + 0.02, 0]);
  const run = (sec: number, a = 0) => { for (let i = 0; i < sec * 120; i++) sim.step({ ...idle(), a }); return sim.joints[0].value; };
  return { b, m, sim, run };
};
test('a load on the gear never turns the worm, however heavy, but the worm turns the load both ways', () => {
  const free = arm(24, 2); assert.ok(Math.abs(free.run(3)) > 0.5, 'falls without a worm');
  for (const gear of [8, 24, 40]) {
    const held = arm(gear, 2, at('screw', 0, 0, 0, 'x')), screw = held.m.shaft(held.b.parts.at(-1)!.uid, 0); assert.deepEqual(held.m.notes, []); held.run(6);
    assert.ok(Math.abs(held.sim.angle[screw]) < 0.01, `${gear}T: the worm crept ${held.sim.angle[screw]}`); assert.ok(Math.abs(held.sim.joints[0].value) < 0.1, `${gear}T: the arm sagged ${held.sim.joints[0].value}`);
    const e = arm(gear, 1, at('screw', 0, 0, 0, 'x'), at('steam', 4, 0, 0, 'x', { channel: 'a' })), w = e.m.shaft(e.b.parts.at(-1)!.uid, 0); e.run(1);
    for (const a of [1, -1]) {
      const from = e.sim.joints[0].value, turned = e.sim.angle[w], to = e.run(0.8, a), way = to - from; assert.ok(Math.abs(way) > 0.1, `${gear}T moved ${way}`);
      assert.ok(Math.abs(Math.abs(way) - Math.abs(e.sim.angle[w] - turned) / gear) < 0.08, `${gear}T: ${way} for ${e.sim.angle[w] - turned}`); const v = e.run(1); assert.ok(Math.abs(e.run(3) - v) < 0.03, 'and stays there');
    }
  }
});
test('an engine on the wrong side of a worm is pointed out and turns nothing', () => {
  const b = made(at('beam', 0, 0, 0, 'y', { n: 4 }), at('beam', 2, 0, 0, 'x', { n: 1 }), at('beam', 1, 0, 0, 'x', { n: 1 }), at('emotor', 1, 3, 0, 'x'), at('gear24', 3, 3, 0, 'x'), at('axle', 3, 5, -2, 'z', { n: 3 }), at('screw', 3, 5, 0, 'z'), at('beam', 0, 5, -1, 'x', { n: 4 }), at('beam', 0, 4, 0, 'y', { n: 2 }));
  const m = compile(b.parts); assert.deepEqual(m.notes.map(n => n.text.slice(0, 25)), ['A gear cannot turn a worm']);
  const sim = new Sim(RAPIER); sim.spawn(m, [0, 2, 0]); for (let i = 0; i < 120; i++) sim.step({ ...idle(), drive: 1 }); assert.ok(sim.engines[0].speed < 0.05, `engine at ${sim.engines[0].speed}`);
});
test('Open Gear Crane drives, steers, lifts with its worm and holds', () => {
  const s = start('Open Gear Crane'), boom = () => s.sim.joints[0].value; s.run(2); const rest = boom(); assert.ok(Math.hypot(s.main().p[0], s.main().p[2]) < 0.1);
  s.run(1, { a: 1 }); const up = boom(); assert.ok(up > rest + 0.4, `lifted ${up - rest}`); s.run(1); const top = boom(); s.run(5); assert.ok(Math.abs(boom() - top) < 0.03, `sagged ${boom() - top}`);
  s.run(1.5, { a: -1 }); assert.ok(boom() < top - 0.6, 'and down'); s.run(1, { a: 1 });
  s.run(4, { drive: 1 }); assert.ok(s.main().p[0] > 10, `reached ${s.main().p[0]}`); const z = s.main().p[2]; assert.ok(Math.abs(z) < 0.6, `drifted ${z}`); s.run(2, { drive: 1, steer: 1 }); assert.ok(s.main().p[2] < z - 1, 'turns left');
  s.run(3, { brake: true }); assert.ok(s.speed() < 0.4);
});
