import * as THREE from 'three';
import type { PartSpec } from './build.ts';
import { dirOf, discRadius, defOf } from './build.ts';

/** Yellow rings on the bench where a gear would mesh. */
export class Rings {
  o = new THREE.Group(); private key = '';
  private near = new THREE.MeshBasicMaterial({ color: '#ffc22e' });
  private through = new THREE.MeshBasicMaterial({ color: '#ffc22e', transparent: true, opacity: 0.35, depthTest: false, depthWrite: false });
  constructor(bench: THREE.Object3D) { bench.add(this.o); }
  show(list: PartSpec[]) {
    const k = JSON.stringify(list.map(p => [p.id, p.pos, p.rot])); if (k === this.key) return; this.key = k;
    for (const m of this.o.children) (m as THREE.Mesh).geometry.dispose(); this.o.clear();
    for (const p of list) for (const g of [new THREE.TorusGeometry(discRadius(defOf(p)) - 0.05, 0.055, 8, 48), new THREE.SphereGeometry(0.09, 12, 8)]) for (const m of [this.near, this.through]) {
      const o = new THREE.Mesh(g, m); o.position.set(p.pos[0], p.pos[1] + 0.5, p.pos[2]); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...dirOf(p))); if (m === this.through) o.renderOrder = 5; this.o.add(o);
    }
  }
}
