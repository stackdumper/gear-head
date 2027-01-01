import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { PartSpec } from './build.ts';
import type { V3 } from './math.ts';
import { clamp, len, sub } from './math.ts';
import type { View } from './meshes.ts';
import type { Sim } from './sim.ts';
import { groundAt } from './world.ts';
import type { Aim, Line } from './works.ts';
import { ROPE, SLACK, travelOf } from './workparts.ts';

/** What winches, ropes, pistons and grabbers look like, on the bench and at work. */
type Geo = THREE.BufferGeometry;
const mats = new Map<string, THREE.Material>();
const mat = (color: string, roughness = 0.34, metalness = 0) => { const k = `${color}${roughness}${metalness}`; let m = mats.get(k); if (!m) mats.set(k, m = new THREE.MeshStandardMaterial({ color, roughness, metalness })); return m; };
const IRON = () => mat('#4b545c', 0.4, 0.25), DARK = () => mat('#2f353b', 0.5), STEEL = () => mat('#b9c0c4', 0.3, 0.7), YELLOW = () => mat('#ffc22e'), RED = () => mat('#d9483b'), BLUE = () => mat('#3d7ea6'), WOUND = () => mat('#cdb588', 0.85);
const join = (...g: Geo[]) => mergeGeometries(g.map(x => { const y = x.index ? x.toNonIndexed() : x; for (const a of Object.keys(y.attributes)) if (!['position', 'normal', 'uv'].includes(a)) y.deleteAttribute(a); return y; }))!;
const box = (x: number, y: number, z: number, at: V3 = [0, 0, 0], r = 0.05) => new RoundedBoxGeometry(x, y, z, 2, r).translate(...at);
/** Cylinder along X, or along Z. */
const rod = (r: number, l: number, at: V3 = [0, 0, 0], seg = 24, r2 = r) => new THREE.CylinderGeometry(r2, r, l, seg).rotateZ(-Math.PI / 2).translate(...at);
const bar = (r: number, l: number, at: V3 = [0, 0, 0], seg = 24) => new THREE.CylinderGeometry(r, r, l, seg).rotateX(Math.PI / 2).translate(...at);
const ring = (r: number, t: number, x: number) => new THREE.TorusGeometry(r, t, 10, 26).rotateY(Math.PI / 2).translate(x, 0, 0);
const turns = (n: number, r: number, long: number) => Array.from({ length: n }, (_, i) => new THREE.TorusGeometry(r, long / n / 2, 6, 24).translate(0, 0, (i + 0.5) * (long / n) - long / 2));

export interface WorkParts { /** the drum of a winch, which turns about its own Z */ reel?: THREE.Object3D; jaws?: THREE.Object3D[]; lamp?: THREE.MeshStandardMaterial; rope?: RopeView }

