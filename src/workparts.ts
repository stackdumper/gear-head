import type { V3 } from './math.ts';
import { ROTS, add, eq, mul } from './math.ts';
import type { PartDef } from './parts.ts';

/** What the parts that pull, push and grip are, and their figures. How they work is in works.ts, how they look in workview.ts. */
const O: V3 = [0, 0, 0], X: V3 = [1, 0, 0], NX: V3 = [-1, 0, 0];

/** A winch pulls hardest standing still and winds fastest with nothing on the rope: `pull` and `pace` are those two ends, and in between it gives at most a quarter of their product. Its brake holds the drum up to `brake`; beyond that it slips and pays out. */
export const WINCH = { pull: 4500, pace: 4, brake: 6500 };
/** How far the middle of the rope lies from the middle of a drum that a shaft turns. */
export const DRUM_R = 0.5;
/** How far away the rope can be hooked on, how much of it there is, how short it gets, what it stretches by (a pull of this much would double its length) and what it takes before it snaps. */
export const ROPE = { reach: 50, most: 60, least: 0.9, stiff: 4e5, hold: 10000 };
/** The same two ends for a piston, and what its closed valve holds before oil leaks past it. */
export const PISTON = { push: 5000, pace: 2.5, hold: 8000 };
export const TRAVELS = [1, 1.5, 2, 2.5, 3];
export const travelOf = (p: { tune?: number }) => TRAVELS[p.tune ?? 4] ?? 3;
/** How near to its jaws a thing has to be, how hard it can be pulled out of them, and twisted. */
export const JAWS = { reach: 0.9, hold: 3000, twist: 4500 };
/** How much longer than the way between its ends a rope is made. */
export const SLACK = [1, 1.1, 1.3, 1.6];

export const WORK_PARTS: PartDef[] = [
  { id: 'winch', name: 'Winch', cat: 'motion', layer: 'solid', mass: 3.2, cells: [O, X], shafts: [], faces: true, channels: ['a', 'b', 'c'], flips: 'Flipped swaps the two keys.',
    desc: 'Winds a rope in and out with its own motor. While you drive, U hooks the rope onto the tree, rock or load with the yellow ring, and U lets go. It holds its load when you let go of the key. For a crane, tie a Rope (under Joints) to it here.' },
  { id: 'drum', name: 'Winch drum', cat: 'motion', layer: 'solid', mass: 1.4, cells: [O], shafts: [{ cell: O, axis: X, ports: [X, NX] }], flips: 'Auto winds in when the engine goes forwards.',
    desc: 'A winch without a motor: whatever turns its shaft winds the rope. Gear an engine down for a slow, huge pull. U hooks the rope on and lets go. A Worm box or a Freewheel keeps it from running back.' },
  { id: 'rope', name: 'Rope', cat: 'joint', layer: 'link', mass: 0.1, cells: [O], shafts: [], tune: { label: 'Slack', names: ['Taut', 'A little', 'Some', 'A lot'], initial: 0 },
    desc: 'Click one part, then another. It pulls but never pushes. Tie one end to a Winch or a Winch drum and that winds it in and out, for cranes. It runs straight and does not bend round things.' },
  { id: 'piston', name: 'Piston', cat: 'motion', layer: 'solid', mass: 2.4, cells: [O, X, [2, 0, 0]], shafts: [], joint: 'slide', channels: ['b', 'a', 'c'], flips: 'Flipped swaps the two keys.',
    tune: { label: 'Travel in studs', names: TRAVELS.map(String), initial: 4 },
    desc: 'Pushes its yellow face out and pulls it in while you hold a key, and stays where it is when you let go. It needs no shaft. With too much on it, it stops instead of sinking back.' },
  { id: 'grabber', name: 'Grabber', cat: 'motion', layer: 'solid', mass: 1.8, cells: [O], shafts: [], faces: true, channels: ['x', 'z', 'v', 'fire'],
    desc: 'Jaws that close on what they touch, and open again on the next press. They take what no Magnet can: rocks, felled trunks, even a standing tree. And nothing swings.' },
];

/** Where one of these goes when nobody turned it: a winch with its rope ahead when it lies on top of something, the others with their yellow face outwards. */
export function workPlace(id: string, hit: { cell: V3; normal: V3 }, list: number[]): { pos: V3; rot: number } | null {
  if (id !== 'winch' && id !== 'grabber') return null;
  const face: V3 = id === 'winch' && hit.normal[1] > 0 ? X : hit.normal, rot = list.find(r => eq(ROTS[r][0], face)); if (rot === undefined) return null;
  return { pos: add(hit.cell, mul(hit.normal, 1)), rot };
}
