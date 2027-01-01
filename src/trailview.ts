import * as THREE from 'three';
import type { Board } from './park.ts';
import { HOLLOW, LANE, boards, sideOf, toWorld } from './park.ts';
import { landAt } from './land.ts';
import type { TrailRun } from './trails.ts';
import { frame } from './world.ts';

const FAR = 900, WOOD = new THREE.MeshLambertMaterial({ color: '#8a6a48' });
/** The boards of Boggy Hollow, and two arrows over the mark that comes next. */
export class TrailView {
  private group = new THREE.Group(); private hung: { b: Board; o: THREE.Group }[] = []; private side = 0; private world = -1; private arrows: THREE.Mesh[]; private at = '';
  constructor(scene: THREE.Scene) {
    scene.add(this.group); const g = new THREE.ConeGeometry(1.1, 2.4, 4).rotateX(Math.PI), m = new THREE.MeshBasicMaterial({ color: '#ffc22e' }); this.arrows = [0, 1].map(() => new THREE.Mesh(g, m)); for (const a of this.arrows) { a.visible = false; this.group.add(a); }
  }
  private raise(b: Board) {
    const o = new THREE.Group(), tall = b.wide * 0.21, face = new THREE.PlaneGeometry(b.wide, tall), m = new THREE.MeshLambertMaterial({ map: letters(b.text, b.small, b.color) }); const back = new THREE.Mesh(new THREE.BoxGeometry(b.wide + 0.5, tall + 0.5, 0.3), WOOD); o.add(back);
    for (const k of b.both ? [0, 1] : [0]) { const f = new THREE.Mesh(face, m); f.position.z = k ? -0.42 : 0.42; f.rotation.y = k * Math.PI; o.add(f); } if (b.both) back.scale.z = 2.6;
    if (b.post) for (const k of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.4, 7, 0.4), WOOD); p.position.set(k * b.wide * 0.36, -2.8, -0.2); o.add(p); }
    o.traverse(q => { q.castShadow = q.receiveShadow = true; }); this.group.add(o); this.hung.push({ b, o });
  }
  /** `x`, `z`: where the machine is, in the world's own numbers. */
  update(x: number, z: number, time: number, run: TrailRun, number: number) {
    if (this.side !== sideOf() || this.world !== number) { this.world = number; this.side = sideOf(); for (const { o } of this.hung) { o.removeFromParent(); o.traverse(q => { if (q instanceof THREE.Mesh) { q.geometry.dispose(); if (q.material !== WOOD) { q.material.map?.dispose(); q.material.dispose(); } } }); } this.hung = []; this.at = ''; }
    const near = Math.abs(x - HOLLOW.x - HOLLOW.long / 2) < FAR && Math.abs(z) < FAR; this.group.visible = near; if (!near) return; if (!this.hung.length) for (const b of boards(landAt)) this.raise(b);
    for (const { b, o } of this.hung) { o.position.set(b.x - frame.x, b.y, b.z - frame.z); o.rotation.y = b.yaw; }
    const g = run.goal; this.arrows.forEach((a, i) => { a.visible = !!g; if (!g) return; const k = i ? 1 : -1, [ax, az] = toWorld(g.u - g.dv * k * LANE, g.v + g.du * k * LANE), key = `${run.on},${run.next}`; if (this.at !== key || !a.userData.y) a.userData.y = landAt(ax, az); if (i) this.at = key; a.position.set(ax - frame.x, a.userData.y + 6.6 + Math.sin(time * 3) * 0.5, az - frame.z); a.rotation.y = time * 1.6; });
  }
}
function letters(text: string, small: string, color: string) {
  const c = document.createElement('canvas'), t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; c.width = 1024; c.height = 215;
  const draw = () => { const g = c.getContext('2d')!; g.fillStyle = '#f7ecd2'; g.fillRect(0, 0, 1024, 215); g.fillStyle = color; g.fillRect(0, 0, 1024, 14); g.fillRect(0, 201, 1024, 14); g.textAlign = 'center'; g.fillStyle = '#1d2a33'; g.font = "700 112px 'Barlow Semi Condensed', sans-serif"; g.fillText(text, 512, 118, 980); g.font = "600 56px 'Barlow Semi Condensed', sans-serif"; g.fillText(small, 512, 180, 980); t.needsUpdate = true; };
  draw(); void document.fonts?.ready.then(draw); return t;
}
