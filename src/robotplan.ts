import type { Part } from './build.ts';
import { Build, cells } from './build.ts';
import { landAt, waterLevel } from './land.ts';
import { clamp } from './math.ts';
import { dice } from './noises.ts';
import { HOLLOW, sideOf } from './park.ts';
import { apart, onto } from './round.ts';
import { offRange } from './rangeground.ts';
import type { Form } from './robotparts.ts';
import { FORMS } from './robotparts.ts';
import { softAt } from './soft.ts';
import { SIZE } from './world.ts';
import type { Act } from './inventtools.ts';
import type { Left } from './robottools.ts';

/** Who the robots are: the kinds, what each is like to meet, and how tough it is. What they are built of is in robotparts.ts, and where they go in robottrips.ts. */
export interface Plan {
  kind: KindName; /** what everybody calls its kind */ name: string; /** and what is written on its own plate */ nick: string; /** which of the looks of its kind, from 0 */ look: number; /** 1 near home, and up to 5 further out */ level: number;
}
/** So many looks has every kind. What is worked out for one look is kept, so there should not be many. */
export const LOOKS = 4;

/**
 * How one fights; robotwits.ts acts on it. All in studs, seconds and studs a second.
 * `tags` comes from the side, gives a knock and is off again. `charges` comes straight, as hard as it can, and cannot turn well while it does. `looms` walks up and stands over you.
 * `bursts` comes once, with a bang. `snipes` stands far off behind a hill, `duels` keeps its nose and its gun on you, `swoops` flies over you. `hauls` only wants to get on with its work. `follows` is curious.
 */
export interface Manner {
  does: 'tags' | 'charges' | 'looms' | 'bursts' | 'snipes' | 'duels' | 'swoops' | 'hauls' | 'follows'; /** from how far it notices a machine, and how far that has to be before it is forgotten */ sees: number; loses: number;
  /** how fast it goes at you */ pace: number; /** the distance it likes: nearer it makes room, further it comes closer */ room: [near: number, far: number];
  /** What it does when you come at it. `dodges` jumps aside, and is out of breath for a moment after. `braces` turns its strong nose to you and pushes back. `stands` does not know better. */ meets: 'dodges' | 'braces' | 'stands';
  /** Seconds between seeing it come and doing something, and until it can jump again. */ wakes: number; rests: number; /** stands high on its wheels, so it must not brake hard */ tall?: boolean; /** nor must this one, as its nose is close to the ground */ gentle?: boolean; /** leaves when it is badly hurt, to mend behind a hill, and comes back once */ hides?: boolean; /** never faster than this while it only travels: it knows what it carries */ careful?: number;
}

/** A level is a distance from home and how much it takes. `holds`: how firmly its parts hold, where the bench is 1. `wears`: Newton seconds of hits until nothing is left of it. `aims`: how far off its first shot is, in studs for every stud of distance. `calm`: seconds between two shots on top of loading. */
export interface Level { from: number; says: string; css: string; holds: number; wears: number; aims: number; calm: number }
export const LEVELS: Level[] = [
  { from: 0, says: 'easy', css: '#3fa66a', holds: 1.6, wears: 900, aims: 0.13, calm: 2.6 },
  { from: 850, says: 'lively', css: '#ffc22e', holds: 1.8, wears: 1200, aims: 0.11, calm: 2.2 },
  { from: 1500, says: 'tough', css: '#f08a3c', holds: 2.1, wears: 1700, aims: 0.085, calm: 1.8 },
  { from: 2300, says: 'very tough', css: '#d9483b', holds: 2.5, wears: 2500, aims: 0.065, calm: 1.3 },
  { from: 3200, says: 'for a very good machine', css: '#8c6bd1', holds: 3, wears: 3600, aims: 0.05, calm: 0.9 },
];
/** How tough robots are whose round begins this far from home, from 1. */
export const levelAt = (x: number, z: number) => { const d = apart(0, 0, x, z); let l = 1; while (l < LEVELS.length && d >= LEVELS[l].from) l++; return l; };
export const levelOf = (p: { level: number }) => LEVELS[clamp(p.level, 1, LEVELS.length) - 1];

