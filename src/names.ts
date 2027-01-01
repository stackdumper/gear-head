import type { Province } from './plan.ts';
import { apart } from './round.ts';
import { planned, styleOf, numberOf, chance, world } from './land.ts';
import type { Sort } from './styles.ts';
import { STYLES } from './styles.ts';

/** What the map calls the great countries of a world: for every kind some first words and some last ones. A new kind of country needs a line here. */
const WORDS: Record<Sort, [first: string[], last: string[]]> = {
  plains: [['Golden', 'Larkspur', 'Wide', 'Buttercup', 'Skylark', 'Barley'], ['Meadows', 'Plains', 'Fields']], downs: [['Rolling', 'Shepherd’s', 'Windy', 'Green', 'Chalk', 'Kite'], ['Downs', 'Hills']], forest: [['Deep', 'Badger', 'Old', 'Whispering', 'Acorn', 'Fox'], ['Forest', 'Woods']],
  moor: [['Foggy', 'Heather', 'Raven', 'Lonesome', 'Curlew', 'Peaty'], ['Moor', 'Heights']], lakeland: [['Mirror', 'Heron', 'Silverside', 'Thousand', 'Otter', 'Reed'], ['Lakes', 'Waters']], marsh: [['Soggy', 'Frog', 'Sunken', 'Mossy', 'Bullrush', 'Squelching'], ['Marsh', 'Fens']],
  canyon: [['Echo', 'Red', 'Crooked', 'Thunder', 'Vulture', 'Lantern'], ['Canyons', 'Gorges']], mesa: [['Copper', 'Painted', 'Broken', 'Rusty', 'Sundown', 'Lizard'], ['Tables', 'Mesas']], badlands: [['Crumbling', 'Coyote', 'Bare-bone', 'Rattling', 'Forgotten', 'Saddle-sore'], ['Badlands', 'Breaks']],
  dunes: [['Burning', 'Singing', 'Amber', 'Endless', 'Camel', 'Shifting'], ['Dunes', 'Sands']], salt: [['White', 'Blinding', 'Glass', 'Hushed'], ['Salt Flats', 'Pans']], steppe: [['Dusty', 'Tumbleweed', 'Hungry', 'Long', 'Grasshopper', 'Wandering'], ['Steppe', 'Grasslands']],
  ash: [['Smoking', 'Black', 'Cinder', 'Grey', 'Soot', 'Charcoal'], ['Ashlands', 'Wastes']], jungle: [['Steaming', 'Parrot', 'Tangled', 'Emerald', 'Monkey', 'Dripping'], ['Jungle', 'Thicket']], highland: [['Eagle', 'Stag', 'Thistledown', 'Craggy', 'Bagpipe', 'Cloudy'], ['Highlands', 'Fells', 'Glens']],
};
const PEAKS = [['Iron', 'Saw-tooth', 'Lonely', 'Giant’s', 'Silver', 'Thunderhead'], ['Mountains', 'Range', 'Peaks', 'Alps']], SEAS = [['Quiet', 'Herring', 'Stormy', 'Pearl', 'Whale', 'Lost', 'Teapot', 'Duck'], ['Sea', 'Gulf', 'Bay']];
export interface Named { name: string; x: number; z: number; /** is it under water */ sea: boolean }
let list: Named[] = [], of = -1;
/** Every great country with its name and where its middle is. Provinces that lie side by side and are of one kind are one country. No two are called the same. */
export function countries(): Named[] {
  if (of === world()) return list; of = world(); list = []; const told = new Set<string>(), { provinces, style } = planned().plan, kindOf = (p: Province) => (p.lift < 0 && !style.isles ? 'sea' : p.range > 0.5 ? 'peaks' : p.sort), beside = (p: Province, q: Province) => apart(p.x, p.z, q.x, q.z) < (p.size + q.size) * 0.68, left = new Set(provinces.filter(p => (p.i || p.j) && !(style.isles && p.lift < 0)));
  for (const p of left) {
    const kind = kindOf(p), all = [p]; left.delete(p); for (let k = 0; k < all.length; k++) for (const q of left) if (kindOf(q) === kind && beside(all[k], q)) { all.push(q); left.delete(q); }
    const mid = all.reduce((a, b) => { const far = (o: Province) => all.reduce((s, q) => s + apart(o.x, o.z, q.x, q.z), 0); return far(b) < far(a) ? b : a; }), [a, b] = kind === 'sea' ? SEAS : kind === 'peaks' ? PEAKS : WORDS[p.sort]; let n = Math.floor(chance(p.i, p.j, 71) * 1000), name = '';
    for (let t = 0, first = ''; t < a.length * (b.length + 1); t++, n++) { first = a[n % a.length]; name = `${first} ${b[Math.floor(n / a.length) % b.length]}`; if (!told.has(name) && (t >= a.length || !told.has(first))) { told.add(first); break; } } if (told.has(name)) continue; told.add(name); list.push({ name, x: mid.x, z: mid.z, sea: kind === 'sea' });
  } return list;
}
/** How this world is spoken of. */
export const worldName = () => `World ${numberOf()}, ${STYLES[styleOf()].name.toLowerCase()}`;
