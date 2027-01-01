import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Part } from './build.ts';
import { defOf } from './build.ts';
import { makeView } from './meshes.ts';
import { coarse } from './robotcoarse.ts';
import { Features, paint } from './robotface.ts';
import type { Plan } from './robotplan.ts';
import { LOOKS, formOf, liveryOf } from './robotplan.ts';
import { THICK, courseOf, halfOf, isTrack, on, planeOf } from './track.ts';

/**
 * The likeness of a robot: all of it baked into one shape, with its own colours, whose wheels and arms still turn. All robots of one look are drawn at once,
 * so the whole land can be full of them. Those that are worked out in full are drawn by robotview.ts, from the same parts, so nobody sees the change.
 */
/** So many shapes are kept in any case. */
const KEPT = 24;
const ROOM = 24, NEAR = 0.17, FAR = 0.55, /** from so many studs on the plain shape will do */ PLAIN = 380, M = new THREE.Matrix4(), N = new THREE.Matrix3(), A = new THREE.Vector3(), I = new THREE.Matrix4();
/** One mesh in its place as plain corners. `turn`: what it turns round, and how: 1 over the radius for a wheel, -1 for what goes round like a merry-go-round, 0 for what stays. */
function bake(g: THREE.BufferGeometry, m: THREE.Matrix4, skin: THREE.MeshStandardMaterial, turn: THREE.Vector4): THREE.BufferGeometry {
  const src = g.index ? g.toNonIndexed() : g, p = src.attributes.position, n = src.attributes.normal, many = p.count, at = new Float32Array(many * 3), up = new Float32Array(many * 3), c = new Float32Array(many * 3), t = new Float32Array(many * 4); N.getNormalMatrix(m); const glow = skin.emissiveIntensity * 0.5, r = skin.color.r + skin.emissive.r * glow, q = skin.color.g + skin.emissive.g * glow, b = skin.color.b + skin.emissive.b * glow;
  for (let i = 0; i < many; i++) { A.fromBufferAttribute(p, i).applyMatrix4(m).toArray(at, i * 3); A.fromBufferAttribute(n, i).applyMatrix3(N).normalize().toArray(up, i * 3); c[i * 3] = r; c[i * 3 + 1] = q; c[i * 3 + 2] = b; turn.toArray(t, i * 4); }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.BufferAttribute(at, 3)).setAttribute('normal', new THREE.BufferAttribute(up, 3)).setAttribute('color', new THREE.BufferAttribute(c, 3)).setAttribute('turn', new THREE.BufferAttribute(t, 4)); return o;
}
const STILL = new THREE.Vector4(0, 0, 0, 0);

/** How a likeness is put together, one little job after the other, so that no picture has to wait for it. */
class Maker {
  private out: THREE.BufferGeometry[] = []; /** the same with far fewer corners */ private few: THREE.BufferGeometry[] = []; private plan: Plan; private parts: Part[]; private jobs: (() => void)[]; private done: THREE.BufferGeometry[] = [];
  constructor(plan: Plan) {
    this.plan = plan; this.parts = formOf(plan).parts; this.jobs = this.parts.map(p => () => this.part(p)); const face = () => { const f = new Features(plan, formOf(plan)); f.look('calm', 0, 0, 0.5, 1); this.take(f.root, STILL, true); this.take(f.extras, STILL, true); this.jobs.push(() => f.free()); };
    this.jobs.push(face); for (const l of [this.out, this.few]) this.jobs.push(() => this.jobs.push(() => this.done.push(mergeGeometries(l)!))); // what its parts leave to be done comes before that
  }
  private take(root: THREE.Object3D, turn: THREE.Vector4, face = false) {
    const more: (() => void)[] = []; root.updateMatrixWorld(true); root.traverse(o => {
      const m = o as THREE.Mesh, s = m.material as THREE.MeshStandardMaterial; if (!m.isMesh || !s?.isMeshStandardMaterial || !m.visible) return; const g = m.geometry, q = m as THREE.InstancedMesh, at: THREE.Matrix4[] = q.isInstancedMesh ? Array.from({ length: q.count }, (_, i) => { q.getMatrixAt(i, I); return new THREE.Matrix4().multiplyMatrices(m.matrixWorld, I); }) : [m.matrixWorld.clone()];
      for (const [l, cell, small] of [[this.out, NEAR, undefined], [this.few, FAR, 20]] as const) { if (!face) more.push(() => { coarse(g, cell, small); }); more.push(() => { const k = face ? g : coarse(g, cell, small); if (k.attributes.position.count) for (const a of at) l.push(bake(k, a, s, turn)); }); }
    }); this.jobs.unshift(...more);
  }
  private part(p: Part) {
    const { kind } = this.plan, livery = liveryOf(this.plan), r = defOf(p).wheel?.r; if (isTrack(p)) { this.track(p); return; }
    const v = makeView(p); paint(v.group, livery); if (v.head) paint(v.head, livery); const high = p.pos[1] + 0.5, round = p.id === 'prop' ? new THREE.Vector4(p.pos[0], 0, p.pos[2], -2) : kind === 'whirligig' && (p.pos[1] >= 6 || Math.abs(p.pos[0]) === 7) ? new THREE.Vector4(0, 0, 0, -1) : r ? new THREE.Vector4(p.pos[0], high, p.pos[2], 1 / r) : STILL; this.take(v.group, round); if (v.head) this.take(v.head, kind === 'whirligig' && p.pos[1] >= 6 ? new THREE.Vector4(0, 0, 0, -1) : STILL);
  }
  /** The finished shapes, for near by and for far off, or null as long as there is more to do after so many milliseconds. */
  work(ms: number): THREE.BufferGeometry[] | null { const end = performance.now() + ms; while (this.jobs.length) { if (performance.now() > end) return null; this.jobs.shift()!(); } return this.done; }
  private track(t: Part) {
    const c = courseOf(t, this.parts); if (!c) return; const { a, h } = planeOf(t), link = new THREE.BoxGeometry(0.58, THICK, halfOf(t) * 2), skin = new THREE.MeshStandardMaterial({ color: '#4a525a' });
    for (const p of c.loop.pieces) { const n = Math.max(1, Math.round(p.len / 0.62)); for (let i = 0; i < n; i++) { const s = on(p, (i + 0.5) / n), e = M.identity().elements; e.fill(0); e[h] = -s.ny; e[1] = s.nx; e[4 + h] = s.nx; e[5] = s.ny; e[8 + a] = h === 0 ? -1 : 1; e[12 + a] = c.at; e[12 + h] = s.x; e[13] = s.y; e[15] = 1; const g = bake(link, M, skin, STILL); this.out.push(g); this.few.push(g); } }
  }
}

