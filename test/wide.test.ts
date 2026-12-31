import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Build, liftNeeded } from '../src/build.ts';
import { Breaks } from '../src/breaks.ts';
import { ARCH, LINE } from '../src/course.ts';
import { compile } from '../src/drivetrain.ts';
import { soil } from '../src/footing.ts';
import type { Road } from '../src/land.ts';
import { CLEAR, RAIL, at, landAt, planks, roadsIn, sample, setWorld } from '../src/land.ts';
import { qrot } from '../src/math.ts';
import { SORTS, fences, plants, poles, signs, trunk } from '../src/plants.ts';
import { placeOfRegion } from '../src/places.ts';
import { setDown } from '../src/rescue.ts';
import { Roam } from '../src/roam.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { EXITS, LANTERNS, PROPS, TREES, exitAt, frame, groundAt } from '../src/world.ts';
import { RAPIER, heavy, start } from './util.ts';

/** The road the car of a player asked for: fifteen studs, and room to steer on both sides. */
const CAR = 15;
const mark = (w: number) => {
  setWorld(w); let s = 0; const add = (v: number) => { s = (Math.imul(s, 31) + Math.round(v * 100)) | 0; };
  for (const r of roadsIn(-4000, -4000, 4000, 4000)) for (let i = 0; i < r.x.length; i++) { add(r.x[i]); add(r.z[i]); add(r.h[i]); add(r.bridge[i]); } const roads = s; s = 0;
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const p = placeOfRegion(i, j); add(p.x); add(p.z); add(p.y); } return [roads, s];
};
test('roads and places are where they were before the roads were widened', () => {
  assert.deepEqual(mark(1), [1645118282, 791134981]); assert.deepEqual(mark(42), [-1753114256, -768673516]); setWorld(1);
});

