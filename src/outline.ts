import * as THREE from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';

const known = new WeakMap<THREE.BufferGeometry, Float32Array>();
/** The real edges of a shape, where two faces meet at an angle; worked out once for every shape. */
function edges(g: THREE.BufferGeometry): Float32Array {
  let e = known.get(g); if (!e) { const x = new THREE.EdgesGeometry(g, 34); e = x.attributes.position.array as Float32Array; if (!g.boundingSphere) g.computeBoundingSphere();
    if (e.length > 3000 && g.boundingSphere!.radius < 0.5) e = new Float32Array(0); // a coil spring would be nothing but lines; the rim round it is enough
    known.set(g, e); x.dispose(); } return e;
}
/** With more pieces of line than this, thin ones do. */
const MANY = 45000;

/** The edges of what is in hand: a light line in a dark casing, so it shows on wood, grass, black and white alike, and faintly through whatever is in front. */
export class Outline {
  objects: THREE.Object3D[]; private wide = new LineSegmentsGeometry(); private thin = new THREE.BufferGeometry(); private fat: LineSegments2[]; private fine: THREE.LineSegments[];
  private core = new LineMaterial({ color: 0xfff6dc, linewidth: 1.25, transparent: true, side: THREE.DoubleSide }); private hair = new THREE.LineBasicMaterial({ color: '#fff6dc', transparent: true, opacity: 0.8 });
  constructor(parent: THREE.Object3D) {
    const flat = { transparent: true, depthWrite: false, side: THREE.DoubleSide }, casing = new LineMaterial({ color: 0x17222b, linewidth: 3.2, opacity: 0.85, ...flat }), ghost = new LineMaterial({ color: 0xfff6dc, linewidth: 1.3, opacity: 0.3, depthTest: false, ...flat }), veil = new LineMaterial({ color: 0x17222b, linewidth: 3, opacity: 0.16, depthTest: false, ...flat }); this.core.depthWrite = false;
    this.fat = [veil, ghost, casing, this.core].map((m, i) => { const l = new LineSegments2(this.wide, m); l.renderOrder = [1, 1, 3, 4][i]; return l; });
    this.fine = [new THREE.LineBasicMaterial({ color: '#fff6dc', transparent: true, opacity: 0.16, depthTest: false }), this.hair].map((m, i) => { const l = new THREE.LineSegments(this.thin, m); l.renderOrder = [1, 3][i]; return l; });
    this.objects = [...this.fat, ...this.fine]; for (const o of this.objects) { o.matrixAutoUpdate = false; o.frustumCulled = false; o.visible = false; (o as THREE.Mesh).raycast = () => {}; } parent.add(...this.objects);
  }
  /** Follow these meshes, where they are now. */
  take(list: THREE.Mesh[]) {
    const M = new THREE.Matrix4(), runs: { e: Float32Array; m: THREE.Matrix4 }[] = [];
    for (const o of list) { const e = edges(o.geometry), many = o as THREE.InstancedMesh; if (many.isInstancedMesh) for (let i = 0; i < many.count; i++) { many.getMatrixAt(i, M); runs.push({ e, m: new THREE.Matrix4().multiplyMatrices(o.matrixWorld, M) }); } else runs.push({ e, m: o.matrixWorld }); }
    const at = new Float32Array(runs.reduce((s, r) => s + r.e.length, 0)); let k = 0;
    for (const { e, m } of runs) { const t = m.elements; for (let i = 0; i < e.length; i += 3) { const x = e[i], y = e[i + 1], z = e[i + 2]; at[k++] = t[0] * x + t[4] * y + t[8] * z + t[12]; at[k++] = t[1] * x + t[5] * y + t[9] * z + t[13]; at[k++] = t[2] * x + t[6] * y + t[10] * z + t[14]; } }
    const many = at.length / 6 > MANY; this.wide.dispose(); this.thin.dispose(); this.wide = new LineSegmentsGeometry(); this.thin = new THREE.BufferGeometry(); if (many) this.thin.setAttribute('position', new THREE.BufferAttribute(at, 3)); else if (at.length) this.wide.setPositions(at);
    this.fat.forEach(l => { l.geometry = this.wide; l.visible = !many && !!at.length; }); this.fine.forEach(l => { l.geometry = this.thin; l.visible = many; }); this.shown = many ? this.fine : at.length ? this.fat : [];
  }
  private shown: THREE.Object3D[] = [];
  show(on: boolean) { for (const o of this.shown) o.visible = on; }
  fits(ok: boolean) { this.core.color.set(ok ? '#fff6dc' : '#ffb3a6'); this.hair.color.set(ok ? '#fff6dc' : '#ff9d8c'); }
}
