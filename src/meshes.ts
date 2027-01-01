import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { V3 } from './math.ts';
import { ROTS, apply, axisOf, clamp, dot, signOf, sub } from './math.ts';
import type { PartSpec, Part } from './build.ts';
import { bladesOf, cells, defOf, dirOf, meshes } from './build.ts';
import { pitchOf } from './air.ts';
import { bodyView } from './bodyview.ts';
import { gearView, onTeeth } from './gearview.ts';
import { gunView } from './gunview.ts';
import { rocketPart } from './rocketview.ts';
import type { WorkParts } from './workview.ts';
import { workView } from './workview.ts';
import { electricView } from './electricview.ts';
import { PALETTE, shaftAt } from './parts.ts';
import { filled } from './inbox.ts';
import type { ChainView } from './chainview.ts';
import { sameWay } from './angled.ts';
import { BEVEL_COLOR, WORM_COLOR, bevelGeo as openBevelGeo, wormGeo } from './angledview.ts';
import { SPROCKET_COLOR, chainIcon, chainTurn, sprocketGeo } from './chainview.ts';
import { ShockView } from './shockview.ts';
import { trackIcon } from './trackview.ts';
import type { TrackView } from './trackview.ts';
import { DriveshaftView, LinkView } from './linkview.ts';
import type { Doing } from './freewheel.ts';
import { wheelGeo, wheelLook } from './wheelmesh.ts';
import type { BendView } from './ujointview.ts';

type Geo = THREE.BufferGeometry;
export interface Spinner { obj: THREE.Object3D; shaft: number; sign: number; phase: number }
export interface Bobber { obj: THREE.Object3D; shaft: number; phase: number; amp: number; base: number }
export interface View { group: THREE.Group; head?: THREE.Group; spinners: Spinner[]; bobbers: Bobber[]; duck?: THREE.Object3D; smoke?: V3; flap?: THREE.Object3D; glow?: THREE.MeshStandardMaterial; /** moving bits of winches and grabbers */ work?: WorkParts; chain?: ChainView; track?: TrackView; shock?: ShockView; link?: LinkView; shaft?: DriveshaftView; bend?: BendView; clutch?: { halves: THREE.Object3D[]; /** how far each half stands off while open */ gaps: number[]; light: THREE.MeshStandardMaterial }; /** a freewheel: pawls that fold in while it runs free, and lights that say what it does */ oneway?: { pawls: THREE.Object3D[]; light: THREE.MeshStandardMaterial } }

const mats = new Map<string, THREE.Material>();
const mat = (color: string, rough = 0.32, metal = 0, extra: THREE.MeshStandardMaterialParameters = {}) => {
  const k = `${color}|${rough}|${metal}|${JSON.stringify(extra)}`;
  let m = mats.get(k);
  if (!m) mats.set(k, m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra }));
  return m;
};
const DARK = () => mat('#3b4148'), GREY = () => mat('#9ba5aa', 0.45), RUBBER = () => mat('#2b2e33', 0.92), YELLOW = () => mat('#ffc22e'), CREAM = () => mat('#f4efe3'),
  STEEL = () => mat('#b9c0c4', 0.3, 0.75), BRASS = () => mat('#d9a441', 0.3, 0.7), ORANGE = () => mat('#e8863a');
export const LENS = mat('#fff3cf', 0.3, 0, { emissive: '#ffc766', emissiveIntensity: 0.7 }) as THREE.MeshStandardMaterial;

const geos = new Map<string, Geo>();
const geo = (k: string, make: () => Geo) => { let g = geos.get(k); if (!g) geos.set(k, g = make()); return g; };
const join = (...g: Geo[]) => mergeGeometries(g.map(x => { const y = x.index ? x.toNonIndexed() : x; for (const a of Object.keys(y.attributes)) if (!['position', 'normal', 'uv'].includes(a)) y.deleteAttribute(a); return y; }))!;
const box = (x: number, y: number, z: number, at: V3 = [0, 0, 0]) => new THREE.BoxGeometry(x, y, z).translate(...at);
const rbox = (x: number, y: number, z: number, at: V3 = [0, 0, 0], r = 0.08) => new RoundedBoxGeometry(x, y, z, 2, r).translate(...at);
/** Cylinder along local X. */
const rod = (r: number, l: number, at: V3 = [0, 0, 0], seg = 20, r2 = r) => new THREE.CylinderGeometry(r2, r, l, seg).rotateZ(-Math.PI / 2).translate(...at);
const post = (r: number, l: number, at: V3 = [0, 0, 0], seg = 14, r2 = r) => new THREE.CylinderGeometry(r2, r, l, seg).translate(...at);
const ringX = (r: number, t: number, at: V3 = [0, 0, 0]) => new THREE.TorusGeometry(r, t, 8, 22).rotateY(Math.PI / 2).translate(...at);
const hole = (x: number, y: number, r: number) => new THREE.Path().absarc(x, y, r, 0, Math.PI * 2, true);
const extrude = (s: THREE.Shape, depth: number, bevel = 0.03, seg = 10) =>
  new THREE.ExtrudeGeometry(s, { depth: depth - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: seg }).translate(0, 0, -depth / 2 + bevel);

function beamGeo(n: number) {
  return geo(`beam${n}`, () => {
    const s = new THREE.Shape(), r = 0.43;
    s.moveTo(0, -r); s.lineTo(n - 1, -r); s.absarc(n - 1, 0, r, -Math.PI / 2, Math.PI / 2, false); s.lineTo(0, r); s.absarc(0, 0, r, Math.PI / 2, Math.PI * 1.5, false);
    for (let i = 0; i < n; i++) s.holes.push(hole(i, 0, 0.29));
    return extrude(s, 0.94, 0.04, 8);
  });
}
const crossAxle = (l: number, at = 0) => join(box(l, 0.36, 0.12, [at, 0, 0]), box(l, 0.12, 0.36, [at, 0, 0]));

function gearGeo(teeth: number) {
  return geo(`gear${teeth}`, () => {
    const r = teeth / 16, out = r + 0.095, root = r - 0.13, s = new THREE.Shape(), p = (Math.PI * 2) / teeth;
    for (let i = 0; i < teeth; i++) for (const [a, d] of [[-0.29, root], [-0.12, out], [0.12, out], [0.29, root]]) {
      const t = (i + a) * p, x = Math.cos(t) * d, y = Math.sin(t) * d;
      if (i === 0 && a === -0.29) s.moveTo(x, y); else s.lineTo(x, y);
    }
    s.closePath();
    s.holes.push(hole(0, 0, 0.17));
    const ring = r > 2.7 ? [[10, 2.15, 0.42], [6, 1.05, 0.38]] : r > 2 ? [[8, 1.65, 0.36], [6, 0.8, 0.3]] : r > 1.7 ? [[6, 1.12, 0.42]] : r > 1.2 ? [[6, 0.85, 0.27]] : r > 0.9 ? [[4, 0.52, 0.16]] : [];
    for (const [n, d, h] of ring) for (let i = 0; i < n; i++) s.holes.push(hole(Math.cos((i / n) * 6.2832) * d, Math.sin((i / n) * 6.2832) * d, h));
    return join(extrude(s, 0.5, 0.025, 10), new THREE.TorusGeometry(0.24, 0.07, 6, 18).translate(0, 0, 0.27), new THREE.TorusGeometry(0.24, 0.07, 6, 18).translate(0, 0, -0.27)).rotateY(Math.PI / 2);
  });
}
const GEAR_COLOR: Record<number, string> = { 8: '#5a6269', 16: '#d98f4e', 24: '#e3cf9f', 32: '#c98a7d', 40: '#8fb3a8', 48: '#a9a5c9' };

