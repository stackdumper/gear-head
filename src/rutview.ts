import * as THREE from 'three';
import type { LandView } from './landview.ts';
import type { Plot, Ruts } from './ruts.ts';
import { FINE, MANY, PLOT } from './ruts.ts';
import { beside, short } from './round.ts';
import { frame } from './world.ts';

/**
 * Draws the ground wherever something left a rut: a finer mesh, half a stud to a square, for each plot of ten studs, in the same colours as the land around it.
 * Every plot has a small picture of its own with its depths, and only the few that changed are sent to the graphics card. Far plots and those driven over long ago are left out.
 */
const SEEN = 120, MOST = 300, EDGE = MANY + 1, SIDE = EDGE + 2, UNIT = 16000, A_FRAME = 14;
export class RutView {
  mesh: THREE.Mesh; private depths: THREE.DataArrayTexture; private mask = new THREE.DataTexture(new Uint8Array(64 * 64), 64, 64, THREE.RedFormat); private at = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
  private shown = new Map<Plot, { layer: number; seen: number }>(); private free = Array.from({ length: MOST }, (_, i) => MOST - 1 - i); private land: LandView; private ruts: Ruts | null = null; private last = ''; private turn = 0;
  constructor(land: LandView) {
    this.land = land; this.depths = new THREE.DataArrayTexture(new Uint8Array(SIDE * SIDE * 4 * MOST), SIDE, SIDE, MOST); this.depths.needsUpdate = this.mask.needsUpdate = true; for (const t of [this.depths, this.mask]) { t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; } this.mask.unpackAlignment = 1; land.cuts.cuts.value = this.mask;
    const g = new THREE.InstancedBufferGeometry(), pos: number[] = [], ix: number[] = []; for (let x = 0; x < EDGE; x++) for (let z = 0; z < EDGE; z++) pos.push(x, 0, z);
    for (let x = 0; x < MANY; x++) for (let z = 0; z < MANY; z++) { const p = x * EDGE + z, q = p + EDGE, r = p + 1; ix.push(p, r, q, q, r, q + 1); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => +(i % 3 === 1)), 3)).setIndex(ix); this.at.setUsage(THREE.DynamicDrawUsage); g.setAttribute('plot', this.at); g.instanceCount = 0;
    const m = land.dress(`attribute vec4 plot; uniform highp sampler2DArray depths; vec4 print(ivec2 p){ return texelFetch(depths, ivec3(p.y + 1, p.x + 1, int(plot.z + .5)), 0); } float level(vec4 t){ return t.r * -3. + t.g; }`, `
          ivec2 me = ivec2(position.xz + .5), org = ivec2(floor((plot.xy + shift) / 2.5 + .5)); int l = 0; float cell = 2.5; vec2 flat2 = plot.xy + position.xz * ${FINE.toFixed(1)}, on = position.xz * ${FINE.toFixed(1)} / cell, base = min(floor(on), vec2(3.)), f = on - base;
          ivec2 a = org + ivec2(base), b = a + ivec2(1, 0), c = a + ivec2(0, 1), d = a + ivec2(1, 1); vec4 w = f.x + f.y < 1. ? vec4(1. - f.x - f.y, f.x, f.y, 0.) : vec4(0., 1. - f.y, 1. - f.x, f.x + f.y - 1.);
          float tall = up(a, 0) * w.x + up(b, 0) * w.y + up(c, 0) * w.z + up(d, 0) * w.w; vec4 t = print(me); vec2 lean = vec2(level(print(me + ivec2(1, 0))) - level(print(me - ivec2(1, 0))), level(print(me + ivec2(0, 1))) - level(print(me - ivec2(0, 1)))) / ${(FINE * 2).toFixed(1)};
          vec3 objectNormal = slope(a, 0, 1, cell) * w.x + slope(b, 0, 1, cell) * w.y + slope(c, 0, 1, cell) * w.z + slope(d, 0, 1, cell) * w.w; objectNormal = normalize(objectNormal / objectNormal.y - vec3(lean.x, 0., lean.y));
          vec4 s1 = rocky(a, 0), s2 = rocky(b, 0), s3 = rocky(c, 0), s4 = rocky(d, 0); vStone = vec4(s1.rgb * w.x + s2.rgb * w.y + s3.rgb * w.z + s4.rgb * w.w, dot(w, vec4(sandyOf(s1.a), sandyOf(s2.a), sandyOf(s3.a), sandyOf(s4.a)))); vMud = dot(w, vec4(mudOf(s1.a), mudOf(s2.a), mudOf(s3.a), mudOf(s4.a)));
          vec4 g1 = dirt(a, 0), g2 = dirt(b, 0), g3 = dirt(c, 0), g4 = dirt(d, 0); vSoil = g1.rgb * w.x + g2.rgb * w.y + g3.rgb * w.z + g4.rgb * w.w; vRoad = way(g1.a, cell) * w.x + way(g2.a, cell) * w.y + way(g3.a, cell) * w.z + way(g4.a, cell) * w.w;
          vRut = vec3(t.r * 3., t.g, t.b); vRaw = tall; vWat = wat(a, 0) * w.x + wat(b, 0) * w.y + wat(c, 0) * w.z + wat(d, 0) * w.w; tall += level(t);`, { depths: { value: this.depths } });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = 4; this.mesh.visible = false;
  }
  /** The depths of a plot at the corners of its squares, with one more on every side to see which way it slopes. Where the next plot has none it ends level with the land. */
  private fill(p: Plot, layer: number) {
    const d = this.depths.image.data as Uint8Array, r = this.ruts!, near: (Plot | undefined)[] = []; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) near.push(i || j ? r.plot(p.i + i, p.j + j) : p);
    const cell = (a: number, b: number, k: 'rut' | 'heap') => { const i = a < 0 ? 0 : a < MANY ? 1 : 2, j = b < 0 ? 0 : b < MANY ? 1 : 2, q = near[i * 3 + j]; return q ? q[k][(a - (i - 1) * MANY) * MANY + b - (j - 1) * MANY] : 0; }, open = (a: number, b: number) => !(a === 0 && !near[1] || a === MANY && !near[7] || b === 0 && !near[3] || b === MANY && !near[5] || !a && !b && !near[0] || !a && b === MANY && !near[2] || a === MANY && !b && !near[6] || a === MANY && b === MANY && !near[8]);
    let q = layer * SIDE * SIDE * 4; for (let a = -1; a <= MANY + 1; a++) for (let b = -1; b <= MANY + 1; b++, q += 4) { const on = open(a, b), sum = (k: 'rut' | 'heap') => (on ? (cell(a - 1, b - 1, k) + cell(a, b - 1, k) + cell(a - 1, b, k) + cell(a, b, k)) / 4 / UNIT : 0); d[q] = Math.min(255, (sum('rut') / 3) * 255); d[q + 1] = Math.min(255, sum('heap') * 255); }
    this.depths.addLayerUpdate(layer); this.depths.needsUpdate = true;
  }
  private forget(p: Plot) { const s = this.shown.get(p)!; this.free.push(s.layer); this.shown.delete(p); }
  /** `x`, `z`: where the machine is, in the world's own numbers. */
  update(ruts: Ruts, x: number, z: number) {
    if (this.ruts !== ruts) { for (const p of [...this.shown.keys()]) this.forget(p); this.ruts = ruts; this.last = ''; }
    const off = (p: Plot) => Math.max(Math.abs(short((p.i + 0.5) * PLOT - x)), Math.abs(short((p.j + 0.5) * PLOT - z))), key = `${Math.floor(x / 5)},${Math.floor(z / 5)},${ruts.version},${frame.x},${frame.z}`;
    if (key !== this.last) {
      this.last = key; let near: Plot[] = []; if (ruts.plots.size) { const c = Math.floor(x / PLOT), e = Math.floor(z / PLOT), n = SEEN / PLOT; if (ruts.plots.size < 900) { for (const p of ruts.plots.values()) if (off(p) < SEEN) near.push(p); } else for (let i = c - n; i <= c + n; i++) for (let j = e - n; j <= e + n; j++) { const p = ruts.plot(i, j); if (p && off(p) < SEEN) near.push(p); } if (near.length > MOST) near = near.sort((a, b) => off(a) - off(b)).slice(0, MOST); }
      const now = new Set(near); for (const p of [...this.shown.keys()]) if (!now.has(p)) this.forget(p); const cut = this.mask.image.data as Uint8Array; cut.fill(0); let n = 0;
      for (const p of near) { let s = this.shown.get(p); if (!s) { s = { layer: this.free.pop()!, seen: this.mark(p) }; this.shown.set(p, s); this.fill(p, s.layer); } const px = beside(p.i * PLOT, x), pz = beside(p.j * PLOT, z); this.at.setXYZW(n++, px - frame.x, pz - frame.z, s.layer, 0); cut[((pz / PLOT) & 63) * 64 + ((px / PLOT) & 63)] = 255; }
      this.at.needsUpdate = true; this.mask.needsUpdate = true; (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n; this.mesh.visible = n > 0; this.land.cuts.cut.value = n ? 1 : 0;
    }
    let work = 0; if (this.shown.size) { const list = [...this.shown]; for (let k = 0; k < list.length && work < A_FRAME; k++) { const [p, s] = list[(k + this.turn) % list.length], m = this.mark(p); if (m === s.seen) continue; s.seen = m; this.fill(p, s.layer); work++; } this.turn = (this.turn + 7) % list.length; }
  }
  /** A number that changes with every change to a plot or to one beside it. */
  private mark(p: Plot) { let s = p.version; const r = this.ruts!; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (i || j) { const q = r.plot(p.i + i, p.j + j); if (q) s += q.version + 1e7; } return s; }
}
