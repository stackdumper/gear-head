import * as THREE from 'three';
import type { Side, Solid } from './blocks.ts';
import { model } from './blocks.ts';
import { modelOf, shapeOf, sizeOf } from './body.ts';
import type { PartSpec } from './build.ts';
import type { V3 } from './math.ts';
import { add, cross, dot, mul, norm, sub } from './math.ts';

/** The models of body pieces. They fill their studs from edge to edge, so that neighbours meet without a gap, and every edge is taken off a little: that catches the light, and shows as a fine line where two pieces meet. */
const EDGE = 0.035;

/** A solid with its edges taken off. Flat sides stay flat; round ones are shaded round. With a `frame` it is only a rim that wide along its edges, seen from both sides, and `panes` are what it holds. */
export function bevelled(s: Solid, edge = EDGE, frame = 0): { shape: THREE.BufferGeometry; panes: THREE.BufferGeometry } {
  let at: number[] = [], up: number[] = []; const sides = new Map<V3, Side[]>(), name = new Map(s.points.map((p, i) => [p, i])), link = (a: V3, b: V3) => name.get(a)! * 1e5 + name.get(b)!, beside = new Map<number, Side>();
  for (const f of s.faces) f.at.forEach((v, i) => { beside.set(link(v, f.at[(i + 1) % f.at.length]), f); const l = sides.get(v); if (l) l.push(f); else sides.set(v, [f]); });
  const soft = new Map([...sides].map(([v, l]) => [v, norm(l.filter(f => f.soft).reduce((n, f) => add(n, f.n), [0, 0, 0] as V3))])), light = (f: Side, v: V3) => (f.soft ? soft.get(v)! : f.n), smooth = (f: Side, g: Side) => f.soft && g.soft;
  const put = (...l: [V3, V3][]) => { for (let i = 2; i < l.length; i++) for (const [p, n] of [l[0], l[i - 1], l[i]]) { at.push(...p); up.push(...n); } };
  /** each corner of each side, moved in from the edges that are taken off */
  const shrunk = (edge: number) => { const inner = new Map<Side, Map<V3, V3>>(); for (const f of s.faces) {
    const n = f.at.length, to = new Map<V3, V3>(); inner.set(f, to);
    f.at.forEach((v, i) => {
      const a = f.at[(i + n - 1) % n], b = f.at[(i + 1) % n], u = norm(sub(v, a)), w = norm(sub(b, v)), iu = cross(f.n, u), du = smooth(f, beside.get(link(v, a))!) ? 0 : edge, dw = smooth(f, beside.get(link(b, v))!) ? 0 : edge, turn = dot(cross(u, w), f.n);
      // Where the two edges, both moved inwards, cross; along a line that hardly bends, just inwards.
      to.set(v, turn < 1e-3 ? add(v, mul(iu, du)) : add(v, add(mul(w, du / turn), mul(u, -dw / turn))));
    });
  } return inner; };
  const inner = shrunk(edge), done = () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(up, 3)); at = []; up = []; return g.translate(-0.5, -0.5, -0.5); }, whole = (m: typeof inner) => { for (const f of s.faces) { const to = m.get(f)!; put(...f.at.map((v): [V3, V3] => [to.get(v)!, light(f, v)])); } };
  let panes = new THREE.BufferGeometry();
  if (frame) {
    const far = shrunk(frame); whole(far); panes = done();
    for (const f of s.faces) f.at.forEach((v, i) => { const b = f.at[(i + 1) % f.at.length]; if (smooth(f, beside.get(link(b, v))!)) return; const I = inner.get(f)!, J = far.get(f)!; put([I.get(v)!, light(f, v)], [I.get(b)!, light(f, b)], [J.get(b)!, light(f, b)], [J.get(v)!, light(f, v)]); });
  } else whole(inner);
  for (const f of s.faces) f.at.forEach((v, i) => { const b = f.at[(i + 1) % f.at.length], g = beside.get(link(b, v))!; if (name.get(v)! > name.get(b)! || smooth(f, g)) return; const F = inner.get(f)!, G = inner.get(g)!; put([F.get(b)!, light(f, b)], [F.get(v)!, light(f, v)], [G.get(v)!, light(g, v)], [G.get(b)!, light(g, b)]); });
  for (const [v, l] of sides) { // the little face left where edges meet: walk round the corner from side to side
    const ring: [V3, V3][] = []; let f = l[0]; for (let k = 0; k < l.length; k++) { ring.push([inner.get(f)!.get(v)!, light(f, v)]); const a = f.at[(f.at.indexOf(v) + f.at.length - 1) % f.at.length]; f = beside.get(link(v, a))!; } put(...ring);
  }
  if (frame) for (let i = 0, n = at.length; i < n; i += 9) for (const k of [6, 3, 0]) { at.push(at[i + k], at[i + k + 1], at[i + k + 2]); up.push(-up[i + k], -up[i + k + 1], -up[i + k + 2]); } // the far side shows through
  return { shape: done(), panes };
}

const glass = new Map<string, THREE.MeshStandardMaterial>();
/** Clear, with a hint of the paint. */
function glassOf(paint: THREE.MeshStandardMaterial) {
  const k = paint.color.getHexString(); let m = glass.get(k);
  if (!m) glass.set(k, m = new THREE.MeshStandardMaterial({ color: new THREE.Color('#a9d6e6').lerp(paint.color, 0.22), roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.42, depthWrite: false })); return m;
}
type Geos = (k: string, make: () => THREE.BufferGeometry) => THREE.BufferGeometry;
/** Adds what a body piece looks like. `geo` keeps shapes that were made before, `mesh` puts one in. */
export function bodyView(p: PartSpec, paint: THREE.Material, geo: Geos, mesh: (g: THREE.BufferGeometry, m: THREE.Material) => THREE.Mesh) {
  const { kind } = shapeOf(p)!, size = sizeOf(p), k = `body${p.id}${size}`, clear = (g: THREE.BufferGeometry) => { const o = mesh(g, glassOf(paint as THREE.MeshStandardMaterial)); o.castShadow = o.receiveShadow = false; o.renderOrder = 1; };
  if (p.id === 'window') {
    const [L, , W] = size, bar = (l: number, w: number, x: number, z: number) => bevelled(model('box', [1, 1, 1]).skin, 0.05).shape.translate(0.5, 0.5, 0.5).scale(l, 0.3, w).translate(x - 0.5, -0.5, z - 0.5), T = 0.17;
    mesh(geo(k, () => merged([bar(L, T, 0, 0), bar(L, T, 0, W - T), bar(T, W - 2 * T, 0, T), bar(T, W - 2 * T, L - T, T)])), paint);
    clear(geo(`${k}pane`, () => new THREE.BoxGeometry(L - 2 * T, 0.08, W - 2 * T).translate(L / 2 - 0.5, -0.35, W / 2 - 0.5))); return;
  }
  const { skin } = modelOf(p); if (p.tune !== 1) { mesh(geo(k, () => bevelled(skin, kind === 'sheet' ? 0.03 : EDGE).shape), paint); return; }
  const rim = Math.min(0.12, Math.min(...size) * 0.12); mesh(geo(`${k}rim`, () => bevelled(skin, 0.03, rim).shape), paint); clear(geo(`${k}panes`, () => bevelled(skin, 0.03, rim).panes));
}
function merged(list: THREE.BufferGeometry[]) {
  const g = new THREE.BufferGeometry(); for (const a of ['position', 'normal']) g.setAttribute(a, new THREE.Float32BufferAttribute(list.flatMap(q => [...q.attributes[a].array as Float32Array]), 3)); return g;
}
