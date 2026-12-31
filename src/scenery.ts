import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Sim } from './sim.ts';
import { propQuat } from './sim.ts';
import { clamp, lerp, smooth } from './math.ts';
import { Ground, air, blades, growth, slopeAt, turf } from './ground.ts';
import { LandView } from './landview.ts';
import { GrowView } from './growview.ts';
import { PlaceView } from './placeview.ts';
import type { Place } from './places.ts';
import { leafColor, leaves, treeShapes } from './trees.ts';
import { pondWater } from './water.ts';
import { CELLS, CLEAR, COGS, DECK, HALL, HEIGHTS, JOBS, LANTERNS, POND, PROPS, SIZE, STEP, TREES, treeSize, exitAt, frame, groundAt, linkAt, rng, roadAt } from './world.ts';

const C = (h: string) => new THREE.Color(h);
const std = (color: string, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...o });

const DAY = { top: C('#2a86dc'), low: C('#cfeaf6'), fog: C('#cfe3e6'), sun: C('#ffe2b4'), sunI: 2.75, sky: C('#bcdcff'), ground: C('#8f9a5a'), hemi: 0.72, env: 0.5, glow: 0.5, puff: C('#ffffff'), fold: C('#b4cbe6'), day: 1 };
const DUSK = { top: C('#25306e'), low: C('#ff9f6b'), fog: C('#8a6a8e'), sun: C('#ff9a66'), sunI: 1.35, sky: C('#8b9be6'), ground: C('#4a4560'), hemi: 0.95, env: 0.3, glow: 4, puff: C('#ffb08a'), fold: C('#6a5590'), day: 0.34 };

/** How far away the machine is; the camera always looks straight at it. */
const sight = { value: 30 };
/** Thins out whatever stands between the camera and the machine, so a tree never hides what you are driving. */
export function seeThrough<T extends THREE.Material>(m: T): T { m.onBeforeCompile = thin; m.userData.see = true; return m; }
export function thin(s: THREE.WebGLProgramParametersWithUniforms) {
  s.uniforms.sight = sight;
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float sight;').replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      { float z = vViewPosition.z, cone = 6.5 * z / sight, open = smoothstep(cone * .65, cone, length(vViewPosition.xy)) * smoothstep(3., 13., z);
        if (z < sight - 4. && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) > max(open, .1)) discard; }`);
}

/** Light for the shine on the parts: our own sky with a broad soft sun in it, so plastic reflects the place it is in and not a grey room. */
export function skylight(): THREE.Scene {
  const s = new THREE.Scene(), m = new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 d; void main(){ vec3 n = normalize(d); float a = dot(n, normalize(vec3(-.62, .5, .55))), b = dot(n, normalize(vec3(.8, .45, -.5)));
      vec3 c = n.y > 0. ? mix(vec3(1.05, 1.08, 1.05), vec3(.42, .66, 1.05), sqrt(n.y)) : mix(vec3(.62, .62, .42), vec3(.36, .33, .2), sqrt(-n.y));
      gl_FragColor = vec4(c + vec3(7.5, 6.6, 5.2) * smoothstep(.86, .95, a) + vec3(1.6, 1.9, 2.3) * smoothstep(.8, .92, b), 1.); }` });
  s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), m)); return s;
}
/** A round soft dot, for smoke, fireflies and the glow round a lantern. */
export const soft = () => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!, f = g.createRadialGradient(32, 32, 0, 32, 32, 32); f.addColorStop(0, 'rgba(255,255,255,1)'); f.addColorStop(0.45, 'rgba(255,255,255,.55)'); f.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = f; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); };

