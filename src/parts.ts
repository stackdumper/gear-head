import type { V3 } from './math.ts';
import { ROTS, apply, axisOf, key } from './math.ts';
import type { Channel } from './build.ts';
import { GEAR_PARTS } from './gearparts.ts';
import { GUN_PARTS, isBarrel } from './gunparts.ts';
import { ROCKET_PARTS, ROCKET_STEPS, isNozzle } from './rocketparts.ts';
import { WORK_PARTS } from './workparts.ts';
import type { TyreKind } from './tyres.ts';
import { WHEEL_PARTS, wheelSizes } from './wheelparts.ts';
import type { Shape } from './blocks.ts';
import { BODY, model, stance } from './blocks.ts';
import { HP } from './units.ts';

export type Category = 'frame' | 'body' | 'power' | 'electric' | 'drive' | 'joint' | 'motion' | 'gun' | 'rocket' | 'kit';
/** solid = structure; axle = slides through beam holes; spin = threads onto an axle; link = stretched between two other parts. */
export type Layer = 'solid' | 'axle' | 'spin' | 'link';

export interface ShaftDef { cell: V3; axis: V3; ports: V3[]; /** more of another shaft of this part, which is this far up the list */ of?: number; /** an axle can only be joined to its ends, see inbox.ts */ shut?: boolean }

/** `torque` and `speed` are for steady work; what an engine gives on the road is in power.ts. */
export interface EngineSpec {
  torque: number; speed: number; reversible: boolean;
  /** torque that holds the crank still when there is no input */
  hold: number; sound: 'electric' | 'bigelectric' | 'single' | 'petrol' | 'four' | 'v8' | 'v12' | 'steam' | 'hub' | 'fast' | 'twinrotor' | 'race';
  /** runs on battery packs only; see battery.ts */ packs?: boolean;
  /** how heavy its own rotor is, for one that is far quicker than others of its weight */ rotor?: number;
  /** only the wind of a propeller on its own shaft keeps it cool, and without that it gives just this part of its pull; see cooling.ts */ fan?: number;
  /** small enough to sit in a wheel, on the outer side of a hub */ inWheel?: boolean;
}

