import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { TyreKind } from './tyres.ts';

/**
 * How wheels look. A tyre has to be told from the others from well behind the machine, so each has its own outline and its own colour inside: thin and
 * smooth on a large bright rim for the road, tall paddles on orange, a fat pale doughnut, and bare metal one can look through. Everything turns about X.
 */
type Geo = THREE.BufferGeometry;
type Paint = [color: string, rough?: number, metal?: number];
type What = 'tyre' | 'rim' | 'trim';
const CREAM: Paint = ['#f4efe3'], YELLOW: Paint = ['#ffc22e'], DARK: Paint = ['#3b4148'];
/** The pieces of a wheel and what each is painted with. */
export function wheelLook(kind: TyreKind, r: number, w: number): [What, Paint | 'rubber'][] {
  void w; const old = r <= 2.25, main: Paint = r > 2 && r !== 3.5 ? YELLOW : CREAM;
  if (kind === 'road') return [['tyre', ['#1d2024', 0.55]], ['rim', ['#cfd6da', 0.28, 0.65]], ['trim', CREAM]];
  if (kind === 'mud') return [['tyre', ['#26241f', 0.95]], ['rim', ['#e8793a']], ...(old ? [] : [['trim', DARK] as [What, Paint]])];
  if (kind === 'balloon') return [['tyre', ['#a79c88', 0.85]], ['rim', ['#3f8f8a']], ...(old ? [] : [['trim', DARK] as [What, Paint]])];
  if (kind === 'steel') return [['tyre', ['#8d979d', 0.42, 0.7]], ['rim', ['#a8563c', 0.6, 0.35]]];
  return [['tyre', 'rubber'], ['rim', main], ...(old ? [] : [['trim', DARK] as [What, Paint]])];
}
const join = (...g: Geo[]) => mergeGeometries(g.map(x => { const y = x.index ? x.toNonIndexed() : x; for (const a of Object.keys(y.attributes)) if (!['position', 'normal', 'uv'].includes(a)) y.deleteAttribute(a); return y; }))!;
const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z), TAU = Math.PI * 2;
const hole = (x: number, y: number, r: number) => new THREE.Path().absarc(x, y, r, 0, TAU, true);
/** Turned on a lathe, from points [radius, sideways]. */
const lathe = (pts: number[][], seg: number) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg).rotateZ(-Math.PI / 2);
const plate = (s: THREE.Shape, depth: number, seg = 16, bevel = 0.04) => new THREE.ExtrudeGeometry(s, { depth: depth - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: seg }).translate(0, 0, -depth / 2 + bevel).rotateY(Math.PI / 2);
const ring = (r: number, t: number, x: number, seg = 30) => new THREE.TorusGeometry(r, t, 6, seg).rotateY(Math.PI / 2).translate(x, 0, 0);
const rod = (r: number, l: number, x = 0, seg = 16) => new THREE.CylinderGeometry(r, r, l, seg).rotateZ(-Math.PI / 2).translate(x, 0, 0);
const around = (n: number, make: (i: number) => Geo) => Array.from({ length: n }, (_, i) => make(i).rotateX((i / n) * TAU));

