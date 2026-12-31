import type { Step } from './toughness.ts';
import { stepFrom } from './toughness.ts';

/** Settings, remembered from one visit to the next. Those that are on or off stand in the readouts and in the help. */
export type Switch = [name: string, hint: string, on: () => boolean, set: (on: boolean) => void];
export class Settings {
  steer: boolean; level: boolean; colours: boolean; /** how much a machine takes before something breaks */ tough: Step;
  private keep: (key: string, value: unknown) => void; private apply: () => void;
  constructor(keep: (key: string, value: unknown) => void, load: (key: string, normal: unknown) => unknown, apply: () => void) { this.keep = keep; this.apply = apply; this.steer = !!load('steerhelp', true); this.level = !!load('flyhelp', true); this.colours = !!load('strain', false); this.tough = stepFrom(load('tough', null), load('breaks', true)); } // 'breaks' was a switch once
  get breaks() { return this.tough !== 'off'; }
  choose(step: Step) { this.tough = step; this.keep('tough', step); this.apply(); }
  set(what: 'steer' | 'level' | 'colours', on: boolean) { this[what] = on; this.keep({ steer: 'steerhelp', level: 'flyhelp', colours: 'strain' }[what], on); this.apply(); }
  list(): Switch[] {
    return [
      ['Steering help', 'At high speed the wheels turn only as far as the tyres can use. Off: they always turn all the way, and slide', () => this.steer, v => this.set('steer', v)],
      ['Flying help', 'Flaps level the machine and keep the nose from rising too far. Off: they only follow the keys, and balance is up to you', () => this.level, v => this.set('level', v)],
      ['Strain colours', 'Pale carries little, yellow a good deal, dark red is close to breaking (L)', () => this.colours, v => this.set('colours', v)],
    ];
  }
}