/** What they are out for. `race`: fast, along roads. `haul`: from place to place, and it takes a while to load. `patrol`: roads and tracks. `wander`: across country, with many rests. */
export type Errand = 'race' | 'haul' | 'patrol' | 'wander';
export interface Kind {
  name: string; /** what it does, for the player */ says: string; /** what helps */ tip: string; levels: [from: number, to: number]; /** how many of them there are, against the others */ often: number; /** so many go together */ crew: [least: number, most: number];
  errand: Errand; /** studs a second on its way, on a road */ pace: number; manner: Manner;
  /** How much a knock from a machine costs it, as a part of all it has, for every 10 studs a second it is thrown by: on its nose, its side and its back. */ ram: [nose: number, side: number, back: number]; /** times what others of its level take from guns */ solid: number; /** What a hit from a gun counts for, by where the shooter stands: in front, at the side or behind. Otherwise it is the same from everywhere. */ thick?: [nose: number, side: number, back: number];
  /** its arms go round it, so it needs room on all sides */ whirls?: boolean; gun?: 'light' | 'cannon' | 'long'; flies?: boolean; /** three colours for each of its looks */ liveries: [string, string, string][]; /** it runs on tracks, and turns on the spot */ skids?: boolean;
  /** Only those of the inventor: what it works with besides its wheels and guns, and how it goes on when some of that is gone. */ acts?: Act[]; reads?: (left: Left) => Manner;
}
export const KINDS = {
  pip: {
    name: 'Pip', says: 'Small, curious and harmless. They follow you about', tip: 'They only want to look', levels: [1, 2], often: 3, crew: [2, 3], errand: 'wander', pace: 11, ram: [0.7, 0.8, 0.8], solid: 0.6,
    manner: { does: 'follows', sees: 75, loses: 140, pace: 20, room: [13, 20], meets: 'dodges', wakes: 0.35, rests: 2.5, tall: true }, liveries: [['#ffd23f', '#ff9f1c', '#ffffff'], ['#7bdff2', '#3aa7c4', '#ffffff'], ['#ff8fa3', '#e0526e', '#ffffff'], ['#b5e48c', '#6fb04a', '#ffffff']],
  },
  scamp: {
    name: 'Scamp', says: 'Racers. They tear along the roads, give you a knock in passing and are gone', tip: 'They jump aside, and then need a moment for breath. Hit them then', levels: [1, 3], often: 3, crew: [2, 3], errand: 'race', pace: 25, ram: [0.16, 0.2, 0.22], solid: 0.8,
    manner: { does: 'tags', sees: 90, loses: 160, pace: 44, room: [26, 60], meets: 'dodges', wakes: 0.25, rests: 2.6 }, liveries: [['#e63946', '#f8f4e8', '#2b2d42'], ['#00a6a6', '#ffd166', '#153b50'], ['#f4f1de', '#3d5a98', '#e07a5f'], ['#ff7b00', '#1d2a33', '#ffe066']],
  },
  doorstop: {
    name: 'Doorstop', says: 'A shark with a shovel for a nose. It gets under you and tips you over', tip: 'Never meet it head on. Get at its side, where it has no shovel', levels: [2, 4], often: 3, crew: [1, 2], errand: 'wander', pace: 17, ram: [0.03, 0.17, 0.23], solid: 1.2, thick: [0.6, 1.3, 1.5],
    manner: { does: 'charges', sees: 90, loses: 150, pace: 33, room: [34, 60], meets: 'braces', wakes: 0.25, rests: 2.5 }, liveries: [['#5c7c94', '#3f586b', '#e8eef2'], ['#8aa29e', '#54736e', '#e8eef2'], ['#4a5a8a', '#2f3b61', '#e8eef2'], ['#b08968', '#7f5539', '#e8eef2']],
  },
  stilts: {
    name: 'Stilts', says: 'Walks up on four long legs, with a weight that swings in between', tip: 'Drive right through between its legs, then come back and hit a leg from the side. Small rounds hardly bother it', levels: [2, 4], often: 2, crew: [1, 2], errand: 'wander', pace: 11, ram: [0.34, 0.52, 0.5], solid: 1.5,
    manner: { does: 'looms', sees: 95, loses: 150, pace: 15, room: [0, 30], meets: 'stands', wakes: 1, rests: 4, tall: true }, liveries: [['#f2e8cf', '#bc4749', '#386641'], ['#cdb4db', '#6d597a', '#ffc8dd'], ['#ffb703', '#023047', '#fb8500'], ['#94d2bd', '#005f73', '#ee9b00']],
  },
  wasp: {
    name: 'Wasp', says: 'It flies. It comes over you, stings, and is off again', tip: 'Nobody can ram it up there. Shoot it, or wait until it sits down to rest', levels: [2, 5], often: 2, crew: [1, 3], errand: 'patrol', pace: 17, ram: [0.4, 0.4, 0.4], solid: 0.35, gun: 'light', flies: true,
    manner: { does: 'swoops', sees: 110, loses: 180, pace: 24, room: [14, 50], meets: 'dodges', wakes: 0.2, rests: 2 }, liveries: [['#ffc800', '#3b4148', '#ffc800'], ['#ff6d00', '#3b4148', '#ff6d00'], ['#c6f135', '#3b4148', '#c6f135'], ['#ffffff', '#b5179e', '#ffffff']],
  },
  fizz: {
    name: 'Fizz', says: 'A bomb on wheels, and very pleased to see you', tip: 'Jump aside late: it cannot stop. Or shoot it while it is still far off', levels: [2, 5], often: 1, crew: [1, 2], errand: 'wander', pace: 14, ram: [0.5, 0.5, 0.5], solid: 0.5,
    manner: { does: 'bursts', sees: 95, loses: 150, pace: 32, room: [0, 30], meets: 'stands', wakes: 1, rests: 1, tall: true, careful: 7 }, liveries: [['#ff4d4d', '#c9ced3', '#ffe8a3'], ['#ffd000', '#c9ced3', '#ffe8a3'], ['#4cc9f0', '#c9ced3', '#ffe8a3'], ['#f72585', '#c9ced3', '#ffe8a3']],
  },
  whirligig: {
    name: 'Whirligig', says: 'A merry-go-round gone mad. Two weights fly round it on long arms', tip: 'The arms need time to get going. Hit it early, or shoot it from outside', levels: [3, 5], often: 2, crew: [1, 1], errand: 'wander', pace: 13, ram: [0.16, 0.18, 0.18], solid: 1, whirls: true,
    manner: { does: 'looms', sees: 85, loses: 140, pace: 19, room: [0, 30], meets: 'stands', wakes: 1, rests: 4, tall: true }, liveries: [['#ef476f', '#ffe9ef', '#ffd166'], ['#118ab2', '#e8f6fb', '#ffd166'], ['#06a77d', '#e6fbf4', '#ff9f1c'], ['#7b2cbf', '#f3e8fd', '#ffd166']],
  },
  bruiser: {
    name: 'Old Smoky', says: 'A steamroller. Once it is rolling, nothing stops it', tip: 'Its drum feels nothing. Step aside, let it rush past, and hit it from behind', levels: [2, 5], often: 2, crew: [1, 1], errand: 'patrol', pace: 13, ram: [0.01, 0.09, 0.23], solid: 1.8, thick: [0.5, 1, 1.8],
    manner: { does: 'charges', sees: 90, loses: 150, pace: 30, room: [40, 75], meets: 'braces', wakes: 0.5, rests: 4.5 }, liveries: [['#2d6a4f', '#c9a227', '#9b2226'], ['#9b2226', '#3b4148', '#e9d8a6'], ['#1d3557', '#a8763e', '#e63946'], ['#6c584c', '#adc178', '#dda15e']],
  },
  haulier: {
    name: 'Haulier', says: 'A lorry with a long trailer. It minds its own business until somebody does not', tip: 'Come from the front: the gun sits at the back. Its trailer swings when it is pushed from the side', levels: [1, 4], often: 3, crew: [1, 2], errand: 'haul', pace: 19, ram: [0.14, 0.15, 0.1], solid: 1.2, gun: 'light',
    manner: { does: 'hauls', sees: 70, loses: 170, pace: 31, room: [0, 400], meets: 'stands', wakes: 1, rests: 4 }, liveries: [['#3a86c8', '#8d6e4a', '#9fd3e8'], ['#e85d04', '#6b705c', '#bfe3ef'], ['#f4f1de', '#9c6644', '#9fd3e8'], ['#588157', '#a98467', '#bfe3ef']],
  },
  longshot: {
    name: 'Longshot', says: 'Eight wheels and a gun as long as itself. It shoots from behind far hills', tip: 'Use the land to get close. Near by its gun is no good, and it runs', levels: [3, 5], often: 2, crew: [1, 1], errand: 'patrol', pace: 16, ram: [0.12, 0.15, 0.15], solid: 1.1, gun: 'long',
    manner: { does: 'snipes', sees: 190, loses: 240, pace: 27, room: [70, 160], meets: 'dodges', wakes: 0.5, rests: 4, hides: true }, liveries: [['#a3b18a', '#588157', '#344e41'], ['#d4a373', '#a47148', '#6f4518'], ['#e5e5e5', '#8d99ae', '#2b2d42'], ['#84a59d', '#f28482', '#3d405b']],
  },
  oldiron: {
    name: 'Old Iron', says: 'A heavy tank. Every shell goes off with a bang', tip: 'Its nose is thick and always turned to you. Get round it faster than it turns, and hit its back', levels: [3, 5], often: 3, crew: [1, 2], errand: 'patrol', pace: 13, ram: [0.015, 0.09, 0.16], solid: 1.6, thick: [0.7, 1.2, 1.8], gun: 'cannon', skids: true,
    manner: { does: 'duels', sees: 130, loses: 190, pace: 19, room: [30, 75], meets: 'braces', wakes: 0.4, rests: 3, hides: true }, liveries: [['#6b7f3a', '#4a5729', '#d9c27a'], ['#c2a878', '#8a7350', '#5a4a32'], ['#7d8597', '#4a5160', '#d9483b'], ['#8d5b4c', '#5a3a31', '#e0c097']],
  },
  duke: {
    name: 'The Duke', says: 'A castle on tracks, with a crown and two guns', tip: 'Only for a very good tank. Keep moving, and get behind it', levels: [5, 5], often: 2, crew: [1, 1], errand: 'patrol', pace: 11, ram: [0.008, 0.05, 0.1], solid: 0.9, thick: [0.7, 1.3, 2], gun: 'cannon', skids: true,
    manner: { does: 'duels', sees: 150, loses: 200, pace: 18, room: [24, 70], meets: 'braces', wakes: 0.4, rests: 3 }, liveries: [['#5a189a', '#e0aaff', '#ffd60a'], ['#780000', '#fdf0d5', '#ffd60a'], ['#003049', '#a9d6e5', '#ffd60a'], ['#22333b', '#eae0d5', '#ffd60a']],
  },
} satisfies Record<string, Kind>;
export type KindName = keyof typeof KINDS;
export const KIND_NAMES = Object.keys(KINDS) as KindName[];
export const kindOf = (p: { kind: KindName }): Kind => KINDS[p.kind];