/** Rays through the real physics of the land round one place. */
function feeler() {
  const world = new RAPIER.World({ x: 0, y: -20, z: 0 }), roam = new Roam(RAPIER, world, 0xffffffff, new Breaks(RAPIER, world));
  const ray = (x: number, y: number, z: number, dx: number, dy: number, dz: number, far: number) => world.castRay(new RAPIER.Ray({ x: x - frame.x, y, z: z - frame.z }, { x: dx, y: dy, z: dz }), far, true)?.timeOfImpact ?? far;
  return { world, ray, go(x: number, z: number) { roam.recentre([x - frame.x, 0, z - frame.z]); roam.ready(x - frame.x, z - frame.z, 45); world.step(); }, end() { roam.home(); world.free(); } };
}
/** Every bridge of a road, as the numbers of its first and last points. */
const bridges = (r: Road) => { const out: [number, number][] = []; for (const p of planks(r)) if (p.first) out.push([p.k, p.k + 1]); else out.at(-1)![1] = p.k + 1; return out; };
test('every bridge near home and far away leaves 24 studs between its railings, and a road runs onto it and off again without a step', () => {
  assert.ok(CLEAR * 2 >= 22 && CLEAR * 2 - CAR >= 7); let many = 0, long = 0;
  for (const [w, cx, cz, reach] of [[1, 0, 0, 2600], [9, 0, 0, 1800], [1, 41000, -23000, 2000]]) {
    setWorld(w); for (const r of roadsIn(cx - reach, cz - reach, cx + reach, cz + reach)) for (const [from, to] of bridges(r)) {
      if (Math.max(Math.abs(r.x[from] - cx), Math.abs(r.z[from] - cz)) > reach) continue; many++; long = Math.max(long, to - from); const f = feeler(), all = planks(r);
      for (let i = from; i < to; i++) {
        f.go(r.x[i], r.z[i]); const p = all.find(q => q.k === i)!, u = Math.sin(p.yaw), v = Math.cos(p.yaw);
        for (const h of [0.5, 1, 1.5]) { const gap = f.ray(p.x, p.y + h, p.z, u, 0, v, 40) + f.ray(p.x, p.y + h, p.z, -u, 0, -v, 40); assert.ok(gap > CLEAR * 2 - 0.05 && gap < CLEAR * 2 + 0.6, `${gap} studs between the railings of ${r.id} at ${i}, world ${w}`); }
      }
      for (const [i, s] of [[from, 1], [to, -1]]) { // along lines over each end, from five studs before it to eight studs onto the deck
        f.go(r.x[i], r.z[i]); const p = all.find(q => q.k === (s > 0 ? i : i - 1))!, dx = Math.cos(p.yaw) * s, dz = -Math.sin(p.yaw) * s;
        for (const o of [-0.95, -0.6, -0.2, 0.2, 0.6, 0.95].map(k => k * CAR / 2)) { let last = NaN; for (let d = -5; d < 8; d += 0.4) { const x = r.x[i] + dx * d + Math.sin(p.yaw) * o, z = r.z[i] + dz * d + Math.cos(p.yaw) * o, y = r.h[i] + 1.4 - f.ray(x, r.h[i] + 1.4, z, 0, -1, 0, 9); if (!Number.isNaN(last)) assert.ok(Math.abs(y - last) < 0.25, `a step of ${y - last} at an end of ${r.id}, ${i}, world ${w}`); last = y; } }
      }
      f.end();
    }
  }
  setWorld(1); assert.ok(many > 30 && long > 40, `${many} bridges, the longest of ${long} planks`);
});
test('nothing stands within the clear width of any road or bridge', () => {
  let many = 0; const free = (x: number, z: number, r: number, what: string) => { many++; sample(x, z, 2.5, false); const d = Math.min(at.road, at.span) - r; assert.ok(d >= CLEAR, `${what} at ${x}, ${z} leaves only ${d}`); };
  for (const w of [1, 9, 77]) {
    setWorld(w); const R = 2600; for (const s of SORTS) plants(s, -R, -R, R, R, (x, _, z, size, shape) => { if (Math.abs(x) > R || Math.abs(z) > R) return; free(x, z, s.rock ? size : trunk(shape, size).r, 'a plant'); });
    for (const r of roadsIn(-R, -R, R, R)) { poles(r, (x, _, z) => free(x, z, 0.35, 'a pole')); signs(r, (x, _, z, yaw) => { for (const s of [-3.2, 0, 3.2]) free(x + Math.sin(yaw) * s, z + Math.cos(yaw) * s, 0.2, 'a sign'); }); fences(r, (x, _, z, yaw, half) => { for (const s of [-half, half]) free(x + Math.cos(yaw) * s, z - Math.sin(yaw) * s, 0.2, 'a fence'); }); }
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const b of placeOfRegion(i, j).blocks) { const p = placeOfRegion(i, j), [u, v, k] = b.at; if (b.ghost || v - b.size[1] > 12) continue; const c = Math.cos(p.yaw), s = Math.sin(p.yaw); free(p.x + u * c + k * s, p.z - u * s + k * c, b.shape === 'box' ? Math.hypot(b.size[0], b.size[2]) : b.size[0], p.name); }
  }
  setWorld(1); assert.ok(many > 5000);
});
test('a road is level as wide as a bridge, and firm from edge to edge', () => {
  setWorld(1); let seen = 0, rough = 0; for (const r of roadsIn(-2600, -2600, 2600, 2600)) for (let i = r.lead + 9; i < r.x.length - 9; i += 3) {
    if (r.bridge[i] || r.bridge[i - 1]) continue; const u = r.x[i + 1] - r.x[i], w = r.z[i + 1] - r.z[i], l = Math.hypot(u, w);
    for (const o of [-CLEAR, CLEAR]) { const x = r.x[i] - (w / l) * o, z = r.z[i] + (u / l) * o, h = landAt(x, z); seen++; if (Math.abs(h - r.h[i]) > 0.7) rough++; assert.equal(soil(x, h, z).drag, 1, 'the edge of the road is firm'); }
  }
  assert.ok(seen > 1000 && rough / seen < 0.01, `${rough} of ${seen} edges are not level with the road`);
  const r = roadsIn(-2600, -2600, 2600, 2600).find(q => planks(q).length)!, p = planks(r)[0]; assert.equal(soil(p.x + Math.sin(p.yaw) * 11, p.y, p.z + Math.cos(p.yaw) * 11).drag, 1, 'and so is a deck');
});
test('the tracks out of the meadow, the planks and the arch let a car fifteen studs wide through', () => {
  const free = (x: number, z: number, r: number) => { const e = exitAt(x, z); return e.d - r >= CLEAR; };
  for (const t of TREES) assert.ok(free(t.x, t.z, 0.8), `a tree at ${t.x}, ${t.z}`); for (const [x, , z] of LANTERNS) assert.ok(free(x, z, 0.2)); for (const p of PROPS) if (['site', 'post', 'crate', 'stone', 'pin', 'cargo'].includes(p.kind)) assert.ok(free(p.pos[0], p.pos[2], Math.min(p.size[0], 2)), `${p.kind} at ${p.pos}`);
  assert.equal(EXITS.length, 4); for (const p of PROPS) if (p.kind === 'plank') { assert.ok(p.size[2] * 2 >= CAR + 5); if (p.pos[0] > 0) continue; for (const s of [-1, 0, 1]) for (const k of [-0.95, 0, 0.95]) { const z = p.pos[2] + s * p.size[0] * 0.95; assert.ok(groundAt(p.pos[0] + k * p.size[2], z) < p.pos[1] + p.size[1] + Math.abs(Math.sin(p.pitch!)) * p.size[0] + 0.1, 'no ground comes up through the hump'); } }
  assert.ok(Math.hypot(ARCH[0][0] - ARCH[1][0], ARCH[0][2] - ARCH[1][2]) >= CAR + 4 && LINE.half === 10);
});
/** The heavy car of a player, whose double wheels reach from -7 to 7, on the road before a bridge and going at 30 studs a second. */
function before(r: Road, from: number) {
  const b = heavy(), m = compile(b.parts), sim = new Sim(RAPIER); sim.spawn(m, [0, liftNeeded(b.parts) + 0.1, 0]); const f = sim.forward(), g = from - 2, yaw = Math.atan2(r.z[g] - r.z[from], r.x[from] - r.x[g]);
  sim.respawn([r.x[g], landAt(r.x[g], r.z[g]) + liftNeeded(b.parts) + 0.1, r.z[g]], yaw - Math.atan2(-f[2], f[0])); for (const o of sim.bodies) o.setLinvel({ x: Math.cos(yaw) * 28, y: 0, z: -Math.sin(yaw) * 28 }, true);
  const side = () => { let most = 0; const { p, q } = sim.pose(m.main); for (const w of m.parts) if (w.id.startsWith('wheel')) { const a = qrot(q, w.pos), x = p[0] + a[0], z = p[2] + a[2]; sample(x, z, 2.5, false); most = Math.max(most, Math.min(at.road, at.span) + 0.5); } return most; };
  return { b, m, sim, side };
}
test('a car fifteen studs wide drives straight over a bridge at 30 studs a second without touching the railings', () => {
  setWorld(1); let best = { bend: 9, r: null as Road | null, from: 0, to: 0 };
  for (const r of roadsIn(-3000, -3000, 3000, 3000)) for (const [from, to] of bridges(r)) { if (to - from < 5 || from - 4 < r.lead) continue; const y = (i: number) => Math.atan2(r.z[i + 1] - r.z[i], r.x[i + 1] - r.x[i]); let bend = 0; for (let i = from - 2; i <= to; i++) bend = Math.max(bend, Math.abs(Math.atan2(Math.sin(y(i) - y(from)), Math.cos(y(i) - y(from))))); if (bend < best.bend) best = { bend, r, from, to }; }
  const r = best.r!, { sim, m, side, b } = before(r, best.from), xs = b.parts.filter(p => p.id.startsWith('wheel')).map(p => p.pos[2]); assert.equal(Math.max(...xs) - Math.min(...xs) + 1, CAR); let most = 0, over = false;
  const rails = () => [...(sim.roam as unknown as { squares: Map<string, { hard: { c: { handle: number; friction(): number } }[] }> }).squares.values()].flatMap(q => q.hard.filter(h => Math.abs(h.c.friction() - 0.3) < 1e-6).map(h => h.c)); let touched = 0;
  for (let t = 0; t < 12 && !over; t += H) { sim.step({ ...idle(), drive: sim.bodies[m.main].linvel().x ** 2 + sim.bodies[m.main].linvel().z ** 2 < 900 ? 1 : 0 }); const { p } = sim.pose(m.main); most = Math.max(most, side()); for (const c of rails()) sim.world.contactPairsWith(c as never, () => { touched++; }); over = Math.hypot(p[0] - r.x[best.from], p[2] - r.z[best.from]) > Math.hypot(r.x[best.to] - r.x[best.from], r.z[best.to] - r.z[best.from]) + 14; }
  assert.ok(over, `it got over the bridge ${r.id} at ${best.from}`); assert.ok(most < RAIL.in, `a tyre came as far out as ${most}`); assert.equal(touched, 0, 'no railing was touched');
});
test('a big car that needs help on a bridge is set down on the road, not under the bridge', () => {
  setWorld(1); const r = roadsIn(-3000, -3000, 3000, 3000).find(q => planks(q).length > 25)!, p = planks(r)[12], { sim } = before(r, bridges(r)[0][0]); sim.roam.ready(p.x, p.z);
  const d = setDown([p.x, p.y + 6, p.z], p.yaw, 12, false, sim); sample(d.x, d.z, 2.5, false); assert.ok(at.span > CLEAR + 12 && landAt(d.x, d.z) > -8); const e = setDown([p.x, p.y + 6, p.z], p.yaw, 12, true, sim); sample(e.x, e.z, 2.5, false); assert.ok(at.road < 3, `the second time it stands ${at.road} from the middle of the road`);
  setWorld(1); const small = start('First Buggy'); assert.ok(small.run(1).p[1] > -0.5);
});
