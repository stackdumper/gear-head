import { END, FASTEST } from './thinair.ts';
import type { Ahead, Say } from './orbit.ts';
import { ROUND } from './orbit.ts';
import { h } from './ui.ts';

/** The slip in the corner for a rocket that is high up: a small picture of the round world with the path on it, how high and how low that goes, and what is missing for an orbit. The machine is always at the top of the picture and flies to the right. */
export interface Shown { a: Ahead; say: Say; y: number; /** in which direction along the ground, and what that leads to */ way: string; over: string; /** how the nose points */ nose: string; /** what the keys do, until one of them was pressed */ keys: string; /** how far it is past home, along the ground */ past: number; round: boolean }
const INK = '#1d2a33', LAND = '#8fb87a', SEA = '#a9cfe0', AIR = '#c9e6f5', RED = '#d9483b', BLUE = '#2f8fd0', YELLOW = '#ffc22e', WIDE = 124, MID = WIDE / 2, GROUND = 31, EDGE = 45, FAR = 61;
/** how far round the picture a stud along the ground is */ const TURN = (2 * Math.PI) / ROUND;
/** How far from the middle of the picture a height is drawn. The air takes up more room than it has, or nobody would see it. */
export const drawn = (y: number) => (y < END ? GROUND + Math.max(-9, (y / END) * (EDGE - GROUND)) : EDGE + (FAR - EDGE) * (1 - 1 / (1 + (y - END) / 9000)));
const studs = (n: number) => Math.round(n / 10) * 10, say = (n: number) => studs(n).toLocaleString('en');

