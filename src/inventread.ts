import type { Part } from './build.ts';
import { cells, defOf } from './build.ts';
import { chargeOf, explosive } from './guns.ts';
import type { BodyName } from './inventbodies.ts';
import type { Luck } from './inventkit.ts';
import type { Ride } from './inventmoves.ts';
import type { Act, Fitted, ToolId } from './inventtools.ts';
import { clamp } from './math.ts';
import type { Errand, Kind, Manner } from './robotplan.ts';
import type { Left } from './robottools.ts';

/**
 * Looks at a finished machine and says what it is like to meet. Nothing in here is chosen: how it fights, what a knock costs it on which side, what is
 * written about it and what helps against it all come from what it is built of.
 */
export interface Facts {
  mass: number; /** studs a second it gets to, and how fast it gets there */ pace: number; pull: number; /** studs between its first and last axle */ base: number; turns: Ride['turns']; /** how sideways it can be pushed before it goes over; see inventbalance.ts */ side: number; tall: boolean; /** its nose is low and would dig in if it braked hard */ dips: boolean; high: number;
  /** how much of its nose, its sides and its back is covered by something firm, from 0 to 1 */ nose: number; flank: number; back: number; /** batteries that somebody can shoot at, and from where */ open: 'back' | 'top' | 'side' | null;
  tools: ToolId[]; acts: Act[]; guns: { id: string; long: number; far: boolean; high: number; turns: boolean }[]; level: number;
}
const FIRM = (p: Part) => !!defOf(p).shape && !['booster', 'tank'].includes(p.id) || ['beam', 'ballast', 'wheelL', 'wheelM', 'piston'].includes(p.id);
export function facts(m: { parts: Part[]; ride: Ride; tools: Fitted[]; mass: number; high: number; side: number; tall: boolean; dips: boolean; level: number }): Facts {
  const { parts, ride } = m, at = new Map<string, Part>(); let x0 = 99, x1 = -99, z1 = 0, y1 = 0; for (const p of parts) if (defOf(p).layer !== 'link') for (const c of cells(p)) { at.set(c.join(), p); x0 = Math.min(x0, c[0]); x1 = Math.max(x1, c[0]); z1 = Math.max(z1, c[2]); y1 = Math.max(y1, c[1]); }
  const first = (x: number, y: number, z: number, d: [number, number, number]) => { for (let n = 0; n < 50; n++) { const p = at.get(`${x + d[0] * n},${y + d[1] * n},${z + d[2] * n}`); if (p) return p; } return null; }, cover = (l: (Part | null)[]) => l.filter(p => p && FIRM(p)).length / (l.length || 1), rows = [1, 2, 3], across = [-3, -2, -1, 0, 1, 2, 3], wb = ride.wheels.map(w => w.x), a = Math.min(...wb, 0), c = Math.max(...wb, 0), mid: number[] = []; for (let x = Math.ceil(a); x <= c; x++) mid.push(x);
  const batteries = parts.filter(p => p.id === 'battery'), bare = (d: [number, number, number]) => batteries.some(b => cells(b).every(q => { for (let n = 1; n < 30; n++) { const p = at.get(`${q[0] + d[0] * n},${q[1] + d[1] * n},${q[2] + d[2] * n}`); if (p && p !== b) return false; } return true; }));
  return { mass: m.mass, pace: Math.min(44, ride.pace), pull: ride.force / m.mass, base: c - a, turns: ride.turns, side: m.side, tall: m.tall, dips: m.dips, high: m.high, nose: cover(rows.flatMap(y => across.map(z => first(x1, y, z, [-1, 0, 0])))), back: cover(rows.flatMap(y => across.map(z => first(x0, y, z, [1, 0, 0])))), flank: cover(rows.flatMap(y => mid.map(x => first(x, y, z1, [0, 0, -1])))), open: bare([-1, 0, 0]) ? 'back' : bare([0, 1, 0]) ? 'top' : bare([0, 0, 1]) ? 'side' : null,
    tools: m.tools.map(t => t.id), acts: m.tools.flatMap(t => t.acts), level: m.level, guns: m.tools.flatMap(t => t.parts.filter(p => ['machinegun', 'autocannon', 'breech'].includes(p.id)).map(p => ({ id: p.id, long: Math.max(0, ...t.parts.filter(q => /barrel/.test(q.id)).map(q => q.n)), far: p.id === 'breech' && !explosive(p) && chargeOf(p) > 0, high: p.pos[1], turns: t.id !== 'sting' }))) };
}

