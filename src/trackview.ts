import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Part } from './build.ts';
import type { Machine } from './drivetrain.ts';
import { muddy } from './grime.ts';
import { smooth } from './math.ts';
import type { View } from './meshes.ts';
import type { Course, Ring, Spot } from './track.ts';
import { THICK, courseOf, halfOf, lay, on, planeOf, rollRadius } from './track.ts';

/** Studs from link to link, and how many links from one yellow mark to the next. */
const PITCH = 0.5, MARK = 8;
const cache = new Map<string, THREE.BufferGeometry>();
const geo = (k: string, make: () => THREE.BufferGeometry) => { let g = cache.get(k); if (!g) cache.set(k, g = make()); return g; };
const box = (x: number, y: number, z: number, at: [number, number, number]) => new THREE.BoxGeometry(x, y, z).translate(...at);
/** One link, running along X with Y pointing away from the wheels: a plate, the lugs of its hinge, and a tooth that keeps it on the wheels. */
const plate = (half: number) => geo(`plate${half}`, () => {
  const w = half * 2, n = Math.max(1, Math.round(half / 0.46) - 1), lugs = half > 0.6 ? Array.from({ length: n + 2 }, (_, i) => (i / (n + 1) * 2 - 1) * (half - 0.3)) : [-0.28, 0.28];
  return mergeGeometries([box(PITCH * 0.97, THICK * 0.55, w, [0, -THICK * 0.18, 0]), ...lugs.map(z => box(PITCH * 0.36, THICK * 0.6, 0.16, [PITCH * 0.5, -THICK * 0.14, z]))])!;
});
/** The rib across it that bites into the ground. */
const rib = (half: number) => geo(`rib${half}`, () => { const w = half * 2 - 0.06; return mergeGeometries([box(PITCH * 0.24, THICK * 0.55, w, [0, THICK * 0.27, 0]), ...[-1, 1].map(s => box(PITCH * 0.62, THICK * 0.4, 0.12, [0, THICK * 0.2, s * (w / 2 - 0.06)]))])!; });
const skin = (color: string, roughness: number, metalness = 0) => muddy(new THREE.MeshStandardMaterial({ color, roughness, metalness }));
const LOOKS = { plate: skin('#3f464d', 0.62, 0.25), rib: skin('#616b73', 0.5, 0.3), mark: skin('#ffc22e', 0.45) };

/** A running track, drawn link by link. */
export class TrackView {
  group = new THREE.Group(); private plates: THREE.InstancedMesh; private ribs: THREE.InstancedMesh; private marks: THREE.InstancedMesh; private count: number; private own = false; private dyed = -1;
  readonly part: Part; readonly seq: number[]; private a: number; private h: 0 | 2; private at: number; private sag: boolean[];
  private M = new THREE.Matrix4(); private S: Spot = { x: 0, y: 0, nx: 0, ny: 0 };
  constructor(part: Part, { at, loop, seq, rings }: Pick<Course, 'at' | 'loop' | 'seq' | 'rings'>) {
    const { a, h } = planeOf(part), half = halfOf(part); this.part = part; this.seq = seq; this.a = a; this.h = h; this.at = at; this.count = Math.max(8, Math.round(loop.length / PITCH / MARK) * MARK || 8);
    const make = (g: THREE.BufferGeometry, m: THREE.Material, n: number) => { const o = new THREE.InstancedMesh(g, m, n); o.frustumCulled = false; o.receiveShadow = true; this.group.add(o); return o; };
    this.plates = make(plate(half), LOOKS.plate, this.count); this.plates.castShadow = true; this.ribs = make(rib(half), LOOKS.rib, this.count); this.marks = make(rib(half), LOOKS.mark, Math.ceil(this.count / MARK)); this.sag = loop.pieces.map(p => !p.r && p.ny > 0.8);
    this.lay(rings, 0);
  }
  /** Lay it round its wheels wherever they are, in the order `seq` gives for these `rings`: a machine lists them in another order than the bench does. `travel` is how far it has run; at `speed` the ribs melt together, as they do for the eye. */
  lay(rings: Ring[], travel: number, speed = 0, seq = this.seq) {
    const { pieces, length } = lay(rings, seq), n = this.count, step = length / n, { M, S, a, h, at } = this, e = M.elements, z = h === 0 ? -1 : 1, blur = smooth(7, 24, Math.abs(speed)), tall = 1 - 0.55 * blur; let p = 0, r = 0, m = 0;
    if (blur && !this.own) { this.own = true; for (const o of [this.plates, this.ribs, this.marks]) o.material = muddy((o.material as THREE.Material).clone()); }
    if (this.own && this.dyed < 0) { (this.ribs.material as THREE.MeshStandardMaterial).color.copy(LOOKS.rib.color).lerp(LOOKS.plate.color, blur * 0.9); (this.marks.material as THREE.MeshStandardMaterial).color.copy(LOOKS.mark.color).lerp(LOOKS.plate.color, smooth(40, 90, Math.abs(speed)) * 0.8); }
    // Links are numbered along the track from where it began, so a mark stays on its own link.
    const first = ((travel / step) % n + n) % n, whole = Math.floor(first), part = (first - whole) * step;
    for (let i = 0; i < n; i++) {
      const s = i * step + part; while (p < pieces.length - 1 && s >= pieces[p].s + pieces[p].len) p++; const q = pieces[p], k = q.len > 1e-6 ? Math.min(1, (s - q.s) / q.len) : 0; on(q, k, S);
      const drop = this.sag[p] ? Math.min(0.16, q.len * q.len * 0.006) * 4 * k * (1 - k) : 0, link = (((i - whole) % n) + n) % n, tx = -S.ny, ty = S.nx;
      e.fill(0); e[h] = tx; e[1] = ty; e[4 + h] = S.nx; e[5] = S.ny; e[8 + a] = z; e[12 + a] = at; e[12 + h] = S.x; e[13] = S.y - drop; e[15] = 1; this.plates.setMatrixAt(i, M);
      if (tall < 1) { e[4 + h] *= tall; e[5] *= tall; } if (link % MARK) this.ribs.setMatrixAt(r++, M); else this.marks.setMatrixAt(m++, M);
    }
    this.ribs.count = r; this.marks.count = m; for (const o of [this.plates, this.ribs, this.marks]) o.instanceMatrix.needsUpdate = true;
  }
  /** Lay a colour over it for how hard it is loaded, or none. */
  dye(c: THREE.Color | null) {
    if (!c && this.dyed < 0) return; if (!this.own) { this.own = true; for (const o of [this.plates, this.ribs, this.marks]) o.material = muddy((o.material as THREE.Material).clone()); }
    if (c) { for (const o of [this.plates, this.ribs]) (o.material as THREE.MeshStandardMaterial).color.copy(c); this.dyed = 1; } else { (this.plates.material as THREE.MeshStandardMaterial).color.copy(LOOKS.plate.color); (this.ribs.material as THREE.MeshStandardMaterial).color.copy(LOOKS.rib.color); this.dyed = -1; }
  }
  dispose() { this.group.removeFromParent(); for (const o of [this.plates, this.ribs, this.marks]) { o.dispose(); if (this.own) (o.material as THREE.Material).dispose(); } }
}

