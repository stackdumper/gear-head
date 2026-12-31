import type { V3 } from './math.ts';
import { ROTS, apply, axisOf, key } from './math.ts';
import type { Channel } from './build.ts';

export type Category = 'frame' | 'power' | 'drive' | 'joint' | 'motion' | 'kit';
/** solid = structure; axle = slides through beam holes; spin = threads onto an axle; link = stretched between two other parts. */
export type Layer = 'solid' | 'axle' | 'spin' | 'link';

export interface ShaftDef { cell: V3; axis: V3; ports: V3[] }

export interface EngineSpec {
  torque: number; speed: number; reversible: boolean;
  /** torque that holds the crank still when there is no input */
  hold: number; sound: 'electric' | 'petrol' | 'v8' | 'steam';
}

export interface PartDef {
  id: string; name: string; cat: Category; layer: Layer; desc: string;
  mass: number; // per cell for stretchable parts
  cells: V3[];
  stretch?: { min: number; max: number; initial: number };
  shafts: ShaftDef[];
  engine?: EngineSpec;
  /** bevels and worms mesh across a corner; plain gears side by side */
  gear?: { teeth: number; r: number; kind?: 'bevel' | 'worm' };
  /** r is the room it needs, chain included */
  sprocket?: { teeth: number; r: number };
  /** no longer offered in the tray, but machines that have it keep it */
  old?: boolean;
  wheel?: { r: number; w: number };
  /** push and load are per squared speed; 0.4 and 0.36 unless given */
  prop?: { r: number; push?: number; load?: number; /** studs it screws itself forwards for each radian; moving that fast it has nothing left to push against */ screw?: number };
  hub?: { steer: boolean; soft: boolean };
  joint?: 'turn' | 'slide' | 'hinge' | 'servo';
  clutch?: boolean;
  /** passes turning on between two shafts that need not stay in line */
  bends?: boolean;
  /** keys it can answer to, the usual one first */
  channels?: Channel[];
  /** a setting with a few named steps, saved with the part */
  tune?: { label: string; names: string[]; initial: number };
  magnet?: boolean;
  paint?: boolean;
  lift?: number;
  /** a surface that pushes on the air: chord in studs, whether its curve lifts, whether it tips to steer */
  air?: { chord: number; curved: boolean; steers: boolean };
}

const X: V3 = [1, 0, 0], NX: V3 = [-1, 0, 0], Y: V3 = [0, 1, 0], Z: V3 = [0, 0, 1], NZ: V3 = [0, 0, -1];
const O: V3 = [0, 0, 0];
const through = (cell: V3 = O): ShaftDef => ({ cell, axis: X, ports: [X, NX] });
const box = (nx: number, ny: number, z0 = 0, z1 = 0): V3[] => {
  const out: V3[] = [];
  for (let x = 0; x < nx; x++) for (let y = 0; y < ny; y++) for (let z = z0; z <= z1; z++) out.push([x, y, z]);
  return out;
};
const crank = (n: number): ShaftDef[] => {
  // one crankshaft with an output at each end of the engine
  return n === 1 ? [through()] : [{ cell: O, axis: X, ports: [NX] }, { cell: [n - 1, 0, 0], axis: X, ports: [X] }];
};

/** Servo settings, in degrees each way. */
export const SERVO_ANGLES = [15, 25, 35, 60, 90];
export const HINGE_LIMIT = Math.PI / 2;
export const SLIDE_TRAVEL = 2.5;
export const SLIDE_LEAD = 0.12; // studs per radian
export const DIFF_REDUCTION = 2;
export const WORM_REDUCTION = 24;
export const PITCH = 1 / 3; // length of one chain link on the old sprockets, in studs
export const GEAR_PITCH = Math.PI / 8; // and on gears, where a link is exactly as long as a tooth is wide
export const GEARS = [-1 / 3, 1 / 3, 1 / 1.8, 1, 1.45];
export const GEAR_NAMES = ['R', '1', '2', '3', '4'];

/** Mirrored blades push the same way when they turn the other way round. */
const BLADES = { label: 'Blades', names: ['Normal', 'Mirrored'], initial: 0 };

