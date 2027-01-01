import * as THREE from 'three';
import { NOISE } from './ground.ts';

interface Mark { ring: boolean; life: number; span: number; x: number; y: number; z: number; vx: number; vz: number; from: number; to: number; strong: number; seed: number }
const MANY = 150;
/** What moves on top of the water: rings that widen and foam that drifts apart, in one draw call. They lie flat, and the shore hides what reaches past it. */
export class Ripples {
  mesh: THREE.Mesh; private list: Mark[] = Array.from({ length: MANY }, () => ({ ring: true, life: 0, span: 1, x: 0, y: 0, z: 0, vx: 0, vz: 0, from: 1, to: 2, strong: 1, seed: 0 })); private next = 0; private day = { value: 1 };
  private g = new THREE.InstancedBufferGeometry(); private where = new THREE.InstancedBufferAttribute(new Float32Array(MANY * 4), 4); private look = new THREE.InstancedBufferAttribute(new Float32Array(MANY * 4), 4);
  constructor(scene: THREE.Scene) {
    const { g } = this; g.setIndex([0, 2, 1, 0, 3, 2]).setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3)); g.setAttribute('where', this.where); g.setAttribute('look', this.look); g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { day: this.day },
      vertexShader: 'attribute vec4 where, look; varying vec4 k; varying vec2 v; void main(){ k = look; v = position.xz; gl_Position = projectionMatrix * viewMatrix * vec4(where.xyz + position * where.w, 1.); }',
      fragmentShader: `varying vec4 k; varying vec2 v; uniform float day; ${NOISE}
        void main(){ float r = length(v), old = 1. - k.y, a = 0.; if (r > 1.) discard; float n = noise(v * 3.2 + k.w), m = noise(v * 7. - k.w);
          if (k.x > .5) { float w = mix(.2, .07, old); a = smoothstep(w, 0., abs(r - .86 + (n - .5) * .08)) * (.45 + .75 * m) + .5 * smoothstep(w, 0., abs(r - .5)) * m; }
          else a = smoothstep(.42 + old * .44, .66 + old * .44, n * .6 + m * .4 + (1. - r) * .42) * smoothstep(1., .55, r);
          a *= k.z * min(1., k.y * 1.8); if (a < .01) discard; gl_FragColor = vec4(vec3(.90, .96, .95) * day, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 2; scene.add(this.mesh);
  }
  private put(ring: boolean, x: number, y: number, z: number, from: number, to: number, span: number, strong: number, vx = 0, vz = 0) { Object.assign(this.list[this.next++ % MANY], { ring, life: 1, span, x, y: y + 0.05 + (this.next % 8) * 0.003, z, vx, vz, from, to, strong, seed: Math.random() * 90 }); }
  /** A ring that widens from one size to another. */
  ring(x: number, y: number, z: number, from: number, to: number, strong = 0.6) { this.put(true, x, y, z, from, to, 0.7 + to * 0.16, strong); }
  /** Foam that drifts off and falls apart. */
  foam(x: number, y: number, z: number, size: number, span: number, strong: number, vx = 0, vz = 0) { this.put(false, x, y, z, size, size * 2.1, span, strong, vx, vz); }
  shift(x: number, z: number) { for (const m of this.list) { m.x += x; m.z += z; } }
  clear() { for (const m of this.list) m.life = 0; }
  update(dt: number, dim: number) {
    let n = 0; this.day.value = dim; for (const m of this.list) { if (m.life <= 0) continue; m.life -= dt / m.span; if (m.life <= 0) continue; const k = Math.exp(-dt * 0.9); m.x += m.vx * dt; m.z += m.vz * dt; m.vx *= k; m.vz *= k; this.where.setXYZW(n, m.x, m.y, m.z, m.from + (m.to - m.from) * Math.sqrt(1 - m.life)); this.look.setXYZW(n++, m.ring ? 1 : 0, m.life, m.strong, m.seed); }
    this.mesh.visible = n > 0; this.g.instanceCount = n; if (n) this.where.needsUpdate = this.look.needsUpdate = true;
  }
}
