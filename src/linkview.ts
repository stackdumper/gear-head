import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { V3 } from './math.ts';
import { cross, dot, len, mul, norm, sub } from './math.ts';
import type { PartSpec } from './build.ts';
import { isFixed, linkSide, pinAxis } from './link.ts';
import type { Machine } from './drivetrain.ts';
import type { View } from './meshes.ts';

const plastic = (color: string, metalness = 0, roughness = 0.42) => new THREE.MeshStandardMaterial({ color, metalness, roughness });
const dark = plastic('#3b4148'), steel = plastic('#b9c0c4', 0.75, 0.3), yellow = plastic('#ffc22e'), orange = plastic('#e8863a');
const ball = new THREE.SphereGeometry(0.2, 18, 12), pin = new THREE.CylinderGeometry(0.13, 0.13, 1, 16).rotateX(Math.PI / 2), cap = new THREE.CylinderGeometry(0.2, 0.2, 0.08, 18).rotateX(Math.PI / 2), eyeRing = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 24).rotateX(Math.PI / 2), unit = new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0, 0), tube = new THREE.CylinderGeometry(1, 1, 1, 18).rotateZ(Math.PI / 2).translate(0.5, 0, 0);
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, at: THREE.Object3D) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; at.add(o); return o; };
const v3 = (v: V3) => new THREE.Vector3(...v);
/** Turns local X along d and local Z along n, as nearly as they allow. */
const facing = (d: V3, n: V3) => { const y = norm(cross(n, d)), z = cross(d, y); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(v3(d), v3(y), v3(z))); };

/** A square plate against a stud, seen along X, and the four bolts that hold it. */
const plate = new THREE.BoxGeometry(0.12, 0.88, 0.88), bolts = mergeGeometries([-0.32, 0.32].flatMap(y => [-0.32, 0.32].map(z => new THREE.CylinderGeometry(0.085, 0.085, 0.1, 6).rotateZ(Math.PI / 2).translate(0.1, y, z)))), X = new THREE.Vector3(1, 0, 0);

/** A flat bar beside its two holes with a pin through each, or, when it has to swivel, a rod with a ball at each end. One with fixed ends is bolted to its studs by square plates that lie as the studs do. */
export class LinkView {
  group = new THREE.Group(); private bar: THREE.Mesh; private ends: THREE.Object3D[]; private pins: THREE.Object3D[][] = []; private side: number; private axis: V3 | null = null; private firm: number | null = null;
  constructor(p: PartSpec, paint: THREE.Material) {
    const a = pinAxis(p); this.side = linkSide(p); if (a !== null) { this.axis = [0, 0, 0]; this.axis[a] = 1; } if (isFixed(p)) this.firm = len(p.to!);
    this.bar = mesh(unit, paint, this.group);
    this.ends = [0, 1].map(() => { const o = new THREE.Group(); this.group.add(o); if (this.firm) { mesh(plate, dark, o); mesh(bolts, steel, o); } else if (a === null) mesh(ball, steel, o); else { mesh(eyeRing, paint, o); this.pins.push([mesh(pin, dark, o), mesh(cap, steel, o)]); } return o; });
    this.rest(p);
  }
  /** Moves the bar to the side of its holes where there is room. */
  fit(p: PartSpec, parts: PartSpec[]) { this.side = linkSide(p, parts); this.rest(p); }
  private rest(p: PartSpec) { this.lay([p.pos[0], p.pos[1] + 0.5, p.pos[2]], [p.pos[0] + p.to![0], p.pos[1] + p.to![1] + 0.5, p.pos[2] + p.to![2]]); }
  /** `a` and `b` are the centres of the studs it is pinned to, and `turn` how the piece at its first end is turned now. */
  lay(a: V3, b: V3, turn?: THREE.Quaternion) {
    const v = sub(b, a), l = len(v) || 1, d = mul(v, 1 / l); let n: V3 = this.axis ?? (Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]); if (this.axis && turn) n = v3(this.axis).applyQuaternion(turn).toArray(); if (this.firm) { this.bolt(a, d, l, n); return; }
    const q = facing(d, n), off = this.axis ? this.side * 0.6 : 0, cut = this.axis ? 0 : Math.min(0.5, l * 0.3); this.group.position.set(...a); this.group.quaternion.copy(q);
    this.bar.position.set(cut, 0, off); this.bar.scale.set(l - 2 * cut, this.axis ? 0.4 : 0.22, this.axis ? 0.2 : 0.22);
    this.ends.forEach((o, i) => o.position.set(i ? l - cut : cut, 0, off));
    for (const [rod, head] of this.pins) { rod.scale.z = this.side ? 0.75 : 1.1; rod.position.z = -this.side * 0.3; head.position.z = (this.side || 1) * 0.15; }
  }
  /** The plates lie flat on the side where the bar runs, or else on the faces that it comes out of. A bar that snapped keeps one of them. */
  private bolt(a: V3, d: V3, l: number, n: V3) {
    const beside = this.axis && this.side, k = d.map(Math.abs).indexOf(Math.max(...d.map(Math.abs))), out: V3 = [0, 0, 0]; if (beside) out.splice(0, 3, ...mul(this.axis!, this.side)); else out[k] = Math.sign(d[k]);
    const q = facing(d, n), back = q.clone().invert(), cut = beside ? -0.24 : 0.5 / Math.abs(d[k]), off = beside ? this.side * 0.64 : 0, whole = l > this.firm! * 0.9; this.group.position.set(...a); this.group.quaternion.copy(q);
    this.bar.position.set(cut, 0, off); this.bar.scale.set(l - (whole ? 2 : 1) * cut, 0.36, beside ? 0.2 : 0.36);
    this.ends.forEach((o, i) => { const way = v3(i && !beside ? mul(out, -1) : out); o.visible = !i || whole; o.position.copy(way).multiplyScalar(0.52).applyQuaternion(back); o.position.x += i * l; o.quaternion.copy(back).multiply(new THREE.Quaternion().setFromUnitVectors(X, way)); });
  }
}

