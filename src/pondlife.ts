import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { spec } from './build.ts';
import { clamp } from './math.ts';
import { makeView } from './meshes.ts';
import { POND, groundAt, rng } from './world.ts';

const SWIM = 8.2, GAP = [0, 0.3, 0.5, 0.68];

/** A duck with her ducklings, who paddle round the pond and hurry off when something splashes in. */
export class PondLife {
  private family: THREE.Object3D[] = []; private wakes: THREE.Mesh[] = []; private at = 0; private speed = 0.09; private way = 1;
  constructor(scene: THREE.Scene) {
    GAP.forEach((_, i) => {
      const o = makeView(spec('seat', [0, 0, 0], 0, { color: i ? 1 : 3 })).duck!; o.removeFromParent(); o.scale.setScalar(i ? 0.62 : 1.1); o.traverse(m => { m.castShadow = m.receiveShadow = true; }); scene.add(o); this.family.push(o);
      const w = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#eaf6f4', transparent: true, opacity: 0.35, depthWrite: false })); w.scale.setScalar(i ? 0.5 : 0.85); scene.add(w); this.wakes.push(w);
    });
    // Lily pads near the bank, where the water is still.
    const R = rng(23), pads: THREE.BufferGeometry[] = [], blooms: THREE.BufferGeometry[] = [];
    for (let tries = 0; pads.length < 16 && tries < 400; tries++) {
      const a = R() * Math.PI * 2, r = 9.8 + R() * 3.5, x = POND.x + Math.cos(a) * r, z = POND.z + Math.sin(a) * r, s = 0.45 + R() * 0.5; if (groundAt(x, z) > POND.level - 0.25) continue;
      pads.push(new THREE.CylinderGeometry(s, s, 0.05, 18, 1, false, R() * 6, 5.7).translate(x, 0, z));
      if (R() < 0.4) for (let k = 0; k < 6; k++) blooms.push(new THREE.SphereGeometry(0.16, 8, 6).scale(1.3, 0.5, 0.6).translate(0.17, 0.12, 0).rotateY((k / 6) * Math.PI * 2).translate(x, 0, z));
    }
    const add = (g: THREE.BufferGeometry[], color: string) => { if (!g.length) return; const m = new THREE.Mesh(mergeGeometries(g)!, new THREE.MeshStandardMaterial({ color, roughness: 0.8 })); m.position.y = POND.level + 0.06; m.receiveShadow = true; scene.add(m); };
    add(pads, '#5f9a55'); add(blooms, '#f6c3cf');
  }
  /** `x`, `z`: where the machine is, if one is out. */
  update(dt: number, time: number, machine: [number, number] | null) {
    const mx = machine ? machine[0] - POND.x : 99, mz = machine ? machine[1] - POND.z : 99, near = Math.hypot(mx, mz) < POND.r + 3;
    if (near) { const away = Math.atan2(mz, mx) - this.at; this.way = Math.sin(away) > 0 ? -1 : 1; }
    this.speed += ((near ? 0.45 : 0.09) * this.way - this.speed) * Math.min(1, dt * 1.6); this.at += this.speed * dt;
    this.family.forEach((o, i) => {
      const a = this.at - GAP[i] * clamp(this.speed * 12, -1, 1), r = SWIM + Math.sin(time * 0.23) * 0.8 + Math.sin(time * 0.9 + i * 2) * 0.12, x = POND.x + Math.cos(a) * r, z = POND.z + Math.sin(a) * r, y = POND.level + Math.sin(time * 0.8) * 0.03;
      o.position.set(x, y + Math.sin(time * 2.3 + i) * 0.03 - (i ? 0.07 : 0.12), z);
      const face = Math.atan2(-Math.cos(a) * this.speed, -Math.sin(a) * this.speed); o.rotation.set(0, o.rotation.y + Math.atan2(Math.sin(face - o.rotation.y), Math.cos(face - o.rotation.y)) * Math.min(1, dt * 3), 0);
      this.wakes[i].position.set(x, y + 0.03, z); const k = (time * 0.5 + i * 0.3) % 1; this.wakes[i].scale.setScalar((i ? 0.45 : 0.8) + k * 0.6); (this.wakes[i].material as THREE.MeshBasicMaterial).opacity = 0.35 * (1 - k);
    });
  }
}
