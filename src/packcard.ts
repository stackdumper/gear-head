import { budget, drawsOn, givesPower, hp, packsFor } from './battery.ts';
import type { Part } from './build.ts';
import type { Machine } from './drivetrain.ts';
import type { Rated } from './power.ts';
import { strongest } from './power.ts';
import { fact as line, h, meter } from './panel.ts';

const some = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
/** Power wanted against power there is, beside a motor that needs packs or beside a pack. Null for anything else. */
export function packCard(m: Machine, p: Part): HTMLElement | null {
  if (!drawsOn(p) && !givesPower(p)) return null; const engines: Rated[] = m.parts.filter(drawsOn).map(part => ({ part, road: part.tune !== 1 }));
  const b = budget(m, engines, p) ?? { wants: 0, gives: givesPower(p), motors: 0, packs: 1 }, part = b.wants ? Math.min(1, b.gives / b.wants) : 1, full = part > 0.98, more = packsFor(b.wants) - b.packs;
  const says = !b.motors ? 'No motor uses it yet. It feeds the Hub motor, the Fast E-motor and the Twin-rotor E-motor. The other electric motors have a small battery of their own.'
    : !b.packs ? `No power yet, so ${b.motors > 1 ? 'they do' : 'it does'} nothing. Put ${packsFor(b.wants) > 1 ? `up to ${packsFor(b.wants)} Battery packs` : 'a Battery pack'} anywhere on the machine.`
    : full ? `Enough for ${b.motors > 1 ? 'all of them' : 'everything it can do'}. More packs would only be weight.`
    : `Flat out ${b.motors > 1 ? 'each of them gets' : 'it gets'} ${Math.round(part * 100)} % of the power it could use. It still pulls away at full strength, but has less at speed. ${some(more, 'more pack')} would give it all, and weigh more.`;
  return h('div', { className: 'facts' }, ...(givesPower(p) ? [line('This pack gives', hp(givesPower(p)))] : [line('This motor wants up to', hp(strongest({ part: p, road: p.tune !== 1 })))]),
    ...(b.motors ? [line(some(b.packs, 'pack'), hp(b.gives)), line(`${some(b.motors, 'motor')} could use`, hp(b.wants)), meter(part, 'mt-6').e] : []),
    h('p', { className: `says ${b.motors && !b.packs ? 'font-semibold text-alarm' : ''}` }, says));
}
