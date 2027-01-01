import assert from 'node:assert/strict';
import test from 'node:test';
import type { PartSpec } from '../src/build.ts';
import { Build, dirOf, liftNeeded, spec } from '../src/build.ts';
import { compile, pair } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { STEPS, isGun } from '../src/gunparts.ts';
import { ROUNDS, gunFigures, gunsOf, muzzleSpeed, reloadTime, shellMass } from '../src/guns.ts';
import { massOf } from '../src/balance.ts';
import type { V3 } from '../src/math.ts';
import { ROTS, axisOf, qmul, qrot } from '../src/math.ts';
import { PARTS, orientations } from '../src/parts.ts';
import { propose } from '../src/placement.ts';
import { RANGE_YAW, onRange } from '../src/rangeground.ts';
import { numberOf, setWorld } from '../src/land.ts';
import { FARS, PAD, landedOn, padsNow } from '../src/pads.ts';
import { FlightLog } from '../src/flightlog.ts';
import { comesOff, motorFacts, planOf } from '../src/rocketfacts.ts';
import { NOZZLES, ROCKET_STEPS, WARHEADS, longOf, wideOf } from '../src/rocketparts.ts';
import { standing, tailOf } from '../src/rocketplace.ts';
import { heldBy } from '../src/release.ts';
import { bangOf, burnTime, capacity, middle, thrustOf } from '../src/rockets.ts';
import type { Input } from '../src/sim.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { groundAt } from '../src/world.ts';
import { RAPIER } from './util.ts';
import { readFileSync } from 'node:fs';

const x = face('x'), y = face('y'), W = (1 << 16) | 0xffff, UP = 100, NEW = [...STEPS.gun, ...STEPS.barrel, ...Object.values(ROCKET_STEPS).flat(), 'nosecone', 'chute', 'fin'];
const built = (list: PartSpec[]) => { const b = new Build(); for (const p of list) { const why = b.blocked(p); if (why) throw new Error(`${p.id} at ${p.pos}: ${why}`); b.place([p]); } return b; };
const says = (list: PartSpec[]) => compile(built(list).parts).notes.map(n => n.text).join('|');
const GUNS: Record<string, [barrel: string | null, long: number]> = { machinegun: [null, 3], autocannon: ['lightbarrel', 2], breech: ['barrel', 2], heavybreech: ['heavybarrel', 3] };
const gun = (id: string, n = 5, extra: Partial<PartSpec> = {}) => [...[0, 1, 2, 3, 4].map(i => spec('ballast', [i, 0, 0], 0)), spec(id, [0, 1, 0], x, extra), ...(GUNS[id][0] ? [spec(GUNS[id][0]!, [GUNS[id][1], 1, 0], x, { n })] : [])];
function out(list: PartSpec[], floor = true, high = 0) {
  const b = built(list), sim = new Sim(RAPIER), m = compile(b.parts); if (floor) sim.world.createCollider(RAPIER.ColliderDesc.cuboid(1500, 1, 1500).setTranslation(0, UP - 1, 0).setCollisionGroups(W)); sim.world.step();
  sim.spawn(m, [0, UP + high + liftNeeded(b.parts) + 0.02, 0]); return { b, m, sim, step: (n = 1, fire = false) => { for (let i = 0; i < n; i++) { if (fire) sim.guns.fire('fire'); sim.step(idle()); } } };
}
const push = (sim: Sim, k: 0 | 1 | 2 = 0) => sim.bodies.reduce((t, b) => { const v = b.linvel(); return t + [v.x, v.y, v.z][k] * b.mass(); }, 0);
const fin = (a: number) => orientations(PARTS.fin).find(r => axisOf(ROTS[r][0]) === a && axisOf(ROTS[r][2]) === 0)!;
const fins = ([X, Y, Z]: V3) => [spec('fin', [X, Y + 1, Z], fin(1)), spec('fin', [X, Y - 1, Z], fin(1)), spec('fin', [X, Y, Z + 1], fin(2)), spec('fin', [X, Y, Z - 1], fin(2))];
/** A missile on a Release at its tail, on a stand. */
const missile = (tail: V3 | null = [2, 3, 0], tune = 0) => [spec('beam', [0, 0, 0], y, { n: 4 }), spec('ballast', [-1, 0, 0], 0), spec('ballast', [0, 0, 1], 0), spec('ballast', [0, 0, -1], 0), spec('release', [1, 3, 0], x), spec('booster', [2, 3, 0], x, { n: 3 }), spec('beam', [5, 3, 0], x, { n: 2 }), spec('warhead', [7, 3, 0], x, { tune }), ...(tail ? fins(tail) : [])];
const go = (sim: Sim) => { sim.releases.press('x'); sim.rockets.press('x'); };

