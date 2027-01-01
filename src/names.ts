import { planned, styleOf, numberOf, chance, world } from './land.ts';
import type { Sort } from './styles.ts';
import { STYLES } from './styles.ts';

/** What the map calls the great countries of a world: for every kind some first words and some last ones. A new kind of country needs a line here. */
const WORDS: Record<Sort, [first: string[], last: string[]]> = {
  plains: [['Golden', 'Larkspur', 'Wide', 'Buttercup'], ['Meadows', 'Plains', 'Fields']], downs: [['Rolling', 'Shepherd’s', 'Windy', 'Green'], ['Downs', 'Hills']], forest: [['Deep', 'Badger', 'Old', 'Whispering'], ['Forest', 'Woods']],
  moor: [['Foggy', 'Heather', 'Raven', 'Lonely'], ['Moor', 'Heights']], lakeland: [['Silver', 'Heron', 'Mirror', 'Thousand'], ['Lakes', 'Waters']], marsh: [['Soggy', 'Frog', 'Sunken', 'Mossy'], ['Marsh', 'Fens']],
  canyon: [['Echo', 'Red', 'Crooked', 'Thunder'], ['Canyons', 'Gorges']], mesa: [['Copper', 'Painted', 'Broken', 'Rusty'], ['Tables', 'Mesas']], dunes: [['Burning', 'Singing', 'Amber', 'Endless'], ['Dunes', 'Sands']],
  salt: [['White', 'Blinding', 'Glass', 'Quiet'], ['Salt Flats', 'Pans']], steppe: [['Dusty', 'Tumbleweed', 'Hungry', 'Long'], ['Steppe', 'Grasslands']], ash: [['Smoking', 'Black', 'Cinder', 'Grey'], ['Ashlands', 'Wastes']], jungle: [['Steaming', 'Parrot', 'Tangled', 'Emerald'], ['Jungle', 'Thicket']],
};
const PEAKS = [['Iron', 'Saw-tooth', 'Lonely', 'Giant’s', 'Silver', 'Thunderhead'], ['Mountains', 'Range', 'Peaks', 'Alps']], SEAS = [['Quiet', 'Herring', 'Stormy', 'Pearl', 'Whale', 'Lost', 'Teapot', 'Duck'], ['Sea', 'Gulf', 'Waters']];
export interface Named { name: string; x: number; z: number; /** is it under water */ sea: boolean }
let list: Named[] = [], of = -1;
/** Every great country with its name and where its middle is. No two are called the same. */
export function countries(): Named[] {
  if (of === world()) return list; of = world(); list = []; const told = new Set<string>();
  for (const p of planned().plan.provinces) {
    if (!p.i && !p.j) continue; const sea = p.lift < 0 && !planned().plan.style.isles, [a, b] = sea ? SEAS : p.range > 0.5 ? PEAKS : WORDS[p.sort]; let n = Math.floor(chance(p.i, p.j, 71) * 1000), name = '';
    for (let t = 0, first = ''; t < a.length * (b.length + 1); t++, n++) { first = a[n % a.length]; name = `${first} ${b[Math.floor(n / a.length) % b.length]}`; if (!told.has(name) && (t >= a.length || !told.has(first))) { told.add(first); break; } } told.add(name); list.push({ name, x: p.x, z: p.z, sea });
  } return list;
}
/** How this world is spoken of. */
export const worldName = () => `World ${numberOf()}, ${STYLES[styleOf()].name.toLowerCase()}`;
