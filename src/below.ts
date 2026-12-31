import * as THREE from 'three';
import { clamp } from './math.ts';
import { DECK } from './world.ts';

/** What Below needs to know about the scene. `keep` are the things that stay in the picture: the machine and everything that helps to build it. */
export interface Stage { scene: THREE.Scene; hemi: THREE.HemisphereLight; /** lines on the deck, which would cross the picture from below */ lines: THREE.Material[]; /** colours of the sky, overhead and at the horizon */ top: { value: THREE.Color }; low: { value: THREE.Color }; keep: () => THREE.Object3D[] }
/** Light from below, as bright by day as at dusk or parts could not be told apart, and how much of it. */
const LAMP = new THREE.Color('#fff3e2'), BRIGHT = 2.1;

/**
 * The machine seen from below. When the camera goes under the deck, the deck and the meadow fade to plain sky, with only the
 * outline of the deck left, and light shines up at the machine. Nothing of the meadow is drawn then, so this costs less than the view from above.
 */
export class Below {
  /** 0 is the usual picture, 1 is all of it gone. */ amount = 0;
  private s: Stage; private sky: THREE.ShaderMaterial; private back = new THREE.Scene(); private lamps = new Set<THREE.Object3D>(); private was = new THREE.Color(); private hidden: THREE.Object3D[] = [];
  constructor(s: Stage) {
    this.s = s; s.scene.traverse(o => { if ((o as THREE.Light).isLight) for (let p = o.parent; p; p = p.parent) this.lamps.add(p); });
    this.sky = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, fog: false,
      uniforms: { top: s.top, low: s.low, amount: { value: 0 }, back: { value: new THREE.Matrix4() }, turn: { value: new THREE.Matrix4() } },
      vertexShader: 'uniform mat4 back, turn; varying vec3 d; void main(){ vec4 p = back * vec4(position.xy, 1., 1.); d = mat3(turn) * (p.xyz / p.w); gl_Position = vec4(position.xy, 0., 1.); }',
      // The deck is only hinted at behind the machine, never in front of it.
      fragmentShader: `varying vec3 d; uniform vec3 top, low; uniform float amount; uniform mat4 turn;
        void main(){ vec3 n = normalize(d), pale = mix(low, vec3(dot(low, vec3(.333))), .75), c = mix(pale * .9, mix(top, pale, .55), smoothstep(-.1, 1., n.y)) * mix(.8, 1., smoothstep(-.6, .1, n.y));
        if (n.y > .001 && turn[3].y < 0.) { vec2 q = abs(turn[3].xz - n.xz / n.y * turn[3].y) - vec2(${DECK.hx.toFixed(1)}, ${DECK.hz.toFixed(1)}); float e = max(q.x, q.y), w = max(fwidth(e), .001); c *= 1. - .07 * smoothstep(w, -w, e) - .22 * smoothstep(w * 1.5, 0., abs(e) - .05); }
        gl_FragColor = vec4(c, amount); #include <tonemapping_fragment>\n#include <colorspace_fragment>\n }`.replace('; #include', ';\n#include') });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.sky); m.frustumCulled = false; this.back.add(m);
  }
  /** Quick, but not a blink. */
  update(below: boolean, dt: number) { this.amount = clamp(this.amount + (below ? dt : -dt) * 5, 0, 1); }
  private hide(o: THREE.Object3D, keep: Set<THREE.Object3D>) {
    if (!o.visible || (o as THREE.Light).isLight || keep.has(o)) return; if (this.lamps.has(o)) { for (const c of o.children) this.hide(c, keep); return; } // as many lights as ever: another number of them needs other shaders
    o.visible = false; this.hidden.push(o);
  }
  render(r: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera) {
    const { scene, hemi, lines } = this.s, k = this.amount; if (!k) { r.render(scene, camera); return; }
    const { groundColor: up, intensity } = hemi, u = this.sky.uniforms, solid = lines.map(m => m.opacity); this.was.copy(up);
    up.lerp(LAMP.clone().multiplyScalar(BRIGHT / intensity), k); for (const m of lines) m.opacity *= 1 - 0.6 * k; u.amount.value = k; u.back.value.copy(camera.projectionMatrixInverse); u.turn.value.copy(camera.matrixWorld);
    if (k < 1) r.render(scene, camera); // the usual picture, faded, and the machine once more on top of it
    const auto = r.autoClear, keep = new Set(this.s.keep()); r.autoClear = k === 1; const shade = r.shadowMap.needsUpdate; r.shadowMap.needsUpdate = false; r.render(this.back, camera); r.shadowMap.needsUpdate = shade; r.autoClear = false; r.clearDepth();
    for (const o of scene.children) this.hide(o, keep); r.render(scene, camera);
    for (const o of this.hidden) o.visible = true; this.hidden.length = 0; r.autoClear = auto; up.copy(this.was); lines.forEach((m, i) => { m.opacity = solid[i]; });
  }
}
