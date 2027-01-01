import type { KindName } from './robotplan.ts';
import { KINDS, KIND_NAMES, LEVELS } from './robotplan.ts';
import type { Company } from './robots.ts';
import { companyFrom } from './robots.ts';

/** A number plate that was won: which kind, whose, and how tough it was. */
export interface Plate { k: string; n: string; l: number }
/** What is kept of robots from one visit to the next. `kinds`: how many of each were beaten, also of those that are no longer about. `flags`: white flags from the time when robots had homes. */
export interface Saved { company: Company; count: number; kinds: Record<string, number>; flags: number; plates: Plate[] }
/** Under this name all those are counted that the inventor made: no two are alike, so there is no kind to count. */
export const OTHERS = 'invented';
/** So many plates are kept, the newest ones. */
export const PLATES = 400;

const number = (v: unknown) => (typeof v === 'number' && v > 0 && v < Infinity ? Math.floor(v) : 0);
/** Reads it back, whatever an older version, or somebody with an editor, has left there. */
export function savedFrom(load: (k: string, normal: unknown) => unknown): Saved {
  const kinds = load('robotkinds', {}), plates = load('robotplates', []), homes = load('robothomes', []);
  return {
    company: companyFrom(load('robots', 'off')), count: number(load('robotsbeaten', 0)), flags: Array.isArray(homes) ? homes.length : 0,
    kinds: kinds && typeof kinds === 'object' && !Array.isArray(kinds) ? Object.fromEntries(Object.entries(kinds).map(([k, n]) => [k, number(n)]).filter(([, n]) => n)) : {},
    plates: Array.isArray(plates) ? plates.filter((p): p is Plate => !!p && typeof p.k === 'string' && typeof p.n === 'string' && typeof p.l === 'number').slice(-PLATES) : [],
  };
}
/** All kinds there are, for the page with everything that was found: how many were beaten and whose plates you have, or where to look. What older versions had is not lost. */
export function albumOf(s: Saved): { t: string; done: boolean; hint: string }[] {
  const old = Object.entries(s.kinds).filter(([k]) => !(k in KINDS) && k !== OTHERS).reduce((sum, [, n]) => sum + n, 0), list = KIND_NAMES.map((k: KindName) => {
    const { name, says, levels: [a] } = KINDS[k], n = s.kinds[k] ?? 0, { from } = LEVELS[a - 1], mine = k === 'pip' ? [] : [...new Set(s.plates.filter(p => p.k === k).map(p => p.n))].slice(-4);
    return { t: !n ? name : k === 'pip' ? `${name}: a friend` : `${name}: ${n}${mine.length ? ` (${mine.join(', ')})` : ''}`, done: n > 0, hint: `${says}. ${from ? `Seen from ${from.toLocaleString('en')} studs out` : 'Seen not far from home'}` };
  });
  return [...list, ...(s.kinds[OTHERS] ? [{ t: `Others, no two alike: ${s.kinds[OTHERS]}`, done: true, hint: '' }] : []), ...(old ? [{ t: `Older kinds, no longer about: ${old}`, done: true, hint: '' }] : []), ...(s.flags ? [{ t: `White flags, from when robots stayed at home: ${s.flags}`, done: true, hint: '' }] : [])];
}
