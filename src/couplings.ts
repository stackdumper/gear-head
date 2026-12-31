import * as THREE from 'three';
import type { V3 } from './math.ts';
import { ROTS, add, apply, dot, key, signOf, sub } from './math.ts';
import type { Part } from './build.ts';
import { defOf } from './build.ts';
import type { Seg } from './drivetrain.ts';
import { buttsOn, segments } from './drivetrain.ts';
import type { View } from './meshes.ts';
import { join, post, std } from './shapes.ts';
import { isBend } from './ujoint.ts';

/**
 * Two shafts whose ends meet turn as one, without an axle through both. What joins is decided in drivetrain.ts; this only shows it,
 * as a steel shaft with a clamping collar where the ends meet. An axle that runs through both needs none, as it can be seen already.
 */
export interface Coupling { /** the two studs it lies between */ cell: V3; dir: V3; /** the parts on either side */ a: Seg[]; b: Seg[] }

export function couplings(parts: Part[]): Coupling[] {
  const at = new Map<string, Seg[]>(), out: Coupling[] = [], seen = new Set<string>();
  for (const s of segments(parts)) { const k = key(s.cell); at.get(k)?.push(s) ?? at.set(k, [s]); }
  for (const list of at.values()) for (const s of list) for (const d of s.ports) {
    if (d[0] + d[1] + d[2] < 0) continue; // found from the other side
    const next = (at.get(key(add(s.cell, d))) ?? []).filter(o => buttsOn(s, o, d)), k = `${key(s.cell)}|${s.axis}`; if (!next.length || seen.has(k)) continue;
    const a = list.filter(o => o.axis === s.axis && o.ports.some(p => dot(p, d) > 0)); seen.add(k);
    if (!a.some(o => next.some(q => q.part === o.part))) out.push({ cell: s.cell, dir: d, a, b: next });
  }
  return out;
}

const made = new Map<string, THREE.BufferGeometry>();
let steel: THREE.MeshStandardMaterial | null = null;
/** Along X with the meeting ends at 0. A gear has a bare hole, so there the shaft runs on through it to just beyond its far side. */
function shape(back: boolean, on: boolean, boxed: boolean) {
  const k = `${back}${on}${boxed}`; let g = made.get(k); if (g) return g;
  const l = back ? 0.86 : 0.3, r = on ? 0.86 : 0.3, along = (x: THREE.BufferGeometry) => x.rotateZ(-Math.PI / 2);
  const screw = (a: number) => post(0.055, 0.1, [0, 0.31, 0], 0.055, 8).rotateX(a);
  g = join(along(post(0.172, l + r - 0.04, [0, (r - l) / 2, 0], 0.172, 14)), along(post(0.13, l + r, [0, (r - l) / 2, 0], 0.13, 14)), // a small step at each end
    along(post(0.3, 0.12, [0, -0.085, 0], 0.3, 20)), along(post(0.3, 0.12, [0, 0.085, 0], 0.3, 20)), along(post(0.25, 0.2, [0, 0, 0], 0.25, 20)), screw(0), screw((Math.PI * 2) / 3), screw((Math.PI * 4) / 3),
    ...(boxed ? [along(post(0.53, 0.18, [0, 0, 0], 0.53, 28)), ...[0, 1, 2, 3, 4, 5].map(i => post(0.05, 0.05, [0, 0.54, 0], 0.05, 8).rotateX((i * Math.PI) / 3))] : [])); // between two housings only a flange as wide as they are can be seen
  made.set(k, g); return g;
}
const bare = (side: Seg[]) => side.every(s => defOf(s.part).gear || defOf(s.part).sprocket);
const boxy = (side: Seg[]) => side.some(s => defOf(s.part).layer === 'solid' && !isBend(s.part));
const mesh = (c: Coupling) => { const o = new THREE.Mesh(shape(bare(c.a), bare(c.b), boxy(c.a) && boxy(c.b)), steel ??= std('#c3ccd2', { roughness: 0.32, metalness: 0.55 })); o.castShadow = o.receiveShadow = true; o.userData.joins = c; return o; };

/** The part it is fixed to, and so goes along with: one that a hub or a universal joint swings about, rather than the hub or joint. */
const carrier = (c: Coupling, may: (p: Part) => boolean) => [...c.a, ...c.b].filter(s => may(s.part)).sort((p, q) => weight(p.part) - weight(q.part))[0];
const weight = (p: Part) => (isBend(p) ? 2 : defOf(p).layer === 'solid' ? 1 : 0);

/** Put a coupling on the part that carries it, where it turns with that part's shaft. */
export function fitCouplings(list: Coupling[], views: (uid: number) => View | undefined, may: (p: Part) => boolean = () => true) {
  for (const c of list) {
    const s = carrier(c, may), v = s && views(s.part.uid); if (!v) continue;
    const o = mesh(c), R = ROTS[s.part.rot], ahead = c.a.includes(s), local = (w: V3): V3 => [dot(w, R[0]), dot(w, R[1]), dot(w, R[2])];
    const holder = new THREE.Group(), obj = new THREE.Group(), d = local(c.dir), bent = isBend(s.part) ? v.spinners[s.shaft] : undefined;
    obj.add(o); holder.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), new THREE.Vector3(...d));
    if (bent) { o.position.x = 0.5; if (!ahead) o.rotation.y = Math.PI; bent.obj.add(o); continue; } // this end swings about
    const from = local(sub(s.cell, s.part.pos)); holder.position.set(...from.map((x, i) => x + d[i] * (ahead ? 0.5 : -0.5)) as V3); holder.add(obj); v.group.add(holder);
    v.spinners.push({ obj, shaft: s.shaft, sign: signOf(apply(R, d)), phase: 0 });
  }
}

/** Those between parts that are held and parts that are not, standing by themselves: shows what a click would join. */
export class Joins {
  group = new THREE.Group();
  constructor(bench: THREE.Object3D) { bench.add(this.group); }
  show(list: Coupling[]) {
    this.group.clear();
    for (const c of list) { const o = mesh(c); o.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), new THREE.Vector3(...c.dir)); o.position.set(c.cell[0] + c.dir[0] / 2, c.cell[1] + c.dir[1] / 2 + 0.5, c.cell[2] + c.dir[2] / 2); this.group.add(o); }
  }
}
/** Those that are between parts of different kinds: what is held, its twin and the rest. */
export const across = (list: Coupling[], kind: (uid: number) => number) => list.filter(c => new Set([...c.a, ...c.b].map(s => kind(s.part.uid))).size > 1);
/** Take off those that a move would pull apart. Gives back a way to put them on again. */
export function unfit(views: Iterable<View>, kind: (uid: number) => number): () => void {
  const off: [THREE.Object3D, THREE.Object3D][] = [];
  for (const v of views) v.group.traverse(o => { if (o.userData.joins && across([o.userData.joins as Coupling], kind).length) off.push([o, o.parent!]); });
  for (const [o] of off) { o.visible = false; o.removeFromParent(); }
  return () => { for (const [o, at] of off) { o.visible = true; at.add(o); } };
}
