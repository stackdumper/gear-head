import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

type Geo = THREE.BufferGeometry;
type P3 = [number, number, number];
export const BEVEL_COLOR: Record<number, string> = { 16: '#8fa6cc', 32: '#b79ac6', 48: '#c9a37c' };
export const WORM_COLOR = '#c3cacd';

const flat = (g: Geo) => (g.index ? g.toNonIndexed() : g);
const soup = (pts: P3[], index?: number[]) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(pts.length * 2).fill(0), 2));
  if (index) g.setIndex(index);
  g.computeVertexNormals(); return g;
};
const ring = (outer: number, depth: number, holes: [number, number, number][] = []) => {
  const s = new THREE.Shape(), b = 0.025; s.absarc(0, 0, outer - b, 0, Math.PI * 2, false);
  for (const [x, y, r] of [[0, 0, 0.17] as [number, number, number], ...holes]) s.holes.push(new THREE.Path().absarc(x, y, r, 0, Math.PI * 2, true));
  return new THREE.ExtrudeGeometry(s, { depth: depth - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 2, curveSegments: 16 }).translate(0, 0, b - depth / 2).rotateY(Math.PI / 2);
};
const collar = (x: number) => new THREE.TorusGeometry(0.24, 0.07, 6, 18).rotateY(Math.PI / 2).translate(x, 0, 0);

/** A rim that slopes away at 45 degrees on both faces, so it meets another bevel on either side. Tooth 0 points along -Z, as on the other gears. */
export function bevelGeo(teeth: number): Geo {
  const r = teeth / 16, w = 0.3, tip = 0.1, root = 0.15, pts: P3[] = [];
  const at = (x: number, rad: number, a: number): P3 => [x, Math.sin(a) * rad, -Math.cos(a) * rad];
  const quad = (a: P3, b: P3, c: P3, d: P3, flip: boolean) => pts.push(...(flip ? [a, c, b, a, d, c] : [a, b, c, a, c, d]));
  for (let i = 0; i < teeth; i++) for (const s of [-1, 1]) {
    const p = (Math.PI * 2) / teeth, edge = (x: number, y = x): P3[] => [[-0.31, x, -root - 0.02], [-0.15, y, tip], [0.15, y, tip], [0.31, x, -root - 0.02]].map(([a, u, h]) => at(u * s, r - u + h, (i + a) * p));
    const mid = edge(0), end = edge(w - 0.01, w - 0.07);
    for (let k = 0; k < 3; k++) quad(mid[k], mid[k + 1], end[k + 1], end[k], s < 0);
    quad(end[0], end[1], end[2], end[3], s < 0);
  }
  // Each slope is its own cone, so the ridge between them stays crisp.
  const cone = (pts: [number, number][]) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 48).rotateZ(-Math.PI / 2), low = r - w - root, inner = low - 0.1;
  const rim = [cone([[low, -w], [r - root, 0]]), cone([[r - root, 0], [low, w]]), cone([[low, w], [inner, w]]), cone([[inner, -w], [low, -w]]), cone([[inner, w], [inner, -w]])];
  const holes = r > 2.5 ? Array.from({ length: 8 }, (_, i): [number, number, number] => [Math.cos(i * Math.PI / 4) * 1.6, Math.sin(i * Math.PI / 4) * 1.6, 0.45]) : r > 1.2 ? Array.from({ length: 6 }, (_, i): [number, number, number] => [Math.cos(i * Math.PI / 3) * 0.92, Math.sin(i * Math.PI / 3) * 0.92, 0.3]) : [];
  return mergeGeometries([soup(pts), ...rim, ring(low - 0.03, 0.3, holes), ring(0.34, 0.6), collar(0.29), collar(-0.29)].map(flat))!;
}

/** One right-handed thread. Where it crosses -Z its middle lies at the middle of the part. */
export function wormGeo(): Geo {
  const lead = (Math.PI * 2) / 16, half = 0.47, out = 0.58, root = 0.36, step = Math.PI / 18, end = Math.ceil(((half + lead * 0.3) / lead) * Math.PI * 2 / step);
  const edge = [[-0.3, root], [-0.12, out], [0.12, out], [0.3, root]], strips: Geo[] = [];
  for (let k = 0; k < 3; k++) {
    const pts: P3[] = [], index: number[] = [];
    for (let i = -end; i <= end; i++) {
      const a = i * step;
      for (const [x, r] of [edge[k], edge[k + 1]]) pts.push([Math.max(-half, Math.min(half, (x + a / (Math.PI * 2)) * lead)), Math.sin(a) * r, -Math.cos(a) * r]);
      if (i < end) { const n = (i + end) * 2; index.push(n, n + 3, n + 1, n, n + 2, n + 3); }
    }
    strips.push(soup(pts, index));
  }
  const core = ring(root + 0.01, half * 2);
  return mergeGeometries([...strips, core, collar(half - 0.02), collar(0.02 - half)].map(flat))!;
}