/** How soon the distance turns to haze: nothing is lost at 300 studs, a mountain at 2500 is blue, and by 5500 only the sky is left. */
export const HAZE = 1 / 2900;
/** Half as wide as the ground that gets sharp shadows. They fade out before its edge, so nothing pops. */
const LIT = 56;
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replace(/return mix\( 1\.0, shadow, shadowIntensity \);/, 'vec2 rim = abs(shadowCoord.xy - .5); return mix(1., shadow, shadowIntensity * smoothstep(.5, .4, max(rim.x, rim.y)));');
const PUFFS = 34, SKY = 9600;
const AWAY = new THREE.Vector3(-84, 80, 74), AT = new THREE.Vector3(), M4 = new THREE.Matrix4();
export class Scenery {
  group = new THREE.Group();
  /** What can be knocked over at home. */ lamps: THREE.Object3D[] = []; posts: THREE.Object3D[] = []; private stems: [THREE.InstancedMesh, number, THREE.Matrix4][] = []; private felled: number[] = [];
  sun = new THREE.DirectionalLight();
  hemi = new THREE.HemisphereLight();
  grid: THREE.LineSegments;
  dusk = 0; duskGoal = 0;
  glow = 0.5;
  cogs: THREE.Object3D[] = [];
  private props: { mesh: THREE.Object3D; i: number }[] = [];
  private sky: THREE.ShaderMaterial;
  private clouds!: THREE.InstancedMesh; private drift: { at: THREE.Vector3; turn: THREE.Quaternion; size: THREE.Vector3 }[] = []; private fluff: THREE.ShaderMaterial;
  private lantern = std('#fff0c8', { emissive: '#ffb84d', emissiveIntensity: 0.4 });
  private flies: THREE.Points; private halos: THREE.Points;
  ground: Ground; private wind = { value: 0 }; private day = { value: 1 }; reach = { value: 105 }; // how far grass is drawn
  private scene: THREE.Scene;
  /** The light has moved along since the last frame. */ slid = true; private last = new THREE.Vector3(); private lawn!: THREE.Group;
  land: LandView; grow!: GrowView; places: PlaceView; /** has the player been there? */ been: (p: Place) => boolean = () => false; private near = true; private dome: THREE.Mesh;
  private water: THREE.Mesh; private right = new THREE.Vector3(); private upward = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    scene.add(this.group);
    const add = <T extends THREE.Object3D>(o: T, shadow = true) => { o.traverse(m => { m.castShadow = shadow; m.receiveShadow = true; }); this.group.add(o); return o; };
    scene.fog = new THREE.FogExp2('#f0dcc0', HAZE);

