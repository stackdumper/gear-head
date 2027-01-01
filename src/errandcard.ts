import type { Errands } from './errands.ts';
import type { Sim } from './sim.ts';
import { h } from './ui.ts';
import { JOBS, PROPS } from './world.ts';

const NAMES: Record<string, string> = { crate: 'crate', ball: 'red ball', pin: 'skittle' };
export const nameOf = (prop: number) => { const p = PROPS[prop]; return p.job !== undefined ? JOBS[p.job].item : NAMES[p.kind] ?? 'thing'; };

/** The errand slip in the corner, and the line that says what C would do right now. */
export class ErrandCard {
  private title = h('h2', { className: 'mb-2' }); private count = h('div', { className: 'lab text-muted' }); private text = h('p', { className: 'font-semibold' }); private tip = h('small', { className: 'block text-sm' });
  private needle = h('i', { className: 'needle mx-4 h-24 w-22' }); private dist = h('b', { className: 'tabular-nums' }); private way = h('div', { className: 'my-4 flex items-center gap-9 text-2xl' }, this.needle, this.dist);
  private back: HTMLButtonElement; private skip: HTMLButtonElement; private keys: HTMLElement;
  private idea: () => { name: string; text: string } | null;
  private card: HTMLElement; private prompt = h('div', { className: 'sheet pointer-events-none bottom-128 left-1/2 -translate-x-1/2 bg-yellow px-16 py-7 text-xl font-bold whitespace-nowrap [&.calm]:bg-page', hidden: true });
  constructor(root: HTMLElement, on: { next(): void; back(): void; idea(): { name: string; text: string } | null }) {
    this.idea = on.idea;
    const button = (key: string, label: string, onclick: () => void) => h('button', { className: 'btn text-sm', onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); onclick(); } }, h('kbd', {}, key), ` ${label}`);
    this.skip = button('J', 'Next errand', on.next); this.back = button('B', 'Start again', on.back); this.back.title = 'Puts the cargo back where you found it';
    this.keys = h('div', { className: 'row mt-7 not-has-[.btn:not([hidden])]:hidden' }, this.back, this.skip);
    this.card = h('div', { className: 'sheet top-14 left-14 w-276 px-13 pt-9 pb-11', hidden: true }, this.count, this.title, this.text, this.way, this.tip, this.keys);
    root.append(this.card, this.prompt);
  }
  hide() { this.card.hidden = this.prompt.hidden = true; }

  update(sim: Sim, errands: Errands, at: [number, number], yaw: number) {
    const set = (e: HTMLElement, t: string) => { if (e.textContent !== t) e.textContent = t; };
    const goal = errands.goal(sim), { grip } = sim, reach = grip.holds.length ? [] : grip.reach(), can = grip.magnets.length > 0 || sim.works.jaws.length > 0;
    const idea = goal ? null : this.idea(); this.card.hidden = !goal && !idea; this.way.hidden = !goal;
    // With every errand done there is still something to build for.
    if (idea) { set(this.count, 'Something to try'); set(this.title, idea.name); set(this.text, idea.text); this.tip.hidden = this.back.hidden = this.skip.hidden = true; }
    if (goal) {
      const { job, stage } = goal, from = stage === 'collect' ? null : errands.where(sim, goal.index), dx = goal.at[0] - (from ? from[0] : at[0]), dz = goal.at[2] - (from ? from[2] : at[1]); // it is the cargo that has to get there, not the machine
      set(this.count, errands.done.size ? `Errands: ${errands.done.size} of ${JOBS.length} done` : `${JOBS.length} errands to run`); set(this.title, job.name);
      set(this.text, stage === 'collect' ? `Collect the ${job.item}` : stage === 'bring' ? `Bring it to ${job.where}` : job.stand ? 'Lower it gently, then let go' : 'This is the spot. Let go here');
      const far = Math.round(Math.hypot(dx, dz)); set(this.dist, far === 1 ? '1 stud' : `${far} studs`);
      // The camera sits at angle yaw round the machine and looks inwards.
      this.needle.style.transform = `rotate(${Math.atan2(dx * Math.sin(yaw) - dz * Math.cos(yaw), -dx * Math.cos(yaw) - dz * Math.sin(yaw))}rad)`;
      set(this.tip, !can ? 'This machine has no magnet. Add one from Wheels & motion' : stage === 'collect' ? job.tip : ''); this.tip.hidden = !this.tip.textContent;
      this.back.hidden = !goal.away; this.skip.hidden = stage !== 'collect' || errands.done.size >= JOBS.length - 1;
    }
    const line = grip.holds.length ? goal?.stage === 'letgo' && !goal.job.stand ? 'Let go here' : `Let go of the ${nameOf(grip.holds[0].prop)}` : reach.length && !(PROPS[reach[0].prop].job !== undefined && errands.done.has(JOBS[PROPS[reach[0].prop].job!].id)) ? `Pick up the ${nameOf(reach[0].prop)}` : '';
    this.prompt.hidden = !line; if (line && this.prompt.dataset.t !== line) { this.prompt.dataset.t = line; this.prompt.classList.toggle('calm', line.startsWith('Let go of')); this.prompt.replaceChildren(h('kbd', {}, 'C'), ` ${line}`); }
  }
}