const list: PartDef[] = [
  { id: 'beam', name: 'Beam', cat: 'frame', layer: 'solid', mass: 0.5, cells: [O], stretch: { min: 1, max: 15, initial: 5 }, shafts: [], paint: true,
    desc: 'The bones of everything. Axles slide through its holes and spin freely. Drag to stretch.' },
  { id: 'panel', name: 'Panel', cat: 'frame', layer: 'solid', mass: 0.8, cells: [[0, 0, -1], O, [0, 0, 1]], stretch: { min: 1, max: 11, initial: 3 }, shafts: [], paint: true,
    desc: 'A light deck, three studs wide. Drag to stretch.' },
  { id: 'wedge', name: 'Slope', cat: 'frame', layer: 'solid', mass: 0.3, cells: [O], shafts: [], paint: true, desc: 'For noses, fins and roofs.' },
  { id: 'seat', name: 'Driver', cat: 'frame', layer: 'solid', mass: 1.2, cells: [O, Y], shafts: [], paint: true,
    desc: 'A duck with a licence. Whichever way the duck faces is forward.' },
  { id: 'lamp', name: 'Lamp', cat: 'frame', layer: 'solid', mass: 0.3, cells: [O], shafts: [], desc: 'Glows warm. Lovely after dusk.' },
  { id: 'ballast', name: 'Ballast', cat: 'frame', layer: 'solid', mass: 8, cells: [O], shafts: [], desc: 'A very heavy brick. Fixes wheelies and tippy cranes.' },
  { id: 'balloon', name: 'Balloon', cat: 'frame', layer: 'solid', mass: 0.4, cells: [O], shafts: [], paint: true, lift: 200,
    desc: 'Lifts about ten units of mass. Add propellers and you have an airship.' },
  { id: 'wing', name: 'Wing', cat: 'frame', layer: 'solid', mass: 0.3, cells: [[0, 0, -1], O, [0, 0, 1]], stretch: { min: 1, max: 11, initial: 5 }, shafts: [], paint: true, air: { chord: 3, curved: true, steers: false },
    desc: 'Lifts towards its curved side once air rushes across it. Upside down it presses a fast car onto the road. Drag to stretch.' },
  { id: 'flap', name: 'Flap', cat: 'frame', layer: 'solid', mass: 0.1, cells: [O], stretch: { min: 1, max: 11, initial: 3 }, shafts: [], paint: true, air: { chord: 1, curved: false, steers: true },
    desc: 'Tips by itself to steer through the air: R and F climb and dive, A and D bank and turn. Let go and it levels you out. Works best far from the middle.' },

  { id: 'emotor', name: 'E-motor', cat: 'power', layer: 'solid', mass: 2, cells: box(2, 1), shafts: crank(2),
    engine: { torque: 100, speed: 28, reversible: true, hold: 66, sound: 'electric' },
    desc: 'Full torque from standstill, runs both ways, holds still when idle. Spins fast, so gear it down.' },
  { id: 'petrol', name: 'Petrol twin', cat: 'power', layer: 'solid', mass: 4, cells: box(2, 2), shafts: crank(2),
    engine: { torque: 160, speed: 32, reversible: false, hold: 8, sound: 'petrol' },
    desc: 'Lively and rev-happy, but only turns one way. Add a gearbox to reverse.' },
  { id: 'v8', name: 'V8', cat: 'power', layer: 'solid', mass: 11, cells: box(3, 2, -1, 1), shafts: crank(3),
    engine: { torque: 500, speed: 34, reversible: false, hold: 20, sound: 'v8' },
    desc: 'Big, heavy and gloriously excessive. Only turns one way.' },
  { id: 'steam', name: 'Steam engine', cat: 'power', layer: 'solid', mass: 10, cells: box(4, 2), shafts: crank(4),
    engine: { torque: 480, speed: 8, reversible: true, hold: 100, sound: 'steam' },
    desc: 'Slow and enormously strong, forwards or backwards. No gearing needed.' },

  { id: 'axle', name: 'Axle', cat: 'drive', layer: 'axle', mass: 0.15, cells: [O], stretch: { min: 1, max: 15, initial: 3 }, shafts: [through()],
    desc: 'Carries rotation. Click a beam to push it through the hole, then drag to stretch.' },
  ...([[8, 'Small and quick'], [16, 'Meshes only with other 16s'], [24, 'The everyday big gear'], [40, 'Huge. Great for torque']] as const).map(([t, d]): PartDef => ({
    id: `gear${t}`, name: `${t}T gear`, cat: 'drive', layer: 'spin', mass: (t / 16) ** 2 * 0.25 + 0.05, cells: [O], shafts: [through()], gear: { teeth: t, r: t / 16 },
    desc: `${d}. Click the rim of another gear to mesh with it, or an axle to thread it on.`,
  })),
  { id: 'chain', name: 'Chain', cat: 'drive', layer: 'link', mass: 0.1, cells: [O], shafts: [],
    desc: 'Links two gears or shafts that run side by side, near or far. Click one, then the other. Bare shafts get a gear.' },
  ...([[16, 'Two of them, on axles that cross, turn power round a corner', '. Click the teeth of another bevel to mesh with it, and press R for the other sides.'], [32, 'Twice the teeth of the small one', ', so driven by it, it turns half as fast and twice as strong. Click the teeth of another bevel to mesh.']] as const).map(([t, d, more]): PartDef => ({
    id: `bevel${t}`, name: `${t}T bevel gear`, cat: 'drive', layer: 'spin', mass: (t / 16) ** 2 * 0.25 + 0.05, cells: [O], shafts: [through()], gear: { teeth: t, r: t / 16, kind: 'bevel' },
    desc: d + more,
  })),
  { id: 'screw', name: 'Worm screw', cat: 'drive', layer: 'spin', mass: 0.3, cells: [O], shafts: [through()], gear: { teeth: 1, r: 0.5, kind: 'worm' },
    desc: 'A gear with a single tooth, wound round its axle. One turn moves the gear beside it by one tooth, and that gear can never turn it back. Click the rim of an 8T, 24T or 40T gear.' },
  { id: 'corner', name: 'Corner box', cat: 'drive', layer: 'solid', mass: 0.8, cells: [O], shafts: [through(), { cell: O, axis: Z, ports: [Z] }],
    desc: 'Bevel gears that take power off a shaft at a right angle.' },
  { id: 'diff', name: 'Differential', cat: 'drive', layer: 'solid', mass: 1, cells: [O],
    shafts: [through(), { cell: O, axis: Z, ports: [Z] }, { cell: O, axis: Z, ports: [NZ] }],
    desc: 'Splits power between two wheels so the outer one can turn faster in corners. Gears down 2:1.' },
  { id: 'gearbox', name: 'Gearbox', cat: 'drive', layer: 'solid', mass: 1.6, cells: box(2, 1),
    shafts: [{ cell: O, axis: X, ports: [NX] }, { cell: X, axis: X, ports: [X] }],
    desc: 'R-1-2-3-4. Shift with Q and E while driving. The arrow shows the output end.' },
  { id: 'worm', name: 'Worm box', cat: 'drive', layer: 'solid', mass: 0.9, cells: [O], shafts: [through(), { cell: O, axis: Z, ports: [Z, NZ] }],
    desc: 'Gears down 24:1 at a right angle and resists being pushed back. Perfect for cranes.' },

  // Chains run on gears now. These stay for machines built before that.
  ...([[8, 'Small. Drive a bigger one with it for more torque'], [16, 'The everyday size'], [24, 'Three times slower when driven by an 8T'], [40, 'Huge. Great for torque']] as const).map(([t, d]): PartDef => ({
    id: `sprocket${t}`, name: `${t}T sprocket`, cat: 'drive', old: true, layer: 'spin', mass: (t / 16) ** 2 * 0.15 + 0.05, cells: [O], shafts: [through()], sprocket: { teeth: t, r: (t * PITCH) / (2 * Math.PI) + 0.08 },
    desc: `${d}. Put it on an axle or engine shaft, then join it to another with a chain.`,
  })),

  { id: 'hinge', name: 'Hinge', cat: 'joint', layer: 'solid', mass: 0.4, cells: [O], shafts: [], joint: 'hinge',
    desc: 'Lets whatever is on its yellow face swing freely, a quarter turn each way. R changes which way it bends.' },
  { id: 'shock', name: 'Shock absorber', cat: 'joint', layer: 'link', mass: 0.3, cells: [O], shafts: [], tune: { label: 'Stiffness', names: ['Very soft', 'Soft', 'Medium', 'Firm', 'Very firm'], initial: 2 },
    desc: 'A spring that settles gently. Click one part to hold, then another. It needs a hinge somewhere between them.' },
  { id: 'servo', name: 'Servo', cat: 'joint', layer: 'solid', mass: 0.8, cells: [O], shafts: [], joint: 'servo', channels: ['steer', 'a', 'b', 'c'], tune: { label: 'Turns up to', names: SERVO_ANGLES.map(a => `${a}°`), initial: 2 },
    desc: 'Turns its yellow face while you hold a key, then comes back to the middle. Point it up or down and build a wheel on it to steer.' },
  { id: 'ujoint', name: 'Universal joint', cat: 'joint', layer: 'axle', mass: 0.2, cells: [O], shafts: [{ cell: O, axis: X, ports: [NX] }, { cell: O, axis: X, ports: [X] }], bends: true,
    desc: 'Lets a shaft bend and still turn. Put it beside a hinge, in line with its pin, or use two in a row. It holds nothing up.' },
  { id: 'clutch', name: 'Clutch', cat: 'joint', layer: 'solid', mass: 0.6, cells: [O], shafts: [{ cell: O, axis: X, ports: [NX] }, { cell: O, axis: X, ports: [X] }], clutch: true, channels: ['v', 'x', 'z'], tune: { label: 'Starts', names: ['Open', 'Joined'], initial: 1 },
    desc: 'Goes between two shafts. One key joins them so they turn as one, or lets them turn apart.' },

  { id: 'wheelS', name: 'Small wheel', cat: 'motion', layer: 'spin', mass: 0.7, cells: [O], shafts: [through()], wheel: { r: 1, w: 0.8 }, desc: 'Nippy. Pops onto an axle, a hub, or the side of a beam to roll freely.' },
  { id: 'wheelM', name: 'Wheel', cat: 'motion', layer: 'spin', mass: 1.3, cells: [O], shafts: [through()], wheel: { r: 1.8, w: 0.9 }, desc: 'A good all-round tyre.' },
  { id: 'wheelL', name: 'Big wheel', cat: 'motion', layer: 'spin', mass: 2.6, cells: [O], shafts: [through()], wheel: { r: 2.25, w: 0.95 }, desc: 'Climbs over nearly anything. Needs torque.' },
  { id: 'steer', name: 'Steering hub', cat: 'motion', layer: 'solid', mass: 0.8, cells: [O], shafts: [through()], hub: { steer: true, soft: true },
    desc: 'Sprung, and steers with A and D. A shaft can pass through it for front-wheel drive.' },
  { id: 'spring', name: 'Spring hub', cat: 'motion', layer: 'solid', mass: 0.8, cells: [O], shafts: [through()], hub: { steer: false, soft: true },
    desc: 'Soft suspension for whatever wheel is mounted on its outer side.' },
  { id: 'turn', name: 'Turntable', cat: 'motion', layer: 'solid', mass: 1.2, cells: [O], shafts: [{ cell: O, axis: X, ports: [NX] }], joint: 'turn',
    desc: 'Turns whatever you build on its yellow face. Drive it from the other end.' },
  { id: 'slide', name: 'Actuator', cat: 'motion', layer: 'solid', mass: 1.4, cells: box(2, 1), shafts: [{ cell: O, axis: X, ports: [NX] }], joint: 'slide',
    desc: 'Pushes whatever is on its yellow face outwards as its shaft turns.' },
  { id: 'prop', name: 'Propeller', cat: 'motion', layer: 'spin', mass: 0.5, cells: [O], shafts: [through()], prop: { r: 1.5 }, tune: BLADES, desc: 'Turns spin into thrust along its axle, best at low speed. The air also twists the machine the other way; a second one with mirrored blades evens that out.' },
  { id: 'propL', name: 'Big propeller', cat: 'motion', layer: 'spin', mass: 1, cells: [O], shafts: [through()], prop: { r: 2.5, push: 1.4, load: 0.7, screw: 2.6 }, tune: BLADES, desc: 'Pushes far harder, but only a strong engine can keep it spinning, and it twists the machine far harder too.' },
  { id: 'magnet', name: 'Magnet', cat: 'motion', layer: 'solid', mass: 0.6, cells: [O], shafts: [], magnet: true,
    desc: 'Press C near something loose to pick it up, and again to let go. Facing down it dangles its load; any other way it holds firm.' },
];

