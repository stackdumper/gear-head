import * as THREE from 'three';
import type { PartSpec } from './build.ts';
import type { V3 } from './math.ts';
import { ROTS, apply } from './math.ts';
import { isDiff } from './parts.ts';

/** Arrows round a differential or a freewheel on the bench or in hand: yellow where the drive goes in, orange where it comes out. */
export class DriveWays {
  o = new THREE.Group(); private key = '';
  constructor(bench: THREE.Object3D) {
    const paint = (color: string, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false }), edge = paint('#1f2933', 0.9), cone = new THREE.ConeGeometry(0.24, 0.42, 18), rim = new THREE.ConeGeometry(0.32, 0.57, 18);
    for (const [d, inwards, m] of [[[1, 0, 0], true, paint('#ffc22e', 0.95)], [[-1, 0, 0], true, null], [[0, 0, 1], false, paint('#f07a1e', 0.95)], [[0, 0, -1], false, null]] as [V3, boolean, THREE.Material | null][]) {
      const fill = m ?? ((this.o.children.at(-1) as THREE.Mesh).material as THREE.Material), at = new THREE.Vector3(...d);
      for (const [g, skin, order] of [[rim, edge, 8], [cone, fill, 9]] as const) { const c = new THREE.Mesh(g, skin); c.position.copy(at).multiplyScalar(0.98); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), at.clone().multiplyScalar(inwards ? -1 : 1)); c.renderOrder = order; this.o.add(c); c.userData.line = false; }
    }
    // A freewheel has one of each, in line.
    for (const [at, i] of [[-1, 0], [1, 2]]) for (const k of [0, 1]) { const c = (this.o.children[i * 4 + k] as THREE.Mesh).clone(); c.position.set(at * 0.98, 0, 0); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)); c.userData.line = true; this.o.add(c); }
    this.o.visible = false; bench.add(this.o);
  }
  show(p: PartSpec | null) {
    this.o.visible = !!p && (isDiff(p.id) || p.id === 'freewheel'); if (!p || !this.o.visible) return; for (const c of this.o.children) c.visible = c.userData.line === (p.id === 'freewheel'); const k = `${p.pos}|${p.rot}`; if (k === this.key) return; this.key = k;
    const [x, y, z] = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as V3[]).map(a => new THREE.Vector3(...apply(ROTS[p.rot], a))); this.o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); this.o.position.set(p.pos[0], p.pos[1] + 0.5, p.pos[2]);
  }
}
