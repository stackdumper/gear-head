import type { Part } from './build.ts';
import type { V3 } from './math.ts';
import { ROTS, add, axisOf, eq, mul } from './math.ts';
import type { PartDef } from './parts.ts';

/** What the parts for guns and catapults are. How they work is in guns.ts and release.ts, how they look in gunview.ts. Those for rockets are in rocketparts.ts. */
const O: V3 = [0, 0, 0];
/** Every stud of a block this long and high, three wide and with the middle row at 0. */
const block = (long: number, low: number, high: number): V3[] => { const out: V3[] = []; for (let x = 0; x < long; x++) for (let y = low; y <= high; y++) for (let z = -1; z <= 1; z++) out.push([x, y, z]); return out; };
/** Each family from the first step to the last: what comes later is bigger, heavier and asks more of the machine round it. */
export const STEPS: Record<'gun' | 'barrel', string[]> = { gun: ['machinegun', 'autocannon', 'breech', 'heavybreech'], barrel: ['lightbarrel', 'barrel', 'heavybarrel'] };
export const isGun = (id: string) => STEPS.gun.includes(id), isBarrel = (id: string) => STEPS.barrel.includes(id);
export const CHARGES = ['Small', 'Medium', 'Large', 'Huge'], SHELL_NAMES = ['Solid', 'Explosive'];
/** How long a Release waits after its key, in seconds. */
export const WAITS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1, 1.5];

export const GUN_PARTS: PartDef[] = [
  { id: 'machinegun', name: 'Machine gun', cat: 'gun', layer: 'solid', mass: 1.2, cells: [O, [1, 0, 0], [2, 0, 0]], shafts: [], faces: true, channels: ['fire', 'v', 'x', 'z'],
    desc: 'Ready to fire as it is: hold Enter for ten small rounds a second. Light enough for any car and hardly kicks. It knocks over cans and boards, but a wall does not care. A Light barrel on its end shoots faster.' },
  { id: 'autocannon', name: 'Autocannon', cat: 'gun', layer: 'solid', mass: 2.4, cells: [O, [1, 0, 0]], shafts: [], faces: true, channels: ['fire', 'v', 'x', 'z'], tune: { label: 'Load', names: SHELL_NAMES, initial: 1 },
    desc: 'Needs a Light barrel on its yellow ring. Hold Enter for four shells a second. Each one is small, but together they take a wall down brick by brick, and push the machine back all the while.' },
  { id: 'lightbarrel', name: 'Light barrel', cat: 'gun', layer: 'solid', mass: 0.35, cells: [O], stretch: { min: 2, max: 10, initial: 4 }, shafts: [], paint: true,
    desc: 'For the Autocannon, and to make a Machine gun longer. A longer one shoots faster and straighter. Drag to stretch.' },
  { id: 'breech', name: 'Breech', cat: 'gun', layer: 'solid', mass: 3, cells: [O, [1, 0, 0]], shafts: [], faces: true, channels: ['fire', 'v', 'x', 'z'],
    tune: { label: 'Load', names: CHARGES.flatMap(c => SHELL_NAMES.map(s => `${c}, ${s.toLowerCase()}`)), initial: 2 },
    desc: 'The back end of a gun. Put a Cannon barrel on its yellow ring, and Enter fires. A bigger charge shoots harder and kicks harder, and the kick goes into whatever holds the gun.' },
  { id: 'barrel', name: 'Cannon barrel', cat: 'gun', layer: 'solid', mass: 1, cells: [O], stretch: { min: 2, max: 14, initial: 5 }, shafts: [], paint: true,
    desc: 'Goes on the yellow ring of a Breech. A longer one shoots faster and straighter, but it is heavy, and all in front. Drag to stretch.' },
  { id: 'heavybreech', name: 'Heavy breech', cat: 'gun', layer: 'solid', mass: 16, cells: block(3, 0, 1), shafts: [], faces: true, channels: ['fire', 'v', 'x', 'z'],
    tune: { label: 'Load', names: ['Normal', 'Full'].flatMap(c => SHELL_NAMES.map(s => `${c}, ${s.toLowerCase()}`)), initial: 1 },
    desc: 'The back end of the biggest gun there is, for a Heavy barrel. One shell can flatten a tower, and then it loads for eight seconds or more. It kicks three times as hard as the biggest charge of a Breech, so build something very heavy round it.' },
  { id: 'heavybarrel', name: 'Heavy barrel', cat: 'gun', layer: 'solid', mass: 2.2, cells: [O], stretch: { min: 3, max: 14, initial: 7 }, shafts: [], paint: true,
    desc: 'Goes on the yellow ring of a Heavy breech. It weighs over 50 kg a stud, all in front, so put weight at the back. Drag to stretch.' },
  { id: 'rail', name: 'Recoil slide', cat: 'gun', layer: 'solid', mass: 0.8, cells: [O], shafts: [], joint: 'slide',
    desc: 'Whatever is on its yellow face slides to and fro, along the arrows. Put a gun on it and a Shock absorber between the gun and the frame: that soaks up the kick and pushes the gun back.' },
  { id: 'release', name: 'Release', cat: 'gun', layer: 'solid', mass: 0.6, cells: [O], shafts: [], faces: true, channels: ['x', 'fire', 'v', 'z'], tune: { label: 'Lets go', names: WAITS.map(t => (t ? `${t} s later` : 'At once')), initial: 0 },
    desc: 'Holds whatever is on its yellow face, and lets go when you press its key. For catapults, bombs, trailers and anything else that has to come off.' },
  { id: 'sight', name: 'Gun sight', cat: 'gun', layer: 'solid', mass: 0.4, cells: [O], shafts: [], faces: true,
    desc: 'Aims for you. Put it on a gun or its turret: while you drive, the gun follows your mouse and a click fires. It uses the motors you built, so a better drive aims faster.' },
];

