import * as THREE from 'three';
import { lerp } from './math.ts';
import { PALETTE } from './parts.ts';
import type { Made, Plan } from './robotplan.ts';
import { cells, defOf } from './build.ts';
import type { V3 } from './math.ts';
import { formOf, kindOf, levelOf, liveryOf, softSides } from './robotplan.ts';
import { box, join, mesh, orb, post } from './shapes.ts';

/** What makes somebody of a machine: eyes that look at you, brows, a mouth, and what it wears. None of it is a real part, so none of it weighs anything or can be lost. Everything is plain and opaque, so that it can be welded into the rest. */
const skins = new Map<string, THREE.MeshStandardMaterial>();
export const skin = (color: string, rough = 0.4) => { const k = color + rough; let m = skins.get(k); if (!m) skins.set(k, m = new THREE.MeshStandardMaterial({ color, roughness: rough })); return m; };
const painted = new Map<string, number>(PALETTE.slice(0, 3).map((c, i) => [new THREE.Color(c).getHexString(), i]));
/** The first three colours of the palette stand for the three of its livery. */
export function paint(root: THREE.Object3D, livery: string[]) { root.traverse(o => { const m = o as THREE.Mesh; if (!m.isMesh || Array.isArray(m.material)) return; const c = (m.material as THREE.MeshStandardMaterial).color; if (!c) return; const i = painted.get(c.getHexString()); if (i !== undefined) m.material = skin(livery[i]); }); }

/** How it feels, as it can be read from outside. `calm` has no brows to speak of; `aims` means: a shot is coming. */
export type Air = 'calm' | 'keen' | 'cross' | 'scared' | 'dizzy' | 'glad' | 'aims' | 'out';
const LIGHT: Record<Air, [color: string, glow: number]> = { calm: ['#fffaf0', 0.25], keen: ['#fff1c4', 0.45], cross: ['#ffb29c', 0.5], scared: ['#e3f3ff', 0.5], dizzy: ['#efe6ff', 0.3], glad: ['#fffaf0', 0.4], aims: ['#ff3b1f', 2.2], out: ['#59636a', 0] };
const INK = '#20262b', BONE = '#fbf6e9';

/** A flat place for a grille on this side: its middle, and a stud of what it is on. The widest one that nothing stands in front of, and not on a wheel. */
function flat(form: Made, side: 'side' | 'back', way: 1 | -1): { at: V3; on: V3 } | null {
  const own = new Map<string, boolean>(); let far = 0, x0 = 99, x1 = -99; for (const p of form.parts) { if (defOf(p).layer === 'link') continue; for (const c of cells(p)) { own.set(c.join(), ['block', 'beam', 'battery', 'ballast'].includes(p.id)); far = Math.max(far, Math.abs(c[2]), Math.abs(c[0])); x0 = Math.min(x0, c[0]); x1 = Math.max(x1, c[0]); } }
  /** how deep the first thing lies that one meets here, coming from outside */
  const deep = new Map<string, number>(), look = (u: number, y: number) => { const k = `${u},${y}`; let d = deep.get(k); if (d === undefined) { d = NaN; for (let n = far; n > -far; n--) { const q = own.get(side === 'back' ? `${-n},${y},${u}` : `${u},${y},${n * way}`); if (q !== undefined) { if (q) d = n; break; } } deep.set(k, d); } return d; };
  let best: { at: V3; on: V3 } | null = null, most = 0; const mid = (x0 + x1) / 2; for (let y = 1; y < 9; y++) for (let u = side === 'back' ? 0 : x0; u <= (side === 'back' ? 0 : x1); u++) {
    const d = look(u, y); if (Number.isNaN(d)) continue; const same = [[-1, 0], [1, 0], [0, 1], [-1, 1], [1, 1]].filter(([a, b]) => look(u + a, y + b) === d).length, good = 1 + same + (look(u, y + 1) === d ? 1 : 0) - Math.abs(y - 3) * 0.4 - (side === 'back' ? 0 : Math.abs(u - mid) * 0.15) + d * 0.1 - (look(u, y + 1) > d ? 2 : 0);
    if (good > most) { most = good; const out = d + 0.52, up = look(u, y + 1) === d ? 0.5 : 0; best = side === 'back' ? { at: [-out, y + up, 0], on: [-d, y, 0] } : { at: [u, y + up, out * way], on: [u, y, d * way] }; }
  } return best;
}
/** The grilles in front of what is soft. They glow, so that it can be seen where to hit. */
function grilles(form: Made, sides: ('side' | 'back')[], glow: THREE.Material) {
  return sides.flatMap(s => (s === 'back' ? [1 as const] : [1 as const, -1 as const]).flatMap(way => {
    const f = flat(form, s, way); if (!f) return []; const g = new THREE.Group(), turn = (o: THREE.BufferGeometry) => o.rotateY(s === 'back' ? Math.PI / 2 : 0); g.position.set(...f.at); mesh(turn(box(2.7, 1.7, 0.16)), skin(INK, 0.5), g); mesh(turn(box(2.3, 1.3, 0.24)), glow, g); for (const y of [-0.33, 0, 0.33]) mesh(turn(box(2.4, 0.13, 0.32, [0, y, 0])), skin(INK, 0.5), g); return [{ root: g, on: f.on }];
  }));
}

