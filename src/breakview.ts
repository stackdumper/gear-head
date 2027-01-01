import * as THREE from 'three';
import type { Breaks, Chip, Fallen, Snap, Stand } from './breaks.ts';
import { LEFT } from './breaks.ts';
import type { GrowView, Standing } from './growview.ts';
import { postShape, railShape, signShape } from './growview.ts';
import { at as land, sample } from './land.ts';
import { ROCK, SHAPES } from './plants.ts';
import type { Puffs } from './puffs.ts';
import { Scars } from './scars.ts';
import type { Scenery } from './scenery.ts';
import { leafColor, leaves, treeShapes } from './trees.ts';

const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), C = new THREE.Color(), UP = new THREE.Vector3();
const BITS: Record<Snap['kind'], [color: string, many: number]> = { lantern: ['#e8dcc0', 5], post: ['#f0e8d8', 4], fence: ['#b89a72', 6], sign: ['#b89a72', 5], hedge: ['#5f8a45', 9], bush: ['#6d8a4a', 7], tree: ['#6d8a4a', 10], cactus: ['#6a955c', 7], pole: ['#8a7358', 7], rock: ['#a8a196', 12] };
const T = new THREE.Matrix4(), WOOD = '#c9a878', STONE = '#b7afa2', EARTH = '#8a7752';
/** A plant that was hit and shakes: how it stood before, which way it was pushed, how hard, and how far it leans for good. */
interface Shaken extends Standing { was: THREE.Matrix4; axis: THREE.Vector3; hard: number; lean: number; t: number }

