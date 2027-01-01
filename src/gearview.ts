import * as THREE from 'three';
import type { Part, PartSpec } from './build.ts';
import { defOf, dirOf } from './build.ts';
import type { Draw } from './gunview.ts';
import { DARK, GREY, IRON, RED, STEEL, YELLOW, box, join, rod } from './gunview.ts';
import type { V3 } from './math.ts';
import { axisOf, dot, mod, signOf } from './math.ts';
import { TOOTH, isRack, onRack, teethSide } from './racks.ts';

/** What racks, guides, slewing rings and steering motors look like. */
type Geo = THREE.BufferGeometry;
const std = (color: string, roughness = 0.34, metalness = 0) => { let m = mats.get(color); if (!m) mats.set(color, m = new THREE.MeshStandardMaterial({ color, roughness, metalness })); return m; }, mats = new Map<string, THREE.Material>();
/** How far the first tooth lies beyond a whole stud, as a part of a tooth. The teeth are counted from the middle of the bench, so racks end to end carry on where the last one stopped. */
const phase = (p: PartSpec) => mod((p.pos[axisOf(dirOf(p))] * signOf(dirOf(p))) / TOOTH, 1);
/** Teeth along X on the upper side, in line with the pitch line at half a stud. */
function teeth(n: number, at: number): Geo {
  const s = new THREE.Shape(), lo = -0.46, hi = n - 0.54, root = 0.5 - 0.13, tip = 0.5 + 0.095; s.moveTo(lo, 0.2); s.lineTo(lo, root);
  for (let k = Math.ceil(lo / TOOTH + at + 0.3); (k - at + 0.3) * TOOTH < hi; k++) for (const [u, y] of [[-0.29, root], [-0.12, tip], [0.12, tip], [0.29, root]]) s.lineTo((k - at + u) * TOOTH, y);
  s.lineTo(hi, root); s.lineTo(hi, 0.2); s.closePath(); return new THREE.ExtrudeGeometry(s, { depth: 0.5, bevelEnabled: false }).translate(0, 0, -0.25);
}
/** A toothed rim round X with a wide hole, whose first tooth points along -Z like that of any gear. */
function rim(n: number, inner: number): Geo {
  const r = n / 16, s = new THREE.Shape(), step = (Math.PI * 2) / n;
  for (let i = 0; i < n; i++) for (const [a, d] of [[-0.29, r - 0.13], [-0.12, r + 0.095], [0.12, r + 0.095], [0.29, r - 0.13]]) { const t = (i + a) * step, x = Math.cos(t) * d, y = Math.sin(t) * d; if (!i && a === -0.29) s.moveTo(x, y); else s.lineTo(x, y); }
  s.closePath(); s.holes.push(new THREE.Path().absarc(0, 0, inner, 0, Math.PI * 2, true)); return new THREE.ExtrudeGeometry(s, { depth: 0.46, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 1, curveSegments: 40 }).translate(0, 0, -0.23).rotateY(Math.PI / 2);
}
const disc = (r: number, l: number, x: number, seg = 48) => rod(r, l, [x, 0, 0], seg);
const arrow = (from: number, to: number, w: number) => { const s = new THREE.Shape(), n = to - Math.sign(to - from) * w * 1.6; s.moveTo(to, 0); s.lineTo(n, w); s.lineTo(n, w * 0.4); s.lineTo(from, w * 0.4); s.lineTo(from, -w * 0.4); s.lineTo(n, -w * 0.4); s.lineTo(n, -w); return new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: false }); };

