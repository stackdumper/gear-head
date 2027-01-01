import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { V3 } from './math.ts';
import type { Road } from './land.ts';
import { LEG, TILE, landAt, planks, roadsIn, solids, tile } from './land.ts';
import { bed } from './soft.ts';
import type { Breaks, Stand } from './breaks.ts';
import { plainStand, rockStand, treeStand } from './breaks.ts';
import { BUSH, CACTUS, FENCE, POLE, ROCK, SORTS, fences, plants, poles, signs, trunk } from './plants.ts';
import { blockAt, placesIn } from './places.ts';
import { onto } from './round.ts';
import { SIZE, STEP, frame } from './world.ts';

type Rapier = typeof RAPIER_NS;
type Hard = { c: RAPIER_NS.Collider; x: number; y: number; z: number };
const HALF = SIZE / 2, CELLS = TILE / STEP, AROUND = 60, AHEAD = 0.9, FARTHEST = 8000, JUMP = 4096;
const turn = (yaw: number, pitch = 0) => { const a = Math.sin(yaw / 2), b = Math.cos(yaw / 2), c = Math.sin(pitch / 2), d = Math.cos(pitch / 2); return { x: a * c, y: a * d, z: b * c, w: b * d }; };

/** Solid ground wherever a machine goes: squares of land are put down ahead of it and taken away behind it. */
export class Roam {
  private breaks: Breaks; private R: Rapier; private world: RAPIER_NS.World; private groups: number; private squares = new Map<string, { i: number; j: number; hard: Hard[]; soft: Stand[] }>(); private last = ''; private beat = 0;
  constructor(R: Rapier, world: RAPIER_NS.World, groups: number, breaks: Breaks) { this.breaks = breaks; this.R = R; this.world = world; this.groups = groups; frame.x = frame.z = 0; }
  get count() { return this.squares.size; }

  private lay(i: number, j: number) {
    const k = `${i},${j}`; if (this.squares.has(k)) return false; const { R, world } = this, hard: Hard[] = [], soft: Stand[] = [], give = (s: Omit<Stand, 'c'>, d?: RAPIER_NS.ColliderDesc) => { const o = this.breaks.put(s, d); if (o) soft.push(o); }, x0 = i * TILE, z0 = j * TILE, x1 = x0 + TILE, z1 = z0 + TILE;
    const put = (d: RAPIER_NS.ColliderDesc, x: number, y: number, z: number) => { hard.push({ c: world.createCollider(d.setTranslation(x - frame.x, y, z - frame.z).setCollisionGroups(this.groups)), x, y, z }); };
    if (i < -2 || i > 1 || j < -2 || j > 1) put(R.ColliderDesc.heightfield(CELLS, CELLS, bed(i, j, tile(i, j)), { x: TILE, y: 1, z: TILE }).setFriction(0.8), x0 + TILE / 2, 0, z0 + TILE / 2);
    for (const s of SORTS) plants(s, x0, z0, x1, z1, (x, y, z, size, shape, turn, shade) => { if (shape === ROCK) { if (size > 0.8) give(rockStand(x, y, z, size, turn, shade), R.ColliderDesc.ball(size * 0.92)); return; } const { r, h } = trunk(shape, size); if (shape === BUSH) give(plainStand('bush', x, y, z, turn, [r, h / 2, 0], -1, size, shape, shade)); else if (shape === CACTUS) give(plainStand('cactus', x, y, z, turn, [r, h / 2, 0], -1, size, shape, shade), R.ColliderDesc.capsule(h / 2 - r, r)); else give(treeStand(x, y, z, size, shape, turn, shade, r, h / 2)); });
    const inside = (x: number, z: number) => x >= x0 && x < x1 && z >= z0 && z < z1;
    for (const r of roadsIn(x0 - 25, z0 - 25, x1 + 25, z1 + 25)) this.along(r, inside, put, give);
    for (const p of placesIn(x0 - 460, z0 - 460, x1 + 460, z1 + 460)) for (const b of p.blocks) {
      if (b.ghost) continue; const [x, y, z] = blockAt(p, b); if (!inside(x, z)) continue; const [a, h, c] = b.size;
      put((b.shape === 'ball' ? R.ColliderDesc.ball(a) : b.shape === 'box' ? R.ColliderDesc.cuboid(a, h, c) : b.shape === 'cyl' ? R.ColliderDesc.cylinder(h, a) : R.ColliderDesc.cone(h, a)).setRotation(turn(p.yaw + b.yaw, b.pitch)).setFriction(0.8), x, y, z);
    }
    this.squares.set(k, { i, j, hard, soft }); return true;
  }
  private along(r: Road, inside: (x: number, z: number) => boolean, put: (d: RAPIER_NS.ColliderDesc, x: number, y: number, z: number) => void, give: (s: Omit<Stand, 'c'>) => void) {
    const { R } = this;
    for (const p of planks(r)) {
      if (!inside(p.x, p.z)) continue;
      solids(p).forEach((c, i) => put(R.ColliderDesc.convexHull(c)!.setFriction(i === 1 || i === 2 ? 0.3 : 0.8), p.x, p.y, p.z)); // the second and third are the railings, which let go of what rubs along them
      for (const l of p.legs) put(R.ColliderDesc.cylinder((l.top - l.foot) / 2, LEG.r), l.x, (l.top + l.foot) / 2, l.z);
    }
    poles(r, (x, y, z, yaw) => { if (inside(x, z)) give(plainStand('pole', x, y, z, yaw, [0.35, POLE / 2, 0])); });
    signs(r, (x, y, z, yaw) => { if (inside(x, z)) give(plainStand('sign', x, y, z, yaw, [0.3, 2.6, 0])); });
    fences(r, (x, y, z, yaw, half) => { if (inside(x, z)) give(plainStand('fence', x, y, z, yaw + Math.PI / 2, [0.15, FENCE / 2 + 0.2, half])); });
  }
  private drop(k: string) { for (const s of this.squares.get(k)!.soft) this.breaks.lift(s); for (const h of this.squares.get(k)!.hard) this.world.removeCollider(h.c, false); this.squares.delete(k); }

