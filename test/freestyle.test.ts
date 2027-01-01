import test from 'node:test';
import assert from 'node:assert/strict';
import { propeller } from '../src/air.ts';
import { Build, defOf, liftNeeded, spec } from '../src/build.ts';
import { stifled } from '../src/cooling.ts';
import { compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { CHOICE, Hands, choiceFrom, leverOf, tallOf } from '../src/fpv.ts';
import type { Sticks, Style } from '../src/freestyle.ts';
import { TUNING, pushAt, rateOf, throttleFor, throttleOf } from '../src/freestyle.ts';
import type { V3 } from '../src/math.ts';
import { qrot } from '../src/math.ts';
import { PARTS } from '../src/parts.ts';
import { rated } from '../src/power.ts';
import { PropWash } from '../src/propwash.ts';
import { copterFacts } from '../src/rotors.ts';
import type { Input } from '../src/sim.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { RAPIER } from './util.ts';

const load = (json: string) => { const b = new Build(); b.load(json); return b; }, garage = (name: string) => load(EXAMPLES.find(e => e.name === name)!.json()), swift = () => garage('Swift');
/** Flown by hand from a flat plate high over the meadow, or from `high` studs above it. Right, nose down and nose to the right are above zero, in degrees a second. */
function out(b: Build, style: Style = 'acro', high = 0) {
  const m = compile(b.parts), sim = new Sim(RAPIER); sim.spawn(m, [0, 5, 0]); sim.world.createCollider(RAPIER.ColliderDesc.cuboid(4000, 1, 4000).setTranslation(0, 99, 0).setCollisionGroups((1 << 16) | 0xffff)); sim.world.step(); sim.spawn(m, [0, 100 + liftNeeded(b.parts) + 0.02 + high, 0]); sim.copter.style = style;
  const body = () => sim.bodies[sim.m!.bodyOf.get(sim.copter.part!.uid)!], axis = (a: V3) => { const q = body().rotation(); return qrot([q.x, q.y, q.z, q.w], a); }, along = (a: V3) => { const w = body().angvel(), x = axis(a); return ((x[0] * w.x + x[1] * w.y + x[2] * w.z) * 180) / Math.PI; };
  const at = (): V3 => { const c = body().worldCom(); return [c.x, c.y - 100, c.z]; }, v = (): V3 => { const u = body().linvel(); return [u.x, u.y, u.z]; }, rate = () => ({ roll: along([1, 0, 0]), pitch: -along([0, 0, 1]), yaw: -along([0, 1, 0]) });
  const step = (i: Partial<Input>) => sim.step({ ...idle(), ...i }), run = (sec: number, s: Partial<Sticks> = {}, each?: (t: number) => void | boolean) => { for (let k = 1; k <= Math.round(sec / H); k++) { step({ sticks: { throttle: 0, roll: 0, pitch: 0, yaw: 0, flip: false, ...s } }); if (each?.(k * H) === true) return k * H; } return sec; };
  return { sim, m, at, v, rate, run, step, body, up: () => axis([0, 1, 0]), nose: () => axis([1, 0, 0]) };
}
const near = (a: number, b: number, by: number, what: string) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a}, not ${b}`);

test('the sticks: gentle in the middle, all of it at the end, and the throttle finest where it hovers', () => {
  const r = TUNING.roll; assert.equal(rateOf(r, 0), 0); near(rateOf(r, 1), r.most, 1e-6, 'all the way'); near(rateOf(r, -1), -r.most, 1e-6, 'and back'); near(rateOf(r, 0.05) / 0.05, r.centre, 30, 'near the middle'); let was = 0; for (let x = 0.05; x <= 1; x += 0.05) { const y = rateOf(r, x); assert.ok(y > was); was = y; }
  const t = { mid: 0.3, fine: 0.5 }, slope = (x: number) => (throttleOf(t, x + 0.01) - throttleOf(t, x - 0.01)) / 0.02; for (const x of [0, 0.3, 1]) near(throttleOf(t, x), x, 1e-9, `throttle ${x}`); assert.ok(slope(0.3) < slope(0.05) && slope(0.3) < slope(0.95)); near(throttleFor(pushAt(0.37)), 0.37, 1e-9, 'there and back');
  near(leverOf(0, 'hover', 0.27), 0.27, 1e-9, 'let go'); near(leverOf(1, 'hover', 0.27), 1, 1e-9, 'up'); near(leverOf(-1, 'hover', 0.27), 0, 1e-9, 'down'); assert.equal(leverOf(-0.5, 'up', 0.27), 0); near(leverOf(1, 'up', 0.27), 1, 1e-9, 'up'); near(leverOf(0.05, 'hover', 0.27), 0.27, 1e-9, 'a worn stick');
});
test('what was saved is read with care, and whoever never chose flies as before', () => {
  for (const x of [null, 5, 'acro', {}, { style: 'sideways' }]) { assert.deepEqual(choiceFrom(x), CHOICE); } assert.equal(CHOICE.style, 'hold'); assert.equal(CHOICE.onboard, false); assert.equal(CHOICE.tilt, 30);
  const c = choiceFrom({ style: 'acro', tilt: 400, wide: NaN, turn: { most: 9000 }, pad: 'up', mouse: 'hand' }); assert.deepEqual([c.style, c.tilt, c.wide, c.turn.most, c.turn.centre, c.pad, c.mouse], ['acro', 60, CHOICE.wide, 1200, TUNING.roll.centre, 'up', 'hand']); assert.deepEqual(choiceFrom(JSON.parse(JSON.stringify(c))), c); near(tallOf(120), 88.5, 1, 'height of the picture');
});
test('mouse, keys and a game controller as two sticks', () => {
  const h = new Hands(), o = { hover: 0.27, resting: false, over: false, rolls: false, lever: ['r', 'f'] as [string, string] }, down = new Set<string>(), on = (...k: string[]) => (k.some(x => down.has(x)) ? 1 : 0), read = (sec: number, c = CHOICE, pad: number[] | null = null, more = {}) => { let s!: Sticks; for (let i = 0; i < Math.round(sec * 60); i++) s = h.read(1 / 60, on, pad && { raw: pad } as never, c, { ...o, ...more }); return s; };
  down.add('w'); near(read(0.45).throttle, 0.5, 0.03, 'W for half the way'); down.clear(); near(read(2).throttle, 0.5, 0.03, 'and it stays there'); h.full = true; assert.equal(read(0.1).throttle, 1); h.full = false; h.cut = true; assert.equal(read(0.1).throttle, 0); h.cut = false; near(read(0.1).throttle, 0.5, 0.03, 'after that');
  h.move(CHOICE.reach / 2, -CHOICE.reach, CHOICE); let s = read(1); assert.ok(s.roll > 0.45 && s.roll < 0.5 && s.pitch === 1, 'the mouse stays where it is, and forwards is nose down'); h.move(0, 2 * CHOICE.reach, CHOICE); assert.equal(read(0.1).pitch, -1); h.move(-CHOICE.reach / 2 + 9, -CHOICE.reach, CHOICE); s = read(1); assert.deepEqual([s.roll, s.pitch], [0, 0]);
  const hand = { ...CHOICE, mouse: 'hand' as const }; h.move(100, 0, hand); let turned = 0; for (let i = 0; i < 60; i++) turned += read(1 / 60, hand).turn![0] / 60; near(turned, 24, 0.5, 'degrees for a hundred dots'); h.reset();
  s = read(0.2, CHOICE, [0, 0, 0, 0], { resting: true }); assert.equal(s.throttle, 0); s = read(0.2, CHOICE, [0, -0.6, 0, 0], { resting: true }); assert.ok(s.throttle > 0.5); s = read(0.2, CHOICE, [0.5, 0, 0.8, -1]); near(s.throttle, 0.27, 1e-6, 'the middle hovers'); assert.ok(s.yaw > 0.4 && s.roll > 0.7 && s.pitch === 1);
  s = read(0.2, CHOICE, [0, -1, 0, 0], { over: true }); assert.ok(s.flip && s.throttle === 0);
});
test('Acro: each axis follows its stick at once, stops when it is let go, and a flip takes well under a second', () => {
  for (const ax of ['roll', 'pitch', 'yaw'] as const) for (const stick of [0.3, 1, -1]) {
    const r = out(swift(), 'acro', 60), want = rateOf(TUNING[ax], stick), sign = Math.sign(stick); r.run(0.4, { throttle: 0.3 }); let most = 0, soon = 0; r.run(0.7, { throttle: 0.33, [ax]: stick }, t => { const x = r.rate()[ax] * sign; most = Math.max(most, x); if (!soon && x > Math.abs(want) * 0.9) soon = t; });
    near(r.rate()[ax], want, Math.abs(want) * 0.05, `${ax} ${stick}`); assert.ok(soon && soon < 0.4, `${ax} ${stick} after ${soon}`); assert.ok(most < Math.abs(want) * 1.12, `${ax} ${stick} goes past: ${most}`); for (const o of ['roll', 'pitch', 'yaw'] as const) if (o !== ax) near(r.rate()[o], 0, 12, `${o} during ${ax}`);
    r.run(0.55, { throttle: 0.33 }); near(r.rate()[ax], 0, 12, `${ax} let go`);
  }
  for (const ax of ['roll', 'pitch'] as const) { const r = out(swift(), 'acro', 60); r.run(0.3, { throttle: 0.3 }); let a = 0; const t = r.run(2, { throttle: 0.15, [ax]: 1 }, () => { a += r.rate()[ax] * H; return a > 360; }); assert.ok(t < 0.8, `${ax} in ${t}`); }
});
test('Acro: nothing levels itself, and it stays as it was left', () => {
  const r = out(swift(), 'acro', 100); r.run(0.3, { throttle: 0.3 }); r.run(0.35, { throttle: 0.3, roll: 0.5 }); r.run(0.4, { throttle: 0.3 }); const a = r.up()[1]; assert.ok(a < 0.95); r.run(1.5, { throttle: 0.3 }); near(r.up()[1], a, 0.03, 'lean');
});
test('full throttle and none at all: it still turns, and it does not twist away', () => {
  for (const throttle of [1, 0]) for (const ax of ['roll', 'pitch'] as const) { const r = out(swift(), 'acro', 200); r.run(0.3, { throttle: 0.3 }); r.run(0.5, { throttle }); near(r.up()[1], 1, 0.02, `throttle ${throttle}`); r.run(0.5, { throttle, [ax]: 1 }); assert.ok(r.rate()[ax] > 450, `${ax} at throttle ${throttle}: ${r.rate()[ax]}`); near(r.rate().yaw, 0, 60, 'nose'); r.run(0.6, { throttle }); near(r.rate()[ax], 0, 25, `${ax} stops at throttle ${throttle}`); }
});
test('the throttle is the push of the motors and nothing else', () => {
  const r = out(swift(), 'acro'); r.run(0.5); assert.equal(r.sim.copter.mode, 'rest'); const floor = r.at()[1]; r.run(0.3, { throttle: 0.5 }); const { hover, power } = r.sim.copter.free; assert.ok(power > 6 && power < 10, `pushes ${power} times its weight`); assert.ok(hover > 0.2 && hover < 0.35, `hovers at ${hover}`); assert.ok(r.at()[1] > floor + 0.5);
  const s = out(swift(), 'acro', 60); s.run(0.4, { throttle: hover }); const v = s.v()[1]; s.run(1, { throttle: hover }); near(s.v()[1], v, 1.5, 'hover'); s.run(0.15); const w = s.v()[1]; s.run(0.5); near((w - s.v()[1]) / 0.5, 20, 4, 'without throttle it falls'); // the blades brake a little
  const t = out(swift(), 'acro', 100); t.run(0.3, { throttle: 0.3 }); let a = 0; t.run(1, { throttle: 0.2, roll: 1 }, () => { a += t.rate().roll * H; return a > 80; }); t.run(0.4, { throttle: 0.2 }); assert.ok(t.up()[1] < -0.85, `upside down: ${t.up()[1]}`); const y = t.v()[1]; t.run(0.4, { throttle: 0.8 }); assert.ok((y - t.v()[1]) / 0.4 > 35, 'upside down it pushes itself to the ground');
});
test('what it gathered in a dive it keeps when it levels out', () => {
  const r = out(swift(), 'acro', 250), nose = (deg: number, sec: number, throttle: number) => { for (let k = 0; k < sec / H; k++) { const n = r.nose(), at = (Math.atan2(-n[1], r.up()[1]) * 180) / Math.PI; r.run(H, { throttle, pitch: Math.max(-1, Math.min(1, (deg - at) * 0.022 - r.rate().pitch * 0.0012)) }); } }; r.run(0.3, { throttle: 0.3 }); nose(80, 3, 0); const fast = Math.hypot(...r.v()); assert.ok(fast > 35, `dives at ${fast}`); nose(25, 1.1, 0.75); const v = r.v(); assert.ok(Math.hypot(v[0], v[2]) > fast * 0.6, `${v} after ${fast}`); assert.ok(v[1] > -fast * 0.4);
});
test('Angle leans as far as asked and levels itself, and Horizon also rolls right over', () => {
  for (const style of ['angle', 'horizon'] as const) { const r = out(swift(), style, 100); r.run(0.3, { throttle: 0.3 }); r.run(0.8, { throttle: 0.35, pitch: 0.5 }); near((Math.acos(r.up()[1]) * 180) / Math.PI, TUNING.lean / 2, 4, `${style} leans`); assert.ok(r.nose()[1] < 0); r.run(0.8, { throttle: 0.3 }); near(r.up()[1], 1, 0.01, `${style} level again`); let low = 1; r.run(0.7, { throttle: 0.3, roll: 1 }, () => { low = Math.min(low, r.up()[1]); }); if (style === 'angle') near((Math.acos(low) * 180) / Math.PI, TUNING.lean, 6, 'Angle stops there'); else { assert.ok(low < -0.9); r.run(1.2, { throttle: 0.4 }); near(r.up()[1], 1, 0.02, 'level after the roll'); } }
});
test('it gets up from its back and from its side, and stands by when it has landed', () => {
  for (const [axis, angle] of [[[1, 0, 0], Math.PI], [[1, 0, 0], 1.6], [[0, 0, 1], -1.6]] as [V3, number][]) { const r = out(swift(), 'acro', 4), s = Math.sin(angle / 2); r.body().setRotation({ x: axis[0] * s, y: axis[1] * s, z: axis[2] * s, w: Math.cos(angle / 2) }, true); r.run(2); assert.ok(r.sim.copter.over && r.up()[1] < 0.35); const y = r.at()[1]; r.run(1, { throttle: 1 }); near(r.at()[1], y, 1.5, 'the throttle alone does nothing there'); const t = r.run(4, { flip: true }, () => r.up()[1] > 0.9); assert.ok(t < 3.5, `up after ${t}`); r.run(1.5); assert.equal(r.sim.copter.mode, 'rest'); r.run(0.6, { throttle: 0.6 }); assert.ok(r.at()[1] > 2 && r.up()[1] > 0.98); }
});
test('from Acro to Hold and back in the air', () => {
  const r = out(swift(), 'acro', 60); r.run(0.3, { throttle: 0.3 }); r.run(0.3, { throttle: 0.5, pitch: 0.6 }); r.run(0.5, { throttle: 0.5 }); r.sim.copter.style = 'hold'; for (let i = 0; i < 6 / H; i++) r.step({}); const a = r.at(); for (let i = 0; i < 3 / H; i++) r.step({}); const b = r.at(); assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.5 && r.up()[1] > 0.995, `${a} ${b}`); r.sim.copter.style = 'acro'; r.run(0.4, { throttle: r.sim.copter.free.hover }); near(r.v()[1], 0, 3, 'goes on'); assert.ok(r.up()[1] > 0.98);
});
test('Hold is the same as ever: it knows nothing of sticks, and the old copters can be flown by hand too', () => {
  const fly = (sticks: boolean) => { const r = out(garage('Dragonfly'), 'hold'); for (let i = 0; i < 4 / H; i++) r.step({ a: i < 1 / H ? 1 : 0, drive: i > 2 / H ? 1 : 0, ...(sticks ? { sticks: { throttle: 1, roll: 1, pitch: 1, yaw: 1, flip: true } } : {}) }); return r.at(); }; assert.deepEqual(fly(false), fly(true)); assert.equal(new Sim(RAPIER).copter.style, 'hold');
  const r = out(garage('Dragonfly'), 'acro', 60); r.run(0.5, { throttle: 0.6 }); r.run(1.2, { throttle: 0.6, roll: 1 }); assert.ok(r.rate().roll > 60, `${r.rate().roll}`);
});
test('prop wash: only when it sinks into its own air', () => {
  assert.equal(PropWash.deep(0, 0, 40), 0); assert.ok(PropWash.deep(30, 0, 40) > 0.9); assert.ok(PropWash.deep(30, 80, 40) < 0.05, 'clean air from the side'); assert.equal(PropWash.deep(-30, 0, 40), 0); assert.equal(PropWash.deep(100, 0, 40), 0);
  const shake = (sec: number, throttle: number) => { const r = out(swift(), 'acro', 80); r.run(sec, { throttle: sec > 1 ? 0 : 0.28 }); let most = 0; r.run(1, { throttle }, () => { most = Math.max(most, Math.abs(r.rate().roll), Math.abs(r.rate().pitch)); }); return most; }; assert.ok(shake(0.5, 0.28) < 0.5); const s = shake(1.2, 0.42); assert.ok(s > 3 && s < 40, `shakes ${s}`);
});
test('the racing motor and its propeller: for the air, and not better at everything', () => {
  const x = face('x'), b = new Build(); b.place([spec('beam', [0, 1, 0], x, { n: 3 }), spec('racemotor', [0, 2, 0], face('y'))]); const bare = b.parts.find(p => p.id === 'racemotor')!; compile(b.parts); assert.ok(stifled.has(bare)); const hot = rated({ part: bare, road: true }).torque; b.place([spec('propR', [0, 3, 0], face('y'))]); const m = compile(b.parts), p = m.parts.find(q => q.id === 'racemotor')!; assert.ok(!stifled.has(p)); assert.ok(hot < rated({ part: p, road: true }).torque * 0.2);
  const d = PARTS.propR.prop!, big = PARTS.prop.prop!; assert.ok(d.r < big.r && propeller(d, 0, 60, 0).thrust < propeller(big, 0, 60, 0).thrust, 'the large one pushes more at the same speed');
});
test('Swift from the Garage is whole, needs no help on the bench, and comes back from a save as it was', () => {
  const b = swift(), f = copterFacts(compile(b.parts))!; assert.ok(!f.bad, f.says); assert.equal(f.blades.size, 0); assert.ok(f.carries > f.mass * 6); const c = load(b.serialize()); assert.equal(c.serialize(), b.serialize()); assert.ok(b.parts.some(p => defOf(p).id === 'propR'));
});