export const PARTS: Record<string, PartDef> = Object.fromEntries(list.map(p => [p.id, p]));
export const PART_LIST = list;

/** A part's name in the middle of a sentence: "16T gear", "petrol twin". */
export const called = (id: string) => PARTS[id].name.replace(/(?<!\d)[A-Z]/g, c => c.toLowerCase());
/** Teeth of a wheel a chain can run on: an ordinary gear or an old sprocket. */
export const toothed = (id: string): number | undefined => (PARTS[id].gear?.kind ? undefined : PARTS[id].gear?.teeth ?? PARTS[id].sprocket?.teeth);
/** The same kind of wheel in every size, small to big. Empty for parts that have only one. */
export const sizesOf = (id: string): string[] => (PARTS[id] && toothed(id) ? list.filter(p => !!p.gear === !!PARTS[id].gear && toothed(p.id)).map(p => p.id) : []);

export const PALETTE = ['#d9483b', '#f2b632', '#4f9d69', '#3d7ea6', '#f4efe3', '#3b4148', '#e8863a', '#8c6bb1'];

export function cellsOf(def: PartDef, n: number): V3[] {
  if (!def.stretch) return def.cells;
  const out: V3[] = [];
  for (let i = 0; i < n; i++) for (const c of def.cells) out.push([c[0] + i, c[1], c[2]]);
  return out;
}

