import * as THREE from 'three';
import { clamp, lerp, smooth } from './math.ts';

/**
 * What the world looks like from far up. Close to the ground none of this is there, and everything is drawn as it always was. Higher up the haze lies below the camera and lets more through, the sky
 * goes from blue to black and shrinks to a band along the edge of the land, stars come out, and the land bends away, so that it ends in a round edge far off and never in a cut.
 * Everything follows from one number, the height of the camera, and smoothly, so nothing pops.
 */
/** How far off the land ends, as seen from any height. landview.ts has maps that reach a little further. */
const EDGE = 11500, /** the haze lies mostly below this */ HAZY = 1300;
/** How far things sink away below the flat plane they stand on, for each squared stud from the camera. Every material that three.js makes reads it. */
export const bow = { x: 0, y: 0 };
THREE.ShaderChunk.common += '\nuniform vec2 bow;';
THREE.ShaderChunk.project_vertex = THREE.ShaderChunk.project_vertex.replace('gl_Position = projectionMatrix * mvPosition;', `if (bow.x > 0.) { vec3 over = viewMatrix[1].xyz; float rise = dot(mvPosition.xyz, over); mvPosition.xyz -= over * ((dot(mvPosition.xyz, mvPosition.xyz) - rise * rise) * bow.x); }
gl_Position = projectionMatrix * mvPosition;`);
for (const k of ['basic', 'lambert', 'phong', 'standard', 'physical', 'points', 'dashed'] as const) THREE.ShaderLib[k].uniforms.bow = { value: bow };

const gentle = (h: number, from: number) => { const d = Math.max(0, h); return (d * d) / (d + from); };
/** How much of the haze there is between the camera at this height and something on the ground, next to what there is for somebody who stands there. */
export const hazeAt = (h: number) => { const d = gentle(h, 300) / HAZY; return d < 1e-4 ? 1 : (1 - Math.exp(-d)) / d; };
/** How bright the sky overhead still is: 1 on the ground, 0 in space. */
export const skyAt = (h: number) => Math.exp(-gentle(h - 300, 400) / 1400);
export const bowAt = (h: number) => gentle(h - 20, 600) / EDGE ** 2;
/** How far below the level of the camera the edge of the land is, as an angle. */
export const dipAt = (h: number) => Math.atan(2 * Math.sqrt(Math.max(0, h - 20) * bowAt(h)));

const C = (h: string) => new THREE.Color(h), MOON = new THREE.Vector3(0.5, 0.42, -0.62).normalize();
/** The sky of scenery.ts, with what height makes of it. */
const SKY = `varying vec3 d; uniform vec3 top, low, sun, dir, moon; uniform float left, dip, stars;
  void main(){ vec3 n = normalize(d); float y = n.y + dip, h = clamp(y*1.7+.02,0.,1.); vec3 c = mix(low, top, pow(h,.55)); c = mix(c, low + sun * .12, pow(1. - clamp(abs(y) * 3., 0., 1.), 2.) * .5);
    float a = max(dot(n,dir),0.), gone = 1. - left; c += sun*pow(a,7.)*.26; // red goes first, so the blue gets deep before it gets dark
    if (gone > 0.) { float rim = exp(-max(y, 0.) / mix(.5, .05 * sqrt(1. - dip * dip), gone)); vec3 kept = mix(pow(vec3(left), vec3(1.9, 1.2, .7)), vec3(1.), rim); c = c * kept + vec3(.0022, .0035, .0095) * (1. - kept); c = mix(c, c * vec3(.62, .86, 1.2), gone * smoothstep(0., .12, y) * rim); }
    c += sun * (pow(a,350.)*1.6*mix(1., .55, gone) + smoothstep(.99945, .9997, a) * 5. * gone);
    float m = dot(n, moon); if (stars > 0. && m > .9985) { vec3 r = normalize(cross(moon, vec3(0., 1., 0.))), u = cross(r, moon); vec2 q = vec2(dot(n, r), dot(n, u)) / .0495; float z = 1. - dot(q, q);
      if (z > 0.) { vec3 f = normalize(r * q.x + u * q.y - moon * sqrt(z)); float lit = smoothstep(-.08, .35, dot(f, dir)); // the dark patches are a duck, if you know how to look
        float duck = min(min(length((q - vec2(.08, -.2)) / vec2(.5, .3)), length(q - vec2(-.3, .2)) / .24), length((q - vec2(-.58, .17)) / vec2(.17, .07))); c += (vec3(.95, .93, .86) * mix(.62, 1., smoothstep(.85, 1.1, duck)) * lit + .012) * smoothstep(0., .12, z) * stars; } }
    gl_FragColor = vec4(c,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) / 255. * min(1., gone * 4.); // a dark slope without steps in it
  }`;

