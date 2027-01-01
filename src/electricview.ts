import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { V3 } from './math.ts';

/** What the motors that run on battery packs look like, and the pack. They share one family of colours: sea green, copper and orange cables. */
type Geo = THREE.BufferGeometry;
const mats = new Map<string, THREE.Material>();
const mat = (color: string, roughness = 0.32, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) => { const k = `${color}${roughness}${metalness}`; let m = mats.get(k); if (!m) mats.set(k, m = new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra })); return m; };
const SEA = () => mat('#1f9c93'), COPPER = () => mat('#cf7a3c', 0.32, 0.55), CABLE = () => mat('#f08a24', 0.5), DARK = () => mat('#333a41'), STEEL = () => mat('#c3cace', 0.28, 0.7), YELLOW = () => mat('#ffc22e'), LIGHT = () => mat('#8ff0a8', 0.35, 0, { emissive: '#35c565', emissiveIntensity: 0.8 });

const join = (...g: Geo[]) => mergeGeometries(g.map(x => { const y = x.index ? x.toNonIndexed() : x; for (const a of Object.keys(y.attributes)) if (!['position', 'normal', 'uv'].includes(a)) y.deleteAttribute(a); return y; }))!;
const box = (x: number, y: number, z: number, at: V3 = [0, 0, 0], r = 0.05) => new RoundedBoxGeometry(x, y, z, 2, r).translate(...at);
/** Cylinder along X; `r2` is its radius at the far end. */
const rod = (r: number, l: number, at: V3 = [0, 0, 0], r2 = r, seg = 28) => new THREE.CylinderGeometry(r2, r, l, seg).rotateZ(-Math.PI / 2).translate(...at);
const ring = (r: number, t: number, at: V3 = [0, 0, 0]) => new THREE.TorusGeometry(r, t, 8, 28).rotateY(Math.PI / 2).translate(...at);
const round = (n: number, make: (i: number) => Geo) => Array.from({ length: n }, (_, i) => make(i).rotateX((i / n) * Math.PI * 2));
const cable = (r: number, ...at: V3[]) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(at.map(p => new THREE.Vector3(...p))), 18, r, 8);
/** A flash of lightning, standing in the plane of X and Y. */
const bolt = (size: number, z: number, back = false) => { const s = new THREE.Shape(); [[0.1, 0.5], [-0.3, -0.08], [-0.03, -0.08], [-0.1, -0.5], [0.3, 0.08], [0.03, 0.08]].forEach(([x, y], i) => (i ? s.lineTo(x * size, y * size) : s.moveTo(x * size, y * size))); const g = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: false }); return (back ? g.rotateY(Math.PI) : g).translate(0.5, 0, z); };

