import * as THREE from 'three';
import type { V3 } from './math.ts';
import { clamp } from './math.ts';
import type { Build, Mid } from './build.ts';
import { BOUNDS, cells, defOf } from './build.ts';
import type { Hit, Ray } from './placement.ts';
import { h } from './ui.ts';

/** The nearest place for the line: the middle of a stud, or halfway between two. */
export const snapLine = (axis: 0 | 2, at: number) => { const most = axis ? BOUNDS.z : BOUNDS.x; return clamp(Math.round(at * 2) / 2, -most, most) + 0; };

/** The middle of the machine: where most of it is the same on both sides, or else halfway between its two sides. */
export function centreLine(build: Build, axis: 0 | 2): Mid {
  const parts = build.parts.filter(p => defOf(p).layer !== 'link').map(p => ({ id: p.id, cs: cells(p) })); if (!parts.length) return { axis, at: 0 };
  const all = parts.flatMap(p => p.cs.map(c => c[axis])), lo = Math.min(...all), hi = Math.max(...all), half = snapLine(axis, (lo + hi) / 2);
  const name = (id: string, cs: V3[]) => id + cs.map(String).sort().join('|'), have = new Set(parts.map(p => name(p.id, p.cs)));
  let best = { at: half, n: parts.length / 2 };
  for (let k = 0; k <= (hi - lo) * 2; k++) {
    const at = lo + k / 2, n = parts.filter(p => have.has(name(p.id, p.cs.map((c): V3 => { const o: V3 = [...c]; o[axis] = 2 * at - o[axis] + 0; return o; })))).length;
    if (n > best.n || (n === best.n && Math.abs(at - half) < Math.abs(best.at - half))) best = { at, n };
  }
  return { axis, at: best.at + 0 };
}
/** What the line lies on, in words. */
export function lineSays(build: Build, m: Mid) {
  const on = Number.isInteger(m.at) ? 'On the middle of a stud' : 'Between two studs';
  return `${on}${build.parts.length && centreLine(build, m.axis).at === m.at ? ', in the middle of the machine' : !m.at ? ', in the middle of the bench' : ''}`;
}

export interface LineHooks {
  build: Build; bench: THREE.Object3D; on(): boolean; ray(): Ray; under(): Hit | null; screen(c: V3): [number, number];
  set(m: Mid): void; tip(text: string | null): void; click(): void;
}
/** The yellow line that Mirror copies across, with a grip at each end, and the row of buttons that moves it. */
export class MirrorLine {
  private e: LineHooks; private o = new THREE.Group(); private bar: THREE.Mesh; private grips: THREE.Mesh[]; private drag: { mid: Mid; x: number; y: number; moved: boolean } | null = null; private lit = false; private key = '';
  readonly button: HTMLButtonElement; readonly row: HTMLElement; private says = h('span', { className: 'basis-full text-sm leading-tight' });
  constructor(root: HTMLElement, e: LineHooks) {
    this.e = e; const paint = () => new THREE.MeshBasicMaterial({ color: '#ffc22e', transparent: true });
    this.bar = new THREE.Mesh(new THREE.BoxGeometry(1, 0.02, 1), paint());
    const s = new THREE.Shape(); s.moveTo(-1.05, 0); s.lineTo(-0.45, 0.55); s.lineTo(-0.45, 0.2); s.lineTo(0.45, 0.2); s.lineTo(0.45, 0.55); s.lineTo(1.05, 0); s.lineTo(0.45, -0.55); s.lineTo(0.45, -0.2); s.lineTo(-0.45, -0.2); s.lineTo(-0.45, -0.55); s.closePath();
    const arrow = new THREE.ExtrudeGeometry(s, { depth: 0.14, bevelEnabled: false }).rotateX(-Math.PI / 2), dark = new THREE.MeshBasicMaterial({ color: '#17222b' });
    this.grips = [0, 1].map(() => { const g = new THREE.Mesh(arrow, paint()), rim = new THREE.Mesh(arrow, dark); rim.scale.set(1.18, 0.75, 1.3); rim.position.y = 0.0175; g.add(rim); return g; });
    this.o.add(this.bar, ...this.grips); e.bench.add(this.o);
    const b = (label: string, title: string, f: () => void) => h('button', { className: 'btn', title, 'aria-label': title, onclick: (v: Event) => { (v.currentTarget as HTMLElement).blur(); f(); } }, label), to = (m: Mid) => { e.set(m); e.click(); };
    this.button = b('⇆', 'Move the line that Mirror copies across', () => { this.row.hidden = !this.row.hidden; this.update(true); }); this.button.classList.add('-ml-4', 'px-9');
    this.row = h('div', { className: 'linebox sheet top-64 left-474 flex max-w-[min(506px,100vw-474px-262px)] flex-wrap items-center gap-6 px-9 py-6', hidden: true }, h('b', {}, 'Mirror line'), b('◀', 'Half a stud to the left', () => to(this.step(-1))), b('▶', 'Half a stud to the right', () => to(this.step(1))),
      b('Turn it', 'Along the bench, or across it', () => to(centreLine(e.build, e.build.mid.axis ? 0 : 2))), b('Centre on machine', 'Put it in the middle of what you built', () => to(centreLine(e.build, e.build.mid.axis))), b('Bench middle', 'Back to where it usually is', () => to({ axis: 2, at: 0 })), this.says);
    root.append(this.row);
  }
  private get mid() { return this.drag?.mid ?? this.e.build.mid; }
  get objects(): THREE.Object3D[] { return [this.o]; }
  get paint() { return this.bar.material as THREE.Material; }
  get dragging() { return !!this.drag; }
  /** Half a stud towards this side of the screen, whichever way the bench is turned. */
  private step(way: number): Mid { const { axis, at } = this.e.build.mid, a: V3 = [0, 0, 0], b: V3 = [0, 0, 0]; b[axis] = 1; const x = this.e.screen(b)[0] - this.e.screen(a)[0]; return { axis, at: snapLine(axis, at + (x < 0 ? -way : way) / 2) }; }
  private ends(m: Mid): V3[] { const far = (m.axis ? BOUNDS.x : BOUNDS.z) + 1.75; return [-far, far].map(v => (m.axis ? [v, -0.5, m.at] : [m.at, -0.5, v])); }
  /** Is the cursor on one of the grips, with no part in front of it? */
  private over() { if (!this.o.visible) return false; const p = this.pointer; return !!p && this.ends(this.mid).some(c => { const [x, y] = this.e.screen(c); return Math.hypot(x - p.x, y - p.y) < 24; }) && !this.e.under()?.part; }
  private pointer: { x: number; y: number } | null = null;

