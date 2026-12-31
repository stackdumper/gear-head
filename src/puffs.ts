import * as THREE from 'three';
import { soft } from './scenery.ts';

interface Puff { life: number; span: number; thick: number; at: THREE.Vector3; v: THREE.Vector3; color: THREE.Color; small?: boolean }
const MANY = 110, spread = (n: number) => (Math.random() - 0.5) * n;

/** Smoke and dust: soft dots that rise, grow and fade, all in one draw call. */
export class Puffs {
  mesh: THREE.Mesh; private list: Puff[] = Array.from({ length: MANY }, () => ({ life: 0, span: 1, thick: 0, at: new THREE.Vector3(), v: new THREE.Vector3(), color: new THREE.Color() }));
  private next = 0; private where = new THREE.InstancedBufferAttribute(new Float32Array(MANY * 4), 4); private look = new THREE.InstancedBufferAttribute(new Float32Array(MANY * 4), 4); private g = new THREE.InstancedBufferGeometry();
  constructor(scene: THREE.Scene) {
    const { g } = this; g.setIndex([0, 1, 2, 0, 2, 3]).setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setAttribute('where', this.where); g.setAttribute('look', this.look); g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { dot: { value: soft() } },
      vertexShader: 'attribute vec4 where, look; varying vec4 c; varying vec2 v; void main(){ c = look; v = position.xy + .5; vec4 p = viewMatrix * vec4(where.xyz, 1.); p.xy += position.xy * where.w; gl_Position = projectionMatrix * p; }',
      fragmentShader: `uniform sampler2D dot; varying vec4 c; varying vec2 v; void main(){ gl_FragColor = vec4(c.rgb, c.a * texture2D(dot, v).a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; scene.add(this.mesh);
  }
  add(at: THREE.Vector3, color: string, span: number, thick: number, rise: number, wide: number) {
    const p = this.list[this.next++ % MANY]; p.small = false; p.life = 1; p.span = span; p.thick = thick; p.color.set(color); p.at.copy(at); p.v.set(spread(wide), rise * (0.8 + Math.random() * 0.5), spread(wide));
  }
  /** A splinter or a leaf that flies off. */
  bit(at: THREE.Vector3, color: string, dir: number[], fast: number) {
    this.add(at, color, 0.7 + Math.random() * 0.5, 1.6, fast * 0.35 + 1, 3 + fast * 0.4); const p = this.list[(this.next - 1) % MANY]; p.small = true; p.v.x += dir[0] * fast; p.v.z += dir[2] * fast;
  }
  /** Everything is counted from another point now. */
  shift(x: number, z: number) { for (const p of this.list) { p.at.x += x; p.at.z += z; } }
  clear() { for (const p of this.list) p.life = 0; }
  update(dt: number, dim: number) {
    let n = 0;
    for (const p of this.list) {
      if (p.life <= 0) continue; p.life -= dt / p.span; if (p.life <= 0) continue; if (p.small) p.v.y -= 20 * dt; p.at.addScaledVector(p.v, dt); p.v.multiplyScalar(1 - dt * 0.8);
      this.where.setXYZW(n, p.at.x, p.at.y, p.at.z, p.small ? 0.42 : 0.7 + (1 - p.life) * 2.1); this.look.setXYZW(n++, p.color.r * dim, p.color.g * dim, p.color.b * dim, Math.min(1, p.life * p.thick));
    }
    this.mesh.visible = n > 0; this.g.instanceCount = n; if (n) this.where.needsUpdate = this.look.needsUpdate = true;
  }
}
