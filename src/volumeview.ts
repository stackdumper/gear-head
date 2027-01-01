import type { Sound } from './audio.ts';
import type { Volumes } from './mixer.ts';
import { h } from './ui.ts';

const ROWS: [keyof Volumes, string, string][] = [['all', 'Everything', 'How loud the whole game is'], ['engines', 'Engines', 'Engines, turbos and exhausts'], ['effects', 'Effects', 'Tyres, wind, gears, knocks, and everything on the bench'], ['around', 'Surroundings', 'Wind, birds, crickets and water'], ['music', 'Music box', 'A few slow notes now and then']];
/** The volumes: a button next to the one that turns sound on and off, and a card with a slider for each. */
export class VolumeView {
  readonly button: HTMLButtonElement; private card: HTMLElement; private sound: Sound; private tried = 0;
  constructor(root: HTMLElement, sound: Sound) {
    this.sound = sound; this.button = h('button', { className: 'btn', title: 'Volume of engines, effects and surroundings', 'aria-label': 'Volume', 'aria-haspopup': 'dialog', onclick: () => { this.button.blur(); if (this.card.hidden) this.open(); else this.close(); } }, '♪');
    this.card = h('div', { className: 'sheet z-6 w-280 px-13 pt-9 pb-12', hidden: true, role: 'dialog', 'aria-label': 'Volume' }, h('b', { className: 'mb-6 block text-lg' }, 'Volume'), ...ROWS.map(([n, name, hint]) => this.row(n, name, hint))); root.append(this.card);
    addEventListener('pointerdown', e => { if (!this.card.hidden && !this.card.contains(e.target as Node) && !this.button.contains(e.target as Node)) this.close(); }, true);
    addEventListener('keydown', e => { if (!this.card.hidden && e.key === 'Escape') { e.stopImmediatePropagation(); this.close(); } }, true); addEventListener('resize', () => this.close());
  }
  private row(n: keyof Volumes, name: string, hint: string) {
    const now = h('span', { className: 'w-38 text-right tabular-nums' }), say = () => { now.textContent = `${Math.round(this.sound.volumes[n] * 100)}%`; }, slider = h('input', { type: 'range', min: '0', max: '100', step: '5', value: String(Math.round(this.sound.volumes[n] * 100)), className: 'min-w-0 flex-1 cursor-pointer accent-ink', 'aria-label': name });
    slider.addEventListener('input', () => { this.sound.wake(); this.sound.volume(n, Number(slider.value) / 100); say(); });
    slider.addEventListener('change', () => { const t = performance.now(); if ((n === 'effects' || n === 'all') && t - this.tried > 150) { this.tried = t; this.sound.place(['beam']); } slider.blur(); }); say(); // one knock, to hear what was chosen; and the keys belong to the game again
    return h('label', { className: 'mt-6 block', title: hint }, h('span', { className: 'font-semibold' }, name), h('span', { className: 'flex items-center gap-9' }, slider, now));
  }
  private open() { this.card.hidden = false; const r = this.button.getBoundingClientRect(), w = this.card.offsetWidth; this.card.style.top = `${r.bottom + 8}px`; this.card.style.left = `${Math.max(8, Math.min(r.right - w, innerWidth - w - 14))}px`; }
  close() { this.card.hidden = true; }
}
