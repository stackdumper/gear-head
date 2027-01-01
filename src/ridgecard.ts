import { clockText } from './course.ts';
import { TRIALS, fromRidge } from './ridge.ts';
import type { RidgeRecords, RidgeRun } from './ridgerun.ts';
import { medals } from './ridgerun.ts';
import { Slip, cap, dial, h, point as aim, say as set } from './panel.ts';

const kilos = (n: number) => `${Math.round(n).toLocaleString('en-US')} kg`;
/** On Cogbreaker Ridge the slip in the corner tells which obstacles there are and what was won, and on a try what the matter is. */
export class RidgeCard {
  private aims = h('div', { className: 'mt-6 grid gap-5 text-sm leading-tight' }); private foot = h('p', { className: 'mt-8 flex items-center gap-7 text-sm text-label' }, cap('K'), 'starts again, whole and at the board'); private list = h('div', { className: 'mt-6' }); private rows: { needle: HTMLElement; far: HTMLElement; best: HTMLElement; dots: HTMLElement[] }[]; private goals: { dot: HTMLElement; t: HTMLElement }[]; private slip: Slip;
  constructor(side: HTMLElement) {
    const dot = () => h('i', { className: 'size-9 shrink-0 rounded-full ring-1 ring-ink ring-inset' });
    this.rows = TRIALS.map(t => { const d = dial('small'), far = h('span', { className: 'val ml-auto' }), best = h('small', { className: 'block text-label' }), dots = [dot(), dot(), dot()]; this.list.append(h('div', { className: 'flex min-h-34 items-center gap-8 border-t border-hair/70 py-3' }, h('span', { className: 'flex gap-2' }, ...dots), h('span', { className: 'leading-tight' }, h('b', { className: 'text-sm' }, t.name), best), far, d.e)); return { needle: d.needle, far, best, dots }; });
    this.goals = [0, 1, 2].map(() => { const d = dot(), t = h('span', {}); this.aims.append(h('div', { className: 'flex items-center gap-8' }, d, t)); return { dot: d, t }; });
    this.slip = new Slip(this.aims, this.foot, this.list); side.append(this.slip.e);
  }
  hide() { this.slip.hidden = true; }
  /** `x`, `z`: where the machine is, in the world's own numbers; `yaw`: how the camera looks. `up`: is the machine near the ridge? */
  update(run: RidgeRun, records: RidgeRecords, up: boolean, x: number, z: number, yaw: number): boolean {
    this.slip.hidden = !up; if (!up) return false; const paint = (d: HTMLElement, c: string) => { if (d.dataset.c !== c) { d.dataset.c = c; d.style.background = c; } }, { on } = run;
    const point = (o: HTMLElement, u: number, v: number) => { const [a, b] = fromRidge(u, v), dx = a - x, dz = b - z; aim(o, dx, dz, yaw); return Math.round(Math.hypot(dx, dz)); };
    for (const e of [this.aims, this.foot]) e.hidden = on === null; this.list.hidden = on !== null;
    if (on === null) {
      const won = TRIALS.filter(t => records[t.id]).length; this.slip.tell(won ? `${won} of ${TRIALS.length} done` : 'Off the road', 'Cogbreaker Ridge', 'Strong is not enough here. Drive up to a board to begin', null);
      TRIALS.forEach((t, i) => { const r = records[t.id], row = this.rows[i], m = medals(t, r); set(row.far, `${point(row.needle, t.start.u, t.start.v)}`); set(row.best, r ? r.time === undefined ? 'Done' : `Best ${clockText(r.time)}` : t.small); [m.done, m.light, m.gentle].forEach((y, k) => paint(row.dots[k], y ? COLOURS[k] : 'transparent')); }); return true;
    }
    const t = TRIALS[on], r = records[t.id], m = medals(t, r); const g = t.goal; this.slip.tell(r?.time !== undefined ? `Best ${clockText(r.time)}, ${r.by}` : t.small, t.name, t.ask, `${point(this.slip.needle, (g.u0 + g.u1) / 2, (g.v0 + g.v1) / 2)} studs`, clockText(run.time));
    const say = [m.done ? 'Done' : t.load ? 'Bring the stone into the ring' : 'Get to the flag', `${kilos(t.light)} or less${r?.kg !== undefined ? `. Best ${kilos(r.kg)}` : ''}`, `${t.gentle} hp or less, without rockets${r?.hp !== undefined ? `. Best ${Math.round(r.hp)} hp` : ''}`]; [m.done, m.light, m.gentle].forEach((y, k) => { paint(this.goals[k].dot, y ? COLOURS[k] : 'transparent'); set(this.goals[k].t, say[k]); }); return true;
  }
}
/** Done, light and gentle. */
export const COLOURS = ['#58b873', '#8fc7e8', '#ffc22e'];
