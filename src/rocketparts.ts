import type { Channel } from './build.ts';
import { WAITS } from './gunparts.ts';
import type { V3 } from './math.ts';
import type { PartDef } from './parts.ts';

/** What the parts of a rocket are, with all their figures. How they work is in rockets.ts, how they look in rocketview.ts, and what the bench says about them in rocketfacts.ts. */
const O: V3 = [0, 0, 0];
/** Every stud of a block this long and wide, with its middle row at 0. */
const block = (long: number, wide: number): V3[] => { const out: V3[] = [], e = (wide - 1) / 2; for (let x = 0; x < long; x++) for (let y = -e; y <= e; y++) for (let z = -e; z <= e; z++) out.push([x, y, z]); return out; };
/** Each family from the first step to the last. */
export const ROCKET_STEPS = { tank: ['tank', 'widetank'], nozzle: ['smallnozzle', 'nozzle', 'bignozzle', 'hugenozzle'], booster: ['booster'], warhead: ['warhead', 'bigwarhead'] };
export const isNozzle = (id: string) => ROCKET_STEPS.nozzle.includes(id), isTank = (id: string) => ROCKET_STEPS.tank.includes(id), isBooster = (id: string) => id === 'booster', isWarhead = (id: string) => ROCKET_STEPS.warhead.includes(id), isMotor = (id: string) => isNozzle(id) || isBooster(id);

/** What a full stud of tank weighs, a cube of it, and how much of that is fuel. The same for a solid booster, whose fuel is heavier. */
export const FULL = { tank: 0.7, booster: 1 }, FUEL = { tank: 0.56, booster: 0.85 };
/** `speed` is how fast its flame comes out: the higher, the more push it gets out of the same fuel. Thrust divided by it is the fuel it burns in a second. */
export const NOZZLES: Record<string, { thrust: number; speed: number; wide: number; long: number }> = {
  smallnozzle: { thrust: 145, speed: 500, wide: 1, long: 1 }, nozzle: { thrust: 340, speed: 400, wide: 1, long: 1 }, bignozzle: { thrust: 2600, speed: 400, wide: 3, long: 2 }, hugenozzle: { thrust: 8000, speed: 400, wide: 5, long: 3 },
};
/** A solid burns along a hole through its whole length, so a longer one has more that burns at once: it pushes harder, and still burns a little longer. All of it times its thickness squared. */
export const SOLID = { /** thrust of one that is one stud thick, however short */ thrust: 96, /** and for each stud of length */ more: 48, /** push times seconds that are in each stud */ total: 210 };
/** `power` is the size of the blast next to that of an explosive shell. `knock` is how hard something has to run into it while it stands still. */
export const WARHEADS: Record<string, { power: number; knock: number }> = { warhead: { power: 1, knock: 60 }, bigwarhead: { power: 3, knock: 200 } };
export const MOUNTS = ['Fixed', 'Swivels, keeps it upright', 'Swivels on the keys'];
const KEYS: Channel[] = ['x', 'fire', 'v', 'z'], OFF = { label: 'Goes off', names: ['On a hard knock, or its key', 'Only on its key'], initial: 0 }, HOLDS = ' Keys R and F open and close it, and it stays where you leave it. On top of another stage it lights by itself once that is empty.';
const nozzle = (id: string, name: string, mass: number, desc: string): PartDef => ({ id, name, cat: 'rocket', layer: 'solid', mass, cells: block(NOZZLES[id].long, NOZZLES[id].wide), shafts: [], faces: true, channels: ['a', 'b', 'c', 'drive', 'on'], tune: { label: 'Mount', names: MOUNTS, initial: 0 }, desc });

