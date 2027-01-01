import * as THREE from 'three';
import { DIRTY, GRIME, SPLATTER } from './grime.ts';
import { thin } from './scenery.ts';
import { look, markOf } from './stage.ts';

/** Many small meshes drawn as one. Each keeps its place in the scene, which is read every frame, but a machine of 300 pieces costs one draw call and not 300. */
interface Lean { at: Float32Array; up: Float32Array; ix: Uint32Array; mid: THREE.Vector3; r: number }
const TEXELS = 5, WIDE = TEXELS * 4; // per piece: three rows of its matrix, colour and finish, glow

const smooth = new WeakMap<THREE.BufferGeometry, Lean>(), faceted = new WeakMap<THREE.BufferGeometry, Lean>();
/** Position and normal only, with equal corners shared: the part models repeat every corner, and each repeat is one more to transform. */
function lean(g: THREE.BufferGeometry, flat: boolean): Lean {
  const kept = (flat ? faceted : smooth).get(g); if (kept) return kept;
  let src = g; if (flat) { src = g.index ? g.toNonIndexed() : g.clone(); src.computeVertexNormals(); }
  const p = src.attributes.position, n = src.attributes.normal, many = src.index ? src.index.count : p.count, ix = new Uint32Array(many), at: number[] = [], up: number[] = [];
  let bits = 4; while (1 << bits < p.count * 2) bits++; // open hashing: a Map with text keys took most of the loading time
  const slots = new Int32Array(1 << bits).fill(-1), mask = (1 << bits) - 1, to = new Int32Array(p.count).fill(-1), q = (x: number) => Math.round(x * 8192);
  for (let k = 0; k < many; k++) {
    const i = src.index ? src.index.getX(k) : k; if (to[i] >= 0) { ix[k] = to[i]; continue; }
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = n.getX(i), b = n.getY(i), c = n.getZ(i);
    let h = (Math.imul(q(x), 73856093) ^ Math.imul(q(y), 19349663) ^ Math.imul(q(z), 83492791) ^ Math.imul(q(a), 39916801) ^ Math.imul(q(b), 27644437) ^ Math.imul(q(c), 6972593)); h = (h ^ (h >>> 15)) & mask;
    for (;; h = (h + 1) & mask) {
      const s = slots[h]; if (s < 0) { slots[h] = to[i] = at.length / 3; at.push(x, y, z); up.push(a, b, c); break; }
      const t = s * 3; if (q(at[t]) === q(x) && q(at[t + 1]) === q(y) && q(at[t + 2]) === q(z) && q(up[t]) === q(a) && q(up[t + 1]) === q(b) && q(up[t + 2]) === q(c)) { to[i] = s; break; }
    }
    ix[k] = to[i];
  }
  if (!g.boundingSphere) g.computeBoundingSphere();
  const l = { at: new Float32Array(at), up: new Float32Array(up), ix, mid: g.boundingSphere!.center, r: g.boundingSphere!.radius }; (flat ? faceted : smooth).set(g, l); return l;
}

type Skin = THREE.MeshStandardMaterial;
const skinOf = (o: THREE.Object3D): Skin | null => {
  const m = (o as THREE.Mesh).isMesh && !(o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.Mesh).material as Skin : null;
  return m?.isMeshStandardMaterial && !m.transparent && m.fog && !m.map && !m.vertexColors && !m.polygonOffset && !m.userData.own ? m : null;
};

