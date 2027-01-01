import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * The same shape with far fewer triangles: corners that lie close together become one, and what falls flat is left out. The parts on the bench are made to
 * be looked at from close by; robots are mostly seen from afar, and up to six of them at once.
 */
const all = new Map<number, WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>>(), SMALL = 90;
export function coarse(g: THREE.BufferGeometry, cell = 0.17, small = SMALL): THREE.BufferGeometry {
  const kept = all.get(cell) ?? all.set(cell, new WeakMap()).get(cell)!, was = kept.get(g); if (was) return was; const p = g.attributes.position, ix = g.index, many = ix ? ix.count : p.count; if (many / 3 < small) { kept.set(g, g); return g; }
  const sum = new Map<string, number>(), at: number[] = [], n: number[] = [], to = new Int32Array(p.count), q = (v: number) => Math.round(v / cell);
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = `${q(x)},${q(y)},${q(z)}`; let c = sum.get(k); if (c === undefined) { sum.set(k, c = n.length); n.push(0); at.push(0, 0, 0); } n[c]++; at[c * 3] += x; at[c * 3 + 1] += y; at[c * 3 + 2] += z; to[i] = c; }
  const out: number[] = [], seen = new Set<string>(); for (let i = 0; i < many; i += 3) {
    const t = [0, 1, 2].map(k => to[ix ? ix.getX(i + k) : i + k]); if (t[0] === t[1] || t[1] === t[2] || t[0] === t[2]) continue; const low = t.indexOf(Math.min(...t)), k = [0, 1, 2].map(j => t[(low + j) % 3]).join(); if (seen.has(k)) continue; seen.add(k); for (const c of t) for (let j = 0; j < 3; j++) out.push(at[c * 3 + j] / n[c]);
  }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); const r = toCreasedNormals(o, 0.75); kept.set(g, r); return r;
}
/** All that hangs on this, in place. */
export function coarsen(...roots: (THREE.Object3D | undefined)[]) { for (const r of roots) r?.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh) m.geometry = coarse(m.geometry); }); }
