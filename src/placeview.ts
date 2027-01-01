import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Place } from './places.ts';
import { blockAt, placesIn } from './places.ts';
import { apart, beside } from './round.ts';
import { frame } from './world.ts';

const FAR = 3600, GOLD = new THREE.Color('#ffc22e'), GREEN = new THREE.Color('#58b873');
/** Draws the places worth going to, each as one mesh, with a big flag that shows from far off: gold until you have been there. */
export class PlaceView {
  private scene: THREE.Scene; private seen = new Map<string, { place: Place; o: THREE.Mesh; flag: THREE.Mesh; glow: THREE.Sprite }>(); private skin = new THREE.MeshLambertMaterial({ vertexColors: true }); private beat = 0; private dot: THREE.Texture;
  private cloth = new THREE.PlaneGeometry(13, 7, 10, 1).translate(6.5, 0, 0); private wind = { value: 0 };
  constructor(scene: THREE.Scene, dot: THREE.Texture) { this.scene = scene; this.dot = dot; }
  renew() { for (const k of [...this.seen.keys()]) this.drop(k); this.beat = 0; }
  private drop(k: string) { const { o, flag, glow } = this.seen.get(k)!; for (const q of [o, flag, glow]) q.removeFromParent(); o.geometry.dispose(); (flag.material as THREE.Material).dispose(); glow.material.dispose(); this.seen.delete(k); }
  private raise(p: Place) {
    const list = p.blocks.map(b => {
      const [a, h, c] = b.size, g = (b.shape === 'box' ? new THREE.BoxGeometry(a * 2, h * 2, c * 2) : b.shape === 'ball' ? new THREE.IcosahedronGeometry(a, 1) : b.shape === 'cyl' ? new THREE.CylinderGeometry(a, a, h * 2, 14) : new THREE.ConeGeometry(a, h * 2, 14)).toNonIndexed(), [x, y, z] = blockAt(p, b), col = new THREE.Color(b.color), n = g.attributes.position.count, k = new Float32Array(n * 3);
      g.deleteAttribute('uv'); for (let i = 0; i < n; i++) col.clone().multiplyScalar(0.82 + 0.2 * (g.attributes.position.getY(i) > 0 ? 1 : 0)).toArray(k, i * 3); g.setAttribute('color', new THREE.BufferAttribute(k, 3)); if (b.shape !== 'box') g.computeVertexNormals();
      return g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, p.yaw + b.yaw, b.pitch, 'YXZ'))).translate(x - p.x, y - p.y, z - p.z);
    });
    const [fx, fy, fz] = blockAt(p, { shape: 'box', size: [0, 0, 0], at: p.flag, yaw: 0, pitch: 0, color: '' }), pole = new THREE.CylinderGeometry(0.22, 0.22, 11, 6).toNonIndexed().translate(fx - p.x, fy - p.y + 4.5, fz - p.z); pole.deleteAttribute('uv'); pole.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pole.attributes.position.count * 3).fill(0.75), 3));
    const o = new THREE.Mesh(mergeGeometries([...list, pole])!, this.skin); o.castShadow = o.receiveShadow = true; o.geometry.computeBoundingSphere();
    const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, fog: false }); m.onBeforeCompile = s => { s.uniforms.wind = this.wind; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float wind;').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.z += sin(position.x * .55 - wind * 4.) * position.x * .11;'); };
    const flag = new THREE.Mesh(this.cloth, m), glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dot, color: '#ffd27a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); glow.scale.setScalar(26); flag.userData.off = [fx - p.x, fy - p.y + 6.4, fz - p.z];
    this.scene.add(o, flag, glow); this.seen.set(p.id, { place: p, o, flag, glow });
  }
  update(x: number, z: number, time: number, dusk: number, been: (p: Place) => boolean, all: boolean) {
    this.wind.value = time; if (all || this.beat++ % 30 === 0) {
      const near = placesIn(x - FAR, z - FAR, x + FAR, z + FAR); for (const [k, { place: p }] of this.seen) if (apart(p.x, p.z, x, z) > FAR * 1.45) this.drop(k);
      for (const p of near) if (!this.seen.has(p.id)) { this.raise(p); if (!all) break; } // one at a time
    }
    for (const { place: p, o, flag, glow } of this.seen.values()) {
      const px = beside(p.x, x), pz = beside(p.z, z), far = Math.hypot(px - x, pz - z), [a, b, c] = flag.userData.off, size = Math.min(2.6, Math.max(1, far / 750)); o.position.set(px - frame.x, p.y, pz - frame.z); o.updateMatrixWorld(); o.castShadow = far < 250;
      flag.position.set(px - frame.x + a, p.y + b, pz - frame.z + c); flag.scale.setScalar(size); flag.rotation.y = Math.atan2(x - px, z - pz) + 0.45; // broadside on, so it shows
      flag.updateMatrixWorld(); const seen = been(p), haze = Math.min(0.55, far / 6500); (flag.material as THREE.MeshBasicMaterial).color.copy(seen ? GREEN : GOLD).multiplyScalar(1 - dusk * 0.25).lerp(SKY, haze);
      glow.visible = !seen && dusk > 0.02; glow.position.copy(flag.position); glow.scale.setScalar(22 * size); glow.material.opacity = dusk * 0.8; glow.updateMatrixWorld();
    }
  }
}
const SKY = new THREE.Color('#cfe3e6');
