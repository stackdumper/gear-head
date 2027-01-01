import assert from 'node:assert/strict';
import test from 'node:test';
import { Build, standing } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import type { Invention, Order } from '../src/invent.ts';
import { codeOf, forget, invent, inventing, isInvented, orderOf } from '../src/invent.ts';
import { crewCodes } from '../src/inventcrew.ts';
import { asks } from '../src/inventkit.ts';
import { facts, mannerOf } from '../src/inventread.ts';
import { ARMS } from '../src/inventtools.ts';
import { setWorld } from '../src/land.ts';
import { qrot } from '../src/math.ts';
import { kindOf } from '../src/robotplan.ts';
import type { KindName } from '../src/robotplan.ts';
import { crewOf, tripOf } from '../src/robottrips.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { frame, groundAt } from '../src/world.ts';
import { OPEN } from './robotplayer.ts';
import { RAPIER } from './util.ts';

/** The robots that nobody designed: see "Robots that invent themselves" in the README. */
const order = (s: number, more: Partial<Order> = {}): Order => ({ seed: s * 7919 + 13, level: 1 + ((s * 7 + 3) % 5), country: (s * 5 + 1) % 9, family: s * 104729 + 7, role: 0, ...more });
const some = (from: number, n: number, more: Partial<Order> = {}) => Array.from({ length: n }, (_, k) => invent(codeOf(order(from + k, more)))), kind = (i: Invention) => kindOf({ kind: i.code as KindName });
const plain = (i: Invention) => i.form.parts.map(p => ({ ...p, uid: 0 }));

test('a code says all there is to know', () => {
  const o = order(77), code = codeOf(o); assert.deepEqual(orderOf(code), o); assert.ok(isInvented(code)); for (const k of ['pip', 'duke', 'g', 'g1.9']) assert.ok(!isInvented(k), k);
  const a = plain(invent(code)), k = kind(invent(code)); forget(code); const b = invent(code); assert.deepEqual(plain(b), a); assert.equal(kind(b).name, k.name); assert.equal(kind(b).tip, k.tip);
});

test('every one of them could have been put together by a player, hangs together and is not too dear', () => {
  for (const i of some(0, 40)) {
    const b = new Build(), again = b as unknown as { index(): void }; for (const p of i.form.parts) { assert.equal(b.blocked(p), null, `${i.code}: ${p.id} at ${p.pos}`); b.parts.push(p); again.index(); }
    const m = compile(i.form.parts); assert.ok(m.bodies.length - 1 <= m.joints.length, `${i.code} is in pieces`); assert.ok(i.form.parts.length <= 80, `${i.code}: ${i.form.parts.length} parts`); assert.ok(m.bodies.length <= 19, `${i.code}: ${m.bodies.length} bodies`);
    assert.notEqual(i.form.pipes?.length, 0, `${i.code} smokes from nowhere`); assert.ok(kind(i).says.length < 200 && kind(i).tip.length > 10 && kind(i).ram.every(x => x > 0 && x <= 0.9), i.code);
  }
});

test('of thirty in a row no two are the same machine in other paint', () => {
  const l = some(0, 30), look = (i: Invention) => `${i.way} ${i.body} ${i.tools.map(t => t.id).sort()}`, size = l.map(i => i.mass); assert.ok(new Set(l.map(look)).size >= 28, l.map(look).join('; ')); assert.ok(new Set(l.map(i => i.body)).size >= 12); assert.ok(new Set(l.map(i => i.way)).size >= 6); assert.ok(Math.max(...size) > 3 * Math.min(...size));
});

test('a dozen of them stand, drive, steer both ways and go back', () => {
  setWorld(1); const bad: string[] = []; for (const i of some(200, 14)) {
    const flies = i.ride.turns === 'flies', { parts } = i.form, sim = new Sim(RAPIER), m = compile(parts), why: string[] = []; sim.spawn(m, [0, standing(parts) + 0.1, 0]); const q = () => sim.pose(sim.m!.main).q, yaw = () => { const f = qrot(q(), [1, 0, 0]); return Math.atan2(-f[2], f[0]); }, up = () => qrot(q(), [0, 1, 0])[1], along = () => { const v = sim.bodies[sim.m!.main].linvel(), f = qrot(q(), [1, 0, 0]); return v.x * f[0] + v.z * f[2]; };
    if (flies) { for (let k = 0; k < 3 / H; k++) sim.step({ ...idle(), a: 1 }); if (sim.pose(m.main).p[1] < 4 || up() < 0.8) why.push('does not fly'); }
    else {
      let gas = 1; const go = (sec: number, fast: number, steer: number) => { let turned = 0, y = yaw(); for (let k = 0; k < sec / H; k++) { const s = idle(), v = along(); if (k % 6 === 0) { const spins = Math.max(0, ...sim.wheels.map(w => (w.grounded && !w.track ? Math.abs(w.slip) : 0))); gas = spins > 7 ? Math.max(Math.abs(v) < 0.8 ? 0.8 : 0.12, gas * 0.7) : Math.min(1, gas * 1.15); } s.drive = Math.max(-0.9, Math.min(1, (fast - v) * 0.35)) * gas; s.steer = steer; s.brake = !fast && !steer; sim.step(s); const n = yaw(); turned += Math.atan2(Math.sin(n - y), Math.cos(n - y)); y = n; } return turned; };
      const fresh = () => { const x = OPEN.x - frame.x, z = OPEN.z - frame.z; sim.respawn([x, groundAt(x, z) + standing(parts) + 0.3, z], 0); go(0.8, 0, 0); }; fresh(); if (up() < 0.94) why.push('leans'); go(3, 20, 0); if (along() < 8) why.push('slow'); fresh(); const pace = i.ride.turns === 'skids' ? 0 : 13; if (go(3, pace, 1) < 0.6) why.push('left'); fresh(); if (go(3, pace, -1) > -0.6) why.push('right'); go(1, 0, 0); go(2.5, -12, 0); if (along() > -1.5) why.push('back'); if (up() < 0.5) why.push('over');
    } if (why.length) bad.push(`${i.code} ${i.way} ${i.body}: ${why}`); sim.free();
  } assert.ok(bad.length <= 1, bad.join('\n'));
});

