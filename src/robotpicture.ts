import * as THREE from 'three';
import { makeView } from './meshes.ts';
import { Features, paint } from './robotface.ts';
import type { KindName } from './robotplan.ts';
import { formOf, liveryOf, planOf } from './robotplan.ts';
import { invent, isInvented } from './invent.ts';
import { isTrack } from './track.ts';
import { fitTrack } from './trackview.ts';

/** Portraits of robots with their faces on, for the page of those that were met and for the sheet of whoever works on them. */
export class Pictures {
  private r: THREE.WebGLRenderer; private scene = new THREE.Scene(); private cam = new THREE.PerspectiveCamera(24, 1, 1, 400); private w: number; private h: number;
  constructor(w = 420, h = 300) {
    this.w = w; this.h = h; const r = this.r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setSize(w, h, false); r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 0.9; r.shadowMap.enabled = true; this.cam.aspect = w / h;
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#b8c4cc', 2.3)); const sun = new THREE.DirectionalLight('#fff4e0', 3); sun.position.set(14, 30, 20); sun.castShadow = true; Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, far: 90 }); sun.shadow.mapSize.set(1024, 1024); this.scene.add(sun); const ground = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), new THREE.ShadowMaterial({ opacity: 0.22 })); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; ground.name = 'ground'; this.scene.add(ground);
  }
  /** `across`: how many studs are in the picture, or 0 to fill it. `turn`: from where it is seen, 0 is straight from ahead. */
  take(kind: string, { across = 0, turn = 0.62, level = 0 } = {}): string {
    if (isInvented(kind)) invent(kind); const plan = planOf(kind as KindName, level || invent(kind).order.level), form = formOf(plan), livery = liveryOf(plan), all = new THREE.Group(), chains: { dispose(): void }[] = [];
    for (const p of form.parts) { if (isTrack(p)) { const t = fitTrack(p, form.parts); if (t) { chains.push(t); all.add(t.group); } continue; } const v = makeView(p); paint(v.group, livery); if (v.head) paint(v.head, livery); all.add(v.group); if (v.head) all.add(v.head); }
    const f = new Features(plan, form); f.look('calm', 0.25, 0, 0.5, 1); all.add(f.root, f.extras, ...f.soft.map(s => s.root)); all.traverse(o => { o.castShadow = o.receiveShadow = true; }); this.scene.add(all); all.updateMatrixWorld(true); const box = new THREE.Box3().setFromObject(all), mid = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()), { cam } = this;
    const reach = across ? across / 2 : Math.max(size.length() * 0.47, 5), d = reach / Math.tan((cam.fov * Math.PI) / 360) / Math.min(1.35, cam.aspect); if (across) mid.y = box.min.y + Math.max(5.5, size.y / 2); cam.position.set(mid.x + Math.cos(turn) * d * 0.95, mid.y + d * 0.27, mid.z + Math.sin(turn) * d * 0.95); cam.lookAt(mid); this.scene.getObjectByName('ground')!.position.y = box.min.y; cam.updateProjectionMatrix(); this.r.render(this.scene, cam); const url = this.r.domElement.toDataURL('image/png'); all.removeFromParent(); chains.forEach(c => c.dispose()); f.free(); return url;
  }
  close() { this.r.dispose(); this.r.forceContextLoss(); }
}
