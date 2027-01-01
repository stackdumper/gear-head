import * as THREE from 'three';

/** Mud on the machine: how much sticks to what is low down and to what is high up, both from 0 to 1, and where the machine stands. */
export const GRIME = { low: { value: 0 }, high: { value: 0 }, /** a spot on the ground under it, and which way is up for it */ base: { value: new THREE.Vector3() }, up: { value: new THREE.Vector3(0, 1, 0) }, dry: { value: 0 } };
export type Grime = typeof GRIME;
/** Splashes that grow into each other. `p` is a place on the piece itself, so the mud goes along with it, and `much` how dirty it is there. Gives how much of it is covered. */
export const SPLATTER = `uniform float low, high, dry; uniform vec3 base, up;
  float bit3(vec3 p){ p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float blot(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(bit3(i), bit3(i + vec3(1,0,0)), f.x), mix(bit3(i + vec3(0,1,0)), bit3(i + vec3(1,1,0)), f.x), f.y), mix(mix(bit3(i + vec3(0,0,1)), bit3(i + vec3(1,0,1)), f.x), mix(bit3(i + vec3(0,1,1)), bit3(i + vec3(1,1,1)), f.x), f.y), f.z); }
  float splatter(vec3 p, float much){ if (much < .02) return 0.; float n = blot(p * 1.7) * .62 + blot(p * 5.3) * .38; return smoothstep(.86 - much * .78, .94 - much * .78, n); }
  vec3 mudColor(vec3 p){ return mix(vec3(.075, .045, .025), vec3(.16, .105, .062), blot(p * 3.1) * .6 + dry * .4); }`;
/** How dirty it is at this height above the ground, for a vertex shader. */
export const DIRTY = 'mix(low, high, smoothstep(.8, 4., dot(up, SPOT - base)))';
/** Lets mud stick to a material that is drawn many times over, such as the links of a track. */
export function muddy<T extends THREE.Material>(m: T): T {
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, GRIME);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOn; varying float vDirt; uniform float low;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOn = position + vec3(0., 0., float(gl_InstanceID) * 3.7); vDirt = low * .92;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vOn; varying float vDirt; ${SPLATTER}`).replace('#include <color_fragment>', '#include <color_fragment>\nfloat mud = splatter(vOn, vDirt); if (mud > 0.) diffuseColor.rgb = mix(diffuseColor.rgb, mudColor(vOn), mud);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .95 - .3 * (1. - dry), mud);').replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1. - mud;');
  };
  m.customProgramCacheKey = () => 'muddy'; return m;
}
