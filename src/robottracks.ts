import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Machine } from './drivetrain.ts';
import type { View } from './meshes.ts';
import type { Ring, Spot } from './track.ts';
import { THICK, halfOf, lay, on, planeOf, rollRadius } from './track.ts';

/** Studs from link to link. Longer than on the player's machine, and every link in one piece: a robot has to be cheap to draw. */
const PITCH = 0.62, MOST = 220;
const box = (x: number, y: number, z: number, at: [number, number, number]) => new THREE.BoxGeometry(x, y, z).translate(...at);
/** One link, one stud wide: a plate with a rib on its outside, along X with Y away from the wheels. */
const LINK = mergeGeometries([box(PITCH * 0.94, THICK * 0.55, 1, [0, -THICK * 0.18, 0]), box(PITCH * 0.3, THICK * 0.6, 0.94, [0, THICK * 0.3, 0])])!, SKIN = new THREE.MeshStandardMaterial({ color: '#4a525a', roughness: 0.6, metalness: 0.2 });
const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S: Spot = { x: 0, y: 0, nx: 0, ny: 0 };

/** All tracks of one robot, in one mesh. */
export class RobotTracks {
  private mesh = new THREE.InstancedMesh(LINK, SKIN, MOST);
  constructor(scene: THREE.Scene) { this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.mesh.count = 0; scene.add(this.mesh); }
  /** After something came off: a track that snapped is gone. */
  fit(m: Machine) { this.mesh.visible = m.tracks.some(t => !t.why); }
  /** Round its wheels, wherever those are now. */
  lay(m: Machine, angle: number[], groups: THREE.Object3D[], views: Map<number, View>) {
    let n = 0; const e = M.elements; for (const t of m.tracks) {
      if (t.why) continue; const { a, h, way } = planeOf(t.part), home = groups[t.body], wide = halfOf(t.part) * 2, z = h === 0 ? -1 : 1;
      const rings = t.on.map((p, i): Ring => { const g = views.get(p.uid)?.group; if (!g) return t.rings[i]; P.copy(g.position); const b = m.bodyOf.get(p.uid)!; if (b !== t.body) { const o = groups[b]; P.applyQuaternion(o.quaternion).add(o.position).sub(home.position).applyQuaternion(Q.copy(home.quaternion).invert()); } return { x: h === 0 ? P.x : P.z, y: P.y, r: rollRadius(p) }; });
      const { pieces, length } = lay(rings, t.seq), many = Math.min(MOST - n, Math.max(8, Math.round(length / PITCH))), step = length / many, run = angle[m.shaft(t.on[0].uid, 0)] * rollRadius(t.on[0]) * way, first = ((run % step) + step) % step; home.updateMatrix();
      for (let i = 0, p = 0; i < many; i++) {
        const s = i * step + first; while (p < pieces.length - 1 && s >= pieces[p].s + pieces[p].len) p++; const q = pieces[p]; on(q, q.len > 1e-6 ? Math.min(1, (s - q.s) / q.len) : 0, S);
        e.fill(0); e[h] = -S.ny; e[1] = S.nx; e[4 + h] = S.nx; e[5] = S.ny; e[8 + a] = z * wide; e[12 + a] = t.part.pos[a]; e[12 + h] = S.x; e[13] = S.y; e[15] = 1; this.mesh.setMatrixAt(n++, M.premultiply(home.matrix));
      }
    }
    this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true;
  }
  free() { this.mesh.removeFromParent(); this.mesh.dispose(); }
}