export const ROCKET_PARTS: PartDef[] = [
  { id: 'tank', name: 'Fuel tank', cat: 'rocket', layer: 'solid', mass: FULL.tank, cells: [O], stretch: { min: 1, max: 15, initial: 5 }, shape: { kind: 'round', high: 1, wide: 1, size: [1, 1], only: [1] }, shafts: [], paint: true,
    desc: 'Fuel for nozzles. Every tank that hangs together with a nozzle feeds it, through beams and hinges too. Only a Release, or the mouth of a nozzle, shuts it off. It is heavy when full, and gets lighter as it empties. Drag to stretch.' },
  { id: 'widetank', name: 'Wide tank', cat: 'rocket', layer: 'solid', mass: FULL.tank, cells: [O], stretch: { min: 1, max: 15, initial: 5 }, shape: { kind: 'round', high: 5, wide: 5, size: [3, 3], only: [3, 5] }, shafts: [], paint: true,
    desc: 'Three or five studs thick: nine or twenty-five times the fuel of a thin one, for rockets that go high. A full one goes up with a bang when it is hit hard. An empty one does not.' },
  nozzle('smallnozzle', 'Small nozzle', 0.25, `Pushes gently towards its yellow end, and sips its fuel. For hovering, small planes and light rockets.${HOLDS}`),
  nozzle('nozzle', 'Nozzle', 0.5, `Pushes more than twice as hard as the small one, and drinks faster. One lifts a long tank, or a short one with a Ballast on top.${HOLDS}`),
  nozzle('bignozzle', 'Big nozzle', 4.5, `As strong as eight of the usual ones, for a Wide tank. It lifts a small car.${HOLDS}`),
  nozzle('hugenozzle', 'Huge nozzle', 14, `Five studs wide, and three times as strong as the big one. It lifts a heavy truck, and empties even a large tank in seconds, so bring much fuel.${HOLDS}`),
  { id: 'booster', name: 'Solid booster', cat: 'rocket', layer: 'solid', mass: FULL.booster, cells: [O], stretch: { min: 1, max: 15, initial: 4 }, shape: { kind: 'round', high: 5, wide: 5, size: [1, 1], only: [1, 3, 5] }, shafts: [], faces: true, channels: KEYS, tune: { label: 'Lights', names: WAITS.map(t => (t ? `${t} s later` : 'At once')), initial: 0 },
    desc: 'Tank and nozzle in one, and strong. Once lit it cannot be stopped. A thicker one pushes much harder. A longer one pushes harder too, and burns a little longer. At the end the flame comes out at its yellow front and lights what is there: the next booster, a nozzle, a parachute, or a warhead.' },
  { id: 'nosecone', name: 'Nose cone', cat: 'rocket', layer: 'solid', mass: 0.3, cells: [O], stretch: { min: 1, max: 8, initial: 2 }, shape: { kind: 'cone', high: 5, wide: 5, size: [1, 1], only: [1, 3, 5] }, shafts: [], paint: true,
    desc: 'Lets the air slip past, so that everything behind it goes faster and further, and its weight up there keeps a rocket steadier. It takes the thickness of what you put it on.' },
  { id: 'chute', name: 'Parachute', cat: 'rocket', layer: 'solid', mass: 0.3, cells: [O], shafts: [], faces: true, channels: ['v', 'x', 'z', 'fire'], tune: { label: 'Opens', names: ['By itself, on the way down', 'Only on its key'], initial: 0 },
    desc: 'Brings a spent rocket down gently. It opens by itself near the ground, or on its key, and the key lets go of it again. Heavy things need more than one.' },
  { id: 'warhead', name: 'Warhead', cat: 'rocket', layer: 'solid', mass: 1, cells: [O], shafts: [], faces: true, channels: ['z', 'x', 'v', 'fire'], tune: OFF,
    desc: 'The nose of a rocket, or a bomb to let go of. It goes off when it hits something hard, or when you press its key, about as hard as an explosive shell. Bumps on the way are too soft for that, but do not drive into a wall with it.' },
  { id: 'bigwarhead', name: 'Big warhead', cat: 'rocket', layer: 'solid', mass: 5, cells: block(2, 3), shafts: [], faces: true, channels: ['z', 'x', 'v', 'fire'], tune: OFF,
    desc: 'As wide as a Wide tank, and three times the blast of the small one. Be somewhere else.' },
  { id: 'fin', name: 'Fin', cat: 'rocket', layer: 'solid', mass: 0.1, cells: [O], stretch: { min: 1, max: 5, initial: 1 }, shafts: [], paint: true, air: { chord: 1, curved: false, steers: false },
    desc: 'Keeps a rocket pointing the way it flies. Without them it wobbles and leans over. Put one on each of the four sides, right at the back. A thick rocket gets longer ones by itself. Unlike a Flap it never moves.' },
];

/** The parts that a rocket is made of in one line, whichever way they point. */
export const inRocket = (id: string) => isMotor(id) || isTank(id) || isWarhead(id) || id === 'nosecone' || id === 'chute';
export const wideOf = (p: { id: string; wide?: number }) => p.wide ?? NOZZLES[p.id]?.wide ?? (p.id === 'bigwarhead' ? 3 : 1);
export const longOf = (id: string, n: number) => (NOZZLES[id]?.long ?? (id === 'bigwarhead' ? 2 : ['warhead', 'chute'].includes(id) ? 1 : n));
