import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import type { Part, PartSpec } from '../src/build.ts';
import { Build, liftNeeded, spec } from '../src/build.ts';
import { jointHints, together } from '../src/controls.ts';
import { compile, pair } from '../src/drivetrain.ts';
import { face } from '../src/examples.ts';
import { FlightLog, HeightRecord } from '../src/flightlog.ts';
import { Glide, myMotors } from '../src/follow.ts';
import type { V3 } from '../src/math.ts';
import { isBooster } from '../src/rocketparts.ts';
import { standing } from '../src/rocketplace.ts';
import { capacity } from '../src/rockets.ts';
import type { Input } from '../src/sim.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { Strain } from '../src/strain.ts';
import { toughen } from '../src/toughness.ts';
import { passesOver } from '../src/trails.ts';
import { groundAt } from '../src/world.ts';
import { RAPIER } from './util.ts';

const up = (id: string, x: number, y: number, z = 0, n = 1, wide = 1, more: Partial<PartSpec> = {}) => standing(id, [x, y, z], [0, 1, 0], n, wide, more), y = face('y');
const release = (at: V3, rot: number, channel: 'x' | 'z') => spec('release', at, rot, { channel }), fire = { channel: 'fire' } as const;
const SIDES: [V3, number][] = [[[1, 0, 0], face('x')], [[-1, 0, 0], face('-x')], [[0, 0, 1], face('z')], [[0, 0, -1], face('-z')]];
/** A thick booster on a Release at each of so many sides of something this thick. */
const aside = (many: number, wide: number, low: number, n: number): PartSpec[] => SIDES.slice(0, many).flatMap(([d, rot]) => { const r = (wide + 1) / 2; return [release([d[0] * r, low + 4, d[2] * r], rot, 'x'), up('booster', d[0] * (r + 2), low, d[2] * (r + 2), n, 3, fire)]; });
interface Wish { nose?: boolean; chute?: 'top' | 'low'; loose?: boolean }
/** A cluster of large boosters, and on top of it two stages with nozzles. X drops the boosters, and Z the stage above. `loose`: they come off as five pieces instead of one. */
const stack = ({ nose, chute, loose }: Wish = {}): PartSpec[] => [
  ...(loose ? [up('booster', 0, 0, 0, 12, 3, fire), ...aside(4, 3, 0, 12)] : [-3, 0, 3].flatMap(a => [-2, 1].map(c => up('booster', a, 0, c, 12, 3, fire)))),
  ...(chute === 'low' ? [up('chute', loose ? 1 : 3, 12, 1)] : []), release([0, 12, 0], y, 'x'), up('nozzle', 0, 13, 0, 1, 1, { channel: 'a' }), up('tank', 0, 14, 0, 8), release([0, 22, 0], y, 'z'), up('nozzle', 0, 23, 0, 1, 1, { channel: 'b' }), up('tank', 0, 24, 0, 5), ...(chute === 'top' ? [up('chute', 0, 29)] : []), ...(nose ? [up('nosecone', 0, chute === 'top' ? 30 : 29)] : []),
];
const built = (list: PartSpec[]) => { const b = new Build(); for (const p of list) { const why = b.blocked(p); if (why) throw new Error(`${p.id} at ${p.pos}: ${why}`); b.place([p]); } return b; };
const on = (sim: Sim) => { const whole = sim.whole(); return new Set(sim.m!.parts.filter(p => whole[sim.m!.bodyOf.get(p.uid)!]).map(p => p.uid)); };
const followed = (sim: Sim, p: Part) => sim.m!.bodyOf.get(p.uid) === sim.m!.main;
/** Something of the lot is torn in two, as by a hard landing. */
const tear = (sim: Sim, a: Part, b: Part) => { sim.cuts.add(pair(a.uid, b.uid)); sim.reform(compile(sim.m!.parts, sim.cuts)); };
/** High up and on its way, with this much fuel left in each part. */
function aloft(list: PartSpec[], left: (p: Part) => number, high = 150) {
  const b = built(list), sim = new Sim(RAPIER); sim.spawn(compile(b.parts), [0, high, 0]); for (const p of b.parts) if (capacity(p)) sim.rockets.fuel.set(p.uid, capacity(p) * left(p)); for (const q of sim.bodies) q.setLinvel({ x: 2, y: 30, z: 0 }, true); sim.step(idle());
  const drop = (k: 'x' | 'z') => { assert.ok(sim.releases.press(k), `${k} lets go`); sim.step(idle()); }; return { b, sim, drop };
}
const WISHES: Wish[] = [false, true].flatMap(loose => [{ loose }, { loose, nose: true }, { loose, chute: 'top' as const }, { loose, chute: 'low' as const }]);
const FUELS: [string, (p: Part) => number][] = [['all spent', () => 0], ['some left below', p => (p.pos[1] < 13 && p.pos[1] >= 0 && isBooster(p.id) ? 0.2 : 0)], ['some left in the middle', p => (p.id === 'tank' && p.n === 8 ? 0.4 : 0)], ['full above', p => (p.id === 'tank' ? 1 : 0)]];

