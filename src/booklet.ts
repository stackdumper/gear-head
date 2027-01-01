import { WHEEL_PARTS } from './wheelparts.ts';
import type { V3 } from './math.ts';
import { add, axisOf, key } from './math.ts';
import type { PartSpec } from './build.ts';
import { Build, cells, defOf, dirOf, meshes, mirrored } from './build.ts';
import { signature } from './parts.ts';
import { isTrack, rollersOf } from './track.ts';
import { form } from './body.ts';
import { isFixed } from './link.ts';

/**
 * Turns any machine into building instructions, a few matching parts at a time.
 * Progress is read off the bench rather than counted, so undo, removing a part or reloading all just work.
 */
export interface Step { parts: PartSpec[]; say: string }

const SIDES: V3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const where = (p: PartSpec) => cells(p).map(key).sort().join(' ');
/** Same part in the same place; colour and controls do not matter. */
export const same = (a: PartSpec, b: PartSpec) => defOf(a).shape ? a.id === b.id && form(a) === form(b) : a.id === b.id && a.n === b.n && where(a) === where(b) &&
  (defOf(a).layer !== 'solid' || a.id === 'beam' ? axisOf(dirOf(a)) === axisOf(dirOf(b)) || a.n * defOf(a).cells.length === 1 && a.id === 'beam' : signature(defOf(a), a.rot) === signature(defOf(b), b.rot));

/** Said the first time a part turns up. */
const FIRST: Record<string, string> = {
  beam: 'Beams that touch hold on to each other.',
  axle: 'It slides through the hole and can spin there.',
  gear8: 'A small gear turns fast but is easy to stop.',
  gear24: 'Small gear drives big gear: a third of the speed, three times the pull.',
  gear40: 'Next to an 8 tooth gear this gives five times the pull.',
  gear32: 'Next to a 16 tooth gear it turns at half the speed and pulls twice as hard.', gear48: 'Next to a 16 tooth gear it turns at a third of the speed.', bevel48: 'Driven by the small bevel, it turns at a third of the speed.',
  rack: 'A gear on its teeth pushes it to and fro. It must be free to slide.', guide: 'The rack slides on its yellow side, and stops where its teeth end.', slew: 'Its underside is bolted down, and all that stands on its yellow top turns together.', helm: 'It turns its shaft as far as you hold the key, then comes back.',
  bevel16: 'Two of these turn power round a corner.', bevel32: 'Driven by the small bevel, it turns half as fast and twice as strong.', screw: 'One turn of the worm moves the gear by a single tooth, and the gear can never turn it back.',
  diff: 'It lets the outer wheel turn faster in a corner, and gears down 2 to 1.',
  lockdiff: 'Like a differential, until you lock it with its key. Then both sides turn as one.',
  twospeed: 'Power goes in at the yellow end and comes out where the arrow points. Shift with Q and E.', gearbox: 'The arrow shows which end power comes out of. Shift with Q and E.', sixspeed: 'Power goes in at the yellow end and comes out where the arrow points. Shift with Q and E.', heavybox: 'Strong enough for anything. Power goes in at the yellow end and comes out at the orange one. Shift with Q and E.', autobox: 'It shifts by itself. Power goes in at the yellow drum and comes out where the arrow points. Stop and hold S for reverse.', lowrange: 'Its key puts it into Low: a quarter of the speed and four times the pull. The arrow shows where power comes out.',
  corner: 'This takes power round a corner.', tee: 'Power goes in at the end and comes out on both sides, which always turn together.', heavytee: 'Strong enough for anything. Power goes in at yellow and comes out at orange, on both sides. Axles can go right into it.', worm: 'Very slow and very strong, and the load cannot push it back.',
  emotor: 'It has a shaft at each end, and both of them turn.', petrol: 'It has a shaft at each end, and both turn the same way.', v8: 'It has a shaft at each end. Hold on.', bigmotor: 'It has a shaft at each end, and pulls hard from the first moment.', hubmotor: 'Its shaft comes out on both sides, so the wheel goes straight onto it.', fastmotor: 'It has a shaft at each end, and needs no gearbox.', racemotor: 'Its shaft comes out on both sides. The propeller goes straight onto it, and keeps it cool.', twinmotor: 'It has a shaft at each end. Whatever holds it has to be strong.', battery: 'It feeds the motors from wherever it sits, without wires. Low down is best.', single: 'Its shaft comes out on both sides. It needs a small gear on a big one to get anything moving.', four: 'It has a shaft at each end. A gearbox gets the best out of it.', v12: 'It has a shaft at each end. Make sure whatever it turns is well held.', steam: 'Slow and strong enough to need no gears.',
  steer: 'The wheel goes on its outer side. A and D will steer it.', spring: 'The wheel goes on its outer side, and the shaft passes straight through.',
  wheelS: 'It pops onto the end of the shaft.', wheelM: 'It pops onto the end of the shaft.', wheelL: 'It pops onto the end of the shaft.',
  ...Object.fromEntries(WHEEL_PARTS.filter(p => !['wheelS', 'wheelM', 'wheelL'].includes(p.id)).map(p => [p.id, p.cells.length > 1 ? 'It pops onto the shaft and reaches outwards from there.' : 'It pops onto the end of the shaft.'])),
  turn: 'Whatever touches the yellow face will turn with it.', slide: 'Whatever touches the yellow face will be pushed outwards.',
  chain: 'It runs over the teeth at both ends, so both shafts turn the same way.', prop: 'It pushes the machine along when the shaft spins.', propL: 'It needs a strong engine to keep it spinning.', propR: 'It goes straight onto a Racing motor.',
  track: 'It goes round all wheels in line. The one the engine turns drives it, and the rest carry the weight.',
  seat: 'Whichever way the duck faces is forward.', lamp: 'It lights the way after dusk.', ballast: 'Heavy, to keep the other end from tipping.', balloon: 'It lifts about ten units of mass.',
  hinge: 'The yellow face folds up and down, so whatever you put on it becomes an arm.', shock: 'It holds the arm up and gives when the wheel hits a bump.',
  link: 'It turns on a pin at each end. A few of these together make an arm that moves up and down and still keeps the wheel upright.', driveshaft: 'It bends at both ends, so the wheel can move up and down and still be driven.',
  fixed: 'Its ends are bolted on and never turn, so one bar holds the two pieces as one.',
  servo: 'Its yellow face turns as far as you hold the key, then comes back. That makes it steer.', clutch: 'Joined, both shafts turn as one. Open, each goes its own way.', freewheel: 'The engine goes on its yellow side and the arrow points to the wheels. It drives them, but they can run ahead of it.',
  ujoint: 'It passes turning on where the machine bends, so the wheel can move and still be driven.',
  magnet: 'Press C to pick something up and again to let go.', wing: 'It lifts once air rushes over it.', flap: 'It tips to steer you through the air.', panel: 'A light deck.', wedge: 'The air slips past it.',
  slope: 'The longer and flatter it is, the easier the air slips past.', slopeout: 'It carries a slope on round the corner.', slopein: 'It fills the valley where two slopes meet.', curve: 'Round, so the air follows it.', dome: 'It carries a curve on round the corner.',
  block: 'A closed box: stiff, light and full of air.', plate: 'It lies flat against what it is put on.', window: 'It lies flat against what it is put on, and you can see through it.', tube: 'A long round body.',
};