/** Two bending joints with a shaft that slides in a sleeve between them. */
export class DriveshaftView {
  group = new THREE.Group(); private knees: THREE.Group[]; private sleeve: THREE.Mesh; private rod: THREE.Mesh; private inner = new THREE.Group();
  constructor(p: PartSpec) {
    this.group.add(this.inner); this.sleeve = mesh(tube, dark, this.inner); this.rod = mesh(tube, steel, this.inner);
    this.knees = [yellow, orange].map(m => { const o = new THREE.Group(); this.inner.add(o); mesh(ball, steel, o); for (const y of [-0.24, 0.24]) { const f = mesh(unit, m, o); f.scale.set(0.42, 0.1, 0.26); f.position.set(-0.06, y, 0); } const c = mesh(unit, m, o); c.scale.set(0.12, 0.58, 0.28); c.position.x = 0.32; return o; });
    this.knees[1].rotation.y = Math.PI; for (let i = 0; i < 3; i++) { const r = mesh(unit, yellow, this.inner); r.scale.set(0.5, 0.05, 0.05); r.position.set(0.55, Math.cos((i / 3) * 2 * Math.PI) * 0.17, Math.sin((i / 3) * 2 * Math.PI) * 0.17); }
    this.lay([p.pos[0], p.pos[1] + 0.5, p.pos[2]], [p.pos[0] + p.to![0], p.pos[1] + p.to![1] + 0.5, p.pos[2] + p.to![2]], 0);
  }
  lay(a: V3, b: V3, angle: number) {
    const v = sub(b, a), l = Math.max(1.2, len(v)), d = norm(v), n: V3 = Math.abs(dot(d, [0, 1, 0])) < 0.95 ? [0, 1, 0] : [1, 0, 0];
    this.group.position.set(...a); this.group.quaternion.copy(facing(d, n)); this.inner.rotation.x = angle;
    this.knees[0].position.x = 0.5; this.knees[1].position.x = l - 0.5; const from = 0.85, to = l - 0.85, mid = from + (to - from) * 0.55;
    this.sleeve.position.x = from; this.sleeve.scale.set(Math.max(0.05, mid - from), 0.17, 0.17); this.rod.position.x = from; this.rod.scale.set(Math.max(0.05, to - from), 0.1, 0.1);
  }
}

/** Lays every link and drive shaft between the places where its two ends are now. On the bench there are no bodies, and they lie where they were built. */
export function layLinks(m: Machine, views: Map<number, View>, angle: number[], bodies: THREE.Object3D[] | null) {
  const end = (body: number, p: V3): V3 => { const v = new THREE.Vector3(p[0], p[1] + 0.5, p[2]), g = bodies?.[body]; return (g ? v.applyQuaternion(g.quaternion).add(g.position) : v).toArray(); }, far = (p: PartSpec): V3 => [p.pos[0] + p.to![0], p.pos[1] + p.to![1], p.pos[2] + p.to![2]];
  if (bodies) for (const l of m.links) views.get(l.part.uid)?.link?.lay(end(l.a, l.part.pos), end(l.b, far(l.part)), bodies[l.a].quaternion);
  for (const d of m.drives) { const n = m.nodes[d.nodes[0]].axis; views.get(d.part.uid)?.shaft?.lay(end(d.sides[0], d.part.pos), end(d.sides[1], far(d.part)), angle[d.nodes[0]] * Math.sign(d.part.to![n])); }
}
