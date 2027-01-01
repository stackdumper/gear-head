import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { PartSpec } from '../src/build.ts';
import { Build, defOf, spec, standing } from '../src/build.ts';
import { bywayOf } from '../src/byways.ts';
import { compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { CLEAR, at as at_, landAt, planned, roadsIn, sample, setWorld } from '../src/land.ts';
import { qrot } from '../src/math.ts';
import { padsNow } from '../src/pads.ts';
import { placeOfRegion, placesIn } from '../src/places.ts';
import { figures } from '../src/power.ts';
import { RIDGE, TRIALS, fromRidge, onRidge, onTop, ridgeBoards, ridgeSite, ridgeYaw, toRidge } from '../src/ridge.ts';
import type { Spot } from '../src/ridgerun.ts';
import { RidgeRun, medals, noteRidge, tidyRidge } from '../src/ridgerun.ts';
import { setDown } from '../src/rescue.ts';
import type { Input } from '../src/sim.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { KG } from '../src/units.ts';
import { groundAt } from '../src/world.ts';
import { fresh } from './shelf.ts';
import { RAPIER } from './util.ts';

const WORLDS = [1, 2, 3, 7, 42, 77, 4242, 999999], trial = (id: string) => TRIALS.find(t => t.id === id)!;
const at = (id: string, x: number, y: number, z: number, dir: Parameters<typeof face>[0] = 'x', o: Partial<PartSpec> = {}) => spec(id, [x, y, z], face(dir), o);
const example = (n: string, ...more: PartSpec[]) => { const b = new Build(); b.load(EXAMPLES.find(e => e.name === n)!.json()); return put(b, more); }, saved = (n: string, ...more: PartSpec[]) => { const b = new Build(); b.load(readFileSync(new URL(`./machines/${n}.json`, import.meta.url), 'utf8')); return put(b, more); };
const put = (b: Build, ps: PartSpec[]) => { for (const p of ps) { assert.equal(b.blocked(p), null, p.id); b.place([p]); } return b; };
/** A machine at the board of an obstacle, and a hand on its keys. */
function out(b: Build, id: string, from: { u: number; v: number; du: number; dv: number } = trial(id).start) {
  setWorld(1); const t = trial(id), sim = new Sim(RAPIER), y0 = ridgeSite()!.y; sim.spawn(compile(b.parts), [0, standing(b.parts), 0]); const f = sim.forward(), [x, z] = fromRidge(from.u, from.v); sim.respawn([x, groundAt(x, z) + standing(b.parts) + 0.6, z], ridgeYaw(from.du, from.dv) - Math.atan2(-f[2], f[0]));
  const spot = (p: { x: number; y: number; z: number }): Spot => [...toRidge(p.x, p.z), p.y - y0], pos = () => spot(sim.bodies[sim.m!.main].worldCom()), load = () => spot(sim.ridge.stoneAt!), { goal: g, start: s } = t;
  const there = () => { const [u, v, y] = t.load ? load() : pos(); return u > g.u0 && u < g.u1 && v > g.v0 && v < g.v1 && y > g.h - 1; };
  const ahead = () => { const c = sim.bodies[sim.m!.main].worldCom(), q = sim.bodies[sim.m!.main].rotation(), d = qrot([q.x, q.y, q.z, q.w], sim.forward()), [x, z] = fromRidge(s.u + s.du * 184, s.v + s.dv * 184), dx = x - c.x, dz = z - c.z; return Math.max(-1, Math.min(1, 2.5 * Math.atan2(d[2] * dx - d[0] * dz, d[0] * dx + d[2] * dz))); };
  const run = (sec: number, input: Partial<Input> = {}, steer = true) => { for (let i = 0; i < sec / H; i++) { sim.step({ ...idle(), ...input, ...(steer && input.drive ? { steer: ahead() } : {}) }); if (there()) return i * H; } return null; };
  run(1, {}); return { sim, run, pos, load, kg: sim.bodies.reduce((n, q) => n + q.mass(), 0) * KG, hp: b.parts.reduce((n, p) => n + (defOf(p).engine ? figures(p.id).hp : 0), 0) };
}

test('every world has the ridge, beside a road and clear of everything that was there before', () => {
  for (const n of WORLDS) {
    setWorld(n); const s = ridgeSite(); assert.ok(s, `world ${n}`); const corners = [0, RIDGE.wide].flatMap(u => [0, RIDGE.deep].map(v => fromRidge(u, v)));
    const clear = (x: number, z: number, r: number, what: string) => { const [u, v] = toRidge(x, z), d = Math.hypot(Math.max(-u, u - RIDGE.wide, 0), Math.max(-v, v - RIDGE.deep, 0)); assert.ok(d >= r, `world ${n}: ${what} is ${d.toFixed(0)} from it`); };
    let road = 1e9; for (const r of roadsIn(s.x - 900, s.z - 900, s.x + 900, s.z + 900)) for (let i = 0; i < r.x.length; i++) { clear(r.x[i], r.z[i], CLEAR, 'a road'); road = Math.min(road, Math.hypot(r.x[i] - s.x, r.z[i] - s.z)); } assert.ok(road < 110, `world ${n}: no road near`);
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const p = placeOfRegion(i, j), b = p && bywayOf(p); if (!p) continue; clear(p.x, p.z, p.r, 'a place'); if (b) for (let k = 0; k < b.x.length; k++) clear(b.x[k], b.z[k], 5, 'a byway'); }
    for (const p of padsNow()) clear(p.x, p.z, 15, 'a landing pad'); for (const [x, z] of corners) assert.ok(Math.hypot(x, z) > 950, `world ${n}: too near to home and the robots`);
  } setWorld(1);
});
test('it has the same shape in every world and joins the land round it without a step', () => {
  const look = (n: number) => { setWorld(n); const { y } = ridgeSite()!; return TRIALS.flatMap(({ start: s, goal: g }) => [[s.u, s.v], [(g.u0 + g.u1) / 2, (g.v0 + g.v1) / 2]]).map(([u, v]) => +(landAt(...fromRidge(u, v)) - y).toFixed(2)); }, first = look(1); for (const n of WORLDS) assert.deepEqual(look(n), first, `world ${n}`);
  for (const n of WORLDS) { setWorld(n); for (let k = 0; k <= RIDGE.wide; k += 5) for (const [u, v] of [[k, 0], [k, RIDGE.deep], [0, k], [RIDGE.wide, k]]) if (v <= RIDGE.deep) { const a = landAt(...fromRidge(u - 1.2, v - 1.2)), b = landAt(...fromRidge(u + 1.2, v + 1.2)); const own = Math.abs(planned().sample(...fromRidge(u - 1.2, v - 1.2), 2.5, false) - planned().sample(...fromRidge(u + 1.2, v + 1.2), 2.5, false)); /* there may be a rock just there */ assert.ok(Math.abs(a - b) < 4 + own, `world ${n} at ${u}, ${v}`); } } setWorld(1);
});
test('the ridge is found before anything else asks for the land, and only its own ground is changed', () => {
  const look = (first: () => void) => fresh(() => { setWorld(2); setWorld(1); first(); let s = 0; for (let i = 0; i < 400; i++) { const x = ((i * 7919) % 9000) - 4500, z = ((i * 104729) % 9000) - 4500; s = (Math.imul(s, 31) + Math.round(sample(x, z, 2.5, false) * 1000)) | 0; } return s; }), a = look(() => {}); assert.equal(look(() => ridgeSite()), a); assert.equal(look(() => placesIn(-3000, -3000, 3000, 3000)), a); assert.equal(look(() => padsNow()), a);
  for (let i = 0; i < 400; i++) { const x = ((i * 7919) % 9000) - 4500, z = ((i * 104729) % 9000) - 4500; sample(x, z, 2.5, false); if (onRidge(x, z) || Math.hypot(x, z) < 800 || Math.min(at_.road, at_.span) < 160) continue; assert.equal(at_.h, planned().sample(x, z, 2.5, false)); }
  const [x, z] = fromRidge(165, 70); assert.ok(placesIn(x - 50, z - 50, x + 50, z + 50).some(p => p.id === 'ridge')); const boards = ridgeBoards(landAt); assert.equal(boards.length, TRIALS.length + 3); assert.ok(boards.some(b => Math.hypot(b.x, b.z) < 130), 'a board where the road leaves the meadow');
});
test('the off-roader with two gearboxes and four tracks gets past none of them by holding W', () => {
  for (const t of TRIALS) for (const shift of [0, 3]) { const s = out(saved('off-roader'), t.id); for (let i = 0; i < shift; i++) s.sim.shift(1); const been: Spot[] = []; for (let k = 0; k < 14; k++) { been.push(s.pos()); if (k > 5 && Math.hypot(...been[k].map((x, i) => x - been[k - 3][i])) < 0.3) break; /* it has not moved for three seconds */ assert.equal(s.run(1, { drive: 1 }), null, `${t.name}, ${shift} gears up`); } }
});
test('each of them can be passed, light and with little power', () => {
  const pass = (b: Build, id: string, sec: number, input: Partial<Input> = { drive: 1 }, hook = false) => { const s = out(b, id), t = trial(id); if (hook) { const a = s.sim.works.toggle(null); assert.ok(Array.isArray(a) && a[0].end.what === 'post', 'U finds the post by itself'); } assert.notEqual(s.run(sec, input), null, `${t.name}: got to ${s.pos().map(q => q.toFixed(1))}`); return [s.kg <= t.light, s.hp <= t.gentle]; };
  assert.deepEqual(pass(saved('long-crawler'), 'crack', 15), [true, true]); assert.deepEqual(pass(saved('stair-climber'), 'steps', 20), [true, true]); assert.deepEqual(pass(example('First Buggy'), 'slant', 12), [true, true]);
  assert.deepEqual(pass(example('First Buggy', at('winch', 6, 1, 0)), 'slab', 25, { drive: 1, a: 1 }, true), [true, true]); pass(saved('off-roader', at('winch', 8, 1, 0)), 'slab', 25, { drive: 1, a: 1 }, true); // what the off-roader lacks is a winch
  assert.deepEqual(pass(example('Sunday Roadster'), 'bridge', 10), [true, false]); assert.deepEqual(pass(example('Steam Tractor'), 'bridge', 14), [false, true]);
});
test('two winches bring the big stone into the ring: one on the post, one on the stone', () => {
  const s = out(example('First Buggy', at('winch', 6, 1, 0), at('winch', -2, 0, 0, '-x', { channel: 'b' })), 'stone', { u: 165, v: 186, du: 0, dv: -1 }), a = s.sim.works.toggle(null); assert.deepEqual(Array.isArray(a) && a.map(q => q.end.what).sort(), ['big stone', 'post']); assert.notEqual(s.run(60, { a: 1, b: 1 }), null, `the stone got to ${s.load()}`); assert.ok(s.kg <= trial('stone').light && s.hp <= trial('stone').gentle);
});
test('the bridge bears a long machine that would be too heavy if it were short, and is whole again when asked', () => {
  const long = out(saved('six-axles'), 'bridge'); assert.ok(long.kg > 2300); assert.notEqual(long.run(20, { drive: 1 }), null); const s = out(saved('off-roader'), 'bridge'); s.run(8, { drive: 1 }); assert.ok(s.sim.ridge.touched.bridge && s.sim.ridge.news > 0); s.sim.ridge.again(); assert.equal(s.sim.ridge.touched.bridge, false); assert.equal(s.sim.ridge.planks.length, 16);
});
test('far from the ridge nothing of it is in the physics', () => { setWorld(1); const b = example('First Buggy'), sim = new Sim(RAPIER); sim.spawn(compile(b.parts), [0, standing(b.parts), 0]); for (let i = 0; i < 60; i++) sim.step(idle()); assert.equal(sim.ridge.stone, null); assert.equal(sim.ridge.planks.length, 0); });
test('a machine in the crack or at the foot of the steps is not set down on top', () => {
  for (const [id, u, v] of [['crack', 62.5, 110], ['steps', 62.5, 191], ['slab', 267.5, 218]] as const) { const s = out(example('First Buggy'), id, { u, v, du: 0, dv: 1 }), { x, z } = s.sim.bodies[s.sim.m!.main].worldCom(), y = s.pos()[2] + ridgeSite()!.y, to = setDown([x, y, z], 0, 4, false, s.sim); assert.equal(onTop(to.x, to.z), -1, id); assert.ok(groundAt(to.x, to.z) < y + 1, `${id}: lifted up`); }
});
test('the clock: it starts behind the board, stops on top, and a run is over when the ridge is left', () => {
  const r = new RidgeRun(), c = trial('crack'), { start: s, goal: g } = c, i = TRIALS.indexOf(c), top: Spot = [60, 130, g.h + 1]; assert.deepEqual(r.update(0.1, [s.u, s.v, s.h + 1], null), { kind: 'start', trial: i }); for (let k = 0; k < 20; k++) assert.equal(r.update(0.1, [s.u, s.v, s.h + 1], null), null); assert.equal(r.time, 0);
  for (let k = 0; k < 30; k++) assert.equal(r.update(0.1, [s.u, s.v + 20, s.h - 6], null), null); let e = null; for (let k = 0; k < 9 && !e; k++) e = r.update(0.1, top, null); assert.ok(e?.kind === 'done' && e.time! > 2.9 && e.time! < 3.2, JSON.stringify(e)); for (let k = 0; k < 20; k++) assert.equal(r.update(0.1, top, null), null);
  r.update(0.1, [60, 160, 3], null); e = null; for (let k = 0; k < 9 && !e; k++) e = r.update(0.1, top, null); assert.ok(e?.kind === 'done' && e.time === null, 'whoever did not begin at the board gets no time'); r.begin(i); assert.deepEqual(r.update(0.1, [-400, 0, 0], null), { kind: 'left', trial: i });
  // The stone counts, not the machine; and fetching more rope at the board does not turn the clock back.
  const q = trial('stone'), k = TRIALS.indexOf(q); r.begin(k); r.update(0.1, [q.start.u, q.start.v, 3], [165, 138, 4]); r.update(1, [165, 180, 9], [165, 150, 4], true); r.update(1, [q.start.u, q.start.v, 3], [165, 150, 4], true); assert.equal(r.on, k); assert.ok(r.time >= 2); e = null; for (let n = 0; n < 9 && !e; n++) e = r.update(0.1, [165, 220, 9], [165, 203, 11], true); assert.ok(e?.kind === 'done' && e.trial === k);
});
test('records keep the best of each kind, and nonsense in the drawer does no harm', () => {
  const r = {}, t = trial('slab'), w = noteRidge(r, t, 'A', 20, t.light + 500, 300); assert.ok(w.first && !w.light && !w.gentle); const v = noteRidge(r, t, 'B', 25, t.light - 1, null); assert.ok(v.light && v.lighter && !v.gentle && v.faster === null); const u = noteRidge(r, t, 'C', 15, 5000, t.gentle); assert.ok(u.gentle && !u.light && u.faster === 5);
  const q = (r as Record<string, { by: string; kgBy: string; hpBy: string }>).slab; assert.deepEqual([q.by, q.kgBy, q.hpBy], ['C', 'B', 'C']); assert.deepEqual(medals(t, tidyRidge(JSON.parse(JSON.stringify(r))).slab), { done: true, light: true, gentle: true }); assert.deepEqual(medals(t, undefined), { done: false, light: false, gentle: false });
  for (const bad of [null, 3, 'x', [], { slab: null }, { slab: { kg: 'heavy' } }, { nowhere: { kg: 1 } }]) assert.deepEqual(tidyRidge(bad), {});
});
