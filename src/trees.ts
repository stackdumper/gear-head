import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { matte } from './ground.ts';
import { lerp, smooth } from './math.ts';
import { BARE, BUSH, CACTUS, LEAFY, PINE, ROCK } from './plants.ts';
import { thin } from './scenery.ts';

/** Shapes of what grows, about ten studs high at size 1: a full one for nearby and a plain one for far away. The light is baked in from below to above. */
const rgb = (h: string) => new THREE.Color(h), hash = (a: number, b: number, c: number) => { const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return s - Math.floor(s); };
function part(q: THREE.BufferGeometry, leafy: number, low: number, high: number, color = '#7a5a42') {
  const f = q.index ? q.toNonIndexed() : q; f.deleteAttribute('uv'); f.computeVertexNormals(); const p = f.attributes.position, k = new Float32Array(p.count * 3), l = new Float32Array(p.count).fill(leafy), bark = rgb(color);
  for (let i = 0; i < p.count; i++) { const s = lerp(0.6, 1.12, smooth(low, high, p.getY(i))); if (leafy) k.fill(s, i * 3, i * 3 + 3); else bark.clone().multiplyScalar(s).toArray(k, i * 3); }
  if (leafy) { f.computeBoundingBox(); const c = f.boundingBox!.getCenter(new THREE.Vector3()), n = f.attributes.normal, d = new THREE.Vector3(), e = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { d.fromBufferAttribute(p, i).sub(c).normalize(); e.fromBufferAttribute(n, i).multiplyScalar(0.45).add(d).normalize(); n.setXYZ(i, e.x, e.y, e.z); } } // rounder than it is
  return f.setAttribute('color', new THREE.BufferAttribute(k, 3)).setAttribute('leafy', new THREE.BufferAttribute(l, 1));
}
/** Push every corner a little out of true, the same way wherever two faces share it. */
function rough(g: THREE.BufferGeometry, by: number, seed: number) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), q = (v: number) => Math.round(v * 50), k = 1 + (hash(q(x) + seed, q(y), q(z)) - 0.5) * by; p.setXYZ(i, x * k, y * k, z * k); } return g; }
const blob = (r: number, x: number, y: number, z: number, d: number, squash = 0.86) => part(rough(new THREE.IcosahedronGeometry(r, d), 0.3, x * 9 + y).scale(1, squash, 1).translate(x, y, z), 1, y - r, y + r * 0.75);
const tier = (r: number, h: number, y: number, seg: number, turn: number) => part(rough(new THREE.ConeGeometry(r, h, seg, 1, true), 0.16, y).rotateY(turn).translate(0, y + h / 2, 0), 1, y - h * 0.05, y + h * 0.85);
const stem = (r0: number, r1: number, h: number, seg: number, c?: string) => part(new THREE.CylinderGeometry(r1, r0, h, seg, 1, true).translate(0, h / 2, 0), 0, h * 0.95, h * 0.2, c);
const limb = (from: number[], to: number[], r: number, seg: number, c: string, leafy = 0) => { const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), d = b.clone().sub(a), l = d.length(); return part(new THREE.CylinderGeometry(r * 0.6, r, l, seg, 1).translate(0, l / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(...from as [number, number, number]), leafy, 0, 6, c); };
const join = (...g: THREE.BufferGeometry[]) => mergeGeometries(g)!;
let made: THREE.BufferGeometry[][] | null = null;
/** By shape: the full one, then the plain one. */
export const treeShapes = () => made ??= (() => {
  const s: THREE.BufferGeometry[][] = [];
  s[LEAFY] = [join(blob(2.7, 0.1, 6.9, 0, 1), blob(2, 1.7, 5.5, 0.7, 1), blob(1.9, -1.5, 5.4, -0.9, 1), blob(1.6, -0.3, 5.1, 1.7, 0), blob(1.5, 0.4, 8.9, -0.3, 0), stem(0.5, 0.3, 5, 7)), join(blob(3.1, 0, 6.8, 0, 0, 1.02), blob(2.3, 0.4, 5.3, 0.3, 0, 0.8), stem(0.5, 0.3, 4, 3))];
  s[PINE] = [join(tier(2.05, 3.1, 1.7, 9, 0), tier(1.75, 2.9, 3.3, 9, 0.4), tier(1.4, 2.6, 4.9, 8, 0.8), tier(1.02, 2.3, 6.4, 7, 1.1), tier(0.62, 2.1, 7.9, 6, 1.6), stem(0.36, 0.2, 5, 6)), join(tier(1.95, 5.2, 1.7, 6, 0), tier(1.25, 5, 5, 5, 0.5), stem(0.36, 0.3, 2.2, 3))];
  const g = '#5f8a55'; s[CACTUS] = [0, 1].map(k => join(part(new THREE.CapsuleGeometry(0.75, 6.4, 2, k ? 5 : 9).translate(0, 3.6, 0), 1, 0, 5), limb([0.5, 3, 0], [2, 3.4, 0], 0.5, k ? 4 : 7, g, 1), limb([2, 3.2, 0], [2.1, 6, 0], 0.5, k ? 4 : 7, g, 1), limb([-0.5, 4, 0.2], [-1.7, 4.4, 0.3], 0.44, k ? 4 : 7, g, 1), limb([-1.7, 4.2, 0.3], [-1.8, 6.4, 0.3], 0.44, k ? 4 : 7, g, 1)));
  const b = '#8d8272'; s[BARE] = [0, 1].map(k => join(...([[[0, 0, 0], [0.2, 5, 0.1], 0.42], [[0.2, 4.8, 0.1], [1.2, 8.6, 0.6], 0.25], [[0.1, 3.4, 0], [-1.7, 6.4, -0.5], 0.22], [[0.15, 4.2, 0], [0.4, 7.4, -1.6], 0.18], [[0.1, 2.6, 0], [1.9, 4.4, 1], 0.17]] as [number[], number[], number][]).map(([u, v, r]) => limb(u, v, r, k ? 3 : 5, b))));
  s[ROCK] = [1, 0].map(d => part(rough(new THREE.IcosahedronGeometry(1, d), 0.42, 3).scale(1.12, 0.86, 1), 1, -0.9, 0.7));
  s[BUSH] = [join(blob(1.15, 0, 0.75, 0, 1, 0.8), blob(0.8, 0.75, 0.55, 0.4, 0, 0.8), blob(0.75, -0.6, 0.5, -0.5, 0, 0.8)), join(blob(1.35, 0, 0.7, 0, 0, 0.75))];
  return s;
})();
/** What trees are painted with. Those further away than `reach` have shrunk to nothing, so none ever jumps into view. */
export const leaves = (reach?: { value: number }) => matte({ vertexColors: true }, q => {
  thin(q); q.vertexShader = q.vertexShader.replace('#include <common>', '#include <common>\nattribute float leafy; uniform float reach;').replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb = mix(color.rgb, vColor.rgb, leafy);');
  if (reach) { q.uniforms.reach = reach; q.vertexShader = q.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed *= 1. - smoothstep(reach * .84, reach, distance((modelMatrix * vec4(instanceMatrix[3].xyz, 1.)).xz, cameraPosition.xz));'); }
}, reach ? 'grove' : 'tree');
const LEAF = [['#667f45', '#748546', '#597644', '#7f8a4e', '#62794b'], ['#3d6b48', '#466f44', '#365f42'], ['#5f8a55', '#6b9058'], ['#8d8272'], ['#938d82', '#857f76', '#a09a8c'], ['#6f7f48', '#7f8450', '#5d7446', '#8a8455']].map(l => l.map(rgb));
export const leafColor = (shape: number, shade: number, c: THREE.Color) => { const l = LEAF[shape]; return c.copy(l[Math.floor(shade * l.length) % l.length]).multiplyScalar(0.88 + ((shade * 7.3) % 1) * 0.24); };
