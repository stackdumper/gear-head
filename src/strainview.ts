import * as THREE from 'three';
import { clamp } from './math.ts';
import type { Bond, Strain } from './strain.ts';
import { WARN } from './strain.ts';
import { h } from './ui.ts';

/** From little to all it can take, with more steps at the low end, where most parts are. It gets darker all the way, so it reads without telling red from green. */
const SCALE = ([[0, '#edf2f4'], [0.25, '#f3e7ae'], [0.5, '#f0bf27'], [0.75, '#d65f15'], [1, '#7d0910']] as [number, string][]).map(([at, c]): [number, THREE.Color] => [at, new THREE.Color(c)]);
export function shadeOf(load: number, out = new THREE.Color()): THREE.Color {
  const x = Math.sqrt(clamp(load, 0, 1)), i = Math.max(1, SCALE.findIndex(s => s[0] >= x)), [a, from] = SCALE[i - 1], [b, to] = SCALE[i]; return out.lerpColors(from, to, (x - a) / (b - a));
}
const NAMES: Record<Bond['kind'], string> = { stud: 'joint', teeth: 'gear teeth', chain: 'chain', track: 'track', joint: 'moving joint', link: 'link', shaft: 'joined shaft', box: 'gearbox', ring: 'slewing ring', wheel: 'wheel on its axle' };

/** Paints how hard every part is loaded, and points at the place that is closest to its limit. */
export class StrainView {
  /** The whole machine in strain colours, and not only what is close to breaking. */
  all = false;
  tag = h('div', { className: 'tag [&.near]:bg-strain', hidden: true }); private big = h('b', {}); private small = h('span', {});
  who: Int32Array = new Int32Array(0); dye: Float32Array = new Float32Array(0); private level = new Map<number, number>(); private uids: number[] = []; private C = new THREE.Color(); private P = new THREE.Vector3(); private top: { bond: Bond; load: number } | null = null; private due = 0;
  constructor(root: HTMLElement) { this.tag.append(this.small, this.big); root.append(this.tag); }
  /** Which part each of these drawn pieces belongs to. Gives back the colours to put over them. */
  take(uids: number[]) { this.who = Int32Array.from(uids); this.uids = [...new Set(uids)]; this.dye = new Float32Array(uids.length * 4); this.level.clear(); this.top = null; return this.dye; }
  /** Nothing is out there any more. */
  clear() { this.dye.fill(0); this.level.clear(); this.top = null; this.tag.hidden = true; }
  /** Every frame while driving. Gives back how close the worst one is. */
  update(s: Strain, dt: number, clock: number, camera: THREE.Camera): number {
    const fade = Math.exp(-dt * 2.2), blink = 0.5 + 0.5 * Math.sin(clock * 22); // a knock is over before anybody could see it
    for (const u of this.uids) this.level.set(u, Math.max(s.of(u), (this.level.get(u) ?? 0) * fade));
    for (let i = 0; i < this.who.length; i++) {
      const l = this.level.get(this.who[i]) ?? 0, d = i * 4, near = l >= WARN && !s.quiet; if (!this.all && !near) { this.dye[d + 3] = 0; continue; }
      const c = shadeOf(l, this.C); this.dye[d] = c.r; this.dye[d + 1] = c.g; this.dye[d + 2] = c.b; this.dye[d + 3] = this.all ? (near ? 0.7 + 0.3 * blink : 0.94) : 0.25 + 0.65 * blink;
    }
    const now = s.top(); if (this.top && !s.bonds.includes(this.top.bond)) this.top = null; if (this.top) this.top.load = Math.max(this.top.bond.load, this.top.load * fade); if (now && (!this.top || now.load > this.top.load * 1.1)) this.top = { bond: now, load: now.load };
    const t = this.top; const warn = !s.quiet && !!t && t.load >= WARN; if (!t || !(this.all ? t.load > 0.05 : warn)) { this.tag.hidden = true; return now?.load ?? 0; }
    const v = this.P.set(...s.where(t.bond)).project(camera); this.tag.hidden = false; this.tag.classList.toggle('near', warn); this.tag.style.visibility = v.z < 1 ? '' : 'hidden'; this.tag.style.transform = `translate(${Math.round((v.x + 1) * innerWidth / 2 + 12)}px, ${Math.round((1 - v.y) * innerHeight / 2 - 40)}px)`;
    this.due -= dt; if (this.due <= 0) { this.due = 0.12; this.small.textContent = warn && t.load >= 1 ? `! Too much for ${t.bond.kind === 'teeth' ? 'these' : 'this'} ${(t.bond.name ?? NAMES[t.bond.kind])}` : warn ? (t.bond.kind === 'teeth' ? '! These gear teeth are near their limit' : `! This ${(t.bond.name ?? NAMES[t.bond.kind])} is near its limit`) : `Most strained ${(t.bond.name ?? NAMES[t.bond.kind])}`; this.big.textContent = `${Math.round(t.load * 100)} %`; }
    return now?.load ?? 0;
  }
}
