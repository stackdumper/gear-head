import type { Errands } from './errands.ts';
import type { Sim } from './sim.ts';
import { Slip, cap, h, key, point, say as set } from './panel.ts';
import { JOBS, PROPS } from './world.ts';

const NAMES: Record<string, string> = { crate: 'crate', ball: 'red ball', pin: 'skittle' };
export const nameOf = (prop: number) => { const p = PROPS[prop]; return p.job !== undefined ? JOBS[p.job].item : NAMES[p.kind] ?? 'thing'; };

/** The errand slip in the corner, and the line that says what C would do right now. */
export class ErrandCard {
  private tip = h('p', { className: 'says mt-5 text-label' }); private back: HTMLButtonElement; private skip: HTMLButtonElement; private slip: Slip; private idea: () => { name: string; text: string } | null; private prompt = h('div', { className: 'prompt', hidden: true });
  /** `side`: where slips stand; `stack`: over the speed. */
  constructor(side: HTMLElement, stack: HTMLElement, on: { next(): void; back(): void; idea(): { name: string; text: string } | null }) {
    this.idea = on.idea; this.skip = key('Next errand', '', on.next, { cap: 'J' }); this.back = key('Start again', 'Puts the cargo back where you found it', on.back, { cap: 'B' });
    this.slip = new Slip(this.tip, h('div', { className: 'row mt-8 not-has-[.btn:not([hidden])]:hidden' }, this.back, this.skip)); side.append(this.slip.e); stack.prepend(this.prompt);
  }
  hide() { this.slip.hidden = this.prompt.hidden = true; }

  update(sim: Sim, errands: Errands, at: [number, number], yaw: number) {
    const goal = errands.goal(sim), { grip } = sim, reach = grip.holds.length ? [] : grip.reach(), can = grip.magnets.length > 0 || sim.works.jaws.length > 0;
    const idea = goal ? null : this.idea(); this.slip.hidden = !goal && !idea;
    // With every errand done there is still something to build for.
    if (idea) { this.slip.tell('Something to try', idea.name, idea.text, null); this.tip.hidden = this.back.hidden = this.skip.hidden = true; }
    if (goal) {
      const { job, stage } = goal, from = stage === 'collect' ? null : errands.where(sim, goal.index), dx = goal.at[0] - (from ? from[0] : at[0]), dz = goal.at[2] - (from ? from[2] : at[1]); // it is the cargo that has to get there, not the machine
      const far = Math.round(Math.hypot(dx, dz)); this.slip.tell(errands.done.size ? `Errands: ${errands.done.size} of ${JOBS.length} done` : `${JOBS.length} errands to run`, job.name,
        stage === 'collect' ? `Collect the ${job.item}` : stage === 'bring' ? `Bring it to ${job.where}` : job.stand ? 'Lower it gently, then let go' : 'This is the spot. Let go here', far === 1 ? '1 stud' : `${far} studs`);
      point(this.slip.needle, dx, dz, yaw);
      set(this.tip, !can ? 'This machine has no magnet. Add one from Wheels & motion' : stage === 'collect' ? job.tip : ''); this.tip.hidden = !this.tip.textContent;
      this.back.hidden = !goal.away; this.skip.hidden = stage !== 'collect' || errands.done.size >= JOBS.length - 1;
    }
    const line = grip.holds.length ? goal?.stage === 'letgo' && !goal.job.stand ? 'Let go here' : `Let go of the ${nameOf(grip.holds[0].prop)}` : reach.length && !(PROPS[reach[0].prop].job !== undefined && errands.done.has(JOBS[PROPS[reach[0].prop].job!].id)) ? `Pick up the ${nameOf(reach[0].prop)}` : '';
    this.prompt.hidden = !line; if (line && this.prompt.dataset.t !== line) { this.prompt.dataset.t = line; this.prompt.classList.toggle('calm', line.startsWith('Let go of')); this.prompt.replaceChildren(cap('C'), line); }
  }
}
