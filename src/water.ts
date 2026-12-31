import * as THREE from 'three';
import { NOISE } from './ground.ts';
import { HAZE } from './scenery.ts';
import { POND, groundAt } from './world.ts';

/** The pond: clear at the edge and deep in the middle, with the sky in it. It knows its own depth, so the shore needs no second pass. */
export function pondWater(sky: Record<'top' | 'low' | 'sun' | 'dir', THREE.IUniform>, haze: { value: THREE.Color }, time: { value: number }, day: { value: number }) {
  const g = new THREE.RingGeometry(0.01, POND.r * 1.45, 64, 14).rotateX(-Math.PI / 2), p = g.attributes.position, deep = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) deep[i] = POND.level - groundAt(POND.x + p.getX(i), POND.z + p.getZ(i));
  g.setAttribute('deep', new THREE.BufferAttribute(deep, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { ...sky, haze, time, day },
    vertexShader: 'attribute float deep; varying float d; varying vec3 w; void main(){ d = deep; w = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }',
    fragmentShader: `varying float d; varying vec3 w; uniform vec3 top, low, sun, dir, haze; uniform float time, day; ${NOISE}
      void main(){ if (d < -.12) discard; vec2 q = w.xz; float a = noise(q * .9 + vec2(time * .35, time * .2)), b = noise(q * 1.7 - vec2(time * .3, -time * .42)), e = .2;
        vec3 away = w - cameraPosition; float far = length(away); vec3 v = away / far, n = normalize(vec3((a - .5) * e + (b - .5) * e * .6, 1., (noise(q * .9 + vec2(7. + time * .3, 3.)) - .5) * e));
        vec3 r = reflect(v, n); float up = clamp(r.y * 1.7 + .02, 0., 1.); vec3 mirror = mix(low, top, pow(up, .5));
        float k = smoothstep(.05, 1.35, d + (a - .5) * .25); vec3 body = mix(vec3(.24, .62, .56), vec3(.035, .27, .36), k) * day;
        float web = smoothstep(.05, .0, abs(a + b - 1.)) * smoothstep(120., 30., far) * (1. - k * .8) * .15; body += web * vec3(.9, 1., .9) * day;
        float f = .06 + .78 * pow(1. - max(dot(-v, n), 0.), 4.); vec3 c = mix(body, mirror, f) + sun * pow(max(dot(r, dir), 0.), 260.) * 2.2;
        float foam = smoothstep(.16, .05, d + (b - .5) * .16 + sin(time * .9 + a * 5.) * .02); c = mix(c, vec3(.93, .97, .92) * day, foam * .75);
        c = mix(c, haze, 1. - exp(-far * far * ${(HAZE * HAZE).toExponential(4)})); gl_FragColor = vec4(c, max(mix(.62, .95, k), foam * .85) * smoothstep(-.12, .02, d));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  const o = new THREE.Mesh(g, m); o.position.set(POND.x, POND.level, POND.z); return o;
}