/** Draws the part if it is one of these. `head` makes a group that moves with the yellow face, `spin` one that turns with the shaft. */
export function workView(p: PartSpec, v: View, mesh: (g: Geo, m: THREE.Material, to?: THREE.Object3D) => THREE.Mesh, geo: (k: string, make: () => Geo) => Geo, head: () => THREE.Object3D, spin: () => THREE.Object3D): boolean {
  switch (p.id) {
    case 'winch': {
      mesh(geo('winch', () => join(box(1.0, 0.9, 0.94, [-0.02, 0, 0], 0.12), ...[-1, 1].map(s => box(0.98, 0.94, 0.12, [0.98, 0, s * 0.41], 0.05)), box(0.12, 0.2, 0.9, [1.42, 0.37, 0], 0.03), box(0.12, 0.2, 0.9, [1.42, -0.37, 0], 0.03))), BLUE());
      mesh(geo('winchfins', () => join(...[-0.3, -0.1, 0.1, 0.3].map(x => box(0.09, 0.96, 0.8, [x, 0, 0], 0.03)), bar(0.2, 1, [0.98, 0, 0], 18))), IRON());
      const reel = new THREE.Group(); reel.position.set(0.98, 0, 0); v.group.add(reel); mesh(geo('winchreel', () => join(...turns(6, 0.27, 0.62))), WOUND(), reel); mesh(geo('winchcheeks', () => join(...[-1, 1].flatMap(s => [bar(0.38, 0.05, [0, 0, s * 0.33], 28), ...[0, 1, 2].map(i => box(0.09, 0.3, 0.03, [0, 0.2, s * 0.365], 0.01).rotateZ((i / 3) * Math.PI * 2))]))), STEEL(), reel);
      mesh(geo('winchmouth', () => join(ring(0.2, 0.075, 1.46), box(0.1, 0.16, 0.86, [1.4, 0, 0.0], 0.03).translate(-0.02, 0, 0))), YELLOW()); v.work = { reel }; return true;
    }
    case 'drum': {
      const s = spin(); mesh(geo('drumframe', () => join(...[-1, 1].flatMap(e => [box(0.12, 0.94, 0.94, [e * 0.41, 0, 0], 0.05)]), ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([y, z]) => rod(0.06, 0.9, [0, y * 0.39, z * 0.39], 10)))), BLUE());
      mesh(geo('drumreel', () => join(...turns(6, 0.27, 0.6)).rotateY(Math.PI / 2)), WOUND(), s); mesh(geo('drumcheeks', () => join(...[-1, 1].map(e => rod(0.38, 0.05, [e * 0.32, 0, 0], 28)), rod(0.15, 0.98, [0, 0, 0], 6), ...[-1, 1].flatMap(e => [0, 1, 2].map(i => box(0.03, 0.28, 0.09, [e * 0.35, 0.2, 0], 0.01).rotateX((i / 3) * Math.PI * 2))))), YELLOW(), s); return true;
    }
    case 'piston': {
      const far = travelOf(p), h = head();
      mesh(geo('piston', () => join(rod(0.43, 2.5, [0.98, 0, 0], 30), box(0.5, 0.94, 0.94, [-0.24, 0, 0], 0.1), box(0.3, 0.92, 0.92, [2.22, 0, 0], 0.08))), RED()); mesh(geo('pistonpipes', () => join(rod(0.07, 2.1, [1, 0.4, 0.3], 10), rod(0.07, 0.5, [0, 0.4, -0.3], 10), ring(0.44, 0.045, 0.35), ring(0.44, 0.045, 1.7))), DARK());
      mesh(geo(`pistonrod${far}`, () => rod(0.2, far + 0.5, [2.3 - far / 2, 0, 0], 20)), STEEL(), h); mesh(geo('pistonface', () => join(box(0.16, 0.92, 0.92, [2.42, 0, 0], 0.05), rod(0.3, 0.14, [2.32, 0, 0], 20))), YELLOW(), h);
      mesh(geo(`pistonmarks${far}`, () => join(...Array.from({ length: Math.floor(far) }, (_, i) => ring(0.2, 0.018, 2.2 - i - 1 + 0.3)))), RED(), h); return true; // one ring for every stud it can go
    }
    case 'grabber': {
      mesh(geo('grabber', () => join(box(0.56, 0.94, 0.94, [-0.2, 0, 0], 0.1), box(0.3, 0.3, 0.8, [0.18, 0, 0], 0.05))), IRON()); mesh(geo('grabberplate', () => box(0.1, 0.86, 0.86, [-0.46, 0, 0], 0.03)), YELLOW());
      const lamp = new THREE.MeshStandardMaterial({ color: '#8d979c', roughness: 0.4 }); lamp.userData.own = true; mesh(geo('grabberlamp', () => join(...[-1, 1].map(s => box(0.24, 0.12, 0.04, [-0.2, 0, s * 0.47], 0.015)))), lamp);
      const jaws = [1, -1].map(s => { const j = new THREE.Group(); j.position.set(0.12, s * 0.28, 0); v.group.add(j); mesh(geo(`jaw${s}`, () => join(...[-0.3, 0, 0.3].flatMap(z => [box(0.5, 0.15, 0.17, [0.2, s * 0.12, z], 0.04).rotateZ(0), box(0.16, 0.34, 0.15, [0.46, s * 0.02, z], 0.04), box(0.2, 0.1, 0.12, [0.5, s * -0.14, z], 0.03)]), bar(0.1, 0.84, [0, 0, 0], 14))), STEEL(), j); return j; }); v.work = { jaws, lamp }; gape(v.work, 1); return true;
    }
    case 'rope': { const r = new RopeView(), to: V3 = p.to ?? [0, 1.8, 2]; v.group.position.set(0, 0, 0); v.group.quaternion.identity(); v.group.add(r.group); const a: V3 = [p.pos[0], p.pos[1] + 0.5, p.pos[2]]; r.lay(a, [a[0] + to[0], a[1] + to[1], a[2] + to[2]], len(to) * (SLACK[p.tune ?? 0] - 1), 0, -1e3); v.work = { rope: r }; return true; }
  }
  return false;
}
/** Jaws from closed, 0, to wide open, 1. */
function gape(w: WorkParts, open: number) { w.jaws?.forEach((j, i) => { j.rotation.z = (i ? -1 : 1) * (open * 0.55 - 0.12); }); }

