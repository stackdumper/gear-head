import { clockText } from './course.ts';
import { ENTRY, TRAILS, inHollow, toWorld } from './park.ts';
import type { TrailRecords, TrailRun } from './trails.ts';
import { h } from './ui.ts';

/** In Boggy Hollow the slip in the corner tells about the trails: which there are, and where to go on the one being driven. */
export class TrailCard {
  private count = h('div', { className: 'lab text-muted' }); private title = h('h2', { className: 'mb-2' }); private text = h('p', { className: 'font-semibold' }); private needle = h('i', { className: 'needle mx-4 h-24 w-22' }); private dist = h('b', { className: 'tabular-nums' }); private clock = h('b', { className: 'ml-auto text-clock leading-tight tabular-nums' });
  private way = h('div', { className: 'my-4 flex items-center gap-9 text-2xl' }, this.needle, this.dist, this.clock); private list = h('div', { className: 'mt-5 grid gap-5' }); private rows: { needle: HTMLElement; far: HTMLElement; best: HTMLElement }[]; private card: HTMLElement; shown = false;
  constructor(root: HTMLElement) {
    this.rows = TRAILS.map(t => { const needle = h('i', { className: 'needle h-19 w-17' }), far = h('span', { className: 'ml-auto tabular-nums' }), best = h('small', { className: 'block text-sm' }), dot = h('i', { className: 'h-12 w-12 shrink-0 rounded-full border-2 border-ink' }); dot.style.background = t.color; this.list.append(h('div', { className: 'flex items-center gap-8' }, dot, h('span', { className: 'leading-small' }, h('b', {}, t.name), best), far, needle)); return { needle, far, best }; });
    this.card = h('div', { className: 'sheet top-14 left-14 w-276 px-13 pt-9 pb-11', hidden: true }, this.count, this.title, this.text, this.way, this.list); root.append(this.card);
  }
  hide() { this.card.hidden = true; this.shown = false; }
  /** `x`, `z`: where the machine is, in the world's own numbers; `yaw`: how the camera looks. Returns whether the slip is up. */
  update(run: TrailRun, records: TrailRecords, x: number, z: number, yaw: number, over = false): boolean {
    const [ex, ez] = toWorld(ENTRY.u, ENTRY.v), by = Math.hypot(ex - x, ez - z) < 45; this.shown = !over && (run.on !== null || inHollow(x, z) || by); this.card.hidden = !this.shown; if (!this.shown) return false;
    const set = (e: HTMLElement, t: string) => { if (e.textContent !== t) e.textContent = t; }, point = (o: HTMLElement, u: number, v: number) => { const [a, b] = toWorld(u, v), dx = a - x, dz = b - z; o.style.transform = `rotate(${Math.atan2(dx * Math.sin(yaw) - dz * Math.cos(yaw), -dx * Math.cos(yaw) - dz * Math.sin(yaw))}rad)`; return Math.round(Math.hypot(dx, dz)); }, on = run.on, g = run.goal; this.way.hidden = on === null; this.list.hidden = on !== null;
    if (on === null || !g) { set(this.count, 'Off the road'); set(this.title, 'Boggy Hollow'); set(this.text, 'Three marked trails. Drive through an arch to begin'); TRAILS.forEach((t, i) => { const s = run.start(i), r = records[t.id]; set(this.rows[i].far, `${point(this.rows[i].needle, s.u, s.v)}`); set(this.rows[i].best, `${['', 'easy', 'middling', 'hard'][t.level]}${r ? `, best ${clockText(r.time)}` : ''}`); this.rows[i].best.classList.toggle('font-semibold', !!r); }); return true; }
    const r = records[TRAILS[on].id]; set(this.count, r ? `Best ${clockText(r.time)}, ${r.by}` : 'First time through'); set(this.title, TRAILS[on].name); set(this.text, g.n === run.many ? 'Now the finish arch' : `To mark ${g.n} of ${run.many - 1}, between the poles`); set(this.dist, `${point(this.needle, g.u, g.v)} studs`); set(this.clock, clockText(run.time)); return true;
  }
}
