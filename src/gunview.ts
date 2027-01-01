import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { PartSpec } from './build.ts';
import type { Bang, Guns } from './guns.ts';
import { BLAST, MOST, ROUNDS, SHELL_R, chargeOf, explosive } from './guns.ts';
import type { V3 } from './math.ts';
import type { Puffs } from './puffs.ts';
import type { Releases } from './release.ts';
import type { Plume } from './rocketview.ts';
import { FlameView } from './rocketview.ts';
import type { Sim } from './sim.ts';
import { H } from './sim.ts';

/** What guns and catapult parts look like, and all that is seen of a shot. */
type Geo = THREE.BufferGeometry;
const mats = new Map<string, THREE.Material>();
const mat = (color: string, roughness = 0.34, metalness = 0) => { const k = `${color}${roughness}${metalness}`; let m = mats.get(k); if (!m) mats.set(k, m = new THREE.MeshStandardMaterial({ color, roughness, metalness })); return m; };
export const IRON = () => mat('#4b545c', 0.4, 0.25), DARK = () => mat('#2f353b', 0.5), STEEL = () => mat('#b9c0c4', 0.3, 0.7), BRASS = () => mat('#d9a441', 0.3, 0.7), YELLOW = () => mat('#ffc22e'), RED = () => mat('#d9483b'), GREY = () => mat('#8f999e', 0.45);
export const join = (...g: Geo[]) => mergeGeometries(g.map(x => { const y = x.index ? x.toNonIndexed() : x; for (const a of Object.keys(y.attributes)) if (!['position', 'normal', 'uv'].includes(a)) y.deleteAttribute(a); return y; }))!;
export const box = (x: number, y: number, z: number, at: V3 = [0, 0, 0], r = 0.06) => new RoundedBoxGeometry(x, y, z, 2, r).translate(...at);
/** Cylinder along X; `r2` is its radius at the far end. */
export const rod = (r: number, l: number, at: V3 = [0, 0, 0], seg = 24, r2 = r) => new THREE.CylinderGeometry(r2, r, l, seg).rotateZ(-Math.PI / 2).translate(...at);
export const ring = (r: number, t: number, x: number) => new THREE.TorusGeometry(r, t, 10, 26).rotateY(Math.PI / 2).translate(x, 0, 0);
const cone = (r: number, l: number, at: V3, way: number) => new THREE.ConeGeometry(r, l, 4).rotateX((way * Math.PI) / 2).translate(...at);
export const bolts = (r: number, x: number) => [0, 1, 2, 3].map(i => rod(0.075, 0.06, [x, r, 0], 10).rotateX((i * Math.PI) / 2 + Math.PI / 4));

