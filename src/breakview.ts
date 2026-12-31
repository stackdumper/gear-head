import * as THREE from 'three';
import type { Breaks, Fallen, Snap } from './breaks.ts';
import { LEFT } from './breaks.ts';
import type { GrowView } from './growview.ts';
import { postShape, railShape, signShape } from './growview.ts';
import { SHAPES } from './plants.ts';
import type { Puffs } from './puffs.ts';
import type { Scenery } from './scenery.ts';
import { leafColor, leaves, treeShapes } from './trees.ts';

const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), C = new THREE.Color(), UP = new THREE.Vector3();
const BITS: Record<Snap['kind'], [color: string, many: number]> = { lantern: ['#e8dcc0', 5], post: ['#f0e8d8', 4], fence: ['#b89a72', 6], sign: ['#b89a72', 5], hedge: ['#5f8a45', 9], bush: ['#6d8a4a', 7], tree: ['#6d8a4a', 10], cactus: ['#6a955c', 7], pole: ['#8a7358', 7] };

/** Shows what broke: takes the standing one out of the picture and draws the fallen one wherever it lies. */
export class BreakView {
  private scenery: Scenery; private grow: GrowView; private of: Breaks | null = null; private lying: THREE.InstancedMesh[] = [];
  /** Things of the meadow that have a picture of their own, which simply falls along. */
  private own = new Map<string, { o: THREE.Object3D; p: THREE.Vector3; q: THREE.Quaternion }>(); private moved = new Set<string>();
  constructor(scene: THREE.Scene, scenery: Scenery) {
    this.scenery = scenery; this.grow = scenery.grow; const skin = leaves(), wood = new THREE.MeshLambertMaterial({ color: '#6d5a48' }), pale = new THREE.MeshLambertMaterial({ color: '#a8977c' });
    const add = (g: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.InstancedMesh(g, m, LEFT + 1); o.count = 0; o.frustumCulled = false; o.castShadow = o.receiveShadow = true; o.matrixAutoUpdate = false; o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array((LEFT + 1) * 3).fill(1), 3); scene.add(o); this.lying.push(o); };
    for (const [full] of treeShapes()) add(full, skin); add(postShape, wood); add(railShape, pale); add(signShape, pale);
    const own = (kind: string, list: THREE.Object3D[]) => list.forEach((o, i) => this.own.set(kind + i, { o, p: o.position.clone(), q: o.quaternion.clone() }));
    own('lantern', scenery.lamps); own('post', scenery.posts); let hedges: THREE.Object3D[] = []; scene.traverse(o => { if (o.userData.hedges) hedges = o.userData.hedges; }); own('hedge', hedges);
  }

  update(b: Breaks, puffs: Puffs, heard: (s: Snap) => void) {
    if (b !== this.of) this.stand(b);
    for (const n of b.news) {
      heard(n); const [color, many] = BITS[n.kind]; for (let i = 0; i < many; i++) puffs.bit(P.set(n.at[0], n.at[1] + (i % 3) * 0.5 * n.size, n.at[2]), color, n.dir, Math.min(16, 2 + n.force * 0.35)); }
    if (b.news.length) { for (const f of b.fallen.slice(-b.news.length)) this.fall(f); b.news.length = 0; }
    for (const o of this.lying) o.count = 0;
    for (const f of b.fallen) this.draw(f);
    for (const o of this.lying) { o.visible = o.count > 0; if (o.count) { o.instanceMatrix.needsUpdate = true; o.instanceColor!.needsUpdate = true; } }
  }
  private fall({ s }: Fallen) { if (s.i >= 0) { if (s.kind === 'tree') this.scenery.fellTree(s.i, true); else this.moved.add(s.kind + s.i); if (s.kind === 'lantern') this.scenery.lampOut(s.i, true); } else this.grow.fell(s.x, s.z, s.kind); }
  private draw({ s, p, q }: Fallen) {
    Q.set(...q); const own = s.i >= 0 && this.own.get(s.kind + s.i); if (own) { own.o.position.set(...p); own.o.quaternion.copy(Q); return; }
    const o = this.lying[s.kind === 'pole' ? SHAPES : s.kind === 'fence' ? SHAPES + 1 : s.kind === 'sign' ? SHAPES + 2 : s.look], n = o.count++; if (n > LEFT) { o.count--; return; }
    P.set(...p); if (s.kind === 'tree' && s.i >= 0) P.add(UP.set(0, 0.7, 0).applyQuaternion(Q)); if (s.kind === 'fence') { Q.multiply(S90); S.set(s.half[2] * 2, 1, 1); } else S.setScalar(s.kind === 'pole' || s.kind === 'sign' ? 1 : s.size);
    o.setMatrixAt(n, M.compose(P, Q, S)); if (s.kind === 'pole' || s.kind === 'fence' || s.kind === 'sign') C.set('#fff'); else leafColor(s.look, s.i >= 0 ? (s.i * 0.137) % 1 : s.tint, C); o.setColorAt(n, C);
  }
  /** Back on the bench: everything stands again. */
  private stand(b: Breaks) {
    const was = this.of; this.of = b; if (!was) return;
    for (const k of this.moved) { const { o, p, q } = this.own.get(k)!; o.position.copy(p); o.quaternion.copy(q); if (k.startsWith('lantern')) this.scenery.lampOut(+k.slice(7), false); } this.moved.clear();
    this.scenery.fellTree(-1, false); this.grow.mend();
  }
}
const S90 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2);
