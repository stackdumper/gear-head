import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { plainStand } from './breaks.ts';
import type { Quat, V3 } from './math.ts';
import { qmul, qrot } from './math.ts';
import type { Place } from './places.ts';
import { RANGE, RANGE_YAW, WAY, fromRange, onRange } from './rangeground.ts';
import type { Sim } from './sim.ts';
import { frame, groundAt } from './world.ts';

/**
 * The firing range: targets and things to knock down. Every block is a body of its own, resting on the others with nothing but its
 * weight, so a wall falls apart where it is hit. They sleep until something touches them, and are only there while a machine is near.
 */
export interface Shape { kind: 'box' | 'cyl'; /** half sizes; for a cylinder its radius and half its length */ size: V3; at: V3; /** which way a cylinder lies */ axis?: 0 | 1 | 2; color: string; /** rings are painted on both ends */ rings?: boolean }
export interface Piece { at: V3; yaw: number; mass: number; shapes: Shape[] }
export interface Structure { id: string; kind: 'target' | 'tower' | 'wall' | 'wreck' | 'cans'; /** what to call it when it is down */ name: string; u: number; v: number; /** half the size of the slab under it, along and across */ slab: [number, number]; high: number; pieces: Piece[] }
/** Top of the slabs that everything stands on. */
export const SLAB = 0.3;

const RED = '#c9583f', PINK = '#dc8a66', CREAM = '#f1e6cc', TEAL = '#3f8f8a', WOOD = '#d3a566', DARK = '#4a4f55', RUST = '#a8683f', STEEL = '#98a3a8', TYRE = '#33363b', GOLD = '#f2b632';
const box = (size: V3, color: string, at: V3 = [0, 0, 0]): Shape => ({ kind: 'box', size, at, color }), cyl = (r: number, half: number, axis: 0 | 1 | 2, color: string, at: V3 = [0, 0, 0]): Shape => ({ kind: 'cyl', size: [r, half, r], at, axis, color });
const lone = (at: V3, size: V3, color: string, mass: number, yaw = 0): Piece => ({ at, yaw, mass, shapes: [box(size, color)] });