/** How a part puts its pieces together, and keeps shapes that are used again. */
export interface Draw { mesh: (g: Geo, m: THREE.Material, to?: THREE.Object3D) => THREE.Mesh; geo: (k: string, make: () => Geo) => Geo }
/** Draws the part if it is one of these. `head` is a group that moves with the yellow face. */
export function gunView(p: PartSpec, color: THREE.Material, mesh: Draw['mesh'], geo: Draw['geo'], head: () => THREE.Object3D): boolean {
  switch (p.id) {
    case 'machinegun': {
      mesh(geo('mg', () => join(box(1.5, 0.6, 0.5, [0.28, -0.02, 0], 0.08), box(0.5, 0.14, 0.2, [0.3, 0.33, 0], 0.04), rod(0.13, 0.3, [-0.55, 0.05, 0], 16))), IRON());
      mesh(geo('mgjacket', () => join(rod(0.2, 1.1, [1.55, 0.04, 0], 20), ...[1.2, 1.5, 1.8].map(x => ring(0.2, 0.035, x)))), DARK());
      mesh(geo('mgmuzzle', () => join(rod(0.1, 0.5, [2.2, 0.04, 0], 16), rod(0.15, 0.2, [2.36, 0.04, 0], 16, 0.19))), STEEL());
      mesh(geo('mgbox', () => box(0.62, 0.52, 0.2, [0.3, -0.12, 0.36], 0.05)), YELLOW()); mesh(geo('mgbelt', () => join(...[0, 1, 2, 3].map(i => rod(0.045, 0.34, [0.12 + i * 0.12, 0.2 + i * 0.012, 0.3], 8).rotateX(0)))), BRASS());
      mesh(geo('mggrips', () => join(...[-1, 1].map(s => box(0.12, 0.4, 0.11, [-0.68, 0.02, s * 0.17], 0.05)))), RED()); return true;
    }
    case 'pilot': {
      mesh(geo('pilotbox', () => join(box(0.9, 0.34, 0.9, [0, -0.31, 0], 0.07), ...[-1, 1].flatMap(a => [-1, 1].map(b => rod(0.08, 0.1, [-0.11, 0, 0], 10).rotateZ(Math.PI / 2).translate(a * 0.34, 0, b * 0.34))))), DARK()); mesh(geo('pilotdome', () => join(new THREE.CylinderGeometry(0.3, 0.34, 0.2, 30).translate(0, -0.04, 0), new THREE.CylinderGeometry(0.2, 0.3, 0.07, 30).translate(0, 0.095, 0))), mat('#fff4dc', 0.5));
      mesh(geo('pilotarrow', () => new THREE.ConeGeometry(0.13, 0.26, 3).rotateX(Math.PI / 2).rotateY(Math.PI / 2).scale(1, 0.25, 1).translate(0.02, 0.14, 0)), YELLOW()); mesh(geo('pilotlight', () => join(box(0.05, 0.1, 0.34, [0.45, -0.28, 0], 0.02))), mat('#5fd07a', 0.2)); return true;
    }
    case 'sight': {
      mesh(geo('sightfoot', () => join(box(0.86, 0.3, 0.86, [0, -0.33, 0], 0.07), box(0.5, 0.3, 0.3, [-0.05, -0.1, 0], 0.05))), DARK()); mesh(geo('sighttube', () => join(rod(0.25, 0.62, [-0.06, 0.16, 0], 26), rod(0.19, 0.22, [-0.44, 0.16, 0], 22), rod(0.1, 0.12, [-0.08, 0.44, 0], 14).rotateZ(0))), IRON());
      mesh(geo('sighthood', () => join(ring(0.3, 0.06, 0.4).translate(0, 0.16, 0), rod(0.33, 0.24, [0.28, 0.16, 0], 28, 0.3))), YELLOW()); mesh(geo('sightglass', () => join(rod(0.25, 0.03, [0.405, 0.16, 0], 26), rod(0.14, 0.03, [-0.55, 0.16, 0], 20))), mat('#8fd0ee', 0.08, 0.1)); return true;
    }
    case 'autocannon': {
      const hot = explosive(p); mesh(geo('auto', () => join(box(1.5, 0.8, 0.72, [0.22, 0, 0], 0.12), rod(0.33, 0.5, [1.1, 0, 0], 26, 0.29), rod(0.2, 0.2, [-0.58, 0, 0], 18))), IRON());
      mesh(geo('autodrum', () => join(rod(0.4, 0.62, [0.05, 0, 0], 28).rotateY(Math.PI / 2).scale(1, 1, 1.45).translate(0.1, 0.06, 0.05))), hot ? RED() : GREY());
      mesh(geo('autodrumcaps', () => join(...[-1, 1].map(s => rod(0.17, 0.05, [0, 0, 0], 16).rotateY(Math.PI / 2).translate(0.15, 0.06, s * 0.48)))), BRASS());
      mesh(geo('autosprings', () => join(...[0.92, 1.06, 1.2].map(x => ring(0.33, 0.035, x)))), STEEL()); mesh(geo('autoring', () => join(ring(0.24, 0.06, 1.42), ring(0.15, 0.03, 1.44))), YELLOW()); return true;
    }
    case 'lightbarrel': {
      const n = p.n, mid = (n - 1) / 2; mesh(geo(`light${n}`, () => join(rod(0.17, n - 0.1, [mid, 0, 0], 22), rod(0.25, 0.4, [-0.27, 0, 0], 22, 0.2), ...Array.from({ length: Math.max(0, Math.ceil(n / 3) - 1) }, (_, i, a = Math.ceil(n / 3)) => rod(0.21, 0.12, [((i + 1) / a) * (n - 1), 0, 0], 20)))), color);
      mesh(geo(`lightend${n}`, () => join(rod(0.23, 0.42, [n - 0.74, 0, 0], 20), ...[0, 1, 2].map(i => ring(0.23, 0.03, n - 0.9 + i * 0.16)))), STEEL()); mesh(geo(`lightbore${n}`, () => rod(0.11, n - 0.01, [mid, 0, 0], 16)), DARK()); return true;
    }
    case 'heavybreech': {
      const hot = explosive(p), c = chargeOf(p); mesh(geo('heavy', () => join(box(2.7, 1.2, 2.5, [0.98, 0.1, 0], 0.22), box(1.5, 0.7, 1.7, [0.5, 1, 0], 0.16), rod(0.62, 0.9, [2.1, 0.02, 0], 36, 0.5))), IRON());
      mesh(geo('heavybuffers', () => join(...[-1, 1].flatMap(s => [rod(0.24, 2.3, [1.25, 0.86, s * 0.95], 22), rod(0.29, 0.16, [2.3, 0.86, s * 0.95], 22), rod(0.29, 0.16, [0.2, 0.86, s * 0.95], 22)]))), STEEL());
      mesh(geo('heavydoor', () => join(rod(0.5, 0.16, [-0.42, 0.05, 0], 30), box(1.3, 0.5, 0.06, [0.6, 0.02, 1.25], 0.02), box(1.3, 0.5, 0.06, [0.6, 0.02, -1.25], 0.02))), hot ? RED() : GREY());
      mesh(geo('heavywheel', () => join(ring(0.32, 0.05, -0.58).translate(0, 0.05, 0), ...[0, 1].map(i => rod(0.035, 0.62, [0, 0, 0], 8).rotateZ(Math.PI / 2).rotateX((i * Math.PI) / 2).translate(-0.56, 0.05, 0)))), YELLOW());
      mesh(geo(`heavybands${c}`, () => join(...Array.from({ length: 2 + c * 2 }, (_, i) => ring(0.6 - i * 0.02, 0.055, 1.82 + i * 0.17)))), BRASS()); mesh(geo('heavyring', () => join(ring(0.42, 0.075, 2.43), ring(0.3, 0.04, 2.45))), YELLOW()); return true;
    }
    case 'heavybarrel': {
      const n = p.n, mid = (n - 1) / 2; mesh(geo(`big${n}`, () => join(rod(0.46, n - 0.05, [mid, 0, 0], 32, 0.39), rod(0.49, 0.8, [-0.06, 0, 0], 32), ...Array.from({ length: Math.max(0, Math.ceil(n / 4) - 1) }, (_, i, a = Math.ceil(n / 4)) => rod(0.48, 0.2, [((i + 1) / a) * (n - 1), 0, 0], 32)))), color);
      mesh(geo(`bigend${n}`, () => join(box(0.9, 0.5, 0.98, [n - 1, 0, 0], 0.1), rod(0.48, 0.16, [n - 0.6, 0, 0], 28), rod(0.48, 0.16, [n - 1.44, 0, 0], 28), ring(0.44, 0.06, -0.46))), STEEL()); mesh(geo(`bigbore${n}`, () => join(rod(0.31, n - 0.01, [mid, 0, 0], 24), box(0.16, 0.34, 0.995, [n - 1.12, 0, 0], 0.02), box(0.16, 0.34, 0.995, [n - 0.84, 0, 0], 0.02))), DARK()); return true;
    }
    case 'breech': {
      const c = chargeOf(p), hot = explosive(p); // as many brass bands as the charge is big, and red where the shell explodes
      mesh(geo('breech', () => join(box(1.1, 0.94, 0.94, [0.05, 0, 0], 0.14), rod(0.47, 0.72, [0.98, 0, 0], 30, 0.44), rod(0.3, 0.2, [-0.55, 0, 0], 20))), IRON());
      mesh(geo('breechlever', () => join(box(0.12, 0.72, 0.13, [-0.62, 0.1, 0], 0.04), rod(0.11, 0.16, [-0.64, 0.44, 0], 14))), STEEL());
      mesh(geo('breechdoor', () => join(rod(0.2, 0.1, [-0.68, -0.1, 0], 18), ...[-1, 1].map(s => box(0.7, 0.34, 0.03, [0.05, 0, s * 0.475], 0.012)))), hot ? RED() : GREY());
      mesh(geo('breechring', () => join(ring(0.36, 0.075, 1.42), ring(0.25, 0.04, 1.44))), YELLOW());
      mesh(geo(`breechbands${c}`, () => join(...Array.from({ length: c + 1 }, (_, i) => ring(0.465, 0.05, 0.72 + i * 0.17)))), BRASS()); return true;
    }
    case 'barrel': {
      const n = p.n, mid = (n - 1) / 2; mesh(geo(`barrel${n}`, () => join(rod(0.31, n - 0.04, [mid, 0, 0], 28), ...[-0.24, n - 0.76].map(x => rod(0.42, 0.44, [x, 0, 0], 28)), ...Array.from({ length: Math.max(0, Math.ceil(n / 3) - 1) }, (_, i, a = Math.ceil(n / 3)) => rod(0.35, 0.16, [((i + 1) / a) * (n - 1), 0, 0], 28)))), color);
      mesh(geo(`barrelends${n}`, () => join(ring(0.33, 0.07, -0.46), ring(0.33, 0.07, n - 0.54))), STEEL()); mesh(geo(`bore${n}`, () => rod(0.27, n - 0.01, [mid, 0, 0], 22)), DARK()); return true;
    }
    case 'rail': {
      const h = head(); mesh(geo('rail', () => join(box(0.5, 0.94, 0.94, [-0.24, 0, 0], 0.08), ...[-1, 1].map(s => box(0.2, 0.2, 0.94, [0.06, s * 0.3, 0], 0.03)))), DARK());
      mesh(geo('railrods', () => join(...[-1, 1].map(s => rod(0.075, 2.7, [0, 0, 0], 12).rotateY(Math.PI / 2).translate(0.15, s * 0.3, 0)))), STEEL(), h);
      mesh(geo('railtop', () => join(box(0.2, 0.92, 0.92, [0.38, 0, 0], 0.05), ...bolts(0.4, 0.49))), YELLOW(), h);
      mesh(geo('railarrows', () => join(...[-1, 1].flatMap(s => [cone(0.17, 0.3, [0, 0, s * 0.27], s), box(0.03, 0.12, 0.3, [0, 0, s * 0.05], 0.01)]).map(g => g.scale(0.25, 1, 1).translate(0.485, 0, 0)), ...[-1, 1].flatMap(e => [-1, 1].map(s => cone(0.13, 0.26, [0, 0, s * 0.24], s).scale(1, 0.25, 1).translate(-0.2, e * 0.475, 0))))), RED(), h); return true;
    }
    case 'release': {
      mesh(geo('release', () => join(box(0.62, 0.94, 0.94, [-0.16, 0, 0], 0.1), rod(0.2, 0.3, [0.2, 0, 0], 16))), RED());
      mesh(geo('releasejaws', () => join(...[-1, 1].flatMap(s => [box(0.52, 0.17, 0.34, [0.16, s * 0.4, 0], 0.05), box(0.14, 0.24, 0.34, [0.38, s * 0.32, 0], 0.05)]), rod(0.13, 1.0, [0, 0, 0], 14).rotateY(Math.PI / 2).translate(-0.12, 0, 0))), STEEL());
      mesh(geo('releaseface', () => join(ring(0.36, 0.07, 0.45), rod(0.12, 0.1, [0.42, 0, 0], 14))), YELLOW()); return true;
    }
  }
  return false;
}