/** What of the scenery it has a hand in. */
export interface Below { scene: THREE.Scene; group: THREE.Group; sky: THREE.ShaderMaterial; fluff: THREE.ShaderMaterial; clouds: THREE.InstancedMesh; sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight }

export class HighSky {
  /** height of the camera */ h = 0; private b: Below; private stars: THREE.Points; private flock: THREE.InstancedMesh; private tile: number; private was = { fog: C('#fff'), sun: C('#fff'), ground: C('#fff'), shine: 1, soft: 1 }; private night = 0; private haze: number; private lastAt = -1;
  /** `tile`: the clouds repeat after so many studs. */
  constructor(b: Below, tile: number, haze: number) {
    this.b = b; this.tile = tile; this.haze = haze; Object.assign(b.sky.uniforms, { moon: { value: MOON }, left: { value: 1 }, dip: { value: 0 }, stars: { value: 0 } }); b.sky.fragmentShader = SKY;
    // The clouds sink with the land, and seen from above there is less haze on them. Beyond those that always drift about lies the same flock again on all sides, for whoever looks down.
    b.fluff.uniforms.bow = { value: bow }; b.fluff.uniforms.clear = { value: 1 }; b.fluff.vertexShader = b.fluff.vertexShader.replace('void main(){', 'uniform vec2 bow; uniform float clear; void main(){').replace('far = length(p.xyz);', 'far = length(p.xyz); { vec3 over = viewMatrix[1].xyz; float rise = dot(p.xyz, over); p.xyz -= over * ((far * far - rise * rise) * bow.x); } far *= clear;');
    const puff = new THREE.BufferGeometry(), all: number[] = [], nor: number[] = []; for (const [r, x, y, z] of [[6.4, -11, 0, 0], [8.4, -2, 2.4, 2], [7, 7, 1, -1], [4.6, 14, -0.6, 1.5]]) { const g = new THREE.IcosahedronGeometry(r, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(p, i), m = v.clone().normalize(); nor.push(m.x, m.y, m.z); v.set(v.x * 1.2 + x, v.y * 0.72 + y, v.z + z); all.push(v.x, v.y < -1.4 ? -1.4 + (v.y + 1.4) * 0.25 : v.y, v.z); } }
    puff.setAttribute('position', new THREE.Float32BufferAttribute(all, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    this.flock = new THREE.InstancedMesh(puff, b.fluff, b.clouds.count * 8); this.flock.frustumCulled = false; this.flock.visible = false; this.flock.renderOrder = 8; b.scene.add(this.flock);
    this.stars = starfield(); b.scene.add(this.stars);
  }
  /** The light of the day has just been set afresh. */
  relit(dusk: number) { const { b, was } = this; was.fog.copy((b.scene.fog as THREE.FogExp2).color); was.sun.copy(b.sun.color); was.ground.copy(b.hemi.groundColor); was.shine = b.sun.intensity; was.soft = b.hemi.intensity; this.night = dusk; this.lastAt = -1; }

  update(camera: THREE.Camera) {
    const h = this.h = Math.max(0, camera.position.y), { b, was } = this, u = b.sky.uniforms, left = skyAt(h), gone = 1 - left, clear = hazeAt(h), fog = b.scene.fog as THREE.FogExp2; bow.x = bowAt(h); this.spread(h);
    const star = smooth(lerp(0.5, 0.06, this.night), lerp(0.97, 0.7, this.night), gone); u.left.value = left; u.dip.value = Math.sin(dipAt(h)); u.stars.value = star; fog.density = this.haze * clear; b.fluff.uniforms.clear.value = clear;
    const s = this.stars.material as THREE.ShaderMaterial; this.stars.visible = star > 0.002; s.uniforms.much.value = star; s.uniforms.dip.value = u.dip.value; s.uniforms.dot.value = Math.min(2, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1);
    if (Math.abs(h - this.lastAt) < 0.5) return; this.lastAt = h;
    // Above the haze the sun is whiter and a little stronger, and the land shines up from below, so the machine never gets too dark to see.
    fog.color.copy(was.fog).lerp(this.night > 0.5 ? DUSKY : BLUISH, gone * 0.75); b.sun.color.copy(was.sun).lerp(WHITE, gone * lerp(0.7, 0.55, this.night)); b.sun.intensity = was.shine * (1 + gone * lerp(0.12, 0.75, this.night)); b.hemi.groundColor.copy(was.ground).lerp(EARTH, gone * lerp(0.7, 0.45, this.night)); b.hemi.intensity = was.soft * (1 + 0.1 * gone);
  }
  private spread(h: number) {
    const { flock, tile } = this, { clouds } = this.b, n = clouds.count; flock.visible = h > 250; if (!flock.visible) return; const from = clouds.instanceMatrix.array as Float32Array, to = flock.instanceMatrix.array as Float32Array; let k = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (a || b) for (let i = 0; i < n; i++, k += 16) { for (let j = 0; j < 16; j++) to[k + j] = from[i * 16 + j]; to[k + 12] += a * tile; to[k + 14] += b * tile; } flock.instanceMatrix.needsUpdate = true;
  }
}
const BLUISH = C('#8fbcec'), DUSKY = C('#5a5596'), WHITE = C('#fff4e2'), EARTH = C('#a9c6e4');

/** Two and a half thousand stars, and a river of faint ones across the sky. Each is a round dot that is never smaller than a pixel, so none of them flickers. */
function starfield(): THREE.Points {
  let s = 7; const R = () => (s = (s * 16807) % 2147483647) / 2147483647, at: number[] = [], look: number[] = [], tint: number[] = [], v = new THREE.Vector3(), turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0.55, 0.6, 0.35).normalize()), c = new THREE.Color();
  for (let i = 0; i < 2900; i++) {
    const river = i >= 1500, a = R() * Math.PI * 2, y = river ? (R() + R() + R() - 1.5) * 0.34 : R() * 2 - 1, r = Math.sqrt(Math.max(0, 1 - y * y)); v.set(Math.cos(a) * r, y, Math.sin(a) * r); if (river) v.applyQuaternion(turn); at.push(v.x, v.y, v.z);
    const big = R() ** (river ? 16 : 7); look.push(1.5 + 2.6 * big, (river ? 0.16 : 0.3) + 0.25 * R() + 0.7 * big); c.set(['#ffffff', '#cfe0ff', '#fff1d8', '#ffd9b0'][Math.floor(R() * 4)]).lerp(WHITE, 0.35); tint.push(c.r, c.g, c.b);
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)).setAttribute('look', new THREE.Float32BufferAttribute(look, 2)).setAttribute('tint', new THREE.Float32BufferAttribute(tint, 3));
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, uniforms: { much: { value: 0 }, dip: { value: 0 }, dot: { value: 1 } },
    vertexShader: 'attribute vec2 look; attribute vec3 tint; uniform float much, dip, dot; varying vec4 c; void main(){ float y = position.y + dip; c = vec4(tint, clamp(look.y * smoothstep(.02, .3, y) * 1.3, 0., 1.) * smoothstep(0., .55, much * 1.55 - (1. - look.y))); gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.)).xyww; gl_Position.z *= .999999; gl_PointSize = c.a > 0. ? look.x * dot : 0.; }',
    fragmentShader: 'varying vec4 c; void main(){ float r = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(c.rgb * c.a * (1. - smoothstep(.45, 1., r)), 1.); }' });
  const o = new THREE.Points(g, m); o.frustumCulled = false; o.renderOrder = 10; o.visible = false; return o;
}
/** How much steeper to look down from up there, so that the land stays in the picture: an angle, on top of what the player chose. */
export const leanOver = (h: number) => dipAt(h) * lerp(0.62, 0.74, smooth(3000, 12000, h)) * smooth(600, 3000, h);
/** How far the camera has to see. */
export const seesAt = (h: number) => 14500 + 2.3 * clamp(h - 200, 0, 1e5);