test('after a stage is dropped the game goes on with the piece in front, whatever fuel, nose or parachute there is', () => {
  for (const w of WISHES) for (const [name, fuel] of FUELS) {
    const { b, sim, drop } = aloft(stack(w), fuel), says = `${JSON.stringify(w)}, ${name}`, top = b.parts.find(p => p.id === 'tank' && p.n === 5)!, low = b.parts.filter(p => isBooster(p.id)); drop('x'); assert.ok(followed(sim, top), `${says}: first release`); assert.ok(low.every(p => !on(sim).has(p.uid)));
    for (let i = 0; i < 60; i++) sim.step(idle()); drop('z'); assert.ok(followed(sim, top), `${says}: second release`); if (!w.loose) { tear(sim, low[0], low[2]); assert.ok(followed(sim, top), `${says}: torn`); } sim.free();
  }
});
test('a dropped stage that lands, breaks or opens its parachute changes nothing', () => {
  for (const [w, fuel] of [[{ chute: 'low' }, () => 0], [{}, FUELS[1][1]], [{ loose: true }, () => 0], [{ nose: true }, FUELS[2][1]]] as [Wish, (p: Part) => number][]) {
    const { b, sim, drop } = aloft(stack(w), fuel), top = b.parts.find(p => p.id === 'tank' && p.n === 5)!, low = b.parts.filter(p => isBooster(p.id)); drop('x'); drop('z'); sim.bodies[sim.m!.main].setLinvel({ x: 0, y: 130, z: 0 }, true); let down = false, n = 0;
    for (let i = 0; i < 14 / H && !(down && n > 120); i++) { sim.step(idle()); assert.equal(sim.releases.landed(H), null, 'nobody threw it'); assert.ok(followed(sim, top), `${JSON.stringify(w)} after ${(i * H).toFixed(1)} s`); const t = sim.bodies[sim.m!.bodyOf.get(low[0].uid)!].worldCom(); if (t.y - groundAt(t.x, t.z) < 10) { down = true; n++; } if (n === 30 && !w.loose) tear(sim, low[0], low[2]); }
    assert.ok(down, 'the boosters are down'); assert.ok(sim.bodies[sim.m!.main].worldCom().y > 100, 'and the rest is not'); sim.free();
  }
});
test('boosters at the sides fall away, and the middle stays the one that is followed', () => {
  for (const many of [1, 2, 4]) for (const nose of [false, true]) for (const left of [0, 0.3]) for (const core of [0, 0.5]) {
    const { b, sim, drop } = aloft([up('nozzle', 0, 0, 0, 1, 1, { channel: 'a' }), up('tank', 0, 1, 0, 14), ...(nose ? [up('nosecone', 0, 15)] : []), ...aside(many, 1, 1, 9)], p => (isBooster(p.id) ? left : core)), tank = b.parts[1], solids = b.parts.filter(p => isBooster(p.id)); drop('x');
    assert.equal(sim.bodies.length, many + 1); assert.ok(followed(sim, tank), `${many} at the sides, nose ${nose}, ${left} and ${core} left`); sim.reform(compile(sim.m!.parts, sim.cuts)); assert.ok(followed(sim, tank)); assert.deepEqual(myMotors(sim).map(q => q.part), [b.parts[0]], 'its readings are its own'); assert.ok(solids.length === many); sim.free();
  }
});
test('when the followed piece itself comes apart the choice is among its own pieces', () => {
  const { b, sim, drop } = aloft(stack({ chute: 'top', nose: true }), () => 0), find = (id: string, n?: number) => b.parts.find(p => p.id === id && (n === undefined || p.n === n))!, tank = find('tank', 5), low = b.parts.filter(p => isBooster(p.id)); drop('x'); drop('z');
  tear(sim, find('chute'), find('nosecone')); assert.ok(followed(sim, tank), 'a nose cone that comes off is only a loose bit'); tear(sim, tank, find('chute')); assert.ok(!low.some(p => on(sim).has(p.uid))); assert.ok(followed(sim, tank) || followed(sim, find('chute'))); sim.free();
});
test('it is the same with every strength, and when something gives way in a dropped stage by itself', () => {
  for (const step of ['off', 'sturdy', 'realistic'] as const) {
    const { b, sim, drop } = aloft([...stack({ chute: 'low' }), spec('beam', [5, 6, 1], face('x'), { n: 8 }), spec('ballast', [13, 6, 1], 0), spec('ballast', [13, 7, 1], 0)], () => 0), s = new Strain(sim, b.parts), top = b.parts.find(p => p.id === 'tank' && p.n === 5)!; toughen(s, step); let broke = 0; const go = (n: number) => { for (let i = 0; i < n; i++) { sim.step(idle()); if (s.after()) broke++; assert.ok(followed(sim, top), `${step}, ${broke} broken`); } }; go(5); drop('x'); drop('z'); sim.bodies[sim.m!.main].setLinvel({ x: 0, y: 130, z: 0 }, true);
    for (const q of sim.bodies) if (sim.bodies.indexOf(q) !== sim.m!.main) q.setLinvel({ x: 9, y: -60, z: 0 }, true); go(720); if (step === 'realistic') assert.ok(broke, 'the boosters broke up'); sim.free();
  }
});
const saved = (name: string) => { const b = new Build(); b.load(readFileSync(new URL(`./machines/${name}.json`, import.meta.url), 'utf8')); return b; };
test('a whole flight of a cluster with stages: the record and the landing are those of the last stage', () => {
  // The parachute sits on the boosters, and the first stage is dropped with fuel left: that goes up with a bang on the ground, long after everything else is spent.
  for (const plain of [true, false]) {
    let b = saved('cluster'); if (plain) { b = Build.of(b.parts.filter(p => p.id !== 'nosecone' && p.id !== 'chute')); b.place([up('chute', 4, 15, 2)]); } const sim = new Sim(RAPIER), log = new FlightLog(), last = b.parts.find(p => p.id === 'tank')!, first = b.parts.find(p => p.id === 'widetank' && p.wide === 5)!;
    sim.spawn(compile(b.parts), [0, liftNeeded(b.parts) + 0.03, 0]); let top = 0, bang = 0, end: { t: number; high: number } | null = null; const keys = (t: number): Partial<Input> => ({ a: t > 5 && t < 6.5 ? 1 : t > 11 && t < 12.5 ? -1 : 0, b: t > 12.5 && t < 14 ? 1 : 0, c: t > 23 && t < 24.5 ? 1 : 0 });
    for (let i = 0; i < 150 / H && !(end && bang); i++) {
      const t = i * H; if (i === 120) assert.equal(sim.rockets.press('x'), 6); sim.step({ ...idle(), ...keys(t) }); const o = sim.bodies[sim.m!.main], c = o.worldCom(), v = o.linvel(); top = Math.max(top, c.y); if (!bang && sim.rockets.gone.has(first.uid)) bang = t; assert.ok(on(sim).has(last.uid), `${t.toFixed(1)} s, ${plain ? 'plain' : 'with a nose'}`);
      const e = log.update(H, [c.x, c.y, c.z], groundAt(c.x, c.z), Math.hypot(v.x, v.y, v.z), sim.rockets.pushing); if (e) { assert.ok(!end, 'told once'); end = { t, high: e.high }; }
    }
    assert.ok(bang > 30, `the first stage went up after ${bang} s`); assert.ok(end, 'the last stage landed'); assert.ok(Math.abs(end.high - top) < 20, `${end.high} of ${top}`); assert.ok(top > 1000, `${top}`); sim.free();
  }
});
test('whoever drives is what it is about, however heavy the boosters are', () => {
  const { b, sim, drop } = aloft([[-5, 0], [0, 0], [5, 0], [0, 5], [5, 5]].map(([a, c]) => up('booster', a, 0, c, 15, 5, fire)).concat(release([0, 15, 0], y, 'x'), up('nozzle', 0, 16), up('tank', 0, 17, 0, 6), spec('seat', [0, 23, 0], 0)), () => 0), seat = b.parts.at(-1)!; drop('x'); assert.ok(followed(sim, seat)); sim.reform(compile(sim.m!.parts, sim.cuts)); assert.ok(followed(sim, seat)); sim.free();
});
test('a long piece that comes to stand on its end has landed too', () => {
  const log = new FlightLog(); let told = 0; const go = (h: number, speed: number, pushed: boolean, n: number) => { for (let i = 0; i < n; i++) if (log.update(H, [0, h, 0], 0, speed, pushed)) told++; }; go(9, 20, true, 10); go(300, 90, true, 60); go(300, 0, false, 30); go(20, 0.05, true, 300); assert.equal(told, 0, 'hovering is not landing'); go(9.5, 0.05, false, 200); assert.equal(told, 1);
});
test('the height record is safe during the flight, and the message compares with the one from before', () => {
  let kept = 5577, writes = 0; const open = () => new HeightRecord(() => kept, n => { kept = n; writes++; }), one = open(); for (let h = 0; h <= 25287; h += 1) one.during(1 / 60, h); assert.ok(kept > 25200, `${kept}`); assert.ok(writes < 400, `${writes}`); assert.equal(one.before, 5577, 'the panel shows the old one on the way');
  const later = open(); assert.equal(later.before, kept, 'after a reload it is there'); one.during(0, 25287, true); assert.equal(kept, 25287); assert.deepEqual(one.end(25287), { had: 5577, best: true }); assert.equal(one.before, 25287);
  one.during(1, 300); assert.deepEqual(one.end(300), { had: 25287, best: false }); const other = open(); kept = 30000; other.during(1, 27000); assert.deepEqual(other.end(27000), { had: 30000, best: false }); assert.equal(kept, 30000, 'another page does not write over a higher one'); assert.deepEqual(one.end(9), { had: 30000, best: false });
  const log = new FlightLog(); log.update(H, [0, 9, 0], 0, 20, true); log.update(H, [0, 900, 0], 0, 20, true); log.update(H, [0, NaN, 0], 0, 20, true); assert.ok(Math.abs(log.end(false)!.high - 891) < 1);
});
test('a truck stays followed when its missile leaves, and so does a stand', () => {
  const b = saved('missile-truck'), sim = new Sim(RAPIER); sim.spawn(compile(b.parts), [0, liftNeeded(b.parts) + 0.03, 0]); const wheel = b.parts.find(p => p.id.startsWith('wheel'))!; for (let i = 0; i < 60; i++) sim.step(idle()); const was = sim.bodies.length; for (const k of ['x', 'z', 'v', 'fire'] as const) { sim.releases.press(k); sim.rockets.press(k); } for (let i = 0; i < 240; i++) { sim.step(idle()); assert.ok(on(sim).has(wheel.uid)); } assert.ok(sim.bodies.length > was); sim.free();
});
test('the camera glides over to another piece, and does not jump', () => {
  const g = new Glide(), one = compile([]), two = compile([]), dt = 1 / 60; let at = g.update(one, [0, 100, 0], [0, 60, 0], dt); assert.deepEqual(at, [0, 100, 0]); let y = 101, most = 0; at = g.update(one, [0, y, 0], [0, 60, 0], dt);
  for (let i = 0; i < 120; i++) { y++; const was = at; at = g.update(two, [0, y + 30, 0], [0, 60, 0], dt); most = Math.max(most, Math.abs(at[1] - was[1] - 1)); if (i === 20) g.shift(500, 0), at = [at[0], at[1], at[2]]; } assert.ok(most < 1, `${most} studs in one picture`); assert.ok(Math.abs(at[1] - y - 30) < 1e-9, 'and gets there'); assert.ok(Math.abs(at[0]) < 1e-9);
});
test('keys that do the same share their words, and slips about the ground stay away high up', () => {
  assert.deepEqual(together([['R F', 'throttle up, down'], ['X', 'light booster'], ['T G', 'throttle up, down'], ['Y H', 'throttle up, down'], ['V', 'light booster']]), [{ keys: ['R F', 'T G', 'Y H'], what: 'throttle up, down' }, { keys: ['X'], what: 'light booster' }, { keys: ['V'], what: 'light booster' }]);
  const { b, sim, drop } = aloft(stack(), () => 0), keys = () => jointHints(sim, [['R F', 'throttle up, down, climb'], ['L', 'strain']]).map(h => h.join(' ')); assert.ok(keys().includes('T G throttle up, down')); drop('x'); drop('z'); assert.deepEqual(keys(), ['R F climb', 'T G throttle up, down', 'L strain']); assert.ok(b.parts.length); sim.free();
  assert.ok(!passesOver(0) && !passesOver(20) && passesOver(200));
});
