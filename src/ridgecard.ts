import { clockText } from './course.ts';
import { TRIALS, fromRidge } from './ridge.ts';
import type { RidgeRecords, RidgeRun } from './ridgerun.ts';
import { medals } from './ridgerun.ts';
import { h } from './ui.ts';

const kilos = (n: number) => `${Math.round(n).toLocaleString('en-US')} kg`;
/** On Cogbreaker Ridge the slip in the corner tells which obstacles there are and what was won, and on a try what the matter is. */
export class RidgeCard {
  private count = h('div', { className: 'lab text-muted' }); private title = h('h2', { className: 'mb-2' }); private text = h('p', { className: 'font-semibold' }); private needle = h('i', { className: 'needle mx-4 h-24 w-22' }); private dist = h('b', { className: 'tabular-nums' }); private clock = h('b', { className: 'ml-auto text-clock leading-tight tabular-nums' });
  private way = h('div', { className: 'my-4 flex items-center gap-9 text-2xl' }, this.needle, this.dist, this.clock); private aims = h('div', { className: 'grid gap-4 text-sm' }); private foot = h('div', { className: 'mt-5 text-sm text-muted' }, h('kbd', {}, 'K'), ' starts again, whole and at the board'); private list = h('div', { className: 'mt-5 grid gap-5' }); private rows: { needle: HTMLElement; far: HTMLElement; best: HTMLElement; dots: HTMLElement[] }[]; private aim: { dot: HTMLElement; t: HTMLElement }[]; private card: HTMLElement;
  constructor(root: HTMLElement) {
    const dot = () => h('i', { className: 'h-10 w-10 shrink-0 rounded-full border-2 border-ink' });
    this.rows = TRIALS.map(t => { const needle = h('i', { className: 'needle h-19 w-17' }), far = h('span', { className: 'ml-auto tabular-nums' }), best = h('small', { className: 'block text-sm' }), dots = [dot(), dot(), dot()]; this.list.append(h('div', { className: 'flex items-center gap-8' }, h('span', { className: 'flex gap-2' }, ...dots), h('span', { className: 'leading-small' }, h('b', {}, t.name), best), far, needle)); return { needle, far, best, dots }; });
    this.aim = [0, 1, 2].map(() => { const d = dot(), t = h('span', {}); this.aims.append(h('div', { className: 'flex items-center gap-8' }, d, t)); return { dot: d, t }; });
    this.card = h('div', { className: 'sheet top-14 left-14 w-276 px-13 pt-9 pb-11', hidden: true }, this.count, this.title, this.text, this.way, this.aims, this.foot, this.list); root.append(this.card);
  }
  hide() { this.card.hidden = true; }
  /** `x`, `z`: where the machine is, in the world's own numbers; `yaw`: how the camera looks. `up`: is the machine near the ridge? */
  update(run: RidgeRun, records: RidgeRecords, up: boolean, x: number, z: number, yaw: number): boolean {
    this.card.hidden = !up; if (!up) return false; const set = (e: HTMLElement, t: string) => { if (e.textContent !== t) e.textContent = t; }, paint = (d: HTMLElement, c: string) => { if (d.dataset.c !== c) { d.dataset.c = c; d.style.background = c; } }, { on } = run;
    const point = (o: HTMLElement, u: number, v: number) => { const [a, b] = fromRidge(u, v), dx = a - x, dz = b - z; o.style.transform = `rotate(${Math.atan2(dx * Math.sin(yaw) - dz * Math.cos(yaw), -dx * Math.cos(yaw) - dz * Math.sin(yaw))}rad)`; return Math.round(Math.hypot(dx, dz)); };
    for (const e of [this.way, this.aims, this.foot]) e.hidden = on === null; this.list.hidden = on !== null;
    if (on === null) {
      const won = TRIALS.filter(t => records[t.id]).length; set(this.count, won ? `${won} of ${TRIALS.length} done` : 'Off the road'); set(this.title, 'Cogbreaker Ridge'); set(this.text, 'Strong is not enough here. Drive up to a board to begin');
      TRIALS.forEach((t, i) => { const r = records[t.id], row = this.rows[i], m = medals(t, r); set(row.far, `${point(row.needle, t.start.u, t.start.v)}`); set(row.best, r ? r.time === undefined ? 'Done' : `Best ${clockText(r.time)}` : t.small); row.best.classList.toggle('font-semibold', !!r); [m.done, m.light, m.gentle].forEach((y, k) => paint(row.dots[k], y ? COLOURS[k] : 'transparent')); }); return true;
    }
    const t = TRIALS[on], r = records[t.id], m = medals(t, r); set(this.count, r?.time !== undefined ? `Best ${clockText(r.time)}, ${r.by}` : t.small); set(this.title, t.name); set(this.text, t.ask); const g = t.goal; set(this.dist, `${point(this.needle, (g.u0 + g.u1) / 2, (g.v0 + g.v1) / 2)} studs`); set(this.clock, clockText(run.time));
    const say = [m.done ? 'Done' : t.load ? 'Bring the stone into the ring' : 'Get to the flag', `${kilos(t.light)} or less${r?.kg !== undefined ? `. Best ${kilos(r.kg)}` : ''}`, `${t.gentle} hp or less, without rockets${r?.hp !== undefined ? `. Best ${Math.round(r.hp)} hp` : ''}`]; [m.done, m.light, m.gentle].forEach((y, k) => { paint(this.aim[k].dot, y ? COLOURS[k] : 'transparent'); set(this.aim[k].t, say[k]); }); return true;
  }
}
/** Done, light and gentle. */
export const COLOURS = ['#58b873', '#8fc7e8', '#ffc22e'];
