import * as THREE from 'three';
import { seeThrough } from './scenery.ts';
import { BARK, CREAM, WOOD, box, join, mesh, post, std } from './shapes.ts';
import type { Job } from './world.ts';
import { HALL, HEDGES, MILL, groundAt, inYard, rng } from './world.ts';

/** The windmill in its yard. Returns the sails, which wait for their stone. */
export function windmill(j: Job, paint: THREE.Material, to: THREE.Object3D) {
  const M = MILL, [x, z] = inYard(0, M.back), o = new THREE.Group(), cream = seeThrough(std(CREAM)), wood = seeThrough(std(WOOD)), dark = seeThrough(std(BARK)), roof = seeThrough(std('#8c6bb1'));
  o.position.set(x, groundAt(x, z), z); o.rotation.y = M.yaw; to.add(o);
  const at = (h: number) => M.r - (h / M.h) * 0.6;
  mesh(post(at(1.2), M.h - 1.2, [0, M.h / 2 + 0.6, 0], at(M.h), 12), cream, o); mesh(join(post(M.r + 0.12, 2, [0, 0.2, 0], at(1.2) + 0.12, 12), post(at(4.6) + 0.06, 0.25, [0, 4.6, 0], at(4.7) + 0.06, 12)), std('#b1a898', { flatShading: true }), o);
  mesh(join(post(2.35, 0.3, [0, M.h + 0.05, 0], 2.35, 12), new THREE.ConeGeometry(2.3, 2, 12).translate(0, M.h + 1.2, 0)), roof, o);
  mesh(join(box(1.3, 2.1, 0.3, [0, 1.35, -at(1.3)]), post(0.65, 0.3).rotateX(Math.PI / 2).translate(0, 2.4, -at(2.3))), dark, o);
  const hub = new THREE.Group(); hub.position.set(0, M.h - 0.5, -2.75); o.add(hub);
  mesh(join(post(0.3, 1.5).rotateX(Math.PI / 2).translate(0, 0, 0.6), post(0.55, 0.4).rotateX(Math.PI / 2)), dark, hub);
  // Each sail is a beam with a lattice on one side, like something off the bench.
  const four = (g: () => THREE.BufferGeometry[]) => join(...[0, 1, 2, 3].flatMap(k => g().map(q => q.rotateZ((k * Math.PI) / 2))));
  mesh(four(() => [box(0.28, 4.2, 0.22, [0, 2.1, -0.1]), ...[1.1, 1.9, 2.7, 3.5, 4.1].map(h => box(1.3, 0.12, 0.12, [0.55, h, -0.08])), box(0.12, 3.1, 0.12, [1.18, 2.6, -0.08])]), wood, hub);
  mesh(four(() => [box(1.05, 2.9, 0.05, [0.62, 2.6, -0.02])]), cream, hub);

  // hedges, clipped but still leafy, and the two gates
  const R = rng(31), leaf: THREE.BufferGeometry[] = [], posts: THREE.BufferGeometry[] = [], caps: THREE.BufferGeometry[] = [];
  const put = (g: THREE.BufferGeometry, u: number, w: number, up: number) => { const [a, b] = inYard(u, w); return g.rotateY(M.yaw).translate(a, groundAt(a, b) + up, b); };
  const green = std('#5f9448', { flatShading: true }), row: THREE.Object3D[] = to.userData.hedges = [];
  for (const [u, w, hx, hz] of HEDGES) {
    leaf.length = 0; leaf.push(put(box(hx * 2, M.hedge * 2, hz * 2), u, w, M.hedge - 0.1).toNonIndexed());
    const n = Math.max(1, Math.round(Math.max(hx, hz) * 1.3)), long = hx > hz;
    for (let k = 0; k < n; k++) { const t = ((k + 0.5) / n) * 2 - 1; leaf.push(put(new THREE.IcosahedronGeometry(0.72 + R() * 0.14, 1).scale(1.1, 0.8, 1.1), u + (long ? t * (hx - 0.4) : 0), w + (long ? 0 : t * (hz - 0.3)), 1.5 + R() * 0.12)); }
    const [a, b] = inYard(u, w), o = mesh(join(...leaf).translate(-a, -groundAt(a, b), -b).rotateY(-M.yaw), green, to); o.position.set(a, groundAt(a, b), b); o.rotation.y = M.yaw; row.push(o);
  }
  for (const s of [-1, 1]) { for (const t of [-1, 1]) { posts.push(put(box(0.6, M.lintel + 0.9, 0.6), s * M.yard, t * M.gate, (M.lintel + 0.9) / 2)); caps.push(put(box(0.8, 0.2, 0.8), s * M.yard, t * M.gate, M.lintel + 1)); } const [a, b] = inYard(s * M.yard, 0); posts.push(box(0.5, 0.85, M.gate * 2).rotateY(M.yaw).translate(a, groundAt(a, b) + M.lintel + 0.45, b)); }
  mesh(join(...posts), wood, to); mesh(join(...caps), paint, to);
  return hub;
}

/** The market hall, swept and empty until the apples come. */
export function hall(j: Job, mat: THREE.Material, to: THREE.Object3D) {
  const H = HALL, o = new THREE.Group(), wood = std(WOOD), dark = seeThrough(std(BARK)); o.position.set(...j.to); to.add(o);
  for (const odd of [0, 1]) mesh(join(...Array.from({ length: 8 }, (_, i) => i).filter(i => i % 2 === odd).map(i => box(H.hx * 2, 0.8, 1.77, [0, -0.4, -H.hz + 0.9 + i * 1.8]))), std(['#c79a68', '#bd8e5c'][odd]), o);
  mesh(join(...[-1, 1].flatMap(s => [-1, 1].map(t => box(0.4, j.roof!, 0.4, [t * (H.hx - 0.2), j.roof! / 2, s * (H.hz - 0.2)]))), ...[-1, 1].map(t => box(0.3, 0.35, H.hz * 2, [t * (H.hx - 0.2), j.roof! - 0.18, 0]))), dark, o);
  mesh(join(...[-1, 1].flatMap(s => [box(H.hx * 2 - 1.2, 0.95, 0.8, [0, 0.48, s * (H.hz - 0.5)]), box(H.hx * 2 - 1, 0.24, 1.1, [0, 1.07, s * (H.hz - 0.5)])])), wood, o);
  // a striped awning: broad stripes across, with a scalloped edge on the two open sides
  const W = H.hx + 0.4, n = 10, w = ((H.hz + 0.4) * 2) / n;
  for (const odd of [0, 1]) mesh(join(...Array.from({ length: n }, (_, i) => i).filter(i => i % 2 === odd).flatMap(i => { const z = -H.hz - 0.4 + (i + 0.5) * w; return [box(W * 2, 0.6, w, [0, j.roof! + 0.3, z]), ...[-1, 1].map(s => new THREE.CylinderGeometry(w / 2, w / 2, 0.08, 18, 1, false, Math.PI, Math.PI).rotateZ(Math.PI / 2).scale(1, 0.7, 1).translate(s * W, j.roof! + 0.02, z))]; })), seeThrough(odd ? std(CREAM) : std('#e8863a')), o);
  mesh(new THREE.RingGeometry(0, 1.2, 32).rotateX(-Math.PI / 2).translate(0, 0.02, 0), std(CREAM), o); mesh(new THREE.RingGeometry(1.2, j.r, 40).rotateX(-Math.PI / 2).translate(0, 0.02, 0), mat, o);
}