export class Weld {
  mesh: THREE.Mesh; private pieces: THREE.Mesh[] = []; private leans: Lean[] = []; private data = new Float32Array(0); /** where each piece is and how far it reaches */ private reach = new Float64Array(0); /** how each skin looked at the last reading, and which piece wears which */ private skins: { m: Skin; was: number[] }[] = []; private wears: (Skin | null)[] = []; private dyed = false; private read = -1; private table = { value: null as THREE.DataTexture | null };
  /** Another colour over a piece: red, green, blue and how much of it. Null for none. */
  dye: Float32Array | null = null;
  /** `soils`: mud sticks to it; see grime.ts. */
  constructor(see = false, side: THREE.Side = THREE.FrontSide, soils = false) {
    const dress = (s: THREE.WebGLProgramParametersWithUniforms, seen = true) => { // a shadow needs only the shape
      s.uniforms.pieces = this.table;
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
          uniform highp sampler2D pieces; attribute float piece;${seen ? ' varying vec4 vSkin; varying vec3 vGlow;' : ''}`)
        .replace('#include <uv_vertex>', `#include <uv_vertex>
          int row = int(piece + .5); vec4 ra = texelFetch(pieces, ivec2(0, row), 0), rb = texelFetch(pieces, ivec2(1, row), 0), rc = texelFetch(pieces, ivec2(2, row), 0);
          ${seen ? 'vSkin = texelFetch(pieces, ivec2(3, row), 0); vGlow = texelFetch(pieces, ivec2(4, row), 0).rgb;' : ''} mat3 turn = transpose(mat3(ra.xyz, rb.xyz, rc.xyz));`)
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = turn * (objectNormal / max(vec3(dot(turn[0], turn[0]), dot(turn[1], turn[1]), dot(turn[2], turn[2])), vec3(1e-9)));')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = turn * transformed + vec3(ra.w, rb.w, rc.w);');
    };
    const m = new THREE.MeshStandardMaterial({ side }), d = new THREE.MeshDepthMaterial();
    m.onBeforeCompile = s => {
      dress(s); if (see) thin(s); const mud = (yes: string, no = '') => (soils ? yes : no);
      if (soils) { Object.assign(s.uniforms, GRIME); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float low, high; uniform vec3 base, up; varying vec3 vOn; varying float vDirt;').replace('#include <project_vertex>', `vOn = position; vDirt = ${DIRTY.replace('SPOT', 'vec3(ra.w, rb.w, rc.w)')};\n#include <project_vertex>`); }
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vSkin; varying vec3 vGlow; ${mud(`varying vec3 vOn; varying float vDirt; ${SPLATTER}`)}`).replace('#include <color_fragment>', `diffuseColor.rgb = vSkin.rgb; ${mud('float mud = splatter(vOn, vDirt); if (mud > 0.) diffuseColor.rgb = mix(diffuseColor.rgb, mudColor(vOn), mud);')}`)
        .replace('#include <roughnessmap_fragment>', `float roughnessFactor = ${mud('mix(fract(vSkin.a), .95 - .3 * (1. - dry), mud)', 'fract(vSkin.a)')};`).replace('#include <metalnessmap_fragment>', `float metalnessFactor = floor(vSkin.a) * .01${mud(' * (1. - mud)')};`).replace('#include <emissivemap_fragment>', `totalEmissiveRadiance = vGlow${mud(' * (1. - mud * .7)')};`);
    };
    d.onBeforeCompile = s => dress(s, false); m.customProgramCacheKey = () => `weld${see}${soils}`; d.customProgramCacheKey = () => 'weldshade';
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), m); this.mesh.customDepthMaterial = d; this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.visible = false; this.mesh.matrixAutoUpdate = false;
  }
  /** Take these over: from now on they are drawn by this mesh, wherever they are moved to. */
  take(pieces: THREE.Mesh[]) {
    this.pieces = pieces; this.leans = pieces.map(o => lean(o.geometry, (o.material as Skin).flatShading));
    const verts = this.leans.reduce((s, l) => s + l.at.length / 3, 0), many = this.leans.reduce((s, l) => s + l.ix.length, 0), at = new Float32Array(verts * 3), up = new Float32Array(verts * 3), who = new Uint16Array(verts), ix = verts > 65535 ? new Uint32Array(many) : new Uint16Array(many);
    let v = 0, k = 0;
    this.leans.forEach((l, i) => { at.set(l.at, v * 3); up.set(l.up, v * 3); who.fill(i, v, v += l.at.length / 3); const from = v - l.at.length / 3; for (const x of l.ix) ix[k++] = x + from; });
    this.mesh.geometry.dispose(); const g = this.mesh.geometry = new THREE.BufferGeometry(); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    g.setAttribute('position', new THREE.BufferAttribute(at, 3)).setAttribute('normal', new THREE.BufferAttribute(up, 3)).setAttribute('piece', new THREE.BufferAttribute(who, 1)).setIndex(new THREE.BufferAttribute(ix, 1));
    this.table.value?.dispose(); this.data = new Float32Array(Math.max(1, pieces.length) * WIDE); this.reach = new Float64Array(pieces.length * 4); this.wears = []; this.skins = []; this.table.value = new THREE.DataTexture(this.data, TEXELS, Math.max(1, pieces.length), THREE.RGBAFormat, THREE.FloatType);
    for (const o of pieces) o.layers.disableAll(); this.sync();
  }
  /** Has any skin another look than at the last reading? */
  private repainted(): boolean {
    let other = false; for (const { m, was } of this.skins) { const now = [m.color.r, m.color.g, m.color.b, m.emissive.r, m.emissive.g, m.emissive.b, m.emissiveIntensity, m.metalness, m.roughness]; for (let i = 0; i < 9; i++) if (was[i] !== now[i]) { was[i] = now[i]; other = true; } } return other;
  }
  /** Read where every piece is now and what it looks like. Says whether anything changed. `settled`: the stage has just been through the scene, so what it did not touch need not be read again. */
  sync(settled = false): boolean {
    const d = this.data, f = Math.fround, { pieces, reach, wears } = this, since = settled ? this.read : -1, paint = this.repainted() || this.dyed || !!this.dye || since < 0; let changed = false, any = false, stirred = since < 0;
    for (let i = 0; i < pieces.length; i++) {
      const o = pieces[i], t = i * WIDE, k = settled ? markOf(o) : undefined; let seen = true;
      if (k) seen = k.seen === look; else for (let q: THREE.Object3D | null = o; q; q = q.parent) if (!q.visible) { seen = false; break; }
      if (!seen) { if (d[t] || d[t + 1] || d[t + 2]) { d.fill(0, t, t + 12); changed = stirred = true; } reach[i * 4 + 3] = -1; wears[i] = null; continue; } // shrunk to nothing
      any = true;
      if (!k || k.moved > since || reach[i * 4 + 3] < 0) {
        const e = o.matrixWorld.elements; stirred = true;
        if (d[t] !== f(e[0]) || d[t + 1] !== f(e[4]) || d[t + 2] !== f(e[8]) || d[t + 3] !== f(e[12]) || d[t + 4] !== f(e[1]) || d[t + 5] !== f(e[5]) || d[t + 6] !== f(e[9]) || d[t + 7] !== f(e[13]) || d[t + 8] !== f(e[2]) || d[t + 9] !== f(e[6]) || d[t + 10] !== f(e[10]) || d[t + 11] !== f(e[14])) {
          for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) d[t + r * 4 + c] = e[c * 4 + r]; changed = true;
        }
        const { mid, r } = this.leans[i], b = i * 4; reach[b] = e[0] * mid.x + e[4] * mid.y + e[8] * mid.z + e[12]; reach[b + 1] = e[1] * mid.x + e[5] * mid.y + e[9] * mid.z + e[13]; reach[b + 2] = e[2] * mid.x + e[6] * mid.y + e[10] * mid.z + e[14];
        reach[b + 3] = r * Math.sqrt(Math.max(e[0] ** 2 + e[1] ** 2 + e[2] ** 2, e[4] ** 2 + e[5] ** 2 + e[6] ** 2, e[8] ** 2 + e[9] ** 2 + e[10] ** 2));
      }
      const m = o.material as Skin; if (!paint && wears[i] === m) continue; if (wears[i] !== m) { wears[i] = m; if (!this.skins.some(s => s.m === m)) this.skins.push({ m, was: [] }); }
      const dye = this.dye, D = i * 4, much = dye ? dye[D + 3] : 0, u = 1 - much, c = m.color, cr = much ? c.r * u + dye![D] * much : c.r, cg = much ? c.g * u + dye![D + 1] * much : c.g, cb = much ? c.b * u + dye![D + 2] * much : c.b, g = m.emissive, glow = m.emissiveIntensity * u, a = Math.round(m.metalness * 100) + Math.min(0.98, Math.max(0.02, m.roughness));
      if (d[t + 12] !== f(cr) || d[t + 13] !== f(cg) || d[t + 14] !== f(cb) || d[t + 15] !== f(a) || d[t + 16] !== f(g.r * glow) || d[t + 17] !== f(g.g * glow) || d[t + 18] !== f(g.b * glow)) {
        d[t + 12] = cr; d[t + 13] = cg; d[t + 14] = cb; d[t + 15] = a; d[t + 16] = g.r * glow; d[t + 17] = g.g * glow; d[t + 18] = g.b * glow; changed = true;
      }
    }
    this.dyed = !!this.dye; this.read = settled ? look : -1; this.mesh.visible = any; if (!any) return changed;
    if (stirred) {
      let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9; for (let b = 0; b < reach.length; b += 4) { const R = reach[b + 3]; if (R < 0) continue; const x = reach[b], y = reach[b + 1], z = reach[b + 2]; x0 = Math.min(x0, x - R); y0 = Math.min(y0, y - R); z0 = Math.min(z0, z - R); x1 = Math.max(x1, x + R); y1 = Math.max(y1, y + R); z1 = Math.max(z1, z + R); }
      const s = this.mesh.geometry.boundingSphere!; s.center.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); s.radius = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2;
    }
    if (changed) this.table.value!.needsUpdate = true; return changed;
  }
}

/** Every plain mesh under these, drawn or not at the moment. */
export const loose = (...roots: THREE.Object3D[]) => { const out: THREE.Mesh[] = []; for (const r of roots) r.traverse(o => { if (skinOf(o)) out.push(o as THREE.Mesh); }); return out; };

const CELL = 75;
/** Welds all that stands in the meadow, by neighbourhood, so what is behind the camera is still left out. */
export function weldWorld(scene: THREE.Scene): Weld[] {
  scene.updateMatrixWorld(true); const lots = new Map<string, THREE.Mesh[]>(), P = new THREE.Vector3();
  for (const o of loose(scene)) {
    const m = skinOf(o)!; if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); P.copy(o.geometry.boundingSphere!.center).applyMatrix4(o.matrixWorld);
    const k = [!!m.userData.see, m.side, o.castShadow, Math.round(P.x / CELL), Math.round(P.z / CELL)].join(); lots.get(k)?.push(o) ?? lots.set(k, [o]);
  }
  return [...lots.values()].map(list => { const m = skinOf(list[0])!, w = new Weld(!!m.userData.see, m.side); w.mesh.castShadow = list[0].castShadow; w.take(list); scene.add(w.mesh); return w; });
}
