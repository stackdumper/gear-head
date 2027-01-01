import type { V3 } from './math.ts';
import type { PartDef } from './parts.ts';

/** What the rack, its guide, the slewing ring and the steering motor are. How they work is in racks.ts, faces.ts and helm.ts, how they look in gearview.ts. */
const O: V3 = [0, 0, 0], X: V3 = [1, 0, 0], NX: V3 = [-1, 0, 0];
/** How far a steering motor turns its shaft each way, in degrees. */
export const HELM_ANGLES = [30, 60, 90, 135, 180, 360];
const five = [-2, -1, 0, 1, 2];

export const GEAR_PARTS: PartDef[] = [
  { id: 'rack', name: 'Rack', cat: 'motion', layer: 'solid', mass: 0.5, cells: [O], stretch: { min: 1, max: 15, initial: 7 }, shafts: [], paint: true, rack: true,
    desc: 'A straight bar with teeth. An 8T, 24T or 40T gear on its teeth pushes it to and fro, and pushing it turns the gear. Hold it on a Rack guide. Fasten things to its ends or its smooth back; its sides slide past everything. Drag to stretch, or put several end to end.' },
  { id: 'guide', name: 'Rack guide', cat: 'motion', layer: 'solid', mass: 0.5, cells: [O], shafts: [], joint: 'slide', glides: true,
    desc: 'Holds a Rack on its yellow side and lets it slide lengthwise, until the last tooth. Click the back of a rack, or put this down first and the rack on top. Two of them hold a heavy load straighter.' },
  { id: 'slew', name: 'Slewing ring', cat: 'motion', layer: 'solid', mass: 6, cells: five.flatMap(y => five.map((z): V3 => [0, y, z])), shafts: [{ cell: O, axis: X, ports: [] }], joint: 'turn', gear: { teeth: 40, r: 2.5, ring: true },
    desc: 'A big flat turntable with 40 teeth round its rim, for turrets and cranes. Bolt it down by its underside, build on its yellow top, and drive it with an 8T gear or a Worm screw at the rim. A worm holds it where you leave it.' },
  { id: 'helm', name: 'Steering motor', cat: 'joint', layer: 'solid', mass: 0.8, cells: [O], shafts: [{ cell: O, axis: X, ports: [X, NX] }], helm: true, channels: ['steer', 'a', 'b', 'c'], tune: { label: 'Turns up to', names: HELM_ANGLES.map(a => `${a}°`), initial: 2 },
    desc: 'Like a servo, but it turns a shaft: as far as you hold the key, and then back to the middle. With an 8T gear on it and a Rack across the car, it steers.' },
];
