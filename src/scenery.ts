import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Sim } from './sim.ts';
import { propQuat } from './sim.ts';
import { clamp, lerp, smooth } from './math.ts';
import { CELLS, COGS, DECK, HALL, HEIGHTS, JOBS, LANTERNS, POND, PROPS, SIZE, STEP, TREES, groundAt, linkAt, rng, roadAt, roadDist } from './world.ts';

const C = (h: string) => new THREE.Color(h);
const std = (color: string, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, ...o });

const DAY = { top: C('#2f8fd8'), low: C('#d3eef4'), fog: C('#e4e6d2'), sun: C('#ffd9a0'), sunI: 2.9, sky: C('#cfe6ee'), ground: C('#8a8f5c'), hemi: 0.8, env: 0.3, glow: 0.5 };
const DUSK = { top: C('#1f2a50'), low: C('#d98276'), fog: C('#6d5f7c'), sun: C('#ff9c78'), sunI: 0.9, sky: C('#7c86b8'), ground: C('#3f4252'), hemi: 0.6, env: 0.16, glow: 4 };

/** How far away the machine is; the camera always looks straight at it. */
const sight = { value: 30 };
/** Thins out whatever stands between the camera and the machine, so a tree never hides what you are driving. */
export function seeThrough<T extends THREE.Material>(m: T): T {
  m.onBeforeCompile = s => {
    s.uniforms.sight = sight;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float sight;').replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      { float z = vViewPosition.z, cone = 6.5 * z / sight, open = smoothstep(cone * .65, cone, length(vViewPosition.xy));
        if (z < sight - 4. && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) > max(open, .1)) discard; }`);
  };
  return m;
}

export class Scenery {
  group = new THREE.Group();
  sun = new THREE.DirectionalLight();
  hemi = new THREE.HemisphereLight();
  grid: THREE.LineSegments;
  dusk = 0; duskGoal = 0;
  glow = 0.5;
  cogs: THREE.Object3D[] = [];
  private props: { mesh: THREE.Object3D; i: number }[] = [];
  private sky: THREE.ShaderMaterial;
  private clouds: THREE.Object3D[] = []; private fluff: THREE.MeshStandardMaterial;
  private lantern = std('#fff0c8', { emissive: '#ffb84d', emissiveIntensity: 0.4 });
  private flies: THREE.Points;
  private scene: THREE.Scene;
  private water: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    scene.add(this.group);
    const add = <T extends THREE.Object3D>(o: T, shadow = true) => { o.traverse(m => { m.castShadow = shadow; m.receiveShadow = true; }); this.group.add(o); return o; };
    scene.fog = new THREE.Fog('#f0dcc0', 90, 260);

    // light and sky
    const s = this.sun; s.castShadow = true; s.shadow.mapSize.set(2048, 2048); s.shadow.bias = -0.0004; s.shadow.normalBias = 0.04;
    Object.assign(s.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 160 });
    scene.add(s, s.target, this.hemi);
    this.sky = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { top: { value: C('#fff') }, low: { value: C('#fff') }, sun: { value: C('#fff') }, dir: { value: new THREE.Vector3(-0.62, 0.36, 0.55).normalize() } },
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: `varying vec3 d; uniform vec3 top, low, sun, dir;
        void main(){ vec3 n = normalize(d); float h = clamp(n.y*1.7+.02,0.,1.); vec3 c = mix(low, top, pow(h,.5));
        float a = max(dot(n,dir),0.); c += sun*(pow(a,350.)*1.6 + pow(a,9.)*.22); gl_FragColor = vec4(c,1.); #include <tonemapping_fragment>\n#include <colorspace_fragment>\n }`.replace('; #include', ';\n#include'),
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 20), this.sky); dome.renderOrder = -1; this.group.add(dome);

    // ground
    const n = CELLS + 1, g = new THREE.PlaneGeometry(SIZE, SIZE, CELLS, CELLS).rotateX(-Math.PI / 2), pos = g.attributes.position, col = new Float32Array(pos.count * 3), R = rng(3);
    const grass = C('#86a953'), lush = C('#6b9a4e'), dry = C('#b9b566'), dirt = C('#c9a273'), rock = C('#a59c8c'), sand = C('#d9c396'), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), j = Math.round((x + SIZE / 2) / STEP), k = Math.round((z + SIZE / 2) / STEP), h = HEIGHTS[j * n + k];
      pos.setY(i, h);
      const slope = Math.hypot(groundAt(x + 1, z) - groundAt(x - 1, z), groundAt(x, z + 1) - groundAt(x, z - 1)) / 2;
      c.copy(grass).lerp(lush, clamp(Math.sin(x * 0.07) * Math.cos(z * 0.09) + 0.4, 0, 1)).lerp(dry, clamp(h / 15, 0, 0.75)).lerp(rock, smooth(0.6, 1.1, slope));
      c.lerp(dirt, 1 - smooth(2.6, 5.4, Math.min(roadDist[j * n + k], linkAt(x, z)))).lerp(sand, 1 - smooth(POND.level - 0.1, POND.level + 0.9, h + (Math.hypot(x - POND.x, z - POND.z) > 24 ? 9 : 0)));
      c.multiplyScalar(0.95 + R() * 0.1); c.toArray(col, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
    const land = add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })), false); land.receiveShadow = true;
    this.water = add(new THREE.Mesh(new THREE.CircleGeometry(POND.r * 1.45, 40).rotateX(-Math.PI / 2), std('#5fa6b0', { roughness: 0.42, transparent: true, opacity: 0.84 })), false);
    this.water.position.set(POND.x, POND.level, POND.z);

    // deck, built from planks
    const wood = ['#c79a68', '#bd8e5c', '#cfa674', '#b98a5a'].map(w => std(w, { roughness: 0.75 }));
    for (let i = 0; i < 14; i++) { const p = add(new THREE.Mesh(new THREE.BoxGeometry(DECK.hx * 2, 0.9, 1.94), wood[(i * 7) % 4])); p.position.set(0, -0.45, -DECK.hz + 1 + i * 2); }
    const tip = new THREE.Shape([[-0.7, -0.45], [0.15, -0.45], [0.15, -1.1], [1.15, 0], [0.15, 1.1], [0.15, 0.45], [-0.7, 0.45]].map(([x, y]) => new THREE.Vector2(x, y))), front = add(new THREE.Mesh(new THREE.ShapeGeometry(tip).rotateX(-Math.PI / 2), std('#ffc22e', { polygonOffset: true, polygonOffsetFactor: -2 })), false); front.position.set(4, 0.012, -12.8); front.scale.set(2.2, 1, 0.9); // this way is forwards
    const lines: number[] = [];
    for (let x = -14; x <= 15; x++) lines.push(x - 0.5, 0, -11.5, x - 0.5, 0, 11.5);
    for (let z = -11; z <= 12; z++) lines.push(-14.5, 0, z - 0.5, 14.5, 0, z - 0.5);
    this.grid = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lines, 3)), new THREE.LineBasicMaterial({ color: '#4d3520', transparent: true, opacity: 0.22, depthWrite: false }));

    // props
    const tint: Record<string, THREE.Material> = { crate: std('#d3a565'), plank: std('#c58f58'), ball: std('#e4574a', { roughness: 0.35 }), pin: std('#f6f0e2', { roughness: 0.4 }), stone: std('#b1a898', { flatShading: true }), post: std('#f6f0e2') };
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
      this.props.push({ mesh: o, i });
    });

    // trees
    const blob = (r: number, x: number, y: number, z: number) => new THREE.IcosahedronGeometry(r, 1).translate(x, y, z);
    const leaf = [mergeGeometries([blob(2, 0, 5, 0), blob(1.4, 1.2, 4.2, 0.4), blob(1.3, -1, 4.3, -0.7), blob(1.1, 0.1, 6.3, 0.3)])!,
      mergeGeometries([new THREE.ConeGeometry(2, 3, 8).translate(0, 3.4, 0), new THREE.ConeGeometry(1.6, 2.6, 8).translate(0, 5, 0), new THREE.ConeGeometry(1.1, 2.2, 8).translate(0, 6.5, 0)])!];
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();
    [0, 1].forEach(kind => {
      const ts = TREES.filter(t => t.kind === kind);
      const L = new THREE.InstancedMesh(leaf[kind], seeThrough(std('#ffffff', { flatShading: true })), ts.length), T = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.26, 0.42, 4, 7).translate(0, 1.6, 0), seeThrough(std('#8a6244')), ts.length);
      ts.forEach((t, i) => {
        M.compose(new THREE.Vector3(t.x, t.y - 0.1, t.z), Q.setFromEuler(E.set(0, t.x * 3, 0)), new THREE.Vector3(t.s, t.s * (0.9 + (i % 5) * 0.06), t.s));
        L.setMatrixAt(i, M); T.setMatrixAt(i, M);
        L.setColorAt(i, C(kind ? '#4f7f58' : ['#7da24c', '#92ab4c', '#d49a45', '#6f9a50', '#c97f45'][i % 5]).multiplyScalar(0.92 + (i % 4) * 0.05));
      });
      L.frustumCulled = T.frustumCulled = false; add(L); add(T);
    });

    // tufts and flowers
    const tuft = mergeGeometries([0, 1, 2, 3].map(i => new THREE.ConeGeometry(0.07, 0.7, 3).translate(0, 0.3, 0).rotateX(0.35).rotateY(i * 1.7)))!;
    const spots: [number, number][] = [], Rr = rng(11);
    while (spots.length < 5200) { const x = (Rr() - 0.5) * 240, z = (Rr() - 0.5) * 240; if ((Math.abs(x) < 22 && Math.abs(z) < 17) || Math.hypot(x - POND.x, z - POND.z) < POND.r + 2 || roadAt(x, z).d < 4.6 || linkAt(x, z) < 4.6) continue; spots.push([x, z]); }
    const sow = (geo: THREE.BufferGeometry, m: THREE.Material, list: [number, number][], colors: string[], lift: number) => {
      const I = new THREE.InstancedMesh(geo, m, list.length);
      list.forEach(([x, z], i) => { const k = (0.7 + Rr() * 0.9) * (JOBS.some(j => Math.hypot(x - j.to[0], z - j.to[2]) < j.r + 0.4 || (j.roof && Math.abs(x - j.to[0]) < HALL.hx + 0.4 && Math.abs(z - j.to[2]) < HALL.hz + 0.4) || Math.hypot(x - j.from[0], z - j.from[2]) < 2.6) ? 0 : 1); M.compose(new THREE.Vector3(x, groundAt(x, z) + lift * k, z), Q.setFromEuler(E.set(0, Rr() * 6, 0)), new THREE.Vector3(k, k, k)); I.setMatrixAt(i, M); I.setColorAt(i, C(colors[i % colors.length])); });
      I.frustumCulled = false; I.receiveShadow = true; this.group.add(I);
    };
    sow(tuft, std('#fff'), spots.slice(0, 4300), ['#93b45a', '#7ba04f', '#a9b862', '#88a94f'], -0.05);
    sow(mergeGeometries([new THREE.SphereGeometry(0.15, 8, 6).scale(1, 0.6, 1).translate(0, 0.5, 0), new THREE.CylinderGeometry(0.02, 0.02, 0.5, 4).translate(0, 0.25, 0)])!, std('#fff'), spots.slice(4300), ['#fff6e0', '#f4b9a7', '#ffd75e', '#c9a7dc'], 0);

    // lanterns along the lane
    for (const at of LANTERNS) {
      const o = new THREE.Group(); o.position.set(...at);
      const a = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 2.6, 8), std('#6b4c37')); a.position.y = 1.2;
      const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 1), this.lantern); b.position.y = 2.7;
      const h = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.35, 8), std('#6b4c37')); h.position.y = 3.1; o.add(a, b, h); add(o);
    }

    // clouds
    this.fluff = new THREE.MeshStandardMaterial({ color: '#fff9f0', emissive: '#fff4e6', roughness: 1, transparent: true, opacity: 0.92, fog: false });
    for (let i = 0; i < 18; i++) {
      const o = new THREE.Mesh(mergeGeometries([0, 1, 2, 3].map(k => new THREE.IcosahedronGeometry(5 + ((i + k) % 3) * 2, 2).scale(1.3, 0.6, 1).translate(k * 7 - 10, (k % 2) * 2, (k % 3) * 3)))!, this.fluff);
      const a = i * 2.4 + Rr() * 0.6, r = 170 + Rr() * 70; o.position.set(Math.cos(a) * r, 33 + Rr() * 34, Math.sin(a) * r); o.rotation.y = Rr() * 6; this.clouds.push(o); this.group.add(o); // low enough to see from a car, clear of the hills
    }

    // golden cogs
    const shape = new THREE.Shape(); for (let i = 0; i < 40; i++) { const a = (i / 40) * Math.PI * 2, r = i % 4 < 2 ? 0.85 : 0.66; if (i) shape.lineTo(Math.cos(a) * r, Math.sin(a) * r); else shape.moveTo(r, 0); }
    shape.holes.push(new THREE.Path().absarc(0, 0, 0.3, 0, Math.PI * 2, true));
    const cg = new THREE.ExtrudeGeometry(shape, { depth: 0.18, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2 }).translate(0, 0, -0.09), gold = new THREE.MeshStandardMaterial({ color: '#ffc83d', metalness: 0.55, roughness: 0.25, emissive: '#c98500', emissiveIntensity: 0.45 });
    for (const k of COGS) { const m = add(new THREE.Mesh(cg, gold)); m.position.set(...k.pos); this.cogs.push(m); }

    const fp = new Float32Array(240 * 3).map((_, i) => (i % 3 === 1 ? 0.6 + Rr() * 3 : (Rr() - 0.5) * 80));
    this.flies = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(fp, 3)), new THREE.PointsMaterial({ color: '#ffe08a', size: 0.2, transparent: true, opacity: 0, depthWrite: false }));
    this.group.add(this.flies);
    this.light(0);
  }

  private light(t: number) {
    const mix = (k: 'top' | 'low' | 'fog' | 'sun' | 'sky' | 'ground', o: THREE.Color) => o.copy(DAY[k]).lerp(DUSK[k], t);
    mix('top', this.sky.uniforms.top.value); mix('low', this.sky.uniforms.low.value); mix('sun', this.sky.uniforms.sun.value);
    mix('fog', (this.scene.fog as THREE.Fog).color); mix('sun', this.sun.color); mix('sky', this.hemi.color); mix('ground', this.hemi.groundColor);
    this.fluff.emissiveIntensity = lerp(0.34, 0.03, t); this.sun.intensity = lerp(DAY.sunI, DUSK.sunI, t); this.hemi.intensity = lerp(DAY.hemi, DUSK.hemi, t);
    this.scene.environmentIntensity = lerp(DAY.env, DUSK.env, t);
    this.glow = lerp(DAY.glow, DUSK.glow, t); this.lantern.emissiveIntensity = this.glow;
    (this.flies.material as THREE.PointsMaterial).opacity = t * 0.9;
  }

  update(dt: number, time: number, focus: THREE.Vector3, sim: Sim, far: number) {
    sight.value = far;
    if (this.dusk !== this.duskGoal) { this.dusk += clamp(this.duskGoal - this.dusk, -dt * 0.6, dt * 0.6); this.light(smooth(0, 1, this.dusk)); }
    this.sun.target.position.copy(focus); this.sun.position.copy(focus).add(new THREE.Vector3(-42, 40, 37));
    for (const { mesh, i } of this.props) { if (sim.props[i].body) { const { p, q } = sim.propPose(i); mesh.position.set(...p); mesh.quaternion.set(...q); } }
    this.clouds.forEach((c, i) => { c.position.x += dt * (0.8 + (i % 3) * 0.3); if (c.position.x > 250) c.position.x = -250; });
    this.cogs.forEach((c, i) => { c.rotation.y = time * 1.4 + i; c.position.y = COGS[i].pos[1] + Math.sin(time * 1.8 + i) * 0.15; });
    this.flies.position.set(focus.x + Math.sin(time * 0.3) * 2, groundAt(focus.x, focus.z) + Math.sin(time * 0.7) * 0.4, focus.z + Math.cos(time * 0.24) * 2);
    this.water.position.y = POND.level + Math.sin(time * 0.8) * 0.03;
  }
}
