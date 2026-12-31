import * as THREE from 'three';
import { DECK, EXITS, HALL, HEIGHTS, JOBS, LANTERNS, LINK, POND, PROPS, ROAD, ROAD_HALF, SIZE, TREES, CELLS, STEP, rng } from './world.ts';
import { clamp, smooth } from './math.ts';

/** Value noise, for everything that is painted. */
export const NOISE = `float hash(vec2 p){ p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }`;
const C = (h: string) => new THREE.Color(h);
const grass = C('#7d9159'), lush = C('#607b4d'), dry = C('#a29b69'), rock = C('#a59c8c'), sand = C('#e6cf9a');

/** Colour of the turf before any detail: also what the grass that grows on it goes by. */
export function turf(x: number, z: number, h: number, slope: number, c: THREE.Color) {
  c.copy(grass).lerp(lush, clamp(Math.sin(x * 0.07) * Math.cos(z * 0.09) + 0.4, 0, 1)).lerp(dry, clamp(h / 15, 0, 0.75)).lerp(rock, smooth(0.75, 1.2, slope));
  return c.lerp(sand, 1 - smooth(POND.level - 0.1, POND.level + 0.7, h + (Math.hypot(x - POND.x, z - POND.z) > 24 ? 9 : 0)));
}
export const slopeAt = (j: number, k: number) => { const n = CELLS + 1, at = (a: number, b: number) => HEIGHTS[clamp(a, 0, CELLS) * n + clamp(b, 0, CELLS)]; return Math.hypot(at(j + 1, k) - at(j - 1, k), at(j, k + 1) - at(j, k - 1)) / (2 * STEP); };

/** Light from the whole sky, for what does not shine. */
export const air = { value: new THREE.Color(0.42, 0.48, 0.58) };
/** For grass, leaves and earth: no reflections, which cost most of a pixel and would never be seen on them. */
export function matte(o: THREE.MeshLambertMaterialParameters, more: (s: THREE.WebGLProgramParametersWithUniforms) => void, key: string) {
  const m = new THREE.MeshLambertMaterial(o); m.customProgramCacheKey = () => `matte${key}`;
  m.onBeforeCompile = s => { s.uniforms.air = air; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 air;').replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse += air * BRDF_Lambert(diffuseColor.rgb);'); more(s); }; return m;
}

/** The meadow seen from straight above, painted once by the graphics card: turf, the lane with its ruts, the shade under trees and beside things that stand,
 *  and in the alpha channel the pools of light round the lanterns. One picture to look up is cheaper than working any of it out for every pixel of every frame. */
