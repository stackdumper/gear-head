import * as THREE from 'three';
import { spec } from './build.ts';
import { makeView } from './meshes.ts';
import type { Best } from './records.ts';
import { ghostAt } from './records.ts';
import { floorAt } from './world.ts';

/** Your best lap, driven again by a see-through duck. */
export class GhostView {
  private o = new THREE.Group(); private skins: THREE.Material[] = []; private shown = 0;
  constructor(scene: THREE.Scene) {
    const duck = makeView(spec('seat', [0, 0, 0], 0, { color: 3 })).duck!; duck.removeFromParent(); duck.scale.setScalar(2.4); this.o.add(duck); this.o.visible = false; scene.add(this.o);
    duck.traverse(q => { const m = q as THREE.Mesh; if (!m.isMesh) return; const s = (m.material as THREE.Material).clone(); s.transparent = true; s.opacity = 0; const c = s as THREE.MeshStandardMaterial; c.color.lerp(new THREE.Color('#ffffff'), 0.72); c.emissive.set('#9fd4ff'); c.emissiveIntensity = 0.3; s.depthWrite = false; m.material = s; m.castShadow = m.receiveShadow = false; this.skins.push(s); });
  }
  update(dt: number, clock: number, best: Best | null, time: number, near: [number, number]) {
    const at = best && ghostAt(best, time); let want = 0;
    if (at) {
      const [x, h, z] = at.p; want = 0.8 * Math.min(1, Math.max(0.12, Math.hypot(x - near[0], z - near[1]) / 9)); // fades when you drive through it
      this.o.position.set(x, floorAt(x, z) + Math.max(0, h - 2) + 0.25 + Math.abs(Math.sin(clock * 7)) * 0.18, z); this.o.rotation.y = at.yaw;
    }
    this.shown += (want - this.shown) * Math.min(1, dt * 5); this.o.visible = this.shown > 0.01; this.skins.forEach(s => { s.opacity = this.shown; });
  }
}
