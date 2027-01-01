import { clockText } from './course.ts';
import { ENTRY, TRAILS, inHollow, toWorld } from './park.ts';
import type { TrailRecords, TrailRun } from './trails.ts';
import { Slip, dial, h, point as aim, say as set } from './panel.ts';

/** In Boggy Hollow the slip in the corner tells about the trails: which there are, and where to go on the one being driven. */
export class TrailCard {
  private list = h('div', { className: 'mt-6' }); private rows: { needle: HTMLElement; far: HTMLElement; best: HTMLElement }[]; private slip: Slip; shown = false;
  constructor(side: HTMLElement) {
    this.rows = TRAILS.map(t => { const d = dial('small'), far = h('span', { className: 'val ml-auto' }), best = h('small', { className: 'block text-label' }), dot = h('i', { className: 'size-10 shrink-0 rounded-bar ring-1 ring-ink' }); dot.style.background = t.color; this.list.append(h('div', { className: 'flex min-h-34 items-center gap-8 border-t border-hair/70 py-3' }, dot, h('span', { className: 'leading-tight' }, h('b', { className: 'text-sm' }, t.name), best), far, d.e)); return { needle: d.needle, far, best }; });
    this.slip = new Slip(this.list); side.append(this.slip.e);
  }
  hide() { this.slip.hidden = true; this.shown = false; }
  /** `x`, `z`: where the machine is, in the world's own numbers; `yaw`: how the camera looks. Returns whether the slip is up. */
  update(run: TrailRun, records: TrailRecords, x: number, z: number, yaw: number, over = false): boolean {
    const [ex, ez] = toWorld(ENTRY.u, ENTRY.v), by = Math.hypot(ex - x, ez - z) < 45; this.shown = !over && (run.on !== null || inHollow(x, z) || by); this.slip.hidden = !this.shown; if (!this.shown) return false;
    const point = (o: HTMLElement, u: number, v: number) => { const [a, b] = toWorld(u, v), dx = a - x, dz = b - z; aim(o, dx, dz, yaw); return Math.round(Math.hypot(dx, dz)); }, on = run.on, g = run.goal; this.list.hidden = on !== null;
    if (on === null || !g) { this.slip.tell('Off the road', 'Boggy Hollow', 'Three marked trails. Drive through an arch to begin', null); TRAILS.forEach((t, i) => { const s = run.start(i), r = records[t.id]; set(this.rows[i].far, `${point(this.rows[i].needle, s.u, s.v)}`); set(this.rows[i].best, `${['', 'easy', 'middling', 'hard'][t.level]}${r ? `, best ${clockText(r.time)}` : ''}`); }); return true; }
    const r = records[TRAILS[on].id]; this.slip.tell(r ? `Best ${clockText(r.time)}, ${r.by}` : 'First time through', TRAILS[on].name, g.n === run.many ? 'Now the finish arch' : `To mark ${g.n} of ${run.many - 1}, between the poles`, `${point(this.slip.needle, g.u, g.v)} studs`, clockText(run.time)); return true;
  }
}