/** Everything about an orientation that matters to the machine; used to skip duplicate rotations and to mirror. */
export function signature(def: PartDef, rot: number, mirrorZ = false): string {
  const R = ROTS[rot];
  const f = (v: V3): V3 => { const o = apply(R, v); return mirrorZ ? [o[0], o[1], -o[2]] : o; };
  // Which way along its length a surface was stretched makes no difference to it.
  if (def.air) return `axis${axisOf(f(X))}` + (def.air.curved ? 'y' + key(f(Y)) : `up${axisOf(f(Y))}`);
  const symmetric = def.layer !== 'solid' || def.id === 'beam';
  if (symmetric) return `axis${axisOf(f(X))}`;
  const s: string[] = [];
  const span = def.stretch ? cellsOf(def, 2) : def.cells;
  for (const c of span) s.push('c' + key(f(c)));
  def.shafts.forEach((h, i) => { for (const p of h.ports) s.push(`p${def.clutch ? 0 : def.id === 'diff' && i ? 1 : i}` + key(f(h.cell)) + '|' + key(f(p))); });
  if (def.joint || def.hub || def.id === 'gearbox') s.push('x' + key(f(X)));
  if (def.magnet) s.push('x' + key(f(X)));
  if (def.joint === 'hinge') s.push('z' + axisOf(f(Z)));
  if (def.hub || def.engine || ['seat', 'lamp', 'wedge'].includes(def.id)) s.push('y' + key(f(Y)));
  if (['seat', 'lamp', 'wedge'].includes(def.id)) s.push('x' + key(f(X)));
  return [...new Set(s)].sort().join(';');
}