/** A round board on two feet. It falls over when it is hit, and not by itself. */
const board = (u: number, v: number, r: number): Structure => ({ id: `t${u}`, kind: 'target', name: `${u} studs`, u, v, slab: [2.4, r + 1.2], high: 2 * r + 1.4, pieces: [{ at: [0, 0, 0], yaw: 0, mass: 1.2 + r * r * 0.35, shapes: [{ ...cyl(r, 0.2, 0, CREAM, [0, r + 1.2, 0]), rings: true }, box([0.22, 0.85, 0.22], WOOD, [0, 0.85, r * 0.6]), box([0.22, 0.85, 0.22], WOOD, [0, 0.85, -r * 0.6]), box([1.1, 0.16, 0.25], WOOD, [0, 0.16, r * 0.6]), box([1.1, 0.16, 0.25], WOOD, [0, 0.16, -r * 0.6])] }] });
/** Bricks in running bond, facing whoever shoots. */
function wall(u: number, v: number, wide: number, rows: number): Structure {
  const pieces: Piece[] = [], L = 1.45, h = 0.6; for (let r = 0; r < rows; r++) {
    const y = h + r * h * 2, odd = r % 2; if (!odd) for (let i = 0; i < wide; i++) pieces.push(lone([0, y, (i - (wide - 1) / 2) * L * 2], [0.7, h - 0.004, L - 0.02], i + r & 1 ? RED : PINK, 1.1));
    else { for (let i = 0; i < wide - 1; i++) pieces.push(lone([0, y, (i - (wide - 2) / 2) * L * 2], [0.7, h - 0.004, L - 0.02], i + r & 1 ? PINK : RED, 1.1)); for (const s of [-1, 1]) pieces.push(lone([0, y, s * (wide - 0.5) * L], [0.7, h - 0.004, L / 2 - 0.02], CREAM, 0.55)); }
  }
  return { id: 'wall', kind: 'wall', name: 'The wall', u, v, slab: [2.4, wide * L + 1], high: rows * h * 2, pieces };
}
/** Four bricks a layer, each reaching over the end of the next. */
function tower(id: string, name: string, u: number, v: number, layers: number, roof: boolean): Structure {
  const pieces: Piece[] = [], h = 0.65, L = 1.75, w = 0.75; for (let k = 0; k < layers; k++) for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2, s = k & 1 ? 1 : -1, x = L, z = s * w, c = Math.cos(a), t = Math.sin(a);
    pieces.push(lone([x * c + z * t, h + k * h * 2, -x * t + z * c], [w - 0.02, h - 0.004, L - 0.02], k % 3 === 2 ? CREAM : (i + k) & 1 ? RED : PINK, 1.1, a));
  }
  if (roof) { pieces.push(lone([0, layers * h * 2 + 0.3, 0], [2.9, 0.3, 2.9], TEAL, 3)); for (const [x, z] of [[-2.2, -2.2], [2.2, -2.2], [-2.2, 2.2], [2.2, 2.2]]) pieces.push(lone([x, layers * h * 2 + 1.1, z], [0.5, 0.5, 0.5], CREAM, 0.6)); pieces.push({ at: [0, layers * h * 2 + 0.6, 0], yaw: 0, mass: 0.7, shapes: [box([0.5, 0.15, 0.5], DARK, [0, 0.15, 0]), box([0.1, 1.6, 0.1], DARK, [0, 1.9, 0]), box([0.06, 0.55, 0.9], GOLD, [0, 2.9, 0.95])] }); }
  return { id, kind: 'tower', name, u, v, slab: [3.6, 3.6], high: layers * h * 2, pieces };
}
/** Two pillars with a gate of long beams on top. */
function gate(u: number, v: number): Structure {
  const pieces: Piece[] = [], h = 0.6; for (const s of [-1, 1]) for (let k = 0; k < 6; k++) for (const e of [-1, 1]) pieces.push(k & 1 ? lone([0, h + k * h * 2, s * 5 + e * 0.72], [1.4, h - 0.004, 0.68], STEEL, 1.2) : lone([e * 0.72, h + k * h * 2, s * 5], [0.68, h - 0.004, 1.4], CREAM, 1.2));
  for (const e of [-1, 1]) pieces.push(lone([e * 0.72, 12 * h + 0.5, 0], [0.66, 0.5, 6.7], WOOD, 3)); for (let i = -2; i <= 2; i++) pieces.push(lone([0, 12 * h + 1.6, i * 2.8], [1.1, 0.6, 0.75], i & 1 ? RED : PINK, 1));
  return { id: 'gate', kind: 'wall', name: 'The gate', u, v, slab: [2.4, 7.6], high: 9, pieces };
}
function cans(u: number, v: number): Structure {
  const pieces: Piece[] = [], r = 0.72, h = 0.85, C = [RED, GOLD, TEAL, CREAM]; for (let k = 0; k < 4; k++) for (let i = 0; i < 4 - k; i++) pieces.push({ at: [0, h + k * h * 2, (i - (3 - k) / 2) * r * 2.05], yaw: 0, mass: 0.7, shapes: [cyl(r - 0.01, h - 0.004, 1, C[(i + k) % 4]), cyl(r + 0.01, 0.12, 1, CREAM, [0, 0.35, 0])].slice(0, 1) });
  return { id: 'cans', kind: 'cans', name: 'The barrels', u, v, slab: [1.4, 3.6], high: 7, pieces };
}
/** Something that used to drive: a frame on four wheels, with the body lying on it in pieces. */
function wreck(id: string, name: string, u: number, v: number, yaw: number, paint: string, long: number, truck: boolean): Structure {
  const c = Math.cos(yaw), t = Math.sin(yaw), at = (x: number, y: number, z: number): V3 => [x * c + z * t, y, -x * t + z * c], put = (x: number, y: number, z: number, size: V3, color: string, mass: number) => lone(at(x, y, z), size, color, mass, yaw), R = truck ? 1.1 : 0.9, top = R + 0.75, pieces: Piece[] = [{ at: at(0, 0, 0), yaw, mass: truck ? 9 : 6, shapes: [box([long, 0.35, 1.3], DARK, [0, R + 0.4, 0]), ...[-1, 1].flatMap(s => [-1, 1].map(e => cyl(R, 0.4, 2, TYRE, [s * long * 0.62, R, e * 1.75])))] }];
  if (truck) pieces.push(put(long - 1.3, top + 1.3, 0, [1.25, 1.3, 1.7], paint, 3), put(long - 1.3, top + 2.8, 0, [1.35, 0.18, 1.8], CREAM, 0.8), ...[-1, 1].flatMap(s => [put(-1.1, top + 0.7, s * 1.55, [long - 1.7, 0.7, 0.15], RUST, 1)]), put(-1.1 - long + 1.5, top + 0.7, 0, [0.15, 0.7, 1.35], RUST, 0.6), ...[0, 1, 2].map(i => put(-long + 1.5 + i * 1.75, top + 0.75, 0, [0.75, 0.75, 1.2], WOOD, 1.2)));
  else pieces.push(put(long - 1.1, top + 0.45, 0, [1.05, 0.45, 1.55], paint, 1.6), put(-0.36, top + 0.55, 0, [1.36, 0.55, 1.6], paint, 2.2), put(-long + 0.75, top + 0.45, 0, [0.7, 0.45, 1.55], paint, 1.2), put(-0.4, top + 1.55, 0, [1.2, 0.45, 1.3], STEEL, 1), put(-0.4, top + 2.12, 0, [1.35, 0.12, 1.45], paint, 0.6));
  return { id, kind: 'wreck', name, u, v, slab: [long + 1.4, long + 1.4], high: top + 2, pieces };
}