/** Draws the part if it is one of these. `spin` gives a group that turns with a shaft, `head` one that moves with the yellow face. */
export function gearView(p: PartSpec, color: THREE.Material, mesh: Draw['mesh'], geo: Draw['geo'], head: () => THREE.Object3D, spin: (shaft: number, d?: V3, at?: V3) => THREE.Object3D): boolean {
  switch (p.id) {
    case 'rack': {
      const n = p.n, mid = (n - 1) / 2, at = phase(p);
      mesh(geo(`rackteeth${n}|${at.toFixed(3)}`, () => join(teeth(n, at))), STEEL());
      mesh(geo(`rackbar${n}`, () => join(box(n - 0.06, 0.56, 0.7, [mid, -0.1, 0], 0.06), ...Array.from({ length: n }, (_, i) => rod(0.2, 0.74, [0, 0, 0], 18).rotateY(Math.PI / 2).translate(i, -0.1, 0)))), color);
      mesh(geo(`rackends${n}`, () => join(...[-0.42, n - 0.58].map(x => box(0.12, 0.86, 0.78, [x, -0.03, 0], 0.03)))), YELLOW()); return true; // where its travel ends
    }
    case 'guide': {
      mesh(geo('guide', () => join(box(0.6, 0.94, 0.94, [-0.18, 0, 0], 0.08), ...[-1, 1].map(s => box(0.5, 0.16, 0.94, [0.42, s * 0.44, 0], 0.03)))), DARK());
      mesh(geo('guidejaws', () => join(box(0.08, 0.7, 0.9, [0.15, 0, 0], 0.02), ...[-1, 1].map(s => box(0.12, 0.1, 0.96, [0.63, s * 0.41, 0], 0.03)))), YELLOW());
      mesh(geo('guiderollers', () => join(...[-0.3, 0, 0.3].map(z => rod(0.1, 0.62, [0, 0, 0], 14).rotateZ(Math.PI / 2).translate(0.24, 0, z)))), STEEL());
      mesh(geo('guidearrows', () => join(...[-1, 1].flatMap(e => [arrow(0, 0.4, 0.15), arrow(0, -0.4, 0.15)].map(g => g.rotateY(Math.PI / 2).rotateZ(Math.PI / 2).translate(-0.05, e > 0 ? 0.47 : -0.52, 0))))), RED()); head(); return true;
    }
    case 'slew': {
      mesh(geo('slewbase', () => join(box(0.24, 4.94, 4.94, [-0.38, 0, 0], 0.1), disc(1.95, 0.5, -0.1))), DARK());
      mesh(geo('slewbolts', () => join(...[-2.1, 2.1].flatMap(y => [-2.1, 2.1].map(z => rod(0.13, 0.1, [-0.24, y, z], 6))))), STEEL());
      mesh(geo('slewrim', () => rim(40, 1.98)), std('#8fb3a8'), spin(0));
      const h = head(); mesh(geo('slewdeck', () => join(disc(2.28, 0.16, 0.41, 64), ...Array.from({ length: 12 }, (_, i) => rod(0.09, 0.05, [0.5, 2.02, 0], 8).rotateX((i * Math.PI) / 6)))), YELLOW(), h);
      mesh(geo('slewrace', () => join(...Array.from({ length: 28 }, (_, i) => new THREE.SphereGeometry(0.1, 8, 6).translate(0.27, 2.1, 0).rotateX((i * Math.PI) / 14)))), STEEL(), h);
      mesh(geo('slewmark', () => arrow(1.1, 1.9, 0.26).rotateX(Math.PI / 2).rotateZ(-Math.PI / 2).translate(0.51, 0, 0)), RED(), h); return true;
    }
    case 'helm': {
      mesh(geo('helm', () => join(box(0.62, 0.94, 0.94, [0, 0, 0], 0.1), box(0.4, 0.3, 0.3, [0, 0.5, 0], 0.05))), std('#3d7ea6'));
      mesh(geo('helmcaps', () => join(...[-1, 1].map(s => rod(0.44, 0.1, [s * 0.35, 0, 0], 28)))), std('#f4efe3'));
      mesh(geo('helmscale', () => join(...[-1, 1].flatMap(s => [-1, -0.5, 0, 0.5, 1].map(a => box(0.04, 0.12, a ? 0.045 : 0.09, [s * 0.41, 0.36, 0], 0.01).rotateX(a))))), IRON());
      const o = spin(0); mesh(geo('helmshaft', () => join(box(0.98, 0.36, 0.12, [0, 0, 0], 0.01), box(0.98, 0.12, 0.36, [0, 0, 0], 0.01), ...[-1, 1].map(s => rod(0.22, 0.05, [s * 0.42, 0, 0], 20)))), GREY(), o);
      mesh(geo('helmpointer', () => join(...[-1, 1].map(s => box(0.05, 0.3, 0.09, [s * 0.44, 0.2, 0], 0.01)))), RED(), o); return true;
    }
  }
  return false;
}

/** The turn every gear on a rack needs for its teeth to fall between those of the rack. `angle` says where a place lies round the gear. */
export function onTeeth(parts: Part[], angle: (g: Part, to: { pos: V3 }) => number): Map<number, number> {
  const out = new Map<number, number>(), racks = parts.filter(isRack); if (!racks.length) return out;
  for (const g of parts) { const k = defOf(g).gear && racks.find(r => onRack(g, r)); if (!k) continue;
    const up = teethSide(k), x = dirOf(k), T = defOf(g).gear!.teeth, r = T / 16, touch = (e: number) => ({ pos: [0, 1, 2].map(i => g.pos[i] - up[i] * r + x[i] * e) as V3 }), a = angle(g, touch(0)), way = Math.sin(angle(g, touch(0.01)) - a) > 0 ? 1 : -1;
    out.set(g.uid, a - ((0.5 + way * mod(dot(g.pos, x) / TOOTH, 1)) * Math.PI * 2) / T); }
  return out;
}
