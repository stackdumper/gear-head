import type { Settings } from './switches.ts';
import type { Step } from './toughness.ts';
import { STEPS } from './toughness.ts';
import { h } from './ui.ts';

/** The choice of how much a machine takes: a button that always says what is chosen, and the three steps wherever they matter. */
export class ToughView {
  private s: Settings; private changed: (step: Step) => void; private fixed: HTMLElement[] = []; private card: HTMLElement; private from: HTMLElement | null = null;
  constructor(root: HTMLElement, s: Settings, changed: (step: Step) => void) {
    this.s = s; this.changed = changed; this.card = h('div', { className: 'sheet z-6 w-330 px-13 pt-9 pb-10', hidden: true, role: 'dialog', 'aria-label': 'When parts break' }, h('b', { className: 'mb-6 block text-lg' }, 'When do parts break?'), this.steps()); this.fixed.push(this.card.querySelector('.tough')!); root.append(this.card);
    addEventListener('pointerdown', e => { if (this.from && !this.card.contains(e.target as Node) && !this.from.contains(e.target as Node)) this.close(); }, true);
    addEventListener('keydown', e => { if (this.from && e.key === 'Escape') { e.stopImmediatePropagation(); this.close(); } }, true); addEventListener('resize', () => this.close());
  }
  /** The three steps side by side, with what the chosen one means. They stay in step with each other wherever they stand. */
  steps(keep = false): HTMLElement {
    const list = STEPS.map(([step, name, hint]) => h('button', { className: 'btn', title: hint, onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); this.set(step); } }, name)), hint = h('small', {}), e = h('div', { className: 'tough', role: 'group', 'aria-label': 'When parts break' }, h('div', { className: 'steps' }, ...list), hint);
    const look = () => STEPS.forEach(([step, , text], i) => { const on = step === this.s.tough; list[i].classList.toggle('on', on); list[i].setAttribute('aria-pressed', String(on)); if (on) hint.textContent = text; });
    e.addEventListener('look', look); look(); if (keep) this.fixed.push(e); return e;
  }
  /** A button that says what is chosen, and opens the three steps. */
  chip(): HTMLButtonElement {
    const now = h('b', {}), e: HTMLButtonElement = h('button', { className: 'btn tough toughchip', title: 'How much joints, gears and links take before they give way', 'aria-haspopup': 'dialog', onclick: () => { e.blur(); if (this.from === e) this.close(); else this.open(e); } }, 'Breaking: ', now);
    const look = () => { now.textContent = STEPS.find(s => s[0] === this.s.tough)![1]; }; e.addEventListener('look', look); look(); this.fixed.push(e); return e;
  }
  private open(from: HTMLElement) {
    this.from = from; this.card.hidden = false; const r = from.getBoundingClientRect(), w = this.card.offsetWidth, tall = this.card.offsetHeight;
    this.card.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 14))}px`; this.card.style.top = `${r.top > innerHeight / 2 ? r.top - tall - 8 : r.bottom + 8}px`;
  }
  close() { this.from = null; this.card.hidden = true; }
  private set(step: Step) { if (step === this.s.tough) return; this.s.choose(step); new Set([...document.querySelectorAll<HTMLElement>('.tough'), ...this.fixed]).forEach(e => e.dispatchEvent(new Event('look'))); this.changed(step); }
}