/** Draws the part and says so, or leaves it to somebody else. */
export function electricView(id: string, mesh: (g: Geo, m: THREE.Material, to?: THREE.Object3D) => THREE.Mesh, geo: (k: string, make: () => Geo) => Geo, spin: (shaft: number, d?: V3, at?: V3) => THREE.Object3D): boolean {
  switch (id) {
    case 'hubmotor': { // a flat drum: windings in the open, and a plate with bolts that turns on either side
      mesh(geo('hubcase', () => join(rod(0.47, 0.42), ...round(14, () => box(0.42, 0.05, 0.07, [0, 0.475, 0], 0.01)))), SEA());
      mesh(geo('hubwire', () => join(...[-1, 1].flatMap(s => round(12, () => rod(0.075, 0.12, [s * 0.25, 0.36, 0], 0.075, 10))))), COPPER());
      mesh(geo('hubplug', () => join(box(0.3, 0.12, 0.3, [0, 0.47, 0], 0.03), cable(0.05, [0, 0.5, 0.1], [0, 0.52, 0.3], [0, 0.32, 0.44]))), CABLE());
      const turns = spin(0); mesh(geo('hubplate', () => join(...[-1, 1].map(s => rod(0.27, 0.1, [s * 0.34, 0, 0])))), DARK(), turns);
      mesh(geo('hubbolts', () => join(...[-1, 1].flatMap(s => round(5, () => rod(0.045, 0.06, [s * 0.41, 0.19, 0], 0.045, 8))))), YELLOW(), turns); return true;
    }
    case 'fastmotor': { // a slim barrel of steel in a cooling jacket, with its electronics in a flat box on top
      mesh(geo('fastbarrel', () => join(rod(0.4, 2.1, [1, 0, 0]), rod(0.24, 0.3, [-0.2, 0, 0], 0.42), rod(0.42, 0.3, [2.2, 0, 0], 0.24))), STEEL());
      mesh(geo('fastjacket', () => join(...Array.from({ length: 8 }, (_, i) => ring(0.41, 0.055, [0.23 + i * 0.22, 0, 0])))), SEA());
      mesh(geo('fastfeet', () => join(...[0.1, 1.9].map(x => box(0.24, 1.0, 0.86, [x, 0.03, 0], 0.06)))), DARK());
      mesh(geo('fastbrain', () => join(box(2.7, 0.56, 0.82, [1, 0.94, 0], 0.08), ...[0.2, 1, 1.8].map(x => box(0.16, 0.4, 0.4, [x, 0.6, 0], 0.03)))), DARK());
      mesh(geo('fastlid', () => join(box(2.3, 0.1, 0.62, [1, 1.24, 0], 0.03), ...Array.from({ length: 7 }, (_, i) => box(0.1, 0.12, 0.62, [0.1 + i * 0.3, 1.32, 0], 0.02)))), SEA());
      mesh(geo('fastcables', () => join(...[-1, 1].flatMap(s => [0.7, 1, 1.3].map(x => cable(0.055, [x, 0.95, s * 0.4], [x, 0.75, s * 0.5], [x, 0.4, s * 0.48], [x, 0.18, s * 0.36]))))), CABLE()); return true;
    }
    case 'twinmotor': { // two fat drums side by side, held by a frame, with a rotor to see at each end of both
      const both = (f: (z: number) => Geo[]) => join(...[-0.74, 0.74].flatMap(f)), Y = 0.62;
      mesh(geo('twindrums', () => both(z => [rod(0.7, 1.9, [1, 0, 0]), ...round(16, () => box(1.7, 0.07, 0.09, [1, 0.71, 0], 0.02))].map(g => g.translate(0, Y, z)))), SEA());
      mesh(geo('twinwire', () => both(z => [-0.02, 2.02].map(x => ring(0.56, 0.12, [x, Y, z])))), COPPER());
      mesh(geo('twinframe', () => join(...[-0.32, 2.32].flatMap(x => [box(0.26, 0.92, 1.5, [x, 0, 0], 0.08), ...[-0.74, 0.74].map(z => rod(0.46, 0.26, [x, Y, z]))]), box(2.9, 0.34, 2.7, [1, -0.31, 0], 0.08), box(2.5, 0.3, 0.42, [1, 1.24, 0], 0.06))), DARK());
      mesh(geo('twincables', () => join(...[-1, 1].flatMap(s => [0.6, 1, 1.4].map(x => cable(0.075, [x, 1.32, s * 0.12], [x, 1.46, s * 0.4], [x, 1.33, s * 0.78]))))), CABLE());
      for (const z of [-0.74, 0.74]) for (const [x, d] of [[-0.45, -1], [2.45, 1]] as const) { const turns = spin(0, [1, 0, 0], [x, Y, z]); mesh(geo(`twinrotor${d}`, () => join(rod(0.33, 0.06), ...round(6, () => box(0.05, 0.2, 0.09, [d * 0.045, 0.2, 0], 0.01)))), YELLOW(), turns); }
      return true;
    }
    case 'racemotor': { // a small open bell that turns round its windings, on a foot with three wires
      mesh(geo('racefoot', () => join(rod(0.4, 0.14, [-0.42, 0, 0]), ...round(4, () => box(0.14, 0.12, 0.62, [-0.42, 0.18, 0], 0.03)))), DARK());
      mesh(geo('racewire', () => join(...round(9, () => rod(0.085, 0.46, [0, 0.24, 0], 0.085, 10)))), COPPER());
      mesh(geo('racecable', () => join(...[-0.12, 0, 0.12].map(z => cable(0.045, [-0.38, 0.3, z], [-0.4, 0.44, z], [-0.5, 0.5, z])))), CABLE());
      const turns = spin(0); mesh(geo('racebell', () => join(ring(0.4, 0.07, [-0.2, 0, 0]), ring(0.4, 0.07, [0.22, 0, 0]), ...round(7, () => box(0.46, 0.07, 0.16, [0, 0.4, 0], 0.02)), rod(0.43, 0.12, [0.34, 0, 0], 0.3), rod(0.12, 0.2, [0.44, 0, 0]))), SEA(), turns);
      mesh(geo('racenut', () => rod(0.17, 0.08, [0.44, 0, 0], 0.17, 6)), YELLOW(), turns); return true;
    }
    case 'battery': { // a dark crate with a ribbed belly, a flash on each side and four lights that say full
      mesh(geo('packcase', () => join(box(1.92, 0.7, 0.92, [0.5, -0.12, 0], 0.09), ...Array.from({ length: 7 }, (_, i) => box(0.1, 0.62, 0.98, [-0.34 + i * 0.28, -0.13, 0], 0.02)))), DARK());
      mesh(geo('packlid', () => box(1.94, 0.2, 0.96, [0.5, 0.32, 0], 0.07)), SEA());
      mesh(geo('packplate', () => join(...[-1, 1].map(s => box(0.66, 0.56, 0.04, [0.5, -0.12, s * 0.485], 0.02)))), mat('#f4efe3'));
      mesh(geo('packbolt', () => join(bolt(0.5, 0.5).translate(0, -0.12, 0), bolt(0.5, -0.5, true).translate(0, -0.12, 0))), CABLE());
      mesh(geo('packlights', () => join(...[0, 1, 2, 3].map(i => box(0.13, 0.05, 0.3, [0.2 + i * 0.2, 0.43, 0], 0.02)))), LIGHT());
      mesh(geo('packplugs', () => join(...[-0.22, 1.22].map(x => rod(0.12, 0.1, [0, 0, 0]).rotateZ(Math.PI / 2).translate(x, 0.45, 0)))), CABLE()); return true;
    }
  }
  return false;
}
