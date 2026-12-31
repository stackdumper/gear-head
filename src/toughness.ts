import type { Strain } from './strain.ts';

/** How much the machine takes before something gives way: the player's choice, in three steps. */
export type Step = 'off' | 'sturdy' | 'realistic';
export interface Tough { /** times the limits in `LIMIT` */ strength: number; /** times what a gearbox takes. The boxes differ by less than what Sturdy adds elsewhere, or the choice would not matter there */ boxes: number; /** how much a knock counts for, against a load that stays */ knock: number; /** the same in a full crash */ crash: number }
export const TOUGH: Record<Exclude<Step, 'off'>, Tough> = { sturdy: { strength: 2.5, boxes: 1.5, knock: 0.7, crash: 9 }, realistic: { strength: 1, boxes: 1, knock: 1.3, crash: 3.5 } };
export const STEPS: [step: Step, name: string, hint: string][] = [
  ['off', 'Off', 'Nothing lets go'],
  ['sturdy', 'Sturdy', 'Only real mistakes and hard crashes'],
  ['realistic', 'Realistic', 'Good building counts: brace long arms, land softly'],
];
/** Speed, in studs a second, that the whole machine loses within a tenth of a second: from the first a blow is more than a knock, at the second it is a full crash. A drop of eight studs is 18. */
const SOFTEST = 24, FULL = 38;
/** What a blow counts for when it changed the speed of the whole machine by this much. */
export const blow = (t: Tough, change: number) => t.knock + (t.crash - t.knock) * Math.min(1, Math.max(0, (change - SOFTEST) / (FULL - SOFTEST)));
/** What was chosen, also by somebody who only knew the old switch. */
export const stepFrom = (kept: unknown, old: unknown): Step => STEPS.find(s => s[0] === kept)?.[0] ?? (old === false ? 'off' : 'sturdy');
/** With breaking off the colours are measured against Sturdy. */
export function toughen(s: Strain, step: Step) { s.breaks = step !== 'off'; s.how = TOUGH[step === 'off' ? 'sturdy' : step]; }