const RAMS: ToolId[] = ['plough', 'spikes', 'lance'];
const has = (f: Facts, ...t: ToolId[]) => f.tools.some(k => t.includes(k)), firmNose = (f: Facts) => has(f, 'plough', 'spikes') || f.nose > 0.75;
/** How it goes about things, with what is left of it. */
export function mannerOf(f: Facts, left: Left = { deeds: new Set(f.acts.map(a => a.does)), guns: f.guns.length }): Manner {
  const { deeds } = left, guns = left.guns ? f.guns : [], big = guns.find(g => g.id === 'breech'), light = guns.length > 0 && !big, quick = f.turns !== 'flies' && f.pull > 6 && f.base < 11 && f.mass < 85, melee = deeds.has('spins') || deeds.has('strikes') || deeds.has('lifts'), l = f.level, pace = f.turns === 'flies' ? 22 : f.pace;
  const does: Manner['does'] = l === 1 ? (f.acts.length + f.guns.length || has(f, ...RAMS) ? 'hauls' : 'follows') : f.turns === 'flies' ? (guns.length || deeds.has('drops') ? 'swoops' : 'hauls') : deeds.has('booms') ? 'bursts' : big ? (big.far && big.long > 7 && f.turns === 'steers' ? 'snipes' : 'duels') : has(f, 'carousel') && deeds.has('spins') ? 'looms' : melee && (pace < 30 || !quick) ? 'looms' : deeds.has('launches') || deeds.has('boosts') || deeds.has('stabs') || has(f, ...RAMS) ? (quick && !has(f, 'plough') && pace > 26 ? 'tags' : 'charges') : melee ? 'tags' : light ? (quick ? 'tags' : 'duels') : f.mass > 85 ? 'charges' : f.acts.length + f.guns.length || l < 3 ? 'hauls' : 'tags';
  const room: [number, number] = does === 'follows' ? [12, 20] : does === 'snipes' ? [60, 155] : does === 'duels' ? (light ? [22, 58] : [28, 78]) : does === 'swoops' ? [14, 50] : does === 'tags' ? [26, 60] : does === 'charges' ? [clamp(20 + f.mass * 0.14 + pace * 0.2, 28, 44), 70] : does === 'hauls' ? [0, 400] : [0, 30];
  return { does, sees: (does === 'snipes' ? 165 : big ? 120 : 82) + l * 5, loses: (does === 'snipes' ? 230 : 145) + l * 8, pace: does === 'follows' ? Math.min(pace, 20) : does === 'looms' ? Math.min(pace, f.tall ? 17 : 24) : does === 'duels' ? Math.min(pace, 24) : does === 'hauls' ? Math.min(pace, 21) : Math.min(pace, f.tall ? 30 : 44), room, meets: quick && f.side > 1.15 ? 'dodges' : l > 3 || firmNose(f) && l > 1 ? 'braces' : 'stands', wakes: [0.9, 0.6, 0.45, 0.35, 0.25][l - 1], rests: clamp(1.8 + f.mass / 90, 2, 4), ...(f.tall ? { tall: true } : f.dips ? { gentle: true } : {}), ...(l > 3 && does !== 'bursts' && f.turns !== 'flies' ? { hides: true } : {}), ...(does === 'bursts' ? { careful: 8 } : {}) };
}
/** Where it is soft, and what about it makes that so. Whoever fights has one such side, and the others are at least three times as hard: that is what its tip promises. */
export type Soft = 'side' | 'back';
export function softOf(f: Facts): { where: Soft; why: string } | null {
  if (f.turns === 'flies' || f.level === 1) return null; const list: [boolean, Soft, string][] = [
    [has(f, 'backplate'), 'side', 'It carries a plate on its back, and nothing like it at its sides'],
    [f.open === 'back', 'back', 'Its batteries lie open at the back'],
    [has(f, 'carousel'), 'side', 'What flies round it needs time to get going, so be quick'],
    [has(f, 'saws', 'mower'), 'side', 'What spins in front of it does not reach its sides'],
    [has(f, 'hammer', 'flipper', 'forklift', 'puncher'), 'side', 'It only reaches what is in front of it'],
    [f.side < 1.14 && f.mass < 95, 'side', 'It stands high and not very firmly'],
    [f.turns === 'steers' && f.base > 12, 'side', 'It is long and needs a lot of room to turn'],
    [firmNose(f), 'back', 'Its nose is strong and its back is not'],
    [f.guns.length > 0, 'back', 'It keeps its nose and its gun on you'],
  ]; const [, where, why] = list.find(l => l[0]) ?? [true, 'back', 'All it has is in front']; return { where, why };
}
/** What a good knock on the soft side costs, by level, and how many times harder its nose is. Near home there is no wrong side. */
const COSTS = [0.5, 0.55, 0.42, 0.2, 0.18], HARD = [1, 11, 16, 16, 20];
/** What a knock costs it on its nose, its side and its back; compare KINDS in robotplan.ts. Heavy ones feel less, and so does a nose that is covered. */
export function ramOf(f: Facts): [number, number, number] {
  if (f.turns === 'flies') return [0.4, 0.4, 0.4]; const l = f.level - 1, soft = COSTS[l] * clamp(Math.sqrt(70 / f.mass), 0.75, 1.5), at = softOf(f)?.where, top = (x: number) => Math.round(clamp(x, 0.006, 0.9) * 1000) / 1000;
  return [top((soft / HARD[l]) * (l ? 1.25 - f.nose * 0.5 : 1)), top(soft * (!at || at === 'side' ? 1 : 0.4)), top(soft * (!at || at === 'back' ? 1 : 0.4))];
}
/** And a hit from a gun, by where the shooter stands. */
export function thickOf(f: Facts): [number, number, number] | undefined { const at = softOf(f)?.where; const soft = f.level > 3 ? 2.3 : 3.4; return at && [f.level > 3 ? 0.4 : 0.5, at === 'side' ? soft : 0.8, at === 'back' ? soft : 0.8]; }