const frameGeo = (n: number) => geo(`frame${n}`, () => {
  const g: Geo[] = [], h = 0.41, t = 0.13, mid = (n - 1) / 2, L = n - 0.05;
  for (const a of [-h, h]) for (const b of [-h, h]) {
    g.push(rbox(L, t, t, [mid, a, b], 0.03));
    for (const x of [-0.41, n - 0.59]) { g.push(box(t, 0.8, t, [x, 0, b])); g.push(box(t, t, 0.8, [x, a, 0])); }
  }
  return join(...g);
});
const bevelGeo = () => geo('bevel', () => { // small bevel gear facing the centre from +X
  const g: Geo[] = [rod(0.34, 0.14, [0.2, 0, 0], 18, 0.2 + 0.14)];
  for (let i = 0; i < 12; i++) g.push(box(0.17, 0.09, 0.06, [0.17, 0.33, 0]).rotateX((i / 12) * Math.PI * 2));
  return join(...g);
});
const portGeo = () => geo('port', () => join(ringX(0.24, 0.05, [0.47, 0, 0]), crossAxle(0.2, 0.41)));

/** Direction of each local axis, as a rotation that carries local X onto it. */
function aim(o: THREE.Object3D, d: V3) { o.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), new THREE.Vector3(...d)); return o; }

