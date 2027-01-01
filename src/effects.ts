import type * as THREE from 'three';
import type { Part } from './build.ts';
import { calm } from './feel.ts';
import { DIRT, groundSeen } from './dirt.ts';
import { Kickup } from './kickup.ts';
import type { V3 } from './math.ts';
import { clamp, qrot } from './math.ts';
import type { Puffs } from './puffs.ts';
import { Ripples } from './ripples.ts';
import type { Sim } from './sim.ts';
import type { GroundName } from './undertyre.ts';
import { waterAt } from './wet.ts';
import { floorAt } from './world.ts';

const any = (n: number) => (Math.random() - 0.5) * n, some = (n: number) => Math.floor(n + Math.random()), pick = (l: string[]) => l[Math.floor(Math.random() * l.length)];

/**
 * All that is seen of a machine at work in the world: dust, dirt, water, smoke and sparks. The first half follows the machine by itself.
 * The second half are single events for whoever knows of them: guns, blasts, rockets and things that fall. All of these find out by themselves
 * what ground or water is there, keep to what the computer can draw, and take places as the physics counts them.
 */
export class Effects {
  puffs: Puffs; ripples: Ripples; kick: Kickup; private smoking = new Map<number, number>(); private share = 1;
  constructor(scene: THREE.Scene, puffs: Puffs) { this.puffs = puffs; this.ripples = new Ripples(scene); this.kick = new Kickup(puffs, this.ripples); puffs.plop = (x, y, z, size) => { if (Math.random() < 0.3) this.ripples.ring(x, y, z, 0.1, 0.35 + size * 2, 0.4); }; this.thin(1); }
  get count() { return this.puffs.count; }
  /** Show only this share of it all: for slow computers. Whoever asked for less motion gets half. */
  thin(share: number) { this.share = this.kick.much = share * (calm ? 0.5 : 1); }
  shift(x: number, z: number) { this.puffs.shift(x, z); this.ripples.shift(x, z); this.kick.shift(x, z); }
  clear() { this.puffs.clear(); this.ripples.clear(); this.kick.clear(); this.smoking.clear(); }
  /** `sim` is null on the bench. `pipe` says where the smoke of an engine comes out. */
  update(dt: number, sim: Sim | null, focus: THREE.Vector3, dim: number, pipe: (p: Part) => V3 | null) {
    this.puffs.focus.copy(focus); if (sim) { this.kick.update(dt, sim); for (const e of sim.engines) this.exhaust(dt, e.part, e.load, sim, pipe); } this.puffs.update(dt, dim); this.ripples.update(dt, dim);
  }
  /** Puffs one by one: pale and small when it idles, thick and darker when it works. */
  private exhaust(dt: number, part: Part, load: number, sim: Sim, pipe: (p: Part) => V3 | null) {
    const due = (this.smoking.get(part.uid) ?? Math.random() * 0.3) - dt; if (due > 0) { this.smoking.set(part.uid, due); return; } const at = pipe(part); if (!at) { this.smoking.set(part.uid, 1e9); return; }
    const steam = part.id === 'steam', k = clamp(load, 0, 1), b = sim.m!.bodyOf.get(part.uid)!, v = sim.bodies[b].linvel(), up = qrot(sim.pose(b).q, [0, 1, 0]); this.smoking.set(part.uid, (steam ? 0.2 - 0.09 * k : 0.26 - 0.17 * k) / Math.max(0.35, this.share) * (0.8 + Math.random() * 0.4));
    const rise = steam ? 3 + 3 * k : 1.3 + 1.6 * k; this.puffs.put('dust', ...at, v.x * 0.3 + up[0] * rise + any(0.5), up[1] * rise, v.z * 0.3 + up[2] * rise + any(0.5), steam ? '#ffffff' : k > 0.75 ? '#b3aba1' : k > 0.35 ? '#d0c9be' : '#efeae2', (steam ? 0.75 : 0.34) + (steam ? 0.6 : 0.3) * k, (steam ? 1.3 : 0.8) + 0.7 * k, (steam ? 0.7 : 0.45) + 0.4 * k, -1e4);
  }

