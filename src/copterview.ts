import type { Part } from './build.ts';
import type { Hint } from './controls.ts';
import { KEY_NAMES } from './controls.ts';
import type { Machine } from './drivetrain.ts';
import { clamp } from './math.ts';
import { airAt } from './thinair.ts';
import type { PadState } from './pad.ts';
import { copterFacts, isPilot } from './rotors.ts';
import type { Input, Sim } from './sim.ts';
import { weight } from './units.ts';
import { fact, facts, h, key, meter, say } from './panel.ts';

/** All that is seen of the Flight controller on screen: what it says on the bench, its keys, and the row below the sky while it flies. */
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** What changes when the blades are set, in words. */
export const bladesSay = (mirrors: number, trims: number) => [trims ? `${many(trims, 'propeller')} set for hovering` : '', mirrors ? `${trims ? mirrors : many(mirrors, 'propeller')} mirrored so that their twist cancels out` : ''].filter(Boolean).join(', ');

/** What a Flight controller has found on this machine, and how it will fly. Null for other parts. */
export function copterCard(m: Machine, p: Part | null, set: () => void): HTMLElement | null {
  if (!p || !isPilot(p)) return null; const f = copterFacts(m)!, n = f.lift.lifters.length, fans = f.lift.lifters.reduce((s, l) => s + l.rotors.filter(r => r.lifts).length, 0), rows: HTMLElement[] = []; if (m.parts.find(isPilot) !== p) return facts('Another Flight controller flies this machine already. This one does no harm.');
  if (n) rows.push(fact('Lifts at most', weight(f.carries)), fact('Weighs', weight(f.mass)), fact('Found', `${many(n, 'motor')}, ${many(fans, 'propeller')}`)); if (n > 2 && !f.bad) rows.push(fact('Turns its nose', f.turns < 0.02 ? 'not by itself' : f.turns < 0.1 ? 'very slowly' : f.turns < 0.3 ? 'slowly' : 'quickly'));
  const todo = f.blades.size ? bladesSay(f.mirrors, f.trims) : '', says = [f.says, n && f.lift.others.length ? f.lift.others[0].why : '', todo ? p.tune !== 1 ? `When you press Space it gets better blades: ${todo}` : `Better blades: ${todo}` : ''].filter(Boolean).map(s => `${s}.`).join(' ');
  const e = facts(says, ...rows); if (todo) e.append(h('div', { className: 'row mt-8' }, key('Set the blades now', '', set))); return e;
}

/** The keys that fly it, among those of everything else. `first` is when the list has just been made from the channels of the engines. */
export function copterHints(sim: Sim, hints: Hint[], first = false): Hint[] {
  const { copter } = sim; if (!copter.any) return hints; const ours = new Set(copter.lifters.flatMap(l => l.engines.map(e => e.rated.part))), rest = new Set(sim.engines.filter(e => !ours.has(e.part)).map(e => e.part.channel)), lift = KEY_NAMES[copter.part!.channel].replace(' /', '');
  let out = hints.map((x): Hint => [...x]); if (first) for (const [key, ch] of [['W S', 'drive'], ['R F', 'a'], ['T G', 'b'], ['Y H', 'c']] as const) if (!rest.has(ch) && !(ch === 'a' && sim.flaps.length)) out = out.filter(x => x[0] !== key);
  const put = (key: string, what: string) => { const old = out.find(x => x[0] === key); if (!old) out.push([key, what]); else if (!old[1].includes(what)) old[1] = `${old[1]}, ${what}`; };
  if (first) { const was = out; out = []; put(lift, 'up, down'); put('W S', 'forwards, back'); put('A D', 'turn'); for (const x of was) { const old = out.find(o => o[0] === x[0]); if (old) old[1] = x[1].includes(old[1]) ? x[1] : x[1] === 'steer' ? old[1] : `${x[1]}, ${old[1]}`; else out.push(x); } }
  const gears = !!sim.shifter.shown()?.names.length, qe = out.find(x => x[0] === 'Q E'); if (sideways(sim)) { if (qe) qe[1] = 'sideways'; else out.splice(3, 0, ['Q E', 'sideways']); } else if (!gears && !qe) out.splice(3, 0, ['Q E', 'sideways']); return out;
}
/** Q and E fly it sideways now, and do not shift gears. */
export const sideways = (sim: Sim) => sim.copter.any && (sim.copter.flying || !sim.copter.rolls);
/** Q and E, and a game controller: in the air the left stick leans it and the triggers take it up and down. */
export function flyKeys(sim: Sim, i: Input, right: number, pad: PadState | null) {
  if (!sideways(sim)) return; i.side = right; if (!pad) return; const up = sim.copter.part!.channel as 'a' | 'b' | 'c';
  i.drive = clamp(i.drive - pad.drive - pad.lift, -1, 1); i[up] = clamp(i[up] + pad.drive, -1, 1); i.side = clamp(i.side + pad.b, -1, 1); i.b = clamp(i.b - pad.b, -1, 1);
}

/** Why it does not fly as it should, in a few words, or nothing. */
export function copterTrouble(sim: Sim): string {
  const c = sim.copter; if (!c.part || !c.any) return ''; const lever = c.style === 'hold' ? KEY_NAMES[c.part.channel].slice(0, 1) : 'W';
  return c.stuck > 1.2 && c.able < c.weight * 1.03 ? `too heavy: lifts ${weight(c.able)}, weighs ${weight(c.weight)}` : c.over ? c.back ? `on its back: hold ${lever} to turn over` : 'lying down: Backspace sets it upright' : c.flying && c.able < c.weight ? airAt(sim.pose(sim.m!.main).p[1]) < 0.9 ? 'the air is too thin to go higher' : 'not enough lift to stay up' : c.flying && c.spins ? 'its propellers twist it round' : '';
}
/** While flying: how high it is, and how hard its motors have to work. */
export class CopterHud {
  private high = h('b', { className: 'min-w-44' }); private m = meter(); private word = h('span', { className: 'text-label' }); private bad = h('b', { className: 'bad' }); private said = ''; private box: HTMLElement; private shown = -1;
  constructor(stack: HTMLElement) { this.box = h('div', { className: 'screen readings', hidden: true, title: 'How much of their lift the propellers need to stay up' }, this.high, h('span', {}, this.word, this.m.e), this.bad); stack.prepend(this.box); }
  hide() { this.box.hidden = true; this.said = ''; this.shown = -1; }
  /** True when keys mean something else from now on. */
  update(sim: Sim): boolean {
    const c = sim.copter; if (!c.part || !c.any) { this.box.hidden = true; return false; }
    const lever = c.style === 'hold' ? KEY_NAMES[c.part.channel].slice(0, 1) : 'W', needs = clamp(c.weight / Math.max(c.able, 1e-6), 0, 1), up = Math.max(0, Math.round(c.clear)), wrong = copterTrouble(sim), high = c.flying ? up > 55 && sim.pose(sim.m!.main).p[1] > 300 ? 'Flying' : `${up} up` : 'Ready', part = Math.round(needs * 20) * 5;
    const said = `${high}|${c.flying}|${lever}|${part}|${wrong}`; if (said !== this.said) { this.said = said; say(this.high, high); say(this.word, c.flying ? 'motors' : `${lever} takes off`); this.m.bar.style.width = `${part}%`; this.m.e.hidden = !c.flying; say(this.bad, wrong); this.bad.hidden = !wrong; } this.box.hidden = false;
    const mode = c.flying ? 1 : 0, changed = this.shown >= 0 && mode !== this.shown; this.shown = mode; return changed && c.rolls;
  }
}