export class OrbitCard {
  private title = h('h2', { className: 'mb-3 leading-tight' }); private text = h('p', { className: 'mt-6 min-h-38 text-sm leading-small font-semibold' }); private pic = h('canvas', { className: 'size-124 shrink-0' }); private bar = h('i', {}); private gauge = h('span', { className: 'gauge mt-2 block' }, this.bar);
  private cells = ['Highest', 'Lowest', 'Sideways', 'Up'].map((name, i) => { const value = h('b', { className: 'block text-md leading-tight whitespace-nowrap tabular-nums' }), word = h('span', {}, name), dot = h('i', { className: 'size-8 rounded-full border border-ink' }); dot.style.background = i ? BLUE : RED; return { value, word, el: h('div', {}, h('span', { className: 'flex items-center gap-5 text-sm leading-tight' }, i < 2 && dot, word), value, i === 2 && this.gauge) }; });
  private way = h('p', { className: 'mt-5 text-sm leading-small text-muted' }); private card: HTMLElement; private due = 0; shown = false;
  constructor(root: HTMLElement) {
    this.pic.width = this.pic.height = WIDE * 2;
    this.card = h('div', { className: 'sheet orbitcard pointer-events-none top-14 left-14 w-270 px-13 pt-9 pb-10', hidden: true }, this.title, h('div', { className: 'flex gap-12' }, this.pic, h('div', { className: 'grid flex-1 content-between gap-4' }, ...this.cells.map(c => c.el))), this.text, this.way); root.append(this.card);
  }
  hide() { this.card.hidden = true; this.shown = false; this.due = 0; this.card.classList.remove('party'); }
  /** So that a path is only worked out when it is going to be drawn. */
  wants(dt: number) { this.due -= dt; if (this.due > 0) return false; this.due = 0.1; return true; }
  cheer() { const c = this.card.classList; c.remove('party'); void this.card.offsetWidth; c.add('party'); }
  show(s: Shown) {
    const { a } = s, set = (e: HTMLElement, t: string) => { if (e.textContent !== t) e.textContent = t; }, [high, low, side, rise] = this.cells; this.shown = true; this.card.hidden = false; const clear = s.round || a.stage === 'round' || a.stage === 'stop', need = a.then[1];
    set(this.title, s.say.title); set(this.text, s.say.text); this.card.classList.toggle('now', s.say.tone === 'now'); this.card.classList.toggle('good', s.say.tone === 'good');
    set(high.value, say(a.high)); set(low.value, a.low < 0 ? 'in the ground' : say(a.low)); set(low.word, a.low >= 0 && a.low < END && !clear ? 'Lowest, in air' : 'Lowest'); set(side.value, clear || need > FASTEST ? `${Math.round(a.side)}` : `${Math.round(a.side)} of ${Math.round(need)}`); set(rise.word, a.rise < -0.5 ? 'Down' : 'Up'); set(rise.value, `${Math.abs(Math.round(a.rise))}`);
    const w = `${Math.round(Math.min(1, a.side / (clear ? a.side || 1 : need > FASTEST ? 346 : need)) * 100)}%`; if (this.bar.style.width !== w) this.bar.style.width = w; set(this.way, [s.way && `Going ${s.way}${s.over && `, ${s.over}`}.`, s.nose && `Nose ${s.nose}.`, s.keys].filter(Boolean).join(' ')); this.draw(s);
  }
  private draw({ a, y, past, round }: Shown) {
    const g = this.pic.getContext('2d')!, disc = (r: number, fill: string) => { g.fillStyle = fill; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill(); }, at = (far: number, y: number): [number, number] => { const t = far * TURN, r = drawn(y); return [Math.sin(t) * r, -Math.cos(t) * r]; };
    g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, WIDE, WIDE); g.translate(MID, MID);
    for (let i = 4; i >= 0; i--) { g.globalAlpha = i === 4 ? 0.55 : 0.5; disc(GROUND + ((EDGE - GROUND) * (i + 1)) / 5, AIR); } g.globalAlpha = 1; g.strokeStyle = BLUE; g.lineWidth = 0.8; g.setLineDash([2.5, 2.5]); g.beginPath(); g.arc(0, 0, EDGE, 0, 7); g.stroke(); g.setLineDash([]);
    disc(GROUND, LAND); g.save(); g.beginPath(); g.arc(0, 0, GROUND, 0, 7); g.clip(); g.rotate(-past * TURN); g.fillStyle = SEA; for (const [t, r, w] of [[0.9, 17, 8], [2.3, 22, 6], [3.5, 12, 9], [4.9, 20, 7]]) { g.beginPath(); g.ellipse(Math.sin(t) * r, -Math.cos(t) * r, w, w * 0.62, t, 0, 7); g.fill(); } g.restore();
    g.strokeStyle = INK; g.lineWidth = 1.5; g.beginPath(); g.arc(0, 0, GROUND, 0, 7); g.stroke();
    // home, where it was left behind
    g.save(); g.rotate(-past * TURN); g.translate(0, -GROUND); g.fillStyle = YELLOW; g.lineWidth = 1.2; g.beginPath(); g.moveTo(-4, 1); g.lineTo(-4, -4); g.lineTo(0, -8); g.lineTo(4, -4); g.lineTo(4, 1); g.closePath(); g.fill(); g.stroke(); g.restore();
    // the path: once round in full, and what comes after that faint
    const { points } = a.path; let hi = 0, lo = 0; for (let i = 0; i < points.length; i++) { if (points[i][1] > points[hi][1]) hi = i; if (points[i][1] < points[lo][1]) lo = i; } const once = points.findIndex(p => p[0] > ROUND), end = once < 0 ? points.length : once + 1;
    for (const [from, to, faint] of [[end - 1, points.length, 0.25], [0, end, 1]]) { if (to - from < 2) continue; g.globalAlpha = faint; g.strokeStyle = round ? '#2f8a4c' : INK; g.lineWidth = round ? 2.4 : 2; g.beginPath(); for (let i = from; i < to; i++) { const p = at(points[i][0], points[i][1]); if (i === from) g.moveTo(...p); else g.lineTo(...p); } g.stroke(); } g.globalAlpha = 1;
    const dot = (i: number, fill: string, size = 3) => { const [x, z] = at(...points[i]); g.fillStyle = fill; g.strokeStyle = INK; g.lineWidth = 1; g.beginPath(); g.arc(x, z, size, 0, 7); g.fill(); g.stroke(); }; if (a.rise > 1 || a.stage === 'round' || a.stage === 'stop') dot(hi, RED); dot(points.length > 1 && a.path.lands ? points.length - 1 : lo, BLUE);
    // the rocket, along its path
    g.save(); g.translate(...at(0, y)); g.rotate(Math.atan2(a.side, a.rise * 1)); g.fillStyle = YELLOW; g.strokeStyle = INK; g.lineWidth = 1.3; g.beginPath(); g.moveTo(0, -6.5); g.lineTo(4, 4.5); g.lineTo(0, 2.3); g.lineTo(-4, 4.5); g.closePath(); g.fill(); g.stroke(); g.restore();
  }
}
