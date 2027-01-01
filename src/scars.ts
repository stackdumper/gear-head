import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Chip } from './breaks.ts';
import { soft } from './scenery.ts';
import { Onward } from './round.ts';
import { frame, groundAt } from './world.ts';

/** The marks that shells and blasts leave on whatever stays where it is. On the ground they follow its lie. All in one draw call; the oldest go first. */
const MANY = 60, SIDE = 5, EACH = SIDE * SIDE, N = new THREE.Vector3(), U = new THREE.Vector3(), W = new THREE.Vector3(), P = new THREE.Vector3(), C = new THREE.Color();
export class Scars {
  private mesh: THREE.Mesh; private pos: THREE.BufferAttribute; private tint: THREE.BufferAttribute; private next = 0; private from = new Onward();
  constructor(scene: THREE.Scene) {
    const one = new THREE.PlaneGeometry(1, 1, SIDE - 1, SIDE - 1); one.deleteAttribute('normal'); const g = mergeGeometries(Array.from({ length: MANY }, () => one))!;
    this.pos = g.attributes.position as THREE.BufferAttribute; (this.pos.array as Float32Array).fill(0); g.setAttribute('color', this.tint = new THREE.BufferAttribute(new Float32Array(MANY * EACH * 4), 4));
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: soft(), vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.renderOrder = 1; scene.add(this.mesh);
  }
  add({ at, n, wide, on, burnt }: Chip) {
    if (wide <= 0) return; this.from.go(frame.x, frame.z); const k = this.next++ % MANY, turn = Math.random() * 6.3; N.set(...n); U.set(Math.cos(turn), 0.31, Math.sin(turn)).cross(N).normalize(); W.crossVectors(N, U); C.set(burnt ? '#1d1916' : on === 'ground' ? '#4a3926' : '#38342f');
    for (let i = 0; i < SIDE; i++) for (let j = 0; j < SIDE; j++) {
      const v = k * EACH + i * SIDE + j, a = (i / (SIDE - 1) - 0.5) * 2.4 * wide, b = (j / (SIDE - 1) - 0.5) * 2.4 * wide; P.set(...at).addScaledVector(U, a).addScaledVector(W, b).addScaledVector(N, 0.03); if (on === 'ground') P.y = groundAt(P.x, P.z) + 0.05;
      this.pos.setXYZ(v, P.x + this.from.x, P.y, P.z + this.from.z); this.tint.setXYZW(v, C.r, C.g, C.b, burnt ? 0.8 : 0.7);
    }
    this.pos.needsUpdate = this.tint.needsUpdate = true; this.mesh.visible = true;
  }
  /** Counted from another point, the marks stay where they are in the world. */
  update() { const { x, z } = this.from.go(frame.x, frame.z); this.mesh.position.set(-x, 0, -z); this.mesh.updateMatrix(); this.mesh.updateMatrixWorld(); }
  clear() { (this.pos.array as Float32Array).fill(0); this.pos.needsUpdate = true; this.mesh.visible = false; this.next = 0; }
}