interface Ball { at: THREE.Vector3; age: number; span: number; size: number; delay: number; turn: number }
const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0), D = new THREE.Vector3(), C = new THREE.Color(), BALLS = 60;
const HOT = ['#fffbe0', '#ffe27a', '#ffb02e', '#f0702a', '#a8432a', '#5d4a45'].map(c => new THREE.Color(c));
/** Shells in the air, flashes and balls of fire: two draw calls, however much is going on. The smoke is made of the same puffs as that of the engines. */
interface Cloud { at: THREE.Vector3; v: THREE.Vector3; size: number; span: number; age: number; color: THREE.Color }
const half = () => Math.random() < 0.5, CLOUDS = 240, any = (n: number) => (Math.random() - 0.5) * n;
/** How big the flash of a light gun is. */
const LIGHT: Record<string, number> = { machinegun: 0.34, autocannon: 0.55 };
export class ShotView {
  private shells: THREE.InstancedMesh; /** small rounds, as streaks */ private streaks: THREE.InstancedMesh; private flames: FlameView; /** where rockets burn in this picture */ jets: Plume[] = []; private fire: THREE.InstancedMesh; private balls: Ball[] = []; private puffs: Puffs; private trail = 0; private trails = new Map<number, V3>();
  /** Round clouds that swell, drift and shrink away, like in a cartoon. */ private clouds: THREE.InstancedMesh; private sky: Cloud[] = [];
  constructor(scene: THREE.Scene, puffs: Puffs) {
    this.puffs = puffs; const add = (g: Geo, m: THREE.Material, n: number) => { const o = new THREE.InstancedMesh(g, m, n); o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3); o.count = 0; o.visible = false; o.frustumCulled = false; o.matrixAutoUpdate = false; scene.add(o); return o; };
    this.shells = add(join(new THREE.SphereGeometry(1, 14, 10).scale(1.6, 1, 1), rod(0.99, 1, [-0.9, 0, 0], 14)), new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.3 }), MOST); this.shells.castShadow = true;
    const thin = new THREE.SphereGeometry(1, 8, 6); this.streaks = add(thin, new THREE.MeshBasicMaterial({ fog: false }), ROUNDS); this.flames = new FlameView(scene);
    this.fire = add(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshBasicMaterial({ fog: false }), BALLS);
    this.clouds = add(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshLambertMaterial({ emissive: '#5a554c' }), CLOUDS);
  }
  private ball(at: V3, size: number, span: number, delay = 0) { if (this.balls.length >= BALLS) this.balls.shift(); this.balls.push({ at: new THREE.Vector3(...at), age: 0, span, size, delay, turn: Math.random() * 6 }); }
  private cloud(at: V3, v: V3, size: number, span: number, color: string, delay = 0) { if (this.sky.length >= CLOUDS) this.sky.shift(); this.sky.push({ at: new THREE.Vector3(...at), v: new THREE.Vector3(...v), size, span, age: -delay, color: new THREE.Color(color) }); }
  private smoke(at: V3, wide: number, color: string, span: number, thick: number, rise: number, drift: number) { this.puffs.add(P.set(at[0] + (Math.random() - 0.5) * wide, at[1] + (Math.random() - 0.5) * wide, at[2] + (Math.random() - 0.5) * wide), color, span, thick, rise, drift); }
  private show(b: Bang) {
    const along = (t: number): V3 => [b.at[0] + b.dir[0] * t, b.at[1] + b.dir[1] * t, b.at[2] + b.dir[2] * t];
    if (b.kind === 'shot' && LIGHT[b.of!]) { const k = LIGHT[b.of!]; for (let i = 0; i < 2; i++) this.ball(along(0.15 + i * 0.7 * k), (1 - i * 0.35) * k, 0.05 + i * 0.012); if (k > 0.4 || Math.random() < 0.35) this.cloud(along(0.4), [b.dir[0] * 4 + any(2), b.dir[1] * 4 + 0.8, b.dir[2] * 4 + any(2)], 0.32 + k * 0.4, 0.45 + Math.random() * 0.25, '#f3ecdf'); }
    else if (b.kind === 'hit' && b.light) { const ground = b.on === 'ground'; this.puffs.bit(P.set(...b.at), ground ? '#9a8a63' : '#ffd27a', [-b.dir[0], 0, -b.dir[2]], 1 + Math.random() * 3); if (Math.random() < 0.6) this.cloud(b.at, [any(2) - b.dir[0], 1.2, any(2) - b.dir[2]], 0.24 + Math.random() * 0.2, 0.35 + Math.random() * 0.25, ground ? '#d8c89c' : '#efe7da'); }
    else if (b.kind === 'shot') { const k = (b.of === 'heavybreech' ? 1.35 : 0.55) + (b.charge ?? 0) * 0.22; for (let i = 0; i < 4; i++) this.ball(along(0.2 + i * 0.75 * k), (1 - i * 0.2) * k, 0.09 + i * 0.015); const n = 6 + (b.charge ?? 0) * 2; for (let i = 0; i < n; i++) { const t = i / n, out = (3 + 11 * t) * k; this.cloud(along(0.3 + t * 2.2 * k), [b.dir[0] * out + any(4 * k), b.dir[1] * out + any(3) + 0.8, b.dir[2] * out + any(4 * k)], (0.55 + Math.random() * 0.5) * k * 1.15, 0.7 + Math.random() * 0.6 + k * 0.25, i % 3 ? '#fbf6ea' : '#dcd5c8', t * 0.05); } }
    else if (b.kind === 'blast') {
      const size = b.size ?? 1, r = BLAST.reach * size; if (size < 0.6) { this.ball(b.at, r * 0.36, 0.2); for (let i = 0; i < 3; i++) this.cloud(b.at, [any(5), 1.5 + any(3), any(5)], 0.4 + Math.random() * 0.4, 0.5 + Math.random() * 0.4, ['#a39a8e', '#cfc6b9', '#847b72'][i]); return; } const big = r / BLAST.reach; this.ball(b.at, r * 0.42, 0.34); for (let i = 0; i < 7; i++) { const a = i * 2.4, e = 0.15 + (i % 3) * 0.33, w = r * 0.3; this.ball([b.at[0] + Math.cos(a) * w * Math.cos(e), b.at[1] + 0.3 + Math.sin(e) * w * 1.3, b.at[2] + Math.sin(a) * w * Math.cos(e)], r * (0.2 + 0.05 * (i % 3)), 0.36 + 0.05 * i, 0.02 + i * 0.012); }
      for (let i = 0; i < 16; i++) { const a = i * 2.4, up = i % 4, w = up === 3 ? 0.2 : 1; this.cloud([b.at[0] + Math.cos(a) * w * 1.5 * big, b.at[1] + 0.6 + up * 0.8 * big, b.at[2] + Math.sin(a) * w * 1.5 * big], [Math.cos(a) * 6 * w * big, 1.5 + up * 2.2, Math.sin(a) * 6 * w * big], (0.9 + Math.random() * 0.9) * big, 1.1 + Math.random() * 0.9, ['#a39a8e', '#cfc6b9', '#847b72'][i % 3], 0.08 + Math.random() * 0.1); } for (let i = 0; i < 10; i++) { const a = Math.random() * 6.3; this.puffs.bit(P.set(...b.at), i % 2 ? '#5b5047' : '#ffb84d', [Math.cos(a), 0, Math.sin(a)], 7 + Math.random() * 6); }
    } else { const ground = b.on === 'ground', n = Math.min(8, 2 + b.power * 0.06); for (let i = 0; i < n; i++) this.puffs.bit(P.set(...b.at), ground ? '#9a8a63' : i % 2 ? '#ffd27a' : '#cfc6b8', [-b.dir[0], 0, -b.dir[2]], 1 + Math.random() * 5); for (let i = 0; i < 4; i++) this.cloud(b.at, [any(6) - b.dir[0] * 2, 1.5 + any(2), any(6) - b.dir[2] * 2], 0.4 + Math.random() * 0.35, 0.5 + Math.random() * 0.4, ground ? '#d8c89c' : '#efe7da'); }
  }
  update(dt: number, sim: Sim, g: Guns, r: Releases, alpha: number, heard: (b: Bang) => void, freed: (at: V3) => void) {
    for (const b of g.news) { heard(b); this.show(b); } g.news.length = 0; for (const at of r.news) { freed(at); for (let i = 0; i < 4; i++) this.puffs.bit(P.set(...at), i % 2 ? '#ffc22e' : '#cfd5d8', [0, 0, 0], 2); } r.news.length = 0;
    this.trail += dt; const puff = this.trail > 0.035; if (puff) this.trail = 0; let n = 0;
    this.jets = this.flames.update(dt, sim, sim.rockets, alpha); for (const f of sim.rockets.news) if (f.kind === 'light' || f.kind === 'apart') for (let i = 0; i < 6; i++) this.cloud(f.at, [any(9), 1 + any(3), any(9)], (0.5 + Math.random() * 0.5) * (0.4 + 0.6 * f.wide), 0.8 + Math.random() * 0.6, i % 2 ? '#fbf6ea' : '#dcd5c8'); sim.rockets.news.length = 0;
    if (puff) for (const u of sim.rockets.leaks.keys()) { const at = sim.rockets.whereIs(u); if (at) this.cloud(at, [any(3), any(2) + 1, any(3)], 0.35 + Math.random() * 0.3, 0.7 + Math.random() * 0.5, '#dff1f7'); }
    if (puff) for (const j of this.jets.slice(0, 8)) if (j.lick?.on === 'ground' && j.level > 0.1) { const a = Math.random() * 6.3, k = 0.4 + 0.6 * j.wide, t = j.lick.at; this.cloud([t[0], t[1] + 0.3, t[2]], [Math.cos(a) * 9 * k, 0.6, Math.sin(a) * 9 * k], (0.5 + Math.random() * 0.5) * k, 1 + Math.random() * 0.8, half() ? '#e9dfc8' : '#d9cdb0'); }
    // The trail is as even for a fast rocket as for a slow one: so many puffs for every stud, and a few each second when it stands still.
    for (const j of this.jets.slice(0, 8)) if (!(j.lick && j.lick.on === 'machine')) { const k = (0.5 + 0.55 * j.wide) * (0.4 + 0.6 * j.level), d = j.dir, was = this.trails.get(j.uid) ?? j.at, way = Math.hypot(j.at[0] - was[0], j.at[1] - was[1], j.at[2] - was[2]), gap = 1.3 * k * Math.max(1, Math.min(8, this.jets.length) / 2); if (!puff && way < gap) { if (!this.trails.has(j.uid)) this.trails.set(j.uid, j.at); continue; } this.trails.set(j.uid, j.at); for (let n = Math.min(5, Math.max(1, Math.round(way / gap))), i = 0; i < n && way < 40; i++) { const t = i / n, q = [0, 1, 2].map(x => j.at[x] + (was[x] - j.at[x]) * t); this.cloud([q[0] + d[0] * 2 * k, q[1] + d[1] * 2 * k, q[2] + d[2] * 2 * k], [d[0] * 9 + any(2), d[1] * 9 + any(2), d[2] * 9 + any(2)], (0.6 + Math.random() * 0.4) * k * (way > gap ? 1.5 : 1), 1.1 + Math.random() * 0.7, Math.random() < 0.5 ? '#fbf6ea' : '#e4ddd0'); } }
    if (!this.jets.length && this.trails.size) this.trails.clear();
    for (const o of [...g.rounds, ...sim.guests.flatMap(q => q.guns.rounds)]) { if (n >= ROUNDS) break;
      const fast = Math.hypot(...o.v), k = -H * (1 - alpha), long = o.power || o.mass > 0.05 ? 1.1 : 1.6; P.set(o.p[0] + o.v[0] * k, o.p[1] + o.v[1] * k, o.p[2] + o.v[2] * k); Q.setFromUnitVectors(X, D.set(o.v[0] / fast, o.v[1] / fast, o.v[2] / fast));
      this.streaks.setMatrixAt(n, M.compose(P, Q, S.set(long, o.r * 1.1, o.r * 1.1))); this.streaks.setColorAt(n++, C.set(o.power ? '#ff9a4a' : '#ffe9a0'));
    }
    if (n || this.streaks.count) { this.streaks.count = n; this.streaks.visible = n > 0; this.streaks.instanceMatrix.needsUpdate = this.streaks.instanceColor!.needsUpdate = true; } n = 0;
    for (const s of [...g.shells, ...sim.guests.flatMap(q => q.guns.shells)]) { if (n >= MOST) break;
      const t = s.body.translation(), v = s.body.linvel(), fast = Math.hypot(v.x, v.y, v.z), k = -H * (1 - alpha); P.set(t.x + v.x * k, t.y + v.y * k, t.z + v.z * k); if (fast > 3) Q.setFromUnitVectors(X, D.set(v.x / fast, v.y / fast, v.z / fast)); else { const q = s.body.rotation(); Q.set(q.x, q.y, q.z, q.w); }
      this.shells.setMatrixAt(n, M.compose(P, Q, S.setScalar((s.r ?? SHELL_R) * 0.95))); this.shells.setColorAt(n++, C.set(s.blast ? '#d9483b' : '#59636b')); if (puff && s.hit < 0 && n > g.shells.length - 4) this.smoke([P.x, P.y, P.z], 0.1, '#f1ebe1', 0.55, 0.35, 0.15, 0.3);
    }
    if (n || this.shells.count) { this.shells.count = n; this.shells.visible = n > 0; this.shells.instanceMatrix.needsUpdate = this.shells.instanceColor!.needsUpdate = true; }
    n = 0; for (const b of this.balls) {
      if (b.delay > 0) { b.delay -= dt; continue; } b.age += dt; const t = b.age / b.span; if (t >= 1) continue; const grow = t < 0.35 ? 0.35 + 0.65 * Math.sin((t / 0.35) * 1.57) : 1 - ((t - 0.35) / 0.65) ** 2, h = Math.min(HOT.length - 1.001, t * (HOT.length - 1)), i = Math.floor(h);
      this.fire.setMatrixAt(n, M.compose(P.copy(b.at).setY(b.at.y + t * b.size * 0.5), Q.setFromAxisAngle(X, b.turn), S.setScalar(b.size * Math.max(0.01, grow)))); this.fire.setColorAt(n++, C.copy(HOT[i]).lerp(HOT[i + 1], h - i));
    }
    let c = 0; for (const s of this.sky) {
      s.age += dt; const t = s.age / s.span; if (t <= 0 || t >= 1) continue; s.at.addScaledVector(s.v, dt); s.v.multiplyScalar(Math.exp(-dt * 3.2)); s.v.y += dt * 1.6; const wide = t < 0.3 ? 0.35 + 0.65 * Math.sin((t / 0.3) * 1.57) : Math.sqrt(1 - ((t - 0.3) / 0.7) ** 2);
      this.clouds.setMatrixAt(c, M.compose(s.at, Q.identity(), S.setScalar(s.size * Math.max(0.01, wide)))); this.clouds.setColorAt(c++, s.color);
    }
    this.sky = this.sky.filter(s => s.age < s.span); if (c || this.clouds.count) { this.clouds.count = c; this.clouds.visible = c > 0; this.clouds.instanceMatrix.needsUpdate = this.clouds.instanceColor!.needsUpdate = true; }
    this.balls = this.balls.filter(b => b.age < b.span); if (n || this.fire.count) { this.fire.count = n; this.fire.visible = n > 0; this.fire.instanceMatrix.needsUpdate = this.fire.instanceColor!.needsUpdate = true; }
  }
  shift(x: number, z: number) { for (const b of [...this.balls, ...this.sky]) { b.at.x += x; b.at.z += z; } }
  clear() { this.jets = []; this.streaks.count = 0; this.streaks.visible = false; this.balls = []; this.sky = []; this.clouds.count = 0; this.clouds.visible = false; this.shells.count = this.fire.count = 0; this.shells.visible = this.fire.visible = false; }
}
