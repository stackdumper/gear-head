import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { spec } from './build.ts';
import type { V3 } from './math.ts';
import { makeView } from './meshes.ts';
import { groundAt } from './world.ts';

/** Small helpers for the things that stand in the meadow. */
export const std = (color: string, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...o });
export const box = (x: number, y: number, z: number, at: V3 = [0, 0, 0]) => new THREE.BoxGeometry(x, y, z).translate(...at);
export const post = (r: number, l: number, at: V3 = [0, 0, 0], r2 = r, seg = 16) => new THREE.CylinderGeometry(r2, r, l, seg).translate(...at);
export const orb = (r: number, at: V3, squash = 1) => new THREE.SphereGeometry(r, 12, 8).scale(1, squash, 1).translate(...at);
export const join = (...g: THREE.BufferGeometry[]) => mergeGeometries(g.map(x => (x.index ? x.toNonIndexed() : x)))!;
export const mesh = (g: THREE.BufferGeometry, m: THREE.Material, to?: THREE.Object3D) => { const o = new THREE.Mesh(g, m); to?.add(o); return o; };
export const CREAM = '#f4efe3', YELLOW = '#ffc22e', GREEN = '#58b873', WOOD = '#c58f58', BARK = '#8a6244';

/** A flat ring that follows the lie of the land. */
export function draped(x: number, z: number, r0: number, r1: number, lift: number) {
  const g = new THREE.RingGeometry(r0, r1, 48, 6).rotateX(-Math.PI / 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + x, groundAt(p.getX(i) + x, p.getZ(i) + z) + lift, p.getZ(i) + z);
  g.computeVertexNormals(); return g;
}
export function duck(color: number, size: number) { const o = makeView(spec('seat', [0, 0, 0], 0, { color })).duck!; o.removeFromParent(); o.scale.setScalar(size); return o; }
