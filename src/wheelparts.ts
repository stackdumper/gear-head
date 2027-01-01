import type { PartDef, ShaftDef } from './parts.ts';
import type { V3 } from './math.ts';
import type { TyreKind } from './tyres.ts';
import { KINDS, TYRES } from './tyres.ts';

/** Every wheel there is: six sizes, each with five tyres. `studs` is how many it is wide on the grid, and it reaches outwards from the stud it is put on. */
export const WHEEL_SIZES: { id: string; size: string; name: string; r: number; w: number; studs: number; mass: number; desc: string }[] = [
  { id: 'wheelS', size: 'Small', name: 'Small wheel', r: 1, w: 0.8, studs: 1, mass: 0.7, desc: 'Nippy. Pops onto an axle, a hub, or the side of a beam to roll freely.' },
  { id: 'wheelM', size: 'Medium', name: 'Wheel', r: 1.8, w: 0.9, studs: 1, mass: 1.3, desc: 'A good all-round tyre.' },
  { id: 'wheelL', size: 'Big', name: 'Big wheel', r: 2.25, w: 0.95, studs: 1, mass: 2.6, desc: 'Climbs over nearly anything. Needs torque.' },
  { id: 'wheelT', size: 'Truck', name: 'Truck wheel', r: 3.5, w: 1.9, studs: 2, mass: 9, desc: 'Seven studs across and two wide. Carries a lot without sinking in. It reaches outwards from the stud you put it on.' },
  { id: 'wheelX', size: 'Monster', name: 'Monster wheel', r: 4.5, w: 2.85, studs: 3, mass: 20, desc: 'Nine studs across and three wide. Rolls over what others drive round. Leave room beside it to steer, and gear the engine well down.' },
  { id: 'wheelG', size: 'Giant', name: 'Giant wheel', r: 6.5, w: 3.8, studs: 4, mass: 50, desc: 'Thirteen studs across and four wide, and it weighs more than a tonne. For haulers with several big engines. Hold its axle on both sides if the load is heavy.' },
];
const X: V3 = [1, 0, 0], NX: V3 = [-1, 0, 0];
export const WHEEL_PARTS: PartDef[] = KINDS.flatMap((tyre: TyreKind) => WHEEL_SIZES.map((s): PartDef => {
  const T = TYRES[tyre], cells = Array.from({ length: s.studs }, (_, i): V3 => [i, 0, 0]), name = tyre === 'all' ? s.name : s.id === 'wheelM' ? `${T.word[0].toUpperCase()}${T.word.slice(1)} wheel` : s.name.replace('wheel', `${T.word} wheel`);
  return { id: tyre === 'all' ? s.id : `${s.id}-${tyre}`, name, cat: 'motion', layer: 'spin', mass: +(s.mass * T.mass).toFixed(2), cells, shafts: cells.map((cell): ShaftDef => ({ cell, axis: X, ports: [X, NX] })), wheel: { r: s.r, w: s.w, tyre }, desc: tyre === 'all' ? s.desc : T.says, ...(tyre === 'all' ? {} : { of: s.id }) };
}));
/** The same wheel with each tyre, and the same tyre in each size. */
export const tyresOf = (id: string): string[] => { const d = WHEEL_PARTS.find(p => p.id === id); return d ? KINDS.map(t => (t === 'all' ? d.of ?? id : `${d.of ?? id}-${t}`)) : []; };
export const wheelSizes = (id: string): string[] => { const d = WHEEL_PARTS.find(p => p.id === id); return d ? WHEEL_PARTS.filter(p => p.wheel!.tyre === d.wheel!.tyre).map(p => p.id) : []; };
