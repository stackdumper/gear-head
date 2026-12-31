import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { V3 } from './math.ts';
import { ROTS, apply, axisOf, signOf } from './math.ts';
import type { PartSpec } from './build.ts';
import { defOf, dirOf } from './build.ts';
import { chainRadius, loop } from './chain.ts';
import { PITCH } from './parts.ts';

const TURN = Math.PI * 2;
const cache = new Map<string, THREE.BufferGeometry>();
const geo = (k: string, make: () => THREE.BufferGeometry) => { let g = cache.get(k); if (!g) cache.set(k, g = make()); return g; };
const merge = (...g: THREE.BufferGeometry[]) => mergeGeometries(g.map(x => (x.index ? x.toNonIndexed() : x)))!;

export const SPROCKET_COLOR: Record<number, string> = { 8: '#5a6269', 16: '#c9695a', 24: '#6c9fbd', 40: '#e0b45c' };
/** A thin toothed plate with a hub, along local X. Tooth 0 points along local -Z. */
export function sprocketGeo(teeth: number) {
  return geo(`sprocket${teeth}`, () => {
    const r = chainRadius(teeth), p = TURN / teeth, s = new THREE.Shape();
    for (let i = 0; i < teeth; i++) for (const [a, d] of [[-0.36, r - 0.09], [-0.1, r + 0.075], [0.1, r + 0.075], [0.36, r - 0.09]]) {
      const t = (i + a) * p, x = Math.cos(t) * d, y = Math.sin(t) * d;
      if (i === 0 && a === -0.36) s.moveTo(x, y); else s.lineTo(x, y);
    }
    s.closePath();
    const hole = (x: number, y: number, q: number) => s.holes.push(new THREE.Path().absarc(x, y, q, 0, TURN, true));
    hole(0, 0, 0.17);
    const [n, d, q] = teeth >= 40 ? [7, 1.25, 0.42] : teeth >= 24 ? [5, 0.74, 0.27] : teeth >= 16 ? [5, 0.52, 0.12] : [0, 0, 0];
    for (let i = 0; i < n; i++) hole(Math.cos((i / n) * TURN) * d, Math.sin((i / n) * TURN) * d, q);
    const plate = new THREE.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 1, curveSegments: 12 }).translate(0, 0, -0.05);
    return merge(plate, ...[-0.16, 0.16].map(z => new THREE.TorusGeometry(0.23, 0.08, 8, 20).translate(0, 0, z))).rotateY(Math.PI / 2);
  });
}
/** One link, running along X with Y pointing away from the sprocket. */
const linkGeo = () => geo('link', () => {
  const g: THREE.BufferGeometry[] = [];
  for (const z of [-0.14, 0.14]) {
    g.push(new THREE.BoxGeometry(PITCH * 0.62, 0.15, 0.06).translate(0, 0, z));
    for (const x of [-0.31, 0.31]) g.push(new THREE.CylinderGeometry(0.088, 0.088, 0.06, 10).rotateX(Math.PI / 2).translate(x * PITCH, 0, z));
  }
  g.push(new THREE.CylinderGeometry(0.05, 0.05, 0.3, 8).rotateX(Math.PI / 2).translate(-0.31 * PITCH, 0, 0), new THREE.BoxGeometry(0.1, 0.05, 0.3).translate(0.31 * PITCH, 0.03, 0));
  return merge(...g);
});
const steel = new THREE.MeshStandardMaterial({ color: '#4c555c', roughness: 0.38, metalness: 0.35 }), bright = new THREE.MeshStandardMaterial({ color: '#ffc22e', roughness: 0.4 });
const MARK = 8, CAP = 640;

