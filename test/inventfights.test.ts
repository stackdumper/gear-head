import assert from 'node:assert/strict';
import test from 'node:test';
import type { Invention, Order } from '../src/invent.ts';
import { codeOf, invent } from '../src/invent.ts';
import { NEEDS, clears, nimble, poise, steady } from '../src/inventbalance.ts';
import { Bench } from '../src/inventkit.ts';
import { softOf, facts } from '../src/inventread.ts';
import { setWorld } from '../src/land.ts';
import type { KindName } from '../src/robotplan.ts';
import { kindOf, softSides } from '../src/robotplan.ts';
import { crewsNear, tripOf } from '../src/robottrips.ts';
import { HALF, apart } from '../src/round.ts';
import { frame } from '../src/world.ts';
import type { Idea } from './robotplayer.ts';
import { bout, field, ramOnce, shootOnce } from './robotplayer.ts';

/** Fights with the robots that nobody designed: what the game says about one is true, and can be done. */
const order = (s: number, more: Partial<Order> = {}): Order => ({ seed: s * 7919 + 13, level: 1 + ((s * 7 + 3) % 5), country: (s * 5 + 1) % 9, family: s * 104729 + 7, role: 0, ...more });
const some = (from: number, n: number, more: Partial<Order> = {}) => Array.from({ length: n }, (_, k) => order(from + k, more)).map(o => invent(codeOf(o)));
const name = (i: Invention) => i.code as KindName, kind = (i: Invention) => kindOf({ kind: name(i) }), bomb = (i: Invention) => i.tools.some(t => t.id === 'bomb');
/** Those that fight on the ground, and have a soft side. */
const fighters = (from: number, n: number, more: Partial<Order> = {}) => some(from, n, more).filter(i => softSides(kind(i)).length && !bomb(i));