  // ---- single events ------------------------------------------------------------------------------------
  private under(at: V3): { y: number; water: boolean; ground: GroundName } { const g = floorAt(at[0], at[2]), w = waterAt(at[0], at[2], g); return { y: w ?? g, water: w !== null, ground: w !== null ? 'water' : groundSeen(at[0], g, at[2]) }; }
  /** Bright specks that fly off along `dir`. `many` is a count, `fast` in studs a second. */
  sparks(at: V3, dir: V3, many: number, fast = 9) { for (let i = some(Math.min(24, many) * this.share); i > 0; i--) { const u = fast * (0.3 + Math.random() * 0.8); this.puffs.put('spark', ...at, dir[0] * u + any(fast * 0.8), dir[1] * u + 1 + Math.random() * fast * 0.4, dir[2] * u + any(fast * 0.8), Math.random() < 0.5 ? '#ffd27a' : '#ffb04a', 0.09 + Math.random() * 0.07, 0.25 + Math.random() * 0.35, 2); } }
  /** A part gave way. */
  snap(at: V3) { this.sparks(at, [0, 0.4, 0], 9, 8); for (let i = some(5 * this.share); i > 0; i--) this.puffs.put('chip', ...at, any(8), 2 + Math.random() * 4, any(8), i % 2 ? '#8d979e' : '#efe6d4', 0.3 + Math.random() * 0.2, 2, 5); for (let i = 0; i < 3; i++) this.puffs.put('dust', ...at, any(3), 0.8, any(3), '#e9e2d4', 0.6, 0.6, 0.6, -1e4); }
  /** Something falls or shoots into water. `hard` from 0 to 1, `wide` its radius. */
  splash(at: V3, hard: number, wide = 0.6) { this.kick.splash(at[0], waterAt(at[0], at[2]) ?? at[1], at[2], clamp(hard, 0, 1), wide); }
  /** The gun goes off: dust or spray blown off the ground below and ahead of the muzzle. `power` from 0 to 1. */
  muzzle(at: V3, dir: V3, power: number) {
    const s = this.under([at[0] + dir[0] * 2, at[1], at[2] + dir[2] * 2]), high = at[1] - s.y, k = power * clamp(1 - high / 7, 0, 1); if (k < 0.05) return; const d = DIRT[s.ground];
    for (let i = some(12 * k * this.share); i > 0; i--) { const a = any(2.4), c = Math.cos(a), n = Math.sin(a), o = 5 + 7 * Math.random() * k; this.puffs.put(s.water ? 'mist' : 'dust', at[0] + dir[0] * 1.5 + any(1), s.y + 0.3, at[2] + dir[2] * 1.5 + any(1), (dir[0] * c - dir[2] * n) * o, 0.5, (dir[2] * c + dir[0] * n) * o, s.water ? '#eef7f8' : (d ?? DIRT.grass).dust, 0.9, 0.9 + Math.random() * 0.5, 0.6, s.y); }
  }
  /** One step of a rocket's trail: call it every frame. `v` is the speed of the rocket, `dt` the time since the last call. */
  rocket(at: V3, v: V3, dt: number) {
    for (let i = some(46 * Math.max(0.4, this.share) * dt); i > 0; i--) { const u = Math.random() * dt; this.puffs.put('dust', at[0] - v[0] * u, at[1] - v[1] * u, at[2] - v[2] * u, -v[0] * 0.05 + any(0.8), 0.3 + any(0.6), -v[2] * 0.05 + any(0.8), i % 2 ? '#efe9de' : '#cfc7ba', 0.45, 1 + Math.random() * 0.6, 0.75, -1e4); }
    for (let i = some(24 * this.share * dt); i > 0; i--) this.puffs.put('spark', ...at, -v[0] * 0.15 + any(3), -v[1] * 0.15 + any(3), -v[2] * 0.15 + any(3), '#ffb04a', 0.1, 0.2 + Math.random() * 0.15, 2);
  }
  /** A bullet or shell strikes without going off. `on` is 'metal' for sparks; otherwise the ground tells. `power` from 0 to 1. */
  impact(at: V3, dir: V3, power: number, on: 'ground' | 'metal' | 'wood' = 'ground') {
    if (on === 'metal') { this.sparks(at, [-dir[0], 0.3 - dir[1], -dir[2]], 3 + 9 * power, 6 + 8 * power); return; } if (on === 'wood') { for (let i = some((2 + 6 * power) * this.share); i > 0; i--) this.puffs.put('chip', ...at, -dir[0] * 5 + any(5), 1.5 + Math.random() * 4, -dir[2] * 5 + any(5), i % 2 ? '#c49a63' : '#8a6a44', 0.3 + Math.random() * 0.2, 2, 5); return; }
    const s = this.under(at); if (s.water) { this.splash(at, 0.1 + power * 0.7, 0.3); return; } const d = DIRT[s.ground] ?? DIRT.grass; this.kick.land(at[0], at[1], at[2], s.ground, power * 0.5, 0.25); for (let i = some((2 + 8 * power) * this.share); i > 0; i--) this.puffs.put('clod', ...at, -dir[0] * 2 + any(3), 3 + Math.random() * 8 * (0.4 + power), -dir[2] * 2 + any(3), pick(d.lumps), 0.16 + Math.random() * 0.24, 2.5, 6);
  }
  /** Something goes off here: earth or water goes up and a ring of dust runs out over the ground. `reach` is how far it is felt, in studs. The ball of fire is not part of it. */
  blast(at: V3, reach: number) {
    const s = this.under(at), high = at[1] - s.y, k = clamp(1 - high / reach, 0, 1), size = clamp(reach / 9, 0.3, 1.6); this.sparks(at, [0, 0.5, 0], 12 * size, 13); if (!k) return; if (s.water) { this.splash(at, k, reach * 0.22); this.splash(at, k * 0.6, reach * 0.4); return; } const d = DIRT[s.ground] ?? DIRT.grass, y = s.y;
    for (let i = some(34 * size * k * this.share); i > 0; i--) { const a = Math.random() * 6.283, o = Math.random() * 7 * size; this.puffs.put('clod', at[0] + Math.cos(a) * 0.6, y + 0.3, at[2] + Math.sin(a) * 0.6, Math.cos(a) * o, (5 + Math.random() * 10) * Math.sqrt(size), Math.sin(a) * o, pick(d.lumps), 0.25 + Math.random() * 0.5 * size, 3, 6); }
    const n = some(18 * size * k * this.share); for (let i = 0; i < n; i++) { const a = (i / n) * 6.283, o = (8 + any(3)) * Math.sqrt(size); this.puffs.put('dust', at[0] + Math.cos(a), y + 0.4, at[2] + Math.sin(a), Math.cos(a) * o, 0.6 + Math.random(), Math.sin(a) * o, d.dust, 1.2 * size, 1.2 + Math.random() * 0.7, 0.75, y); }
  }
  /** Something long comes down flat, a tree or a pole: dust and leaves along all of it. `dir` is the way it fell, `long` its length. */
  crash(at: V3, dir: V3, long: number, leaf: string | null = '#6d8a4a') {
    for (let i = some(Math.min(22, 4 + long * 1.3) * this.share); i > 0; i--) { const t = Math.random() * long, x = at[0] + dir[0] * t, z = at[2] + dir[2] * t, s = this.under([x, at[1], z]), side = any(9); if (s.water) { if (i % 4 === 0) this.splash([x, s.y, z], 0.35, 0.8); continue; } this.puffs.put('dust', x, s.y + 0.3, z, -dir[2] * side, 0.7, dir[0] * side, (DIRT[s.ground] ?? DIRT.grass).dust, 0.9, 1 + Math.random() * 0.5, 0.6, s.y); if (leaf && t > long * 0.35) for (let j = 0; j < 2; j++) this.puffs.put('leaf', x, s.y + 0.8 + Math.random() * 2, z, any(6), 1.5 + Math.random() * 3, any(6), leaf, 0.35 + Math.random() * 0.25, 2.5, 5); }
  }
}