  /** Called every step with where the machine is and how fast it goes. What it stands on is there at once; what it will reach soon comes one square at a time. */
  follow(p: V3, vx: number, vz: number, loose: { x: number; z: number }[]) {
    const x = p[0] + frame.x, z = p[2] + frame.z; if (Math.abs(x) < HALF - 80 && Math.abs(z) < HALF - 80 && !this.squares.size && !loose.some(o => Math.max(Math.abs(o.x), Math.abs(o.z)) > HALF)) return;
    this.beat++; if (p[1] > 900 && p[1] > landAt(x, z) + 800) { if (this.beat % 8 === 0) this.tidy(x, z, vx, vz, loose); for (const o of loose) if (this.lay(Math.floor((o.x + frame.x) / TILE), Math.floor((o.z + frame.z) / TILE))) return; return; } // so high up nothing is going to be stood on soon
    const f = (v: number) => Math.floor(v / TILE), k = `${f(x - 40)},${f(x + 40)},${f(z - 40)},${f(z + 40)}`;
    if (k !== this.last) { this.last = k; for (let i = f(x - 40); i <= f(x + 40); i++) for (let j = f(z - 40); j <= f(z + 40); j++) this.lay(i, j); }
    if (this.beat % 8 === 0) this.tidy(x, z, vx, vz, loose);
    if (this.beat % 3) return; const u = x + vx * AHEAD, w = z + vz * AHEAD;
    for (const [a, b, r] of [[x, z, AROUND], [(x + u) / 2, (z + w) / 2, 45], [u, w, 45]]) for (let i = f(a - r); i <= f(a + r); i++) for (let j = f(b - r); j <= f(b + r); j++) if (this.lay(i, j)) return;
    for (const o of loose) if (this.lay(f(o.x + frame.x), f(o.z + frame.z))) return;
  }
  private tidy(x: number, z: number, vx: number, vz: number, loose: { x: number; z: number }[]) {
    const f = (v: number) => Math.floor(v / TILE);
    for (const [k, q] of this.squares) { // one square at most, long after it was needed
      const dx = Math.abs((q.i + 0.5) * TILE - x), dz = Math.abs((q.j + 0.5) * TILE - z); if (Math.max(dx, dz) > AROUND + 1.6 * TILE + Math.max(Math.abs(vx), Math.abs(vz)) && !loose.some(o => f(o.x + frame.x) === q.i && f(o.z + frame.z) === q.j)) { this.drop(k); return; }
    }
  }
  /** Solid ground here and now, for setting something down. */
  ready(x: number, z: number, r = 40) { const f = (v: number) => Math.floor(v / TILE); x += frame.x; z += frame.z; for (let i = f(x - r); i <= f(x + r); i++) for (let j = f(z - r); j <= f(z + r); j++) this.lay(i, j); }

  /** Very far out, numbers would grow too coarse for smooth physics. Then everything is counted from a nearer point: returns by how much all places change, or null. The point is chosen so that nothing out there is ever mistaken for the meadow. */
  recentre(p: V3): [number, number] | null {
    // Whoever has gone past the far side of the world is now on the way home, and is counted so from here on.
    const wasX = p[0] + frame.x, wasZ = p[2] + frame.z, X = onto(wasX), Z = onto(wasZ), far = Math.max(Math.abs(X), Math.abs(Z)); let fx = frame.x, fz = frame.z;
    if (!fx && !fz) { if (far < FARTHEST && X === wasX && Z === wasZ) return null; } else if (far > 6000 && p[0] > 2600 && p[0] < 9600 && Math.abs(p[2]) < 3600) return null;
    if (far <= 6000) fx = fz = 0; else { fx = Math.floor(X / JUMP) * JUMP - JUMP; fz = Math.round(Z / JUMP) * JUMP; }
    const lapX = X - wasX, lapZ = Z - wasZ, d: [number, number] = [frame.x - fx + lapX, frame.z - fz + lapZ]; if (!d[0] && !d[1]) return null; frame.x = fx; frame.z = fz; if (lapX || lapZ) this.round(lapX, lapZ);
    for (const q of this.squares.values()) for (const h of q.hard) h.c.setTranslation({ x: h.x - fx, y: h.y, z: h.z - fz });
    return d;
  }
  /** What is laid down already is the same land one trip round further on, and only gets other numbers. */
  private round(x: number, z: number) {
    const all = [...this.squares.values()]; this.squares.clear(); this.last = '';
    for (const q of all) { q.i += x / TILE; q.j += z / TILE; for (const h of q.hard) { h.x += x; h.z += z; } this.squares.set(`${q.i},${q.j}`, q); } this.breaks.round(all.flatMap(q => q.soft), x, z);
  }
  /** Back to counting from the bench. */
  home() { for (const k of [...this.squares.keys()]) this.drop(k); this.last = ''; frame.x = frame.z = 0; }
}