test('whoever fights on the ground has one soft side, and its tip names it', () => {
  let n = 0; for (const i of some(0, 80)) {
    const k = kind(i), soft = softSides(k); if (k.flies || i.order.level === 1) { assert.equal(soft.length, 0, i.code); continue; } n++; assert.equal(soft.length, 1, `${i.code}: ${soft}`); const [side] = soft, other = side === 'side' ? k.ram[2] : k.ram[1], own = side === 'side' ? k.ram[1] : k.ram[2];
    if (!bomb(i)) { assert.match(k.tip, side === 'side' ? /its sides, where it glows/ : /its back, where it glows/, i.code); } const f = facts({ parts: i.form.parts, ride: i.ride, tools: i.tools, mass: i.mass, high: i.high, side: i.side, tall: i.tall, dips: i.dips, level: i.order.level }); assert.equal(softOf(f)!.where, side);
    assert.ok(own >= 3 * k.ram[0] && own > 2 * other, `${i.code}: ${k.ram}`); assert.ok(k.thick![side === 'side' ? 1 : 2] >= 3 * k.thick![0], `${i.code}: ${k.thick}`);
  } assert.ok(n > 40, `${n}`);
});
for (const level of [2, 3, 4, 5]) test(`level ${level}: a ram where it is soft costs at least three times what its nose takes, and fire as well`, () => {
  const l = fighters(level * 20, 7, { level }).slice(0, 4), says: string[] = []; let nose = 0, soft = 0, front = 0, fire = 0; assert.ok(l.length > 2);
  for (const i of l) { const [side] = softSides(kind(i)), a = 1 - ramOnce(name(i), 'nose', level).left, b = 1 - ramOnce(name(i), side, level).left; nose += a; soft += b; if (level > 2) { front += 1 - shootOnce(name(i), 'nose', level, { sec: 5 }).left; fire += 1 - shootOnce(name(i), side, level, { sec: 5 }).left; } says.push(`${i.code} nose ${a.toFixed(3)} ${side} ${b.toFixed(3)}`); if (level > 3) assert.ok(a < 0.08, `head on one gets nowhere: ${says[says.length - 1]}`); }
  assert.ok(soft > 3 * nose, says.join('; ')); if (level > 2) assert.ok(fire > 3 * front && fire > 0.04, `fire ${front.toFixed(3)} and ${fire.toFixed(3)}`);
});
/** At level 3 a good gun does it, or clever driving. */
const WAYS: [number, string, Idea, number][] = [[1, 'rammer', 'ram', 1], [2, 'rammer', 'soft', 2], [3, 'popgun-buggy', 'flank', 2], [4, 'Bullseye', 'flank', 2], [5, 'Bullseye', 'flank', 2]];
for (const [level, mach, idea, least] of WAYS) test(`level ${level} is beaten in two minutes by whoever does what the tip says, with a machine fit for it`, () => {
  const says: string[] = []; let won = 0; for (const i of (level > 1 ? fighters(level * 30, 9, { level }) : some(30, 3, { level })).slice(0, 4)) { let r = bout(name(i), mach, idea, { seed: 1 + (i.order.seed % 3) }); if (!r.won && level === 3) r = bout(name(i), 'rammer', 'soft', { seed: 1 + (i.order.seed % 3) }); says.push(`${i.code} ${r.won ? `${r.won.toFixed(0)} s` : `left ${r.left.toFixed(2)}`}`); if (r.won && ++won >= least) return; } assert.fail(says.join('; '));
});
test('a bomb on a pole goes off when it is shot at, and that is most of what its owner can take', () => {
  const i = some(0, 200, { level: 3 }).find(i => bomb(i) && kind(i).manner.does === 'bursts')!, s = field([name(i)], { gap: 60, company: 'peaceful' }); assert.ok(s.up()); s.run(1, { brake: true }); const { sim } = s.r, head = sim.rockets.heads[0]; assert.ok(head); sim.rockets.press('z'); s.run(0.5, { brake: true }); assert.ok(sim.rockets.gone.size > 0); assert.ok(s.r.left < 0.35, `${s.r.left}`); assert.match(kind(i).tip, /Shoot it while it is still far off/); s.sim.free();
});
test('near home nobody means harm, in any world', () => {
  let many = 0; for (const w of [1, 2, 3, 42, 77]) { setWorld(w); for (const c of crewsNear(0, 0, 840)) { if (c.level !== 1) continue; tripOf(c); for (const p of c.plans) { many++; const { does } = kindOf(p).manner; assert.ok(does === 'hauls' || does === 'follows' || does === 'tags' && !kindOf(p).reads, `world ${w}: ${kindOf(p).name} ${does}`); assert.ok(!kindOf(p).gun || !kindOf(p).reads, kindOf(p).name); } } } setWorld(1); assert.ok(many > 12, `${many}`);
});
test('whoever would fall over, dig in its nose or hardly turn is not let out', () => {
  let low = 0; for (const i of some(900, 90)) { if (i.ride.turns === 'flies') continue; const b = Object.create(Bench.prototype) as Bench; Object.defineProperty(b, 'parts', { value: i.form.parts }); const p = poise(b, i.ride), room = clears(b, i.ride, p); assert.ok(steady(p, i.ride), i.code); assert.ok(nimble(b, i.ride, p) >= NEEDS.nimble, i.code); assert.ok(room.rolls >= 0, `${i.code}: ${room.rolls}`); if (room.brakes < 0.2) { low++; assert.ok(kind(i).manner.tall || kind(i).manner.gentle, `${i.code} brakes too hard for its nose`); } } assert.ok(low > 5, `${low}`);
});
test('where the world comes round one of them fights on as anywhere else', () => {
  const [i] = fighters(60, 6, { level: 3 }); for (const z of [3000, 3400, 2600, 3800]) { const s = field([name(i)], { gap: 45, at: { x: HALF - 20, z }, world: 42 }); if (!s.up()) { s.sim.free(); continue; } let was = [s.r.x, s.r.z], jump = 0; s.run(12, { drive: 0.4 }, () => { jump = Math.max(jump, apart(s.r.x, s.r.z, was[0], was[1])); was = [s.r.x, s.r.z]; }); assert.ok(jump < 4, `it jumped by ${jump}`); assert.ok(s.r.far < 130, `${s.r.far}`); assert.ok(s.r.stirred); assert.ok(Math.abs(frame.x) > 1000); s.sim.free(); return; } assert.fail('no ground to stand on');
});
test('two machines that hang together come apart again, whatever the robot had in mind', () => {
  const [i] = fighters(39, 1, { level: 2 }), s = field([name(i)], { gap: 40, mach: 'popgun-buggy', seed: 4 }); assert.ok(s.up()); let run = 0, worst = 0, n = 0; s.run(40, () => ({ drive: 1, steer: Math.sin(Math.floor(n++ / 120)) * 0.3 }), () => { if (s.r.state !== 'about') return true; const v = s.sim.bodies[s.sim.m!.main].linvel(); run = s.r.far < 14 && Math.hypot(v.x - s.r.vx, v.z - s.r.vz) < 2 ? run + 1 / 120 : Math.max(0, run - 4 / 120); worst = Math.max(worst, run); }); assert.ok(worst < 18, `${worst.toFixed(0)} s`); s.sim.free();
});
