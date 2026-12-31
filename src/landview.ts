import * as THREE from 'three';
import { matte } from './ground.ts';
import type { Ground } from './ground.ts';
import { ROAD_HALF, SEA, at, sample } from './land.ts';
import { SIZE, frame } from './world.ts';

/**
 * Draws the wide land with one call and a fixed amount of memory. Six square maps of heights and colours lie round the machine, each twice as wide and half as fine as the one before.
 * As the machine moves, only the new rows at the edge of each map are worked out, a fraction of a millisecond at a time. The same small patch of grid is drawn some hundreds of times,
 * fine nearby and coarse far away, and each vertex slides from its own map onto the next coarser one well before the change, so there is neither a seam nor a jump.
 */
const LEVELS = 6, FINE = 2.5, MAP = 256, SPAN = 126, PATCH = 16, NEAR = 88, SHIFT0 = 62, SHIFT1 = 86, MOST = 900;
const cellOf = (l: number) => FINE * (1 << l), ROAD_SEEN = ROAD_HALF + 6, roadScale = (cell: number) => Math.max(ROAD_SEEN, cell * 3);

interface Level { h: Float32Array; soil: Uint8Array; stone: Uint8Array; x: number; z: number }
export interface Sky { top: THREE.IUniform; low: THREE.IUniform; sun: THREE.IUniform; dir: THREE.IUniform }