export class Ground {
  private to: THREE.WebGLRenderTarget; get picture() { return this.to.texture; } private scene = new THREE.Scene(); private cam = new THREE.OrthographicCamera(-SIZE / 2, SIZE / 2, SIZE / 2, -SIZE / 2, 0, 200);
  /** Bright enough to see by: 0 by day. */
  pools = { value: 0 };
  /** Where the machine shades the ground under it: middle, half sizes and heading; then height and strength. */
  belly = { value: new THREE.Vector4(0, 0, 1, 1) }; tilt = { value: new THREE.Vector4(1, 0, 0, 0) }; feet = { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, -99, 0, 0)) };
  constructor(land: THREE.BufferGeometry) {
    this.to = new THREE.WebGLRenderTarget(2048, 2048, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 });
    this.cam.position.set(0, 100, 0); this.cam.up.set(0, 0, -1); this.cam.lookAt(0, 0, 0);
    const paint = (g: THREE.BufferGeometry, o: THREE.ShaderMaterialParameters, order: number) => { const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, transparent: true, ...o })); m.frustumCulled = false; m.renderOrder = order; this.scene.add(m); };
    const flat = 'gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);';
    // Colours are kept as square roots, which gives the dark ones more of the eight bits.
    paint(land, { blending: THREE.NoBlending, vertexShader: `attribute vec3 color; varying vec3 c, p; void main(){ c = color; p = position; ${flat} }`, fragmentShader: `varying vec3 c, p; ${NOISE}
      void main(){ vec2 q = p.xz; float big = noise(q * .11), mid = noise(q * .45 + 9.), a = noise(q * .06 + 40.) * 6.28; mat2 r = mat2(cos(a), sin(a), -sin(a), cos(a));
        float stroke = noise((r * q) * vec2(3.2, .8)), fine = noise(q * 4.7);
        vec3 k = c * (.86 + .16 * big + .13 * mid + .12 * stroke + .07 * fine);
        k = mix(k, k * vec3(.80, 1.02, .72), smoothstep(.55, .75, mid) * .55); k = mix(k, k * vec3(1.17, 1.07, .86), smoothstep(.6, .85, big) * .5);
        float wet = distance(q, vec2(${POND.x.toFixed(1)}, ${POND.z.toFixed(1)})) < 24. ? 1. - smoothstep(.0, .45, p.y - ${POND.level.toFixed(2)} + (mid - .5) * .3) : 0.; k *= 1. - .34 * wet;
        vec2 d = max(abs(q) - vec2(${(DECK.hx).toFixed(1)}, ${DECK.hz.toFixed(1)}), 0.); k *= 1. - .55 * exp(-length(d) * .75);
        gl_FragColor = vec4(sqrt(k), 0.); }` }, 0);
    // the lane: a ribbon that knows how far it is from its own middle
    const ribbon = (line: [number, number][], loop: boolean, half = line.map(() => 4)) => {
      const pos: number[] = [], u: number[] = [], v: number[] = [], ix: number[] = [], n = line.length;
      line.forEach(([x, z], i) => { const a = line[loop ? (i + n - 1) % n : Math.max(0, i - 1)], b = line[loop ? (i + 1) % n : Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = (b[1] - a[1]) / l, nz = -(b[0] - a[0]) / l; for (const s of [-1, 1]) { const W = half[i] + 2; pos.push(x + nx * W * s, 0, z + nz * W * s); u.push(W * s); v.push(half[i]); } if (loop || i < n - 1) { const p = i * 2, q = ((i + 1) % n) * 2; ix.push(p, q, p + 1, q, q + 1, p + 1); } });
      return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('u', new THREE.Float32BufferAttribute(u, 1)).setAttribute('v', new THREE.Float32BufferAttribute(v, 1)).setIndex(ix);
    };
    const dirt: THREE.ShaderMaterialParameters = { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: `attribute float u, v; varying float w, half_; varying vec2 q; void main(){ w = u; half_ = v; q = position.xz; ${flat} }`, fragmentShader: `varying float w, half_; varying vec2 q; ${NOISE}
      void main(){ float n = noise(q * .8), m = noise(q * 2.6 + 5.), open = smoothstep(4.5, 9.5, half_), d = abs(w) - half_ + 4. + (n - .5) * 1.1 + (m - .5) * .6, in_ = 1. - smoothstep(3.75, 4.15, d), rim = 1. - smoothstep(4.1, 5.6, d);
        float rut = mix(exp(-pow((abs(w) - 1.75) / .62, 2.)), exp(-pow((abs(abs(w) - ${(ROAD_HALF / 2).toFixed(2)}) - 2.3) / .8, 2.)), open); vec3 k = vec3(.62, .41, .225) * (.84 + .22 * n + .16 * m) * (1. - .17 * rut) * (1. - .16 * smoothstep(2.9, 3.9, d));
        float tuft = (1. - smoothstep(.25, 1.1, abs(w))) * smoothstep(.52, .7, noise(q * .7 + 20.)) * .75 * (1. - open); k = mix(k, vec3(.24, .39, .075) * (.8 + .4 * m), tuft);
        k = mix(vec3(.15, .27, .05), k, in_); float a = max(in_, rim * .4); if (a < .01) discard; gl_FragColor = vec4(sqrt(k), a); }` };
    paint(ribbon(LINK, false), dirt, 1); for (const e of EXITS) paint(ribbon(e.pts, false, e.half), dirt, 1); paint(ribbon(ROAD, true), dirt, 2);
    // soft shade where things meet the ground, and light where the lanterns stand
    const discs = (list: [number, number, number, number][], alpha: boolean, order: number) => {
      const pos: number[] = [], uv: number[] = [], k: number[] = []; for (const [x, z, r, s] of list) for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { pos.push(x + a * r, 0, z + b * r); uv.push(a, b); k.push(s); }
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)).setAttribute('k', new THREE.Float32BufferAttribute(k, 1));
      if (alpha) this.light = g;
      paint(g, { blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: alpha ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: alpha ? THREE.OneFactor : THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
        vertexShader: `attribute float k; varying float s; varying vec2 v; void main(){ s = k; v = uv; ${flat} }`, fragmentShader: 'varying float s; varying vec2 v; void main(){ float d = max(0., 1. - length(v)); gl_FragColor = vec4(0., 0., 0., s * d * d * (3. - 2. * d)); }' }, order);
    };
    const stands: [number, number, number, number][] = [...TREES.map(t => [t.x, t.z, t.s * (t.kind ? 3.1 : 3.6), 0.34] as [number, number, number, number]), ...LANTERNS.map(l => [l[0], l[2], 0.9, 0.4] as [number, number, number, number])];
    for (const p of PROPS) if (!p.mass && p.kind !== 'deck' && p.kind !== 'cargo') { const r = Math.min(p.size[0], p.shape === 'box' ? p.size[2] : 99); if (p.pos[1] - p.size[1] < 3) stands.push([p.pos[0], p.pos[2], r * 1.7 + 0.8, 0.35]); }
    for (const j of JOBS) if (j.roof) for (const w of [-4.5, 0, 4.5]) stands.push([j.to[0], j.to[2] + w, HALL.hx * 2, 0.4]);
    discs(stands, false, 3); discs([...LANTERNS.map(l => [l[0], l[2], 8.5, 0.95] as [number, number, number, number]), ...JOBS.filter(j => j.roof).map(j => [j.to[0], j.to[2], 13, 0.7] as [number, number, number, number])], true, 4);
  }
  /** Puts one lantern's pool of light out, or lights it again. The picture is painted anew before the next frame that needs it. */
  lamp(i: number, on: boolean) { const k = this.light!.attributes.k as THREE.BufferAttribute; for (let n = 0; n < 6; n++) k.setX(i * 6 + n, on ? 0.95 : 0); k.needsUpdate = true; this.stale = true; }
  stale = false; private light: THREE.BufferGeometry | null = null;
  paint(r: THREE.WebGLRenderer) { this.stale = false; const was = r.getRenderTarget(); r.setRenderTarget(this.to); r.render(this.scene, this.cam); r.setRenderTarget(was); }

  /** The soft dark patch under a machine and round its wheels, which the sun's shadow cannot give. */
  shade(s: THREE.WebGLProgramParametersWithUniforms) {
    Object.assign(s.uniforms, { belly: this.belly, tilt: this.tilt, feet: this.feet });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 at;').replace('#include <begin_vertex>', '#include <begin_vertex>\nat = (modelMatrix * vec4(position, 1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 at; uniform vec4 belly, tilt, feet[8];')
      .replace('#include <aomap_fragment>', `vec2 off = at.xz - belly.xy; float occ = 1.;
        if (dot(off, off) < tilt.w) { vec2 l = abs(vec2(dot(off, tilt.xy), dot(off, vec2(-tilt.y, tilt.x)))) / belly.zw; float e = length(max(l - .55, 0.)); occ -= .5 * tilt.z * (1. - smoothstep(0., .85, e));
          for (int i = 0; i < 8; i++) { vec3 d = at - feet[i].xyz; float k = max(0., 1. - dot(d, d) * feet[i].w * .3); occ *= 1. - .62 * k * k * k; } }
        reflectedLight.indirectDiffuse *= occ; reflectedLight.directDiffuse *= mix(1., occ, .55);`);
  }
  /** Planks: grain along the board, and a dark line where two meet. */
  planks() {
    return matte({ vertexColors: true }, s => { this.shade(s); s.fragmentShader = s.fragmentShader.replace('varying vec3 at;', `varying vec3 at; ${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        { float board = floor((at.z + ${DECK.hz.toFixed(1)}) / 2.), wave = noise(vec2(at.x * .16, at.z * 1.1 + board * 17.)); vec2 g = vec2(at.x * .35 + board * 31., (at.z + wave * .7) * 7.); diffuseColor.rgb *= .88 + .24 * noise(g);
          float seam = abs(fract((at.z + ${DECK.hz.toFixed(1)}) / 2. + .5) - .5) * 2.; diffuseColor.rgb *= .5 + .5 * smoothstep(.012, .05, seam); }`); }, 'planks');
  }
}

