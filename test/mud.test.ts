import test from 'node:test';
import assert from 'node:assert/strict';
import { Build, mirrored, spec, standing } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { MARSH, TILE, at, landAt, lie, roadsIn, sample, setWorld } from '../src/land.ts';
import { STUFF, chord, settle } from '../src/mire.ts';
import { HOLLOW, TRAILS, gatesOf, lineOf, sideOf, toWorld } from '../src/park.ts';
import { qrot } from '../src/math.ts';
import { setDown } from '../src/rescue.ts';
import { MOST, Ruts } from '../src/ruts.ts';
import type { Input } from '../src/sim.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { softAt } from '../src/soft.ts';
import { feetOf, mudSays } from '../src/stuck.ts';
import { TrailRun, noteTrail, tidyTrails } from '../src/trails.ts';
import { groundAt } from '../src/world.ts';
import { RAPIER } from './util.ts';

/** A plain truck: a V8 on top, one shaft below it to both axles, differentials that lock with V and a low range on X. */
function truck({ wheel = 'wheelL', front = true } = {}): Build {
  const at = (id: string, x: number, y: number, z: number, dir: Parameters<typeof face>[0] = 'x', o = {}) => spec(id, [x, y, z], face(dir), o), two = (p: ReturnType<typeof at>) => [p, mirrored(p)], b = new Build();
  const list = [...two(at('beam', -7, 0, 2, 'x', { n: 14 })), at('beam', -7, 0, -1, 'z', { n: 3 }), at('beam', 6, 0, -1, 'z', { n: 3 }), at('lockdiff', -6, 0, 0, 'x', { channel: 'v', tune: 0 }), ...(front ? [at('lockdiff', 5, 0, 0, 'x', { channel: 'v', tune: 0 })] : []), at('axle', -5, 0, 0, 'x', { n: front ? 10 : 3 }), at('gear24', -4, 0, 0),
    at('beam', -2, 1, -2, 'z', { n: 5 }), at('beam', 2, 1, -2, 'z', { n: 5 }), at('v8', 1, 2, 0), at('gearbox', 0, 2, 0, '-x'), at('lowrange', -2, 2, 0, '-x', { channel: 'x', tune: 1 }), at('gear8', -4, 2, 0),
    ...([[-6, 'spring', true], [5, 'steer', front]] as [number, string, boolean][]).flatMap(([x, hub, driven]) => [...(driven ? two(at('axle', x, 0, 1, 'z', { n: 2 })) : []), ...two(at(hub, x, 0, 3, 'z')), ...two(at(wheel, x, 0, 4, 'z'))]), at('seat', 6, 1, 0)];
  for (const p of list) { const why = b.blocked(p); assert.equal(why, null, `${p.id} at ${p.pos}`); b.place([p]); } return b;
}
const example = (n: string) => { const b = new Build(); b.load(EXAMPLES.find(e => e.name === n)!.json()); return b; };
function out(b: Build, u: number, v: number, du: number, dv: number) {
  setWorld(1); const sim = new Sim(RAPIER), m = compile(b.parts); sim.spawn(m, [0, standing(b.parts), 0]); const [x, z] = toWorld(u, v), s = sideOf(); sim.respawn([x, groundAt(x, z) + standing(b.parts) + 0.6, z], Math.atan2(-s * dv, du));
  const at = () => { const c = sim.bodies[m.main].worldCom(); return [c.x - HOLLOW.x, s * c.z]; }, run = (sec: number, input: Partial<Input> | (() => Partial<Input>), each?: () => boolean) => { for (let i = 0; i < sec / H; i++) { sim.step({ ...idle(), ...(typeof input === 'function' ? input() : input) }); if (each?.()) return i * H; } return null; }; run(1, {});
  return { sim, m, at, run, speed: () => { const q = sim.bodies[m.main].linvel(); return Math.hypot(q.x, q.z); }, deep: () => Math.max(0, ...feetOf(sim).map(f => f.deep)) };
}
/** Straight through the free mud pit, 66 studs of it. Returns how far it came and the deepest it went. */
function pit(b: Build, keys: ('v' | 'x')[] = [], sec = 14) { const t = out(b, 192, 292, 1, 0), [u0] = t.at(); for (const k of keys) t.sim.toggleClutch(k); let far = 0, deep = 0; t.run(sec, { drive: 1 }, () => { far = Math.max(far, t.at()[0] - u0); deep = Math.max(deep, t.deep()); return far > 66; }); return { ...t, far, deep }; }
/** Follows the line of a trail like a patient driver who aims a little ahead. */
function follow(b: Build, i: number, keys: ('v' | 'x')[], sec: number) {
  const L = lineOf(i), g = gatesOf(i)[0], t = out(b, g.u - g.du * 9, g.v - g.dv * 9, g.du, g.dv), run = new TrailRun(); for (const k of keys) t.sim.toggleClutch(k); let seg = 0, steer = 0, drive = 1, done = 0, passed = 0, beat = 0; const n = L.u.length;
  t.run(sec, () => ({ drive, steer }), () => {
    const [u, v] = t.at(), e = run.update(H, u + HOLLOW.x, v * sideOf()); if (e?.kind === 'mark') passed++; if (e?.kind === 'done') { done = e.time; return true; } if (beat++ % 4) return false;
    for (let k = seg; k < Math.min(n, seg + 14); k++) if (Math.hypot(L.u[k] - u, L.v[k] - v) < Math.hypot(L.u[seg] - u, L.v[seg] - v)) seg = k;
    const a = Math.min(n - 1, seg + 8), f = qrot(t.sim.pose(t.m.main).q, t.sim.forward()), fv = f[2] * sideOf(); let du = L.u[a] - u, dv = L.v[a] - v; if (a === n - 1 && Math.hypot(du, dv) < 14) { const z = gatesOf(i).at(-1)!; du = z.du; dv = z.dv; }
    steer = Math.max(-1, Math.min(1, -Math.atan2(f[0] * dv - fv * du, f[0] * du + fv * dv) * sideOf() * 2.5)); drive = t.speed() > 9 ? 0 : t.speed() > 7 ? 0.4 : 1; return false;
  }); return { done, passed };
}