test('how it goes about things follows from what it has, and changes with what it loses', () => {
  let changed = 0; for (const i of [...some(0, 30), ...some(60, 30)]) {
    const k = kind(i), f = facts({ parts: i.form.parts, ride: i.ride, tools: i.tools, mass: i.mass, high: i.high, side: i.side, tall: i.tall, dips: i.dips, level: i.order.level }), { does } = k.manner; if (i.ride.turns === 'flies') { assert.ok(k.flies && ['swoops', 'hauls'].includes(does)); continue; }
    if (does === 'snipes' || does === 'duels') assert.ok(f.guns.length, `${i.code} ${does}`); if (does === 'bursts') assert.ok(i.tools.some(t => t.id === 'bomb')); if (does === 'follows') assert.equal(i.order.level, 1); assert.equal(!!k.gun, f.guns.length > 0);
    if (/batteries/.test(k.tip)) assert.ok(f.open); if (/stands high/.test(k.tip)) assert.ok(i.side < 1.14); if (/room to turn/.test(k.tip)) assert.ok(f.base > 12);
    for (const a of f.acts) assert.ok(i.form.parts.some(p => p.uid === a.on), `${i.code}: ${a.does} hangs on nothing`); if (mannerOf(f, { deeds: new Set(), guns: 0 }).does !== does) changed++;
  } assert.ok(changed > 12, `only ${changed} would change`);
});

test('further out they are bigger and have more, and close to home nobody has a gun', () => {
  const at = [1, 2, 3, 4, 5].map(level => some(300, 16, { level })), mean = (l: Invention[], f: (i: Invention) => number) => l.reduce((s, i) => s + f(i), 0) / l.length; assert.ok(at[0].every(i => !i.tools.some(t => ARMS.includes(t.id) || t.acts.length))); assert.ok(at[0].every(i => i.mass < 100));
  for (const f of [(i: Invention) => i.mass, (i: Invention) => i.tools.length]) { const m = at.map(l => mean(l, f)); assert.ok(m[0] < m[2] && m[2] < m[4], m.join()); } assert.ok(at.slice(2).flat().filter(i => i.tools.some(t => ARMS.includes(t.id))).length > 12); assert.ok(some(300, 80, { level: 5 }).some(i => i.tools.some(t => t.id === 'cannon')));
});

test('a crew has one set of colours and a job for everybody', () => {
  let crews = 0; for (let s = 1; crews < 5; s++) { const codes = crewCodes(s, 3, s % 9); if (codes.length < 3) continue; crews++; assert.deepEqual(codes, crewCodes(s, 3, s % 9)); const l = codes.map(invent); assert.equal(new Set(l.map(i => i.livery.join())).size, 1); assert.equal(new Set(l.map(i => i.code)).size, l.length); assert.ok(new Set(l.map(i => i.tools[0]?.id)).size > 1, codes[0]); }
});

test('most who live out there are of this kind, and the old acquaintances turn up as well', () => {
  setWorld(1); let own = 0, old = 0, round = 0; for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) { const c = crewOf(i, j); if (!c) continue; if (c.codes) { own++; assert.deepEqual(crewOf(i, j)?.codes, c.codes); if (round < 3 && tripOf(c)) { round++; assert.ok(c.plans.length > 0 && c.plans.length <= c.codes.length); assert.ok(c.plans.every(p => isInvented(p.kind))); } } else old++; }
  assert.ok(own > old * 1.5, `${own} and ${old}`); assert.ok(old > 2, `${old}`); assert.equal(round, 3);
});

test('it is invented in small pieces, so that no picture has to wait', () => {
  // Counted and not timed, so that it is the same on every computer: how often the bench is asked whether something fits. A thousand questions are about a millisecond.
  const most: number[] = []; let pieces = 0; for (let s = 500; s < 560; s++) { const g = inventing(codeOf(order(s))); let top = 0; for (;;) { const was = asks.all, r = g.next(); pieces++; top = Math.max(top, asks.all - was); if (r.done) break; } most.push(top); } most.sort((a, b) => a - b);
  assert.ok(pieces > 1000, `${pieces}`); assert.ok(most[most.length - 1] < 2500, `${most.slice(-5)}`);
});