const NICKS = 'Biscuit Pickle Rusty Nugget Turnip Bramble Sprocket Dumpling Wobble Marmalade Crumpet Gizmo Thistle Boots Muffin Radish Clank Peanut Bobbin Scrap Tuppence Waffle Grommet Bucket Noodle Pepper Magpie Button Gravel Custard Tumble Parsnip Ratchet Sixpence Kettle Pudding'.split(' ');
/** A robot of this kind and look, whose plate `luck` picks. */
export const planOf = (kind: KindName, level: number, look = 0, luck = 0): Plan => ({ kind, name: KINDS[kind].name, nick: NICKS[Math.floor(luck * NICKS.length) % NICKS.length], look: ((look % LOOKS) + LOOKS) % LOOKS, level });
export const liveryOf = (p: Pick<Plan, 'kind' | 'look'>): [string, string, string] => kindOf(p).liveries[p.look];

export interface Made extends Form { parts: Part[] }
const forms = new Map<string, Made>(), making = new Map<string, { f: Form; b: Build }>();
/** Puts a few more parts of one look together, and says whether it is ready. A long list at once would take longer than a picture may. Looks are the same in every world. */
export function assemble(p: Pick<Plan, 'kind' | 'look'>, many: number): boolean {
  const k = `${p.kind}${p.look}`; if (forms.has(k)) return true; let m = making.get(k); if (!m) making.set(k, m = { f: FORMS[p.kind](s => dice(p.look * 7919 + p.kind.length * 131 + s * 17)()), b: new Build() }); const { f, b } = m;
  for (let n = 0; n < many && b.parts.length < f.parts.length; n++) { const q = f.parts[b.parts.length], why = b.blocked(q); if (why) throw new Error(`${p.kind}: ${q.id} at ${q.pos}: ${why}`); b.place([q]); }
  if (b.parts.length < f.parts.length) return false; forms.set(k, { ...f, parts: b.parts }); making.delete(k); return true;
}
/** Everything one look of a kind is made of. Every part that does not fit says why: nothing is left out quietly. */
export function formOf(p: Pick<Plan, 'kind' | 'look'>): Made {
  assemble(p, Infinity); return forms.get(`${p.kind}${p.look}`)!;
}
/** One more kind, thought up by the inventor (invent.ts): from now on it is like any other, under its code. There is only one look of it. */
export function enroll(code: string, kind: Kind, form: Made) { (KINDS as Record<string, Kind>)[code] = kind; for (let k = 0; k < LOOKS; k++) forms.set(`${code}${k}`, form); return code as KindName; }
/** And gone again, when nobody of it is about any more. */
export function dismiss(code: string) { delete (KINDS as Record<string, Kind>)[code]; for (let k = 0; k < LOOKS; k++) forms.delete(`${code}${k}`); wides.delete(code as KindName); }
export const partsOf = (p: Pick<Plan, 'kind' | 'look'>): Part[] => formOf(p).parts;