/** Where one of these goes when it is put on something and nobody turned it: a barrel on the ring of the breech it fits, wherever that is touched; a slide and a Release with their yellow face outwards (at the side of a rocket it is the other way round, see rocketplace.ts); and fins along a rocket. */
export function gunPlace(id: string, hit: { part: Part | null; cell: V3; normal: V3 }, list: number[], n: number): { pos: V3; rot: number } | null {
  const { part: on, normal: up } = hit, facing = (d: V3) => list.filter(r => eq(ROTS[r][0], d)), long = (p: Part) => (p.id === 'heavybreech' || p.id === 'machinegun' ? 3 : 2);
  if (on && isBarrel(id) && isGun(on.id) && fits(on.id, id)) { const d = ROTS[on.rot][0], rot = facing(d)[0], r = rot ?? list.find(q => axisOf(ROTS[q][0]) === axisOf(d))!; return { pos: add(on.pos, mul(d, rot === undefined ? n + long(on) - 1 : long(on))), rot: r }; }
  if (id === 'release') return { pos: add(hit.cell, up), rot: facing(up)[0] };
  if (id === 'rail') { const all = facing(up); return { pos: add(hit.cell, up), rot: all.find(r => axisOf(ROTS[r][2]) === (axisOf(up) ? 0 : 2)) ?? all[0] }; } // guns point ahead, so it slides that way
  if (on && id === 'fin') { const a = axisOf(ROTS[on.rot][on.id === 'fin' ? 2 : 0]), rot = list.find(r => axisOf(ROTS[r][0]) === axisOf(up) && axisOf(ROTS[r][2]) === a); return a === axisOf(up) || rot === undefined ? null : { pos: add(hit.cell, mul(up, eq(ROTS[rot][0], up) ? 1 : n)), rot }; }
  return null;
}
/** Which barrel goes on which gun. */
export const fits = (gun: string, barrel: string) => barrel === (gun === 'breech' ? 'barrel' : gun === 'heavybreech' ? 'heavybarrel' : 'lightbarrel');