  /** Says whether the mouse belongs to the line for now. */
  hover(x: number, y: number): boolean { this.pointer = { x, y }; const on = this.over(); if (on !== this.lit) { this.lit = on; this.update(true); } return on || !!this.drag; }
  away() { this.pointer = null; if (this.lit) { this.lit = false; this.update(true); } }
  down(e: PointerEvent): boolean { if (e.button !== 0) return false; this.pointer = { x: e.clientX, y: e.clientY }; if (!this.over()) return false; this.drag = { mid: this.e.build.mid, x: e.clientX, y: e.clientY, moved: false }; return true; }
  move(e: PointerEvent): boolean {
    const d = this.drag; if (!d) return false; if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) d.moved = true; if (!d.moved) return true;
    const r = this.e.ray(), t = (-0.5 - r.o[1]) / r.d[1], { axis } = d.mid; if (t > 0 && t < 300) d.mid = { axis, at: snapLine(axis, r.o[axis] + r.d[axis] * t) };
    this.update(); this.e.tip(lineSays(this.e.build, d.mid)); return true;
  }
  /** Nothing on the bench changes until the line is let go. A click without a drag shows the buttons. */
  up(): boolean { const d = this.drag; if (!d) return false; this.drag = null; this.e.tip(null); if (!d.moved) this.row.hidden = false; else if (d.mid.at !== this.e.build.mid.at) { this.e.set(d.mid); this.e.click(); } this.update(true); return true; }
  stop() { this.drag = null; this.update(true); }

  /** Every frame. */
  update(again = false) {
    const on = this.e.on(), m = this.mid, k = `${on}${m.axis}|${m.at}|${this.e.build.version}`; if (k === this.key && !again) return; this.key = k;
    this.o.visible = on; this.button.hidden = !on; if (!on) this.row.hidden = true; this.button.classList.toggle('on', !this.row.hidden); this.button.setAttribute('aria-expanded', String(!this.row.hidden)); if (!on) return;
    const usual = m.axis === 2 && !m.at && !this.drag && !this.lit; this.bar.scale.set(m.axis ? BOUNDS.x * 2 + 2 : 0.09, 1, m.axis ? 0.09 : BOUNDS.z * 2 + 2); this.bar.position.set(m.axis ? 0 : m.at, 0.03, m.axis ? m.at : 0); (this.bar.material as THREE.MeshBasicMaterial).opacity = usual ? 0.55 : 1;
    this.ends(m).forEach((c, i) => { const g = this.grips[i]; g.position.set(c[0], 0.05, c[2]); g.rotation.y = m.axis ? Math.PI / 2 : 0; g.scale.setScalar(this.lit || this.drag ? 1.45 : 1.1); });
    if (!this.row.hidden) this.says.textContent = lineSays(this.e.build, m);
  }
}