function touching(p: PartSpec, near: Map<string, PartSpec>, all: PartSpec[]) {
  if (cells(p).some(c => near.has(key(c)) || SIDES.some(d => near.has(key(add(c, d)))))) return true;
  return !!defOf(p).gear && all.some(q => meshes(p, q));
}

const kind = (p: PartSpec) => (isFixed(p) ? 'fixed' : p.id);

export function instructions(parts: PartSpec[]): Step[] {
  const left = [...parts], done = new Build(), near = new Map<string, PartSpec>(), steps: Step[] = [], met = new Set<string>();
  const put = (p: PartSpec) => { done.place([p]); for (const c of cells(p)) near.set(key(c), p); left.splice(left.indexOf(p), 1); };
  /** A track goes on last, round all of its wheels. */
  const waits = (p: PartSpec) => isTrack(p) && rollersOf(p, parts).some(r => left.includes(r));
  while (left.length) {
    // The earliest part that touches what is already there; the author's order breaks ties.
    const p = left.find(q => (!near.size || touching(q, near, done.parts)) && !waits(q) && !done.blocked(q)) ?? left.find(q => !waits(q) && !done.blocked(q));
    if (!p) break;
    const group = [p]; put(p);
    const twin = mirrored(p);
    for (const q of [...left]) if (group.length < 4 && kind(q) === kind(p) && q.n === p.n && (same(q, twin) || group.some(g => same(q, mirrored(g))) || touching(q, near, done.parts)) && !done.blocked(q)) { group.push(q); put(q); }
    steps.push({ parts: group, say: met.has(kind(p)) ? '' : FIRST[kind(p)] ?? defOf(p).desc }); met.add(kind(p));
  }
  return steps;
}

/** Which step the bench is up to, and what is still missing from it. */
export function progress(steps: Step[], bench: PartSpec[]): { step: number; missing: PartSpec[] } {
  const at = new Map<string, PartSpec[]>();
  for (const p of bench) { const k = p.id + where(p); at.set(k, [...(at.get(k) ?? []), p]); }
  for (let i = 0; i < steps.length; i++) { const missing = steps[i].parts.filter(p => !(at.get(p.id + where(p)) ?? []).some(q => same(p, q))); if (missing.length) return { step: i, missing }; }
  return { step: steps.length, missing: [] };
}
