import * as THREE from 'three';
import type { Mid, Motion } from './build.ts';
import { carried } from './build.ts';
import type { View } from './meshes.ts';
import { Outline } from './outline.ts';
import { Weld, loose } from './weld.ts';

/** Diagonal stripes over what does not fit, the same on screen from everywhere, so it does not take an eye for red. */
const HATCH = `if (stripes > .0 && mod(gl_FragCoord.x - gl_FragCoord.y, 15. * stripes) < 6.5 * stripes) { diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.62, .04, .02), .85); diffuseColor.a = min(1., diffuseColor.a + .2); }`;

/**
 * A see-through double of parts: laid over them to show what is chosen, or carried about as what is in hand. In hand, parts keep
 * their own colours, dimmed, with their edges drawn; what does not fit is striped as well.
 * It is a single mesh made from the models that are there already, so moving it costs nothing, however many parts it has.
 */
export class Double {
  private weld = new Weld(); private more = new THREE.Group(); private tint = new THREE.Vector4(); private glow = { value: 0 }; private stripes = { value: 0 }; private skin: THREE.MeshStandardMaterial; private home = new THREE.Matrix4();
  /** drawn first, into the depth only, so that a see-through part does not show its own insides */ private front: THREE.Mesh | null = null; /** the same shape a little fatter and inside out, which leaves a line all round it, dark outside and light inside */ private rims: THREE.Mesh[] = []; private lines: Outline | null = null; private over: boolean; private skins = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  constructor(bench: THREE.Object3D, over: boolean) {
    this.over = over; const skin = this.skin = this.weld.mesh.material as THREE.MeshStandardMaterial, was = skin.onBeforeCompile, tint = { value: this.tint };
    skin.onBeforeCompile = (s, r) => {
      was.call(skin, s, r); s.uniforms.tint = tint; s.uniforms.glow = this.glow; s.uniforms.stripes = this.stripes;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 tint; uniform float glow, stripes;').replace('diffuseColor.rgb = vSkin.rgb;', `diffuseColor.rgb = mix(vSkin.rgb, tint.rgb, tint.a); ${HATCH}`).replace('totalEmissiveRadiance = vGlow;', 'totalEmissiveRadiance = mix(vGlow, tint.rgb, glow);');
    };
    skin.customProgramCacheKey = () => 'double'; skin.transparent = true; skin.polygonOffset = true; skin.depthWrite = false;
    if (over) { skin.polygonOffsetFactor = -1; skin.polygonOffsetUnits = -4; }
    else {
      skin.polygonOffsetFactor = 1; skin.polygonOffsetUnits = 2; const m = new THREE.MeshStandardMaterial({ colorWrite: false, transparent: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 }); m.onBeforeCompile = was; m.customProgramCacheKey = () => 'doublefront';
      this.front = new THREE.Mesh(this.weld.mesh.geometry, m); this.front.renderOrder = 1; this.front.matrixAutoUpdate = false; this.lines = new Outline(bench); bench.add(this.front);
      this.rims = ([[3.8, '#17222b'], [1.7, '#fff6dc']] as const).map(([wide, c], i) => {
        const m = new THREE.MeshStandardMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false }), w = { value: wide }, colour = { value: new THREE.Color(c) }, size = { value: new THREE.Vector2(1, 1) };
        m.onBeforeCompile = (s, r) => { was.call(m, s, r); Object.assign(s.uniforms, { wide: w, rim: colour, size }); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float wide; uniform vec2 size;').replace('#include <project_vertex>', '#include <project_vertex>\nvec2 way = (projectionMatrix * vec4(-transformedNormal, 0.)).xy * size; gl_Position.xy += way / max(length(way), 1e-6) * wide * 2. / size * gl_Position.w;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 rim;').replace('#include <opaque_fragment>', 'gl_FragColor = vec4(rim, 1.);'); }; m.customProgramCacheKey = () => 'doublerim';
        const o = new THREE.Mesh(this.weld.mesh.geometry, m); o.renderOrder = 3 + i; o.matrixAutoUpdate = false; o.onBeforeRender = r => { r.getSize(size.value); }; o.userData.rim = colour.value; return o;
      }); bench.add(...this.rims); this.fits(true);
    }
    this.weld.mesh.castShadow = this.weld.mesh.receiveShadow = false; this.weld.mesh.renderOrder = 2; this.more.matrixAutoUpdate = false; bench.add(this.weld.mesh, this.more); this.hide();
  }
  hide() { this.show(false); }
  show(on: boolean) { this.weld.mesh.visible = on; this.more.visible = on && this.more.children.length > 0; for (const o of this.full) o.visible = on; this.lines?.show(on); }
  private get full() { return this.front ? [this.front, ...this.rims] : []; }
  get on() { return this.weld.mesh.visible || this.more.visible; }
  get objects(): THREE.Object3D[] { return [this.weld.mesh, this.more, ...this.full, ...(this.lines?.objects ?? [])]; }
  colour(c: string, how: number, glow: number, opacity: number) { const k = new THREE.Color(c); this.tint.set(k.r, k.g, k.b, how); this.glow.value = glow; this.skin.opacity = opacity; for (const [from, to] of this.skins) this.paint(from, to); }
  /** How something in hand looks when it may go here, and when it may not. */
  fits(ok: boolean) { this.stripes.value = ok ? 0 : Math.min(2, devicePixelRatio || 1); this.lines?.fits(ok); this.rims[1]?.userData.rim.set(ok ? '#fff6dc' : '#ffb3a6'); this.colour('#77858f', 0.2, 0.05, ok ? 0.8 : 0.7); }
  private paint(from: THREE.Material, to: THREE.MeshStandardMaterial) { const c = (from as THREE.MeshStandardMaterial).color, t = this.tint; if (c) to.color.copy(c).lerp(new THREE.Color(t.x, t.y, t.z), t.w); to.opacity = this.skin.opacity * (from.transparent ? Math.max(0.4, from.opacity) : 1); to.emissive.setRGB(t.x, t.y, t.z); to.emissiveIntensity = this.glow.value; }
  /** Glass and the links of a chain are drawn by themselves, in the same manner. */
  private like(from: THREE.Material) {
    let m = this.skins.get(from); if (m) return m; m = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: !this.over, polygonOffset: true, polygonOffsetFactor: this.over ? -1 : 1, polygonOffsetUnits: this.over ? -4 : 2, side: from.side });
    m.onBeforeCompile = s => { s.uniforms.stripes = this.stripes; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float stripes;').replace('#include <color_fragment>', `#include <color_fragment>\n${HATCH}`); }; m.customProgramCacheKey = () => 'doublemore'; this.paint(from, m); this.skins.set(from, m); return m;
  }
  /** Look like these, where they are now. */
  take(views: View[]) { this.wrap(views.flatMap(v => (v.head ? [v.group, v.head] : [v.group]))); }
  wrap(roots: THREE.Object3D[]) {
    const bench = this.weld.mesh.parent!; bench.updateWorldMatrix(true, true); this.home.copy(bench.matrixWorld).invert();
    const plain = loose(...roots), known = new Set(plain), all: THREE.Mesh[] = [...plain]; this.weld.take(plain); for (const o of this.more.children) (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose(); this.more.clear();
    for (const r of roots) r.traverse(o => { // links of a chain, and glass
      const m = o as THREE.Mesh; if (!m.isMesh || known.has(m)) return; all.push(m);
      const k = m.clone(false); k.material = this.like(m.material as THREE.Material); k.castShadow = k.receiveShadow = false; k.renderOrder = 2; k.layers.set(0); k.matrixAutoUpdate = false; k.matrix.copy(m.matrixWorld); this.more.add(k); if (!this.over) m.layers.disableAll();
    });
    for (const o of this.full) o.geometry = this.weld.mesh.geometry; this.lines?.take(all); this.show(all.length > 0); this.put(new THREE.Matrix4());
  }
  /** Follow the parts themselves, for as long as they turn. */
  follow() { this.home.copy(this.weld.mesh.parent!.matrixWorld).invert(); this.weld.sync(); this.put(new THREE.Matrix4()); }
  put(m: THREE.Matrix4) { for (const o of this.objects) { o.matrix.multiplyMatrices(m, this.home); o.matrixWorldNeedsUpdate = true; } }
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** The same move for a picture, whose middle of a stud is half a stud up. */
export function motionMatrix(m: Motion): THREE.Matrix4 {
  const [x, y, z, o] = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]].map(c => V(...carried(c as [number, number, number], m))); x.sub(o); y.sub(o); z.sub(o);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(o.addScaledVector(y, -0.5).add(V(0, 0.5, 0)));
}
export function mirrorMatrix(mid: Mid): THREE.Matrix4 { const s = [1, 1, 1], p = [0, 0, 0]; s[mid.axis] = -1; p[mid.axis] = 2 * mid.at; return new THREE.Matrix4().makeScale(s[0], s[1], s[2]).setPosition(p[0], p[1], p[2]); }