export const LAYOUT: Structure[] = [
  board(45, -9, 1.7), cans(60, 13), board(80, 4, 1.8), wall(100, -18, 6, 6), wreck('car', 'The old car', 95, 22, 0.5, '#7fa7b8', 3.2, false), board(125, 12, 2),
  tower('tower', 'The brick tower', 150, -6, 8, true), wreck('truck', 'The old truck', 170, 24, -0.6, '#c7a24e', 4.4, true), board(190, -22, 2.4), gate(215, 6), board(250, -8, 2.8), tower('far', 'The far tower', 280, 20, 6, false), board(330, 0, 3.6),
];
/** Steel plates that stand at a slant and never move: a solid shell glances off them. */
export const PLATES: { u: number; v: number; y: number; pitch: number; size: V3 }[] = [{ u: 70, v: -27, y: 1.6, pitch: 0.45, size: [4.5, 0.25, 3] }, { u: 120, v: 31, y: 2, pitch: 0.7, size: [4, 0.25, 3] }];
/** Boards that tell how far it is, and the low posts along the strip. Only shells meet them; a machine goes past as if they were not there. */
export const FAR_SIGNS = [50, 100, 150, 200, 250, 300].map(d => ({ d, v: d % 100 ? 33 : -33, size: 1.7 + d * 0.006 }));
export const POSTS = [-1, 1].flatMap(e => Array.from({ length: 9 }, (_, i): [u: number, v: number, i: number] => [20 + i * 40, e * 37, i]));
export const FARTHEST = 't330', TOTAL = LAYOUT.filter(s => s.kind === 'target').length;
/** For the map, like the places of the wide land. */
export const RANGE_PLACE: Place = { id: 'range', kind: 0, name: 'Firing range', ask: 'Targets, towers and old wrecks to shoot at. Bring a gun or a catapult', x: RANGE.x, y: 0, z: RANGE.z, r: 34, yaw: RANGE_YAW, flag: [0, 8, 0], up: -99, pace: 0, blocks: [] };

/** Signs that show the way from the bench: each faces whoever comes along, and points to the next one. */
export const SIGNS = WAY.slice(1, -1).map(([px, pz], i) => { const x = px - 1, z = pz + 4, [nx, nz] = WAY[i + 2], [fx, fz] = WAY[i], way = Math.atan2(z - nz, nx - x), yaw = Math.atan2(z - fz, fx - x); return { x, y: groundAt(x, z), z, yaw, arrow: Math.sin(way - yaw) > 0 ? 1 : -1 }; });
export interface Down { of: Structure; /** how far off the machine was, and how fast its gun went when it last fired */ far: number; pace: number }
export interface Live { s: Structure; p: Piece; body: RAPIER_NS.RigidBody; rest: V3 }
const W = (1 << 16) | 0xffff, AIMED = (8 << 16) | (0xffff & ~2), NEAR = 170, LEAVE = 225, quat = (q: Quat) => ({ x: q[0], y: q[1], z: q[2], w: q[3] });
/** Where a piece stands when nothing has touched it, in the world's own numbers. */
export const standing = (s: Structure, p: Piece): V3 => { const [x, z] = onRange(s.u + p.at[0], s.v + p.at[2]); return [x, SLAB + 0.002 + p.at[1], z]; };
export const facing = (yaw: number): Quat => [0, Math.sin((RANGE_YAW + yaw) / 2), 0, Math.cos((RANGE_YAW + yaw) / 2)];
const LIE: Record<number, Quat> = { 0: [0, 0, Math.SQRT1_2, Math.SQRT1_2], 1: [0, 0, 0, 1], 2: [Math.SQRT1_2, 0, 0, Math.SQRT1_2] };
export const lying = (s: Shape): Quat => LIE[s.axis ?? 1];

