import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { cells } from './build.ts';
import type { Machine } from './drivetrain.ts';
import { clamp, qrot } from './math.ts';
import type { Sim } from './sim.ts';
import { apart, short } from './round.ts';
import { at as ground, sample } from './land.ts';
import { frame, groundAt } from './world.ts';

/**
 * What is in a robot's way, as circles on the ground in the world's own numbers. Trunks, fences, rocks and walls are looked up in the physics world now and
 * then; other machines, the player's as well, are where they are now and go on as they do. To see how far it could go is then a little sum for every
 * direction, and nothing is missed between two rays.
 */
export interface Thing { x: number; z: number; r: number; vx: number; vz: number }
/** This far round itself a robot knows what stands there. */
const AROUND = 36;
/** How a machine looks from above: for each of its bodies a row of circles, in the numbers of that body. Only what is low enough to bump into. */
const outlines = new WeakMap<Machine, [x: number, z: number, r: number][][]>();
function outlineOf(m: Machine) {
  const was = outlines.get(m); if (was) return was; const out = m.bodies.map(list => {
    const cs = list.flatMap(p => cells(p)).filter(c => c[1] < 6); if (!cs.length) return []; const xs = cs.map(c => c[0]), zs = cs.map(c => c[2]), x0 = Math.min(...xs) - 0.5, x1 = Math.max(...xs) + 0.5, z0 = Math.min(...zs) - 0.5, z1 = Math.max(...zs) + 0.5;
    const long = x1 - x0 > z1 - z0, half = Math.min(x1 - x0, z1 - z0) / 2, far = Math.max(x1 - x0, z1 - z0) / 2 - half, n = Math.ceil(far / Math.max(half, 1)), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2; return Array.from({ length: 2 * n + 1 }, (_, i): [number, number, number] => { const t = n ? ((i - n) / n) * far : 0; return [mx + (long ? t : 0), mz + (long ? 0 : t), half]; });
  }); outlines.set(m, out); return out;
}
/** Everything that stands round this place and does not move by itself. `up`: seen from up there, at the height `y`, and not from the ground. */
export function standing(host: Sim, x: number, z: number, y: number, up = false): Thing[] {
  const { R, world } = host, out: Thing[] = [], add = (a: number, b: number, r: number) => { out.push({ x: a + frame.x, z: b + frame.z, r, vx: 0, vz: 0 }); };
  world.collidersWithAabbIntersectingAabb({ x: x - frame.x, y: y + 3, z: z - frame.z }, { x: AROUND, y: 9, z: AROUND }, (c: RAPIER_NS.Collider) => {
    const { shape } = c, { type } = shape, T = R.ShapeType; if (type === T.HeightField || type === T.TriMesh || !c.collisionGroups() || host.whose(c.handle)) return true; const t = c.translation(), g = up ? y : groundAt(t.x, t.z);
    if (type === T.ConvexPolyhedron) { // a rock, or a piece of a bridge, of which only the railings are in the way
      const v = (shape as RAPIER_NS.ConvexPolyhedron).vertices, far = (k: number, i: number) => Math.hypot(v[k] - v[i], v[k + 2] - v[i + 2]); let b = 0, top = -1e9, low = 1e9; for (let k = 0; k < v.length; k += 3) { if (far(k, 0) > far(b, 0)) b = k; top = Math.max(top, v[k + 1]); low = Math.min(low, v[k + 1]); } const l = far(b, 0) || 1; let wide = 0; for (let k = 0; k < v.length; k += 3) wide = Math.max(wide, Math.abs((v[k] - v[0]) * (v[b + 2] - v[2]) - (v[k + 2] - v[2]) * (v[b] - v[0])) / l);
      const own = groundAt(t.x, t.z); if (wide >= 1 && l < 16 && t.y + top > own + 0.6 && t.y + low < own + 1 && t.y + top > y - 6) { let mx = 0, mz = 0, r = 0; const n = v.length / 3; for (let k = 0; k < v.length; k += 3) { mx += v[k] / n; mz += v[k + 2] / n; } for (let k = 0; k < v.length; k += 3) r = Math.max(r, Math.hypot(v[k] - mx, v[k + 2] - mz)); sample(t.x + mx + frame.x, t.z + mz + frame.z, 2.5, false); if (ground.span > 9.5 || t.y + top > ground.deck + 1.5) add(t.x + mx, t.z + mz, r * 0.92); return true; } // where a bridge begins its planks touch the land, and are there to be driven on
      if (wide < 1 && t.y + top > y + 0.6 && t.y + low < y + 4) for (let k = 0; k <= 6; k++) add(t.x + v[0] + ((v[b] - v[0]) * k) / 6, t.z + v[2] + ((v[b + 2] - v[2]) * k) / 6, 0.5); return true;
    }
    if (type === T.Ball) { const { radius } = shape as RAPIER_NS.Ball; if (t.y + radius > g + 0.6 && t.y - radius < g + 5) add(t.x, t.z, radius); return true; }
    if (type === T.Cuboid) {
      const { halfExtents: h } = shape as RAPIER_NS.Cuboid, q = c.rotation(), tall = Math.abs(qrot([q.x, q.y, q.z, q.w], [0, 1, 0])[1]), a = qrot([q.x, q.y, q.z, q.w], h.x > h.z ? [1, 0, 0] : [0, 0, 1]), long = Math.max(h.x, h.z), half = Math.min(h.x, h.z), high = h.y * tall + long * Math.abs(a[1]); if (t.y + high < g + 0.6 || t.y - high > g + 5 || long > 30) return true;
      const n = Math.min(24, Math.ceil((long - half) / Math.max(half, 1))); for (let i = -n; i <= n; i++) { const s = n ? (i / n) * (long - half) : 0; add(t.x + a[0] * s, t.z + a[2] * s, half); } return true;
    }
    const s = shape as RAPIER_NS.Cylinder; if (t.y + s.halfHeight > g + 0.6 && t.y - s.halfHeight < g + 5) add(t.x, t.z, s.radius); return true;
  }); return out;
}
/** All machines near this place but `but`. The player's come first: `mine` says how many of these circles that is. */
export function machines(host: Sim, but: Sim, x: number, z: number): { list: Thing[]; mine: number } {
  const out: Thing[] = []; let own = 0; for (const sim of [host, ...host.guests]) {
    if (!sim.m || sim === but) continue; const o = sim.bodies[sim.m.main].translation(); if (apart(o.x + frame.x, o.z + frame.z, x, z) > AROUND + 24) continue;
    outlineOf(sim.m).forEach((row, i) => { if (!row.length) return; const { p, q } = sim.pose(i), v = sim.bodies[i].linvel(); if (Math.abs(p[1] - groundAt(p[0], p[2])) > 9) return; for (const [u, w, r] of row) { const d = qrot(q, [u, 0, w]); out.push({ x: p[0] + d[0] + frame.x, z: p[2] + d[2] + frame.z, r, vx: v.x, vz: v.z }); } });
    if (sim === host) own = out.length; } return { list: out, mine: own };
}
/** How far from here in this direction until something is touched by somebody this wide, who goes this fast. Whoever is close to a thing already may go past it and away from it. */
export function clear(list: Thing[], x: number, z: number, yaw: number, half: number, fast: number, most: number): number {
  const c = Math.cos(yaw), s = -Math.sin(yaw); let free = most; for (const o of list) {
    let dx = short(o.x - x), dz = short(o.z - z); const near = Math.hypot(dx, dz); if (o.vx || o.vz) { const t = clamp(near / Math.max(fast, 7), 0, 1.6); dx += o.vx * t; dz += o.vz * t; } const d = dx * c + dz * s; if (d <= 0 || d - o.r - half > free) continue;
    const aside = Math.abs(dx * s - dz * c), R = Math.min(o.r + half, near * 0.97); if (aside < R) free = Math.min(free, Math.max(0, d - Math.sqrt(R * R - aside * aside))); } return free;
}