test('today\'s guns are what they were', () => {
  const v = [0, 2, 4, 6].map(tune => +muzzleSpeed({ tune }, 5).toFixed(2)); assert.deepEqual(v, [76.38, 114.87, 158.11, 210.82]); assert.deepEqual([0, 2, 4, 7].map(tune => +reloadTime({ tune }).toFixed(3)), [2.2, 2.575, 3.175, 3.7]); assert.equal(shellMass({ tune: 1 }), 0.5);
});
test('from the first gun to the last everything grows but the rate of fire', () => {
  const f = STEPS.gun.map(id => { const m = compile(built(gun(id, 7, { tune: PARTS[id].tune ? PARTS[id].tune!.names.length - 1 : undefined })).parts); assert.deepEqual(m.notes, [], id); return gunFigures(m, gunsOf(m)[0], massOf); });
  for (let i = 1; i < f.length; i++) for (const k of ['push', 'mass', 'reload', 'blast'] as const) assert.ok(f[i][k] > f[i - 1][k], `${k} of ${STEPS.gun[i]}`);
});
test('holding the key fires steadily, and all the kicks together are the push of all the rounds', () => {
  for (const [id, want] of [['machinegun', 20], ['autocannon', 8]] as const) {
    const { sim, step, m, b } = out([...gun(id), ...[0, 1, 2, 3, 4].map(i => spec('ballast', [i, 2, 0], 0))], false); step(1); // the kick goes through the middle, so it does not tip
    let shots = 0, sum = 0, gone = 0; const p = b.parts.find(q => q.id === id)!, g = gunsOf(m)[0], j = shellMass(p) * muzzleSpeed(p, g.length); for (const body of sim.bodies) body.setLinearDamping(0);
    for (let i = 0; i < 240; i++) { const was = sim.guns.shots; step(1, true); if (sim.guns.shots > was) shots++; } step(6); gone = -push(sim); sum = shots * j; assert.ok(Math.abs(shots - want) <= 1, `${id}: ${shots} shots`); assert.ok(Math.abs(gone - sum) < sum * 0.04, `${id}: ${gone.toFixed(1)} of ${sum.toFixed(1)}`); assert.equal(sim.guns.shells.length, 0, 'no bodies for these'); sim.free();
  }
});
test('a round hands its push to what it strikes, and nothing is too thin for it', () => {
  const { sim, step } = out(gun('autocannon', 5, { tune: 0 })); step(20); const body = sim.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(30, UP + 1.65, 0).setGravityScale(0)); sim.world.createCollider(RAPIER.ColliderDesc.cuboid(0.02, 1.5, 1.5).setMass(2).setCollisionGroups(W), body); step(1, true);
  for (let i = 0; i < 60; i++) step(); const j = 0.1 * muzzleSpeed({ id: 'autocannon', tune: 0 }, 5), v = body.linvel().x * 2; assert.ok(Math.abs(v - j) < j * 0.08, `${v} of ${j}`); assert.equal(sim.guns.rounds.length, 0); sim.free();
});
test('one small round does nothing to a lantern, but many do', () => {
  const b = built(gun('machinegun')), sim = new Sim(RAPIER), l = [...(sim.breaks as unknown as { cells: Map<number, { kind: string; x: number; y: number; z: number }[]> }).cells.values()].flat().find(s => s.kind === 'lantern')!; sim.spawn(compile(b.parts), [l.x - 24, l.y + 0.4 + Math.max(0, groundAt(l.x - 24, l.z) - l.y), l.z]);
  const lit = () => !sim.breaks.news.some(n => n.kind === 'lantern'); sim.guns.fire('fire'); for (let i = 0; i < 60; i++) sim.step(idle()); assert.ok(lit()); for (let i = 0; i < 300 && lit(); i++) { sim.guns.fire('fire'); sim.step(idle()); } assert.ok(!lit()); sim.free();
});
test('eight machine guns never have more than a handful of rounds in the air for long', () => {
  const { sim, step } = out([...[-3, -2, -1, 0, 1, 2, 3].flatMap(z => [spec('ballast', [0, 0, z], 0), spec('machinegun', [0, 1, z], x)])], false); let most = 0; for (let i = 0; i < 1200; i++) { step(1, true); most = Math.max(most, sim.guns.rounds.length); } assert.ok(most <= ROUNDS); step(700); assert.equal(sim.guns.rounds.length, 0); sim.free();
});
/** A rocket part lying along X, its tail at this cell. */
const lying = (id: string, X: number, Y: number, Z: number, n = 1, wide = 1, more: Partial<PartSpec> = {}) => standing(id, [X, Y, Z], [1, 0, 0], n, wide, more), upright = (id: string, Y: number, n = 1, wide = 1, more: Partial<PartSpec> = {}) => standing(id, [0, Y, 0], [0, 1, 0], n, wide, more);
const saved = (name: string) => { const b = new Build(); b.load(readFileSync(new URL(`./machines/${name}.json`, import.meta.url), 'utf8')); return b; };
/** Out on the real deck, with keys that depend on the moment. */
function flight(name: string, sec: number, keys: (t: number, sim: Sim) => { input?: Partial<Input>; press?: 'x' | 'v' | 'z' }, seen?: (t: number, sim: Sim) => void) {
  const b = saved(name), sim = new Sim(RAPIER), m = compile(b.parts); sim.spawn(m, [0, liftNeeded(b.parts) + 0.03, 0]); for (let i = 0; i < sec / H; i++) { const k = keys(i * H, sim); if (k.press) { sim.releases.press(k.press); sim.rockets.press(k.press); } sim.step({ ...idle(), ...k.input }); seen?.(i * H, sim); } return { b, m, sim };
}
const mass = (sim: Sim) => sim.bodies.reduce((t, b) => t + b.mass(), 0), full = (t: number): { input: Partial<Input> } => ({ input: { a: t < 1.2 ? 1 : 0 } });