/** `holes` is the way the holes of a beam point, and for a box what an axle fills inside it: see `holeAxis`. */
export function makeView(p: PartSpec, holes = 'z'): View {
  const def = defOf(p), R = ROTS[p.rot], g = new THREE.Group(), v: View = { group: g, spinners: [], bobbers: [] };
  const m4 = new THREE.Matrix4().makeBasis(new THREE.Vector3(...R[0]), new THREE.Vector3(...R[1]), new THREE.Vector3(...R[2]));
  const place = (o: THREE.Object3D) => { o.quaternion.setFromRotationMatrix(m4); o.position.set(p.pos[0], p.pos[1] + 0.5, p.pos[2]); return o; };
  place(g);
  const mesh = (q: Geo, m: THREE.Material, to: THREE.Object3D = g) => { const o = new THREE.Mesh(q, m); o.castShadow = o.receiveShadow = true; to.add(o); return o; };
  const spin = (shaft: number, d: V3 = [1, 0, 0], at: V3 = [0, 0, 0]) => {
    const holder = aim(new THREE.Group(), d), obj = new THREE.Group();
    holder.position.set(...at); holder.add(obj); g.add(holder);
    v.spinners.push({ obj, shaft, sign: signOf(apply(R, d)), phase: 0 });
    return obj;
  };
  const fill = new Set(holes.split(' ')); // where an axle goes through an opening there is no stub, only the ring
  const ports = () => def.shafts.forEach((s, i) => s.ports.forEach((d, j) => mesh(fill.has(`port${i}.${j}`) ? geo('portring', () => ringX(0.27, 0.05, [0.47, 0, 0])) : portGeo(), DARK(), spin(shaftAt(def, i), d, s.cell))));
  /** The little bevel on a shaft inside a box. An axle that crosses there pushes it out a bit. */
  const bevelAt = (shaft: number, d: V3) => spin(shaft, d, fill.has(`mid${shaft ? 0 : 1}`) ? [d[0] * 0.09, d[1] * 0.09, d[2] * 0.09] : [0, 0, 0]);
  /** Marks on a differential: arrows and rings, yellow where the drive goes in and orange where it comes out. */
  const ways = () => {
    const arrow = (at: number, d: number) => { const s = new THREE.Shape(); s.moveTo(at + d * 0.13, 0); s.lineTo(at - d * 0.07, 0.17); s.lineTo(at - d * 0.07, -0.17); return extrude(s, 0.05, 0.01).rotateX(-Math.PI / 2); };
    const four = (k: string, d: number) => geo(k, () => join(...[0, 1].flatMap(e => [...[0, 1].map(u => arrow(0.38, d).translate(0, 0.465, 0).rotateX(u * Math.PI)), ringX(0.35, 0.055, [0.46, 0, 0])].map(q => q.rotateY(e * Math.PI)))));
    mesh(four('waysin', -1), YELLOW()); mesh(four('waysout', 1), ORANGE()).rotation.y = Math.PI / 2;
  };
  /** The arrow on a gearbox, from where the drive goes in to where it comes out. */
  const way = (from: number, to: number, w: number, y = 0.49, z = 0) => mesh(geo(`way${def.id}`, () => { const s = new THREE.Shape(), n = to - w * 1.83, t = w * 0.4; s.moveTo(to, 0); s.lineTo(n, w); s.lineTo(n, t); s.lineTo(from, t); s.lineTo(from, -t); s.lineTo(n, -t); s.lineTo(n, -w); return extrude(s, 0.06, 0.01).rotateX(-Math.PI / 2).translate(0, y, z); }), YELLOW());
  /** A yellow gear on the shaft going in and an orange one on the shaft coming out. */
  const gearPair = (a: number, x: number, b: number, u: number) => { for (const [i, r, at, m] of [[0, a, x, YELLOW()], [1, b, u, ORANGE()]] as const) mesh(geo(`pair${def.id}${i}`, () => join(rod(r, 0.22, [at, 0, 0], 20), ...Array.from({ length: 10 }, (_, k) => box(0.2, 0.08, 0.07, [at, r, 0]).rotateX((k / 10) * 6.2832)))), m, spin(i)); };
  const bob = (o: THREE.Object3D, phase: number, amp: number) => v.bobbers.push({ obj: o, shaft: 0, phase, amp, base: o.position.y });
  const paint = mat(PALETTE[p.color] ?? PALETTE[0]);

  if (def.cat === 'rocket') { rocketPart(p, paint, { mesh, geo }); return v; }
  if (def.shape) { bodyView(p, paint, geo, mesh); return v; }
  if (electricView(def.id, mesh, geo, spin)) { if (def.shafts.length) ports(); return v; }
  if (gunView(p, paint, mesh, geo, () => { const head = new THREE.Group(); place(head); v.head = head; return head; })) return v;
  if (workView(p, v, mesh, geo, () => { const head = new THREE.Group(); place(head); v.head = head; return head; }, () => spin(0))) { if (def.shafts.length) ports(); return v; }
  if (gearView(p, paint, mesh, geo, () => { const head = new THREE.Group(); place(head); v.head = head; return head; }, spin)) { if (def.helm) ports(); return v; }
  if (def.wheel) { const s = new THREE.Group(), { r, w, tyre } = def.wheel, k = def.cells.length; s.position.x = (k - 1) / 2; spin(0).add(s); for (const [what, m] of wheelLook(tyre, r, w)) mesh(geo(`wheel${what}${tyre}${r}`, () => wheelGeo(what, tyre, r, w)), m === 'rubber' ? RUBBER() : mat(...m), s); mesh(geo(`stub${k}`, () => crossAxle(k, 0)), DARK(), s); }
  switch (def.id) {
    case 'beam': {
      const o = mesh(beamGeo(p.n), paint);
      if (holes === 'y') o.rotation.x = Math.PI / 2;
      if (holes === 'x') o.rotation.y = Math.PI / 2;
      break;
    }
    case 'panel':
      mesh(geo(`panel${p.n}`, () => {
        const L = p.n, g2: Geo[] = [rbox(L - 0.06, 0.3, 2.94, [(L - 1) / 2, -0.34, 0], 0.07)];
        for (let i = 0; i < L; i++) for (const z of [-1, 0, 1]) g2.push(post(0.24, 0.12, [i, -0.14, z]));
        return join(...g2);
      }), paint);
      break;
    case 'wing':
      mesh(geo(`wing${p.n}`, () => { // flat below, curved above, the same both ways round
        const s = new THREE.Shape(); s.moveTo(-1.44, -0.12); s.quadraticCurveTo(-1.52, 0.02, -1.36, 0.07); s.quadraticCurveTo(0, 0.52, 1.36, 0.07); s.quadraticCurveTo(1.52, 0.02, 1.44, -0.12); s.closePath();
        return extrude(s, p.n - 0.06, 0.04, 12).rotateY(-Math.PI / 2).translate((p.n - 1) / 2, 0, 0);
      }), paint);
      mesh(geo(`wingribs${p.n}`, () => join(...Array.from({ length: p.n + 1 }, (_, i) => rbox(0.07, 0.08, 2.5, [clamp(i - 0.5, -0.4, p.n - 0.6), -0.16, 0], 0.03)))), CREAM());
      break;
    case 'flap': {
      mesh(geo(`flaprod${p.n}`, () => join(rod(0.09, p.n - 0.04, [(p.n - 1) / 2, 0, 0], 10), ...[-0.4, p.n - 0.6].map(x => rbox(0.14, 0.34, 0.34, [x, 0, 0], 0.05)))), YELLOW());
      const o = v.flap = new THREE.Group(); g.add(o);
      mesh(geo(`flap${p.n}`, () => rbox(p.n - 0.26, 0.17, 0.94, [(p.n - 1) / 2, 0, 0], 0.07)), paint, o);
      break;
    }
    case 'wedge': {
      mesh(geo('wedge', () => { const s = new THREE.Shape(); s.moveTo(-0.44, -0.44); s.lineTo(0.44, -0.44); s.lineTo(0.44, -0.26); s.lineTo(-0.2, 0.44); s.lineTo(-0.44, 0.44); return extrude(s, 0.94, 0.04); }), paint);
      break;
    }
    case 'seat': {
      mesh(geo('seat', () => join(rbox(0.9, 0.36, 0.9, [0, -0.3, 0]), rbox(0.2, 1, 0.86, [-0.38, 0.2, 0]))), paint);
      const duck = new THREE.Group(); duck.position.set(0.04, -0.1, 0); g.add(duck); v.duck = duck;
      const yel = mat('#ffd75e', 0.7);
      mesh(geo('duckbody', () => join(new THREE.SphereGeometry(0.38, 16, 11).scale(1.05, 0.95, 0.95).translate(0, 0.3, 0), new THREE.SphereGeometry(0.3, 16, 11).translate(0.08, 0.88, 0),
        new THREE.SphereGeometry(0.2, 10, 6).scale(0.9, 0.55, 0.4).rotateZ(0.3).translate(-0.02, 0.34, 0.37), new THREE.SphereGeometry(0.2, 10, 6).scale(0.9, 0.55, 0.4).rotateZ(0.3).translate(-0.02, 0.34, -0.37))), yel, duck);
      mesh(geo('beak', () => new THREE.SphereGeometry(0.15, 14, 8).scale(1.2, 0.42, 0.95).translate(0.4, 0.82, 0)), ORANGE(), duck);
      mesh(geo('eyes', () => join(new THREE.SphereGeometry(0.045, 8, 8).translate(0.31, 0.95, 0.14), new THREE.SphereGeometry(0.045, 8, 8).translate(0.31, 0.95, -0.14))), mat('#22262a', 0.2), duck);
      // flying cap and scarf
      mesh(geo('cap', () => join(new THREE.SphereGeometry(0.325, 18, 6, 0, Math.PI * 2, 0, Math.PI * 0.42).translate(0.05, 0.9, 0), new THREE.TorusGeometry(0.24, 0.07, 6, 18).rotateX(Math.PI / 2).translate(0.05, 0.62, 0), rbox(0.3, 0.1, 0.13, [-0.34, 0.6, 0.06], 0.04))), paint, duck);
      break;
    }
    case 'lamp':
      mesh(geo('lamp', () => join(rbox(0.5, 0.2, 0.5, [-0.1, -0.38, 0]), post(0.09, 0.3, [-0.1, -0.2, 0]), rod(0.3, 0.5, [0, 0.08, 0], 20, 0.38), ringX(0.37, 0.05, [0.25, 0.08, 0]))), DARK());
      mesh(geo('lens', () => new THREE.SphereGeometry(0.34, 18, 10).scale(0.35, 1, 1).translate(0.24, 0.08, 0)), LENS);
      break;
    case 'ballast':
      mesh(geo('ballast', () => join(rbox(0.96, 0.96, 0.96, [0, 0, 0], 0.1), rbox(1, 0.12, 0.5, [0, 0, 0], 0.03), rbox(0.5, 0.12, 1, [0, 0, 0], 0.03))), mat('#4a4550', 0.55, 0.4));
      mesh(geo('ballastring', () => new THREE.TorusGeometry(0.16, 0.05, 8, 16, Math.PI).translate(0, 0.46, 0)), BRASS());
      break;
    case 'balloon': {
      const gore = (odd: number) => geo(`gore${odd}`, () => join(...[0, 1, 2, 3, 4].map(i => new THREE.SphereGeometry(1.55, 6, 22, ((i * 2 + odd) / 10) * Math.PI * 2, Math.PI / 5).scale(1, 1.08, 1).translate(0, 2.6, 0))));
      mesh(gore(0), paint); mesh(gore(1), CREAM());
      mesh(geo('ropes', () => join(rbox(0.6, 0.3, 0.6, [0, -0.33, 0]), post(0.3, 0.2, [0, 0.95, 0]), ...[0, 1, 2, 3].map(i => post(0.025, 1.2, [0, 0.4, 0.24], 5).rotateY((i * Math.PI) / 2 + 0.78)))), mat('#a87c50', 0.8));
      break;
    }
    case 'emotor':
      mesh(geo('emotor', () => join(rod(0.45, 1.5, [0.5, 0, 0], 26), ...[0, 1, 2, 3, 4, 5, 6, 7].map(i => box(1.2, 0.07, 0.07, [0.5, 0.46, 0]).rotateX((i / 8) * Math.PI * 2)))), CREAM());
      mesh(geo('ecaps', () => join(rbox(0.3, 0.92, 0.92, [-0.32, 0, 0]), rbox(0.3, 0.92, 0.92, [1.32, 0, 0]))), ORANGE());
      ports(); break;
    case 'bigmotor':
      mesh(geo('bigmotor', () => join(...[0, 1].flatMap(y => [rod(0.44, 2.3, [1, y, 0], 26), ...[0, 1, 2, 3, 4, 5, 6, 7].map(i => box(2, 0.07, 0.07, [1, 0.46, 0]).rotateX((i / 8) * Math.PI * 2).translate(0, y, 0))]))), CREAM());
      mesh(geo('bigcaps', () => join(...[-0.3, 2.3].map(x => rbox(0.34, 1.92, 0.94, [x, 0.5, 0], 0.1)))), ORANGE());
      mesh(geo('bigbox', () => join(rbox(1, 0.34, 0.6, [1, 1.52, 0], 0.06), ...[-0.18, 0, 0.18].map(z => rod(0.05, 1.5, [1.6, 1.5, z], 10)))), DARK());
      ports(); break;
    case 'single': {
      mesh(geo('onecase', () => join(rod(0.45, 0.8, [0, 0, 0], 26), rbox(0.7, 0.3, 0.9, [0, -0.32, 0], 0.06))), DARK());
      mesh(geo('onefins', () => join(...[0, 1, 2, 3].map(i => post(0.38 - i * 0.02, 0.09, [0, 0.55 + i * 0.16, 0], 22)), post(0.26, 0.7, [0, 0.8, 0]))), GREY());
      mesh(geo('onetank', () => rbox(0.5, 0.36, 0.3, [0, 0.7, -0.36], 0.1)), mat('#4f9d69')); mesh(geo('onepipe', () => join(rod(0.07, 0.5, [-0.15, 0.95, 0.34]), rbox(0.44, 0.24, 0.2, [-0.3, 0.7, 0.38], 0.06))), STEEL());
      const o = mesh(geo('onecap', () => post(0.1, 0.24)), YELLOW()); o.position.set(0, 1.26, 0); bob(o, 0, 0.09); v.smoke = [-0.55, 0.7, 0.38]; ports(); break;
    }
    case 'four': {
      mesh(geo('fourcase', () => join(rbox(3.94, 0.92, 0.92, [1.5, 0, 0], 0.1), rbox(3.7, 0.5, 0.7, [1.5, 0.62, 0], 0.05))), DARK());
      mesh(geo('fourcover', () => join(rbox(3.6, 0.36, 0.6, [1.5, 1.08, 0], 0.1), ...[0, 1, 2, 3].map(x => rod(0.09, 0.3, [x, 1.28, 0], 12)))), mat('#3d7ea6'));
      mesh(geo('fourpipes', () => join(...[0, 1, 2, 3].map(x => post(0.08, 0.6, [x, 0.55, 0.42])), rod(0.1, 3.9, [1.3, 0.26, 0.45], 14))), STEEL());
      mesh(geo('fourfan', () => join(...[0, 1, 2, 3].map(i => box(0.06, 0.8, 0.16, [0, 0, 0]).rotateX((i * Math.PI) / 4).translate(3.42, 0.62, 0)))), YELLOW());
      for (const x of [0, 1, 2, 3]) { const o = mesh(geo('fourpush', () => post(0.08, 0.26)), BRASS()); o.position.set(x, 1.36, 0); bob(o, x === 0 || x === 3 ? 0 : Math.PI, 0.06); }
      v.smoke = [-0.75, 0.26, 0.45]; ports(); break;
    }
    case 'v12': {
      const both = (f: (s: number) => Geo) => join(f(1), f(-1));
      mesh(geo('xcase', () => join(rbox(4.94, 0.92, 1.6, [2, 0, 0], 0.12), rbox(4.8, 0.4, 2.8, [2, -0.24, 0], 0.1))), DARK());
      mesh(geo('xbank', () => both(s => rbox(4.5, 0.75, 0.74, [2, 0.62, 0], 0.08).rotateX(s * 0.62))), GREY());
      mesh(geo('xcover', () => both(s => join(rbox(4.4, 0.22, 0.6, [2, 1.08, 0], 0.08), ...[0, 1, 2, 3, 4, 5].map(i => rod(0.1, 0.3, [0.1 + i * 0.76, 1.2, 0], 12))).rotateX(s * 0.62))), mat('#f2b632'));
      mesh(geo('xpipes', () => both(s => join(rod(0.15, 4.4, [1.8, 0.12, s * 1.28], 16), ...[0, 1, 2, 3, 4, 5].map(i => rod(0.08, 0.5).rotateY(Math.PI / 2).rotateX(s * 0.5).translate(0.1 + i * 0.76, 0.34, s * 1.05))))), STEEL());
      mesh(geo('xturbo', () => both(s => join(new THREE.TorusGeometry(0.3, 0.17, 12, 26).rotateY(Math.PI / 2).translate(4.1, 0.75, s * 1.05), rod(0.2, 0.5, [4.2, 0.75, s * 1.05], 20, 0.3)))), BRASS());
      mesh(geo('xintake', () => join(rbox(3.6, 0.3, 0.5, [1.9, 1.24, 0], 0.12), ...[0.4, 1.4, 2.4, 3.4].map(x => rbox(0.5, 0.1, 0.56, [x, 1.42, 0], 0.03)))), mat('#d9483b'));
      for (let i = 0; i < 3; i++) { const o = mesh(geo('xflap', () => post(0.14, 0.3, [0, 0, 0], 14, 0.2)), STEEL()); o.position.set(0.9 + i, 1.5, 0); bob(o, (i * Math.PI) / 1.5, 0.05); }
      v.smoke = [-0.6, 0.12, 1.28]; ports(); break;
    }
    case 'petrol': {
      mesh(geo('pcase', () => rbox(1.94, 0.92, 0.92, [0.5, 0, 0], 0.1)), DARK());
      mesh(geo('pfins', () => join(...[0, 1].flatMap(x => [0, 1, 2, 3].map(i => post(0.4 - i * 0.01, 0.09, [x, 0.55 + i * 0.16, 0], 22))), ...[0, 1].map(x => post(0.31, 0.7, [x, 0.8, 0])))), GREY());
      mesh(geo('phead', () => rbox(1.7, 0.2, 0.66, [0.5, 1.22, 0], 0.06)), mat('#d9483b'));
      mesh(geo('ppipe', () => join(...[0, 1].map(x => rod(0.07, 0.5, [x, 1, 0.38]).rotateY(0)), rod(0.09, 1.9, [0.4, 0.62, 0.42]))), STEEL());
      for (const x of [0, 1]) { const o = mesh(geo('ppush', () => post(0.1, 0.3)), STEEL()); o.position.set(x, 1.36, 0); bob(o, x * Math.PI, 0.07); }
      v.smoke = [-0.55, 0.62, 0.42]; ports(); break;
    }
    case 'v8': {
      mesh(geo('vcase', () => join(rbox(2.94, 0.92, 1.5, [1, 0, 0], 0.12), rbox(2.8, 0.4, 2.7, [1, -0.24, 0], 0.1))), DARK());
      const bank = (s: number) => join(rbox(2.7, 0.75, 0.7, [1, 0.62, 0], 0.08).rotateX(s * 0.62).translate(0, 0.02, 0));
      mesh(geo('vbank', () => join(bank(1), bank(-1))), GREY());
      const cover = (s: number) => rbox(2.6, 0.2, 0.56, [1, 1.06, 0], 0.07).rotateX(s * 0.62).translate(0, 0.02, 0);
      mesh(geo('vcover', () => join(cover(1), cover(-1))), mat('#d9483b'));
      mesh(geo('vpipes', () => join(...[1, -1].map(s => rod(0.13, 3, [0.9, 0.2, s * 1.2])), ...[0, 1, 2, 3].flatMap(i => [1, -1].map(s => rod(0.08, 0.6, [0, 0, 0]).rotateY(Math.PI / 2).rotateX(s * 0.5).translate(0.1 + i * 0.6, 0.38, s * 1))))), STEEL());
      for (let i = 0; i < 4; i++) { const o = mesh(geo('vstack', () => post(0.15, 0.5, [0, 0, 0], 14, 0.2)), BRASS()); o.position.set(0.1 + i * 0.6, 1.2, 0); bob(o, (i * Math.PI) / 2, 0.06); }
      v.smoke = [-0.7, 0.2, 1.2]; ports(); break;
    }
    case 'steam': {
      mesh(geo('sbase', () => join(rbox(3.94, 0.5, 0.92, [1.5, -0.2, 0], 0.07), ...[0, 1.5, 3].map(x => box(0.3, 0.5, 0.5, [x, 0.25, 0])))), DARK());
      mesh(geo('sboiler', () => join(rod(0.47, 3.3, [1.6, 0.92, 0], 26), new THREE.SphereGeometry(0.47, 22, 12).scale(0.5, 1, 1).translate(3.25, 0.92, 0))), mat('#2f6b5e', 0.35, 0.15));
      mesh(geo('sbrass', () => join(...[0.2, 1.2, 2.2, 3.1].map(x => ringX(0.47, 0.045, [x, 0.92, 0])), new THREE.SphereGeometry(0.24, 16, 10).translate(1.7, 1.42, 0), post(0.05, 0.4, [1.7, 1.65, 0]))), BRASS());
      mesh(geo('sstack', () => join(post(0.17, 1.2, [2.8, 1.8, 0], 18), post(0.17, 0.3, [2.8, 2.5, 0], 18, 0.32), rbox(0.5, 0.92, 0.92, [-0.2, 0.92, 0]))), mat('#33383d', 0.6, 0.3));
      const wheel = spin(0, [1, 0, 0], [-0.53, 0, 0]);
      mesh(geo('sfly', () => { const s = new THREE.Shape(); s.absarc(0, 0, 0.62, 0, 6.2832, false); for (let i = 0; i < 5; i++) s.holes.push(hole(Math.cos(i * 1.2566) * 0.36, Math.sin(i * 1.2566) * 0.36, 0.14)); return extrude(s, 0.1, 0.02).rotateY(Math.PI / 2); }), mat('#d9483b'), wheel);
      const o = mesh(geo('srod', () => post(0.06, 0.5)), STEEL()); o.position.set(0.8, 1.6, 0); bob(o, 0, 0.12);
      v.smoke = [2.8, 2.7, 0]; ports(); break;
    }
    case 'axle': mesh(geo(`axle${p.n}`, () => crossAxle(p.n - 0.02, (p.n - 1) / 2)), DARK(), spin(0)); break;
    case 'gear8': case 'gear16': case 'gear24': case 'gear32': case 'gear40': case 'gear48':
      mesh(gearGeo(def.gear!.teeth), mat(GEAR_COLOR[def.gear!.teeth]), spin(0)); break;
    case 'bevel16': case 'bevel32': case 'bevel48':
      mesh(geo(def.id, () => openBevelGeo(def.gear!.teeth)), mat(BEVEL_COLOR[def.gear!.teeth]), spin(0)); break;
    case 'screw': mesh(geo('screw', wormGeo), mat(WORM_COLOR), spin(0)); break;
    case 'sprocket8': case 'sprocket16': case 'sprocket24': case 'sprocket40':
      mesh(sprocketGeo(def.sprocket!.teeth), mat(SPROCKET_COLOR[def.sprocket!.teeth]), spin(0)); break;
    case 'chain': chainIcon(g, t => mesh(gearGeo(t), mat(GEAR_COLOR[t]))); break; // on the bench, chains are fitted to their ends instead
    case 'track': trackIcon(g, () => { const o = new THREE.Group(); mesh(geo('wheeltyreall1', () => wheelGeo('tyre', 'all', 1, 0.8)), RUBBER(), o); mesh(geo('wheelrimall1', () => wheelGeo('rim', 'all', 1, 0.8)), CREAM(), o); return o; }); break; // on the bench it is laid round its wheels instead
    case 'prop': {
      const s = spin(0), broad = (p.tune ?? 0) >> 1 === 3 ? 0.58 : 0.34, tilt = bladesOf(p) * 0.45 * Math.sqrt(pitchOf(p));
      mesh(geo(`blades${tilt}`, () => join(...[0, 1, 2].map(i => rbox(0.07, 1.25, broad, [0, 0.8, 0], 0.03).rotateY(tilt).rotateX((i / 3) * Math.PI * 2)))), mat('#d9483b'), s);
      mesh(geo('spinner', () => join(rod(0.22, 0.4, [0, 0, 0], 18), new THREE.SphereGeometry(0.22, 16, 10).translate(0.2, 0, 0), crossAxle(1, 0))), CREAM(), s); break;
    }
    case 'propR': {
      const s = spin(0), broad = (p.tune ?? 0) >> 1 === 3 ? 0.36 : 0.24, tilt = bladesOf(p) * 0.45 * Math.sqrt(pitchOf(p));
      mesh(geo(`raceblades${tilt}`, () => join(...[0, 1, 2].map(i => rbox(0.05, 0.8, broad, [0, 0.52, 0], 0.02).rotateY(tilt).rotateX((i / 3) * Math.PI * 2)))), mat('#e8863a'), s);
      mesh(geo('racehub', () => join(rod(0.15, 0.24, [0, 0, 0], 18), rod(0.1, 0.12, [0.16, 0, 0], 6))), DARK(), s); break;
    }
    case 'propL': {
      const s = spin(0), broad = (p.tune ?? 0) >> 1 === 3 ? 0.82 : 0.5, tilt = bladesOf(p) * 0.45 * Math.sqrt(pitchOf(p)), three = (k: string, make: () => Geo) => geo(k, () => join(...[0, 1, 2].map(i => make().rotateX((i / 3) * Math.PI * 2))));
      mesh(three(`bigblades${tilt}`, () => join(rbox(0.09, 1.7, broad, [0, 1.15, 0], 0.04).rotateY(tilt), post(0.12, 0.6, [0, 0.3, 0]))), DARK(), s);
      mesh(three(`bigtips${tilt}`, () => rbox(0.09, 0.42, broad, [0, 2.21, 0], 0.04).rotateY(tilt)), YELLOW(), s);
      mesh(geo('bigspinner', () => join(rod(0.42, 0.7, [0, 0, 0], 24), new THREE.SphereGeometry(0.42, 22, 14).scale(1.3, 1, 1).translate(0.3, 0, 0), new THREE.SphereGeometry(0.42, 22, 14).scale(0.5, 1, 1).translate(-0.33, 0, 0))), mat('#d9483b'), s); break;
    }
    case 'corner':
      mesh(frameGeo(1), GREY()); mesh(bevelGeo(), YELLOW(), bevelAt(0, [1, 0, 0])); mesh(bevelGeo(), ORANGE(), bevelAt(1, [0, 0, 1])); ports(); break;
    case 'tee': { // orange like its two outputs, with a bar that shows they are one shaft
      mesh(frameGeo(1), ORANGE()); mesh(bevelGeo(), YELLOW(), bevelAt(0, [1, 0, 0])); for (const s of [1, -1]) mesh(bevelGeo(), CREAM(), bevelAt(1, [0, 0, s]));
      if (!fill.has('mid0') && !fill.has('mid1')) mesh(geo('teebar', () => rod(0.12, 0.9)), CREAM(), spin(1, [0, 0, 1])); ports(); break; // an axle takes the place of that bar
    }
    case 'heavytee': { // cast iron like the Heavy gearbox, with a flange that turns at every opening and the ways the drive takes on its lid
      mesh(geo('bigteecase', () => join(rbox(2.6, 1.84, 2.6, [0, 0.5, 0], 0.16), ...[-1, 1].flatMap(a => [-1, 1].map(b => post(0.3, 1.94, [a * 1.16, 0.5, b * 1.16], 16))), rod(0.49, 2.84, [0, 0, 0], 28), rod(0.49, 2.84, [0, 0, 0], 28).rotateY(Math.PI / 2))), mat('#4d5a63', 0.55, 0.25));
      mesh(geo('bigteebolts', () => join(...[-1, 1].flatMap(a => [-1, 1].map(b => post(0.13, 0.12, [a * 1.16, 1.5, b * 1.16], 6))))), STEEL());
      const collar = (k: string) => geo(k, () => join(new THREE.TorusGeometry(0.37, 0.1, 10, 30).rotateY(Math.PI / 2).translate(1.4, 0, 0), ...Array.from({ length: 6 }, (_, i) => rod(0.06, 0.1, [1.48, 0.37, 0], 6).rotateX((i / 6) * Math.PI * 2))));
      for (const s of [1, -1]) { mesh(collar('bigteeflange'), YELLOW(), spin(0, [s, 0, 0])); mesh(collar('bigteeflange'), ORANGE(), spin(1, [0, 0, s])); }
      mesh(geo('bigteein', () => rbox(2.1, 0.07, 0.34, [0, 1.44, 0], 0.03)), YELLOW());
      mesh(geo('bigteeout', () => { const s = new THREE.Shape(); for (const [i, [x, y]] of [[1.1, 0], [0.7, 0.4], [0.7, 0.16], [-0.7, 0.16], [-0.7, 0.4], [-1.1, 0], [-0.7, -0.4], [-0.7, -0.16], [0.7, -0.16], [0.7, -0.4]].entries()) if (i) s.lineTo(x, y); else s.moveTo(x, y); return extrude(s, 0.1, 0.01).rotateX(-Math.PI / 2).rotateY(Math.PI / 2).translate(0, 1.46, 0); }), ORANGE());
      ports(); break;
    }
    case 'diff': {
      mesh(frameGeo(1), mat('#3d7ea6')); mesh(bevelGeo(), YELLOW(), bevelAt(0, [1, 0, 0]));
      mesh(geo('bevelS', () => bevelGeo().clone().scale(0.75, 0.75, 0.75)), ORANGE(), bevelAt(1, [0, 0, 1])); mesh(geo('bevelS', () => bevelGeo()), ORANGE(), bevelAt(2, [0, 0, -1]));
      ways(); ports(); break;
    }
    case 'lockdiff': { // dark, with a red collar on one output that slides in and grips when it locks
      mesh(frameGeo(1), DARK()); mesh(bevelGeo(), YELLOW(), bevelAt(0, [1, 0, 0])); mesh(geo('bevelS', () => bevelGeo().clone().scale(0.75, 0.75, 0.75)), ORANGE(), bevelAt(1, [0, 0, 1]));
      const out = bevelAt(2, [0, 0, -1]), dog = new THREE.Group(); mesh(geo('bevelS', () => bevelGeo()), ORANGE(), out); out.add(dog);
      mesh(geo('lockdog', () => join(rod(0.31, 0.12, [0.33, 0, 0], 24), ...[0, 1, 2, 3, 4, 5].map(i => box(0.16, 0.1, 0.12, [0.23, 0.27, 0]).rotateX((i * Math.PI) / 3)))), mat('#d9483b'), dog);
      const light = new THREE.MeshStandardMaterial({ color: '#8d979c', roughness: 0.4 }); // its own, as it shows whether this one is locked
      mesh(geo('locklight', () => join(...[-0.41, 0.41].flatMap(a => [-0.41, 0.41].map(c => rbox(0.17, 0.98, 0.17, [a, 0, c], 0.03))))), light);
      v.clutch = { halves: [dog], gaps: [0.16], light }; ways(); ports(); showClutch(v, !!p.tune, 1); break;
    }
    case 'worm': {
      mesh(frameGeo(1), mat('#8c6bb1'));
      mesh(geo('worm', () => join(rod(0.13, 0.84), ...Array.from({ length: 6 }, (_, i) => ringX(0.17, 0.045, [-0.3 + i * 0.12, 0, 0]).rotateZ(0)))).clone().translate(0, 0.2, 0), STEEL(), g);
      const s = spin(1, [0, 0, 1]);
      mesh(geo('wormwheel', () => join(rod(0.2, 0.3, [0, 0, 0], 16), ...Array.from({ length: 10 }, (_, i) => box(0.28, 0.1, 0.06, [0, 0.21, 0]).rotateX((i / 10) * 6.2832)))), BRASS(), s); ports(); break;
    }
    case 'twospeed': { // one stud, two pairs of little gears in the open
      mesh(frameGeo(1), CREAM()); gearPair(0.19, -0.12, 0.33, 0.14); way(-0.3, 0.42, 0.22); ports(); break;
    }
    case 'gearbox': {
      mesh(frameGeo(2), mat('#4f9d69')); gearPair(0.2, 0.1, 0.32, 0.85);
      way(-0.3, 1.3, 0.3); ports(); break;
    }
    case 'sixspeed': { // racing red, with six gears in a row above the shaft and a lever on top
      mesh(frameGeo(2), mat('#d9483b')); gearPair(0.2, 0.1, 0.32, 0.85);
      mesh(geo('sixcase', () => join(rbox(1.92, 0.16, 0.92, [0.5, 0.56, 0], 0.04), rbox(1.92, 0.2, 0.92, [0.5, 1.37, 0], 0.06), ...[-0.4, 1.4].map(x => rbox(0.12, 0.8, 0.92, [x, 0.96, 0], 0.04)))), mat('#d9483b'));
      mesh(geo('sixgears', () => join(rod(0.09, 1.8, [0.5, 0.97, 0], 12), ...[0.22, 0.26, 0.3, 0.33, 0.29, 0.24].map((r, i) => rod(r, 0.17, [-0.17 + i * 0.27, 0.97, 0], 18)))), BRASS());
      mesh(geo('sixstick', () => join(post(0.16, 0.12, [0.5, 1.5, 0], 16, 0.1), post(0.045, 0.62, [0, 0.31, 0], 10).rotateZ(-0.22).translate(0.5, 1.5, 0))), DARK()); mesh(geo('sixknob', () => new THREE.SphereGeometry(0.15, 16, 12).translate(0.66, 2.12, 0)), CREAM());
      way(-0.3, 1.3, 0.26, 0.5); ports(); break;
    }
    case 'heavybox': { // a cast iron lump with ribs and bolts, and an orange end where all that force comes out
      mesh(geo('heavycase', () => join(rbox(2.6, 1.84, 2.6, [1, 0.5, 0], 0.16), ...[0.1, 0.7, 1.3, 1.9].map(x => rbox(0.16, 1.96, 2.86, [x, 0.5, 0], 0.05)))), mat('#4d5a63', 0.55, 0.25));
      mesh(geo('heavynear', () => rbox(0.2, 1.94, 2.9, [-0.36, 0.5, 0], 0.06)), YELLOW()); mesh(geo('heavyfar', () => rbox(0.2, 1.94, 2.9, [2.36, 0.5, 0], 0.06)), ORANGE());
      mesh(geo('heavybolts', () => join(...[-0.47, 2.47].flatMap(x => [-0.28, 0.5, 1.28].flatMap(y => [-1.25, 1.25].map(z => rod(0.09, 0.1, [x, y, z], 6)))), ...[-0.47, 2.47].map(x => rod(0.42, 0.08, [x, 0, 0], 24)))), STEEL());
      mesh(geo('heavyoil', () => join(post(0.16, 0.2, [0.4, 1.52, 0.8], 16), rbox(0.5, 0.1, 0.5, [1.6, 1.5, 0.8], 0.03))), BRASS());
      way(-0.2, 2.2, 0.42, 1.5); ports(); break;
    }
    case 'autobox': { // a big round drum in front, a smooth case behind it, and an oil cooler
      mesh(geo('autodrum', () => join(rod(0.47, 0.5, [-0.2, 0, 0], 30), rod(0.47, 0.3, [0.2, 0, 0], 30, 0.4))), YELLOW());
      mesh(geo('autocase', () => join(rbox(1.9, 0.92, 0.92, [1.5, 0, 0], 0.22), rbox(2.84, 0.72, 0.9, [1, 0.94, 0], 0.26), rbox(0.3, 0.4, 0.8, [-0.2, 0.55, 0], 0.06))), mat('#8fb3c4', 0.28, 0.15));
      mesh(geo('autofins', () => join(...Array.from({ length: 7 }, (_, i) => rbox(0.06, 0.46, 0.98, [0.4 + i * 0.2, 0.92, 0], 0.02)))), DARK());
      mesh(geo('autoend', () => ringX(0.36, 0.08, [2.42, 0, 0])), ORANGE());
      way(-0.1, 2.2, 0.26, 1.31); ports(); break;
    }
    case 'lowrange': { // a tiny gear turning a big one: that is all it does
      mesh(frameGeo(2), mat('#a87c50', 0.5)); gearPair(0.13, 0, 0.41, 0.72);
      mesh(geo('lowlever', () => join(post(0.05, 0.5, [0, 0.25, 0], 10).rotateZ(0.5).translate(1.2, 0.42, 0.28), new THREE.SphereGeometry(0.12, 14, 10).translate(0.95, 0.87, 0.28))), mat('#d9483b')); way(-0.3, 1.3, 0.2, 0.49, -0.15);
      ports(); break;
    }
    case 'steer':
      mesh(geo('steer', () => join(rbox(0.5, 0.94, 0.94, [-0.22, 0, 0], 0.08), rbox(0.5, 0.18, 0.7, [0.2, 0.37, 0], 0.05), rbox(0.5, 0.18, 0.7, [0.2, -0.37, 0], 0.05))), GREY());
      mesh(geo('knuckle', () => join(new THREE.SphereGeometry(0.29, 18, 12).translate(0.18, 0, 0), post(0.12, 0.98, [0.24, 0, 0]))), YELLOW()); ports(); break;
    case 'spring':
      mesh(geo('spring', () => join(rbox(0.4, 0.94, 0.94, [-0.27, 0, 0], 0.08), rbox(0.5, 0.14, 0.6, [0.2, 0.4, 0], 0.05), rbox(0.5, 0.14, 0.6, [0.2, -0.4, 0], 0.05))), GREY());
      mesh(geo('coil', () => join(...[-0.24, -0.12, 0, 0.12, 0.24].map(y => new THREE.TorusGeometry(0.21, 0.045, 7, 18).rotateX(Math.PI / 2 + 0.15).translate(0.22, y, 0)))), mat('#d9483b')); ports(); break;
    case 'magnet': {
      mesh(geo('magnetback', () => join(rbox(0.3, 0.94, 0.94, [-0.32, 0, 0], 0.08), rod(0.2, 0.3, [-0.05, 0, 0], 18))), DARK());
      mesh(geo('magnetred', () => join(rbox(0.26, 0.9, 0.5, [-0.05, 0, 0], 0.06), rbox(0.36, 0.26, 0.5, [0.12, 0.32, 0], 0.05), rbox(0.36, 0.26, 0.5, [0.12, -0.32, 0], 0.05))), mat('#d9483b'));
      mesh(geo('magnettips', () => join(rbox(0.2, 0.27, 0.52, [0.38, 0.32, 0], 0.04), rbox(0.2, 0.27, 0.52, [0.38, -0.32, 0], 0.04))), STEEL());
      v.glow = new THREE.MeshStandardMaterial({ color: '#8d979c', roughness: 0.4 }); // its own, as it shows what this magnet is doing
      mesh(geo('magnetlight', () => join(rbox(0.12, 0.7, 0.12, [-0.1, 0, 0.4], 0.04), rbox(0.12, 0.7, 0.12, [-0.1, 0, -0.4], 0.04), rod(0.13, 0.08, [0.12, 0, 0], 16))), v.glow);
      break;
    }
    case 'hinge': {
      const head = new THREE.Group(); place(head); v.head = head;
      const barrel = (r: number, l: number, z = 0) => new THREE.CylinderGeometry(r, r, l, 20).rotateX(Math.PI / 2).translate(0, 0, z);
      mesh(geo('hinge', () => join(rbox(0.22, 0.94, 0.94, [-0.36, 0, 0], 0.06), ...[-0.37, 0.37].flatMap(z => [box(0.32, 0.5, 0.18, [-0.14, 0, z]), barrel(0.25, 0.18, z)]))), DARK());
      mesh(geo('hingepin', () => barrel(0.1, 1)), STEEL());
      mesh(geo('hingeleaf', () => join(barrel(0.24, 0.5), box(0.42, 0.34, 0.5, [0.2, 0, 0]))), YELLOW(), head); mesh(headGeo(1), YELLOW(), head);
      break;
    }
    case 'servo': {
      const head = new THREE.Group(); place(head); v.head = head;
      mesh(geo('servo', () => rbox(0.58, 0.94, 0.94, [-0.18, 0, 0], 0.08)), mat('#3d7ea6'));
      mesh(geo('servocap', () => rod(0.46, 0.2, [0.2, 0, 0], 28)), CREAM());
      // A scale round the collar, and a red pointer that moves along it.
      mesh(geo('servoscale', () => join(...[0, Math.PI].flatMap(s => [-1, -0.5, 0, 0.5, 1].map(a => box(0.16, 0.05, a ? 0.045 : 0.08, [0.2, 0.455, 0]).rotateX(s + a))))), DARK());
      mesh(headGeo(1), YELLOW(), head);
      mesh(geo('servopointer', () => join(...[0, Math.PI].map(s => rbox(0.16, 0.2, 0.13, [0.38, 0.44, 0], 0.03).rotateX(s)))), mat('#d9483b'), head);
      break;
    }
    case 'ujoint': {
      // Two forks round a steel cross. The second is a quarter turn on, so their arms pass between each other.
      const fork = (i: number) => geo(`fork${i}`, () => join(rod(0.2, 0.2, [0.4, 0, 0], 20), rbox(0.1, 0.62, 0.3, [0.29, 0, 0], 0.03), ...[-0.26, 0.26].flatMap(y => [rbox(0.36, 0.1, 0.28, [0.12, y, 0], 0.03), post(0.14, 0.1, [0, y, 0], 16)])).rotateX((i * Math.PI) / 2));
      const pin = (i: number) => geo(`forkpin${i}`, () => post(0.07, 0.66, [0, 0, 0], 12).rotateX((i * Math.PI) / 2));
      const holders = [-1, 1].map((d, i) => { const o = spin(i, [d, 0, 0]); mesh(fork(i), i ? ORANGE() : YELLOW(), o); mesh(pin(i), STEEL(), o); return o.parent!; });
      mesh(geo('forkball', () => new THREE.SphereGeometry(0.17, 16, 12)), STEEL()); v.bend = { holders }; break;
    }
    case 'shock': {
      const to = p.to ?? [0, 2.4, 0.5], s = new ShockView(to, p.tune ?? 0); s.lay([p.pos[0], p.pos[1] + 0.5, p.pos[2]], [p.pos[0] + to[0], p.pos[1] + to[1] + 0.5, p.pos[2] + to[2]]);
      g.position.set(0, 0, 0); g.quaternion.identity(); g.add(s.group); v.shock = s; break;
    }
    case 'link': { const s = new LinkView({ ...p, to: p.to ?? [0, 1.8, 2] }, paint); g.position.set(0, 0, 0); g.quaternion.identity(); g.add(s.group); v.link = s; break; }
    case 'driveshaft': { const s = new DriveshaftView({ ...p, to: p.to ?? [2.6, 1.2, 0] }); g.position.set(0, 0, 0); g.quaternion.identity(); g.add(s.group); v.shaft = s; break; }
    case 'clutch': {
      mesh(frameGeo(1), mat('#d9483b'));
      const light = new THREE.MeshStandardMaterial({ color: '#8d979c', roughness: 0.4 }); // its own, as it shows whether this clutch is joined
      mesh(geo('clutchlight', () => join(...[0, 1, 2, 3].map(i => rbox(0.5, 0.1, 0.16, [0, 0.42, 0.34], 0.03).rotateX((i * Math.PI) / 2)))), light);
      const half = geo('clutchhalf', () => join(rod(0.33, 0.12, [0.16, 0, 0], 24), rod(0.14, 0.2, [0.3, 0, 0], 14), ...[0, 1, 2, 3].map(i => box(0.2, 0.17, 0.13, [0.03, 0.22, 0]).rotateX((i * Math.PI) / 2 + 0.38))));
      const halves = ([[0, -1, YELLOW()], [1, 1, ORANGE()]] as const).map(([i, d, m]) => { const o = spin(i, [d, 0, 0]); mesh(half, m, o); return o.parent!; });
      v.clutch = { halves, gaps: [-0.13, 0.13], light }; ports(); showClutch(v, !!p.tune, 1); break;
    }
    case 'freewheel': { // a yellow drum with pawls inside an orange ring with teeth like a saw, and an arrow on every side from one to the other
      mesh(geo('waynear', () => join(rbox(0.28, 0.94, 0.94, [-0.35, 0, 0], 0.05), ringX(0.33, 0.06, [-0.47, 0, 0]), ...[-0.4, 0.4].flatMap(a => [-0.4, 0.4].map(c => rbox(0.7, 0.13, 0.13, [0, a, c], 0.03))))), YELLOW()); mesh(geo('wayfar', () => join(...[0, 1, 2, 3].map(i => rbox(0.2, 0.13, 0.94, [0.39, 0.405, 0], 0.03).rotateX((i * Math.PI) / 2)))), ORANGE());
      mesh(geo('wayarrows', () => join(...[0, 1, 2, 3].map(i => { const s = new THREE.Shape(); s.moveTo(0.46, 0); s.lineTo(0.08, 0.31); s.lineTo(0.08, 0.13); s.lineTo(-0.3, 0.13); s.lineTo(-0.3, -0.13); s.lineTo(0.08, -0.13); s.lineTo(0.08, -0.31); return extrude(s, 0.07, 0.01).rotateX(-Math.PI / 2).translate(0, 0.47, 0).rotateX((i * Math.PI) / 2); }))), DARK());
      const light = new THREE.MeshStandardMaterial({ color: '#8d979c', roughness: 0.4 }); // its own, as it shows what this one does
      mesh(geo('waylight', () => join(...[0, 1, 2, 3].map(i => join(...[-1, 1].map(s => rbox(0.46, 0.08, 0.13, [0.03, 0.44, s * 0.265], 0.02))).rotateX((i * Math.PI) / 2)))), light);
      const drum = spin(0, [-1, 0, 0]), ring = spin(1, [1, 0, 0]); mesh(geo('waydrum', () => rod(0.15, 0.7, [0.1, 0, 0], 16)), YELLOW(), drum);
      mesh(geo('wayring', () => join(rod(0.31, 0.12, [0.32, 0, 0], 22), ...Array.from({ length: 9 }, (_, i) => box(0.2, 0.1, 0.05, [0.2, 0.27, 0]).rotateX((i / 9) * 6.2832)))), ORANGE(), ring);
      const pawls = [0, 1, 2].map(i => { const hold = new THREE.Group(), o = new THREE.Group(); hold.rotation.x = (i / 3) * Math.PI * 2; o.position.set(-0.16, 0.13, 0); drum.add(hold); hold.add(o); mesh(geo('waypawl', () => box(0.2, 0.2, 0.09, [0, 0.07, 0])), STEEL(), o); return o; });
      v.oneway = { pawls, light }; ports(); showFreewheel(v, p.tune ? 'locked' : 'rests', 1); break;
    }
    case 'turn': case 'slide': {
      const n = def.cells.length, head = new THREE.Group(); place(head); v.head = head;
      if (def.id === 'turn') mesh(geo('turn', () => join(rbox(0.5, 0.94, 0.94, [-0.22, 0, 0], 0.08), rod(0.45, 0.36, [0.14, 0, 0], 26))), DARK());
      else { mesh(geo('slide', () => join(rbox(1.7, 0.86, 0.86, [0.38, 0, 0], 0.12), rod(0.32, 0.2, [1.28, 0, 0], 20))), GREY()); mesh(geo('sliderod', () => rod(0.17, 2.7, [0, 0, 0], 16)), STEEL(), head); }
      mesh(geo(`face${n}`, () => join(rod(0.44, 0.14, [n - 0.58, 0, 0], 26), ...[0, 1, 2, 3].map(i => rod(0.08, 0.06, [n - 0.5, 0.27, 0], 10).rotateX((i * Math.PI) / 2)))), YELLOW(), head);
      ports(); break;
    }
  }
  return v;
}

