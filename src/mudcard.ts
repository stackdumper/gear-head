import type { Sim } from './sim.ts';
import type { Foot } from './stuck.ts';
import { feetOf, mudSays } from './stuck.ts';
import { h } from './ui.ts';

const NS = 'http://www.w3.org/2000/svg', W = 236, H = 92;
/** The machine from above while the ground is soft: how deep every wheel is in, which ones spin, and what to do about it. */
export class MudCard {
  private svg = document.createElementNS(NS, 'svg'); private says = h('p', { className: 'mt-6 mb-0 min-h-[2.5em] leading-small font-semibold' }); private deep = h('b', { className: 'ml-auto tabular-nums' }); private rows: { box: SVGElement; fill: SVGElement; edge: SVGElement }[] = []; private due = 0; private left = 0; private line = ''; private since = 0; private shape = '';
  private box = h('div', { className: 'sheet mudcard pointer-events-none px-13 pt-8 pb-10', hidden: true }, h('div', { className: 'flex items-baseline gap-8 font-bold' }, 'Wheels in the ground', this.deep));
  constructor(root: HTMLElement) { this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`); this.svg.setAttribute('class', 'mt-6 block w-full'); this.svg.setAttribute('role', 'img'); this.svg.setAttribute('aria-label', 'The wheels from above'); this.box.append(this.svg, this.says); root.append(this.box); }
  hide() { this.box.hidden = true; this.left = 0; }
  private make(feet: Foot[]) {
    this.svg.replaceChildren(); const add = (n: string, a: Record<string, string>) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); this.svg.append(e); return e; };
    const x0 = Math.min(...feet.map(f => f.x - f.long / 2)), x1 = Math.max(...feet.map(f => f.x + f.long / 2)), z0 = Math.min(...feet.map(f => f.z - f.wide / 2)), z1 = Math.max(...feet.map(f => f.z + f.wide / 2)), k = Math.min((W - 26) / (x1 - x0), (H - 22) / Math.max(1, z1 - z0), 13), X = (x: number) => W / 2 + (x - (x0 + x1) / 2) * k - 6, Z = (z: number) => H / 2 + (z - (z0 + z1) / 2) * k;
    add('rect', { x: String(X(x0 + 1)), y: String(Z((z0 + z1) / 2) - 5), width: String(Math.max(4, (x1 - x0 - 2) * k)), height: '10', rx: '5', fill: '#a9c3d0' }); add('path', { d: `M${X(x1) + 7} ${H / 2 - 8}l11 8l-11 8z`, fill: '#4b6070' }); // this way is forwards
    const beside = Math.min(99, ...feet.flatMap(f => feet.filter(q => q !== f && Math.abs(q.x - f.x) < 1).map(q => Math.abs(q.z - f.z) * k * 0.85)));
    this.rows = feet.map(f => { const w = Math.max(10, f.long * k * 0.92), t = Math.max(6, f.wide * k, Math.min(18, beside)), a = { x: String(X(f.x) - w / 2), y: String(Z(f.z) - t / 2), width: String(w), height: String(t), rx: '4' }; return { box: add('rect', { ...a, fill: '#f7fbfd' }), fill: add('rect', { ...a, width: '0', fill: '#6b4a2f' }), edge: add('rect', { ...a, fill: 'none', stroke: '#1d2a33', 'stroke-width': '2' }) }; });
  }
  update(dt: number, sim: Sim, gas: number, speed: number) {
    this.due -= dt; if (this.due > 0) return; const pass = 0.12 - this.due; this.due = 0.12; if (!sim.mire.near) { this.left -= pass; if (this.left <= 0) this.hide(); return; }
    const feet = feetOf(sim), says = feet.length ? mudSays(sim, feet, gas, speed) : null; if (says) this.left = 2; else this.left -= pass; this.box.hidden = this.left <= 0; if (this.box.hidden || !feet.length) return;
    const shape = feet.map(f => [f.x, f.z, f.long].join()).join(';'); if (shape !== this.shape) { this.shape = shape; this.make(feet); }
    feet.forEach((f, i) => { const r = this.rows[i], w = +r.box.getAttribute('width')!; r.fill.setAttribute('width', String(w * f.full)); r.edge.setAttribute('stroke', f.spins ? '#d9483b' : f.hangs ? '#8fa3af' : '#1d2a33'); r.edge.setAttribute('stroke-width', f.spins ? '4' : '2'); r.edge.setAttribute('stroke-dasharray', f.hangs ? '4 4' : ''); });
    const d = `${Math.max(0, ...feet.map(f => f.deep)).toFixed(1)} studs deep`; if (this.deep.textContent !== d) this.deep.textContent = d;
    // A line stays long enough to be read.
    const t = says?.text ?? 'Back on firm ground'; this.since += pass; if (t !== this.line && (this.since > 1.6 || !this.line)) { this.line = t; this.since = 0; this.says.textContent = t; this.says.classList.toggle('text-alarm', !!says?.bad); }
  }
}
