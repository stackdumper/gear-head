import * as THREE from 'three';
import { bevelled } from './bodyview.ts';
import { modelOf } from './body.ts';
import type { PartSpec } from './build.ts';
import type { Draw } from './gunview.ts';
import { BRASS, DARK, GREY, IRON, RED, STEEL, YELLOW, bolts, box, join, ring, rod } from './gunview.ts';
import type { V3 } from './math.ts';
import { ROTS, norm, qrot } from './math.ts';
import { NOZZLES, wideOf } from './rocketparts.ts';
import type { Jet, Rockets } from './rockets.ts';
import { middle } from './rockets.ts';
import { groundAt } from './world.ts';
import type { Sim } from './sim.ts';

/** What the parts of a rocket look like, and what is seen of a flight: flames, where they strike, parachutes and leaking fuel. */
const lathe = (points: [number, number][], seg = 32) => new THREE.LatheGeometry(points.map(([r, x]) => new THREE.Vector2(r, x)), seg).rotateZ(-Math.PI / 2);
/** The round nose of a warhead, from where it stands on its motor to its tip. */
const nose = (r: number, from: number, to: number) => lathe([[0, from], ...Array.from({ length: 11 }, (_, i, t = i / 10): [number, number] => [r * Math.sqrt(1 - t * t * 0.995), from + 0.02 + (to - from) * t]), [0, to]]);
/** A bell that is open behind, from its mouth at `at` to its throat. */
const bell = (mouth: number, throat: number, at: number, to: number) => { const n = 8, r = (t: number) => throat + (mouth - throat) * (1 - t) ** 0.62, side = Array.from({ length: n + 1 }, (_, i) => i / n); return lathe([[0, to - 0.02], ...[...side].reverse().map((t): [number, number] => [r(t) * 0.88, at + (to - 0.02 - at) * t]), ...side.map((t): [number, number] => [r(t), at + (to - at) * t]), [0, to]], 36); };
const MOUTH: Record<string, number> = { smallnozzle: 0.31, nozzle: 0.46, bignozzle: 1.4, hugenozzle: 2.36 };
export function rocketPart(p: PartSpec, color: THREE.Material, { mesh, geo }: Draw): boolean {
  switch (p.id) {
    case 'tank': case 'widetank': {
      const w = wideOf(p), e = (w - 1) / 2, r = w / 2, k = w > 1 ? 2 : 1, id = `tank${w}${p.n}`; mesh(geo(id, () => bevelled(modelOf(p).skin, 0.05 * k).shape), color);
      const rings = p.n > 1 ? [-0.5 + 0.16 * k, p.n - 0.5 - 0.16 * k, ...Array.from({ length: Math.max(0, Math.ceil(p.n / (2 + k)) - 1) }, (_, i, a = Math.ceil(p.n / (2 + k))) => -0.5 + ((i + 1) / a) * p.n)] : [0]; mesh(geo(`${id}rings`, () => join(...rings.map(x => ring(r - 0.005, 0.03 * k, x).translate(0, e, e)))), STEEL());
      mesh(geo(`${id}pipe`, () => join(...[0, 1].map(i => rod(0.045 * k, p.n - 0.14, [(p.n - 1) / 2, r + 0.005, 0], 8).rotateX(i * Math.PI + Math.PI / 4).translate(0, e, e)))), BRASS()); return true;
    }
    case 'nosecone': { const w = wideOf(p), e = (w - 1) / 2; mesh(geo(`cone${w}${p.n}`, () => bevelled(modelOf(p).skin, 0.01).shape), color); mesh(geo(`conering${w}`, () => ring(w / 2 - 0.02, 0.03 * Math.sqrt(w), -0.44).translate(0, e, e)), STEEL()); return true; }
    case 'booster': {
      const w = wideOf(p), n = p.n, e = (w - 1) / 2, r = w / 2, k = Math.sqrt(w), b = Math.min(0.28 * k, n * 0.3), back = -0.5, front = n - 0.5, id = `solid${w}${n}`, off = (g: THREE.BufferGeometry) => g.translate(0, e, e);
      mesh(geo(`${id}case`, () => off(rod(r * 0.97, n - b - 0.06, [(back + front + b - 0.06) / 2, 0, 0], 36))), CREAMY()); mesh(geo(`${id}bell`, () => off(bell(r * 0.8, r * 0.4, back + 0.01, back + b + 0.02))), DARK());
      mesh(geo(`${id}bands`, () => off(join(...[back + b + 0.06 * k, front - 0.16 * k].map(x => ring(r * 0.965, 0.045 * k, x))))), RED()); mesh(geo(`${id}face`, () => off(join(rod(r * 0.8, 0.07, [front - 0.035, 0, 0], 30), ring(r * 0.8, 0.05 * k, front - 0.03)))), YELLOW());
      mesh(geo(`${id}arrow`, () => off(join(...[0, 1, 2, 3].map(i => join(new THREE.ConeGeometry(0.13 * k, 0.26 * k, 3).rotateZ(-Math.PI / 2).scale(1, 0.12, 1).translate((back + b + front) / 2 + 0.15 * k, r * 0.97, 0), box(0.3 * k, 0.03, 0.09 * k, [(back + b + front) / 2 - 0.1 * k, r * 0.97, 0], 0.01)).rotateX((i * Math.PI) / 2))))), RED()); return true;
    }
    case 'smallnozzle': case 'nozzle': case 'bignozzle': case 'hugenozzle': {
      const { wide: w, long: n } = NOZZLES[p.id], r = w / 2, front = n - 0.5, k = Math.sqrt(w), plate = 0.16 * k, mouth = MOUTH[p.id], swings = !!p.tune, top = front - plate - (w > 1 ? 0.3 * k : 0.06);
      const m0 = mesh(geo(`${p.id}plate`, () => join(rod(r * 0.95, plate, [front - plate / 2 - 0.01, 0, 0], 36), ...(w > 1 ? [rod(r * 0.45, 0.34 * k, [front - plate - 0.15 * k, 0, 0], 30), ...[0, 1, 2, 3].map(i => rod(0.19 * k, 0.36 * k, [front - plate - 0.16 * k, r * 0.62, 0], 18).rotateX((i * Math.PI) / 2))] : []))), IRON()); mesh(geo(`${p.id}face`, () => join(ring(r * 0.76, 0.05 * k, front - 0.03), ...(w > 1 ? [ring(r * 0.4, 0.05 * k, front - 0.03)] : []))), YELLOW());
      const o = new THREE.Group(); o.name = 'bell'; o.position.x = top; m0.parent!.add(o); mesh(geo(`${p.id}bell`, () => bell(mouth, mouth * 0.36, -0.49 - top, 0.04)), p.id === 'smallnozzle' ? STEEL() : DARK(), o);
      mesh(geo(`${p.id}hoops`, () => { const l = -0.49 - top; return join(...(w > 1 ? [0.06, 0.3, 0.55] : [0.05]).map(t => ring((mouth * 0.36 + mouth * 0.64 * (1 - t) ** 0.62) * 1.005, 0.03 * k, l * (1 - t)))); }), p.id === 'smallnozzle' ? BRASS() : STEEL(), o);
      if (swings) mesh(geo(`${p.id}rams`, () => join(...[0, 1, 2, 3].map(i => rod(0.05 * k, (top + 0.5) * 0.66, [0, 0, 0], 10).rotateZ(-0.22).translate(top - (top + 0.5) * 0.28, mouth * 0.86, 0).rotateX((i * Math.PI) / 2 + Math.PI / 4)))), RED()); return true;
    }
    case 'chute': mesh(geo('chutecan', () => join(rod(0.47, 0.8, [-0.08, 0, 0], 32), rod(0.49, 0.1, [-0.44, 0, 0], 32))), color); mesh(geo('chutelid', () => join(rod(0.47, 0.13, [0.41, 0, 0], 32), ring(0.46, 0.035, 0.33))), YELLOW()); mesh(geo('chutemark', () => join(...[0, 1, 2, 3].map(i => box(0.44, 0.03, 0.2, [-0.06, 0.465, 0], 0.01).rotateX((i * Math.PI) / 2)))), RED()); return true;
    case 'warhead': mesh(geo('warhead', () => nose(0.44, -0.2, 0.5)), RED()); mesh(geo('warheadbase', () => join(rod(0.44, 0.3, [-0.34, 0, 0], 32), ring(0.44, 0.03, -0.2))), GREY()); mesh(geo('warheadtip', () => rod(0.1, 0.16, [0.46, 0, 0], 16, 0.05)), YELLOW()); return true;
    case 'bigwarhead': mesh(geo('bigwarhead', () => nose(1.42, -0.1, 1.5)), RED()); mesh(geo('bigwarheadbase', () => join(rod(1.42, 0.4, [-0.29, 0, 0], 40), ring(1.42, 0.07, -0.08), ...bolts(1.36, -0.3))), GREY()); mesh(geo('bigwarheadtip', () => rod(0.26, 0.3, [1.42, 0, 0], 20, 0.12)), YELLOW()); return true;
    case 'fin': {
      const n = p.n, blade = () => { const s = new THREE.Shape(); s.moveTo(-0.5, -0.46); s.lineTo(-0.5, 0.46); s.lineTo(n - 0.56, 0.3 + 0.1 / n); s.lineTo(n - 0.56, -0.3); s.closePath(); return new THREE.ExtrudeGeometry(s, { depth: 0.06, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 }).translate(0, 0, -0.03).rotateX(Math.PI / 2); };
      mesh(geo(`fin${n}`, blade), color); mesh(geo('finfoot', () => box(0.14, 0.24, 0.96, [-0.43, 0, 0], 0.05)), IRON()); mesh(geo(`finrib${n}`, () => rod(0.05, n - 0.1, [(n - 1) / 2, 0, 0], 10, 0.03)), STEEL()); return true;
    }
  }
  return false;
}
const CREAMY = () => cream ??= new THREE.MeshStandardMaterial({ color: '#f1e9d6', roughness: 0.36 }); let cream: THREE.Material | null = null;

