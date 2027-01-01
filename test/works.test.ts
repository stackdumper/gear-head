import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { massOf } from '../src/balance.ts';
import { rockStand, treeStand } from '../src/breaks.ts';
import type { PartSpec } from '../src/build.ts';
import { Build, defOf, mirrored, spec, standing } from '../src/build.ts';
import { jointHints } from '../src/controls.ts';
import { compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { setWorld } from '../src/land.ts';
import type { V3 } from '../src/math.ts';
import { len, sub } from '../src/math.ts';
import { toWorld } from '../src/park.ts';
import type { Input } from '../src/sim.ts';
import { GRAVITY, H, Sim, idle } from '../src/sim.ts';
import { Strain } from '../src/strain.ts';
import { feetOf } from '../src/stuck.ts';
import type { Aim } from '../src/works.ts';
import { PULLED } from '../src/works.ts';
import { PISTON, ROPE, WINCH, WORK_PARTS } from '../src/workparts.ts';
import { PROPS, groundAt } from '../src/world.ts';
import { RAPIER } from './util.ts';

type Dir = Parameters<typeof face>[0];
const at = (id: string, x: number, y: number, z: number, dir: Dir = 'x', o: Partial<PartSpec> = {}) => spec(id, [x, y, z], face(dir), o), two = (p: PartSpec) => [p, mirrored(p)];
const put = (b: Build, ...ps: PartSpec[]) => { for (const p of ps) { assert.equal(b.blocked(p), null, `${p.id} at ${p.pos}`); b.place([p]); } return b; };
const example = (n: string) => { const b = new Build(); b.load(EXAMPLES.find(e => e.name === n)!.json()); return b; };
const saved = (n: string) => { const b = new Build(); b.load(readFileSync(new URL(`./machines/${n}.json`, import.meta.url), 'utf8')); return b; };
const weight = (ps: PartSpec[]) => ps.reduce((s, p) => s + massOf(p as Parameters<typeof massOf>[0]), 0) * GRAVITY;
/** On a flat, endless plate high above the meadow, or somewhere in the world. */
function out(b: Build, where: [number, number] | null = null, yaw = 0) {
  setWorld(1); const sim = new Sim(RAPIER), m = compile(b.parts), up = standing(b.parts) + 0.03, { works } = sim;
  if (!where) { sim.world.createCollider(RAPIER.ColliderDesc.cuboid(400, 1, 400).setTranslation(0, 99, 0).setCollisionGroups((1 << 16) | 0xffff)); sim.world.step(); sim.spawn(m, [0, 100 + up, 0]); } else { sim.spawn(m, [0, up, 0]); sim.respawn([where[0], groundAt(...where) + up + 0.4, where[1]], yaw); }
  const run = (sec: number, input: Partial<Input> = {}, each?: (t: number) => unknown) => { for (let i = 0; i < sec / H; i++) { sim.step({ ...idle(), ...input }); if (each?.(i * H)) return i * H; } return null; };
  const pos = (): V3 => { const c = sim.bodies[sim.m!.main].worldCom(); return [c.x, c.y, c.z]; }, speed = () => { const v = sim.bodies[sim.m!.main].linvel(); return Math.hypot(v.x, v.y, v.z); };
  const tree = (x: number, size: number, z = 0) => sim.breaks.put({ ...treeStand(x, 100, z, size, 0, 0, 0, 0.25 * size, 2 * size) })!, rock = (x: number, size: number) => sim.breaks.put(rockStand(x, 100 + size * 0.9, 0, size, 0, 0), RAPIER.ColliderDesc.ball(size))!;
  /** A low wall in front of the wheels, so that it is the rope that has to give way. */ const wall = (x: number) => { sim.world.createCollider(RAPIER.ColliderDesc.cuboid(0.5, 1.5, 6).setTranslation(x, 101.5, 0).setCollisionGroups((1 << 16) | 0xffff)); };
  return { wall, b, sim, m, works, run, pos, speed, tree, rock };
}
const hook = (s: ReturnType<typeof out>) => { const a = s.works.toggle(); assert.ok(Array.isArray(a), `${a}`); return (a as Aim[])[0]; };
const buggy = () => put(example('First Buggy'), at('winch', 6, 1, 0));

/** A heavy frame that lies on the ground, with whatever is to be tried out on top. */
const frame = (...extra: PartSpec[]) => put(new Build(), ...two(at('beam', -7, 0, 3, 'x', { n: 15 })), ...two(at('beam', -7, 0, 1, 'x', { n: 15 })), at('beam', -7, 0, 2, 'z', { n: 1 }), at('beam', -7, 0, -2, 'z', { n: 1 }), ...[-7, 0, 7].map(x => at('beam', x, 1, -3, 'z', { n: 7 })), ...[-1, 0, 1].map(z => at('ballast', -7, 2, z)), ...extra);
const hoist = (o: Partial<PartSpec> = {}) => frame(at('beam', 0, 2, 0, 'y', { n: 9 }), at('beam', 1, 10, 0, 'x', { n: 6 }), at('winch', 6, 9, 0, '-y', o), at('beam', 5, 3, 0, 'x', { n: 3 }), ...[5, 6, 7].map(x => at('ballast', x, 4, 0)), at('rope', 6, 4, 0, 'x', { to: [0, 4, 0] }));
const jack = (n: number, o: Partial<PartSpec> = {}) => frame(at('piston', 0, 2, 0, 'y', o), at('beam', -7, 5, 0, 'x', { n: 15 }), ...Array.from({ length: n }, (_, i) => { const k = i % 15, x = k % 2 ? (k + 1) / 2 : -k / 2; return at('ballast', x, 6 + Math.floor(i / 15), 0); }));
/** A V8 that turns a drum through two gears. */
const puller = (...extra: PartSpec[]) => put(new Build(), ...two(at('beam', -7, 0, 2, 'x', { n: 14 })), at('beam', -7, 0, -1, 'z', { n: 3 }), at('beam', 6, 0, -1, 'z', { n: 3 }), ...two(at('wheelL', -6, 0, 3, 'z')), ...two(at('wheelL', 5, 0, 3, 'z')), at('beam', -1, 0, -1, 'z', { n: 3 }), at('beam', 4, 0, -1, 'z', { n: 3 }), at('v8', 1, 2, 0), at('beam', 1, 1, -2, 'z', { n: 5 }), at('gear8', 4, 2, 0), at('gear40', 4, 5, 0), at('beam', 5, 1, -2, 'z', { n: 5 }), at('beam', 5, 2, 0, 'y', { n: 4 }), at('axle', 4, 5, 0, 'x', { n: 2 }), at('drum', 6, 5, 0), at('beam', 6, 1, 0, 'y', { n: 4 }), ...extra);

test('a truck that got stuck in the mud pulls itself out on a tree', () => {
  const s = out(saved('boghopper'), toWorld(240, 285) as [number, number]); s.run(16, { drive: 1 }); assert.ok(s.speed() < 0.5, `${s.speed()}`); const deep = Math.max(...feetOf(s.sim).map(f => f.deep)), p = s.pos(); assert.ok(deep > 1, `${deep}`); s.run(3, { drive: 1 }); assert.ok(len(sub(s.pos(), p)) < 2, 'the engine does not help');
  const a = hook(s), from = s.pos(); assert.ok(a.holds > 6000, `${a.end.what} ${a.holds}`); s.run(12, { a: 1 }); assert.ok(len(sub(s.pos(), from)) > 12, `${len(sub(s.pos(), from))}`); assert.ok(Math.max(...feetOf(s.sim).map(f => f.deep)) < 0.6); assert.equal(s.works.toggle(), 'released');
});
test('a tank of eight tonnes with its engine off is pulled through the mud', () => {
  const b = put(example('Mud Badger'), at('winch', 7, 2, 0)); let k = 0; for (const y of [2, 3, 4, 5]) for (let x = -6; x < 0; x++) for (const z of [1, -1, 0, 2, -2]) if (k < 30 && !b.blocked(at('ballast', x, y, z))) { b.place([at('ballast', x, y, z)]); k++; }
  const s = out(b, toWorld(222, 284) as [number, number]); s.run(3); hook(s); const p = s.pos(); s.run(5, { a: 1 }); assert.ok(weight(b.parts) > 6000); assert.ok(len(sub(s.pos(), p)) > 8, `${len(sub(s.pos(), p))}`);
});
test('a small tree comes down when it is pulled too hard, a big one and a rock hold, and the rope keeps the trunk', () => {
  assert.deepEqual(compile(puller().parts).notes, []); const s = out(puller()), small = s.tree(25, 0.9); s.wall(8); s.run(0.5); const a = hook(s); assert.ok(a.end.stand === small); assert.ok(Math.abs(a.holds - small.strength * PULLED) < 1e-6); s.run(8, { drive: 1 }, () => s.works.news.length); assert.equal(s.works.news[0]?.kind, 'felled'); assert.ok(!s.sim.breaks.stands(small)); s.run(0.1); assert.ok(s.works.lines[0].end?.body, 'the rope still holds the trunk');
  for (const big of [(q: typeof s) => q.tree(25, 2.6), (q: typeof s) => q.rock(25, 1.5)]) { const q = out(buggy()), it = big(q); q.run(0.5); assert.ok(hook(q).end.stand === it); q.run(10, { a: 1 }); assert.ok(q.sim.breaks.stands(it)); assert.equal(q.works.news.length, 0); assert.ok(q.pos()[0] > 10, `${q.pos()}`); assert.ok(q.speed() < 0.3); }
});
test('the pointer chooses what the rope is hooked onto, and nothing is hooked behind, underneath or on itself', () => {
  const s = out(buggy()), near = s.tree(18, 2.6, 4), far = s.tree(30, 2.6, -8), back = s.tree(-15, 2.6); s.run(0.5); const at = (x: number, z: number) => { const o: V3 = [-10, 112, 0], v = sub([x, 102, z], o), l = len(v); return s.works.aims({ o, d: [v[0] / l, v[1] / l, v[2] / l] })[0]; };
  assert.ok(s.works.aims()[0].end.stand === near); assert.ok(at(30, -8).end.stand === far); assert.ok(at(-15, 0).end.stand !== back); assert.ok(at(5, 9).end.stand === near); for (const t of [near, far]) s.sim.breaks.pull(t, [0, 101, 0], [0, 0, 1]); for (const f of s.sim.breaks.fallen) f.body?.setTranslation({ x: 200, y: 101, z: 0 }, true); s.run(0.05); assert.equal(s.works.toggle(), 'nothing');
});
test('a rope pulls and never pushes', () => {
  const s = out(buggy()); s.tree(20, 2.6); s.run(0.5); hook(s); const l = s.works.lines[0]; let least = 0; const x = s.pos()[0]; s.run(2, { a: -1 }, () => { least = Math.min(least, l.pull); }); assert.ok(l.out - l.now > 2, 'it hangs slack'); assert.ok(least > -1e-6); assert.ok(l.pull < 1); assert.ok(Math.abs(s.pos()[0] - x) < 0.5, 'letting out moves nothing');
  s.run(3, { drive: -1 }); assert.ok(l.now < l.out + 1, 'and it is a leash'); assert.ok(l.now > l.out - 1);
});
test('winch, brake and rope keep to their figures, and no more work comes out than its motor can do', () => {
  const s = out(put(buggy(), at('winch', 6, 2, 0))); s.tree(30, 2.6); s.run(0.5); s.works.hook(s.works.lines[0], hook(s).end); let most = 0, fast = 0, done = 0, e0 = s.sim.bodies.reduce((q, b) => q + b.mass() * GRAVITY * b.worldCom().y, 0);
  const energy = () => s.sim.bodies.reduce((q, b) => { const v = b.linvel(); return q + b.mass() * (GRAVITY * b.worldCom().y + (v.x * v.x + v.y * v.y + v.z * v.z) / 2); }, 0);
  s.run(3, { a: 1 }, () => { for (const l of s.works.lines) { most = Math.max(most, l.pull); fast = Math.max(fast, l.pace); done += Math.max(0, l.pull * l.pace) * H; assert.ok(l.pull * l.pace < WINCH.pull * WINCH.pace / 4 * 1.25, `${l.pull * l.pace}`); } }); assert.ok(most < WINCH.brake * 1.01); assert.ok(fast <= WINCH.pace * 1.001); assert.ok(energy() - e0 < done * 1.05 + 5, `${energy() - e0} from ${done}`);
});
test('a drum takes what the shaft gives, and the pull is felt by the engine', () => {
  const s = out(puller()); s.wall(8); s.tree(30, 2.6); s.run(0.5); hook(s); const l = s.works.lines[0]; let most = 0, slow = 99, fast = 0; s.run(10, { drive: 1 }, () => { most = Math.max(most, l.pull); fast = Math.max(fast, l.pace); if (l.pull > 5000) slow = Math.min(slow, s.sim.engines[0].speed); }); assert.ok(most > 5000, `${most}`); assert.ok(fast > 0.5); assert.ok(slow < 70, `${slow}`);
});
test('a crane lifts, holds and lowers on a rope between two parts', () => {
  const s = out(hoist()), l = s.works.lines[0], load = s.sim.bodies[l.end!.own], w = load.mass() * GRAVITY, y = () => load.worldCom().y; assert.equal(s.m.notes.length, 0); assert.equal(s.works.toggle(), 'nothing', 'a tied rope is not hooked on anywhere'); s.run(3); const a = y(); s.run(1.5, { a: 1 }); const b = y(); assert.ok(b > a + 1.2, `${a} ${b}`);
  s.run(1); const c = y(); s.run(4); assert.ok(Math.abs(y() - c) < 0.05); assert.ok(Math.abs(l.pull - w) < w * 0.06, `${l.pull} for ${w}`); s.run(1, { a: -1 }); assert.ok(y() < c - 1);
  const f = out(hoist({ spin: 'ccw' })), g = f.sim.bodies[f.works.lines[0].end!.own]; f.run(3); f.run(1, { a: -1 }); assert.ok(g.worldCom().y > a + 0.5, 'flipped, the other key lifts');
});
test('an overloaded rope snaps when things may break, and never when they may not', () => {
  for (const [strength, snaps] of [[Infinity, false], [0.3, true]] as const) { const s = out(puller()); s.wall(8); s.tree(30, 2.6); s.run(0.5); hook(s); s.works.strength = strength; s.run(9, { drive: 1 }); assert.equal(s.works.news.some(n => n.kind === 'snapped'), snaps, `${strength}`); assert.equal(!s.works.lines[0].end, snaps); }
  const s = out(hoist()); s.run(2); s.works.strength = 0.03; s.run(1); assert.equal(s.works.news[0]?.kind, 'snapped'); s.works.strength = Infinity; s.run(1); assert.equal(s.sim.m!.ropes.length, 0); assert.ok(s.pos().every(Number.isFinite));
});
test('the strain readout knows the winch and the piston', () => {
  for (const [b, key] of [[hoist(), 'a'], [jack(20), 'b']] as const) { const s = out(b), t = new Strain(s.sim); t.breaks = false; assert.ok(t); let worst = 0; s.run(2, { [key]: 1 }, () => { t.after(); worst = Math.max(worst, ...t.bonds.map(q => q.load)); }); assert.ok(worst > 0.01 && Number.isFinite(worst), `${worst}`); }
});
test('a piston moves, stops at its ends, holds where it is, and stalls under too much', () => {
  const s = out(jack(4)), j = s.sim.joints[0]; s.run(1); assert.ok(Math.abs(j.value) < 0.05); s.run(0.6, { b: 1 }); const mid = j.value; assert.ok(mid > 0.6 && mid < 1.6, `${mid}`); s.run(3); assert.ok(Math.abs(j.value - mid) < 0.08, `${j.value} ${mid}`); s.run(2, { b: 1 }); assert.ok(Math.abs(j.value - 3) < 0.06, `${j.value}`); s.run(3, { b: -1 }); assert.ok(Math.abs(j.value) < 0.06, `${j.value}`);
  const w = (n: number) => weight(jack(n).parts.filter(p => p.pos[1] >= 5)); assert.ok(w(40) > PISTON.push && w(40) < PISTON.hold, `${w(40)}`); const q = out(jack(40)), k = q.sim.joints[0]; q.run(1); q.run(2, { b: 1 }); assert.ok(Math.abs(k.value) < 0.1, `${k.value}`); assert.ok([...q.works.rams.values()][0].stuck > 0.5);
  for (const [tune, far] of [[0, 1], [2, 2]]) { const t = out(jack(2, { tune })); t.run(3, { b: 1 }); assert.ok(Math.abs(t.sim.joints[0].value - far) < 0.06, `${t.sim.joints[0].value}`); }
});
test('a piston does no more work than its pump', () => {
  for (const n of [2, 12, 22]) { const s = out(jack(n)), j = s.sim.joints[0], r = [...s.works.rams.values()][0]; s.run(0.5); let was = j.value, most = 0, sum = 0; s.run(0.8, { b: 1 }, () => { sum += (j.value - was) * r.load; was = j.value; most = Math.max(most, sum); }); assert.ok(most / 0.8 < PISTON.push * PISTON.pace / 4 * 1.1, `${most / 0.8}`); }
});
test('working machines come to rest', () => { for (const b of [hoist(), jack(10), saved('loglifter'), saved('boghopper'), saved('littlecrane')]) { const s = out(b); s.run(4); let v = 0; s.run(2, {}, () => { for (const q of s.sim.bodies) { const a = q.linvel(); v = Math.max(v, Math.hypot(a.x, a.y, a.z)); } }); assert.ok(v < 0.15, `${b.name} ${v}`); } });

/** Puts something loose under the jaws of the lifter and grabs it. */
function lift(kind: string, name = 'loglifter') {
  const s = out(saved(name)), j = s.works.jaws[0], i = PROPS.findIndex(p => p.kind === kind && p.mass! > 0 && p.job === undefined), p = PROPS[i]; assert.ok(i >= 0, kind); s.run(1); s.run(1.5, { b: 1 }); const g = s.works.mouth(j), h = p.shape === 'ball' ? p.size[0] : p.size[1]; s.sim.moveProp(i, [g[0] - 1.5, 100 + h + 0.03, g[2]]); s.run(0.5); let n = 0; s.run(3, { b: -1 }, () => s.works.within(j) && n++ > 4);
  const y = () => s.sim.props[i].body!.translation().y; return { ...s, i, j, y };
}
test('a grabber takes a crate, lifts it, and lets it go', () => {
  const s = lift('crate'), a = s.y(); assert.equal(s.works.press('z'), null); assert.equal(s.works.press('x'), 'held'); assert.ok(s.works.holding(s.i)); s.run(1.6, { b: 1 }); const up = s.y(); assert.ok(up > a + 1.5, `${a} ${up}`); s.run(2); assert.ok(s.j.off < 0.05); assert.ok(Math.abs(s.y() - up) < 0.2);
  assert.equal(s.works.press('x'), 'released'); s.run(1.5); assert.ok(s.y() < a + 0.3, `${s.y()}`); assert.ok(s.pos().every(Number.isFinite));
});
test('what is held comes along when the machine is set upright or loses a part', () => {
  const s = lift('crate'); s.works.press('x'); s.run(1.6, { b: 1 }); s.sim.reform(compile(s.sim.m!.parts, s.sim.cuts)); s.run(0.5); assert.ok(s.works.jaws[0].end); assert.ok(s.works.jaws[0].off < 0.1);
  s.sim.respawn([10, 100 + standing(s.b.parts) + 0.1, 10], 1); s.run(1.5); const j = s.works.jaws[0]; assert.ok(j.end, 'still held'); assert.ok(j.off < 0.25, `${j.off}`); s.run(1.5, { b: 1 }); assert.ok(j.off < 0.05, `${j.off}`); const t = s.sim.props[s.i].body!.translation(); assert.ok(len(sub([t.x, t.y, t.z], s.works.mouth(j))) < 3);
});
/** A buggy that takes hold of what is right in front of it. */
const nose = () => put(example('Mud Badger'), at('grabber', 7, 2, 0));
test('a grabber holds on to a rock, a tree and a felled trunk', () => {
  for (const kind of ['rock', 'tree', 'trunk']) {
    const s = out(nose()), it = kind === 'rock' ? s.rock(13, 1.6) : s.tree(13, kind === 'tree' ? 2.6 : 1); s.run(0.5); const j = s.works.jaws[0];
    if (kind === 'trunk') { s.sim.breaks.pull(it, [13, 102, 0], [0, 0, 1]); s.run(3); const f = s.sim.breaks.fallen[0].body!, g = s.works.mouth(j); f.setTranslation({ x: g[0] + 0.3, y: g[1], z: 0 }, true); s.run(0.02); } else s.run(6, { drive: 0.5 }, () => s.works.within(j));
    assert.equal(s.works.press('x'), 'held', kind); assert.equal(j.end!.what, kind === 'rock' ? 'rock' : kind === 'tree' ? 'big tree' : 'felled trunk'); s.run(1); const p = s.pos(); s.run(2, { drive: -1 }); assert.ok(s.works.jaws[0].pull < 3000 * 2);
    if (kind === 'trunk') { assert.ok(s.works.jaws[0].end, 'drags it'); assert.ok(s.pos()[0] < p[0] - 2, `${s.pos()[0] - p[0]}`); } else if (j.end) assert.ok(len(sub(s.pos(), p)) < 1.2, `${kind} ${len(sub(s.pos(), p))}`); else assert.equal(s.works.news[0].kind, 'slipped');
    s.run(1); assert.ok(s.pos().every(Number.isFinite));
  }
});
test('ropes and jaws stay where they are when the world is counted from another point', () => {
  const s = out(buggy()); s.tree(20, 2.6); s.run(0.5); hook(s); const e = s.works.lines[0].end!, x = e.at[0]; s.works.shift(-7, 3); assert.equal(e.at[0], x - 7);
});
test('the new parts are saved, mirrored, copied and undone like all others', () => {
  const b = frame(at('winch', 3, 2, 2, 'x', { channel: 'c', spin: 'ccw' }), at('drum', 0, 2, 2, 'z'), at('piston', -3, 2, 2, 'y', { tune: 1, channel: 'a' }), at('grabber', 5, 2, 2, 'y', { channel: 'v' }), at('rope', 0, 2, 2, 'x', { to: [3, 0, 0], tune: 2 })), plain = (q: Build) => q.parts.map(({ uid: _, ...p }) => p), c = new Build(); c.load(b.serialize());
  const pick = (q: Build) => JSON.stringify(q.parts.filter(p => WORK_PARTS.some(w => w.id === p.id)).map(p => [p.id, p.pos, p.rot, p.channel, p.spin, p.tune ?? null, p.to ?? null])); assert.equal(pick(c), pick(b)); assert.equal(c.parts.length, b.parts.length);
  const mine = b.parts.filter(p => WORK_PARTS.some(w => w.id === p.id)); assert.equal(mine.length, 5); for (const p of mine) { const q = b.mirrored(p); assert.equal(q.pos[2], -p.pos[2]); assert.equal(b.blocked(q), null, p.id); b.place([q]); assert.deepEqual(b.mirrored(q).pos, p.pos); } assert.equal(compile(b.parts).ropes.length, 2);
  const n = plain(b).length; b.undo(); assert.equal(b.parts.length, n - 1); b.redo(); assert.equal(plain(b).length, n);
});
test('the keys are shown, and there is a word when something cannot work', () => {
  const text = (b: Build) => jointHints(out(b).sim, []).map(h => h.join(' ')).join('; '); assert.match(text(buggy()), /R F wind in, let out.*U hook the rope on/); assert.match(text(saved('loglifter')), /T G piston out, in.*X grab/); assert.doesNotMatch(text(hoist()), /\bU\b/);
  const says = (b: Build) => compile(b.parts).notes.map(n => n.text).join(' '); assert.match(says(frame(at('drum', 0, 2, 0))), /Nothing turns it/); assert.match(says(frame(at('winch', 0, 2, 0), at('beam', 2, 2, 0, 'y', { n: 1 }))), /right in front of the rope/); assert.match(says(frame(at('rope', -7, 0, 3, 'x', { to: [3, 0, -2] }))), /same piece/);
});
test('all of them are in the shop, and machines without them have nothing of it', () => {
  for (const p of WORK_PARTS) assert.ok(defOf({ id: p.id } as PartSpec).desc.length > 40); assert.ok(ROPE.most >= ROPE.reach);
  const s = out(example('First Buggy')); assert.equal(s.works.any, false); assert.equal(s.works.rams.size, 0); assert.deepEqual(s.works.bodies(), []); assert.deepEqual(s.works.aims(), []);
});