const SKIN = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.02 }), ROLLS = `
  attribute vec4 turn; attribute vec2 roll;
  vec3 rolled(vec3 p) { if (turn.w == 0.) return p; float a = turn.w > 0. ? -roll.x * turn.w : roll.y * -turn.w; float c = cos(a), s = sin(a); return turn.w > 0. ? vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z) : vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x); }`;
SKIN.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>${ROLLS}`).replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = rolled(objectNormal);').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = rolled(position - turn.xyz) + turn.xyz;'); };
SKIN.customProgramCacheKey = () => 'likeness';

/** All robots of one look that are near by, or far off. */
class Kin { /** pictures since it was last seen */ idle = 0; mesh: THREE.InstancedMesh; roll: THREE.InstancedBufferAttribute; constructor(g: THREE.BufferGeometry) { this.roll = new THREE.InstancedBufferAttribute(new Float32Array(ROOM * 2), 2); g.setAttribute('roll', this.roll); this.mesh = new THREE.InstancedMesh(g, SKIN, ROOM); this.mesh.frustumCulled = false; this.mesh.count = 0; } }

export class Likenesses {
  private kin = new Map<string, Kin[]>(); private makers = new Map<string, Maker>(); private scene: THREE.Scene;
  constructor(scene: THREE.Scene) { this.scene = scene; const first = new THREE.InstancedMesh(new THREE.BufferGeometry(), SKIN, 1); first.visible = false; scene.add(first); } // never seen: with it the page gets this paint ready when it has time, and not when the first robot comes
  /** Nobody is drawn until somebody is put somewhere. */
  clear() { for (const k of [...this.kin.values()].flat()) { k.mesh.count = 0; k.mesh.castShadow = false; } }
  /** Is there a likeness of this one? If not it gets made from now on. */
  has(p: Plan) { const k = `${p.kind}${p.look % LOOKS}`; if (this.kin.has(k)) return true; if (!this.makers.has(k)) this.makers.set(k, new Maker(p)); return false; }
  work(ms: number) { const end = performance.now() + ms; for (const [k, m] of this.makers) { const g = m.work(end - performance.now()); if (!g) return; const q = g.map(o => new Kin(o)); this.scene.add(...q.map(o => o.mesh)); this.kin.set(k, q); this.makers.delete(k); if (performance.now() > end) return; } }
  /** `went`: how far its wheels have rolled. `whirls`: how far round the rest has gone. */
  put(p: Plan, m: THREE.Matrix4, went: number, whirls: number, far: number) { const k = this.kin.get(`${p.kind}${p.look % LOOKS}`)?.[+(far > PLAIN)]; if (!k || k.mesh.count >= ROOM) return; const i = k.mesh.count++; k.mesh.setMatrixAt(i, m); k.roll.setXY(i, went, whirls); if (far < 140) k.mesh.castShadow = true; }
  done() {
    // Most robots look like nobody else, so the shapes of those that were not seen for long are let go.
    for (const [k, q] of this.kin) { const on = q.some(o => o.mesh.count); for (const o of q) o.idle = on ? 0 : o.idle + 1; if (q[0].idle > 1800 && this.kin.size > KEPT) { for (const o of q) { this.scene.remove(o.mesh); o.mesh.geometry.dispose(); o.mesh.dispose(); } this.kin.delete(k); } }
    for (const k of [...this.kin.values()].flat()) { k.mesh.visible = k.mesh.count > 0; if (!k.mesh.visible) continue; k.mesh.instanceMatrix.needsUpdate = true; k.roll.needsUpdate = true; } }
  /** How many shapes, and how many triangles each has. */
  get weights() { return [...this.kin].map(([k, q]) => [k, ...q.map(o => o.mesh.geometry.attributes.position.count / 3)] as const); }
}