test('every family grows in clear steps, and any size between tiny and huge can be built', () => {
  const t = ROCKET_STEPS.nozzle.map(id => NOZZLES[id].thrust); assert.ok(t.every((v, i) => !i || v >= t[i - 1] * 2 && v <= t[i - 1] * 10), `${t}`); assert.ok(NOZZLES.smallnozzle.speed > NOZZLES.nozzle.speed, 'the gentle one sips');
  const all = [1, 3, 5].flatMap(w => Array.from({ length: 15 }, (_, i) => capacity({ ...spec('booster', [0, 0, 0], x, { n: i + 1 }), high: w, wide: w }))).sort((a, b) => a - b); assert.ok(all.at(-1)! / all[0] > 300); assert.ok(all.every((v, i) => !i || v / all[i - 1] <= 2.01), 'no gap is wider than double');
});
test('a booster gives exactly the thrust on its card for as long as it says, and only once', () => {
  const { sim, step, b } = out([lying('booster', 0, 1, 0, 3), ...[3, 4, 5, 6, 7, 8, 9, 10].map(i => spec('ballast', [i, 1, 0], 0))], false), p = b.parts[0]; for (const o of sim.bodies) o.setLinearDamping(0); step(1); const was = push(sim); assert.equal(sim.rockets.press('x'), 1); step(120); const got = push(sim) - was; assert.ok(Math.abs(got - thrustOf(p)) < thrustOf(p) * 0.03, `${got} in a second of ${thrustOf(p)}`);
  let t = 1; while (sim.rockets.lit.size && t < 9) { step(); t += H; } assert.ok(Math.abs(t - burnTime(p)) < 0.05, `${t} s`); assert.equal(sim.rockets.left(p), 0); assert.equal(sim.rockets.press('x'), 0, 'burnt out'); sim.free();
});
test('a nozzle pushes and empties its tank as its card says, and the rocket gets lighter by just that much', () => {
  const { sim, m, b } = out([lying('nozzle', 0, 1, 0), lying('tank', 1, 1, 0, 6), ...[7, 8, 9, 10, 11].map(i => spec('ballast', [i, 1, 0], 0))], false, 400), p = b.parts[0], f = motorFacts(p, m), before = mass(sim); sim.rockets.lever.a = 1; const go = (n: number) => { for (let i = 0; i < n; i++) sim.step({ ...idle(), a: 1 }); }; go(30); const was = push(sim), had = sim.rockets.left(b.parts[1]), com = sim.bodies[0].localCom().x; go(120);
  assert.ok(Math.abs(push(sim) - was - f.thrust) < f.thrust * 0.05, `${push(sim) - was}`); assert.ok(Math.abs((had - sim.rockets.left(b.parts[1])) * f.fuel - f.use) < f.use * 0.02, `${(had - sim.rockets.left(b.parts[1])) * f.fuel} ${f.use}`); let t = 1.25; while (sim.rockets.left(b.parts[1]) > 0 && t < 20) { go(1); t += H; } assert.ok(Math.abs(t - f.burn) < 0.2, `${t} s, not ${f.burn}`); go(12);
  assert.ok(Math.abs(before - mass(sim) - f.fuel) < 0.02, `${before - mass(sim)} of ${f.fuel}`); assert.ok(sim.bodies[0].localCom().x > com + 0.05, 'the weight moves away from the empty tank'); assert.equal(sim.rockets.jets().length, 0); sim.free();
});
test('nozzles share the fuel of everything on the same piece, and a Release keeps it apart', () => {
  const list = [lying('nozzle', 0, 1, 0), lying('tank', 1, 1, 0, 4), spec('beam', [5, 1, 0], x, { n: 3 }), lying('tank', 8, 1, 0, 4)], { sim, b } = out(list, false); for (let i = 0; i < 240; i++) sim.step({ ...idle(), a: 1 }); assert.ok(sim.rockets.left(b.parts[3]) < 0.9, 'through the beam too'); assert.ok(Math.abs(sim.rockets.left(b.parts[1]) - sim.rockets.left(b.parts[3])) < 1e-6); sim.free();
  const apart = compile(built([list[0], list[1], spec('release', [5, 1, 0], x), lying('tank', 6, 1, 0, 4)]).parts); assert.ok(Math.abs(motorFacts(apart.parts[0], apart).fuel - capacity(list[1])) < 1e-9); const pair = compile(built([...list, lying('nozzle', 0, 2, 0), lying('tank', 1, 2, 0, 4)]).parts), one = motorFacts(pair.parts[0], pair); assert.equal(one.share, 2); assert.ok(Math.abs(one.burn - (3 * one.fuel / 3) / (2 * one.use)) < 1e-9);
});
test('a jet aimed at its own machine pushes nothing, and one aimed at something else gives it the push', () => {
  // A nozzle blows at a plate that hangs on the same frame, a stud behind it.
  const own = [lying('booster', 0, 1, 0, 4), spec('beam', [-2, 2, 0], x, { n: 6 }), spec('panel', [-2, 1, 0], 0, { n: 1 }), spec('ballast', [3, 3, 0], 0)], plate = built(own.map(p => (p.id === 'panel' ? spec('ballast', [-2, 1, 0], 0) : p))), { sim, step } = out(plate.parts.map(({ uid: _, ...p }) => p), false); step(1); sim.rockets.press('x'); const was = push(sim); step(120); const got = Math.abs(push(sim) - was), free = thrustOf(plate.parts[0]); assert.ok(got < free * 0.45, `${got}`); sim.free();
  const shove = (far: number) => { const { sim, step } = out([lying('booster', 0, 1, 0, 2), ...[2, 3, 4, 5, 6, 7].map(i => spec('ballast', [i, 1, 0], 0))], false); step(1); const at = sim.bodies[0].translation(), crate = sim.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(at.x - 1.5 - far, at.y + 1.5, at.z)); sim.world.createCollider(RAPIER.ColliderDesc.cuboid(1, 1, 1).setMass(20).setCollisionGroups(W), crate); sim.world.step(); sim.rockets.press('x'); const a = push(sim); step(60); const v = -crate.linvel().x * 20, mine = push(sim) - a; sim.free(); return { v, mine }; };
  const near = shove(1.5), mid = shove(4), none = shove(14); assert.ok(near.v > mid.v && mid.v > 5, `${near.v} ${mid.v}`); assert.ok(none.v < 1); assert.ok(near.v <= near.mine * 1.03, `never more than the thrust: ${near.v} of ${near.mine}`);
});
test('pushing against itself a machine gets nowhere, whatever it is built like', () => {
  // The mouth is blocked by a solid block of its own: no net push, until that is burnt off.
  const { sim, step, b } = out([spec('ballast', [0, 1, 0], 0), lying('booster', 1, 1, 0, 4), ...[5, 6, 7, 8].map(i => spec('ballast', [i, 1, 0], 0))], false); step(1); sim.rockets.press('x'); const was = push(sim); step(30); assert.ok(Math.abs(push(sim) - was) < 2, `${push(sim) - was}`); assert.equal(sim.bodies.length, 1); step(60); assert.equal(sim.bodies.length, 2, 'burnt off'); assert.ok(sim.m!.bodyOf.get(b.parts[0].uid) !== sim.m!.bodyOf.get(b.parts[1].uid)); step(60); const main = sim.bodies[sim.m!.bodyOf.get(b.parts[1].uid)!]; assert.ok(main.linvel().x > 1); sim.free();
});
test('solids in line make stages by themselves', () => {
  const { sim, step, b } = out([lying('booster', 0, 1, 0, 2), lying('booster', 2, 1, 0, 2, 1, { channel: 'v' }), ...[4, 5, 6].map(i => spec('ballast', [i, 1, 0], 0))], false), [one, two] = b.parts; step(1); sim.rockets.press('x'); step(Math.round((burnTime(one) - 0.1) / H)); assert.ok(sim.rockets.lit.has(one.uid) && !sim.rockets.lit.has(two.uid)); step(Math.round(0.2 / H)); assert.ok(sim.rockets.lit.has(two.uid), 'burnt through'); assert.equal(sim.bodies.length, 2); step(Math.round((burnTime(two) + 0.2) / H)); assert.equal(sim.rockets.left(two), 0); sim.free();
});
test('a full tank goes up when it is hit hard, an empty one does not', () => {
  const hit = (fuel: number, j: number) => { const { sim, step, b } = out([upright('tank', 0, 6), spec('ballast', [1, 0, 0], 0)]), p = b.parts[0]; step(80); sim.rockets.fuel.set(p.uid, capacity(p) * fuel); sim.rockets.felt(p.uid, j); step(3); const r = { gone: sim.rockets.gone.has(p.uid), leaks: sim.rockets.leaks.size > 0, size: sim.guns.news.find(n => n.kind === 'blast')?.size ?? 0 }; step(300); const left = sim.rockets.left(p); sim.free(); return { ...r, left }; };
  const whole = hit(1, 200), some = hit(0.3, 200), none = hit(0, 200), tap = hit(1, 20); assert.ok(whole.gone && some.gone && !none.gone); assert.ok(whole.size > some.size && some.size > 0, `${whole.size} ${some.size}`); assert.ok(!tap.gone && tap.leaks && tap.left < 0.95, 'a small hole leaks'); assert.ok(bangOf(8) > bangOf(1));
});
test('the first rocket goes up as high as the bench says and comes down gently', () => {
  let top = 0, low = 99; const log = new FlightLog(), ends: number[] = [], { b, m, sim } = flight('rocket-first', 45, full, (t, sim) => { const c = sim.bodies[sim.m!.main].worldCom(), v = sim.bodies[sim.m!.main].linvel(), g = groundAt(c.x, c.z); top = Math.max(top, c.y); if (t > 20 && c.y - g < 9) low = Math.min(low, v.y); const e = log.update(H, [c.x, c.y, c.z], g, Math.hypot(v.x, v.y, v.z), sim.rockets.pushing); if (e) ends.push(e.high); });
  const p = planOf(m)!; assert.ok(p.upright && p.lifts > 1.5 && p.aside < 0.01); assert.ok(Math.abs(top - p.high[1]) < p.high[1] * 0.15, `${top}, not ${p.high[1]}`); assert.ok(low > -9, `${low}`); assert.equal(sim.rockets.open.size, 1); assert.equal(sim.rockets.gone.size, 0); assert.ok(ends.length === 1 && Math.abs(ends[0] - top) < 9, `${ends} ${top}`); assert.equal(b.parts.length, 8); sim.free();
});
test('two stages go far higher than the first one alone', () => {
  let top = 0, pieces = 1; const { m, sim } = flight('rocket-two-stage', 25, t => ({ input: { a: t < 1.2 ? 1 : 0, b: t > 6.1 && t < 7.3 ? 1 : 0 } }), (_, sim) => { top = Math.max(top, sim.bodies[sim.m!.main].worldCom().y); pieces = sim.bodies.length; }), p = planOf(m)!; assert.equal(p.stages.length, 2); assert.ok(p.high[1] > p.high[0] * 1.6); assert.ok(Math.abs(top - p.high[1]) < p.high[1] * 0.2, `${top}, not ${p.high[1]}`); assert.equal(pieces, 2); sim.free();
});
test('boosters at the sides fall away when they are let go', () => {
  let top = 0; const { m, sim } = flight('rocket-boosters', 20, t => ({ input: { a: t < 1.2 ? 1 : 0 }, press: Math.abs(t - 0.5) < H / 2 ? 'x' : Math.abs(t - 5.6) < H / 2 ? 'z' : undefined }), (_, sim) => { top = Math.max(top, sim.bodies[sim.m!.main].worldCom().y); }), p = planOf(m)!; assert.equal(p.stages.length, 2); assert.equal(sim.bodies.length, 3); assert.ok(Math.abs(top - p.high[1]) < p.high[1] * 0.25, `${top}, not ${p.high[1]}`); sim.free();
});
test('the platform hovers where its throttle is left, and lands on its feet', () => {
  // A pilot with two keys: R when it sinks too fast, F when it climbs too fast.
  let hung = 0, hard = 0, was = 0; const { sim } = flight('rocket-platform', 17, (t, sim) => { const o = sim.bodies[0], h = o.translation().y, v = o.linvel().y, want = t < 3 ? 2 : t < 6.5 ? (8 - h) * 0.5 : Math.max(-3, -0.4 - h * 0.3), e = want - v; return { input: { a: t > 14 || t > 9 && h < 0.3 ? -1 : e > 0.35 ? 1 : e < -0.35 ? -1 : 0 } }; }, (t, sim) => { const o = sim.bodies[0], h = o.translation().y, v = o.linvel().y; if (t > 3.5 && t < 6.5 && h > 4) hung += H; if (t > 6.5) hard = Math.max(hard, v - was); was = v; });
  const o = sim.bodies[0], up = qrot(sim.pose(0).q, [0, 1, 0]); assert.ok(hung > 2.5, `${hung}`); assert.ok(up[1] > 0.97, `${up}`); assert.ok(Math.hypot(o.linvel().x, o.linvel().y, o.linvel().z) < 0.5); assert.ok(hard < 5, `${hard}`); assert.ok(o.translation().y < 2); assert.ok(sim.rockets.left(sim.rockets.tanks[0]) > 0.02); sim.free();
});
test('a rocket car drives off on its nozzles alone', () => {
  let fast = 0; const { sim } = flight('rocket-car', 4, t => ({ input: { drive: t > 0.5 ? 1 : 0 } }), (_, sim) => { const v = sim.bodies[sim.m!.main].linvel(); fast = Math.max(fast, Math.hypot(v.x, v.z)); }); assert.ok(fast > 20, `${fast}`); sim.free();
});
test('a nose cone lowers the drag, and a nozzle that swivels keeps a rocket without fins straight', () => {
  const body = [upright('nozzle', 0), upright('tank', 1, 8)], a = planOf(compile(built(body).parts))!, b = planOf(compile(built([...body, upright('nosecone', 9, 2)]).parts))!; assert.ok(b.high[1] > a.high[1] * 1.1, `${b.high[1]} ${a.high[1]}`);
  const lean = (tune: number) => { const { sim } = out([upright('nozzle', 0, 1, 1, { tune }), upright('tank', 1, 8), upright('nosecone', 9, 2)]); let most = 0; for (let i = 0; i < 400; i++) { sim.step({ ...idle(), a: i > 30 ? 1 : 0 }); most = Math.max(most, Math.acos(Math.min(1, qrot(sim.pose(0).q, [0, 1, 0])[1]))); } sim.free(); return most; }; const held = lean(1), bare = lean(0); assert.ok(held < 0.2, `${held}`); assert.ok(bare > held * 1.5, `${bare} ${held}`);
});
test('a missile with fins flies the way it points, and one without wanders', () => {
  const worst = (tail: V3 | null) => { const list = missile(tail), { sim, step, b } = out(list, false, 250), a = 0.6; step(1); sim.bodies[0].setRotation({ x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2) }, true); const uid = b.parts.find(p => p.id === 'warhead')!.uid; go(sim); let most = 0; for (let i = 0; i < 420; i++) { step(); if (i < 90) continue; const k = sim.m!.bodyOf.get(uid)!, v = sim.bodies[k].linvel(), f = qrot(sim.pose(k).q, [1, 0, 0]); most = Math.max(most, Math.acos(Math.min(1, (f[0] * v.x + f[1] * v.y + f[2] * v.z) / Math.hypot(v.x, v.y, v.z)))); } sim.free(); return most; };
  const good = worst([2, 3, 0]), bare = worst(null), ahead = worst([6, 3, 0]); assert.ok(good < 0.15, `with fins ${good}`); assert.ok(bare > good * 2, `without ${bare}, with ${good}`); assert.ok(ahead > 1.2, `fins in front ${ahead}`);
});
test('the bench says what is wrong with a gun or a rocket', () => {
  assert.equal(says(missile()), ''); assert.match(says(missile(null)), /lean over\. Put Fins/); assert.match(says(missile([6, 3, 0])), /too far forward/);
  assert.match(says([...missile(), spec('ballast', [5, 4, 0], 0)]), /fly in circles/); assert.match(says([spec('ballast', [0, 0, 0], 0), lying('booster', 1, 0, 0)]), /pushes nothing until that is burnt off/); assert.match(says([upright('nozzle', 0), spec('ballast', [0, 1, 0], 0)]), /nothing to burn/); assert.match(says([upright('tank', 0, 3)]), /No nozzle drinks/);
  assert.match(says(gun('autocannon').slice(0, -1)), /Put a Light barrel/); assert.match(says([...gun('autocannon').slice(0, -1), spec('barrel', [2, 1, 0], x)]), /does not fit the autocannon.*Light barrel/); assert.match(says([...gun('breech').slice(0, -1), spec('heavybarrel', [2, 1, 0], x)]), /does not fit/);
  assert.match(says([spec('ballast', [0, 0, 0], 0), spec('heavybarrel', [0, 1, 0], x)]), /needs a Heavy breech/); assert.equal(says([...gun('machinegun'), spec('lightbarrel', [3, 1, 0], x)]), ''); const m = compile(built([...gun('machinegun'), spec('lightbarrel', [3, 1, 0], x, { n: 4 })]).parts); assert.equal(gunsOf(m)[0].length, 6);
});
test('a warhead goes off after a fall or on its key, but not when it is only set down', () => {
  const bomb = (high: number, tune = 0) => { const { sim, step, b } = out([spec('warhead', [0, 0, 0], y, { tune }), spec('beam', [0, 1, 0], y, { n: 3 })], true, high), p = b.parts[0]; step(60); if (high) for (const q of sim.bodies) q.setLinvel({ x: 0, y: -Math.sqrt(40 * high) * 0.7, z: 0 }, true); step(360); return { sim, step, p, went: sim.rockets.gone.has(p.uid) }; };
  const set = bomb(0); assert.ok(!set.went); set.sim.rockets.press('z'); set.step(2); assert.ok(set.sim.rockets.gone.has(set.p.uid)); assert.ok(set.sim.guns.news.some(n => n.kind === 'blast')); set.step(200); assert.ok(set.sim.bodies.every(b => Number.isFinite(b.translation().y))); set.sim.free();
  const far = bomb(20), deaf = bomb(20, 1); assert.ok(far.went); assert.ok(!deaf.went); far.sim.free(); deaf.sim.free();
});
test('one warhead sets off the next, and a rocket that goes off comes apart', () => {
  const { sim, step, b } = out([...missile(), spec('ballast', [12, 0, 0], 0), spec('warhead', [12, 1, 0], y)].slice(0, -2)); step(80); const uid = b.parts.find(p => p.id === 'warhead')!.uid, main = sim.m!.bodies[sim.m!.main].length; go(sim); step(20); sim.rockets.press('z'); step(3); assert.ok(sim.rockets.gone.has(uid)); assert.ok(sim.bodies.length > 5, `${sim.bodies.length} pieces`); assert.equal(sim.m!.bodies[sim.m!.main].length, main - 7, 'the stand stays whole'); sim.free();
  const two = out([spec('ballast', [0, 0, 0], 0), spec('warhead', [0, 1, 0], y, { channel: 'v' }), spec('beam', [1, 0, 0], x, { n: 1 }), spec('warhead', [1, 1, 0], y)]); two.step(80); two.sim.rockets.press('v'); two.step(6); assert.equal(two.sim.rockets.gone.size, 2); two.sim.free();
});
test('a missile from the firing line brings the brick tower down', () => {
  const b = built(missile()), sim = new Sim(RAPIER), [X, Z] = onRange(20, -6), a = 0.72; sim.roam.ready(X, Z); sim.spawn(compile(b.parts), [X, groundAt(X, Z) + 3, Z], RANGE_YAW); const q = qmul([0, Math.sin(RANGE_YAW / 2), 0, Math.cos(RANGE_YAW / 2)], [0, 0, Math.sin(a / 2), Math.cos(a / 2)]);
  for (let i = 0; i < 20; i++) sim.step(idle()); sim.bodies[0].setTranslation({ x: X, y: groundAt(X, Z) + 3, z: Z }, true); sim.bodies[0].setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }, true); sim.bodies[0].setLinvel({ x: 0, y: 0, z: 0 }, true); sim.bodies[0].setAngvel({ x: 0, y: 0, z: 0 }, true); go(sim); for (let i = 0; i < 6 / H; i++) sim.step(idle());
  assert.ok(sim.rockets.gone.size === 1); assert.ok(sim.range.down.has('tower') && sim.range.news.some(n => n.of.id === 'tower'), `down: ${[...sim.range.down]}`); sim.free();
});
test('the missile truck hits the target it stands in line with, with R held and one press of X', () => {
  const b = saved('missile-truck'), sim = new Sim(RAPIER), [X, Z] = onRange(0, 12); sim.roam.ready(X, Z); sim.spawn(compile(b.parts), [X, groundAt(X, Z) + liftNeeded(b.parts) + 0.1, Z], RANGE_YAW); for (let i = 0; i < 6 / H; i++) { if (i === Math.round(2.5 / H)) go(sim); sim.step({ ...idle(), a: i > 60 && i < 3 / H ? 1 : 0 }); }
  assert.ok(sim.range.news.some(n => n.of.kind === 'target' && n.of.u >= 80), `${sim.range.news.map(n => n.of.id)}`); assert.ok(sim.rockets.gone.size === 1); sim.free();
});
test('every world has landing pads on dry, level ground, each further out than the last', () => {
  const was = numberOf(); for (const n of [1, 2, 3, was]) { setWorld(n); const list = padsNow(); assert.equal(list.length, FARS.length); list.forEach((p, i) => { assert.ok(Math.abs(Math.hypot(p.x, p.z) - FARS[i]) < FARS[i] * 0.12); assert.ok(Math.abs(groundAt(p.x, p.z) - p.y) < 3.5); assert.equal(landedOn(p.x + 4, p.z)!.pad, p); assert.equal(landedOn(p.x + PAD + 5, p.z), null); }); }
});
test('the card of a motor knows what flies off with it', () => {
  const m = compile(built(missile()).parts), p = m.parts.find(q => q.id === 'booster')!, f = planOf(m, p)!; assert.ok(comesOff(m, p)); assert.ok(f.mass < 5 && f.mass > 3.5, `${f.mass}`); assert.equal(f.thrust, thrustOf(p)); assert.ok(WARHEADS.bigwarhead.power > WARHEADS.warhead.power);
});
test('every new part is saved and loaded, mirrored, and finds its place when it is put on', () => {
  for (const id of NEW) { const b = new Build(); b.place([spec(id, [0, 4, 3], x, PARTS[id].tune ? { tune: PARTS[id].tune!.names.length - 1, channel: PARTS[id].channels!.at(-1) } : {})]); const c = new Build(); c.load(b.serialize()); assert.deepEqual({ ...c.parts[0], uid: 0 }, { ...b.parts[0], uid: 0 }, id); assert.deepEqual(dirOf(b.mirrored(b.parts[0])).map(v => v + 0).map(Math.abs), [1, 0, 0]); }
  const click = (b: Build, id: string, on: number, cell: V3, normal: V3, n = PARTS[id].stretch?.initial ?? 1) => { const r = propose(b, { id, n, color: 0, turn: 0 }, { t: 0, point: cell, part: b.parts[on], cell, normal, rim: false }); assert.equal(r.why, null, `${id}: ${r.why}`); b.place([r.part]); return r.part; };
  for (const id of STEPS.gun) for (const d of ['x', '-x', 'z', '-z'] as const) { const b = built([spec(id, [0, 3, 0], face(d))]); click(b, GUNS[id][0] ?? 'lightbarrel', 0, [0, id === 'heavybreech' ? 4 : 3, 0], [0, 1, 0]); const g = gunsOf(compile(b.parts))[0]; assert.ok(g.length > 3 && g.barrel.length === 1, `${id} ${d}`); }
  for (const d of ['x', 'y', '-z'] as const) { const b = built([spec('booster', [0, 6, 0], face(d), { n: 3 })]), e = dirOf(b.parts[0]), tip: V3 = [e[0] * 2, 6 + e[1] * 2, e[2] * 2], nose = click(b, 'warhead', 0, tip, e); assert.deepEqual(dirOf(nose), e); const side: V3 = e[0] ? [0, 0, 1] : [1, 0, 0], f = click(b, 'fin', 0, [0, 6, 0], side); assert.equal(axisOf(ROTS[f.rot][2]), axisOf(e), 'along the rocket'); assert.equal(axisOf(dirOf(f)), axisOf(side)); }
  assert.ok(NEW.filter(isGun).length === 4);
});
test('a release that is put on the side of a rocket holds it, whichever was there first', () => {
  const put = (b: Build, id: string, on: number, cell: V3, normal: V3, wide = 1) => { const r = propose(b, { id, n: id === 'release' ? 1 : 4, high: wide, wide, color: 0, turn: 0 }, { t: 0, point: cell, part: b.parts[on], cell, normal, rim: false }); assert.equal(r.why, null, `${id}: ${r.why}`); b.place([r.part]); return b.parts.at(-1)!; };
  const parted = (b: Build) => { const r = b.parts.find(p => p.id === 'release')!, held = heldBy(b.parts, r)!; assert.ok(held, 'it holds something'); return compile(b.parts, new Set([pair(r.uid, held.uid)])).bodies.length; };
  for (const wide of [1, 3, 5]) for (const then of ['beam', 'booster']) { const b = new Build(); b.place([standing('booster', [0, 4, 0], [0, 1, 0], 4, wide)]); const r = put(b, 'release', 0, [(wide - 1) / 2, 6, 0], [1, 0, 0]); assert.equal(heldBy(b.parts, r), b.parts[0]); put(b, then, 1, r.pos, [1, 0, 0]); assert.equal(compile(b.parts).bodies.length, 1); assert.equal(parted(b), 2, `${wide} ${then}`); }
  for (const wide of [1, 3, 5]) { const b = new Build(); b.place([standing('tank', [0, 4, 0], [0, 1, 0], 6, 1)]); const r = put(b, 'release', 0, [0, 6, 0], [1, 0, 0]); put(b, 'booster', 1, r.pos, [1, 0, 0], wide); assert.equal(parted(b), 2); }
  const b = new Build(); b.place([standing('booster', [0, 4, 0], [0, 1, 0], 4, 1)]); assert.deepEqual(dirOf(put(b, 'release', 0, [0, 7, 0], [0, 1, 0])), [0, 1, 0], 'on top it waits for the next stage');
});