const SEG = 18, SIDES = 6, THICK = 0.085, P = new THREE.Vector3(), T = new THREE.Vector3(), U = new THREE.Vector3(), W = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0), HEMP = new THREE.Color('#d9bf8c'), HOT = new THREE.Color('#d9381e');
/** One rope: straight while it is pulled, and in a bow while it is slack. It turns red when it is close to snapping. */
export class RopeView {
  group = new THREE.Group(); hook = new THREE.Group(); private g = new THREE.BufferGeometry(); private m = new THREE.MeshStandardMaterial({ color: '#d9bf8c', roughness: 0.85 }); private at = new Float32Array((SEG + 1) * SIDES * 3); private up = new Float32Array((SEG + 1) * SIDES * 3);
  constructor(hooked = false) {
    this.m.userData.own = true; const ix: number[] = []; for (let i = 0; i < SEG; i++) for (let k = 0; k < SIDES; k++) { const a = i * SIDES + k, b = i * SIDES + (k + 1) % SIDES; ix.push(a, a + SIDES, b, b, a + SIDES, b + SIDES); }
    this.g.setAttribute('position', new THREE.BufferAttribute(this.at, 3)).setAttribute('normal', new THREE.BufferAttribute(this.up, 3)).setIndex(ix); const o = new THREE.Mesh(this.g, this.m); o.castShadow = true; o.frustumCulled = false; this.group.add(o);
    if (hooked) { const own = new THREE.MeshStandardMaterial({ color: '#b9c0c4', roughness: 0.3, metalness: 0.7 }); own.userData.own = true; const k = new THREE.Mesh(join(new THREE.TorusGeometry(0.17, 0.06, 8, 18, Math.PI * 1.5).rotateZ(-2.2), new THREE.SphereGeometry(0.1, 10, 8).translate(-0.2, 0.1, 0)), own); k.castShadow = true; this.hook.add(k); this.group.add(this.hook); }
  }
  dispose() { this.group.removeFromParent(); this.g.dispose(); this.m.dispose(); }
  /** `slack` is how much longer it is than the way from a to b, `load` how close it is to snapping, and `floor` what it cannot hang below. */
  lay(a: V3, b: V3, slack: number, load: number, floor: number | ((x: number, z: number) => number) = -1e3) {
    const d = Math.max(0.05, len(sub(b, a))), sag = Math.min(12, Math.sqrt(Math.max(0, 0.375 * d * Math.min(slack, 6)))), low = (x: number, z: number) => (typeof floor === 'number' ? floor : floor(x, z)) + THICK, at = (i: number, out: THREE.Vector3) => { const t = i / SEG, y = a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), x = a[0] + (b[0] - a[0]) * t, z = a[2] + (b[2] - a[2]) * t; return out.set(x, sag > 0.02 && i && i < SEG ? Math.max(y, Math.min(low(x, z), a[1] + (b[1] - a[1]) * t)) : y, z); };
    for (let i = 0; i <= SEG; i++) {
      at(Math.min(SEG, i + 1), T).sub(at(Math.max(0, i - 1), W)).normalize(); at(i, P); U.crossVectors(T, Math.abs(T.y) < 0.95 ? UP : RIGHT).normalize(); W.crossVectors(T, U);
      for (let k = 0; k < SIDES; k++) { const c = Math.cos((k / SIDES) * 6.2832), s = Math.sin((k / SIDES) * 6.2832), o = (i * SIDES + k) * 3; for (const [j, x] of (['x', 'y', 'z'] as const).entries()) { const n = U[x] * c + W[x] * s; this.up[o + j] = n; this.at[o + j] = P[x] + n * THICK; } }
    }
    this.g.attributes.position.needsUpdate = this.g.attributes.normal.needsUpdate = true; this.m.color.lerpColors(HEMP, HOT, clamp((load - 0.45) / 0.5, 0, 1));
    this.hook.position.set(...b); this.hook.quaternion.setFromUnitVectors(RIGHT, T.set(a[0] - b[0], a[1] - b[1], a[2] - b[2]).normalize());
  }
}