export class Features {
  /** what shows where it is soft, each on a part of its own */ soft: { root: THREE.Group; on: V3 }[] = []; private glow = new THREE.MeshStandardMaterial({ color: '#ff7a1a', emissive: '#ff5a00', emissiveIntensity: 1.4, roughness: 0.5 });
  root = new THREE.Group(); private eyes: THREE.Group[] = []; private pupils: THREE.Object3D[] = []; private brows: { o: THREE.Object3D; s: number; y: number }[] = []; private white: THREE.MeshStandardMaterial; private jaw: THREE.Object3D | null = null; private big = 1; private blink = 0; private near = { u: 0, v: 0 }; /** what sits apart from the face, such as a pennant */ extras = new THREE.Group(); private spark: THREE.MeshStandardMaterial | null = null;
  constructor(plan: Pick<Plan, 'kind' | 'look' | 'level'>, form: Made = formOf(plan)) {
    const f = form.face, livery = liveryOf(plan), { root } = this, r = f.r * (0.92 + 0.09 * ((plan.look * 7) % 4)), dark = skin(INK, 0.3), lid = skin('#2b3238', 0.5); this.white = new THREE.MeshStandardMaterial({ color: '#fffaf0', roughness: 0.25, emissive: '#fffaf0', emissiveIntensity: 0.25 });
    root.position.set(...f.at); root.rotation.z = f.lean ?? 0; this.big = r;
    for (const s of f.one ? [0] : [-1, 1]) {
      const eye = new THREE.Group(); eye.position.z = s * f.gap; root.add(eye); this.eyes.push(eye); mesh(post(r * 1.16, 0.16, [0, 0, 0], r * 1.16, 14).rotateZ(Math.PI / 2), lid, eye); mesh(new THREE.SphereGeometry(r, 14, 10).scale(0.5, 1, 1), this.white, eye);
      const pupil = new THREE.Group(); mesh(new THREE.SphereGeometry(r * 0.53, 12, 8).scale(0.45, 1, 1), dark, pupil); mesh(new THREE.SphereGeometry(r * 0.15, 6, 5).translate(r * 0.2, r * 0.2, r * 0.14), skin('#ffffff'), pupil); eye.add(pupil); this.pupils.push(pupil);
      if (!f.one) { const o = new THREE.Group(); mesh(box(0.34, r * 0.42, r * 2.1), lid, o); o.position.set(r * 0.34, r * 1.02, s * f.gap); root.add(o); this.brows.push({ o, s, y: r * 1.02 }); }
      else for (const k of [0, 1, 2]) { const t = (k * Math.PI * 2) / 3; mesh(post(0.07, 0.5, [0, 0, 0]).rotateZ(Math.PI / 2).translate(0.2, Math.cos(t) * r * 1.1, Math.sin(t) * r * 1.1), lid, eye); }
    }
    const low = -(f.low ?? r * 1.8), wide = f.wide ?? r * 2; if (f.mouth && f.mouth !== 'none') {
      const jaw = this.jaw = new THREE.Group(); jaw.position.set(0.04, low, 0); root.add(jaw);
      if (f.mouth === 'smile') mesh(new THREE.TorusGeometry(wide * 0.62, 0.1, 6, 14, Math.PI * 0.8).rotateZ(Math.PI * 1.1).rotateY(Math.PI / 2).translate(0, wide * 0.5, 0), dark, jaw);
      else if (f.mouth === 'grim') mesh(box(0.16, 0.22, wide * 1.15), dark, jaw);
      else { mesh(box(0.14, 0.62, wide * 1.06), dark, jaw); const n = Math.max(4, Math.round(wide / 0.55)), t = wide / n, teeth: THREE.BufferGeometry[] = []; for (let i = 0; i < n; i++) for (const k of [1, -1]) teeth.push(new THREE.ConeGeometry(t * 0.46, 0.34, 4, 1).rotateX(k > 0 ? Math.PI : 0).translate(0.1, k * 0.17, (i + 0.5) * t - wide / 2)); mesh(join(...teeth), skin(BONE), jaw); }
    }
    // What it wears, and a pennant pole with a bead for every step of toughness.
    const e = this.extras, [x, y0, z] = form.mast, y = y0, wears = form.wears ?? [], css = levelOf(plan).css, bead = skin(css, 0.35), pole = skin('#3b4148');
    const at = wears.includes('hat') ? y + 1.9 : y; mesh(post(0.05, 0.8 + plan.level * 0.42, [x, at + 0.4 + plan.level * 0.21, z], 0.05, 6), pole, e); for (let i = 0; i < plan.level; i++) mesh(orb(0.21, [x, at + 0.75 + i * 0.42, z]), bead, e);
    if (wears.includes('antenna')) for (const s of [-1, 1]) { mesh(post(0.05, 1.7, [0, 0.85, 0], 0.04, 6).rotateX(s * 0.5).translate(x + 1, y, s * 0.5), pole, e); mesh(orb(0.26, [x + 1, y + 1.5, s * 1.32]), skin(livery[1]), e); }
    if (wears.includes('feelers')) for (const s of [-1, 1]) { mesh(post(0.06, 2, [0, 1, 0], 0.05, 6).rotateX(s * 0.55).rotateZ(-0.75).translate(f.at[0] - 0.4, f.at[1] + 0.5, s * 0.5), pole, e); mesh(orb(0.24, [f.at[0] + 0.85, f.at[1] + 1.8, s * 1.5]), skin(INK), e); }
    if (wears.includes('hat')) { const h = skin(livery[2]), band = skin(livery[1]); mesh(post(1.35, 0.16, [x + 1, y + 0.1, 0], 1.35, 18), h, e); mesh(post(0.82, 1.5, [x + 1, y + 0.85, 0], 0.9, 18), h, e); mesh(post(0.85, 0.32, [x + 1, y + 0.36, 0], 0.86, 18), band, e); }
    if (wears.includes('fuse')) { this.spark = new THREE.MeshStandardMaterial({ color: '#ffd45c', emissive: '#ffae2b', emissiveIntensity: 1.6 }); mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 7.9, 0], [-0.1, 8.5, 0.1], [-0.6, 9, 0.2], [-1.1, 8.9, 0]].map(p => new THREE.Vector3(...p))), 8, 0.09, 5), skin('#e9dfc8'), e); mesh(new THREE.OctahedronGeometry(0.36).translate(-1.2, 8.9, 0), this.spark, e); }
    if (wears.includes('scope')) { mesh(post(0.42, 1.5, [0, 0, 0], 0.5, 12).rotateZ(Math.PI / 2).translate(f.at[0] - 0.3, f.at[1] + 1.25, 0), pole, e); mesh(post(0.36, 0.1, [0, 0, 0], 0.36, 12).rotateZ(Math.PI / 2).translate(f.at[0] + 0.5, f.at[1] + 1.25, 0), skin('#9fd3e8', 0.15), e); }
    if (wears.includes('banner')) { mesh(post(0.08, 4.4, [x - 1.6, y + 1.2, 0], 0.08, 8), pole, e); mesh(box(2.6, 1.5, 0.1, [x - 3, y + 2.6, 0]), skin(livery[2]), e); mesh(box(2.6, 0.4, 0.14, [x - 3, y + 2.6, 0]), skin(livery[0]), e); }
    if (wears.includes('stripe')) { for (const s of [-1, 1]) { mesh(post(0.62, 0.08, [0, 0, 0], 0.62, 16).rotateX(Math.PI / 2).translate(-3, 2.5, s * 1.56), skin('#ffffff'), e); mesh(box(0.2, 0.75, 0.1, [-3, 2.5, s * 1.58]), dark, e); } }
    this.soft = grilles(form, softSides(kindOf(plan)), this.glow); this.look('calm', 0, 0, 0, 1);
  }
  /** `side` and `up`: where it looks, in radians from straight ahead. */
  look(air: Air, side: number, up: number, clock: number, left: number, /** how lately it was hit there, from 1 down to 0 */ hurt = 0) {
    this.glow.emissiveIntensity = air === 'out' ? 0 : air === 'dizzy' ? 2 + Math.sin(clock * 14) : 1.2 + 0.4 * Math.sin(clock * 3) + hurt * 4;
    const { near, big, white } = this, k = 0.25; near.u = lerp(near.u, Math.max(-1, Math.min(1, side)), k); near.v = lerp(near.v, Math.max(-1, Math.min(1, up)), k); if (air === 'dizzy') { near.u = Math.sin(clock * 9) * 0.9; near.v = Math.cos(clock * 9) * 0.9; }
    for (const p of this.pupils) p.position.set(big * 0.36, near.v * big * 0.38, -near.u * big * 0.4);
    const [c, glow] = LIGHT[air], on = air !== 'aims' || Math.sin(clock * 55) > 0; white.color.set(c); white.emissive.set(c); white.emissiveIntensity = on ? glow : 0.3; if (this.spark) this.spark.emissiveIntensity = air === 'out' ? 0 : 1.2 + Math.sin(clock * 31) + Math.sin(clock * 47) * 0.6;
    this.blink = (clock * 0.31 + big * 9.7) % 1; const shut = air === 'out' ? 0.3 : air !== 'aims' && this.blink < 0.035 ? 0.12 : air === 'scared' || air === 'aims' ? 1.14 : 1; for (const e of this.eyes) e.scale.set(1, shut, air === 'scared' ? 1.1 : 1);
    const tilt = air === 'cross' || air === 'aims' ? 0.5 : air === 'scared' || air === 'dizzy' || air === 'out' ? -0.42 : air === 'glad' ? -0.2 : 0.06, drop = air === 'cross' || air === 'aims' ? -0.3 : air === 'scared' || air === 'glad' ? 0.3 : air === 'out' ? -0.35 : 0.08;
    for (const b of this.brows) { b.o.rotation.x = -b.s * tilt; b.o.position.y = b.y + big * drop; } if (this.jaw) this.jaw.scale.y = air === 'cross' ? 1.35 : air === 'scared' ? 1.6 : left < 0.4 ? 0.8 : 1;
  }
  free() { for (const o of [this.root, this.extras, ...this.soft.map(s => s.root)]) { o.traverse(q => (q as THREE.Mesh).geometry?.dispose()); o.removeFromParent(); } this.white.dispose(); this.glow.dispose(); this.spark?.dispose(); }
}