/** The yellow face that other parts are built onto. */
const headGeo = (n: number) => geo(`face${n}`, () => join(rod(0.44, 0.14, [n - 0.58, 0, 0], 26), ...[0, 1, 2, 3].map(i => rod(0.08, 0.06, [n - 0.5, 0.27, 0], 10).rotateX((i * Math.PI) / 2))));
/** Joined: teeth together and a green light. Open: a gap you can see through, and no light. */
export function showClutch(v: View, joined: boolean, ease = 0.3) {
  if (!v.clutch) return;
  v.clutch.halves.forEach((h, i) => { const goal = joined ? 0 : v.clutch!.gaps[i]; h.position.x += (goal - h.position.x) * ease; });
  v.clutch.light.color.set(joined ? '#5fcf80' : '#8d979c'); v.clutch.light.emissive.set(joined ? '#2f9d55' : '#000000');
}

const WAYS: Record<Doing, [string, string, number]> = { rests: ['#8d979c', '#000000', 0], drives: ['#5fcf80', '#2f9d55', 0], free: ['#eef3f5', '#000000', 1.05], locking: ['#ff8a70', '#7a1d10', 0], locked: ['#e2412f', '#a5200f', 0] };
/** Green while it drives, white with its pawls folded in while it runs free, red once it is locked. */
export function showFreewheel(v: View, does: Doing, ease = 0.3) {
  if (!v.oneway) return; const [color, glow, fold] = WAYS[does]; for (const o of v.oneway.pawls) o.rotation.x += (fold - o.rotation.x) * ease; v.oneway.light.color.set(color); v.oneway.light.emissive.set(glow);
}