export class LandView {
  mesh: THREE.Mesh; private levels: Level[] = []; private kept: Level[] | null = null;
  private high: THREE.DataArrayTexture; private soil: THREE.DataArrayTexture; private stone: THREE.DataArrayTexture;
  private node = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4); private texel = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 2), 2);
  private mid = { value: new THREE.Vector2() }; private home = { value: 1 }; private planes = new THREE.Frustum(); private m4 = new THREE.Matrix4(); private box = new THREE.Box3(); private buckets: number[][] = Array.from({ length: LEVELS }, () => []);
  private centre = [0, 0];

  constructor(ground: Ground, sky: Sky, wind: { value: number }, day: { value: number }) {
    const N = MAP * MAP, H = new Float32Array(N * LEVELS), A = new Uint8Array(N * 4 * LEVELS), B = new Uint8Array(N * 4 * LEVELS);
    for (let l = 0; l < LEVELS; l++) this.levels.push({ h: H.subarray(N * l, N * (l + 1)), soil: A.subarray(N * 4 * l, N * 4 * (l + 1)), stone: B.subarray(N * 4 * l, N * 4 * (l + 1)), x: NaN, z: NaN });
    this.high = new THREE.DataArrayTexture(H, MAP, MAP, LEVELS); this.high.format = THREE.RedFormat; this.high.type = THREE.FloatType; this.high.internalFormat = 'R32F';
    this.soil = new THREE.DataArrayTexture(A, MAP, MAP, LEVELS); this.stone = new THREE.DataArrayTexture(B, MAP, MAP, LEVELS);
    for (const t of [this.high, this.soil, this.stone]) { t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; }

    const g = new THREE.InstancedBufferGeometry(), pos: number[] = [], ix: number[] = []; g.instanceCount = 0;
    for (let z = 0; z <= PATCH; z++) for (let x = 0; x <= PATCH; x++) pos.push(x, 0, z);
    for (let z = 0; z < PATCH; z++) for (let x = 0; x < PATCH; x++) { const p = z * (PATCH + 1) + x, q = p + 1, r = p + PATCH + 1; ix.push(p, r, q, q, r, r + 1); } // the same way across as groundAt
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => +(i % 3 === 1)), 3)).setIndex(ix);
    this.node.setUsage(THREE.DynamicDrawUsage); this.texel.setUsage(THREE.DynamicDrawUsage); g.setAttribute('node', this.node); g.setAttribute('texel', this.texel);
    const more = { high: { value: this.high }, soil: { value: this.soil }, stone: { value: this.stone }, mid: this.mid, home: this.home, grain: { value: grain() }, picture: { value: ground.picture }, pools: ground.pools, time: wind, day, skyTop: sky.top, skyLow: sky.low, skySun: sky.sun, skyDir: sky.dir };
    const m = matte({}, s => {
      ground.shade(s); Object.assign(s.uniforms, more);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
          uniform highp sampler2DArray high, soil, stone; uniform vec2 mid; attribute vec4 node; attribute vec2 texel; varying vec3 vSoil; varying vec4 vStone; varying vec2 vRoad; varying float vRaw;
          float up(ivec2 p, int l){ return texelFetch(high, ivec3(p & ${MAP - 1}, l), 0).r; }
          vec4 dirt(ivec2 p, int l){ return texelFetch(soil, ivec3(p & ${MAP - 1}, l), 0); }
          vec4 rocky(ivec2 p, int l){ return texelFetch(stone, ivec3(p & ${MAP - 1}, l), 0); }
          vec2 way(float a, float cell){ float s = (a * 255. - 128.) / 127. * max(${ROAD_SEEN.toFixed(1)}, cell * 3.); return vec2(s, abs(s) - (cell > 6. ? cell * 1.5 : 0.)); }
          vec3 slope(ivec2 p, int l, int d, float cell){ return normalize(vec3(up(p - ivec2(d, 0), l) - up(p + ivec2(d, 0), l), 2. * cell * float(d), up(p - ivec2(0, d), l) - up(p + ivec2(0, d), l))); }`)
        .replace('#include <beginnormal_vertex>', `
          ivec2 ip = ivec2(texel + position.xz + .5); int l = int(node.z + .5); float cell = node.w; vec2 flat2 = node.xy + position.xz * cell, away2 = abs(flat2 - mid) / cell;
          float blend = l < ${LEVELS - 1} ? clamp((max(away2.x, away2.y) - ${SHIFT0}.) / ${SHIFT1 - SHIFT0}., 0., 1.) : 0., tall = up(ip, l); vec3 objectNormal = slope(ip, l, 1, cell);
          vec4 ground1 = dirt(ip, l); vStone = rocky(ip, l); vRoad = way(ground1.a, cell);
          if (blend > 0.) { ivec2 lo = ip >> 1, hi = (ip + 1) >> 1, p = ivec2(hi.x, lo.y), q = ivec2(lo.x, hi.y); int k = l + 1; float c2 = cell * 2.;
            tall = mix(tall, (up(p, k) + up(q, k)) * .5, blend); objectNormal = normalize(mix(objectNormal, slope(p, k, 1, c2) + slope(q, k, 1, c2), vec3(blend, blend * .5, blend) * vec3(.5, 1., .5)));
            vec4 d1 = dirt(p, k), d2 = dirt(q, k); ground1.rgb = mix(ground1.rgb, (d1.rgb + d2.rgb) * .5, blend); vStone = mix(vStone, (rocky(p, k) + rocky(q, k)) * .5, blend); vRoad = mix(vRoad, (way(d1.a, c2) + way(d2.a, c2)) * .5, blend); }
          vSoil = ground1.rgb; vRaw = tall;`)
        .replace('#include <begin_vertex>', `vec3 transformed = vec3(flat2.x, max(tall, ${SEA.toFixed(1)}), flat2.y);`)
        .replace('at = (modelMatrix * vec4(position, 1.)).xyz;', 'at = transformed;').replace('#include <project_vertex>', 'at = transformed;\n#include <project_vertex>');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
          uniform sampler2D picture, grain; uniform float pools, home, time, day; uniform vec3 skyTop, skyLow, skySun, skyDir; varying vec3 vSoil; varying vec4 vStone; varying vec2 vRoad; varying float vRaw;`)
        .replace('#include <color_fragment>', `
          vec2 q = at.xz; vec4 fine = texture2D(grain, q / 16.), wide = texture2D(grain, q / 128. + .37), vast = texture2D(grain, q / 1024. + .11); float sandy = vStone.a, deep = ${SEA.toFixed(1)} - vRaw;
          vec3 turf = vSoil * vSoil, k = turf * (.62 + .36 * wide.g + .3 * vast.g + .22 * mix(fine.r, fine.b, sandy) * (1. - .35 * sandy));
          k = mix(k, k * vec3(.80, 1.02, .74), smoothstep(.52, .72, wide.r) * .5 * (1. - sandy)); k = mix(k, k * vec3(1.16, 1.06, .86), smoothstep(.55, .8, vast.r) * .5 * (1. - sandy));
          float rough = (wide.a - .5) * .16 + (fine.a - .5) * .1, craggy = smoothstep(.83, .70, vUp + rough);
          vec3 cliff = vStone.rgb * vStone.rgb * (.62 + .42 * texture2D(grain, vec2((at.x + at.z) / 90., at.y / 26.)).g + .4 * texture2D(grain, vec2((at.x - at.z) / 24., at.y / 9.)).a); k = mix(k, cliff, craggy);
          float road = max(abs(vRoad.x), vRoad.y), wob = (fine.g - .5) * 1.5 + (fine.r - .5) * .8, on = 1. - smoothstep(${(ROAD_HALF - 0.5).toFixed(1)}, ${(ROAD_HALF + 0.3).toFixed(1)}, road + wob), rim = 1. - smoothstep(${ROAD_HALF.toFixed(1)}, ${(ROAD_HALF + 3).toFixed(1)}, road + wob);
          float rut = exp(-pow((abs(abs(road) - ${(ROAD_HALF / 2).toFixed(2)}) - 2.3) / .8, 2.)); vec3 track = mix(vec3(.56, .40, .245), turf * 1.1 + .04, .28) * (.78 + .3 * fine.g + .16 * fine.r) * (1. - .16 * rut); k = mix(k * (1. - .22 * rim), track, on);
          float beach = smoothstep(.9, .0, -deep); k *= 1. - .3 * beach;
          diffuseColor.rgb = k; float lamp = 0.;
          if (home > .5) { vec2 e = abs(q); float inn = smoothstep(${SIZE / 2 - 2}., ${SIZE / 2 - 26}., max(e.x, e.y)); if (inn > 0.) { vec4 pic = texture2D(picture, vec2(q.x, -q.y) / ${SIZE.toFixed(1)} + .5); diffuseColor.rgb = mix(k, pic.rgb * pic.rgb, inn); lamp = pic.a * inn; } }
          vec3 gleam = vec3(0.); float isWet = 0.;
          if (deep > -.4 && home * step(max(abs(q.x), abs(q.y)), 150.) < .5) { // water: clear at the edge, deep further out, with the sky in it
            vec2 u = q / 32.; float a = texture2D(grain, u * 1.1 + vec2(time * .011, time * .007)).g, b = texture2D(grain, u * 2.3 - vec2(time * .012, -time * .016)).g, c = texture2D(grain, u * .23 + vec2(.004, .003) * time).g; vec3 ray = at - cameraPosition; float far = length(ray), calm = 1. / (1. + far * .004); vec3 v = ray / far;
            vec3 n = normalize(vec3((a - .5) * .5 * calm + (c - .5) * .12, 1., (b - .5) * .5 * calm)), r = reflect(v, n); r.y = abs(r.y); vec3 mirror = mix(skyLow, skyTop, pow(clamp(r.y * 1.7 + .02, 0., 1.), .5));
            float edge = deep + (a - .5) * .35, d = smoothstep(.1, 7., edge); isWet = smoothstep(-.03, .05, edge); vec3 body = mix(mix(k * .75, vec3(.12, .34, .31), smoothstep(0., 2.2, edge)), vec3(.02, .13, .19), d);
            float f = .05 + .75 * pow(1. - max(dot(-v, n), 0.), 4.); float foam = smoothstep(.5, .1, edge + (b - .5) * .4 + sin(time * .8 + a * 9.) * .12); body = mix(body, vec3(.78, .84, .82), foam * .6);
            diffuseColor.rgb = mix(diffuseColor.rgb, body * (1. - f), isWet); gleam = (mirror * f + skySun * pow(max(dot(r, skyDir), 0.), 240.) * 2.) * isWet; }`)
        .replace('varying vec3 at;', 'varying vec3 at; varying float vUp;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = diffuseColor.rgb * vec3(1.5, .72, .3) * (lamp * pools) + gleam;');
      s.vertexShader = s.vertexShader.replace('varying vec3 at;', 'varying vec3 at; varying float vUp;').replace('#include <project_vertex>', 'vUp = objectNormal.y;\n#include <project_vertex>');
    }, 'wide');
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = 5; // after what stands on it, which hides much of it
  }

  private rect(l: number, x0: number, z0: number, x1: number, z1: number) {
    const { h, soil, stone } = this.levels[l], cell = cellOf(l), far = roadScale(cell);
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const k = ((z & (MAP - 1)) << 8) | (x & (MAP - 1)), q = k * 4; h[k] = sample(x * cell, z * cell, cell);
      soil[q] = Math.sqrt(at.r) * 255; soil[q + 1] = Math.sqrt(at.g) * 255; soil[q + 2] = Math.sqrt(at.b) * 255; soil[q + 3] = 128 + Math.round(Math.min(1, at.road / far) * at.side * 127);
      stone[q] = Math.sqrt(at.rockR) * 255; stone[q + 1] = Math.sqrt(at.rockG) * 255; stone[q + 2] = Math.sqrt(at.rockB) * 255; stone[q + 3] = at.sandy * 255;
    }
  }
  /** Bring the maps up to date round this place, given in the world's own numbers. */
  private follow(x: number, z: number) {
    for (let l = 0; l < LEVELS; l++) {
      const o = this.levels[l], cell = cellOf(l), cx = Math.round(x / cell / 2) * 2, cz = Math.round(z / cell / 2) * 2; let dx = cx - o.x, dz = cz - o.z; if (dx === 0 && dz === 0) continue;
      if (!(Math.abs(dx) < SPAN && Math.abs(dz) < SPAN)) {
        const k = this.kept?.[l]; if (k && Math.abs(cx - k.x) < SPAN && Math.abs(cz - k.z) < SPAN) { o.h.set(k.h); o.soil.set(k.soil); o.stone.set(k.stone); o.x = k.x; o.z = k.z; dx = cx - o.x; dz = cz - o.z; } // the meadow is remembered, so coming home is quick
        else { this.rect(l, cx - SPAN, cz - SPAN, cx + SPAN, cz + SPAN); dx = dz = 0; o.x = cx; o.z = cz; }
      }
      if (dx) { if (dx > 0) this.rect(l, o.x + SPAN + 1, cz - SPAN, cx + SPAN, cz + SPAN); else this.rect(l, cx - SPAN, cz - SPAN, o.x - SPAN - 1, cz + SPAN); }
      if (dz) { if (dz > 0) this.rect(l, cx - SPAN, o.z + SPAN + 1, cx + SPAN, cz + SPAN); else this.rect(l, cx - SPAN, cz - SPAN, cx + SPAN, o.z - SPAN - 1); }
      o.x = cx; o.z = cz; for (const t of [this.high, this.soil, this.stone]) { t.addLayerUpdate(l); t.needsUpdate = true; }
    }
  }
  /** A different world: work everything out again. */
  renew() { this.kept = null; for (const o of this.levels) o.x = o.z = NaN; }

  /** `focus`: where the machine is, as the scene counts. */
  update(focus: THREE.Vector3, camera: THREE.Camera) {
    const x = focus.x + frame.x, z = focus.z + frame.z; this.follow(x, z);
    if (!this.kept && Math.hypot(x, z) < 60) this.kept = this.levels.map(o => ({ h: o.h.slice(), soil: o.soil.slice(), stone: o.stone.slice(), x: o.x, z: o.z }));
    this.mid.value.set(focus.x, focus.z); this.home.value = frame.x || frame.z ? 0 : 1; this.centre = [x, z]; this.planes.setFromProjectionMatrix(this.m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const b of this.buckets) b.length = 0; const L = LEVELS - 1, wide = cellOf(L) * PATCH, reach = NEAR * cellOf(L), f = (v: number) => Math.floor(v / wide);
    for (let i = f(x - reach); i <= f(x + reach); i++) for (let j = f(z - reach); j <= f(z + reach); j++) this.choose(L, i, j);
    let n = 0; const a = this.node.array as Float32Array, t = this.texel.array as Float32Array;
    this.buckets.forEach((b, l) => { const cell = cellOf(l); for (let k = 0; k < b.length && n < MOST; k += 2, n++) { const u = b[k] * PATCH, w = b[k + 1] * PATCH; a[n * 4] = u * cell - frame.x; a[n * 4 + 1] = w * cell - frame.z; a[n * 4 + 2] = l; a[n * 4 + 3] = cell; t[n * 2] = u & 511; t[n * 2 + 1] = w & 511; } });
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n; this.node.needsUpdate = this.texel.needsUpdate = true;
  }
  private choose(l: number, i: number, j: number) {
    const wide = cellOf(l) * PATCH, x0 = i * wide, z0 = j * wide, [cx, cz] = this.centre;
    this.box.min.set(x0 - frame.x, SEA - 1, z0 - frame.z); this.box.max.set(x0 + wide - frame.x, l < 2 ? 420 : 480, z0 + wide - frame.z); if (!this.planes.intersectsBox(this.box)) return;
    if (l) { const r = NEAR * cellOf(l - 1), dx = Math.max(x0 - cx, cx - x0 - wide), dz = Math.max(z0 - cz, cz - z0 - wide); if (Math.max(dx, dz) < r) { for (const u of [0, 1]) for (const w of [0, 1]) this.choose(l - 1, i * 2 + u, j * 2 + w); return; } }
    this.buckets[l].push(i, j);
  }
}

