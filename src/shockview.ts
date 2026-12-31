import * as THREE from 'three';
import type { V3 } from './math.ts';
import { len, mul, norm, sub } from './math.ts';
import { shockTravel } from './shock.ts';

/** Softest to firmest, so the setting can be read off the machine. */
export const COIL_COLOR = ['#7fb2cf', '#4f9d69', '#ffc22e', '#e8863a', '#d9483b'];
const plastic = (color: string, metalness = 0, roughness = 0.42) => new THREE.MeshStandardMaterial({ color, metalness, roughness });
const dark = plastic('#3b4148'), steel = plastic('#b9c0c4', 0.75, 0.3), coils = COIL_COLOR.map(c => plastic(c, 0, 0.4));
const X = new THREE.Vector3(1, 0, 0), RINGS = 7;
const unitRod = new THREE.CylinderGeometry(1, 1, 1, 18).rotateZ(Math.PI / 2).translate(0.5, 0, 0), ball = new THREE.SphereGeometry(0.17, 16, 12);
const ring = new THREE.TorusGeometry(0.235, 0.052, 8, 22).rotateY(Math.PI / 2 - 0.16), collar = new THREE.CylinderGeometry(0.29, 0.29, 0.09, 22).rotateZ(Math.PI / 2);

/** A coil over a damper. Built once for its bench length, then laid between wherever its two ends are. */
export class ShockView {
  group = new THREE.Group();
  private rings: THREE.Mesh[] = []; private top: THREE.Mesh; private far = new THREE.Group(); private cut: [number, number]; private base = 0;
  constructor(to: V3, tune: number, ghost?: THREE.Material) {
    const d = norm(to), out = 0.46 / Math.max(...d.map(Math.abs)); this.cut = [out, out]; // where it leaves the studs it holds
    const open = Math.max(0.4, len(to) - 2 * out), short = Math.max(0.3, open - shockTravel(len(to))), tube = Math.max(0.3, open * 0.5);
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, at: THREE.Object3D = this.group) => { const o = new THREE.Mesh(g, ghost ?? m); o.castShadow = o.receiveShadow = !ghost; at.add(o); return o; };
    mesh(ball, dark); mesh(ball, dark, this.far); this.group.add(this.far);
    mesh(unitRod, dark).scale.set(tube, 0.15, 0.15); this.base = 0.2; mesh(collar, dark).position.x = this.base;
    const rod = mesh(unitRod, steel, this.far); rod.scale.set(short, 0.075, 0.075); rod.rotation.y = Math.PI;
    this.top = mesh(collar, dark, this.far); this.top.position.x = -0.2;
    for (let i = 0; i < RINGS; i++) this.rings.push(mesh(ring, coils[tune] ?? coils[2]));
    this.lay([0, 0, 0], to);
  }
  /** `a` and `b` are the centres of the studs it holds. */
  lay(a: V3, b: V3) {
    const v = sub(b, a), l = Math.max(0.3, len(v) - this.cut[0] - this.cut[1]), d = norm(v), p = mul(d, this.cut[0]);
    this.group.position.set(a[0] + p[0], a[1] + p[1], a[2] + p[2]); this.group.quaternion.setFromUnitVectors(X, new THREE.Vector3(...d));
    this.far.position.x = l;
    const from = this.base + 0.09, room = Math.max(0.05, l - 0.2 - 0.09 - from);
    this.rings.forEach((r, i) => { r.position.x = from + (room * i) / (RINGS - 1); });
  }
}