/** Its soft sides, where a knock costs it much more than on its nose: that is where it glows. None for those who are the same all round. */
export const softSides = ({ ram: [nose, side, back], flies }: Kind): ('side' | 'back')[] => { const most = Math.max(side, back); return flies || most < nose * 2.5 ? [] : (['side', 'back'] as const).filter((_, i) => [side, back][i] > most * 0.7); };

/** How much room it needs to each side, from its middle. */
const wides = new Map<KindName, number>();
export const wideOf = (kind: KindName): number => { let w = wides.get(kind); if (w === undefined) wides.set(kind, w = 0.5 + Math.max(...partsOf({ kind, look: 0 }).flatMap(p => cells(p).filter(c => c[1] < 5).map(c => (kindOf({ kind }).whirls ? Math.hypot(c[0], c[2]) : Math.abs(c[2])))))); return w; };

// ---- where they may go -------------------------------------------------------------------------------
/** How far this place is from everything that belongs to home: the meadow with the bench and all errands, the firing range, and Boggy Hollow. Zero inside. */
export function fromHome(x: number, z: number): number {
  x = onto(x); z = onto(z);
  const meadow = Math.hypot(Math.max(Math.abs(x) - SIZE / 2, 0), Math.max(Math.abs(z) - SIZE / 2, 0)), v = z * sideOf(), bog = Math.hypot(Math.max(HOLLOW.x - x, x - HOLLOW.x - HOLLOW.long, 0), Math.max(-v, v - HOLLOW.far, 0)); return Math.min(meadow, bog, offRange(x, z));
}
/** No robot comes nearer than this to any of it, whatever it is after. */
export const SHY = 60;
/** Can wheels stand here? Dry, firm and not too steep. */
export const firm = (x: number, z: number) => { const h = landAt(x, z); return h > waterLevel(x, z) + 1.5 && softAt(x, z) < 0.3 && Math.abs(landAt(x + 3, z) - landAt(x - 3, z)) < 2.4 && Math.abs(landAt(x, z + 3) - landAt(x, z - 3)) < 2.4; };