/** Which way should the holes of a beam face? Towards any axle that crosses it, else sideways. */
export function holeAxis(p: Part, axles: Map<string, Part>): string {
  if (p.id !== 'beam') return filled(p, axles);
  const R = ROTS[p.rot];
  for (const c of cells(p)) {
    const a = axles.get(`${c[0] + 0},${c[1] + 0},${c[2] + 0}`);
    if (a) { const d = axisOf(dirOf(a)); return d === axisOf(R[0]) ? 'x' : d === axisOf(R[1]) ? 'y' : 'z'; }
  }
  return axisOf(R[2]) === 1 || (axisOf(R[0]) === 1 && axisOf(R[2]) !== 2) ? 'y' : 'z';
}

/** Turn each gear so its teeth sit in the gaps of the gears it meshes with, and between the links of its chain. */
export function alignTeeth(parts: Part[], chains: { a: Part; b: Part }[] = []): Map<number, number> {
  const gears = parts.filter(p => defOf(p).gear), out = new Map<number, number>();
  const angle = (p: Part, to: Part) => { const d = sub(to.pos, p.pos), R = ROTS[p.rot]; return Math.atan2(dot(d, R[1]), -dot(d, R[2])); };
  const fixed = onTeeth(parts, angle as Parameters<typeof onTeeth>[1]);
  for (const root of [...gears.filter(g => fixed.has(g.uid)), ...chains.map(c => c.a), ...gears]) {
    if (out.has(root.uid)) continue;
    out.set(root.uid, fixed.get(root.uid) ?? 0);
    const queue = [root];
    for (let a = queue.shift(); a; a = queue.shift()) {
      for (const c of chains) { const b = c.a.uid === a.uid ? c.b : c.b.uid === a.uid ? c.a : null; if (b && !out.has(b.uid)) { out.set(b.uid, chainTurn(a, b, out.get(a.uid)!)); queue.push(b); } }
      if (defOf(a).gear) for (const b of gears) {
      if (out.has(b.uid) || !meshes(a, b)) continue;
      const Ta = defOf(a).gear!.teeth, Tb = defOf(b).gear!.teeth, turn = Math.PI * 2;
      const ua = ((angle(a, b) - out.get(a.uid)!) * Ta) / turn, same = defOf(a).gear!.kind || defOf(b).gear!.kind ? !sameWay(a, b) : signOf(dirOf(a)) === signOf(dirOf(b));
      out.set(b.uid, angle(b, a) - ((same ? 0.5 - ua : 0.5 + ua) * turn) / Tb);
      queue.push(b);
    } }
  }
  return out;
}

