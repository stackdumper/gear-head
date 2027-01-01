import * as THREE from 'three';
import { matte } from './ground.ts';
import type { Ground } from './ground.ts';
import { ROAD_HALF, SEA, landAt, world } from './land.ts';
import { LEVELS, MAP, ROAD_SEEN, SPAN, beyond, brought, cellOf, fillIn, survey, used } from './landmaps.ts';
import type { Level } from './landmaps.ts';
import { MUDDY, MUD_LOOK } from './mudlook.ts';
import { bow } from './highsky.ts';
import { Onward } from './round.ts';
import { SIZE, frame } from './world.ts';

/**
 * Draws the wide land with one call and a fixed amount of memory. Seven square maps of heights and colours lie round the machine, each twice as wide and half as fine as the one before.
 * As the machine moves, only the new rows at the edge of each map are worked out, a fraction of a millisecond at a time. The same small patch of grid is drawn some hundreds of times,
 * fine nearby and coarse far away, and each vertex slides from its own map onto the next coarser one well before the change, so there is neither a seam nor a jump.
 */
const TALLEST = 1400, PATCH = 16, NEAR = 88, SHIFT0 = 62, SHIFT1 = 86, MOST = 900;

/** From this high over the ground the finest maps are finer than anyone could see. The widest is always there: mountains show from far away. */
const FINEST = [1600, 3600, 7600];

export interface Sky { top: THREE.IUniform; low: THREE.IUniform; sun: THREE.IUniform; dir: THREE.IUniform }

