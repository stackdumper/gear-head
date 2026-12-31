import test from 'node:test';
import assert from 'node:assert/strict';
import type { PartSpec } from '../src/build.ts';
import { Build, liftNeeded, spec } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { face } from '../src/examples.ts';
import type { V3 } from '../src/math.ts';
import { GRAVITY, H, Sim, idle } from '../src/sim.ts';
import { brace } from '../src/loose.ts';
import { RAPIER, car } from './util.ts';

const x = face('x'), y = face('y'), z = face('z'), GROUND = (1 << 16) | 0xffff;
interface Kind { n?: number; tune?: number; tower?: number; wheel?: number; motors?: boolean; engines?: number; firm?: boolean; bar?: boolean }
/** Two V12s on two long beams, and in front two towers on links, each with two shocks down to a light beam with the wheels. Every wheel beam hangs on two links side by side, which hold it twice over. */
function machine({ n = 3, tune = 1, tower = 5, wheel = 6, motors = false, engines = 2, firm = false, bar = true }: Kind = {}): Build {
  const b = new Build(), put = (...parts: PartSpec[]) => { for (const p of parts) { assert.equal(b.blocked(p), null, `${p.id} at ${p.pos}`); b.place([p]); } }, link = (pos: V3, to: V3) => put(spec('link', pos, 0, { to }));
  put(spec('beam', [-8, 1, -1], x, { n: 14 }), spec('beam', [-8, 1, 1], x, { n: 14 }), spec('v12', [-7, 2, 0], x)); if (engines > 1) put(spec('v12', [-7, 4, 0], x));
  put(spec('beam', [-8, 2, 0], y, { n: 4 })); if (motors) put(spec('bigmotor', [-7, 6, 0], x), spec('bigmotor', [-4, 6, 0], x));
  for (const s of [1, -1]) {
    put(spec('beam', [6 - n, 1, 2 * s], x, { n }), spec('beam', [6 - n, tower, 4 * s], x, { n }), spec('beam', [6 - n, 0, wheel * s], x, { n }));
    put(spec('axle', [4, 0, wheel * s - (s > 0 ? 0 : 3)], z, { n: 4 }), spec('wheelM', [4, 0, (wheel + 2) * s], z), spec('wheelM', [4, 0, (wheel + 3) * s], z));
    for (const X of [6 - n, 5]) { link([X, 1, 2 * s], [0, -1, (wheel - 2) * s]); link([X, 1, 2 * s], [0, tower - 1, 2 * s]); put(spec('shock', [X, tower, 4 * s], 0, { to: [0, -tower, (wheel - 4) * s], tune })); if (firm) link([X, tower, 4 * s], [0, 1 - tower, -5 * s]); }
  }
  if (bar) for (const X of [6 - n, 5]) link([X, tower, 4], [0, 0, -8]);
  return b;
}
function drop(b: Build, height: number, drive: number, seconds = 6) {
  const sim = new Sim(RAPIER), m = compile(b.parts); sim.world.createCollider(RAPIER.ColliderDesc.cuboid(6000, 1, 6000).setTranslation(0, 299, 0).setCollisionGroups(GROUND)); sim.world.step();
  sim.spawn(m, [0, 300 + liftNeeded(b.parts) + 0.02 + height, 0]); const mass = sim.bodies.reduce((s, q) => s + q.mass(), 0);
  /** Speed and height together, as the height in studs that they are worth. */
  const worth = () => sim.bodies.reduce((s, q) => { const v = q.linvel(), w = q.angvel(), e = q.effectiveAngularInertia().elements; return s + (q.mass() * (v.x ** 2 + v.y ** 2 + v.z ** 2) + e[0] * w.x ** 2 + e[3] * w.y ** 2 + e[5] * w.z ** 2 + 2 * (e[1] * w.x * w.y + e[2] * w.x * w.z + e[4] * w.y * w.z)) / 2 + q.mass() * GRAVITY * (q.worldCom().y - 300); }, 0) / mass / GRAVITY;
  const before = worth(); let off = 0, late = 0, most = -Infinity, long = 0;
  for (let k = 0; k < seconds / H; k++) { sim.step({ ...idle(), drive: k * H > 1 ? drive : 0 }); const s = Math.max(...sim.links.map(l => Math.abs(l.now - l.length))); off = Math.max(off, s); if (s > 0.1) long += H; if (k * H > seconds - 1) late = Math.max(late, s); most = Math.max(most, worth()); }
  sim.free(); return { off, late, long, gain: most - before };
}
const KINDS: [string, Kind][] = [['as it was built', {}], ['stiffest shocks', { tune: 4 }], ['two studs wide', { n: 2, tune: 4 }], ['more motors', { motors: true }], ['no bar across', { bar: false }], ['held firmly', { firm: true, tune: 4 }], ['low and long, one engine', { tower: 4, wheel: 7, engines: 1, tune: 3 }]];
test('links that hold a light piece twice over do not fight, stretch or make speed out of nothing', () => {
  for (const [name, kind] of KINDS) for (const [height, drive] of [[0, 0], [0, 1], [6, 0], [12, 0]]) {
    const r = drop(machine(kind), height, drive), say = `${name}, dropped ${height}, drive ${drive}: ${JSON.stringify(r)}`;
    assert.ok(r.off < 0.35, say); assert.ok(r.long < 0.25, say); assert.ok(r.late < 0.02, say); assert.ok(r.gain < 0.4, say);
  }
});
test('the bench says when a tower or a wheel is not held firmly', () => {
  const text = (k: Kind) => compile(machine(k).parts).notes.map(n => n.text).join('\n');
  assert.match(text({}), /can still sway sideways, and a shock absorber pushes on it/);
  assert.doesNotMatch(text({ firm: true }), /sway/);
});
test('a note names each loose piece once, says which way it goes, and the links it asks for hold it', () => {
  const b = car(); let m = compile(b.parts); assert.equal(m.notes.length, 2, m.notes.map(n => n.text).join()); for (const n of m.notes) { assert.equal(b.parts.find(p => p.uid === n.uid)!.id, 'tee'); assert.match(n.text, /T-box can still sway sideways, and the wheels go with it/); }
  for (let k = 0; k < 2; k++) { const bars = brace(m, m.notes[0].loose!); assert.ok(bars.length); assert.equal(b.place(bars.map(l => spec('link', l.pos, 0, { to: l.to }))).length, bars.length); m = compile(b.parts); } assert.deepEqual(m.notes, []);
});
