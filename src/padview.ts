import * as THREE from 'three';
import { groundAt } from './world.ts';
import { PAD, padsNow } from './pads.ts';
import { world } from './land.ts';

/** The landing pads, painted on the ground, and while a rocket flies a mark above each that can be seen from high up. */
export class PadView {
  private group = new THREE.Group(); private marks: THREE.Sprite[] = []; private of: number | null = null; private paint: THREE.Material;
  constructor(scene: THREE.Scene) {
    const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d')!; for (const [r, fill] of [[256, '#f4ead2'], [236, '#d9583f'], [190, '#f4ead2'], [120, '#d9583f'], [56, '#f4ead2']] as const) { g.beginPath(); g.arc(256, 256, r, 0, 7); g.fillStyle = fill; g.fill(); }
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; this.paint = new THREE.MeshStandardMaterial({ map, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }); scene.add(this.group);
  }
  private build() {
    for (const o of [...this.group.children]) { o.removeFromParent(); if (o instanceof THREE.Sprite) { o.material.map?.dispose(); o.material.dispose(); } else (o as THREE.Mesh).geometry.dispose(); } this.marks = [];
    for (const p of padsNow()) {
      // It lies on the ground with every fold of it.
      const rings = 12, round = 48, at: number[] = [], uv: number[] = [], to: number[] = []; for (let i = 0; i <= rings; i++) for (let k = 0; k <= round; k++) { const a = (k / round) * Math.PI * 2, r = (i / rings) * PAD, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r; at.push(x - p.x, groundAt(x, z) + 0.1 - p.y, z - p.z); uv.push(0.5 + (Math.cos(a) * r) / PAD / 2, 0.5 + (Math.sin(a) * r) / PAD / 2); if (i && k) { const q = i * (round + 1) + k, o = q - round - 1; to.push(o - 1, o, q - 1, o, q, q - 1); } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(to); g.computeVertexNormals(); const m = new THREE.Mesh(g, this.paint); m.position.set(p.x, p.y, p.z); m.receiveShadow = true; this.group.add(m);
      const c = document.createElement('canvas'); c.width = 160; c.height = 96; const d = c.getContext('2d')!; d.fillStyle = '#1d2a33'; d.beginPath(); d.roundRect(4, 4, 152, 64, 16); d.fill(); d.beginPath(); d.moveTo(64, 66); d.lineTo(96, 66); d.lineTo(80, 92); d.fill(); d.fillStyle = '#fff8e6'; d.beginPath(); d.roundRect(10, 10, 140, 52, 11); d.fill(); d.fillStyle = '#c9472f'; d.font = '700 36px system-ui, sans-serif'; d.textAlign = 'center'; d.textBaseline = 'middle'; d.fillText(`${p.far}`, 80, 37);
      const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, sizeAttenuation: false, depthTest: false, transparent: true, fog: false })); s.center.set(0.5, 0); s.scale.set(0.062, 0.037, 1); s.position.set(p.x, p.y + 4, p.z); s.renderOrder = 6; this.marks.push(s); this.group.add(s);
    }
  }
  /** `flying`: a rocket is in the air, so the marks help. Far from home everything is counted from another point, and the pads are not drawn. */
  update(shown: boolean, flying: boolean, away: boolean) { const on = shown && !away; if (on && this.of !== world()) { this.of = world(); this.build(); } if (this.group.visible !== on) this.group.visible = on; if (this.marks[0]?.visible !== flying) for (const s of this.marks) s.visible = flying; }
}
