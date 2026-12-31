import * as THREE from 'three';
import { ARCH, LINE, RINGS, RING_R } from './course.ts';
import { seeThrough } from './scenery.ts';
import { groundAt } from './world.ts';

const std = (color: string, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...o });
const GOLD = new THREE.Color('#ffc22e'), PALE = new THREE.Color('#fff6e4');

/** The start arch over the lane, and the rings in the sky. */
export class CourseView {
  private rings: { o: THREE.Group; m: THREE.MeshStandardMaterial; lit: number }[] = [];
  constructor(scene: THREE.Scene) {
    const arch = new THREE.Group(), red = seeThrough(std('#d9483b')), white = seeThrough(std('#f7f2e6')), ink = seeThrough(std('#2b353c')), yaw = Math.atan2(-LINE.dz, LINE.dx);
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; arch.add(o); return o; };
    const TOP = 5.6; arch.position.set(LINE.x, LINE.y, LINE.z); arch.rotation.y = yaw;
    ARCH.forEach((a, i) => { const z = LINE.half * (i ? 1 : -1), base = a[1] - LINE.y; for (let k = 0; k < 7; k++) add(new THREE.CylinderGeometry(0.26, 0.26, 0.92, 16), k % 2 ? white : red, 0, base + 0.2 + k * 0.92, z); });
    // A long beam with a chequered board hanging from it.
    const beam = add(new THREE.CapsuleGeometry(0.42, LINE.half * 2 + 0.4, 6, 16).rotateX(Math.PI / 2), seeThrough(std('#ffc22e')), 0, TOP + 0.7, 0); beam.castShadow = true;
    for (let r = 0; r < 2; r++) for (let c = 0; c < 26; c++) add(new THREE.BoxGeometry(0.12, 0.5, 0.6), (r + c) % 2 ? white : ink, 0, TOP - 0.05 - r * 0.5, (c - 12.5) * 0.6);
    // The line itself follows the lie of the lane.
    for (let r = 0; r < 2; r++) for (let c = 0; c < 12; c++) {
      const u = (r - 0.5) * 0.7, w = (c - 5.5) * 0.7, x = LINE.x + LINE.dx * u - LINE.dz * w, z = LINE.z + LINE.dz * u + LINE.dx * w;
      const o = add(new THREE.BoxGeometry(0.7, 0.06, 0.7), (r + c) % 2 ? white : ink, u, groundAt(x, z) - LINE.y + 0.02, w); o.castShadow = false;
    }
    scene.add(arch);
    const geo = new THREE.TorusGeometry(RING_R, 0.32, 10, 48), stud = new THREE.CylinderGeometry(0.42, 0.42, 0.9, 12).rotateX(Math.PI / 2);
    for (const r of RINGS) {
      const m = std('#fff6e4', { emissive: '#ffb84d', emissiveIntensity: 0.12, roughness: 0.4 }), o = new THREE.Group(); o.add(new THREE.Mesh(geo, m));
      for (let k = 0; k < 8; k++) { const s = new THREE.Mesh(stud, m), a = (k / 8) * Math.PI * 2; s.position.set(Math.cos(a) * RING_R, Math.sin(a) * RING_R, 0); o.add(s); }
      o.position.set(...r.pos); o.rotation.y = r.yaw; o.traverse(q => { q.castShadow = true; }); scene.add(o); this.rings.push({ o, m, lit: 0 });
    }
  }
  update(dt: number, time: number, hit: Set<number>, dusk: number) {
    this.rings.forEach(({ o, m }, i) => {
      const r = this.rings[i]; r.lit += ((hit.has(i) ? 1 : 0) - r.lit) * Math.min(1, dt * 6);
      m.color.copy(PALE).lerp(GOLD, r.lit); m.emissiveIntensity = 0.12 + r.lit * 0.6 + dusk * 0.7;
      o.position.y = RINGS[i].pos[1] + Math.sin(time * 0.7 + i) * 0.25; o.rotation.z = time * 0.08 + i; o.scale.setScalar(1 + Math.sin(Math.min(1, r.lit) * Math.PI) * 0.12);
    });
  }
}
