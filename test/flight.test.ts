import test from 'node:test';
import assert from 'node:assert/strict';
import type { PartSpec } from '../src/build.ts';
import { Build, liftNeeded, spec } from '../src/build.ts';
import { STALL, dragging, foil, panels, propeller, strips } from '../src/air.ts';
import { airFacts, limit } from '../src/airfacts.ts';
import { balance } from '../src/balance.ts';
import { turning } from '../src/direction.ts';
import { Drive, compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import type { V3 } from '../src/math.ts';
import { cross, dot, qinv, qrot } from '../src/math.ts';
import { PARTS } from '../src/parts.ts';
import { rated } from '../src/power.ts';
import type { Input } from '../src/sim.ts';
import { GRAVITY, H, Sim, idle } from '../src/sim.ts';
import { Strain } from '../src/strain.ts';
import { Settings } from '../src/switches.ts';
import { RAPIER, plane, start } from './util.ts';

const x = face('x'), y = face('y'), z = face('z');
const made = (...l: PartSpec[]) => { const b = new Build(); for (const p of l) { const why = b.blocked(p); assert.equal(why, null, `${p.id} at ${p.pos}: ${why}`); b.place([p]); } return b; };
const drag = (b: Build) => dragging(panels(compile(b.parts)), [1, 0, 0]).k;
const facts = (b: Build) => { const m = compile(b.parts), D = new Drive(m), at = balance(b.parts, p => !!m.nodes[m.shaft(p.uid, 0)]?.loose); return airFacts(m, D, turning(m, D, [1, 0, 0], at.at), at, [1, 0, 0]); };
/** Let go high up, already moving. */
function air(b: Build, v = 25, { help = true, breaks = false } = {}) {
  const sim = new Sim(RAPIER); sim.level = help; sim.spawn(compile(b.parts), [0, 900, 0]); for (const q of sim.bodies) q.setLinvel({ x: v, y: 0, z: 0 }, true); const s = new Strain(sim, b.parts), broke: string[] = []; s.breaks = breaks;
  const at = () => sim.pose(sim.m!.main).p, body = () => sim.bodies[sim.m!.main], speed = () => { const u = body().linvel(); return Math.hypot(u.x, u.y, u.z); }, up = () => qrot(sim.pose(sim.m!.main).q, [0, 1, 0])[1], nose = () => qrot(sim.pose(sim.m!.main).q, [1, 0, 0]);
  /** energy of moving, turning and height, for a machine in one piece */
  const energy = () => { const q = body(), u = q.linvel(), w = q.angvel(), r = q.principalInertia(), f = q.principalInertiaLocalFrame(), p = sim.pose(sim.m!.main).q, l = qrot(qinv([f.x, f.y, f.z, f.w]), qrot(qinv(p), [w.x, w.y, w.z])); return 0.5 * q.mass() * (u.x ** 2 + u.y ** 2 + u.z ** 2) + 0.5 * (r.x * l[0] ** 2 + r.y * l[1] ** 2 + r.z * l[2] ** 2) + q.mass() * GRAVITY * q.worldCom().y; };
  return { sim, s, broke, at, body, speed, up, nose, energy, run(sec: number, i: Partial<Input> = {}, each?: () => void) { for (let t = 0; t < sec; t += H) { sim.step({ ...idle(), ...i }); const r = s.after(); if (r) broke.push(r.what); each?.(); } } };
}

test('a slope at each end slips through the air, parts in line hide behind each other, and bare wheels cost something', () => {
  const box = (...more: PartSpec[]) => made(spec('beam', [-3, 0, 0], x, { n: 7 }), ...more), blunt = drag(box()), nose = drag(box(spec('wedge', [4, 0, 0], x))), both = drag(box(spec('wedge', [4, 0, 0], x), spec('wedge', [-4, 0, 0], face('-x'))));
  assert.ok(nose < blunt * 0.6 && both < nose * 0.7, `${blunt}, ${nose}, ${both}`);
  const beside = drag(box(spec('beam', [0, 1, 0], y, { n: 2 }), spec('beam', [0, 1, 1], y, { n: 2 }))), behind = drag(box(spec('beam', [0, 1, 0], y, { n: 2 }), spec('beam', [-1, 1, 0], y, { n: 2 }))), apart = drag(box(spec('beam', [3, 1, 0], y, { n: 2 }), spec('beam', [-3, 1, 0], y, { n: 2 }))); assert.ok(behind < beside * 0.7, 'one behind the other'); assert.ok(apart > behind * 1.1 && apart < beside, `a gap lets the air back in: ${behind}, ${apart}, ${beside}`);
  const axle = [spec('beam', [0, 0, 1], z, { n: 1 }), spec('axle', [0, 0, 1], z, { n: 2 }), spec('wheelM', [0, 0, 2], z)]; assert.ok(drag(box(...axle)) > drag(box(axle[0])) + 0.003);
});
test('the slippery one rolls on further, and drag at the tail turns the nose into the wind', () => {
  const left = (ends: PartSpec[]) => { const o = air(made(spec('beam', [-3, 0, 0], x, { n: 7 }), spec('ballast', [0, 1, 0], x), ...ends), 60); o.run(2); return o.body().linvel().x; };
  assert.ok(left([spec('wedge', [4, 0, 0], x), spec('wedge', [-4, 0, 0], face('-x')), spec('wedge', [1, 1, 0], x), spec('wedge', [-1, 1, 0], face('-x'))]) > left([]) + 0.6);
  // Thrown a little sideways: how well it points where it goes, on average, once it has had time to turn.
  const points = (tail: PartSpec[]) => { const d = air(made(spec('beam', [-6, 0, 0], x, { n: 12 }), spec('ballast', [6, 0, 0], x), ...tail), 0); d.body().setLinvel({ x: 45, y: 0, z: 18 }, true); let sum = 0, n = 0; d.run(2); d.run(3, {}, () => { const v = d.body().linvel(), f = d.nose(); sum += (v.x * f[0] + v.z * f[2]) / Math.hypot(v.x, v.z) / Math.hypot(f[0], f[2]); n++; }); return sum / n; };
  const fin = points([spec('panel', [-5, 1, 0], face('y', 'z'), { n: 5 })]), bare = points([]); assert.ok(1 - fin < (1 - bare) * 0.3, `with a fin ${fin}, without ${bare}`);
});
test('a wing has a best angle and lets go beyond it, and pays for its lift', () => {
  const long = { long: 8, share: 0.8, curve: 0.075 }, stub = { long: 1, share: 1 / 3, curve: 0.075 }, lift = (a: number) => foil(a, 0, long).lift, peak = Array.from({ length: 80 }, (_, i) => i / 100).reduce((b, a) => (lift(a) > lift(b) ? a : b), 0);
  assert.ok(peak > 0.15 && peak < 0.35, `${peak}`); assert.ok(lift(peak + 0.2) < lift(peak) * 0.75); assert.equal(foil(peak - 0.12, 0, long).held, 1); assert.ok(foil(peak + 0.2, 0, long).drag > foil(peak - 0.05, 0, long).drag * 3);
  const best = (s: typeof long) => Math.max(...Array.from({ length: 40 }, (_, i) => { const f = foil(i / 100, 0, s); return f.lift / f.drag; })); assert.ok(best(long) > best(stub) * 2); assert.ok(Math.abs(foil(-0.075, 0, long).lift) < 1e-9); assert.ok(STALL > 0.15);
});
test('long narrow wings glide much further than short wide ones of the same size', () => {
  const far = (span: number, rows: number) => { const o = air(plane({ engine: '', nose: [spec('ballast', [6, 3, 0], x)], span, rows }), 18); o.run(8); const a = o.at(); o.run(12); const b = o.at(); return Math.hypot(b[0] - a[0], b[2] - a[2]) / (a[1] - b[1]); }, long = far(11, 1), wide = far(6, 2);
  assert.ok(long > 10 && long < 30, `long ${long}`); assert.ok(long > wide * 1.8, `${long} against ${wide}`);
});
test('wings that go on across the body, or lie edge to edge, count as one', () => {
  const b = plane({ span: 9 }), l = strips(compile(b.parts), []).filter(s => s.curve); assert.ok(l.every(s => Math.abs(s.long - l[0].long) < 1e-9)); assert.ok(l[0].long > 4.5, `${l[0].long}`);
  const half = made(spec('beam', [-3, 0, 0], x, { n: 7 }), spec('wing', [0, 0, 1], z, { n: 9 })); assert.ok(strips(compile(half.parts), [])[0].long < l[0].long * 0.75);
});
test('a stall is announced before it comes, drops the nose, and is over once it has its speed back', () => {
  const o = air(plane(), 25); let warned = -1, let_go = -1, t = 0, lost = 0; o.run(8, { a: 1 }, () => { t += H; if (warned < 0 && o.sim.air.near > 0.85) warned = t; if (let_go < 0 && o.sim.air.stalled > 0.3) { let_go = t; lost = o.at()[1]; } });
  assert.ok(warned > 0 && let_go > warned + 0.15, `warned at ${warned}, let go at ${let_go}`); o.run(4, { drive: 1 }); assert.ok(o.sim.air.stalled < 0.05 && o.sim.air.near < 0.8); assert.ok(lost - o.at()[1] < 40, `lost ${lost - o.at()[1]}`); assert.ok(o.up() > 0.9);
});
test('it flies level by itself with the help, and only answers the keys without', () => {
  const lean = (help: boolean) => { const o = air(plane(), 28, { help }); o.run(3, { drive: 1 }); const w = o.body().angvel(); o.body().setAngvel({ x: w.x + 1.2, y: w.y, z: w.z }, true); o.run(3, { drive: 1 }); return o.up(); }; assert.ok(lean(true) > 0.97); assert.ok(lean(false) < 0.95);
  const o = air(plane(), 28, { help: false }); o.run(0.5, { drive: 1 }); assert.ok(o.sim.flaps.every(f => Math.abs(f.tip) < 1e-6)); o.run(0.6, { drive: 1, a: 1 }); assert.ok(o.nose()[1] > 0.1);
  const kept: Record<string, unknown> = {}, open = () => new Settings((k, v) => { kept[k] = v; }, (k, d) => (kept[k] as boolean) ?? d, () => {}), a = open(); assert.equal(a.level, true); a.list().find(s => s[0] === 'Flying help')![3](false); assert.equal(open().level, false);
});
test('a propeller never gives more than its shaft puts in, at any speed, either way round', () => {
  for (const id of ['prop', 'propL']) for (const tune of [0, 1, 2, 3, 4, 5, 6, 7]) for (let w = -90; w <= 90; w += 15) for (let v = -60; v <= 100; v += 20) { const p = propeller(PARTS[id].prop!, tune, w, v), put = p.stiff * (w - p.free) * w; assert.ok(p.thrust * v <= put + 1e-6, `${id} ${tune} at ${w}, ${v}: ${p.thrust * v} from ${put}`); }
});
test('thrust grows with the square of the turning, fades with airspeed, and a steeper blade keeps it longer', () => {
  const t = (w: number, v: number, tune = 0) => propeller(PARTS.propL.prop!, tune, w, v).thrust; assert.ok(t(30, 0) / t(15, 0) > 3.4 && t(30, 0) / t(15, 0) < 4.2); assert.ok(t(40, 15) < t(40, 0) * 0.8 && t(40, 60) < 0); assert.equal(t(40, 0, 1), -t(40, 0)); assert.ok(t(40, 30, 4) > t(40, 30) && t(40, 30) > t(40, 30, 2));
});
test('a bigger engine flies the same plane faster, and so do blades for speed', () => {
  const top = (engine: string, tune = 0) => { const o = air(plane({ engine, tune }), 30); o.run(16, { drive: 1 }); return o.speed(); }, small = top('petrol'), big = top('v8'), quick = top('v8', 4); assert.ok(big > small * 1.1, `${small} then ${big}`); assert.ok(quick > big * 1.08, `${big} then ${quick}`);
});
test('the wind behind a propeller works on the tail before the plane moves', () => {
  const push = (fan: boolean) => { const o = air(plane(), 0); if (!fan) for (const s of o.sim.strips) s.wash = []; let most = 0; o.run(0.8, { drive: 1, a: 1 }, () => { o.body().setLinvel({ x: 0, y: 0, z: 0 }, true); most = Math.max(most, o.body().angvel().z); }); return most; }; assert.ok(push(true) > push(false) * 1.3 + 0.02);
});
test('the bench says how it will balance, and it does', () => {
  const good = plane(), heavy = plane({ tail: 1 }); heavy.place([spec('ballast', [-7, 2, 0], x), spec('ballast', [-8, 2, 0], x)]); const f = facts(good), g = facts(heavy); assert.ok(f.plane && !f.bad && /^Steady|^Lively/.test(f.says), f.says); assert.ok(g.bad && /in front of the balance point.*tip over backwards/.test(g.says), g.says);
  const swing = (b: Build) => { const o = air(b, 24, { help: false }); o.run(2, { drive: 1 }); return o.nose()[1]; }; assert.ok(swing(heavy) > 0.45, `${swing(heavy)}`); assert.ok(swing(good) < 0.25, `${swing(good)}`);
  const blind = plane({ fin: 0 }); assert.equal(blind.place([spec('panel', [2, 5, 0], face('x', 'z'), { n: 4 })]).length, 1); const says = facts(blind); assert.ok(says.bad && /fin/.test(says.says), says.says); assert.equal(facts(made(spec('beam', [0, 0, 0], x))).plane, false);
});
test('the top speed on the bench is the one it reaches', () => {
  for (const name of ['First Buggy', 'Sunday Roadster', 'First Motorbike', 'Homemade 4x4', 'Steam Tractor']) { const s = start(name), t = facts(s.b).top!; s.track(1500); s.run(32, { drive: 1 }, () => { const e = s.sim.engines[0]; if (e.speed > 0.85 * rated(e).speed) s.sim.shift(1); }); assert.ok(Math.abs(t.speed - s.speed()) < 0.07 * s.speed(), `${name}: ${t.speed} said, ${s.speed()} reached`); }
  const o = air(plane(), 30); o.run(20, { drive: 1 }); const t = facts(plane()).top!; assert.ok(Math.abs(t.speed - o.speed()) < 0.1 * o.speed(), `plane: ${t.speed} said, ${o.speed()} reached`);
  assert.equal(facts(start('Sunday Roadster').b).top!.by, 'air'); assert.equal(facts(start('First Buggy').b).top!.by, 'revs'); assert.equal(limit([], [], 0, 0), 'pull');
});
test('the air never gives energy, however a machine is thrown', () => {
  for (const [v, w] of [[[60, 0, 0], [0, 0, 3]], [[30, -30, 20], [4, 2, -3]], [[-50, 10, 5], [0, 5, 0]], [[0, -80, 0], [3, 0, 3]], [[110, 20, -40], [6, 6, 6]]] as [V3, V3][]) for (const help of [true, false]) {
    const o = air(plane({ engine: '', nose: [spec('ballast', [6, 3, 0], x)] }), 0, { help }); o.body().setLinvel({ x: v[0], y: v[1], z: v[2] }, true); o.body().setAngvel({ x: w[0], y: w[1], z: w[2] }, true); let was = o.energy(); const all = Math.abs(was) + 1, floor = o.body().mass() * 0.5 * (Math.hypot(...v) ** 2 + 400);
    o.run(4, { a: 1, steer: 1 }, () => { const e = o.energy(); assert.ok(e < was + 0.004 * floor, `${v}: ${was} then ${e} of ${all}`); was = Math.min(was, e); }); assert.ok(Number.isFinite(o.speed()));
  }
});
test('eighty parts at a hundred and twenty studs a second stay calm', () => {
  const b = plane({ engine: 'v12', span: 11, tune: 4 }); for (let i = 0; i < 12; i++) for (const [d, side] of [[2, 0], [1, 0], [0, 0], [2, 1], [2, -1], [1, 1], [1, -1]]) b.place([spec('beam', [-8 + i, d, side], x, { n: 1 })]); assert.ok(b.parts.length >= 80, `${b.parts.length}`);
  const o = air(b, 120); let spin = 0; o.run(3, { drive: 1 }); o.run(5, { drive: 1 }, () => { const w = o.body().angvel(); spin = Math.max(spin, Math.hypot(w.x, w.y, w.z)); }); assert.ok(spin < 0.6, `${spin}`); assert.ok(o.up() > 0.95);
});
test('a sensible plane holds together in turns and pull-outs, an absurd one folds its wings', () => {
  const o = air(plane(), 40, { breaks: true }); o.run(4, { drive: 1, steer: 1 }); o.run(3, { drive: 1, a: -1 }); o.run(3, { drive: 1, a: 1 }); o.run(4, { drive: 1, steer: -1 }); assert.deepEqual(o.broke, []); const s = start('Mallard Mk I'), t = new Strain(s.sim, s.b.parts), lost: string[] = []; for (const [sec, i] of [[8, { drive: 1, a: 1 }], [5, { drive: 1, steer: 1 }], [2, { drive: 1, a: -1 }], [4, { drive: 1, a: 1 }]] as [number, Partial<Input>][]) s.run(sec, i, () => { const r = t.after(); if (r) lost.push(r.what); }); assert.deepEqual(lost, []);
  // All that weight on two thin stalks, with the wings at their ends.
  const silly = plane({ engine: 'v12', span: 11, load: 12 }); silly.remove(silly.parts.filter(p => p.id === 'wing').map(p => p.uid)); for (const [side, f] of [[1, z], [-1, face('-z')]] as const) for (const p of [spec('beam', [1, 3, side], f, { n: 5 }), spec('wing', [1, 3, 6 * side], f, { n: 6 })]) assert.equal(silly.place([p]).length, 1);
  const a = air(silly, 40, { breaks: true }); a.run(4, { drive: 1, a: 1 }); assert.match(a.broke[0] ?? '', /gave way/);
});
test('with the engine off it glides down to the track and stands', () => {
  const s = start('Mallard Mk I'); s.track(); s.sim.spawn(s.m, [0, 118 + liftNeeded(s.b.parts), 0]); s.sim.bodies[0].setLinvel({ x: 24, y: 0, z: 0 }, true); let hit = 0; const strain = new Strain(s.sim, s.b.parts); let broke = 0; s.run(26, {}, () => { hit = Math.max(hit, s.sim.wheels.some(w => w.grounded) ? 0 : -s.sim.bodies[0].linvel().y); if (strain.after()) broke++; }); assert.ok(s.sim.wheels.filter(w => w.grounded).length >= 2); assert.ok(hit < 6, `came down at ${hit}`); assert.equal(broke, 0); s.run(5, { brake: true }); assert.ok(s.speed() < 1); assert.ok(qrot(s.main().q, [0, 1, 0])[1] > 0.9);
});
test('old propellers load as they were, mirrored blades keep their pitch, and garage machines still load', () => {
  const b = new Build(); b.load(JSON.stringify({ v: 1, parts: [['prop', 0, 4, 3, x, 1, 0, 'drive', 'auto', 1], ['prop', 0, 4, 9, x, 1, 0, 'drive', 'auto', 4]] })); assert.deepEqual(b.parts.map(p => p.tune), [1, 4]); const again = new Build(); again.load(b.serialize()); assert.deepEqual(again.parts.map(p => p.tune), [1, 4]); b.edit(b.parts.map(p => p.uid), { tune: 2 }); assert.deepEqual(b.parts.map(p => p.tune), [2, 3]);
  for (const e of EXAMPLES) { const c = new Build(); c.load(e.json()); facts(c); } assert.ok(dot(cross([1, 0, 0], [0, 1, 0]), [0, 0, 1]) === 1);
});
