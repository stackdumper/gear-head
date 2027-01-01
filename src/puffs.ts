import * as THREE from 'three';
import { waterAt } from './wet.ts';
import { floorAt } from './world.ts';

/** Everything loose in the air. Each kind has a picture, a weight and a way to end: dust thins out, clods and drops fall and land, sparks go dark. */
export type Kind = 'dust' | 'mist' | 'clod' | 'drop' | 'spark' | 'leaf' | 'chip';
interface Sort { cells: number[]; soft: boolean; /** how fast it falls */ fall: number; /** how soon the air stops it */ drag: number; /** how many times its size it swells to */ swell: number; /** drawn longer the faster it goes */ streak: number; /** seconds it lies where it fell */ lies: number }
const SORTS: Record<Kind, Sort> = {
  dust: { cells: [0, 1], soft: true, fall: 0, drag: 1.5, swell: 3.2, streak: 0, lies: 0 }, mist: { cells: [0, 1], soft: true, fall: 4, drag: 2, swell: 2.2, streak: 0, lies: 0 },
  clod: { cells: [2, 3], soft: false, fall: 20, drag: 0.25, swell: 1, streak: 0, lies: 1.6 }, drop: { cells: [4], soft: false, fall: 20, drag: 0.3, swell: 1, streak: 0.11, lies: 0 },
  spark: { cells: [5], soft: false, fall: 13, drag: 1, swell: 1, streak: 0.4, lies: 0 }, leaf: { cells: [6], soft: false, fall: 7, drag: 2.2, swell: 1, streak: 0, lies: 2 }, chip: { cells: [7], soft: false, fall: 20, drag: 0.4, swell: 1, streak: 0, lies: 1.8 },
};
interface Puff { sort: Sort; life: number; span: number; thick: number; size: number; at: THREE.Vector3; v: THREE.Vector3; color: THREE.Color; cell: number; angle: number; spin: number; floor: number; wet: boolean; down: boolean }
export const MANY = 640; const spread = (n: number) => (Math.random() - 0.5) * n, C = new THREE.Color();