/** Everything of these parts that moves while driving: ropes, hooks, drums and jaws, and the ring round what U would hook onto. */
export class WorkView {
  /** What each free winch aims at now. */ aims: Aim[] = []; private lines = new Map<number, RopeView>(); private due = 0; private open = new Map<number, number>(); private scene: THREE.Scene; private mark: THREE.Group; private rim: THREE.MeshBasicMaterial;
  constructor(scene: THREE.Scene) {
    this.scene = scene; this.mark = new THREE.Group(); this.rim = new THREE.MeshBasicMaterial({ color: '#ffc22e', depthTest: false, transparent: true, opacity: 0.95 }); for (const [r, t] of [[0.62, 0.07], [0.2, 0.05]]) { const o = new THREE.Mesh(new THREE.TorusGeometry(r, t, 8, 36), this.rim); o.renderOrder = 8; this.mark.add(o); } this.mark.visible = false; scene.add(this.mark);
  }
  /** For pictures without helper lines. */ get objects() { return [this.mark]; }
  clear() { for (const l of this.lines.values()) l.dispose(); this.lines.clear(); this.open.clear(); this.aims = []; this.mark.visible = false; }
  /** Look again at what is in reach, right now. */
  look(sim: Sim, ray: { o: V3; d: V3 } | null) { this.due = 0.12; this.aims = sim.works.aims(ray); return this.aims; }
  update(dt: number, sim: Sim, views: Map<number, View>, bodies: THREE.Object3D[], ray: { o: V3; d: V3 } | null, camera: THREE.Camera, clock: number) {
    const { works } = sim, { alpha } = sim, seen = new Set<number>(); if (!works.any) { if (this.lines.size) this.clear(); return; }
    const from = (l: Line): V3 => P.set(...l.at).applyQuaternion(bodies[l.body].quaternion).add(bodies[l.body].position).toArray(), end = (l: Line): V3 => { const e = l.end!; if (e.own >= 0) return P.set(...e.at).applyQuaternion(bodies[e.own].quaternion).add(bodies[e.own].position).toArray(); const p = works.spot(e), v = e.body?.linvel(); return v ? [p[0] - v.x * (1 - alpha) / 120, p[1] - v.y * (1 - alpha) / 120, p[2] - v.z * (1 - alpha) / 120] : p; }; // drawn between two steps, like the machine
    for (const l of works.lines) {
      const w = views.get(l.part.uid)?.work; if (w?.reel) w.reel.rotation.z = -l.wound / 0.3; if (!l.end) continue; const uid = (l.rope ?? l.part).uid; seen.add(uid); let r = this.lines.get(uid); if (!r) { this.lines.set(uid, r = new RopeView(!l.rope)); this.scene.add(r.group); }
      const a = from(l), b = end(l); r.lay(a, b, l.pull > 5 ? 0 : l.out - len(sub(b, a)), l.pull / (ROPE.hold * Math.min(2.5, works.strength)), groundAt);
    }
    for (const [u, r] of this.lines) if (!seen.has(u)) { r.dispose(); this.lines.delete(u); }
    for (const j of works.jaws) {
      const w = views.get(j.part.uid)?.work; if (!w) continue; const was = this.open.get(j.part.uid) ?? 1, now = was + clamp((j.end ? 0 : 1) - was, -dt * 7, dt * 4); this.open.set(j.part.uid, now); gape(w, now);
      if (this.due <= dt) { const can = !j.end && !!works.within(j); w.lamp!.color.set(j.end ? '#4f9d69' : can ? '#ffc22e' : '#8d979c'); w.lamp!.emissive.set(j.end ? '#1d6b3a' : can ? '#b07800' : '#000000'); }
    }
    this.due -= dt; if (this.due <= 0) this.look(sim, ray); const a = this.aims[0]; this.mark.visible = !!a && !a.line.end; if (!a) return;
    this.mark.position.set(...a.at); this.mark.quaternion.copy(camera.quaternion); this.mark.scale.setScalar((1 + 0.08 * Math.sin(clock * 5)) * clamp(camera.position.distanceTo(this.mark.position) / 28, 0.6, 3)); this.rim.color.set(a.holds < 5000 ? '#ff8a3c' : '#ffc22e');
  }
}