// ---- what somebody builds who knows nothing about rockets ------------------------------------------------------------
/** Clicks a rocket together from the bottom up, each part as it comes out of the tray. `fins` at the lowest stud of the tank or booster. */
function stack(ids: string[], fins = false, size: { n?: number; wide?: number } = {}) {
  const b = new Build(), put = (id: string, on: number | null, cell: V3, normal: V3) => { const body = id === 'booster' || id.endsWith('tank'), wide = body && size.wide ? size.wide : id === 'widetank' ? 3 : 1, r = propose(b, { id, n: body && size.n ? size.n : PARTS[id].stretch?.initial ?? 1, high: wide, wide, color: 0, turn: 0 }, { t: 0, point: cell, part: on === null ? null : b.parts[on], cell, normal, rim: false }); assert.equal(r.why, null, `${id}: ${r.why}`); b.place([r.part]); return b.parts.at(-1)!; };
  let top = -1, body: ReturnType<typeof put> | null = null; for (const id of ids) { const p = put(id, b.parts.length ? b.parts.length - 1 : null, [0, top, 0], [0, 1, 0]); top = Math.max(...b.parts.map(q => middle(q)[1] - 0.5 + (longOf(q.id, q.n) - 1) / 2)); if (id === 'booster' || id.endsWith('tank')) body = p; }
  if (fins && body) { const e = (wideOf(body) - 1) / 2, y = tailOf(body)[1]; for (const [X, Z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) put('fin', b.parts.indexOf(body), [X * e, y, Z * e], [X, 0, Z]); } return b;
}
/** Everything lit and R held: how high it gets, how high it is when it first points more to the side than up, how far it leans when its fuel is gone, and when it left the ground. */
function launch(b: Build, sec = 40) {
  const sim = new Sim(RAPIER), m = compile(b.parts); sim.spawn(m, [0, liftNeeded(b.parts) + 0.03, 0]); for (let i = 0; i < 60; i++) sim.step(idle()); const main = () => sim.bodies[sim.m!.main], y0 = main().worldCom().y; sim.rockets.press('x'); let top = 0, off = 99, over = -1, lean = -1, air = 0, far = 0;
  for (let i = 0; i < sec / H; i++) { sim.step({ ...idle(), a: 1 }); const c = main().worldCom(), h = c.y - y0, up = qrot(sim.pose(sim.m!.main).q, [0, 1, 0])[1], burns = sim.rockets.pushing; top = Math.max(top, h); if (off > 90 && h > 0.5) off = i * H; if (over < 0 && burns && up < 0.5) over = h; if (lean < 0 && i > 60 && !burns) { lean = Math.acos(Math.min(1, up)); far = Math.hypot(c.x, c.z); } air = i * H; if (i > 120 && c.y - groundAt(c.x, c.z) < 5) break; } sim.free(); return { top, off, over, lean, air, far, plan: planOf(m)! };
}
/** Well above the trees. */
const TREES = 60;
const FIRST: [string, string[], { n?: number; wide?: number }?][] = [['nozzle and tank', ['nozzle', 'tank']], ['with a nose', ['nozzle', 'tank', 'nosecone']], ['small nozzle', ['smallnozzle', 'tank']], ['big nozzle', ['bignozzle', 'widetank']], ['huge nozzle', ['hugenozzle', 'widetank'], { wide: 5 }], ['booster', ['booster']], ['booster with a nose', ['booster', 'nosecone']], ['thick booster', ['booster'], { wide: 3 }], ['thickest booster', ['booster'], { wide: 5 }]];
test('the first rocket anybody builds goes up high without fins, and straighter and higher with them', () => {
  for (const [name, ids, size] of FIRST) {
    const bare = launch(stack(ids, false, size)), good = launch(stack(ids, true, size)); assert.ok(bare.off < 0.7 && good.off < 0.7, `${name} leaves the ground after ${bare.off} s`); assert.ok(bare.top > 2 * TREES && bare.air > 5, `${name} without fins: ${bare.top} studs, ${bare.air} s`); assert.ok(bare.over < 0 || bare.over > 30, `${name} tips over at ${bare.over}`);
    assert.ok(good.top > 350 && good.top < 1500, `${name} with fins: ${good.top}`); assert.ok(good.lean < 0.65 && good.over < 0, `${name} with fins leans ${good.lean}`); assert.ok(Math.abs(good.top - good.plan.high[1]) < good.top * 0.3, `${name}: ${good.top}, the panel says ${good.plan.high[1]}`); assert.ok(bare.plan.high[1] > bare.top * 0.5 && bare.plan.high[1] < bare.top * 1.6, `${name} without fins: ${bare.top}, the panel says ${bare.plan.high[1]}`);
  }
});
test('a longer booster pushes harder and burns longer, and still lifts itself with ease', () => {
  const at = (n: number, wide = 1) => spec('booster', [0, 0, 0], y, { n, high: wide, wide }); for (let n = 2; n <= 15; n++) { assert.ok(thrustOf(at(n)) > thrustOf(at(n - 1)) * 1.03 && burnTime(at(n)) > burnTime(at(n - 1)), `${n}`); assert.ok(thrustOf(at(n)) > 3 * 20 * massOf(built([at(n)]).parts[0]), `${n}`); } assert.equal(thrustOf(at(6, 3)), 9 * thrustOf(at(6)));
  let was = 0; for (const n of [2, 4, 8, 15]) { const { top } = launch(stack(['booster'], true, { n })); assert.ok(top > was * 1.1, `${n} long: ${top} after ${was}`); was = top; }
});
test('rockets lift things, each nozzle a good deal more than the one before, but not everything', () => {
  const load = (nozzle: string, tank: string, n: number, wide = 1) => { const b = stack([nozzle, tank], false, { wide }), y0 = longOf(nozzle, 1) + 5; for (let i = 0; i < n; i++) b.place([spec('ballast', wide > 3 ? [(i % 3) - 1, y0 + Math.floor(i / 9), (Math.floor(i / 3) % 3) - 1] : [0, y0 + i, 0], 0)]); return launch(b, 15); };
  assert.ok(load('nozzle', 'tank', 1).top > 30); assert.ok(load('nozzle', 'tank', 3).top < 5); assert.ok(load('bignozzle', 'widetank', 5, 3).top > 60, 'as heavy as a small car'); assert.ok(load('hugenozzle', 'widetank', 18, 5).top > 60, 'as heavy as a truck'); assert.ok(load('bignozzle', 'widetank', 13, 3).top < 5);
  const p = planOf(compile(stack(['nozzle', 'tank']).parts))!; assert.ok(p.spare > PARTS.ballast.mass * 0.9, `${p.spare}`);
});
test('a push beside the weight turns a rocket over, and the panel says so', () => {
  const b = stack(['nozzle', 'tank'], true); b.place([spec('beam', [1, 4, 0], x, { n: 3 }), spec('ballast', [4, 4, 0], 0)]); const r = launch(b, 10); assert.ok(r.plan.aside > 0.45, `${r.plan.aside}`); assert.ok(r.top < 40, `${r.top}`);
});
test('dropping an empty stage pays off against the same fuel in one piece', () => {
  const two = saved('rocket-two-stage'), fuel = two.parts.reduce((t, p) => t + capacity(p), 0), one = stack(['bignozzle', 'widetank', 'chute', 'nosecone'], true, { n: 9 }); assert.ok(one.parts.reduce((t, p) => t + capacity(p), 0) > fuel); const a = planOf(compile(two.parts))!, b = planOf(compile(one.parts))!; assert.equal(a.stages.length, 2); assert.ok(a.high[1] > b.high[1] * 1.15, `${a.high[1]} ${b.high[1]}`);
});
test('a fin on the tip of another goes on in the same plane, and one that lies flat is told about', () => {
  const b = stack(['booster'], true), f = b.parts.find(p => p.id === 'fin' && p.pos[0] === 1)!, r = propose(b, { id: 'fin', n: 1, color: 0, turn: 0 }, { t: 0, point: [1, 0, 0], part: f, cell: f.pos, normal: [1, 0, 0], rim: false }); assert.equal(r.why, null); assert.equal(axisOf(ROTS[r.part.rot][2]), 1); assert.equal(axisOf(ROTS[r.part.rot][0]), 0);
  const high = planOf(compile(b.parts))!.high[1]; b.place([spec('fin', [1, 2, 0], orientations(PARTS.fin).find(q => axisOf(ROTS[q][0]) === 0 && axisOf(ROTS[q][2]) === 2)!)]); const m = compile(b.parts); assert.match(m.notes.map(n => n.text).join(), /flat across/); assert.ok(planOf(m)!.high[1] < high * 0.6);
});
test('a tap on the throttle is a small step, and holding it is full push in less than half a second', () => {
  const hold = (sec: number) => { const { sim } = out([upright('nozzle', 0), upright('tank', 1, 5)]); for (let i = 0; i < sec / H; i++) sim.step({ ...idle(), a: 1 }); const v = sim.rockets.lever.a; sim.free(); return v; }; assert.ok(hold(0.1) < 0.2, `${hold(0.1)}`); assert.equal(hold(0.45), 1);
});
test('fins come out longer on a thicker rocket until somebody picks a length', () => {
  for (const [wide, n] of [[1, 1], [3, 2], [5, 3]]) { const b = stack(['booster'], true, { wide }), f = b.parts.filter(p => p.id === 'fin'); assert.equal(f.length, 4); assert.ok(f.every(p => p.n === n), `${wide} thick: ${f.map(p => p.n)}`); assert.equal(compile(b.parts).notes.length, 0, compile(b.parts).notes.map(q => q.text).join()); }
  const b = stack(['booster'], false, { wide: 3 }), r = propose(b, { id: 'fin', n: 1, color: 0, turn: 0, sized: true }, { t: 0, point: [1, 0, 0], part: b.parts[0], cell: [1, 0, 0], normal: [1, 0, 0], rim: false }); assert.equal(r.part.n, 1);
});
test('two boosters lift a whole car off the ground, and the panel counts all of it', () => {
  const b = new Build(); b.load(EXAMPLES.find(e => e.name === 'Dune Buggy')!.json()); for (const s of [1, -1]) { const p = standing('booster', [1, 4, 5 * s], [0, 1, 0], 8, 3); assert.equal(b.blocked(p), null); b.place([p]); }
  const m = compile(b.parts), p = planOf(m)!, kg = b.parts.reduce((t, q) => t + massOf(q), 0); assert.ok(Math.abs(p.mass - kg) < kg * 0.02, `${p.mass} of ${kg}`); const sim = new Sim(RAPIER); sim.spawn(m, [0, liftNeeded(b.parts) + 0.05, 0]); for (let i = 0; i < 60; i++) sim.step(idle()); const y0 = sim.bodies[sim.m!.main].worldCom().y; sim.rockets.press('x'); let top = 0; for (let i = 0; i < 8 / H; i++) { sim.step(idle()); top = Math.max(top, sim.bodies[sim.m!.main].worldCom().y - y0); } assert.ok(top > 60, `${top}`); sim.free();
});
test('every stack of stages gets its forecast, also one that leans over: a nozzle and a tank on a booster', () => {
  const U: V3 = [0, 1, 0]; let leaning = 0;
  for (const under of ['booster', 'nozzle']) for (const n of [1, 2, 4, 8, 15]) for (const wide of [1, 3, 5]) for (const top of [1, 5, 12]) {
    const b = new Build(), list: PartSpec[] = []; let y = 0; const put = (id: string, n: number, w: number, high: number) => { list.push(standing(id, [0, y, 0], U, n, w)); y += high; };
    if (under === 'booster') put('booster', n, wide, n); else { put('nozzle', 1, 1, 1); put(wide > 1 ? 'widetank' : 'tank', n, wide, n); } put('nozzle', 1, 1, 1); put('tank', top, 1, top); if (y > 24) continue; b.place(list);
    const plan = planOf(compile(b.parts))!, two = plan.stages.length > 1; assert.ok(plan.high.every(Number.isFinite) && plan.high[1] >= 0, `${under} ${n} ${wide} ${top}: ${plan.high}`); if (two && plan.leans) leaning++;
  }
  assert.ok(leaning > 0, 'some of them lean');
});