/** The track as it would lie on these parts, or null when it has no wheels there. */
export function fitTrack(part: Part, parts: Part[]): TrackView | null { const c = courseOf(part, parts); return c && new TrackView(part, c); }

const P = new THREE.Vector3(), Q = new THREE.Quaternion();
/** Run every track round its wheels, wherever suspension has put them. `groups` are the pieces of the machine on the move, or null on the bench. */
export function runTracks(m: Machine, views: Map<number, View>, angle: number[], groups: THREE.Object3D[] | null, live: { track: { part: Part }; speed: number; pull: number }[] = [], tint: (uid: number) => THREE.Color | null = () => null) {
  for (const t of m.tracks) {
    const v = views.get(t.part.uid)?.track; if (!v) continue; const { h, way } = planeOf(t.part), home = groups?.[t.body];
    v.group.visible = !(groups && t.why); if (!v.group.visible) continue;
    const rings = t.on.map((p, i): Ring => {
      const g = views.get(p.uid)?.group; if (!g || !groups) return t.rings[i]; P.copy(g.position); const b = m.bodyOf.get(p.uid)!;
      if (b !== t.body && home) { const o = groups[b]; P.applyQuaternion(o.quaternion).add(o.position).sub(home.position).applyQuaternion(Q.copy(home.quaternion).invert()); }
      return { x: h === 0 ? P.x : P.z, y: P.y, r: rollRadius(p) };
    });
    v.lay(rings, angle[m.shaft(t.on[0].uid, 0)] * rollRadius(t.on[0]) * way, live.find(x => x.track.part === t.part)?.speed ?? 0, t.seq); v.dye(tint(t.part.uid));
  }
}

/** Picture for the parts tray. */
export function trackIcon(to: THREE.Object3D, wheel: () => THREE.Object3D) {
  const rings: Ring[] = [{ x: -1.5, y: 0, r: 1 }, { x: 1.5, y: 0, r: 1 }], part = { uid: 0, id: 'track', pos: [0, 0, 0], rot: 0, n: 1, color: 0, channel: 'drive', spin: 'auto', tune: 0 } as Part, seq = [0, 1], v = new TrackView({ ...part }, { at: 0, rings, seq, loop: lay(rings, seq) }); to.add(v.group);
  for (const r of rings) { const o = wheel(); o.position.set(0, 0, r.x); to.add(o); }
}