/** A running chain. A few yellow links make it easy to see which way it moves. */
export class ChainView {
  group = new THREE.Group();
  private links: THREE.InstancedMesh; private marks: THREE.InstancedMesh;
  private axis: number; private r1: number; private r2: number; private from: number | undefined; private count = 0;
  /** `gap` is the angle of a gap between teeth on the first sprocket, for a link to sit in. */
  constructor(axis: number, ta: number, tb: number, gap?: number, cap = CAP) {
    this.axis = axis; this.r1 = chainRadius(ta); this.r2 = chainRadius(tb); this.from = gap;
    this.links = new THREE.InstancedMesh(linkGeo(), steel, cap); this.marks = new THREE.InstancedMesh(linkGeo(), bright, Math.ceil(cap / MARK));
    for (const m of [this.links, this.marks]) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; this.group.add(m); }
  }
  /** Lay the chain round two centres (bench coordinates, already raised by half a stud). `fit` recounts the links. */
  lay(a: V3, b: V3, travel: number, fit = false) {
    const ax = this.axis, u = (ax + 1) % 3, v = (ax + 2) % 3, l = loop(a[u], a[v], this.r1, b[u], b[v], this.r2, this.from);
    if (fit || !this.count) this.count = Math.min(CAP, Math.max(4, Math.round(l.length / PITCH)));
    const n = this.count, step = l.length / n, M = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
    Z.setComponent(ax, -1); let i0 = 0, i1 = 0;
    for (let i = 0; i < n; i++) {
      const p = l.at(i * step + travel), c = Math.cos(p.out), s = Math.sin(p.out);
      X.set(0, 0, 0).setComponent(u, -s).setComponent(v, c); Y.set(0, 0, 0).setComponent(u, c).setComponent(v, s);
      M.makeBasis(X, Y, Z); M.elements[12 + ax] = a[ax]; M.elements[12 + u] = p.u; M.elements[12 + v] = p.v;
      if (i % MARK === 0 && n - i >= MARK / 2) this.marks.setMatrixAt(i0++, M); else this.links.setMatrixAt(i1++, M);
    }
    this.marks.count = i0; this.links.count = i1; this.marks.instanceMatrix.needsUpdate = this.links.instanceMatrix.needsUpdate = true;
    return { step, loop: l };
  }
  dispose() { this.group.removeFromParent(); this.links.dispose(); this.marks.dispose(); }
}

/** Angle, in the chain's plane, of tooth 0 of an unturned sprocket. */
const tooth = (p: PartSpec) => { const d = apply(ROTS[p.rot], [0, 0, -1]), a = axisOf(dirOf(p)); return Math.atan2(d[(a + 2) % 3], d[(a + 1) % 3]); };
const centre = (p: PartSpec): V3 => [p.pos[0], p.pos[1] + 0.5, p.pos[2]];

/** A chain fitted to its two sprockets, and how far to turn the second so its teeth sit between links. */
export function fitChain([a, b]: [PartSpec, PartSpec]): { view: ChainView; phase: number } {
  const ax = axisOf(dirOf(a)), ta = defOf(a).sprocket!.teeth, tb = defOf(b).sprocket!.teeth, u = (ax + 1) % 3, v = (ax + 2) % 3;
  // Begin at the gap furthest from the other sprocket, where the chain is always wrapped round.
  const back = Math.atan2(a.pos[v] - b.pos[v], a.pos[u] - b.pos[u]), pa = TURN / ta, first = tooth(a) + pa / 2, gap = first + Math.round((back - first) / pa) * pa;
  const d = Math.hypot(...a.pos.map((x, i) => x - b.pos[i])), view = new ChainView(ax, ta, tb, gap, Math.min(CAP, Math.ceil((2 * d + TURN * (chainRadius(Math.max(ta, tb)) + 0.5)) / PITCH) + 8));
  const { step, loop: l } = view.lay(centre(a), centre(b), 0, true), at = l.at(Math.round(l.mid / step) * step).out;
  return { view, phase: (at - TURN / tb / 2 - tooth(b)) * signOf(dirOf(b)) };
}

/** Picture for the parts tray. */
export function chainIcon(to: THREE.Object3D) {
  const parts = [{ id: 'sprocket8', pos: [0, 0, 0] as V3 }, { id: 'sprocket16', pos: [0, 0.9, -2.3] as V3 }];
  const c = new ChainView(0, 16, 8); c.lay([0, 0.9, -2.3], [0, 0, 0], 0, true); to.add(c.group);
  for (const p of parts) { const t = p.id === 'sprocket8' ? 8 : 16, m = new THREE.Mesh(sprocketGeo(t), new THREE.MeshStandardMaterial({ color: SPROCKET_COLOR[t], roughness: 0.42 })); m.position.set(...p.pos); to.add(m); }
}