/** Four kinds of speckle in one small picture that repeats without a seam: grass, clouds of colour, ripples and cracks. */
function grain(): THREE.DataTexture {
  const N = 256, d = new Uint8Array(N * N * 4), key = new Float32Array(4096); let s = 5; for (let i = 0; i < 4096; i++) { s = Math.imul(s ^ (s >>> 13), 0x5bd1e995) + 0x3c6ef372 | 0; key[i] = ((s ^ (s >>> 15)) >>> 0) / 4294967296; }
  const n = (x: number, y: number, p: number, o: number) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), k = (a: number, b: number) => key[(((a % p + p) % p) * 73 + ((b % p + p) % p) * 1409 + o * 541) & 4095]; const a = k(i, j) + (k(i + 1, j) - k(i, j)) * u, b = k(i, j + 1) + (k(i + 1, j + 1) - k(i, j + 1)) * u; return a + (b - a) * v; };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, f = (p: number, o: number) => n(u * p, v * p, p, o), cloud = f(5, 1) * 0.5 + f(11, 2) * 0.27 + f(23, 3) * 0.15 + f(47, 4) * 0.08, q = (y * N + x) * 4;
    d[q] = 255 * (f(29, 6) * 0.35 + f(61, 7) * 0.4 + f(120, 8) * 0.25); d[q + 1] = 255 * cloud; d[q + 2] = 255 * (0.5 + 0.5 * Math.sin((v * 11 + cloud * 1.6 + f(4, 9) * 0.8) * Math.PI * 2)); const r = Math.abs(f(9, 10) - 0.5) * 1.1 + Math.abs(f(21, 11) - 0.5) * 0.7 + Math.abs(f(44, 12) - 0.5) * 0.4; d[q + 3] = 255 * Math.min(1, r * 1.5 + 0.1);
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