export class LandView {
  mesh: THREE.Mesh; private levels: Level[] = []; private kept: Level[] | null = null;
  private high: THREE.DataArrayTexture; private soil: THREE.DataArrayTexture; private stone: THREE.DataArrayTexture;
  private node = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4); private texel = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 2), 2);
  private mid = { value: new THREE.Vector2() }; private home = { value: 1 }; private planes = new THREE.Frustum(); private m4 = new THREE.Matrix4(); private box = new THREE.Box3(); private buckets: number[][] = Array.from({ length: LEVELS }, () => []);
  private centre = [0, 0];
  /** Which maps are in use. From high up the finest are not worth having. Each is filled a little at a time before it is used. */ private on = Array.from({ length: LEVELS }, () => true); private least = 0; private widest = { value: LEVELS - 1 }; private filling: { l: number; x: number; z: number; row: number } | null = null;
  /** Plots with ruts in them are drawn by rutview.ts; here the land gives way to it. */ cuts = { cuts: { value: null as THREE.Texture | null }, cut: { value: 0 }, shift: { value: new THREE.Vector2() } };
  /** The same ground for a mesh of its own: `head`, `turn` and `place` say in the vertex shader where it lies and how it faces. */ dress!: (head: string, turn: string, more: Record<string, THREE.IUniform>) => THREE.Material;

  constructor(ground: Ground, sky: Sky, wind: { value: number }, day: { value: number }) {
    const N = MAP * MAP, H = new Float32Array(N * 2 * LEVELS), A = new Uint8Array(N * 4 * LEVELS), B = new Uint8Array(N * 4 * LEVELS);
    for (let l = 0; l < LEVELS; l++) this.levels.push({ h: H.subarray(N * 2 * l, N * 2 * (l + 1)), soil: A.subarray(N * 4 * l, N * 4 * (l + 1)), stone: B.subarray(N * 4 * l, N * 4 * (l + 1)), x: NaN, z: NaN });
    this.high = new THREE.DataArrayTexture(H, MAP, MAP, LEVELS); this.high.format = THREE.RGFormat; this.high.type = THREE.FloatType; this.high.internalFormat = 'RG32F';
    this.soil = new THREE.DataArrayTexture(A, MAP, MAP, LEVELS); this.stone = new THREE.DataArrayTexture(B, MAP, MAP, LEVELS);
    for (const t of [this.high, this.soil, this.stone]) { t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; }

    const g = new THREE.InstancedBufferGeometry(), pos: number[] = [], ix: number[] = []; g.instanceCount = 0;
    for (let z = 0; z <= PATCH; z++) for (let x = 0; x <= PATCH; x++) pos.push(x, 0, z);
    for (let z = 0; z < PATCH; z++) for (let x = 0; x < PATCH; x++) { const p = z * (PATCH + 1) + x, q = p + 1, r = p + PATCH + 1; ix.push(p, r, q, q, r, r + 1); } // the same way across as groundAt
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => +(i % 3 === 1)), 3)).setIndex(ix);
    this.node.setUsage(THREE.DynamicDrawUsage); this.texel.setUsage(THREE.DynamicDrawUsage); g.setAttribute('node', this.node); g.setAttribute('texel', this.texel);
    const more = { high: { value: this.high }, soil: { value: this.soil }, stone: { value: this.stone }, mid: this.mid, widest: this.widest, home: this.home, grain: { value: grain() }, picture: { value: ground.picture }, slide: this.slide, pools: ground.pools, time: wind, day, skyTop: sky.top, skyLow: sky.low, skySun: sky.sun, skyDir: sky.dir };
    const skin = (fine: { head: string; turn: string; more: Record<string, THREE.IUniform> } | null) => matte({}, s => {
      ground.shade(s); Object.assign(s.uniforms, more, this.cuts, fine?.more);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
          uniform highp sampler2DArray high, soil, stone; uniform vec2 mid; uniform int widest; attribute vec4 node; attribute vec2 texel; varying vec3 vSoil; varying vec4 vStone; varying vec2 vRoad; varying float vRaw, vMud, vWat; varying vec3 vRut; uniform highp sampler2D cuts; uniform float cut; uniform vec2 shift;
          vec2 both(ivec2 p, int l){ return texelFetch(high, ivec3(p & ${MAP - 1}, l), 0).rg; } float up(ivec2 p, int l){ return both(p, l).r; } float wat(ivec2 p, int l){ return both(p, l).g; }
          vec4 dirt(ivec2 p, int l){ return texelFetch(soil, ivec3(p & ${MAP - 1}, l), 0); }
          vec4 rocky(ivec2 p, int l){ return texelFetch(stone, ivec3(p & ${MAP - 1}, l), 0); }
          float sandyOf(float a){ return a < .5 ? a * 2.008 : 0.; } float mudOf(float a){ return a < .5 ? 0. : a * 2.008 - 1.; }
          float gone(ivec2 p){ return texelFetch(cuts, p & 63, 0).r; }
          vec2 way(float a, float cell){ float s = (a * 255. - 128.) / 127. * max(${ROAD_SEEN.toFixed(1)}, cell * 3.); return vec2(s, abs(s) - (cell > 6. ? cell * 1.5 : 0.)); }
          vec3 slope(ivec2 p, int l, int d, float cell){ return normalize(vec3(up(p - ivec2(d, 0), l) - up(p + ivec2(d, 0), l), 2. * cell * float(d), up(p - ivec2(0, d), l) - up(p + ivec2(0, d), l))); } ${fine?.head ?? ''}`)
        .replace('#include <beginnormal_vertex>', fine?.turn ?? `
          ivec2 ip = ivec2(texel + position.xz + .5); int l = int(node.z + .5); float cell = node.w; vec2 flat2 = node.xy + position.xz * cell, away2 = abs(flat2 - mid) / cell;
          float blend = l < widest ? clamp((max(away2.x, away2.y) - ${SHIFT0}.) / ${SHIFT1 - SHIFT0}., 0., 1.) : 0., tall = up(ip, l); vWat = wat(ip, l); vec3 objectNormal = slope(ip, l, 1, cell);
          vec4 ground1 = dirt(ip, l); vec4 raw = rocky(ip, l); vStone = vec4(raw.rgb, sandyOf(raw.a)); vMud = mudOf(raw.a); vRut = vec3(0.); vRoad = way(ground1.a, cell);
          if (blend > 0.) { ivec2 lo = ip >> 1, hi = (ip + 1) >> 1, p = ivec2(hi.x, lo.y), q = ivec2(lo.x, hi.y); int k = l + 1; float c2 = cell * 2.;
            vec2 b1 = both(p, k), b2 = both(q, k); tall = mix(tall, (b1.r + b2.r) * .5, blend); vWat = mix(vWat, (b1.g + b2.g) * .5, blend); objectNormal = normalize(mix(objectNormal, slope(p, k, 1, c2) + slope(q, k, 1, c2), vec3(blend, blend * .5, blend) * vec3(.5, 1., .5)));
            vec4 d1 = dirt(p, k), d2 = dirt(q, k); ground1.rgb = mix(ground1.rgb, (d1.rgb + d2.rgb) * .5, blend); vec4 s1 = rocky(p, k), s2 = rocky(q, k); vStone = mix(vStone, vec4((s1.rgb + s2.rgb) * .5, (sandyOf(s1.a) + sandyOf(s2.a)) * .5), blend); vMud = mix(vMud, (mudOf(s1.a) + mudOf(s2.a)) * .5, blend); vRoad = mix(vRoad, (way(d1.a, c2) + way(d2.a, c2)) * .5, blend); }
          vSoil = ground1.rgb; vRaw = tall;
          if (cut > .5 && l == 0 && max(away2.x, away2.y) < 60.) { vec2 w = (flat2 + shift) / 10.; ivec2 a = ivec2(floor(w - .01)), b = ivec2(floor(w + .01)); if (gone(a) * gone(b) * gone(ivec2(a.x, b.y)) * gone(ivec2(b.x, a.y)) > .5) tall -= 12.; }`)
        .replace('#include <begin_vertex>', `vec3 transformed = vec3(flat2.x, max(tall, vWat), flat2.y);`)
        .replace('at = (modelMatrix * vec4(position, 1.)).xyz;', 'at = transformed;').replace('#include <project_vertex>', 'at = transformed;\n#include <project_vertex>');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
          uniform sampler2D picture, grain; uniform vec2 slide; uniform float pools, home, time, day; uniform vec3 skyTop, skyLow, skySun, skyDir; varying vec3 vSoil; varying vec4 vStone; varying vec2 vRoad; varying float vRaw, vMud, vWat; varying vec3 vRut; ${MUDDY}`)
        .replace('#include <color_fragment>', `
          vec2 q = at.xz; vec4 fine = texture2D(grain, q / 16.), wide = texture2D(grain, q / 128. + .37), vast = texture2D(grain, (q + slide) / 1024. + .11); float sandy = vStone.a, deep = vWat - vRaw - max(0., at.y - vWat - .3) * 4.; /* no water climbs up a cliff between two corners of the grid */
          vec3 turf = vSoil * vSoil, k = turf * (.62 + .36 * wide.g + .3 * vast.g + .22 * mix(fine.r, fine.b, sandy) * (1. - .35 * sandy));
          k = mix(k, k * vec3(.80, 1.02, .74), smoothstep(.52, .72, wide.r) * .5 * (1. - sandy)); k = mix(k, k * vec3(1.16, 1.06, .86), smoothstep(.55, .8, vast.r) * .5 * (1. - sandy));
          float rough = (wide.a - .5) * .16 + (fine.a - .5) * .1, craggy = smoothstep(.83, .70, vUp + rough);
          vec3 cliff = vStone.rgb * vStone.rgb * (.62 + .42 * texture2D(grain, vec2((at.x + at.z) / 90., at.y / 26.)).g + .4 * texture2D(grain, vec2((at.x - at.z) / 24., at.y / 9.)).a); k = mix(k, cliff, craggy);
          float road = max(abs(vRoad.x), vRoad.y), wob = (fine.g - .5) * 1.5 + (fine.r - .5) * .8, on = 1. - smoothstep(${(ROAD_HALF - 0.5).toFixed(1)}, ${(ROAD_HALF + 0.3).toFixed(1)}, road + wob), rim = 1. - smoothstep(${ROAD_HALF.toFixed(1)}, ${(ROAD_HALF + 3).toFixed(1)}, road + wob);
          float rut = exp(-pow((abs(abs(road) - ${(ROAD_HALF / 2).toFixed(2)}) - 2.3) / .8, 2.)); vec3 track = mix(vec3(.56, .40, .245), turf * 1.1 + .04, .28) * (.78 + .3 * fine.g + .16 * fine.r) * (1. - .16 * rut); k = mix(k * (1. - .22 * rim), track, on);
          float beach = smoothstep(.9, .0, -deep); k *= 1. - .3 * beach;
          float bog = 0., pool = 0.; ${MUD_LOOK}
          diffuseColor.rgb = k; float lamp = 0.;
          if (home > .5) { vec2 e = abs(q); float inn = smoothstep(${SIZE / 2 - 2}., ${SIZE / 2 - 26}., max(e.x, e.y)); if (inn > 0.) { vec4 pic = texture2D(picture, vec2(q.x, -q.y) / ${SIZE.toFixed(1)} + .5); diffuseColor.rgb = mix(k, pic.rgb * pic.rgb, inn); lamp = pic.a * inn; } }
          vec3 gleam = vec3(0.); float isWet = 0.; if (bog > .02) gleam = shine(at, pool, bog, fine, wide);
          if (deep > -.4 && home * step(max(abs(q.x), abs(q.y)), 150.) < .5) { // water: clear at the edge, deep further out, with the sky in it
            vec2 u = q / 32.; float a = texture2D(grain, u * 1.1 + vec2(time * .011, time * .007)).g, b = texture2D(grain, u * 2.3 - vec2(time * .012, -time * .016)).g, c = texture2D(grain, u * .23 + vec2(.004, .003) * time).g; vec3 ray = at - cameraPosition; float far = length(ray), calm = 1. / (1. + far * .004); vec3 v = ray / far;
            vec3 n = normalize(vec3((a - .5) * .5 * calm + (c - .5) * .12, 1., (b - .5) * .5 * calm)), r = reflect(v, n); r.y = abs(r.y); vec3 mirror = mix(skyLow, skyTop, pow(clamp(r.y * 1.7 + .02, 0., 1.), .5));
            float edge = deep + (a - .5) * .35, d = smoothstep(.1, 7., edge); isWet = smoothstep(-.03, .05, edge); vec3 body = mix(mix(k * .75, vec3(.12, .34, .31), smoothstep(0., 2.2, edge)), vec3(.02, .13, .19), d);
            float f = .05 + .75 * pow(1. - max(dot(-v, n), 0.), 4.); float foam = smoothstep(.5, .1, edge + (b - .5) * .4 + sin(time * .8 + a * 9.) * .12); body = mix(body, vec3(.78, .84, .82), foam * .6 * step(vWat, -7.) * (1. - smoothstep(600., 2200., cameraPosition.y)));
            diffuseColor.rgb = mix(diffuseColor.rgb, body * (1. - f), isWet); gleam = (mirror * f + skySun * pow(max(dot(r, skyDir), 0.), 240.) * 2.) * isWet; }`)
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = lumps(normal, at.xz, bog, pool);')
        .replace('varying vec3 at;', 'varying vec3 at; varying float vUp;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = diffuseColor.rgb * vec3(1.5, .72, .3) * (lamp * pools) + gleam;');
      s.vertexShader = s.vertexShader.replace('varying vec3 at;', 'varying vec3 at; varying float vUp;').replace('#include <project_vertex>', 'vUp = objectNormal.y;\n#include <project_vertex>');
    }, fine ? 'fine' : 'wide');
    const m = skin(null); this.dress = (head, turn, more) => skin({ head, turn, more });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = 5; // after what stands on it, which hides much of it
  }

  private eye = [0, 0]; /** the maps go by numbers that run on when those of the game begin a new trip round */ private from = new Onward(); /** one trip round is no whole number of the widest clouds of colour */ private slide = { value: new THREE.Vector2() };
  private rect(l: number, x0: number, z0: number, x1: number, z1: number) { survey(this.levels[l], l, x0, z0, x1, z1); }
  /** Bring the maps up to date round this place, given in the world's own numbers. */
  private follow(x: number, z: number) {
    const fresh = (l: number, cx: number, cz: number) => { this.levels[l].x = cx; this.levels[l].z = cz; for (const t of [this.high, this.soil, this.stone]) { t.addLayerUpdate(l); t.needsUpdate = true; } }, { waits } = this;
    for (const s of beyond.got.splice(0)) { const w = waits[s.l]; if (!w || w.n !== s.n || s.id !== world()) continue; waits[s.l] = null; fillIn(this.levels[s.l], s); fresh(s.l, w.x, w.z); }
    for (let l = 0; l < LEVELS; l++) {
      if (!this.on[l]) { waits[l] = null; continue; } const o = this.levels[l], cell = cellOf(l), cx = Math.round(x / cell / 2) * 2, cz = Math.round(z / cell / 2) * 2; let dx = cx - o.x, dz = cz - o.z; if (dx === 0 && dz === 0) continue; const boxes: [number, number, number, number][] = [];
      if (!(Math.abs(dx) < SPAN && Math.abs(dz) < SPAN)) {
        const k = this.kept?.[l] ?? brought(l); if (k && Math.abs(cx - k.x) < SPAN && Math.abs(cz - k.z) < SPAN) { o.h.set(k.h); o.soil.set(k.soil); o.stone.set(k.stone); fresh(l, k.x, k.z); dx = cx - o.x; dz = cz - o.z; } // the meadow is remembered, so coming home is quick
        else { this.rect(l, cx - SPAN, cz - SPAN, cx + SPAN, cz + SPAN); dx = dz = 0; o.x = cx; o.z = cz; }
      }
      const soon = Math.max(Math.abs(dx), Math.abs(dz)) < (l < LEVELS - 1 ? 32 : 16); if (soon && waits[l]) continue; waits[l] = null;
      if (dx) boxes.push(dx > 0 ? [o.x + SPAN + 1, cz - SPAN, cx + SPAN, cz + SPAN] : [cx - SPAN, cz - SPAN, o.x - SPAN - 1, cz + SPAN]);
      if (dz) boxes.push(dz > 0 ? [cx - SPAN, o.z + SPAN + 1, cx + SPAN, cz + SPAN] : [cx - SPAN, cz - SPAN, cx + SPAN, o.z - SPAN - 1]);
      // A map reaches some rows further than it is looked at, so there is time to have the new ones made on the other thread. Only if that falls behind it is done here.
      if (soon && boxes.length && beyond.ask) { const n = ++this.asked; waits[l] = { n, x: cx, z: cz }; beyond.ask({ id: world(), l, n, boxes }); continue; }
      for (const b of boxes) this.rect(l, ...b); fresh(l, cx, cz);
    }
  }
  /** What the other thread is working out for each map, and where the middle of the map will be then. */ private waits: ({ n: number; x: number; z: number } | null)[] = []; private asked = 0;
  /** Before the maps are brought up to date: which of them are wanted from this height, and a few more rows of one that is still missing. Close to the ground nothing is put off. */
  private heed(x: number, z: number, h: number) {
    const { on } = this, wants = (l: number, k: number) => l >= FINEST.length || h < FINEST[l] * k;
    for (let l = 0; l < LEVELS; l++) if (on[l] && !wants(l, 1.15)) { on[l] = false; this.levels[l].x = this.levels[l].z = NaN; }
    let f = this.filling; if (f && !wants(f.l, 1.15)) f = this.filling = null; if (h < 320) for (let l = 0; l < LEVELS; l++) if (!on[l]) { on[l] = true; if (f?.l === l) f = this.filling = null; }
    if (!f) for (let l = LEVELS - 1; l >= 0 && !f; l--) if (!on[l] && wants(l, 1)) { const c = cellOf(l); f = this.filling = { l, x: Math.round(x / c / 2) * 2, z: Math.round(z / c / 2) * 2, row: -SPAN }; }
    if (f) { const t = performance.now(); while (f.row <= SPAN && performance.now() - t < 1.5) { this.rect(f.l, f.x - SPAN, f.z + f.row, f.x + SPAN, f.z + f.row); f.row++; }
      if (f.row > SPAN) { const o = this.levels[f.l]; o.x = f.x; o.z = f.z; on[f.l] = true; this.filling = null; for (const t of [this.high, this.soil, this.stone]) { t.addLayerUpdate(f.l); t.needsUpdate = true; } } }
    this.least = 0; while (!on[this.least]) this.least++;
  }
  /** A different world: work everything out again. */
  renew() { this.kept = null; this.filling = null; this.waits = []; for (const o of this.levels) o.x = o.z = NaN; }

  /** `focus`: where the machine is, as the scene counts. */
  update(focus: THREE.Vector3, camera: THREE.Camera) {
    const from = this.from.go(frame.x, frame.z), o = this.levels[this.least]; let x = focus.x + from.x, z = focus.z + from.z;
    if (!(Math.abs(x - o.x * cellOf(this.least)) < 2000 && Math.abs(z - o.z * cellOf(this.least)) < 2000)) { from.reset(frame.x, frame.z); x = focus.x + from.x; z = focus.z + from.z; } // it all has to be drawn afresh, so it may as well be in the numbers that the meadow is remembered in
    this.heed(x, z, camera.position.y - Math.max(0, landAt(camera.position.x + frame.x, camera.position.z + frame.z))); this.follow(x, z); this.eye = [camera.position.x, camera.position.z];
    if (!this.kept && Math.hypot(x, z) < 60 && !this.least) this.kept = this.levels.map(o => ({ h: o.h.slice(), soil: o.soil.slice(), stone: o.stone.slice(), x: o.x, z: o.z })), used();
    this.mid.value.set(focus.x, focus.z); this.slide.value.set((((from.x - frame.x) % 1024) + 1024) % 1024, (((from.z - frame.z) % 1024) + 1024) % 1024); this.cuts.shift.value.set(((frame.x % 640) + 640) % 640, ((frame.z % 640) + 640) % 640); this.home.value = frame.x || frame.z ? 0 : 1; this.centre = [x, z]; this.planes.setFromProjectionMatrix(this.m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const b of this.buckets) b.length = 0; const L = this.widest.value, wide = cellOf(L) * PATCH, reach = NEAR * cellOf(L), f = (v: number) => Math.floor(v / wide);
    for (let i = f(x - reach); i <= f(x + reach); i++) for (let j = f(z - reach); j <= f(z + reach); j++) this.choose(L, i, j);
    let n = 0; const a = this.node.array as Float32Array, t = this.texel.array as Float32Array;
    this.buckets.forEach((b, l) => { const cell = cellOf(l); for (let k = 0; k < b.length && n < MOST; k += 2, n++) { const u = b[k] * PATCH, w = b[k + 1] * PATCH; a[n * 4] = u * cell - from.x; a[n * 4 + 1] = w * cell - from.z; a[n * 4 + 2] = l; a[n * 4 + 3] = cell; t[n * 2] = u & 511; t[n * 2 + 1] = w & 511; } });
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n; this.node.needsUpdate = this.texel.needsUpdate = true;
  }
  private choose(l: number, i: number, j: number) {
    const { from } = this, wide = cellOf(l) * PATCH, x0 = i * wide, z0 = j * wide, [cx, cz] = this.centre, [ex, ez] = this.eye, sinks = bow.x * (Math.max(Math.abs(x0 - from.x - ex), Math.abs(x0 + wide - from.x - ex)) ** 2 + Math.max(Math.abs(z0 - from.z - ez), Math.abs(z0 + wide - from.z - ez)) ** 2);
    this.box.min.set(x0 - from.x, SEA - 1 - sinks, z0 - from.z); this.box.max.set(x0 + wide - from.x, TALLEST, z0 + wide - from.z); if (!this.planes.intersectsBox(this.box)) return;
    if (l > this.least) { const r = NEAR * cellOf(l - 1), dx = Math.max(x0 - cx, cx - x0 - wide), dz = Math.max(z0 - cz, cz - z0 - wide); if (Math.max(dx, dz) < r) { for (const u of [0, 1]) for (const w of [0, 1]) this.choose(l - 1, i * 2 + u, j * 2 + w); return; } }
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