/** One tuft of grass and one flower, and what makes them sway. */
export function blades(wind: { value: number }, reach: { value: number }) {
  const sway = (bend: string, petals = false) => matte({ vertexColors: true, side: THREE.DoubleSide }, s => { s.uniforms.wind = wind; s.uniforms.reach = reach; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float wind, reach;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { vec3 root = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.)).xyz; float far = distance(root, cameraPosition), gust = sin(wind * 1.5 + root.x * .16 + root.z * .11) * .6 + sin(wind * 2.7 + root.x * .5) * .25; transformed *= 1. - smoothstep(reach * .62, reach, far); transformed.xz += vec2(.75, .4) * gust * ${bend}; }`);
      if (petals) s.vertexShader = s.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\nif (color.r < .95) vColor.rgb = color.rgb;'); // the heart and the stem are the same on every flower
      s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize(vNormal), nonPerturbedNormal = normal;'); }, bend);
  // One tuft: six bent blades, dark at the root and light at the tip, all facing the sky so they are lit like the ground they stand on.
  const pos: number[] = [], col: number[] = [], ix: number[] = [];
  for (let i = 0; i < 6; i++) { const a = i * 2.4, r = 0.1 + (i % 3) * 0.13, h = 0.5 + ((i * 5) % 7) * 0.075, w = 0.062, cx = Math.cos(a), sx = Math.sin(a), v = pos.length / 3, lean = 0.16 + (i % 3) * 0.09;
    for (const [s, y, out] of [[-1, 0, 0], [1, 0, 0], [0.75, 0.55, 0.25], [0, 1, 1]]) { pos.push(cx * (r + out * lean) - sx * w * s, y * h, sx * (r + out * lean) + cx * w * s); const k = 0.78 + 0.5 * y; col.push(k, k, k * (1 - 0.1 * y)); }
    ix.push(v, v + 1, v + 2, v, v + 2, v + 3); }
  const tuft = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('color', new THREE.Float32BufferAttribute(col, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => +(i % 3 === 1)), 3)).setIndex(ix);
  // One flower: five petals round a heart, on a stem.
  const fp: number[] = [], fc: number[] = [], fi: number[] = [];
  for (let i = 0; i < 5; i++) { const v = fp.length / 3; for (const [t, r, y] of [[0, 0.03, 0.54], [-0.42, 0.17, 0.56], [0, 0.25, 0.58], [0.42, 0.17, 0.56]]) { const a = (i / 5) * Math.PI * 2 + t; fp.push(Math.cos(a) * r, y, Math.sin(a) * r); fc.push(1, 1, 1); } fi.push(v, v + 2, v + 1, v, v + 3, v + 2); }
  { const v = fp.length / 3; for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; fp.push(Math.cos(a) * 0.075, 0.6, Math.sin(a) * 0.075); fc.push(0.85, 0.5, 0.05); } fi.push(v, v + 2, v + 1, v, v + 3, v + 2, v, v + 4, v + 3); const s = fp.length / 3; fp.push(-0.02, 0, 0, 0.02, 0, 0, 0, 0.56, 0, 0, 0, -0.02, 0, 0, 0.02, 0, 0.56, 0); for (let i = 0; i < 6; i++) fc.push(0.16, 0.3, 0.06); fi.push(s, s + 1, s + 2, s + 3, s + 4, s + 5); }
  const flower = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(fp, 3)).setAttribute('color', new THREE.Float32BufferAttribute(fc, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(fp.map((_, i) => +(i % 3 === 1)), 3)).setIndex(fi);
  return { tuft, flower, grass: sway('position.y * position.y * .5'), petals: sway('position.y * .16', true) };
}
/** Grass that grows out of the painted turf in the same colour, thick in some places and thin in others; flowers in drifts. */
export function growth(clear: (x: number, z: number) => number, groundAt: (x: number, z: number) => number, { tuft, flower, grass: green, petals }: ReturnType<typeof blades>): THREE.Group {
  const all = new THREE.Group(), R = rng(11), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), S = new THREE.Vector3(), c = new THREE.Color(), SPAN = 250;
  const sow = (geo: THREE.BufferGeometry, m: THREE.Material, many: number, cells: number, size: number, taste: (x: number, z: number) => number, tint: (x: number, z: number, h: number) => void) => {
    const lots = new Map<number, number[]>(); let n = 0;
    for (let tries = 0; n < many && tries < many * 12; tries++) { const x = (R() - 0.5) * SPAN, z = (R() - 0.5) * SPAN; if (R() > taste(x, z)) continue; const k = clear(x, z); if (!k) continue; const id = Math.floor((x / SPAN + 0.5) * cells) * cells + Math.floor((z / SPAN + 0.5) * cells); (lots.get(id) ?? lots.set(id, []).get(id)!).push(x, z); n++; }
    for (const list of lots.values()) { const I = new THREE.InstancedMesh(geo, m, list.length / 2);
      for (let i = 0; i < list.length; i += 2) { const x = list[i], z = list[i + 1], h = groundAt(x, z), s = size * (0.65 + R() * 0.8); I.setMatrixAt(i / 2, M.compose(P.set(x, h - 0.05, z), Q.setFromAxisAngle(Y, R() * 6.3), S.set(s, s, s))); tint(x, z, h); I.setColorAt(i / 2, c); }
      I.receiveShadow = true; I.computeBoundingSphere(); all.add(I); }
  };
  const drift = (x: number, z: number, k: number, o: number) => Math.sin(x * k + o) * Math.cos(z * k * 1.3 - o) + 0.5 * Math.sin(x * k * 2.7 - z * k * 1.9 + o * 2);
  sow(tuft, green, 8000, 6, 1.02, (x, z) => 0.14 + 0.86 * smooth(-0.1, 0.8, drift(x, z, 0.16, 1)), (x, z, h) => { turf(x, z, h, 0, c).multiplyScalar(0.92 + R() * 0.24); });
  const bloom = ['#fffaf0', '#ff9db4', '#ffd23f', '#b996ea', '#fffaf0'].map(C);
  sow(flower, petals, 1500, 4, 0.8, (x, z) => smooth(0.45, 1, drift(x, z, 0.11, 4)) + 0.04, (x, z) => { c.copy(bloom[Math.floor((Math.sin(x * 0.09 + 2) + Math.cos(z * 0.1) + 2) * 1.24 + R() * 0.9) % 5]); });
  return all;
}