/** Shows what broke: takes the standing one out of the picture and draws the fallen one wherever it lies. */
export class BreakView {
  private scars: Scars; private shaken = new Map<Stand, Shaken>(); private then = 0;
  private scenery: Scenery; private grow: GrowView; private of: Breaks | null = null; private lying: THREE.InstancedMesh[] = [];
  /** Things of the meadow that have a picture of their own, which simply falls along. */
  private own = new Map<string, { o: THREE.Object3D; p: THREE.Vector3; q: THREE.Quaternion }>(); private moved = new Set<string>();
  constructor(scene: THREE.Scene, scenery: Scenery) {
    this.scenery = scenery; this.grow = scenery.grow; this.scars = new Scars(scene); const skin = leaves(), wood = new THREE.MeshLambertMaterial({ color: '#6d5a48' }), pale = new THREE.MeshLambertMaterial({ color: '#a8977c' });
    const add = (g: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.InstancedMesh(g, m, LEFT + 1); o.count = 0; o.frustumCulled = false; o.castShadow = o.receiveShadow = true; o.matrixAutoUpdate = false; o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array((LEFT + 1) * 3).fill(1), 3); scene.add(o); this.lying.push(o); };
    for (const [full] of treeShapes()) add(full, skin); add(postShape, wood); add(railShape, pale); add(signShape, pale);
    const own = (kind: string, list: THREE.Object3D[]) => list.forEach((o, i) => this.own.set(kind + i, { o, p: o.position.clone(), q: o.quaternion.clone() }));
    own('lantern', scenery.lamps); own('post', scenery.posts); let hedges: THREE.Object3D[] = []; scene.traverse(o => { if (o.userData.hedges) hedges = o.userData.hedges; }); own('hedge', hedges); scene.traverse(o => { if (o.userData.signs) own('sign', o.userData.signs); });
  }

  update(b: Breaks, puffs: Puffs, heard: (s: Snap) => void) {
    if (b !== this.of) this.stand(b); for (const c of b.chips.splice(0)) this.chip(c, puffs); this.shake(); this.scars.update();
    for (const n of b.news) {
      heard(n); if (n.kind === 'rock') for (let i = 0; i < 5; i++) puffs.add(P.set(n.at[0] + (Math.random() - 0.5) * n.size, n.at[1] + 0.3 * i, n.at[2] + (Math.random() - 0.5) * n.size), STONE, 1.1, 0.7, 1.4, 3 * n.size); const [color, many] = BITS[n.kind]; for (let i = 0; i < many; i++) puffs.bit(P.set(n.at[0], n.at[1] + (i % 3) * 0.5 * n.size, n.at[2]), color, n.dir, Math.min(16, 2 + n.force * 0.35)); }
    for (const n of b.news) this.fall(n.s); b.news.length = 0;
    for (const o of this.lying) o.count = 0;
    for (const f of b.fallen) this.draw(f);
    for (const o of this.lying) { o.visible = o.count > 0; if (o.count) { o.instanceMatrix.needsUpdate = true; o.instanceColor!.needsUpdate = true; } }
  }
  /** Something was hit and held: chips fly, leaves come down, and a plant shakes and leans a little further with every hit. */
  private chip(c: Chip, puffs: Puffs) {
    const { at, n, on, force } = c, back = [n[0], 0, n[2]], fly = (color: string, many: number, fast: number) => { for (let i = 0; i < many; i++) puffs.bit(P.set(...at), color, back, fast * (0.5 + Math.random())); };
    if (on === 'ground' || on === 'hard') { this.scars.add(c); if (on === 'hard') { fly(STONE, Math.min(5, 2 + force / 50), 4); puffs.add(P.set(...at), STONE, 0.8, 0.6, 0.8, 2); } else fly(EARTH, Math.min(5, 1 + force / 60), 3); return; }
    const many = Math.min(7, 2 + force / 25); if (on.kind === 'rock') { fly(STONE, many, 5); puffs.add(P.set(...at), STONE, 0.9, 0.7, 0.8, 2.5); return; }
    fly(on.kind === 'bush' || on.kind === 'hedge' || on.kind === 'cactus' ? BITS[on.kind][0] : WOOD, many, 5); if (on.kind !== 'tree' && on.kind !== 'bush' && on.kind !== 'cactus') return;
    if (on.kind === 'tree') { leafColor(on.look, on.i >= 0 ? (on.i * 0.137) % 1 : on.tint, C); const leaf = `#${C.getHexString()}`; for (let i = 0; i < many; i++) { const a = Math.random() * 6.3, r = Math.random() * 1.8 * on.size; puffs.bit(P.set(at[0] + Math.cos(a) * r, on.y + on.size * (4 + Math.random() * 4), at[2] + Math.sin(a) * r), leaf, [0, 0, 0], 0.5); } }
    let s = this.shaken.get(on); if (!s) { const o = on.i >= 0 ? this.scenery.stem(on.i) : this.grow.find(on.x, on.z); if (!o) return; const was = new THREE.Matrix4(); o.o.getMatrixAt(o.i, was); this.shaken.set(on, s = { ...o, was, axis: new THREE.Vector3(), hard: 0, lean: 0, t: 0 }); }
    s.axis.set(c.dir[2], 0, -c.dir[0]); if (s.axis.lengthSq() < 0.01) s.axis.set(1, 0, 0); s.axis.normalize(); s.hard = Math.min(0.09, 0.015 + (0.3 * force) / on.holds); s.lean = c.worn * 0.07; s.t = 0;
  }
  private shake() {
    const now = performance.now() / 1000, dt = Math.min(0.05, now - this.then); this.then = now;
    for (const [k, s] of this.shaken) { if (s.t > 2) continue; s.t += dt; if (!this.same(s)) { this.shaken.delete(k); continue; } const a = s.lean * Math.min(1, s.t * 5) + s.hard * Math.exp(-s.t * 2.6) * Math.sin(s.t * 13); s.o.setMatrixAt(s.i, T.makeRotationAxis(s.axis, a).multiply(s.was).copyPosition(s.was)); s.o.instanceMatrix.needsUpdate = true; }
  }
  /** Pictures are used again for other squares of land; then this one is not ours any more. */
  private same(s: Shaken) { const a = s.o.instanceMatrix.array, e = s.was.elements; return s.i < s.o.count && a[s.i * 16 + 12] === Math.fround(e[12]) && a[s.i * 16 + 13] === Math.fround(e[13]) && a[s.i * 16 + 14] === Math.fround(e[14]) && a[s.i * 16 + 15] === 1; }
  private fall(s: Stand) { this.shaken.delete(s); if (s.i >= 0) { if (s.kind === 'tree') this.scenery.fellTree(s.i, true); else this.moved.add(s.kind + s.i); if (s.kind === 'lantern') this.scenery.lampOut(s.i, true); } else this.grow.fell(s.x, s.z, s.kind); }
  private draw({ s, p, q }: Fallen) {
    Q.set(...q); const own = s.i >= 0 && this.own.get(s.kind + s.i); if (own) { own.o.position.set(...p); own.o.quaternion.copy(Q); return; }
    const o = this.lying[s.kind === 'pole' ? SHAPES : s.kind === 'fence' ? SHAPES + 1 : s.kind === 'sign' ? SHAPES + 2 : s.look], n = o.count++; if (n > LEFT) { o.count--; return; }
    P.set(...p); if (s.kind === 'tree' && s.i >= 0) P.add(UP.set(0, 0.7, 0).applyQuaternion(Q)); if (s.kind === 'fence') { Q.multiply(S90); S.set(s.half[2] * 2, 1, 1); } else S.setScalar(s.kind === 'pole' || s.kind === 'sign' ? 1 : s.size);
    o.setMatrixAt(n, M.compose(P, Q, S)); if (s.kind === 'pole' || s.kind === 'fence' || s.kind === 'sign') C.set('#fff'); else if (s.look === ROCK) C.copy(this.stone(s)); else leafColor(s.look, s.i >= 0 ? (s.i * 0.137) % 1 : s.tint, C); o.setColorAt(n, C);
  }
  /** Pieces of a rock keep its colour, which it has from the land it lies in. */
  private stones = new WeakMap<Stand, THREE.Color>();
  private stone(s: Stand) { let c = this.stones.get(s); if (!c) { sample(s.x, s.z, 10); this.stones.set(s, c = new THREE.Color(land.rockR, land.rockG, land.rockB).multiplyScalar(0.85 + s.tint * 0.3)); } return c; }
  /** Back on the bench: everything stands again. */
  private stand(b: Breaks) {
    const was = this.of; this.of = b; if (!was) return; this.scars.clear(); for (const s of this.shaken.values()) if (this.same(s)) { s.o.setMatrixAt(s.i, s.was); s.o.instanceMatrix.needsUpdate = true; } this.shaken.clear();
    for (const k of this.moved) { const { o, p, q } = this.own.get(k)!; o.position.copy(p); o.quaternion.copy(q); if (k.startsWith('lantern')) this.scenery.lampOut(+k.slice(7), false); } this.moved.clear();
    this.scenery.fellTree(-1, false); this.grow.mend();
  }
}
const S90 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2);
