import { Luck } from './inventkit.ts';
import { codeOf, inventing } from './invent.ts';
import { at, lie, sample } from './land.ts';
import type { Errand, KindName, Plan } from './robotplan.ts';
import { kindOf, planOf } from './robotplan.ts';

/**
 * Who of the inventor's machines lives where. A crew belongs together: one number gives all of them their colours and their taste, and each has a job. Who it
 * is is settled by the number of the land alone; what each looks like is only worked out when its round is laid, a little at a time.
 */
/** So many crews are the inventor's. The others are the old acquaintances from robotplan.ts. */
const OFTEN = 0.8;
/** How many go together at each level, and how likely each number is. */
const MANY = [[5, 3, 2], [5, 4, 2], [5, 4, 2], [5, 4, 2], [4, 4, 3, 1]];
/** The country round here, by its number in land.ts. */
export function countryAt(x: number, z: number): number { sample(x, z, 40, false); lie(); let best = 0; for (let k = 1; k < at.w.length; k++) if (at.w[k] > at.w[best]) best = k; return best; }
/** The codes of a crew: a leader that may be anything, then a gun, then somebody who goes close. */
export function crewCodes(seed: number, level: number, country: number): string[] { const luck = new Luck(seed), many = luck.weigh(MANY[level - 1].map((_, k) => k + 1), k => MANY[level - 1][k - 1]), family = luck.int(0, 0x3fffffff), own = luck.int(0, 0x3fffffff); return Array.from({ length: many }, (_, n) => codeOf({ seed: own + n * 7919, level, country, family, role: many > 1 ? n % 3 : 0 })); }
/** For the square of land with these dice: who lives there, or null if it is somebody from the old kinds. */
export function invited(luck: (salt: number) => number, x: number, z: number, level: number): string[] | null { return luck(40) < OFTEN ? crewCodes(Math.floor(luck(41) * 0x7fffffff) ^ Math.imul(Math.round(x), 0x9e3779b1) ^ Math.imul(Math.round(z), 0x85ebca6b), level, countryAt(x, z)) : null; }
/** Works them out. Who cannot be built stays away, and the others go alone. */
export function* gathering(c: { level: number; codes?: string[]; plans: Plan[]; errand: Errand; pace: number }, luck: (salt: number) => number): Generator<void, void> {
  if (!c.codes || c.plans.length) return; for (const [n, code] of c.codes.entries()) { try { yield* inventing(code); } catch { continue; } c.plans.push(planOf(code as KindName, c.level, 0, luck(42 + n))); }
  if (!c.plans.length) c.plans.push(planOf(c.level < 3 ? 'pip' : 'doorstop', c.level)); const all = c.plans.map(p => kindOf(p)); c.errand = all[0].errand; c.pace = Math.min(...all.map(k => k.pace));
}
