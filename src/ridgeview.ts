import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { landAt } from './land.ts';
import { GORGE, RIDGE, STONE, TRIALS, fromRidge, ridgeBoards, ridgeSite, ridgeYaw } from './ridge.ts';
import type { RidgeWorks } from './ridgeworks.ts';
import { PLANK, PLANKS } from './ridgeworks.ts';
import { frame } from './world.ts';

/** Draws what moves on Cogbreaker Ridge and what is written up there: the bridge, the stone, the boards and a flag on every top. Six draw calls in all, and none from far away. */
const SEE = 1300, M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), C = new THREE.Color(), A = new THREE.Vector3(), B = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), NONE = new THREE.Matrix4().makeScale(0, 0, 0);
const GOLD = '#ffc22e', GREEN = '#58b873', WOODS = ['#a07c55', '#94714c', '#ac885f', '#8b6a47', '#a58158'], ROPES = 2 * (PLANKS + PLANKS + 1), ROW = 215;
const coloured = (g: THREE.BufferGeometry, color: string) => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); const n = q.attributes.position.count, k = new Float32Array(n * 3); C.set(color); for (let i = 0; i < n; i++) C.toArray(k, i * 3); q.setAttribute('color', new THREE.BufferAttribute(k, 3)); return q; };
/** How high over the deck the big ropes hang, from one end of the bridge to the other. */
const hang = (t: number) => 2.2 + 7.6 * (2 * t - 1) ** 2;
export class RidgeView {
  private group = new THREE.Group(); private planks: THREE.InstancedMesh; private ropes: THREE.InstancedMesh; private flags: THREE.InstancedMesh; private stone: THREE.Mesh; private still: THREE.Mesh[] = []; private world = -1; private wind = { value: 0 }; private told = ''; private moved = true; private mid = [0, 0]; private of: unknown = null;
  constructor(scene: THREE.Scene) {
    scene.add(this.group); this.group.visible = false; const wood = new THREE.MeshLambertMaterial(), many = (g: THREE.BufferGeometry, m: THREE.Material, n: number) => { const o = new THREE.InstancedMesh(g, m, n); o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3); o.frustumCulled = false; this.group.add(o); return o; };
    this.planks = many(new THREE.BoxGeometry(1, 1, 1), wood, PLANKS * 2); this.planks.castShadow = this.planks.receiveShadow = true; for (let i = 0; i < PLANKS * 2; i++) this.planks.setColorAt(i, C.set(WOODS[(i * 7) % 5]));
    this.ropes = many(new THREE.CylinderGeometry(1, 1, 1, 6), new THREE.MeshLambertMaterial({ color: '#d9c596' }), ROPES);
    const cloth = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }); cloth.onBeforeCompile = s => { s.uniforms.wind = this.wind; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float wind;').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.z += sin(position.x * 1.1 - wind * 4.) * position.x * .12;'); };
    this.flags = many(new THREE.PlaneGeometry(5, 3, 8, 1).translate(2.5, 0, 0), cloth, TRIALS.length);
    this.stone = new THREE.Mesh(boulder(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })); this.stone.castShadow = this.stone.receiveShadow = true; this.group.add(this.stone);
  }
  private raise() {
    for (const o of this.still) { o.removeFromParent(); o.geometry.dispose(); const m = o.material as THREE.MeshLambertMaterial; m.map?.dispose(); m.dispose(); } this.still = []; this.mid = fromRidge(RIDGE.wide / 2, RIDGE.deep / 2);
    const list = ridgeBoards(landAt), t = letters(list.map(b => [b.text, b.small])), wood: THREE.BufferGeometry[] = [], faces: THREE.BufferGeometry[] = [], [ox, oz] = this.mid;
    list.forEach((b, i) => {
      const tall = b.wide * 0.21, m = new THREE.Matrix4().makeRotationY(b.yaw).setPosition(b.x - ox, b.y, b.z - oz), put = (g: THREE.BufferGeometry) => wood.push(coloured(g, '#8a6a48').applyMatrix4(m)); put(new THREE.BoxGeometry(b.wide + 0.5, tall + 0.5, 0.3)); if (b.post) for (const k of [-1, 1]) put(new THREE.BoxGeometry(0.4, 7, 0.4).translate(k * b.wide * 0.36, -2.8, -0.2));
      const f = new THREE.PlaneGeometry(b.wide, tall).translate(0, 0, b.post ? 0.17 : 0.46), uv = f.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setY(k, 1 - (i + 1 - uv.getY(k)) / list.length); faces.push(f.applyMatrix4(m));
    });
    for (const { flag: [u, v] } of TRIALS) { const [x, z] = fromRidge(u, v); wood.push(coloured(new THREE.CylinderGeometry(0.16, 0.2, 11, 8), '#e8dcc0').translate(x - ox, landAt(x, z) + 5, z - oz)); }
    for (const [g, m] of [[wood, new THREE.MeshLambertMaterial({ vertexColors: true })], [faces, new THREE.MeshLambertMaterial({ map: t })]] as [THREE.BufferGeometry[], THREE.Material][]) { const o = new THREE.Mesh(mergeGeometries(g)!, m); o.castShadow = o.receiveShadow = true; this.group.add(o); this.still.push(o); }
  }
  /** `x`, `z`: where the machine is, in the world's own numbers. `done`: has this one been passed? */
  update(works: RidgeWorks, x: number, z: number, time: number, number: number, done: (i: number) => boolean) {
    const s = ridgeSite(); if (!s) { this.group.visible = false; return; } if (this.world !== number) { this.world = number; this.raise(); this.moved = true; this.told = ''; }
    const [ox, oz] = this.mid, far = Math.hypot(x - ox, z - oz), near = far < SEE; this.still.forEach(o => { o.position.set(ox - frame.x, 0, oz - frame.z); }); this.wind.value = time;
    // The board at the meadow is a long way from the rest.
    this.group.visible = near || Math.hypot(x, z) < 500; for (const o of [this.planks, this.ropes, this.flags, this.stone]) o.visible = near; if (!near) return;
    this.planks.position.set(ox - frame.x, 0, oz - frame.z); this.ropes.position.copy(this.planks.position); this.flags.position.copy(this.planks.position); this.planks.castShadow = this.stone.castShadow = far < 420;
    const said = TRIALS.map((_, i) => +done(i)).join(''); if (said !== this.told) { this.told = said; TRIALS.forEach(({ flag: [u, v] }, i) => { const [a, b] = fromRidge(u, v); this.flags.setMatrixAt(i, M.makeRotationY(ridgeYaw(1, 0) + 0.3).setPosition(a - ox, landAt(a, b) + 8.9, b - oz)); this.flags.setColorAt(i, C.set(done(i) ? GREEN : GOLD)); }); this.flags.instanceMatrix.needsUpdate = true; this.flags.instanceColor!.needsUpdate = true; }
    const fresh = this.of !== works.stone; this.of = works.stone; if (fresh || this.moved || works.planks.some(p => !p.body.isSleeping())) this.bridge(works);
    const b = works.stone, q = b?.rotation(), at = works.stoneAt; if (at && q) { this.stone.position.set(at.x - frame.x, at.y, at.z - frame.z); this.stone.quaternion.set(q.x, q.y, q.z, q.w); } else { const [a, c] = fromRidge(STONE.u, STONE.v); this.stone.position.set(a - frame.x, landAt(a, c) + STONE.size[1], c - frame.z); this.stone.rotation.set(0, ridgeYaw(0, 1), 0); } this.moved = false;
  }
  private bridge(works: RidgeWorks) {
    const s = ridgeSite()!, [ox, oz] = this.mid, yaw = ridgeYaw(0, 1), deck = s.y + GORGE.h - PLANK.half; let n = 0; const ends: [number, number][] = []; // how high each plank is, and whether it still hangs
    for (let i = 0; i < PLANKS; i++) {
      const p = works.planks[i], t = p?.body.translation(), q = p?.body.rotation(), [x, z] = fromRidge(GORGE.u, GORGE.v0 + (i + 0.5) * PLANK.step); if (t && q) { P.set(t.x + frame.x - ox, t.y, t.z + frame.z - oz); Q.set(q.x, q.y, q.z, q.w); } else { P.set(x - ox, deck, z - oz); Q.setFromAxisAngle(UP, yaw); } ends.push([P.y, p?.broken ? 0 : 1]);
      for (const k of [-1, 1]) { A.set(k * PLANK.step * 0.25, 0, (((i * 5 + k * 3) % 7) - 3) * 0.12).applyQuaternion(Q).add(P); this.planks.setMatrixAt(i * 2 + (k > 0 ? 1 : 0), M.compose(A, Q, S.set(PLANK.step / 2 - 0.12, PLANK.half * 2, GORGE.half * 2 - 0.4))); }
    }
    const line = (o: THREE.Vector3, e: THREE.Vector3, r: number) => { const l = o.distanceTo(e); P.copy(o).add(e).multiplyScalar(0.5); Q.setFromUnitVectors(UP, S.copy(e).sub(o).divideScalar(l)); this.ropes.setMatrixAt(n++, M.compose(P, Q, S.set(r, l, r))); }, spot = (to: THREE.Vector3, v: number, side: number, y: number) => { const [x, z] = fromRidge(GORGE.u + side * (GORGE.half - 0.1), v); return to.set(x - ox, y, z - oz); }, long = GORGE.v1 - GORGE.v0 + 3, V = (k: number) => GORGE.v0 - 1.5 + (long * k) / (PLANKS + 1), low = (k: number) => (k > 0 && k <= PLANKS && ends[k - 1][1] ? ends[k - 1][0] - deck : 0);
    for (const side of [-1, 1]) for (let k = 0; k <= PLANKS; k++) { line(spot(A, V(k), side, deck + hang(k / (PLANKS + 1)) + low(k)), spot(B, V(k + 1), side, deck + hang((k + 1) / (PLANKS + 1)) + low(k + 1)), 0.14); if (k && ends[k - 1][1]) line(spot(A, V(k), side, deck + hang(k / (PLANKS + 1)) + low(k)), spot(B, V(k), side, ends[k - 1][0]), 0.08); } while (n < ROPES) this.ropes.setMatrixAt(n++, NONE);
    this.planks.instanceMatrix.needsUpdate = this.ropes.instanceMatrix.needsUpdate = true;
  }
}
/** A rough block with an iron band round it, and rings to hook onto. */
function boulder() {
  const [a, h, b] = STONE.size, g = new THREE.BoxGeometry(a * 2, h * 2, b * 2, 5, 4, 5), p = g.attributes.position, jag = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = Math.round(x * 31 + y * 57 + z * 91), edge = +(Math.abs(x) > a - 0.1) + +(Math.abs(y) > h - 0.1) + +(Math.abs(z) > b - 0.1), m = 1 - (edge > 1 ? 0.06 + 0.07 * jag(k) : 0.05 * jag(k)); p.setXYZ(i, x * m, y * (Math.abs(y) > h - 0.1 ? 1 : m), z * m); }
  const rock = coloured(g, '#9a8f80'), c = rock.attributes.color; for (let i = 0; i < c.count; i += 3) { const k = 0.86 + 0.26 * jag(i); for (let j = 0; j < 3; j++) c.setXYZ(i + j, c.getX(i + j) * k, c.getY(i + j) * k, c.getZ(i + j) * k); }
  const iron = [-1, 1].flatMap(k => [coloured(new THREE.BoxGeometry(0.5, h * 2 + 0.16, b * 2 + 0.16).translate(k * a * 0.5, 0, 0), '#4d5257'), coloured(new THREE.TorusGeometry(0.6, 0.15, 6, 14).rotateY(Math.PI / 2).translate(k * (a + 0.1), 0.3, 0), '#c4503f')]);
  return mergeGeometries([rock, ...iron])!;
}
/** All boards on one picture, one below the other. */
function letters(rows: [string, string][]) {
  const canvas = document.createElement('canvas'), t = new THREE.CanvasTexture(canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; canvas.width = 1024; canvas.height = ROW * rows.length;
  const draw = () => { const g = canvas.getContext('2d')!; rows.forEach(([text, small], i) => { const y = i * ROW; g.fillStyle = '#f7ecd2'; g.fillRect(0, y, 1024, ROW); g.fillStyle = '#c4503f'; g.fillRect(0, y, 1024, 14); g.fillRect(0, y + ROW - 14, 1024, 14); g.textAlign = 'center'; g.fillStyle = '#1d2a33'; g.font = "700 112px 'Barlow Semi Condensed', sans-serif"; g.fillText(text, 512, y + 118, 980); g.font = "600 56px 'Barlow Semi Condensed', sans-serif"; g.fillText(small, 512, y + 180, 980); }); t.needsUpdate = true; };
  draw(); void document.fonts?.ready.then(draw); return t;
}
