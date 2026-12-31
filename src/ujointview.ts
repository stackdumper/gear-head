import * as THREE from 'three';
import { ROTS, apply } from './math.ts';
import type { V3 } from './math.ts';
import type { Part } from './build.ts';
import { defOf, dirOf } from './build.ts';
import type { Machine } from './drivetrain.ts';
import type { View } from './meshes.ts';

/** The two forks of a universal joint, each on its own holder so they can point different ways. */
export interface BendView { holders: THREE.Object3D[] }

const centre = (p: Part) => new THREE.Vector3(p.pos[0], p.pos[1] + 0.5, p.pos[2]), v3 = (v: V3) => new THREE.Vector3(...v), ONE = new THREE.Vector3(1, 1, 1);
/**
 * While driving, point each fork along its own shaft and stretch floating axles between their two joints.
 * Forks turn with the body that carries them, so everything here follows from where the bodies are.
 */
export function layBends(m: Machine, views: Map<number, View>, bodies: THREE.Object3D[], to: THREE.Object3D) {
  if (!m.bends.length) return;
  const at = new Map(m.bends.map(b => { const g = bodies[m.bodyOf.get(b.part.uid)!]; return [b.part.uid, centre(b.part).applyQuaternion(g.quaternion).add(g.position)]; }));
  /** How body `g` holds a shaft along `d`, tipped the shortest way until it points along `line`. */
  const tipped = (g: THREE.Object3D, d: THREE.Vector3, line: THREE.Vector3 | null) => { const q = g.quaternion.clone(); return line ? new THREE.Quaternion().setFromUnitVectors(d.clone().applyQuaternion(q), line).multiply(q) : q; };
  for (const b of m.bends) {
    const v = views.get(b.part.uid); if (!v?.bend) continue;
    if (v.group.parent !== to) to.add(v.group);
    v.group.position.copy(at.get(b.part.uid)!); v.group.quaternion.identity();
    const own = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(...(ROTS[b.part.rot].map(v3) as [THREE.Vector3, THREE.Vector3, THREE.Vector3])));
    v.bend.holders.forEach((h, i) => {
      const side: V3 = [i ? 1 : -1, 0, 0], d = v3(apply(ROTS[b.part.rot], side)), far = b.floats[i] ? m.floats.find(f => f.node === m.shaft(b.part.uid, i))?.ends.find(e => e !== b.part) : null;
      const line = far ? at.get(far.uid)!.clone().sub(at.get(b.part.uid)!).normalize() : null, g = bodies[far ? m.bodyOf.get(b.part.uid)! : b.sides[i]];
      h.quaternion.copy(tipped(g, d, line)).multiply(own).multiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), v3(side)));
    });
  }
  for (const f of m.floats) {
    const [a, z] = f.ends, from = at.get(a.uid)!, span = at.get(z.uid)!.clone().sub(from), rest = centre(z).sub(centre(a)), k = span.length() / rest.length(), line = span.clone().normalize(), g = bodies[m.bodyOf.get(a.uid)!];
    for (const p of f.parts) {
      const v = views.get(p.uid); if (!v) continue;
      if (v.group.parent !== to) to.add(v.group);
      const turn = tipped(g, rest.clone().normalize(), line), own = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(...(ROTS[p.rot].map(v3) as [THREE.Vector3, THREE.Vector3, THREE.Vector3])));
      const along = centre(p).addScaledVector(v3(dirOf(p)), defOf(p).stretch ? (p.n - 1) / 2 : 0).sub(centre(a)).length();
      v.group.quaternion.copy(turn).multiply(own); v.group.scale.copy(ONE).setX(k);
      v.group.position.copy(from).addScaledVector(line, along * k).addScaledVector(new THREE.Vector3(1, 0, 0).applyQuaternion(v.group.quaternion), (-k * (p.n - 1)) / 2);
    }
  }
}