// ---- in words ----------------------------------------------------------------------------------------------
const WHAT: Record<BodyName, [noun: string, ...names: string[]]> = {
  wedge: ['A flat racer', 'Flatiron', 'Doorjamb', 'Pancake', 'Skimmer'], boiler: ['A little engine', 'Kettle', 'Puffer', 'Chuffer', 'Teapot'], keep: ['A tower', 'Castle', 'Rampart', 'Turnkey', 'Battlement'], van: ['A van', 'Breadbox', 'Omnibus', 'Parcel', 'Lunchbox'], beetle: ['A beetle', 'Ladybird', 'Beetle', 'Scarab', 'Dumpling'], cage: ['An open frame', 'Birdcage', 'Scaffold', 'Jungle Gym', 'Clothes Horse'], lorry: ['A lorry', 'Lorry', 'Wagon', 'Carter', 'Dray'], needle: ['A long thin racer', 'Needle', 'Dart', 'Splinter', 'Pencil'], ship: ['A ship on land', 'Galleon', 'Tugboat', 'Barge', 'Dinghy'], bird: ['A big bird', 'Ostrich', 'Goose', 'Dodo', 'Turkey'], fish: ['A fish out of water', 'Haddock', 'Pike', 'Sardine', 'Barracuda'], snail: ['A snail', 'Snail', 'Slowcoach', 'Spiral', 'Whelk'],
  house: ['A house that left home', 'Cottage', 'Bungalow', 'Shed', 'Lodge'], dome: ['A round dome', 'Igloo', 'Pudding', 'Tortoise', 'Muffin'], rocket: ['A rocket', 'Firework', 'Comet', 'Sparkler', 'Meteor'], golem: ['A big fellow', 'Golem', 'Bouncer', 'Butler', 'Wrestler'], cake: ['A birthday cake', 'Birthday', 'Sponge', 'Trifle', 'Gateau'], head: ['A big head', 'Noggin', 'Bighead', 'Mask', 'Gargoyle'], boot: ['An old boot', 'Boot', 'Wellington', 'Clog', 'Slipper'], light: ['A lighthouse', 'Lighthouse', 'Beacon', 'Lantern', 'Candle'], organ: ['A pipe organ', 'Organ', 'Bagpipe', 'Chorus', 'Foghorn'], tank: ['A tank', 'Tank', 'Bulwark', 'Anvil', 'Iron'], belly: ['A flyer', 'Bumblebee', 'Hoverfly', 'Pelican', 'Dragonfly'],
};
const TITLE: Record<ToolId, string[]> = { plough: ['Shovelling', 'Ploughing'], spikes: ['Prickly', 'Thorny'], lance: ['Sir', 'Pointed'], bumper: ['Bumping', 'Barging'], puncher: ['Boxing', 'Punching'], flipper: ['Flipping', 'Tossing'], forklift: ['Lifting', 'Hoisting'], saws: ['Buzzing', 'Slicing'], mower: ['Mowing', 'Whirling'], bomb: ['Ticking', 'Fizzing'], sentry: ['Watchful', 'Pattering'], rapid: ['Rattling', 'Hailing'], cannon: ['Booming', 'Thundering'], carousel: ['Dizzy', 'Spinning'], hammer: ['Hammering', 'Knocking'], ball: ['Swinging', 'Dangling'], rockets: ['Whistling', 'Blazing'], boosters: ['Flaming', 'Hasty'], club: ['Wagging', 'Tail-heavy'], layer: ['Littering', 'Sneaky'], backplate: ['Stubborn', 'Stout'], sting: ['Stinging', 'Buzzing'], bombs: ['Dropping', 'Clumsy'] };
const HAS: Record<ToolId, string> = { plough: 'a wide shovel', spikes: 'a wall of spikes', lance: 'a long lance', bumper: 'a strong bumper', puncher: 'a fist on a piston', flipper: 'a shovel that flies up', forklift: 'a fork that lifts anything', saws: 'two whirling bars in front', mower: 'heavy weights that whirl in front', bomb: 'a bomb on a pole', sentry: 'a small gun that looks all round', rapid: 'a fast cannon', cannon: 'a cannon in a turret', carousel: 'weights that fly round it', hammer: 'a heavy hammer', ball: 'a wrecking ball', rockets: 'two rockets', boosters: 'two boosters at the back', club: 'a tail with a point', layer: 'bombs to leave behind', backplate: 'a plate on its back', sting: 'a gun under its chin', bombs: 'bombs under its belly' };
const DOES: Record<Manner['does'], string> = { tags: 'It comes from the side, gives you a knock and is gone', charges: 'It lines up and comes straight at you', looms: 'It comes up close and stays there', bursts: 'It is very pleased to see you', snipes: 'It shoots from far away', duels: 'It keeps its distance and its gun on you', swoops: 'It comes over you, and is off again', hauls: 'It only wants to be left alone', follows: 'It only wants to look' };
const ON: Partial<Record<string, string>> = { tracks: 'on tracks', half: 'with tracks behind', legs: 'up on legs', bends: 'that bends in the middle', six: 'on six wheels', eight: 'on eight wheels', bow: 'on three wheels', stern: 'on three wheels', roller: 'with a roller in front' };
/** What helps against it. It is worked out from what it is built of, and so are the numbers in `ramOf` and `thickOf`, so it is true; test/inventfights.test.ts tries it. */
export function tipOf(f: Facts, m: Manner): string {
  if (f.turns === 'flies') return 'Nobody can ram it up there. Shoot it, or wait until it sits down to rest'; if (f.level === 1) return m.does === 'follows' ? 'It does no harm' : 'It means no harm. Two or three good knocks, if you must'; if (has(f, 'bomb')) return 'Shoot it while it is still far off and its own bomb does the rest. Or jump aside late';
  const { where, why } = softOf(f)!, go = m.does === 'charges' || m.does === 'tags' ? 'Let it rush past, then hit' : m.does === 'hauls' ? 'Catch up with it and hit' : 'Get round it and hit'; return `${why}. ${go} its ${where === 'side' ? 'sides' : 'back'}, where it glows`;
}
export function nameOf(body: BodyName, f: Facts, luck: Luck): string { const t = f.tools[0], noun = luck.of(WHAT[body].slice(1)); return t ? `${luck.of(TITLE[t])} ${noun}` : `${luck.of(f.mass < 50 ? ['Little', 'Tiny', 'Young'] : f.mass > 120 ? ['Big', 'Great', 'Old'] : f.pace > 35 ? ['Hurried', 'Speedy'] : ['Plain', 'Honest', 'Idle'])} ${noun}`; }
export function saysOf(body: BodyName, way: string, f: Facts, m: Manner): string { const l = f.tools.map(t => HAS[t]), arms = l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}` : l[0] ?? '', on = ON[way] ?? ''; return `${WHAT[body][0]}${on ? ` ${on}` : ''}${arms ? `${on.startsWith('with') || on.startsWith('that') ? ', and' : ''} with ${arms}` : ''}. ${DOES[m.does]}`; }

/** All of it together: a kind like those in robotplan.ts. */
export function kindOfIt(m: Parameters<typeof facts>[0] & { body: BodyName; way: string; livery: [string, string, string]; luck: Luck }): Kind {
  const f = facts(m), manner = mannerOf(f), ram = ramOf(f), flies = f.turns === 'flies', big = f.guns.find(g => g.id === 'breech'), errand: Errand = ['lorry', 'van', 'ship'].includes(m.body) && !big ? 'haul' : manner.does === 'tags' ? 'race' : big || flies || f.mass > 110 ? 'patrol' : 'wander', own = Math.min(f.pace * 0.72, errand === 'race' ? 24 : errand === 'haul' ? 18 : errand === 'patrol' ? 16 : 13);
  return { name: nameOf(m.body, f, m.luck), says: saysOf(m.body, m.way, f, manner), tip: tipOf(f, manner), levels: [m.level, m.level], often: 1, crew: [1, 1], errand, pace: Math.round(f.tall ? Math.min(own, 13) : own), manner, ram, ...(thickOf(f) ? { thick: thickOf(f) } : {}), solid: flies ? 0.35 : Math.round((0.55 + f.mass / 140) * 100) / 100, liveries: [m.livery, m.livery, m.livery, m.livery], ...(has(f, 'carousel') ? { whirls: true } : {}), ...(flies ? { flies: true } : {}), ...(f.turns === 'skids' ? { skids: true } : {}), ...(f.guns.length ? { gun: big ? (big.far && big.long > 7 ? 'long' as const : 'cannon' as const) : 'light' as const } : {}), acts: f.acts, reads: left => mannerOf(f, left) };
}
