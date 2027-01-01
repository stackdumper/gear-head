import * as THREE from 'three';
import type { V3 } from './math.ts';
import type { Plan } from './robotplan.ts';
import { levelOf, liveryOf } from './robotplan.ts';

/** The number plate of a beaten robot: it comes off, turns in the air, and flies over to whoever won it. */
export class PlateView {
  private scene: THREE.Scene; private flying: { mesh: THREE.Mesh; from: THREE.Vector3; t: number }[] = [];
  constructor(scene: THREE.Scene) { this.scene = scene; }
  fly(at: V3, plan: Plan) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 80; const k = c.getContext('2d')!; k.fillStyle = '#fbf6e9'; k.fillRect(0, 0, 256, 80); k.fillStyle = liveryOf(plan)[0]; k.fillRect(0, 0, 26, 80); k.strokeStyle = '#20262b'; k.lineWidth = 8; k.strokeRect(4, 4, 248, 72); k.fillStyle = '#20262b'; k.textAlign = 'center'; k.font = "700 40px 'Barlow Semi Condensed', sans-serif"; k.fillText(plan.nick.toUpperCase(), 138, 48, 200);
    k.fillStyle = levelOf(plan).css; for (let i = 0; i < plan.level; i++) { k.beginPath(); k.arc(138 + (i - (plan.level - 1) / 2) * 16, 62, 5, 0, 7); k.fill(); } const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1, 0.08), new THREE.MeshStandardMaterial({ map, roughness: 0.5 })); mesh.position.set(...at); this.scene.add(mesh); this.flying.push({ mesh, from: new THREE.Vector3(...at), t: 0 });
  }
  /** `to`: the player's machine. */
  update(dt: number, to: THREE.Vector3) { for (const f of [...this.flying]) { f.t += dt / 2.6; const u = Math.max(0, (f.t - 0.45) / 0.55), p = f.mesh.position; p.copy(f.from); p.y += 7 * Math.sin(Math.min(1, f.t / 0.45) * 1.57); if (u > 0) { const s = u * u * (3 - 2 * u); p.lerp(to, s); p.y += 3 * s * (1 - s); } f.mesh.rotation.set(0.15, f.t * 9, 0); f.mesh.scale.setScalar(Math.min(1, f.t * 6) * (1 - 0.75 * u * u)); if (f.t >= 1) this.drop(f); } }
  private drop(f: { mesh: THREE.Mesh }) { const m = f.mesh.material as THREE.MeshStandardMaterial; f.mesh.removeFromParent(); f.mesh.geometry.dispose(); m.map?.dispose(); m.dispose(); this.flying = this.flying.filter(q => q !== f); }
  clear() { for (const f of [...this.flying]) this.drop(f); }
}
