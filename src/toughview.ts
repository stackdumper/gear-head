import type { Settings } from './switches.ts';
import type { Step } from './toughness.ts';
import { STEPS } from './toughness.ts';
import { h, hang, key, steps } from './panel.ts';

/** The choice of how much a machine takes: a button that always says what is chosen, and the three steps wherever they matter. */
export class ToughView {
  private s: Settings; private changed: (step: Step) => void; private fixed: HTMLElement[] = []; private card: HTMLElement; private from: HTMLElement | null = null;
  constructor(root: HTMLElement, s: Settings, changed: (step: Step) => void) {
    this.s = s; this.changed = changed; this.card = h('div', { className: 'plate panel z-6 w-330', hidden: true, role: 'dialog', 'aria-label': 'When parts break' }, h('h2', { className: 'mb-8' }, 'When do parts break?'), this.steps()); this.fixed.push(this.card.querySelector('.tough')!); root.append(this.card);
    addEventListener('pointerdown', e => { if (this.from && !this.card.contains(e.target as Node) && !this.from.contains(e.target as Node)) this.close(); }, true);
    addEventListener('keydown', e => { if (this.from && e.key === 'Escape') { e.stopImmediatePropagation(); this.close(); } }, true); addEventListener('resize', () => this.close());
  }
  /** The three steps side by side, with what the chosen one means. They stay in step with each other wherever they stand. */
  steps(keep = false): HTMLElement {
    const s = steps('When parts break', STEPS, () => this.s.tough, step => this.set(step)), hint = h('p', { className: 'says mt-6 text-label' }), e = h('div', { className: 'tough' }, s.e, hint);
    const look = () => { s.look(); hint.textContent = STEPS.find(x => x[0] === this.s.tough)![2]; };
    e.addEventListener('look', look); look(); if (keep) this.fixed.push(e); return e;
  }
  /** A button that says what is chosen, and opens the three steps. */
  chip(): HTMLButtonElement {
    const e: HTMLButtonElement = key('Breaking', 'How much joints, gears and links take before they give way', () => { if (this.from === e) this.close(); else this.open(e); }, { className: 'tough' }), now = h('b', { className: 'val' }); e.append(now); e.setAttribute('aria-haspopup', 'dialog');
    const look = () => { now.textContent = STEPS.find(s => s[0] === this.s.tough)![1]; }; e.addEventListener('look', look); look(); this.fixed.push(e); return e;
  }
  private open(from: HTMLElement) { this.from = from; this.card.hidden = false; hang(this.card, from); }
  close() { this.from = null; this.card.hidden = true; }
  private set(step: Step) { if (step === this.s.tough) return; this.s.choose(step); new Set([...document.querySelectorAll<HTMLElement>('.tough'), ...this.fixed]).forEach(e => e.dispatchEvent(new Event('look'))); this.changed(step); }
}
