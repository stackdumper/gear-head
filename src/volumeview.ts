import type { Sound } from './audio.ts';
import type { Volumes } from './mixer.ts';
import { h, hang, key, latch, slider } from './panel.ts';

const ROWS: [keyof Volumes, string, string][] = [['all', 'Everything', 'How loud the whole game is'], ['engines', 'Engines', 'Engines, turbos and exhausts'], ['effects', 'Effects', 'Tyres, wind, gears, knocks, and everything on the bench'], ['around', 'Surroundings', 'Wind, birds, crickets and water'], ['music', 'Music box', 'A few slow notes now and then']];
/** The volumes: a button next to the one that turns sound on and off, and a card with a slider for each. */
export class VolumeView {
  readonly button: HTMLButtonElement; private card: HTMLElement; private sound: Sound; private tried = 0;
  constructor(root: HTMLElement, sound: Sound) {
    this.sound = sound; this.button = key('Volume', 'Volume of engines, effects and surroundings', () => { if (this.card.hidden) this.open(); else this.close(); }, { bare: true, icon: 'levels' }); this.button.setAttribute('aria-label', 'Volume'); this.button.setAttribute('aria-haspopup', 'dialog');
    this.card = h('div', { className: 'plate panel z-6', hidden: true, role: 'dialog', 'aria-label': 'Volume' }, h('h2', {}, 'Volume'), ...ROWS.map(([n, name, hint]) => this.row(n, name, hint))); root.append(this.card);
    addEventListener('pointerdown', e => { if (!this.card.hidden && !this.card.contains(e.target as Node) && !this.button.contains(e.target as Node)) this.close(); }, true);
    addEventListener('keydown', e => { if (!this.card.hidden && e.key === 'Escape') { e.stopImmediatePropagation(); this.close(); } }, true); addEventListener('resize', () => this.close());
  }
  /** One knock when it is let go, to hear what was chosen. */
  private row(n: keyof Volumes, name: string, hint: string) {
    return slider(name, hint, 0, 100, 5, () => Math.round(this.sound.volumes[n] * 100), x => { this.sound.wake(); this.sound.volume(n, x / 100); }, x => `${x}%`, () => { const t = performance.now(); if ((n === 'effects' || n === 'all') && t - this.tried > 150) { this.tried = t; this.sound.place(['beam']); } });
  }
  private open() { this.card.hidden = false; latch(this.button, true); hang(this.card, this.button); }
  close() { this.card.hidden = true; latch(this.button, false); }
}