export function wheelGeo(what: What, kind: TyreKind, r: number, w: number): Geo {
  const h = w / 2, k = Math.max(1, r / 2.25), seg = r > 2.25 ? 56 : 36, old = r <= 2.25, R = r * (kind === 'road' ? 0.74 : kind === 'balloon' ? 0.42 : kind === 'mud' ? 0.56 : 0.62);
  if (what === 'tyre') {
    if (kind === 'road') { const g = Math.min(0.09, 0.05 * k), at = (x: number) => [[r, x - g], [r - 0.07 * k, x - g * 0.6], [r - 0.07 * k, x + g * 0.6], [r, x + g]], lines = r > 2.25 ? [-0.55, -0.2, 0.2, 0.55] : [-0.3, 0.3]; return lathe([[R * 0.97, -h * 0.84], [r * 0.9, -h * 0.98], [r - 0.06 * k, -h * 0.94], [r, -h * 0.8], ...lines.flatMap(x => at(x * h)), [r, h * 0.8], [r - 0.06 * k, h * 0.94], [r * 0.9, h * 0.98], [R * 0.97, h * 0.84]], seg + 12); }
    if (kind === 'mud') { const c = r - 0.2 * k - 0.05, n = Math.round(6 + r * 3.2); return join(lathe([[R * 0.95, -h * 0.8], [c * 0.86, -h * 0.94], [c, -h * 0.74], [c, h * 0.74], [c * 0.86, h * 0.94], [R * 0.95, h * 0.8]], seg), ...[-1, 1].flatMap(s => around(n, () => box(w * 0.6, 0.3 * k, 0.17 * k).rotateY(s * 0.55).translate(s * w * 0.24, r - 0.15 * k, 0).rotateX(s > 0 ? Math.PI / n : 0)))); }
    if (kind === 'balloon') { const mid = (r + R * 0.9) / 2, half = (r - R * 0.9) / 2, W = h * 1.06, pts = Array.from({ length: 17 }, (_, i) => { const a = Math.PI + 0.35 + (i / 16) * (TAU - 0.7), c = Math.cos(a), s = Math.sin(a), q = (x: number) => Math.sign(x) * Math.abs(x) ** 0.75; return [mid + half * q(c), W * q(s)]; }); return join(lathe(pts[1][1] > 0 ? pts.reverse() : pts, seg), ...(old ? [-0.3, 0.3] : [-0.5, -0.17, 0.17, 0.5]).map(x => ring(r - 0.035 * k - (x * x) * half * 0.35, 0.05 * k, x * W, seg))); }
    if (kind === 'steel') { const t = 0.1 * k, n = Math.round(8 + r * 4), spokes = r > 2.25 ? 12 : 8; return join(lathe([[r - t * 1.7, -h], [r - t * 0.7, -h], [r - t * 0.7, h], [r - t * 1.7, h], [r - t * 1.7, -h]], seg), ...around(n, i => box(w * 0.98, t * 1.3, 0.1 * k).rotateY(i % 2 ? 0.3 : -0.3).translate(0, r - t * 0.55, 0)), ...[-1, 1].flatMap(s => around(spokes, () => box(0.09 * k, r - t - r * 0.14, 0.11 * k).translate(s * h * 0.55, (r - t + r * 0.14) / 2, 0).rotateX(s > 0 ? Math.PI / spokes : 0)))); }
    const n = Math.round((r * 13) / (old ? 1 : k * 1.25)); // the one there always was
    return join(lathe([[r * 0.58, -h * 0.8], [r * 0.82, -h], [r - 0.1 * k, -h * 0.92], [r - 0.03 * k, -h * 0.6], [r - 0.02 * k, 0], [r - 0.03 * k, h * 0.6], [r - 0.1 * k, h * 0.92], [r * 0.82, h], [r * 0.58, h * 0.8]], seg), ...Array.from({ length: n }, (_, i) => [-1, 1].map(s => box(w * 0.44, 0.09 * k, 0.15 * (old ? 1 : k * 1.2)).rotateY(s * 0.35).translate(s * w * 0.24, r - 0.025 * k, 0).rotateX(((i + (s > 0 ? 0.5 : 0)) / n) * TAU))).flat());
  }
  if (what === 'trim') {
    if (kind === 'road') return join(...[-1, 1].map(s => lathe(s > 0 ? [[r * 0.8, h * 0.935], [r * 0.855, h * 1.005]] : [[r * 0.855, -h * 1.005], [r * 0.8, -h * 0.935]], seg)).flatMap(g => [g]), ...[-1, 1].map(s => ring(r * 0.83, 0.03 * k, s * h * 0.95, seg)));
    const n = r > 4 ? 12 : 8; return join(rod(R * 0.24, w * 0.74), rod(R * 0.12, w * 0.86), ...[-1, 1].flatMap(s => around(n, () => rod(0.075 * k, 0.12, s * (w * 0.15 + 0.07), 6).translate(0, R * 0.38, 0)))); // the hub and its bolts
  }
  const s = new THREE.Shape(); 
  if (kind === 'steel') return join(rod(r * 0.17, w * 0.9, 0, 20), ring(r * 0.17, 0.05 * k, h * 0.85), ring(r * 0.17, 0.05 * k, -h * 0.85));
  s.absarc(0, 0, R, 0, TAU, false); s.holes.push(hole(0, 0, 0.16));
  if (kind === 'road') { const n = old ? 5 : 7; for (let i = 0; i < n; i++) { const a = (i / n) * TAU, half = Math.PI / n - 0.16, q = new THREE.Path(); q.moveTo(Math.cos(a - half) * R * 0.86, Math.sin(a - half) * R * 0.86); q.absarc(0, 0, R * 0.86, a - half, a + half, false); q.lineTo(Math.cos(a) * R * 0.34, Math.sin(a) * R * 0.34); q.closePath(); s.holes.push(q); } return join(plate(s, Math.min(w * 0.5, 0.5 * k)), lathe([[R * 0.9, -h * 0.8], [R, -h * 0.84], [R, h * 0.84], [R * 0.9, h * 0.8], [R * 0.9, -h * 0.8]], seg)); }
  if (old) { const n = r > 2 ? 8 : r > 1.2 ? 6 : 5; for (let i = 0; i < n; i++) s.holes.push(hole(Math.cos((i / n) * TAU) * R * 0.62, Math.sin((i / n) * TAU) * R * 0.62, R * 0.2)); return join(plate(s, w * 0.6), ring(R * 0.96, 0.05, w * 0.36), ring(R * 0.96, 0.05, -w * 0.36)); }
  const n = r > 4 ? 10 : 8; for (let i = 0; i < n; i++) s.holes.push(hole(Math.cos((i / n) * TAU) * R * 0.66, Math.sin((i / n) * TAU) * R * 0.66, R * 0.13));
  return join(plate(s, w * 0.3, 20), lathe([[R * 0.88, -h * 0.8], [R, -h * 0.86], [R, h * 0.86], [R * 0.88, h * 0.8], [R * 0.84, h * 0.2], [R * 0.84, -h * 0.2], [R * 0.88, -h * 0.8]], seg), ring(R * 0.95, 0.07 * k, h * 0.84, seg), ring(R * 0.95, 0.07 * k, -h * 0.84, seg)); // a deep barrel
}