/** Smoke, dust, dirt, water and sparks, all in one draw call. */
export class Puffs {
  mesh: THREE.Mesh; /** how many there are now */ count = 0; /** What is being driven: dust between it and the camera is thinner. */ focus = new THREE.Vector3(); /** and how far it reaches */ wide = 5;
  /** Told where a drop fell on water. */ plop: ((x: number, y: number, z: number, size: number) => void) | null = null;
  private list: Puff[] = Array.from({ length: MANY }, () => ({ sort: SORTS.dust, life: 0, span: 1, thick: 0, size: 1, at: new THREE.Vector3(), v: new THREE.Vector3(), color: new THREE.Color(), cell: 0, angle: 0, spin: 0, floor: -1e4, wet: false, down: false })); private next = 0;
  private g = new THREE.InstancedBufferGeometry(); private where = four(); private look = four(); private more = four(); private way = four(); private mine = { value: new THREE.Vector4() };
  constructor(scene: THREE.Scene) {
    const { g } = this; g.setIndex([0, 1, 2, 0, 2, 3]).setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setAttribute('where', this.where); g.setAttribute('look', this.look); g.setAttribute('more', this.more); g.setAttribute('way', this.way); g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { sheet: { value: sheet() }, mine: this.mine },
      // more: which picture, how it is turned, the ground below it, and how long it is drawn (or, for soft ones, how far they have thinned out). way: where it goes, and whether it is soft.
      vertexShader: `attribute vec4 where, look, more, way; uniform vec4 mine; varying vec4 c; varying vec2 v; varying float high, thin, isSoft;
        void main(){ c = look; isSoft = way.w; thin = more.w; float size = where.w, column = mod(more.x, 4.); v = (vec2(column, floor(more.x / 4.)) + .5 + position.xy * .94) / vec2(4., 2.);
          vec4 p = viewMatrix * vec4(where.xyz, 1.); vec2 o = position.xy * size; float a = cos(more.y), b = sin(more.y);
          if (way.w < .5 && more.w > 0.) { vec3 d = mat3(viewMatrix) * way.xyz; float l = length(d.xy); vec2 u = l > .001 ? d.xy / l : vec2(0., 1.); o = vec2(u.y, -u.x) * o.x + u * o.y * (1. + more.w * l); }
          else { o = vec2(a * o.x - b * o.y, b * o.x + a * o.y); if (more.w < 0.) o.y *= .55; }
          high = way.w > .5 ? (where.y - more.z + o.x * viewMatrix[1][0] + o.y * viewMatrix[1][1]) / size : 1.;
          if (way.w > .5) { float t = p.z / min(mine.z, -.1), off = length(p.xy - mine.xy * t) / max(t, .05); // never a wall of dust in front of the machine, nor in the face of the camera
            c.a *= smoothstep(1.5, 8., -p.z) * mix(1., mix(.55, 1., smoothstep(mine.w * .5, mine.w * 1.5, off)), smoothstep(1.05, .9, t)); }
          p.xy += o; gl_Position = projectionMatrix * p; }`,
      fragmentShader: `uniform sampler2D sheet; varying vec4 c; varying vec2 v; varying float high, thin, isSoft; void main(){ vec4 t = texture2D(sheet, v); float a = c.a * t.r; vec3 k = c.rgb * (.55 + .62 * t.g) + t.b * .8;
        if (isSoft > .5) a = c.a * smoothstep(thin, thin + .4, t.r) * smoothstep(-.04, .3, high); if (a < .004) discard; gl_FragColor = vec4(k, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; scene.add(this.mesh);
    this.mesh.onBeforeRender = (_r, _s, camera) => { const m = C3.copy(this.focus).applyMatrix4(camera.matrixWorldInverse); this.mine.value.set(m.x, m.y, m.z, this.wide); };
  }
  /** One more of a kind, at a place with a speed. `thick`: 1 fades from the start, more stays solid for longer. `floor`: where it lands, if that is not the ground. */
  put(kind: Kind, x: number, y: number, z: number, vx: number, vy: number, vz: number, color: THREE.ColorRepresentation, size: number, span: number, thick: number, floor?: number) {
    const p = this.list[this.next++ % MANY], s = SORTS[kind]; p.sort = s; p.life = 1; p.span = span; p.thick = thick; p.size = size; p.at.set(x, y, z); p.v.set(vx, vy, vz); p.color.set(color); if (kind !== 'spark') p.color.multiplyScalar(0.92 + Math.random() * 0.16); p.cell = s.cells[Math.floor(Math.random() * s.cells.length)]; p.angle = s.soft ? spread(0.9) : Math.random() * 6.3; p.spin = s.soft ? spread(0.5) : spread(11); p.down = false;
    p.wet = false; if (floor !== undefined) { p.floor = floor; return; } let t = 0, h = floorAt(x, z); if (s.fall > 5) { t = (vy + Math.sqrt(Math.max(0, vy * vy + 2 * s.fall * (y - h)))) / s.fall; h = floorAt(x += vx * t * 0.85, z += vz * t * 0.85); }
    const level = waterAt(x, z, h); p.wet = level !== null; p.floor = level ?? h;
  }
  /** Smoke or dust that rises. */
  add(at: THREE.Vector3, color: string, span: number, thick: number, rise: number, wide: number) { this.put('dust', at.x, at.y, at.z, spread(wide), rise * (0.8 + Math.random() * 0.5), spread(wide), color, 0.8, span, thick, -1e4); }
  /** A splinter, a leaf or a spark that flies off, whichever goes with the colour. */
  bit(at: THREE.Vector3, color: string, dir: number[], fast: number) {
    C.set(color); const kind: Kind = C.g > C.r * 1.05 ? 'leaf' : C.r > 0.9 && C.b < 0.3 ? 'spark' : C.r - C.b > 0.06 ? 'chip' : 'clod', wide = 3 + fast * 0.4;
    this.put(kind, at.x, at.y, at.z, spread(wide) + dir[0] * fast, (fast * 0.35 + 1) * (0.8 + Math.random() * 0.5), spread(wide) + dir[2] * fast, color, kind === 'spark' ? 0.16 : kind === 'leaf' ? 0.5 : 0.42, kind === 'spark' ? 0.35 + Math.random() * 0.3 : 1.2 + Math.random() * 0.8, 3);
  }
  /** A clod of mud, thrown just so. */
  clod(at: THREE.Vector3, color: string, x: number, y: number, z: number, size: number) { this.put('clod', at.x, at.y, at.z, x, y, z, color, size, 1.6 + Math.random() * 0.6, 4); }
  /** Everything is counted from another point now. */
  shift(x: number, z: number) { for (const p of this.list) { p.at.x += x; p.at.z += z; } this.focus.x += x; this.focus.z += z; }
  clear() { for (const p of this.list) p.life = 0; }
  update(dt: number, dim: number) {
    let n = 0; const { list, where, look, more, way } = this;
    for (const p of list) if (p.life > 0) this.move(p, dt);
    for (const soft of [true, false]) for (const p of list) { // solid things are drawn over the dust
      const s = p.sort; if (p.life <= 0 || s.soft !== soft) continue; const old = 1 - p.life, a = Math.min(1, p.life * p.thick) * (soft ? Math.min(1, old * 9 + 0.25) : 1), k = s === SORTS.spark ? 1.5 : dim;
      where.setXYZW(n, p.at.x, p.at.y, p.at.z, p.size * (soft ? 1 + (s.swell - 1) * Math.sqrt(old) : p.down ? Math.min(1, p.life * 5) : 1)); look.setXYZW(n, p.color.r * k, p.color.g * k, p.color.b * k, a);
      more.setXYZW(n, p.cell, p.angle, p.floor, soft ? old * 0.5 : p.down ? -1 : s.streak); way.setXYZW(n++, p.v.x, p.v.y, p.v.z, soft ? 1 : 0);
    }
    this.count = n; this.mesh.visible = n > 0; this.g.instanceCount = n; if (n) for (const a of [where, look, more, way]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; }
  }
  private move(p: Puff, dt: number) {
    const { sort: s, v } = p; p.life -= dt / p.span; if (p.life <= 0 || p.down) return; v.y -= s.fall * dt; const k = Math.exp(-dt * s.drag); v.x *= k; v.z *= k; if (s.fall < 10) v.y *= k; p.at.addScaledVector(v, dt); p.angle += p.spin * dt;
    if (s.soft) { p.at.x += 0.5 * dt; if (p.at.y < p.floor + 0.2) p.at.y = p.floor + 0.2; return; } if (p.at.y > p.floor || v.y > 0) return;
    if (s === SORTS.spark) { v.y *= -0.4; p.at.y = p.floor; return; }
    if (s === SORTS.drop || p.wet) { p.life = 0; if (p.wet) this.plop?.(p.at.x, p.floor, p.at.z, p.size); return; }
    p.down = true; p.at.y = p.floor + p.size * 0.12; v.set(0, 0, 0); p.angle = 0; p.life = 1; p.span = s.lies * (0.6 + Math.random() * 0.7);
  }
}
const C3 = new THREE.Vector3(), four = () => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MANY * 4), 4); a.setUsage(THREE.DynamicDrawUsage); return a; };

/** The pictures, worked out once: how solid, how lit from above, and a glint. Two clouds and two clods; a drop, a spark, a leaf and a splinter. */
function sheet(): THREE.DataTexture {
  const N = 64, W = N * 4, d = new Uint8Array(W * N * 2 * 4); let s = 9; const R = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return ((s >>> 16) & 0x7fff) / 32768; }, on = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const cloud = () => { const balls = Array.from({ length: 10 }, (_, i) => { const a = i * 2.4 + R(), o = i ? 0.2 + R() * 0.32 : 0; return [Math.cos(a) * o, Math.sin(a) * o * 0.85, (i ? 0.26 : 0.46) + R() * 0.16]; }); return (x: number, y: number) => { let h = 0, light = 0.5; for (const [a, b, r] of balls) { const u = x - a, v = y - b, q = r * r - u * u - v * v; if (q <= 0) continue; const z = Math.sqrt(q); if (z > h) { h = z; light = (v * 0.75 - u * 0.35 + z * 0.55) / r; } } return [Math.min(1, h / 0.42), 0.5 + light * 0.45, 0]; }; };
  const clod = () => { const n = 7, r = Array.from({ length: n }, () => 0.62 + R() * 0.32), lit = Array.from({ length: n }, (_, i) => 0.42 + 0.4 * Math.sin(((i + 0.5) / n) * 6.283) + R() * 0.16), top = 0.34 + R() * 0.12; return (x: number, y: number) => { const a = ((Math.atan2(y, x) / 6.2832 + 1) % 1) * n, i = Math.floor(a), f = a - i, g = 6.2832 / n, p = r[i], q = r[(i + 1) % n], edge = (p * q * Math.sin(g)) / (p * Math.sin(f * g) + q * Math.sin((1 - f) * g)), l = Math.hypot(x, y); return [1 - on(edge - 0.07, edge, l), l < edge * top * 1.4 ? 0.72 : lit[i], 0]; }; };
  const cells: ((x: number, y: number) => number[])[] = [cloud(), cloud(), clod(), clod(),
    (x, y) => { const l = Math.hypot(x, y) / 0.8; return [(1 - on(0.75, 1, l)) * 0.9, 0.45 + y * 0.5 + l * 0.2, 1 - on(0.1, 0.35, Math.hypot(x + 0.2, y - 0.3))]; },
    (x, y) => { const l = Math.hypot(x * 1.5, y); return [1 - on(0.15, 0.95, l), 1, 1 - on(0, 0.5, l)]; },
    (x, y) => { const w = 0.42 * (1 - (y / 0.92) ** 2); return [Math.abs(y) < 0.92 ? 1 - on(w - 0.07, w, Math.abs(x)) : 0, x > 0 ? 0.9 : 0.55, 0]; },
    (x, y) => { const w = 0.24 - 0.1 * y * y; return [(1 - on(w - 0.05, w, Math.abs(x + y * 0.08))) * (1 - on(0.84, 0.92, Math.abs(y))), x > 0.02 ? 0.92 : 0.6, 0]; }];
  cells.forEach((f, i) => { const ox = (i % 4) * N, oy = (i >> 2) * N; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const [a, g, b] = f(((x + 0.5) / N) * 2.14 - 1.07, ((y + 0.5) / N) * 2.14 - 1.07), q = ((oy + y) * W + ox + x) * 4; d[q] = 255 * Math.min(1, Math.max(0, a)); d[q + 1] = 255 * Math.min(1, Math.max(0, g)); d[q + 2] = 255 * Math.min(1, Math.max(0, b)); d[q + 3] = 255; } });
  const t = new THREE.DataTexture(d, W, N * 2, THREE.RGBAFormat); t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}