test('a wheel sinks further under more weight, and less when it is wide or large', () => {
  const deep = (load: number, half: number, r: number) => settle(load, STUFF.mud.firm, 0, 3, z => 2 * half * chord(r, z)); assert.ok(deep(400, 0.5, 2.25) > deep(200, 0.5, 2.25) * 1.3); assert.ok(deep(300, 1, 2.25) < deep(300, 0.5, 2.25) * 0.8); assert.ok(deep(300, 0.5, 2.25) < deep(300, 0.5, 1)); assert.equal(deep(1e6, 0.5, 2.25), 3);
});
test('in the same mud, locks, big wheels and tracks pay off', () => {
  const open = pit(truck()), locked = pit(truck(), ['v']), small = pit(truck({ wheel: 'wheelS' }), ['v'], 8), tracks = pit(example('Mud Badger'));
  assert.ok(open.far < 62, `open ${open.far}`); assert.ok(locked.far > 66, `locked ${locked.far}`); assert.ok(small.far < 30, `small ${small.far}`); assert.ok(tracks.far > 66); assert.ok(tracks.deep < locked.deep * 0.75, `${tracks.deep} ${locked.deep}`);
  const says = mudSays(open.sim, feetOf(open.sim), 1, 0); assert.match(says!.text, /Lock the differentials with V/); assert.ok(open.sim.mire.ruts.plots.size > 3);
});
test('low range digs less under a heavy foot', () => { const high = pit(truck(), ['v']), low = pit(truck(), ['v', 'x'], 40); assert.ok(low.far > 66, `${low.far}`); assert.ok(low.deep < high.deep, `${low.deep} ${high.deep}`); });
test('ruts stay, and take no more room than so much', () => {
  setWorld(1); const r = new Ruts(), [x, z] = toWorld(229, 292), press = (a: number, b: number) => r.press(a, b, 1, 0, 0.5, 1, 2.25, 0.8, 0.2, 1, 0); press(x, z); assert.ok(r.rut(x, z) > 0.6); assert.ok(r.heap(x, z + 0.9) > 0.02); 
  for (let i = 0; i < 500; i++) { press(x + (i % 20), z + (i % 7)); } assert.ok(r.plots.size < 14); const seen = new Set<string>();
  setWorld(1, 0); const marsh: [number, number][] = []; for (let a = -19200; a < 19200; a += TILE) for (let b = -19200; b < 19200; b += TILE) { sample(a + TILE / 2, b + TILE / 2, 40, false); lie(); if (at.h > at.water && at.w[MARSH] > 0.6) marsh.push([a, b]); }
  for (const [a0, b0] of marsh) for (let a = a0; a < a0 + 70 && seen.size < MOST * 1.1; a += 10) for (let b = b0; b < b0 + 70 && seen.size < MOST * 1.1; b += 10) if (softAt(a + 5, b + 5) > 0.3) { press(a + 5, b + 5); seen.add(`${Math.floor((a + 5) / 10)},${Math.floor((b + 5) / 10)}`); } assert.ok(seen.size > MOST, `${seen.size}`); assert.ok(r.plots.size <= MOST); assert.ok(r.bytes < 4.4e6); setWorld(1);
});
test('Boggy Hollow lies clear of every road, and is the same in every world', () => {
  const [a, b] = [150, 5].map(k => { setWorld(k); return [0, 1, 2].map(i => { const L = lineOf(i), k = L.u.length >> 1; return landAt(...toWorld(Math.round(L.u[k] / 2.5) * 2.5, HOLLOW.near + Math.round((L.v[k] - HOLLOW.near) / 2.5) * 2.5)); }); }); a.forEach((h, i) => assert.ok(Math.abs(h - b[i]) < 1e-6));
  for (let w = 1; w <= 40; w++) { setWorld(w); const s = sideOf(); for (const r of roadsIn(HOLLOW.x, -HOLLOW.far, HOLLOW.x + HOLLOW.long, HOLLOW.far)) for (let i = 0; i < r.x.length; i += 2) { assert.ok(softAt(r.x[i], r.z[i]) < 0.05, `world ${w}: mud on the road`); for (const t of [0, 1, 2]) { const L = lineOf(t); for (let p = 0; p < L.u.length; p += 6) assert.ok(Math.hypot(r.x[i] - HOLLOW.x - L.u[p], r.z[i] * s - L.v[p]) > 22, `world ${w}, ${TRAILS[t].name}`); } } } setWorld(1);
});
test('the hardest trail can be driven with locks and low range or on tracks, and stops an ordinary road car', () => {
  const high = follow(truck(), 2, ['v'], 120), tracks = follow(example('Mud Badger'), 2, [], 120), car = follow(example('Sunday Roadster'), 2, [], 45); assert.ok(high.done > 30, `truck passed ${high.passed} marks`); assert.ok(tracks.done > 30, `tracks passed ${tracks.passed}`); assert.equal(car.done, 0); assert.ok(car.passed < 6);
});
test('the easy trail is for everyone', () => { assert.ok(follow(example('Sunday Roadster'), 0, [], 60).done > 10); assert.ok(follow(example('First Buggy'), 0, [], 60).done > 10); });
test('a trail counts from arch to arch, past every mark in turn', () => {
  setWorld(1); const run = new TrailRun(), L = lineOf(1), kinds: string[] = [], go = (skip: (p: number) => boolean) => { run.reset(); kinds.length = 0; const g = gatesOf(1)[0]; for (let d = 6; d > 0; d--) run.update(0.1, ...toWorld(g.u - g.du * d, g.v - g.dv * d)); for (let p = 0; p < L.u.length; p++) { const side = skip(p) ? 20 : 0, e = run.update(0.1, ...toWorld(L.u[p] + side, L.v[p])); if (e) kinds.push(e.kind); } const z = gatesOf(1).at(-1)!; const e = run.update(0.1, ...toWorld(z.u + z.du, z.v + z.dv)); if (e) kinds.push(e.kind); };
  go(() => false); assert.deepEqual(kinds, ['start', ...TRAILS[1].gates.map(() => 'mark'), 'done']); go(p => p > 45 && p < 85); assert.ok(kinds.includes('missed') && !kinds.includes('done'), kinds.join());
  const r = {}; assert.ok(noteTrail(r, 'ford', 'A', 50)); assert.ok(!noteTrail(r, 'ford', 'B', 60)); assert.deepEqual(tidyTrails({ ...r, gone: { time: 1 }, axle: 'x' }), { ford: { time: 50, by: 'A' } }); assert.deepEqual(tidyTrails(null), {});
});
test('set upright always finds firm ground close by, even from the middle of the mud', () => {
  setWorld(1); for (const i of [0, 1, 2]) { const L = lineOf(i); for (let p = 0; p < L.u.length; p += 25) { const [x, z] = toWorld(L.u[p], L.v[p]), to = setDown([x, 0, z], 0, 8); assert.ok(softAt(to.x, to.z) <= 0.25); assert.ok(Math.hypot(to.x - x, to.z - z) < 60); } }
});
test('roads and firm ground know nothing of mud', () => { const t = out(example('Homemade 4x4'), -60, 0, 1, 0); t.run(3, { drive: 1 }); assert.equal(t.sim.mire.state.size, 0); assert.equal(t.sim.mire.ruts.plots.size, 0); assert.equal(mudSays(t.sim, feetOf(t.sim), 1, 5), null);
  t.sim.respawn([0, 4, 0]); t.sim.mire.state.set(1, { z: 1, most: 1, top: 0, sand: false, n: [0, 1, 0], hold: 1, churn: 0, fore: 0, aft: 0, slip: 0, at: 0, dug: 0 }); t.run(0.1, {}); assert.equal(t.sim.mire.state.size, 0, 'what a wheel did in one bog is forgotten before the next'); });