export class Range {
  /** Every block, while a machine is near. */ live: Live[] = []; down = new Set<string>(); /** what fell since somebody last looked */ news: Down[] = [];
  /** Goes up whenever everything stands afresh. */ version = 0; near = false;
  private sim: Sim; private beat = 0; private fixed: RAPIER_NS.Collider[] = [];
  constructor(sim: Sim) { this.sim = sim; SIGNS.forEach((s, i) => sim.breaks.put(plainStand('sign', s.x, s.y, s.z, s.yaw, [0.3, 2.6, 0], i))); }
  /** How far this place is from the strip and the firing line. */
  static far(x: number, z: number) { const [u, v] = fromRange(x, z); return Math.hypot(Math.max(-u, u - RANGE.long, 0), Math.max(Math.abs(v) - RANGE.half, 0)); }
  tick() {
    if (this.beat++ % 12) return; const { sim } = this, t = sim.bodies[sim.m!.main].translation(), far = Range.far(t.x + frame.x, t.z + frame.z); this.near = far < 60;
    if (!this.live.length) { if (far < NEAR) this.raise(); return; } if (far > LEAVE) { this.fold(); return; }
    for (const s of LAYOUT) { if (this.down.has(s.id)) continue; const l = this.live.filter(q => q.s === s); if (l.every(q => q.body.isSleeping()) || !this.fell(s, l)) continue; this.down.add(s.id); const [x, z] = onRange(s.u, s.v); this.news.push({ of: s, far: Math.hypot(x - t.x - frame.x, z - t.z - frame.z), pace: sim.guns.pace }); }
  }
  /** A board has to tip or go; of a wreck most pieces have to be off, and a wall or a tower has to lose nearly half the height of its upper half. */
  private fell(s: Structure, l: Live[]) {
    if (s.kind === 'target') { const { body, rest } = l[0], q = body.rotation(), t = body.translation(); return qrot([q.x, q.y, q.z, q.w], [0, 1, 0])[1] < 0.75 || Math.hypot(t.x + frame.x - rest[0], t.z + frame.z - rest[2]) > 1.5; }
    if (s.kind === 'wreck' || s.kind === 'cans') return l.filter(q => { const t = q.body.translation(); return Math.hypot(t.x + frame.x - q.rest[0], t.y - q.rest[1], t.z + frame.z - q.rest[2]) > 0.9; }).length >= l.length * 0.6;
    const high = l.filter(q => q.rest[1] > s.high * 0.5); let was = 0, now = 0; for (const q of high) { was += q.rest[1]; now += q.body.translation().y; } return now < was * 0.6;
  }
  /** Everything stands again, right where it was. */
  again() { if (!this.live.length) return false; this.fold(); this.raise(); return true; }
  private fold() { const { world } = this.sim; for (const q of this.live) world.removeRigidBody(q.body); for (const c of this.fixed) world.removeCollider(c, false); this.live = []; this.fixed = []; this.down.clear(); this.version++; }
  private raise() {
    const { R, world } = this.sim, hard = (d: RAPIER_NS.ColliderDesc) => { this.fixed.push(world.createCollider(d.setFriction(0.8).setCollisionGroups(W))); };
    for (const s of LAYOUT) {
      const [x, z] = onRange(s.u, s.v); hard(R.ColliderDesc.cuboid(s.slab[0], 0.5, s.slab[1]).setTranslation(x - frame.x, SLAB - 0.5, z - frame.z).setRotation(quat(facing(0))));
      for (const p of s.pieces) {
        const rest = standing(s, p), body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(rest[0] - frame.x, rest[1], rest[2] - frame.z).setRotation(quat(facing(p.yaw))).setLinearDamping(0.05).setAngularDamping(0.3).setSleeping(true)), size = p.shapes.map(q => q.size[0] * q.size[1] * q.size[2] * (q.kind === 'box' ? 8 : 6.3) + 0.01), all = size.reduce((a, b) => a + b, 0);
        p.shapes.forEach((q, i) => { world.createCollider((q.kind === 'box' ? R.ColliderDesc.cuboid(...q.size) : R.ColliderDesc.cylinder(q.size[1], q.size[0]).setRotation(quat(lying(q)))).setTranslation(...q.at).setMass((p.mass * size[i]) / all).setFriction(0.62).setRestitution(0.05).setCollisionGroups(W), body); });
        this.live.push({ s, p, body, rest });
      }
    }
    for (const p of PLATES) { const [x, z] = onRange(p.u, p.v); hard(R.ColliderDesc.cuboid(...p.size).setTranslation(x - frame.x, groundAt(x - frame.x, z - frame.z) + p.y, z - frame.z).setRotation(quat(qmul(facing(0), [0, 0, Math.sin(p.pitch / 2), Math.cos(p.pitch / 2)])))); }
    { const [x, z] = onRange(6, 24); hard(R.ColliderDesc.cuboid(0.25, 4, 6).setTranslation(x - frame.x, 4, z - frame.z).setRotation(quat(facing(0)))); } // the big sign
    const thin = (u: number, v: number, y: number, a: number, h: number, b: number) => { const [x, z] = onRange(u, v); hard(R.ColliderDesc.cuboid(a, h, b).setTranslation(x - frame.x, y, z - frame.z).setRotation(quat(facing(0)))); this.fixed.at(-1)!.setCollisionGroups(AIMED); };
    for (const { d, v, size } of FAR_SIGNS) thin(d, v, 2.2 + size / 2, 0.12, size / 2 + 0.15, size * 1.16 + 0.15); for (const [u, v] of POSTS) thin(u, v, 0.7, 0.22, 0.8, 0.22);
    this.version++;
  }
}