    // light and sky
    const s = this.sun; s.castShadow = true; s.shadow.mapSize.set(2048, 2048); s.shadow.bias = -0.0004; s.shadow.normalBias = 0.04; s.shadow.radius = 1.6;
    Object.assign(s.shadow.camera, { left: -LIT, right: LIT, top: LIT, bottom: -LIT, near: 1, far: 340 });
    scene.add(s, s.target, this.hemi);
    this.sky = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { top: { value: C('#fff') }, low: { value: C('#fff') }, sun: { value: C('#fff') }, dir: { value: new THREE.Vector3(-0.62, 0.36, 0.55).normalize() } },
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.)).xyww; }', // always as far off as can be
      fragmentShader: `varying vec3 d; uniform vec3 top, low, sun, dir;
        void main(){ vec3 n = normalize(d); float h = clamp(n.y*1.7+.02,0.,1.); vec3 c = mix(low, top, pow(h,.55)); c = mix(c, low + sun * .12, pow(1. - clamp(abs(n.y) * 3., 0., 1.), 2.) * .5);
        float a = max(dot(n,dir),0.); c += sun*(pow(a,350.)*1.6 + pow(a,7.)*.26); gl_FragColor = vec4(c,1.); #include <tonemapping_fragment>\n#include <colorspace_fragment>\n }`.replace('; #include', ';\n#include'),
    });
    const dome = this.dome = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 20), this.sky); dome.renderOrder = 9; dome.frustumCulled = false; this.group.add(dome); // last of what is solid, so only the sky you can see is worked out

    // ground
    const n = CELLS + 1, g = new THREE.PlaneGeometry(SIZE, SIZE, CELLS, CELLS).rotateX(-Math.PI / 2), pos = g.attributes.position, col = new Float32Array(pos.count * 3), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), j = Math.round((x + SIZE / 2) / STEP), k = Math.round((z + SIZE / 2) / STEP), h = HEIGHTS[j * n + k];
      pos.setY(i, h); turf(x, z, h, slopeAt(j, k), c).toArray(col, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals(); this.ground = new Ground(g);
    this.land = new LandView(this.ground, this.sky.uniforms as never, this.wind, this.day); scene.add(this.land.mesh); this.places = new PlaceView(scene, soft());
    this.water = pondWater(this.sky.uniforms as never, { value: (scene.fog as THREE.FogExp2).color }, this.wind, this.day); this.group.add(this.water);

    // deck, built from planks
    const tone = ['#b99569', '#ac865b', '#c4a478', '#a68056'].map(C), boards = Array.from({ length: 14 }, (_, i) => { const b = new RoundedBoxGeometry(DECK.hx * 2, 0.9, 1.985, 1, 0.045).translate(0, -0.45, -DECK.hz + 1 + i * 2), t = tone[(i * 7) % 4]; b.setAttribute('color', new THREE.BufferAttribute(new Float32Array(b.attributes.position.count * 3).map((_, k) => t.toArray()[k % 3]), 3)); return b; });
    add(new THREE.Mesh(mergeGeometries(boards)!, this.ground.planks()));
    const tip = new THREE.Shape([[-0.7, -0.45], [0.15, -0.45], [0.15, -1.1], [1.15, 0], [0.15, 1.1], [0.15, 0.45], [-0.7, 0.45]].map(([x, y]) => new THREE.Vector2(x, y))), front = add(new THREE.Mesh(new THREE.ShapeGeometry(tip).rotateX(-Math.PI / 2), std('#ee9a12', { polygonOffset: true, polygonOffsetFactor: -2 })), false); front.position.set(4, 0.012, -12.8); front.scale.set(2.2, 1, 0.9); // this way is forwards
    const lines: number[] = [];
    for (let x = -14; x <= 15; x++) lines.push(x - 0.5, 0, -11.5, x - 0.5, 0, 11.5);
    for (let z = -11; z <= 12; z++) lines.push(-14.5, 0, z - 0.5, 14.5, 0, z - 0.5);
    this.grid = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lines, 3)), new THREE.LineBasicMaterial({ color: '#4d3520', transparent: true, opacity: 0.32, depthWrite: false }));

    // props
    const tint: Record<string, THREE.Material> = { crate: std('#d3a565'), plank: std('#b8884f'), ball: std('#e4574a', { roughness: 0.35 }), pin: std('#f6f0e2', { roughness: 0.4 }), stone: std('#b1a898', { flatShading: true }), post: std('#f6f0e2') };
    PROPS.forEach((d, i) => {
      if (d.kind === 'deck' || d.kind === 'cargo' || d.kind === 'site') return; // errands draw their own
      const geo = d.shape === 'box' ? new THREE.BoxGeometry(d.size[0] * 2, d.size[1] * 2, d.size[2] * 2) : d.shape === 'ball' ? new THREE.SphereGeometry(d.size[0], 32, 20) : new THREE.CylinderGeometry(d.size[0] * (d.kind === 'pin' ? 0.6 : 1), d.size[0], d.size[1] * 2, 18);
      const m = new THREE.Mesh(geo, tint[d.kind]), o = new THREE.Group(); o.add(m);
      if (d.kind === 'crate') for (const s of [-1, 1]) for (const [a, b, q] of [[2.06, 0.3, 0.3], [0.3, 2.06, 0.3]]) for (const t of [-1, 1]) {
        const e = new THREE.Mesh(new THREE.BoxGeometry(a, b, q), tint.plank); e.position.set(a > 1 ? 0 : s * 0.88, a > 1 ? s * 0.88 : 0, t * 0.88); o.add(e);
      }
      if (d.kind === 'ball') { const b = new THREE.Mesh(new THREE.TorusGeometry(d.size[0], 0.12, 8, 40), tint.pin); o.add(b); }
      if (d.kind === 'pin') { const b = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 12), tint.pin); b.position.y = 1.5; const r = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.38, 0.2, 18), tint.ball); r.position.y = 0.8; o.add(b, r); }
      o.position.set(...d.pos); o.quaternion.set(...propQuat(d)); add(o);
      if (d.gives) { o.position.y -= d.size[1]; for (const m of o.children) m.position.y += d.size[1]; this.posts.push(o); return; }
      this.props.push({ mesh: o, i });
    });

    // trees: leaves and trunk in one, darker underneath as if they shade themselves, in lots so that what is behind you is left out
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), shapes = treeShapes(), bark = leaves();
    const lots = new Map<string, typeof TREES>(); for (const t of TREES) { const k = `${t.kind}|${Math.floor(t.x / 70)}|${Math.floor(t.z / 70)}`; (lots.get(k) ?? lots.set(k, []).get(k)!).push(t); }
    for (const ts of lots.values()) {
      const kind = ts[0].kind, L = new THREE.InstancedMesh(shapes[kind][0], bark, ts.length);
      ts.forEach((t, i) => {
        const k = treeSize(t); L.setMatrixAt(i, M.compose(new THREE.Vector3(t.x, t.y - 0.3, t.z), Q.setFromEuler(E.set(0, t.x * 3, 0)), new THREE.Vector3(k * 0.92, k * (0.95 + (i % 5) * 0.06), k * 0.92)));
        this.stems[TREES.indexOf(t)] = [L, i, M.clone()]; L.setColorAt(i, leafColor(kind, ((TREES.indexOf(t) * 0.137) % 1), C('#fff')));
      });
      add(L);
    }

    // grass and flowers, clear of the lane, the water and wherever errands begin and end
    const Rr = rng(11), clear = (x: number, z: number) => (Math.abs(x) < 17.6 && Math.abs(z) < 14.6) || (x > 16 && x < 27 && Math.abs(z) < CLEAR + 0.5) || Math.hypot(x - POND.x, z - POND.z) < POND.r + 1.5 && groundAt(x, z) < POND.level + 0.6 || roadAt(x, z).d < 4.7 || linkAt(x, z) < 4.7 || (e => e.d < e.half + 1.2)(exitAt(x, z))
      || JOBS.some(j => Math.hypot(x - j.to[0], z - j.to[2]) < j.r + 0.4 || (j.roof && Math.abs(x - j.to[0]) < HALL.hx + 0.4 && Math.abs(z - j.to[2]) < HALL.hz + 0.4) || Math.hypot(x - j.from[0], z - j.from[2]) < 2.6) ? 0 : 1;
    const kit = blades(this.wind, this.reach); this.lawn = growth(clear, groundAt, kit); this.group.add(this.lawn); this.grow = new GrowView(kit, this.reach); scene.add(this.grow.group);

    // lanterns along the lane
    for (const at of LANTERNS) {
      const o = new THREE.Group(); o.position.set(...at);
      const a = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.17, 6.2, 8), std('#4d4a46')); a.position.y = 3;
      const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.36, 1), this.lantern); b.position.y = 6.45;
      const h = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.4, 8), std('#4d4a46')); h.position.y = 6.95; o.add(a, b, h); add(o); this.lamps.push(o);
    }

    // clouds: one shape, turned and stretched, white where the sun is and cool in the folds
    const lump = mergeGeometries([[6.4, -11, 0, 0], [8.4, -2, 2.4, 2], [7, 7, 1, -1], [4.6, 14, -0.6, 1.5]].map(([r, x, y, z]) => new THREE.IcosahedronGeometry(r, 2).scale(1.2, 0.72, 1).translate(x, y, z)))!, lp = lump.attributes.position; for (let i = 0; i < lp.count; i++) if (lp.getY(i) < -1.4) lp.setY(i, -1.4 + (lp.getY(i) + 1.4) * 0.25);
    this.fluff = new THREE.ShaderMaterial({ uniforms: { puff: { value: C('#fff') }, fold: { value: C('#fff') }, low: this.sky.uniforms.low, dir: this.sky.uniforms.dir }, vertexShader: 'varying vec3 n; varying float h, far; void main(){ n = normalize(mat3(instanceMatrix) * normal); h = position.y; vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.); far = length(p.xyz); gl_Position = projectionMatrix * p; }',
      fragmentShader: `varying vec3 n; varying float h, far; uniform vec3 puff, fold, low, dir; void main(){ vec3 v = normalize(n); float k = smoothstep(-.35, .75, dot(v, dir) * .7 + v.y * .45); vec3 c = mix(fold, puff, k); gl_FragColor = vec4(mix(mix(c, low, .28 * (1. - smoothstep(-2., 5., h))), low, smoothstep(1800., 5200., far)), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
    this.clouds = new THREE.InstancedMesh(lump, this.fluff, PUFFS); this.clouds.frustumCulled = false; this.clouds.renderOrder = 8; this.group.add(this.clouds);
    for (let i = 0; i < PUFFS; i++) { // high over the highest peak, and as big as clouds are
      const k = 11 + Rr() * 11; this.drift.push({ at: new THREE.Vector3((Rr() - 0.5) * SKY, 620 + Rr() * 420, (Rr() - 0.5) * SKY), turn: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Rr() * 6), size: new THREE.Vector3(k * 1.3, k * (0.7 + Rr() * 0.4), k) });
    }

    // golden cogs
    const shape = new THREE.Shape(); for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2, r = i % 4 < 2 ? 0.85 : 0.66; if (i) shape.lineTo(Math.cos(a) * r, Math.sin(a) * r); else shape.moveTo(r, 0); }
    shape.holes.push(new THREE.Path().absarc(0, 0, 0.3, 0, Math.PI * 2, true));
    const cg = new THREE.ExtrudeGeometry(shape, { depth: 0.18, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2 }).translate(0, 0, -0.09), gold = new THREE.MeshStandardMaterial({ color: '#ffc83d', metalness: 0.55, roughness: 0.25, emissive: '#c98500', emissiveIntensity: 0.45 });
    for (const k of COGS) { const m = add(new THREE.Mesh(cg, gold)); m.position.set(...k.pos); this.cogs.push(m); }

    const dot = soft(), fp = new Float32Array(240 * 3).map((_, i) => (i % 3 === 1 ? 0.6 + Rr() * 3 : (Rr() - 0.5) * 80));
    this.flies = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(fp, 3)), new THREE.PointsMaterial({ color: '#ffe08a', size: 0.42, map: dot, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.halos = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(LANTERNS.flatMap(([x, y, z]) => [x, y + 6.45, z]), 3)), new THREE.PointsMaterial({ color: '#ffb35c', size: 6.5, map: dot, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.group.add(this.flies, this.halos);
    this.light(0);
  }

  /** Less for a slow computer to do, in ways that hardly show: shadows from a smaller picture, and grass only close by. */
  trim() { const { shadow } = this.sun; if (shadow.mapSize.x <= 1024) return; shadow.mapSize.set(1024, 1024); shadow.map?.dispose(); shadow.map = null; this.reach.value = 62; this.grow.trim(); }
  /** A tree of the meadow came down, or (with -1) all stand again. */
  fellTree(i: number, down: boolean) { const set = (k: number, m: THREE.Matrix4) => { const [o, n] = this.stems[k]; o.setMatrixAt(n, m); o.instanceMatrix.needsUpdate = true; }; if (down) { set(i, M4.makeScale(0, 0, 0)); this.felled.push(i); } else { for (const k of this.felled) set(k, this.stems[k][2]); this.felled.length = 0; } }
  /** A lantern that lies on the ground gives no light. */
  lampOut(i: number, dark: boolean) { (this.lamps[i].children[1] as THREE.Mesh).material = dark ? this.dead : this.lantern; const p = this.halos.geometry.attributes.position; p.setY(i, dark ? -999 : LANTERNS[i][1] + 6.45); p.needsUpdate = true; this.ground.lamp(i, !dark); }
  private dead = std('#8a857a');
  /** Another world lies round the meadow now. */
  renew() { this.land.renew(); this.grow.renew(); this.places.renew(); this.ready = false; }
  private ready = false;

  private light(t: number) {
    const mix = (k: 'top' | 'low' | 'fog' | 'sun' | 'sky' | 'ground' | 'puff' | 'fold', o: THREE.Color) => o.copy(DAY[k]).lerp(DUSK[k], t);
    mix('top', this.sky.uniforms.top.value); mix('low', this.sky.uniforms.low.value); mix('sun', this.sky.uniforms.sun.value);
    this.scene.environmentIntensity = lerp(DAY.env, DUSK.env, t);
    mix('fog', (this.scene.fog as THREE.FogExp2).color); mix('sun', this.sun.color); mix('sky', this.hemi.color); mix('ground', this.hemi.groundColor);
    mix('puff', this.fluff.uniforms.puff.value); mix('fold', this.fluff.uniforms.fold.value); this.day.value = lerp(DAY.day, DUSK.day, t); air.value.setRGB(0.42, 0.48, 0.58).multiplyScalar(this.scene.environmentIntensity / DAY.env); this.ground.pools.value = t * 1.15; this.sun.intensity = lerp(DAY.sunI, DUSK.sunI, t); this.hemi.intensity = lerp(DAY.hemi, DUSK.hemi, t);
    this.glow = lerp(DAY.glow, DUSK.glow, t); this.lantern.emissiveIntensity = this.glow;
    (this.flies.material as THREE.PointsMaterial).opacity = t * 0.95; (this.halos.material as THREE.PointsMaterial).opacity = t * 0.5; this.flies.visible = this.halos.visible = t > 0;
  }

  /** The colours of the sky right now. */
  get heaven() { const { top, low } = this.sky.uniforms; return { top, low } as Record<'top' | 'low', { value: THREE.Color }>; }
  /** Is the meadow near enough to be worth drawing? */
  get atHome() { return this.near; }
  update(dt: number, time: number, focus: THREE.Vector3, sim: Sim, far: number, camera: THREE.Camera) {
    sight.value = far; camera.updateMatrixWorld(); this.near = !frame.x && !frame.z && Math.hypot(focus.x, focus.z) < 2400; for (const o of this.group.children) if (o !== this.clouds && o !== this.dome) o.visible = this.near; if (!this.dusk) this.flies.visible = this.halos.visible = false;
    this.land.update(focus, camera); this.grow.update(focus, !this.ready); this.places.update(focus.x + frame.x, focus.z + frame.z, time, this.dusk, this.been, !this.ready); this.ready = true;
    if (this.dusk !== this.duskGoal) { this.dusk += clamp(this.duskGoal - this.dusk, -dt * 0.6, dt * 0.6); this.light(smooth(0, 1, this.dusk)); }
    // The light moves in whole dots of its shadow picture. In between, every edge would crawl as you drive.
    const { right, upward } = this, dot = (2 * LIT) / this.sun.shadow.mapSize.x, t = this.sun.target.position.copy(focus); right.set(37, 0, 42).normalize(); upward.set(-42, 40, 37).normalize().cross(right).normalize();
    const { x, y, z } = AT.copy(this.last); for (const a of [right, upward]) { const d = t.dot(a); t.addScaledVector(a, Math.round(d / dot) * dot - d); }
    this.sun.position.copy(t).add(AWAY); this.slid = x !== t.x || y !== t.y || z !== t.z; this.last.copy(t);
    for (const l of this.lawn.children as THREE.InstancedMesh[]) l.visible = this.near && l.boundingSphere!.center.distanceTo(focus) < l.boundingSphere!.radius + this.reach.value + far; this.wind.value = time;
    for (const { mesh, i } of this.props) { if (sim.props[i].body) { const { p, q } = sim.propPose(i); mesh.position.set(...p); mesh.quaternion.set(...q); } }
    const wrap = (v: number, by: number) => v - Math.round((v - by) / SKY) * SKY, X = focus.x + frame.x, Z = focus.z + frame.z;
    this.drift.forEach((c, i) => { c.at.x += dt * (5 + (i % 3) * 2); this.clouds.setMatrixAt(i, M4.compose(AT.set(wrap(c.at.x, X) - frame.x, c.at.y, wrap(c.at.z, Z) - frame.z), c.turn, c.size)); }); this.clouds.instanceMatrix.needsUpdate = true;
    this.cogs.forEach((c, i) => { c.rotation.y = time * 1.4 + i; c.position.y = COGS[i].pos[1] + Math.sin(time * 1.8 + i) * 0.15; });
    this.flies.position.set(focus.x + Math.sin(time * 0.3) * 2, groundAt(focus.x, focus.z) + Math.sin(time * 0.7) * 0.4, focus.z + Math.cos(time * 0.24) * 2);
    this.water.position.y = POND.level + Math.sin(time * 0.8) * 0.03;
  }
}