const bells = new WeakMap<THREE.Object3D, THREE.Object3D | null>(), TILT = new THREE.Quaternion(), AHEAD = new THREE.Vector3(1, 0, 0), WAY = new THREE.Vector3();
/** Turns the bell of every swivelling nozzle the way it blows. */
export function swingBells(r: Rockets, view: (uid: number) => THREE.Object3D | undefined) {
  for (const q of r.motors) { const t = r.tilt.get(q.part.uid), o = t && view(q.part.uid); if (!o) continue; let b = bells.get(o); if (b === undefined) bells.set(o, b = o.getObjectByName('bell') ?? null); if (!b) continue; const R = ROTS[q.part.rot]; WAY.set(1, t[0] * R[1][0] + t[1] * R[1][1] + t[2] * R[1][2], t[0] * R[2][0] + t[1] * R[2][1] + t[2] * R[2][2]).normalize(); b.quaternion.copy(TILT.setFromUnitVectors(AHEAD, WAY)); }
}

const MOST = 40, CANOPIES = 16, M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), D = new THREE.Vector3(), HOT = new THREE.Color('#ffb02e'), CORE = new THREE.Color('#fff6c8'), GLOW = new THREE.Color('#ffcf63'), TIP = new THREE.Color('#f07f22');
/** One jet as it is drawn: where it comes out, which way it blows, how wide it is and how hard it burns; and where it strikes something. */
export interface Plume { at: V3; dir: V3; big: boolean; wide: number; level: number; lick: Jet['lick']; uid: number }
const lay = (sim: Sim, body: number, l: V3, alpha: number): V3 => { const b = sim.pose(body), a = sim.prev[body] ?? b, at = qrot(b.q, l); return [0, 1, 2].map(i => a.p[i] + (b.p[i] - a.p[i]) * alpha + at[i]) as V3; };
/** Flames behind the motors and open parachutes, in three draw calls. The flames swell and sink slowly, and never flicker. */
export class FlameView {
  private o: THREE.InstancedMesh; private cloth: THREE.InstancedMesh; private cords: THREE.InstancedMesh; private clock = 0; /** parachutes that have nothing to hold any more sink down */ private slack = new Map<number, number>();
  constructor(scene: THREE.Scene) {
    const many = (g: THREE.BufferGeometry, m: THREE.Material, n: number) => { const o = new THREE.InstancedMesh(g, m, n); o.count = 0; o.visible = o.matrixAutoUpdate = o.frustumCulled = false; scene.add(o); return o; };
    const fire = lathe([[0, 0], [0.75, 0], [0.95, 0.08], [1, 0.2], [0.9, 0.42], [0.62, 0.7], [0.3, 0.9], [0, 1]], 14), N = fire.attributes.position.count, heat = new Float32Array(N * 3), W = new THREE.Color(); for (let i = 0; i < N; i++) { const t = fire.attributes.position.getX(i); (t < 0.25 ? W.copy(CORE).lerp(GLOW, t * 4) : t < 0.6 ? W.copy(GLOW).lerp(HOT, (t - 0.25) / 0.35) : W.copy(HOT).lerp(TIP, (t - 0.6) / 0.4)).toArray(heat, i * 3); } fire.setAttribute('color', new THREE.BufferAttribute(heat, 3));
    this.o = many(fire, new THREE.MeshBasicMaterial({ fog: false, vertexColors: true, transparent: true, opacity: 0.94 }), MOST * 2);
    const dome = new THREE.SphereGeometry(1, 24, 7, 0, Math.PI * 2, 0, 1.25).toNonIndexed(), n = dome.attributes.position.count, c = new Float32Array(n * 3), a = new THREE.Color('#d9483b'), b = new THREE.Color('#fbf3e2'); for (let i = 0; i < n; i += 3) { let x = 0, z = 0; for (let k = 0; k < 3; k++) { x += dome.attributes.position.getX(i + k); z += dome.attributes.position.getZ(i + k); } const q = Math.floor(((Math.atan2(z, x) / Math.PI + 1) / 2) * 8) % 2 ? a : b; for (let k = 0; k < 3; k++) q.toArray(c, (i + k) * 3); }
    dome.setAttribute('color', new THREE.BufferAttribute(c, 3)); this.cloth = many(dome, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }), CANOPIES); this.cloth.castShadow = true;
    const low = Math.cos(1.25), wide = Math.sin(1.25), line = (t: number) => { const to = new THREE.Vector3(Math.cos(t) * wide, low, Math.sin(t) * wide), from = new THREE.Vector3(0, -2.1, 0), l = to.clone().sub(from); return new THREE.CylinderGeometry(0.012, 0.012, l.length(), 4).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, l.clone().normalize())).translate((to.x + from.x) / 2, (to.y + from.y) / 2, (to.z + from.z) / 2); };
    this.cords = many(join(...Array.from({ length: 8 }, (_, i) => line((i / 8) * Math.PI * 2))), new THREE.MeshBasicMaterial({ color: '#5c6468' }), CANOPIES);
  }
  /** Says where every jet is in this picture, for the smoke and the ear. */
  update(dt: number, sim: Sim, r: Rockets, alpha: number): Plume[] {
    this.clock += dt; const out: Plume[] = []; let n = 0; const show = (o: THREE.InstancedMesh, k: number) => { if (!k && !o.count) return; o.count = k; o.visible = k > 0; o.instanceMatrix.needsUpdate = true; };
    for (const j of r.jets().slice(0, MOST)) {
      const p = lay(sim, j.body, j.at, alpha), d = qrot(sim.pose(j.body).q, j.dir), dir: V3 = [-d[0], -d[1], -d[2]], wide = j.wide * 0.4, strong = Math.sqrt(j.thrust / (200 * j.wide ** 2)); out.push({ at: p, dir, big: j.wide > 1, wide: j.wide, level: j.level, lick: j.lick, uid: j.part.uid });
      // Against something close by, the flame is only as long as the way there.
      const room = j.lick ? Math.max(0.2, Math.hypot(j.lick.at[0] - p[0], j.lick.at[1] - p[1], j.lick.at[2] - p[2])) : 1e9, slow = 1 + 0.05 * Math.sin(this.clock * 5 + n); Q.setFromUnitVectors(X, D.set(...dir));
      const fat = wide * (0.55 + 0.45 * j.level); this.o.setMatrixAt(n++, M.compose(P.set(...p), Q, S.set(Math.min(room * 1.02 + 0.1, wide * 7.5 * strong * (0.25 + 0.75 * j.level) * slow), fat, fat)));
      if (j.lick && j.lick.force > 3) { const t = j.lick, wideAt = wide * (1.1 + 0.25 * Math.min(room, 8 * wide)) * (0.5 + 0.5 * j.level); Q.setFromUnitVectors(X, D.set(-t.dir[0], -t.dir[1], -t.dir[2])); this.o.setMatrixAt(n++, M.compose(P.set(t.at[0] - t.dir[0] * 0.05, t.at[1] - t.dir[1] * 0.05, t.at[2] - t.dir[2] * 0.05), Q, S.set(0.25 * wide, wideAt, wideAt))); }
    }
    show(this.o, n); let c = 0;
    for (const p of r.chutes) { const k = r.open.get(p.uid); if (k === undefined || c >= CANOPIES) continue; const i = sim.m!.bodyOf.get(p.uid)!, at = lay(sim, i, middle(p), alpha), v = sim.bodies[i].linvel(), fast = Math.hypot(v.x, v.y, v.z), was = this.slack.get(p.uid) ?? 0, limp = Math.min(1, Math.max(0, was + (fast < 1 ? dt : -2 * dt) / 1.6)), up = norm([-v.x + limp * 2, Math.max(0.5, -v.y) + (fast < 1 ? 3 * (1 - limp) : 0), -v.z + limp]), big = 2.6 * (0.25 + 0.75 * k) * (1 - 0.3 * limp); this.slack.set(p.uid, limp); Q.setFromUnitVectors(Y, D.set(...up)); P.set(at[0] + up[0] * big * 2.1, Math.max(groundAt(at[0], at[2]) + 0.15, at[1] + up[1] * big * 2.1 - limp * 2.5), at[2] + up[2] * big * 2.1); M.compose(P, Q, S.set(big * (0.4 + 0.6 * k), big * (1 - 0.8 * limp), big * (0.4 + 0.6 * k))); this.cloth.setMatrixAt(c, M); if (limp > 0.5) M.scale(S.set(0, 0, 0)); this.cords.setMatrixAt(c++, M); }
    if (!c && this.slack.size) this.slack.clear(); show(this.cloth, c); show(this.cords, c); return out;
  }
}