/** Small pictures for the parts tray, rendered from the real models. `now` are taken at once, the rest one a frame, so the bench is there sooner; `on` hears of each. */
export function thumbnails(ids: string[], now: string[], make: (id: string) => PartSpec | PartSpec[], on: (id: string) => void): Record<string, string> {
  const S = 144, r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(S, S, false); r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 0.9;
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100), out: Record<string, string> = Object.fromEntries(ids.map(id => [id, 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==']));
  scene.add(new THREE.HemisphereLight('#ffffff', '#b8c4cc', 2.6));
  const sun = new THREE.DirectionalLight('#fff4e0', 3); sun.position.set(3, 6, 5); scene.add(sun);
  const take = (id: string) => {
    const o = new THREE.Group(), parts = [make(id)].flat().map((p, uid) => ({ ...p, uid })), axles = new Map(parts.filter(p => p.id === 'axle').flatMap(p => cells(p).map(c => [String(c.map(x => x + 0)), p] as const))), phase = parts.length > 1 ? alignTeeth(parts) : null; scene.add(o);
    for (const p of parts) { const v = makeView(p, parts.length > 1 ? holeAxis(p, axles) : 'z'); if (phase) for (const s of v.spinners) s.obj.rotation.x = phase.get(p.uid) ?? 0; o.add(v.group); if (v.head) o.add(v.head); }
    const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()), s = Math.max(b.getSize(new THREE.Vector3()).length() * 0.46, 0.8);
    cam.left = cam.bottom = -s; cam.right = cam.top = s; cam.updateProjectionMatrix();
    cam.position.copy(c).add(new THREE.Vector3(9, 7, 12)); cam.lookAt(c);
    r.render(scene, cam); out[id] = r.domElement.toDataURL(); scene.remove(o);
  };
  now.forEach(take); const rest = ids.filter(id => !now.includes(id));
  const next = () => { const id = rest.shift(); if (!id) { r.dispose(); r.forceContextLoss(); return; } take(id); on(id); requestAnimationFrame(next); }; requestAnimationFrame(next);
  return out;
}