const cycles = new Map<string, number[]>();
/** The order R goes round in for solid parts: a quarter turn at a time while upright, then stood on end, then rolled over. */
const TURNS = (() => {
  const all = ROTS.map((_, i) => i), flat = [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1]].map(d => all.find(i => key(ROTS[i][0]) === key(d as V3) && ROTS[i][1][1] === 1)!), ends = [1, -1].map(s => all.find(i => ROTS[i][0][1] === s)!);
  return [...new Set([...flat, ...ends, ...all])];
})();
/** Distinct orientations worth cycling through with R. */
export function orientations(def: PartDef): number[] {
  let c = cycles.get(def.id);
  if (!c) {
    const seen = new Set<string>();
    c = [];
    for (const i of def.layer === 'solid' && def.id !== 'beam' ? TURNS : ROTS.keys()) {
      const up = apply(ROTS[i], Y);
      if ((def.id === 'seat' || def.id === 'lamp' || def.id === 'balloon') && up[1] !== 1) continue;
      if (def.hub && (up[1] !== 1)) continue;
      // A motor lying on its side looks and works the same rolled over, so those turns would seem to do nothing.
      if (def.engine && def.cells.every(q => !q[1] && !q[2]) && up[1] !== 1 && !(ROTS[i][0][1] && TURNS.indexOf(i) < 6)) continue;
      const s = signature(def, i);
      if (!seen.has(s)) { seen.add(s); c.push(i); }
    }
    cycles.set(def.id, c);
  }
  return c;
}

export function mirrorRot(def: PartDef, rot: number): number {
  const want = signature(def, rot, true);
  for (let i = 0; i < 24; i++) if (signature(def, i) === want) return i;
  return rot;
}