/** `gears` says how fast the end with the arrow turns for one turn of the other end, slowest first. */
export interface BoxSpec {
  gears: number[]; /** the same for reverse, if it has one */ back?: number;
  /** turning force it takes, at the end where power goes in, before its teeth strip; see `boxes` in toughness.ts */ hold: number;
  /** who shifts it: the driver with Q and E, the box itself, or the driver with a key that only does this one */ by: 'hand' | 'self' | 'low';
}
export interface Prop { r: number; screw: number; bite: number; rub: number; tip: number; /** how much of the air in its circle it takes along, against others: narrow blades let much of it through */ grab?: number }
export interface PartDef {
  id: string; name: string; cat: Category; layer: Layer; desc: string;
  mass: number; // per cell for stretchable parts
  cells: V3[];
  stretch?: { min: number; max: number; initial: number };
  /** a body piece in any size; `stretch` is its length. See blocks.ts */
  shape?: Shape;
  shafts: ShaftDef[];
  engine?: EngineSpec;
  /** a battery pack: the power it gives to the motors that need one */
  supply?: number;
  /** bevels and worms mesh across a corner; plain gears side by side. A `ring` is the rim of a solid turntable; see faces.ts */
  gear?: { teeth: number; r: number; kind?: 'bevel' | 'worm'; ring?: boolean };
  /** a straight bar with teeth along its upper side; see racks.ts */
  rack?: boolean;
  /** turns its shaft to an angle; see helm.ts */
  helm?: boolean;
  /** r is the room it needs, chain included */
  sprocket?: { teeth: number; r: number };
  /** no longer offered in the tray, but machines that have it keep it */
  old?: boolean;
  /** one that is more than a stud wide reaches outwards from its first stud; see wheelparts.ts */
  wheel?: { r: number; w: number; tyre: TyreKind };
  /** the same with another tyre on it: this is the part that the tray shows */ of?: string;
  /** `screw` is how many studs a turn of one radian carries it forwards, `bite` how hard its blades take hold, `rub` what turning them costs by itself, and `tip` the shaft speed at which its tips have lost half their bite: a small one on a big engine only makes noise */
  prop?: Prop;
  hub?: { steer: boolean; soft: boolean };
  joint?: 'turn' | 'slide' | 'hinge' | 'servo';
  /** what is on its yellow face slides along that face, not away from it */
  glides?: boolean;
  clutch?: boolean;
  /** a box with several gears */
  box?: BoxSpec;
  /** a box that turns a corner: the turning force its teeth pass on before they strip, on Realistic */
  corner?: number;
  /** a clutch that joins the two sides of a differential: those on one key always go together, and it slips until both sides turn alike */
  lock?: boolean;
  /** passes drive from its first shaft to its second and never back, unless a key locks it; see freewheel.ts */
  oneway?: boolean;
  /** passes turning on between two shafts that need not stay in line */
  bends?: boolean;
  /** keys it can answer to, the usual one first */
  channels?: Channel[];
  /** a setting with a few named steps, saved with the part */
  tune?: { label: string; names: string[]; initial: number };
  magnet?: boolean;
  /** can be told to work the other way round; this is what the bench says about it */ flips?: string;
  /** a solid part whose front is not like its back, though it is neither joint nor box */ faces?: boolean;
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
/** One shaft right through the middle of a box that is three studs wide: the stud in the middle, then `ends` of it, which belong to shaft `of`. */
const wide = (d: V3, of: number): ShaftDef[] => [1, -1].map(s => { const v = d.map(x => x * s + 0) as V3; return { cell: v, axis: d, ports: [v], of }; });
const crank = (n: number): ShaftDef[] => {
  // one crankshaft with an output at each end of the engine
  return n === 1 ? [through()] : [{ cell: O, axis: X, ports: [NX] }, { cell: [n - 1, 0, 0], axis: X, ports: [X] }];
};

/** Power goes in at the near end of a gearbox this long and comes out at the far one, which the arrow points to. */
const inOut = (n: number): ShaftDef[] => [{ cell: O, axis: X, ports: [NX] }, { cell: [n - 1, 0, 0], axis: X, ports: [X] }];

/** Servo settings, in degrees each way. */
export const SERVO_ANGLES = [15, 25, 35, 60, 90];
export const HINGE_LIMIT = Math.PI / 2;
export const SLIDE_TRAVEL = 2.5;
export const SLIDE_LEAD = 0.12; // studs per radian
export const DIFF_REDUCTION = 2;
export const WORM_REDUCTION = 24;
export const PITCH = 1 / 3; // length of one chain link on the old sprockets, in studs
export const GEAR_PITCH = Math.PI / 8; // and on gears, where a link is exactly as long as a tooth is wide
/** The four-speed box, as it has always been: reverse, then 1 to 4. */
export const GEARS = [-1 / 3, 1 / 3, 1 / 1.8, 1, 1.45];

/** Mirrored blades push the same way when they turn the other way round. */
/** Which way round, and in steps of two how steep: see `PITCHES` in air.ts. */
const BLADES = { label: 'Blades', names: ['Normal', 'Mirrored', 'Climb', 'Climb, mirrored', 'Speed', 'Speed, mirrored', 'Hover', 'Hover, mirrored'], initial: 0 };

/** Full is what the engine's card says. Steady is slow and even. */
const PACE = { label: 'Speed', names: ['Full', 'Steady'], initial: 0 };

const list: PartDef[] = [
  { id: 'beam', name: 'Beam', cat: 'frame', layer: 'solid', mass: 0.5, cells: [O], stretch: { min: 1, max: 15, initial: 5 }, shafts: [], paint: true,
    desc: 'The bones of everything. Axles slide through its holes and spin freely. Drag to stretch.' },
  { id: 'panel', name: 'Panel', cat: 'frame', layer: 'solid', mass: 0.8, cells: [[0, 0, -1], O, [0, 0, 1]], stretch: { min: 1, max: 11, initial: 3 }, shafts: [], paint: true,
    desc: 'A light deck, three studs wide. Drag to stretch.' },
  { id: 'wedge', name: 'Small slope', cat: 'body', old: true, layer: 'solid', mass: 0.3, cells: [O], shafts: [], paint: true, desc: 'For noses and tails: the air slips past a slope, but pushes on anything flat.' },
  { id: 'seat', name: 'Driver', cat: 'frame', layer: 'solid', mass: 1.2, cells: [O, Y], shafts: [], paint: true,
    desc: 'A duck with a licence. Whichever way the duck faces is forward.' },
  { id: 'lamp', name: 'Lamp', cat: 'frame', layer: 'solid', mass: 0.3, cells: [O], shafts: [], desc: 'Glows warm. Lovely after dusk.' },
  { id: 'ballast', name: 'Ballast', cat: 'frame', layer: 'solid', mass: 8, cells: [O], shafts: [], desc: 'A very heavy brick. Fixes wheelies and tippy cranes.' },
  { id: 'balloon', name: 'Balloon', cat: 'frame', layer: 'solid', mass: 0.4, cells: [O], shafts: [], paint: true, lift: 200,
    desc: 'Lifts about ten units of mass. Add propellers and you have an airship.' },
  { id: 'wing', name: 'Wing', cat: 'frame', layer: 'solid', mass: 0.3, cells: [[0, 0, -1], O, [0, 0, 1]], stretch: { min: 1, max: 11, initial: 5 }, shafts: [], paint: true, air: { chord: 3, curved: true, steers: false },
    desc: 'Lifts towards its curved side once air rushes across it. Long and narrow glides best. Upside down it presses a fast car onto the road. Drag to stretch.' },
  { id: 'flap', name: 'Flap', cat: 'frame', layer: 'solid', mass: 0.1, cells: [O], stretch: { min: 1, max: 11, initial: 3 }, shafts: [], paint: true, air: { chord: 1, curved: false, steers: true },
    desc: 'Tips by itself to steer through the air: R and F climb and dive, A and D bank and turn. Let go and it levels you out. Works best far from the middle.' },

  ...BODY,

  { id: 'single', name: 'Little single', cat: 'power', layer: 'solid', mass: 1.2, cells: box(1, 2), shafts: crank(1),
    engine: { torque: 24, speed: 32, reversible: false, hold: 2, sound: 'single' }, tune: PACE,
    desc: 'One cylinder, light enough for anything and weak enough to need gears. It has to rev, and only turns one way.' },
  { id: 'petrol', name: 'Petrol twin', cat: 'power', layer: 'solid', mass: 4, cells: box(2, 2), shafts: crank(2),
    engine: { torque: 160, speed: 32, reversible: false, hold: 8, sound: 'petrol' }, tune: PACE,
    desc: 'Lively and rev-happy, for motorbikes and light cars. A gearbox keeps it where it pulls best, and gives it reverse.' },
  { id: 'four', name: 'Four-cylinder', cat: 'power', layer: 'solid', mass: 7, cells: box(4, 2), shafts: crank(4),
    engine: { torque: 280, speed: 33, reversible: false, hold: 13, sound: 'four' }, tune: PACE,
    desc: 'The sensible one: long and narrow, with enough power for a fast car or a loaded one. Likes a gearbox.' },
  { id: 'v8', name: 'V8', cat: 'power', layer: 'solid', mass: 11, cells: box(3, 2, -1, 1), shafts: crank(3),
    engine: { torque: 500, speed: 34, reversible: false, hold: 20, sound: 'v8' }, tune: PACE,
    desc: 'Big, heavy and gloriously excessive, with a broad pull. Easily more than two tyres can hold. Only turns one way.' },
  { id: 'v12', name: 'Turbo V12', cat: 'power', layer: 'solid', mass: 26, cells: box(5, 2, -1, 1), shafts: crank(5),
    engine: { torque: 1000, speed: 34, reversible: false, hold: 38, sound: 'v12' }, tune: PACE,
    desc: 'A monster. Little happens until the turbos wake, then everything does. It weighs over half a tonne, so build the machine round it.' },
  { id: 'steam', name: 'Steam engine', cat: 'power', layer: 'solid', mass: 10, cells: box(4, 2), shafts: crank(4),
    engine: { torque: 480, speed: 8, reversible: true, hold: 100, sound: 'steam' }, tune: PACE,
    desc: 'Slow and enormously strong, forwards or backwards. No gearing needed to pull, but it will never be quick.' },

  // Electric motors: all their pull from standstill, both ways, and no gearbox. The E-motor and the big one have a small battery built in.
  { id: 'hubmotor', name: 'Hub motor', cat: 'electric', layer: 'solid', mass: 1, cells: [O], shafts: crank(1),
    engine: { torque: 80, speed: 24, reversible: true, hold: 50, sound: 'hub', packs: true, inWheel: true }, tune: PACE,
    desc: 'One for each wheel, and no axles, gears or differentials. Click the side of a beam or a steering hub, then put the wheel straight on the motor. Needs a Battery pack.' },
  { id: 'emotor', name: 'E-motor', cat: 'electric', layer: 'solid', mass: 2, cells: box(2, 1), shafts: crank(2),
    engine: { torque: 100, speed: 28, reversible: true, hold: 66, sound: 'electric' }, tune: PACE,
    desc: 'Full torque from standstill, runs both ways, holds still when idle. Small, light and happy with any gearing.' },
  { id: 'bigmotor', name: 'Big E-motor', cat: 'electric', layer: 'solid', mass: 6, cells: box(3, 2), shafts: crank(3),
    engine: { torque: 330, speed: 28, reversible: true, hold: 210, sound: 'bigelectric' }, tune: PACE,
    desc: 'Enormous pull the moment you press W, both ways, but it runs out of breath at the top. For heavy cars without a gearbox.' },
  { id: 'fastmotor', name: 'Fast E-motor', cat: 'electric', layer: 'solid', mass: 5, cells: box(3, 2), shafts: crank(3),
    engine: { torque: 220, speed: 40, reversible: true, hold: 120, sound: 'fast', packs: true }, tune: PACE,
    desc: 'Less pull than the big one, but it keeps going where other motors give up. For top speed, alone or on the same shaft as a petrol engine. Needs Battery packs.' },
  { id: 'twinmotor', name: 'Twin-rotor E-motor', cat: 'electric', layer: 'solid', mass: 20, cells: box(3, 2, -1, 1), shafts: crank(3),
    engine: { torque: 1500, speed: 20, reversible: true, hold: 900, sound: 'twinrotor', packs: true }, tune: PACE,
    desc: 'Two big rotors on one shaft. Pulls away harder than anything else, without a gearbox. For heavy machines, or one for each track. Hold it at several studs, and use gears from 24T up. Needs Battery packs.' },
  { id: 'racemotor', name: 'Racing motor', cat: 'electric', layer: 'solid', mass: 1, cells: [O], shafts: crank(1),
    engine: { torque: 60, speed: 60, reversible: true, hold: 12, sound: 'race', rotor: 0.1, fan: 0.15 }, tune: PACE,
    desc: 'Tiny, and it revs up in a blink, with a battery of its own. For the Racing propeller and fast quads. Only the wind of a propeller on its own shaft keeps it cool: turning wheels or gears alone it holds nearly everything back.' },
  { id: 'battery', name: 'Battery pack', cat: 'electric', layer: 'solid', mass: 4, cells: box(2, 1), shafts: [], supply: 140 / HP,
    desc: 'Goes anywhere on the machine, no wires. All packs together feed the Hub, Fast and Twin-rotor motors. More packs give more power and more weight, so put them low and where the wheels need grip. They never run flat.' },

  { id: 'axle', name: 'Axle', cat: 'drive', layer: 'axle', mass: 0.15, cells: [O], stretch: { min: 1, max: 15, initial: 3 }, shafts: [through()],
    desc: 'Carries rotation. Click a beam to push it through the hole, or the side of a T-box or gearbox to push it in, then drag to stretch.' },
  ...([[8, 'Small and quick. Joins 8T, 24T and 40T'], [16, 'Joins 16T, 32T and 48T: twice as slow with a 32T'], [24, 'The everyday big gear. Joins 8T, 24T and 40T'], [32, 'Joins 16T, 32T and 48T: a 16T turns it at half the speed'], [40, 'Huge. Great for torque. Joins 8T, 24T and 40T'], [48, 'The biggest. Joins 16T, 32T and 48T: a 16T turns it at a third of the speed']] as const).map(([t, d]): PartDef => ({
    id: `gear${t}`, name: `${t}T gear`, cat: 'drive', layer: 'spin', mass: (t / 16) ** 2 * 0.25 + 0.05, cells: [O], shafts: [through()], gear: { teeth: t, r: t / 16 },
    desc: `${d}. Click the rim of another gear to mesh with it, or an axle to thread it on.`,
  })),
  { id: 'chain', name: 'Chain', cat: 'drive', layer: 'link', mass: 0.1, cells: [O], shafts: [],
    desc: 'Links two gears or shafts that run side by side, near or far. Click one, then the other. Bare shafts get a gear.' },
  ...([[16, 'Two of them, on axles that cross, turn power round a corner', '. Click the teeth of another bevel to mesh with it, and press R for the other sides.'], [32, 'Twice the teeth of the small one', ', so driven by it, it turns half as fast and twice as strong. Click the teeth of another bevel to mesh.'], [48, 'The biggest bevel', ': three times slower and stronger when the 16T drives it, one and a half times with the 32T. Click the teeth of another bevel to mesh.']] as const).map(([t, d, more]): PartDef => ({
    id: `bevel${t}`, name: `${t}T bevel gear`, cat: 'drive', layer: 'spin', mass: (t / 16) ** 2 * 0.25 + 0.05, cells: [O], shafts: [through()], gear: { teeth: t, r: t / 16, kind: 'bevel' },
    desc: d + more,
  })),
  { id: 'screw', name: 'Worm screw', cat: 'drive', layer: 'spin', mass: 0.3, cells: [O], shafts: [through()], gear: { teeth: 1, r: 0.5, kind: 'worm' },
    desc: 'A gear with a single tooth, wound round its axle. One turn moves the gear beside it by one tooth, and that gear can never turn it back. Click the rim of an 8T, 24T or 40T gear.' },
  { id: 'corner', name: 'Corner box', cat: 'drive', layer: 'solid', mass: 0.8, cells: [O], corner: 10000, shafts: [through(), { cell: O, axis: Z, ports: [Z] }],
    desc: 'Bevel gears that take power off a shaft at a right angle. An axle can run through it one way.' },
  { id: 'tee', name: 'T-box', cat: 'drive', layer: 'solid', mass: 0.9, cells: [O], corner: 10000, shafts: [through(), { cell: O, axis: Z, ports: [Z, NZ] }],
    desc: 'A corner box that comes out on both sides, at the same speed. The two sides always turn together, so a wheel on each drives straight ahead. An axle can run through it one way, and holds far more than one that stops at its side.' },
  { id: 'heavytee', name: 'Heavy T-box', cat: 'drive', layer: 'solid', mass: 9, cells: box(3, 2, -1, 1).map(([x, y, z]): V3 => [x - 1, y, z]), corner: 30000,
    shafts: [{ cell: O, axis: X, ports: [] }, { cell: O, axis: Z, ports: [] }, ...wide(X, 0), ...wide(Z, 1)],
    desc: 'The partner of the Heavy gearbox: three times as strong as a T-box, and takes all that several V12s give in first gear. Push an axle in from every side, or right through. With one side left empty it is a corner box. Far too heavy for a small car.' },
  { id: 'diff', name: 'Differential', cat: 'drive', layer: 'solid', mass: 1, cells: [O],
    shafts: [through(), { cell: O, axis: Z, ports: [Z] }, { cell: O, axis: Z, ports: [NZ] }],
    desc: 'Splits power between two wheels so the outer one can turn faster in corners. Gears down 2:1. Drive goes in at a yellow side and comes out at the two orange ones.' },
  { id: 'lockdiff', name: 'Locking differential', cat: 'drive', layer: 'solid', mass: 1.3, cells: [O],
    shafts: [through(), { cell: O, axis: Z, ports: [Z] }, { cell: O, axis: Z, ports: [NZ] }], clutch: true, lock: true, channels: ['v', 'x', 'z'], tune: { label: 'Starts', names: ['Open', 'Locked'], initial: 0 },
    desc: 'One key locks both sides together, so a wheel in the air or in mud no longer takes all the drive. Unlock it for corners on firm ground, or the car pushes straight on. Gears down 2:1, in at yellow, out at orange.' },
  { id: 'twospeed', name: 'Two-speed gearbox', cat: 'drive', layer: 'solid', mass: 0.8, cells: [O], shafts: inOut(1), box: { gears: [0.4, 1], hold: 420, by: 'hand' },
    desc: 'Only one stud long and very light, for small electric cars: one gear to set off, one to go fast. No reverse, because electric motors turn both ways. Q and E shift. Too weak for big engines.' },
  { id: 'gearbox', name: 'Four-speed gearbox', cat: 'drive', layer: 'solid', mass: 1.6, cells: box(2, 1), shafts: inOut(2), box: { gears: GEARS.slice(1), back: GEARS[0], hold: 1500, by: 'hand' },
    desc: 'The all-rounder: small, light and sturdy, with reverse. Its gears are far apart, so the engine drops out of its best range at every shift. Q and E shift.' },
  { id: 'sixspeed', name: 'Six-speed gearbox', cat: 'drive', layer: 'solid', mass: 2.8, cells: box(2, 2), shafts: inOut(2), box: { gears: [1 / 3, 0.5, 0.7, 0.95, 1.25, 1.6], back: -1 / 3, hold: 1700, by: 'hand' },
    desc: 'Six gears close together keep a petrol engine where it pulls best, and the last one is taller. For fast cars. It needs a stud of room beside its shaft. Q and E shift.' },
  { id: 'heavybox', name: 'Heavy gearbox', cat: 'drive', layer: 'solid', mass: 10, cells: box(3, 2, -1, 1), shafts: inOut(3), box: { gears: [0.25, 0.36, 0.52, 0.74, 1.02, 1.4], back: -0.25, hold: 7500, by: 'hand' },
    desc: 'As big as a V8 and nearly as heavy. Takes the pull of several V12s, with six gears from very strong to very fast. Too much weight for a small car. Q and E shift.' },
  { id: 'autobox', name: 'Automatic gearbox', cat: 'drive', layer: 'solid', mass: 4, cells: box(3, 2), shafts: inOut(3), box: { gears: [1 / 3, 0.52, 0.78, 1.1, 1.5], back: -1 / 3, hold: 1500, by: 'self' },
    desc: 'Five gears, and it shifts by itself: up as you go faster, down for a hill. Stop and hold S for reverse. Q and E take over for a few seconds. Bigger and heavier than one you shift yourself.' },
  { id: 'lowrange', name: 'Low range box', cat: 'drive', layer: 'solid', mass: 2.4, cells: box(2, 1), shafts: inOut(2), box: { gears: [0.25, 1], hold: 4500, by: 'low' }, channels: ['x', 'v', 'z'], tune: { label: 'Starts', names: ['Low', 'Normal'], initial: 1 },
    desc: 'One key switches between normal and Low: a quarter of the speed with four times the pull, for mud, mountains and heavy loads. Works alone or together with any gearbox.' },
  { id: 'worm', name: 'Worm box', cat: 'drive', layer: 'solid', mass: 0.9, cells: [O], shafts: [{ ...through(), shut: true }, { cell: O, axis: Z, ports: [Z, NZ] }],
    desc: 'Gears down 24:1 at a right angle and resists being pushed back. Perfect for cranes.' },

  // Chains run on gears now. These stay for machines built before that.
  ...([[8, 'Small. Drive a bigger one with it for more torque'], [16, 'The everyday size'], [24, 'Three times slower when driven by an 8T'], [40, 'Huge. Great for torque']] as const).map(([t, d]): PartDef => ({
    id: `sprocket${t}`, name: `${t}T sprocket`, cat: 'drive', old: true, layer: 'spin', mass: (t / 16) ** 2 * 0.15 + 0.05, cells: [O], shafts: [through()], sprocket: { teeth: t, r: (t * PITCH) / (2 * Math.PI) + 0.08 },
    desc: `${d}. Put it on an axle or engine shaft, then join it to another with a chain.`,
  })),

  { id: 'hinge', name: 'Hinge', cat: 'joint', layer: 'solid', mass: 0.4, cells: [O], shafts: [], joint: 'hinge',
    desc: 'Lets whatever is on its yellow face swing freely, a quarter turn each way. Turn it to choose which way it bends.' },
  { id: 'link', name: 'Link', cat: 'joint', layer: 'link', mass: 0.3, cells: [O], shafts: [], paint: true, tune: { label: 'Ends', names: ['Automatic', 'Swivel every way', 'Fixed'], initial: 0 },
    desc: 'A solid bar between two holes, at any angle. Click one hole, then another. With pins it is a brace, a suspension arm or a steering rod. With fixed ends it never turns, and one bar holds two pieces as one.' },
  { id: 'shock', name: 'Shock absorber', cat: 'joint', layer: 'link', mass: 0.3, cells: [O], shafts: [], tune: { label: 'Stiffness', names: ['Very soft', 'Soft', 'Medium', 'Firm', 'Very firm'], initial: 2 },
    desc: 'A spring that settles gently. Click one part to hold, then another. It needs a hinge somewhere between them.' },
  { id: 'servo', name: 'Servo', cat: 'joint', layer: 'solid', mass: 0.8, cells: [O], shafts: [], joint: 'servo', channels: ['steer', 'a', 'b', 'c'], tune: { label: 'Turns up to', names: SERVO_ANGLES.map(a => `${a}°`), initial: 2 },
    desc: 'Turns its yellow face while you hold a key, then comes back to the middle. Point it up or down and build a wheel on it to steer.' },
  { id: 'ujoint', name: 'Universal joint', cat: 'joint', layer: 'axle', mass: 0.2, cells: [O], shafts: [{ cell: O, axis: X, ports: [NX] }, { cell: O, axis: X, ports: [X] }], bends: true,
    desc: 'Lets a shaft bend and still turn. Put it beside a hinge, in line with its pin, or use two in a row. It holds nothing up.' },
  { id: 'driveshaft', name: 'Drive shaft', cat: 'joint', layer: 'link', mass: 0.4, cells: [O], shafts: [],
    desc: 'Turns a wheel that moves up and down. Click one shaft, then another that points the same way. It bends and slides by itself, but holds nothing up.' },
  { id: 'clutch', name: 'Clutch', cat: 'joint', layer: 'solid', mass: 0.6, cells: [O], shafts: [{ cell: O, axis: X, ports: [NX] }, { cell: O, axis: X, ports: [X] }], clutch: true, channels: ['v', 'x', 'z'], tune: { label: 'Starts', names: ['Open', 'Joined'], initial: 1 },
    desc: 'Goes between two shafts. One key joins them so they turn as one, or lets them turn apart.' },
  { id: 'freewheel', name: 'Freewheel', cat: 'joint', layer: 'solid', mass: 0.5, cells: [O], shafts: [{ cell: O, axis: X, ports: [NX] }, { cell: O, axis: X, ports: [X] }], clutch: true, oneway: true, channels: ['z', 'x', 'v'], tune: { label: 'Starts', names: ['Open', 'Locked'], initial: 0 },
    desc: 'Goes behind an engine, with the arrow pointing away from it. W gets through, but when the far side turns faster it runs ahead freely, so a slow motor never holds a fast car back. One key locks it, for driving backwards. With nothing on its yellow side it keeps a winch or a mill from running back.' },

  ...WHEEL_PARTS,
  { id: 'track', name: 'Track', cat: 'motion', layer: 'link', mass: 0, cells: [O], shafts: [], tune: { label: 'Width', names: ['Normal', 'Wide', 'Extra wide', 'Huge'], initial: 0 },
    desc: 'Click a wheel and it goes round all wheels in that line. It grips on sand and mud, and it climbs, but it is heavy and slower on the road. To steer with A and D, put a differential between two tracks, or a motor on each.' },
  { id: 'steer', name: 'Steering hub', cat: 'motion', layer: 'solid', mass: 0.8, cells: [O], shafts: [through()], hub: { steer: true, soft: true },
    desc: 'Sprung, and steers with A and D. A shaft can pass through it for front-wheel drive.' },
  { id: 'spring', name: 'Spring hub', cat: 'motion', layer: 'solid', mass: 0.8, cells: [O], shafts: [through()], hub: { steer: false, soft: true },
    desc: 'Soft suspension for whatever wheel is mounted on its outer side.' },
  { id: 'turn', name: 'Turntable', cat: 'motion', layer: 'solid', mass: 1.2, cells: [O], shafts: [{ cell: O, axis: X, ports: [NX] }], joint: 'turn',
    desc: 'Turns whatever you build on its yellow face. Drive it from the other end.' },
  { id: 'slide', name: 'Actuator', cat: 'motion', layer: 'solid', mass: 1.4, cells: box(2, 1), shafts: [{ cell: O, axis: X, ports: [NX] }], joint: 'slide',
    desc: 'Pushes whatever is on its yellow face outwards as its shaft turns.' },
  ...GEAR_PARTS,
  { id: 'prop', name: 'Propeller', cat: 'motion', layer: 'spin', mass: 0.5, cells: [O], shafts: [through()], prop: { r: 1.5, screw: 0.9, bite: 0.6, rub: 0.02, tip: 46 }, tune: BLADES, desc: 'Turns spin into thrust along its axle. Its pitch is like a gear: blades for climbing pull hard but run out of speed, blades for speed are slow to get going. The air also twists the machine the other way; a second one with mirrored blades evens that out.' },
  { id: 'propL', name: 'Big propeller', cat: 'motion', layer: 'spin', mass: 1, cells: [O], shafts: [through()], prop: { r: 2.5, screw: 0.85, bite: 0.5, rub: 0.03, tip: 72 }, tune: BLADES, desc: 'Pushes far harder, but only a strong engine can keep it spinning, and it twists the machine far harder too.' },
  { id: 'propR', name: 'Racing propeller', cat: 'motion', layer: 'spin', mass: 0.2, cells: [O], shafts: [through()], prop: { r: 0.95, screw: 0.54, bite: 0.35, rub: 0.004, tip: 260, grab: 0.3 }, tune: BLADES, desc: 'Small and narrow, for a Racing motor: it loves to rev, and still pulls where others have run out of speed. It lifts much less for its power than a broad propeller, so it is no good for carrying things.' },
  { id: 'pilot', name: 'Flight controller', cat: 'motion', layer: 'solid', mass: 0.4, cells: [O], shafts: [], channels: ['a', 'b', 'c'], tune: { label: 'Propeller blades', names: ['Sets them for you', 'Leaves them alone'], initial: 0 },
    desc: 'Makes a machine with propellers that point up fly like a drone. Give each propeller, or each pair, a motor of its own, three or more in all. It keeps the machine level and steers by giving every motor just the power it needs. Choose how it flies with 1 to 4, from Hold, which stays where it is, to Acro, which rolls and loops. On a rocket it turns the nose high up, where fins do nothing: W, A, S and D move it, and it stays where you leave it.' },
  { id: 'magnet', name: 'Magnet', cat: 'motion', layer: 'solid', mass: 0.6, cells: [O], shafts: [], magnet: true,
    desc: 'Press C near something loose to pick it up, and again to let go. Facing down it dangles its load; any other way it holds firm.' },

  ...WORK_PARTS,

  ...GUN_PARTS, ...ROCKET_PARTS,
];

export const PARTS: Record<string, PartDef> = Object.fromEntries(list.map(p => [p.id, p]));
export const PART_LIST = list;

/** A part's name in the middle of a sentence: "16T gear", "petrol twin". */
export const called = (id: string) => PARTS[id].name.replace(/(?<!\d)[A-Z](?!\d|-b)/g, c => c.toLowerCase());
/** Either kind of differential: shaft 0 takes the drive in, shafts 1 and 2 hand it out. */
export const isDiff = (id: string) => id === 'diff' || id === 'lockdiff';
/** Which shaft of a part this entry in its `shafts` belongs to. */
export const shaftAt = (def: PartDef, k: number) => (def.engine || def.wheel ? 0 : def.shafts[k].of ?? k);
/** Boxes that take power round a corner at the same speed: shaft 0 goes through, shaft 1 comes out at the side. */
export const isCorner = (id: string) => !!PARTS[id].corner;
const SPLITS = ['tee', 'diff', 'lockdiff'], MOTORS = ['bigmotor', 'fastmotor'], SHIFTS = list.filter(p => p.box && p.box.by !== 'low').map(p => p.id);
/** A gearbox that Q and E or it itself shifts, so not the low range box. */
export const isShift = (id: string) => SHIFTS.includes(id);
/** Parts that can stand in for one another: boxes with the same sides in the same places, two motors of the same size, and gearboxes, which are in line but not all as big. Empty for everything else. */
export const swapsOf = (id: string): string[] => (SPLITS.includes(id) ? SPLITS : MOTORS.includes(id) ? MOTORS : isShift(id) ? SHIFTS : []);
/** What one turn at the near end of a gearbox does to the end with the arrow. Gear 0 is reverse, and one with fewer gears stays in its highest. */
export const ratioOf = (b: BoxSpec, gear: number) => (gear < 1 ? b.back ?? b.gears[0] : b.gears[Math.min(gear, b.gears.length) - 1]);
/** Teeth of a wheel a chain can run on: an ordinary gear or an old sprocket. */
export const toothed = (id: string): number | undefined => (PARTS[id].gear?.kind || PARTS[id].gear?.ring ? undefined : PARTS[id].gear?.teeth ?? PARTS[id].sprocket?.teeth);
/** The same kind of wheel in every size, small to big. Empty for parts that have only one. */
export const sizesOf = (id: string): string[] => (isNozzle(id) ? ROCKET_STEPS.nozzle : PARTS[id]?.wheel ? wheelSizes(id) : PARTS[id] && toothed(id) ? list.filter(p => !!p.gear === !!PARTS[id].gear && toothed(p.id)).map(p => p.id) : []);

export const PALETTE = ['#d9483b', '#f2b632', '#4f9d69', '#3d7ea6', '#f4efe3', '#3b4148', '#e8863a', '#8c6bb1'];

export function cellsOf(def: PartDef, n: number, high = 1, wide = 1): V3[] {
  if (def.shape) return model(def.shape.kind, [n, high, wide]).cells;
  if (!def.stretch) return def.cells;
  const out: V3[] = [];
  for (let i = 0; i < n; i++) for (const c of def.cells) out.push([c[0] + i, c[1], c[2]]);
  return out;
}

/** Everything about an orientation that matters to the machine; used to skip duplicate rotations and to mirror. */
export function signature(def: PartDef, rot: number, mirrorZ = false): string {
  const R = ROTS[rot];
  const f = (v: V3): V3 => { const o = apply(R, v); return mirrorZ ? [o[0], o[1], -o[2]] : o; };
  if (def.shape) return stance(def.shape.kind, f(X), f(Y), f(Z)) + (def.faces ? key(f(X)) : '');
  // Which way along its length a surface was stretched makes no difference to it.
  if (def.air) return `axis${axisOf(f(X))}` + (def.air.curved ? 'y' + key(f(Y)) : `up${axisOf(f(Y))}`);
  if (def.rack) return `axis${axisOf(f(X))}y${key(f(Y))}`; // teeth run both ways
  const symmetric = def.layer !== 'solid' || def.id === 'beam' || isBarrel(def.id);
  if (symmetric) return `axis${axisOf(f(X))}` + (def.wheel && def.cells.length > 1 ? key(f(X)) : ''); // a broad wheel lies on one side of its first stud
  const s: string[] = [];
  const span = def.stretch ? cellsOf(def, 2) : def.cells;
  for (const c of span) s.push('c' + key(f(c)));
  def.shafts.forEach((h, k) => { const i = shaftAt(def, k); for (const p of h.ports) s.push(`p${isDiff(def.id) ? Math.min(i, 1) : def.clutch && !def.oneway ? 0 : i}` + key(f(h.cell)) + '|' + key(f(p))); });
  if (def.joint || def.hub || def.box) s.push('x' + key(f(X)));
  if (def.magnet || def.faces) s.push('x' + key(f(X)));
  if (def.joint === 'hinge' || def.id === 'rail' || def.glides) s.push('z' + axisOf(f(Z)));
  if (def.hub || def.engine || ['seat', 'lamp', 'wedge'].includes(def.id)) s.push('y' + key(f(Y)));
  if (['seat', 'lamp', 'wedge'].includes(def.id)) s.push('x' + key(f(X)));
  return [...new Set(s)].sort().join(';');
}

const cycles = new Map<string, number[]>();
/** The order the ways round are listed in for solid parts: a quarter turn at a time while upright, then stood on end, then rolled over. */
const TURNS = (() => {
  const all = ROTS.map((_, i) => i), flat = [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1]].map(d => all.find(i => key(ROTS[i][0]) === key(d as V3) && ROTS[i][1][1] === 1)!), ends = [1, -1].map(s => all.find(i => ROTS[i][0][1] === s)!);
  return [...new Set([...flat, ...ends, ...all])];
})();
/** Every way round that makes a difference. */
export function orientations(def: PartDef): number[] {
  let c = cycles.get(def.id);
  if (!c) {
    const seen = new Set<string>();
    c = [];
    for (const i of def.layer === 'solid' && def.id !== 'beam' && !isBarrel(def.id) ? TURNS : ROTS.keys()) {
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
