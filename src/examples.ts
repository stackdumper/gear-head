import type { V3 } from './math.ts';
import { ROTS, eq } from './math.ts';
import type { PartSpec } from './build.ts';
import { Build, mirrored, spec } from './build.ts';

const D: Record<string, V3> = { x: [1, 0, 0], '-x': [-1, 0, 0], y: [0, 1, 0], '-y': [0, -1, 0], z: [0, 0, 1], '-z': [0, 0, -1] };
export const face = (x: string, y = x.endsWith('y') ? 'x' : 'y') => ROTS.findIndex(r => eq(r[0], D[x]) && eq(r[1], D[y]));

type Opt = Partial<PartSpec> & { up?: string };
const at = (id: string, x: number, y: number, z: number, dir = 'x', { up, ...o }: Opt = {}) => spec(id, [x, y, z], face(dir, up), o);
const pair = (p: PartSpec) => [p, mirrored(p)];
const chain = (x: number, y: number, z: number, dir: string, to: V3) => at('chain', x, y, z, dir, { to });
const RED = 0, YELLOW = 1, GREEN = 2, BLUE = 3, CREAM = 4, DARK = 5, ORANGE = 6;

const buggy = (c: number) => [
  ...pair(at('beam', -4, 1, 2, 'x', { n: 9, color: c })),
  at('beam', 4, 1, -1, 'z', { n: 3, color: c }), at('beam', 2, 1, -1, 'z', { n: 3, color: DARK }), at('beam', -4, 1, -1, 'z', { n: 3, color: c }),
  at('beam', 1, 1, -1, 'z', { n: 3, color: DARK }), at('beam', 1, 2, 0, 'y', { n: 1, color: DARK }), at('beam', -3, 1, 0, 'x', { n: 1, color: DARK }),
  at('emotor', 0, 3, 0), at('gear8', -1, 3, 0), at('gear24', -1, 1, 0), at('diff', -2, 1, 0),
  ...pair(at('axle', -2, 1, 1, 'z', { n: 2 })), ...pair(at('spring', -2, 1, 3, 'z')), ...pair(at('wheelM', -2, 1, 4, 'z')),
  ...pair(at('steer', 3, 1, 3, 'z')), ...pair(at('wheelM', 3, 1, 4, 'z')),
];

/** A leading arm on a hinge, a shock from the tower down to it, and a servo at its tip that turns the wheel. */
const homemadeFront = (c: number) => [
  ...pair(at('beam', 0, 2, 2, 'y', { n: 3, color: c })), ...pair(at('hinge', 0, 2, 3)), ...pair(at('beam', 1, 2, 3, 'x', { n: 2, color: DARK })),
  ...pair(at('servo', 3, 2, 3, '-y')), ...pair(at('beam', 3, 1, 3, 'x', { n: 1, color: DARK })), ...pair(at('wheelM', 3, 1, 4, 'z')),
  ...pair(at('shock', 0, 4, 2, 'x', { to: [2, -2, 1], tune: 3 })),
];

/** Eight cabins round a wheel. Each hangs from a turntable that nothing drives, so it always finds its own way up. */
const CABINS: [number, number][] = [[6, 0], [4, 4], [0, 6], [-4, 4], [-6, 0], [-4, -4], [0, -6], [4, -4]];
const cabin = ([x, y]: [number, number], i: number) => [
  at('turn', x, 10 + y, 1, 'z'), at('beam', x - 1, 10 + y, 2, 'x', { n: 3, color: [RED, YELLOW, GREEN, BLUE][i % 4] }), at('seat', x, 8 + y, 2, 'x', { color: [YELLOW, BLUE, RED, ORANGE][i % 4] }),
];

const SETS: { name: string; blurb: string; parts: PartSpec[]; show?: boolean }[] = [
  { name: 'First Buggy', blurb: 'A motor, two gears, a differential, and a magnet on the nose. Start here.', parts: [
    ...buggy(RED), at('seat', 2, 2, 0, 'x', { color: BLUE }), ...pair(at('lamp', 4, 2, 1)),
    ...pair(at('beam', -4, 2, 1, 'y', { n: 1, color: RED })), at('panel', -4, 3, 0, 'x', { n: 1, color: CREAM }),
    at('magnet', 5, 1, 0),
  ] },
  { name: 'Homemade Buggy', blurb: 'The First Buggy again, but its front suspension and steering are built from hinges, shocks and servos.', parts: [
    ...pair(at('beam', -4, 1, 2, 'x', { n: 6, color: RED })), at('beam', -4, 1, -1, 'z', { n: 3, color: RED }), at('beam', 1, 1, -1, 'z', { n: 3, color: DARK }),
    at('beam', 2, 1, 0, 'x', { n: 2, color: DARK }), at('beam', 4, 1, -1, 'z', { n: 3, color: RED }), at('beam', 1, 2, 0, 'y', { n: 1, color: DARK }), at('beam', -3, 1, 0, 'x', { n: 1, color: DARK }),
    at('emotor', 0, 3, 0), at('gear8', -1, 3, 0), at('gear24', -1, 1, 0), at('diff', -2, 1, 0), ...pair(at('axle', -2, 1, 1, 'z', { n: 4 })), ...pair(at('wheelM', -2, 1, 4, 'z')),
    at('seat', 2, 2, 0, 'x', { color: BLUE }), ...pair(at('lamp', 4, 2, 1)), ...pair(at('beam', -4, 2, 1, 'y', { n: 1, color: RED })), at('panel', -4, 3, 0, 'x', { n: 1, color: CREAM }), at('magnet', 5, 1, 0),
    ...homemadeFront(RED),
  ] },
  { name: 'Diff Lock Buggy', blurb: 'One back wheel spinning uselessly? Press V. A clutch and four gears lock the differential.', parts: [
    ...pair(at('beam', -5, 1, 2, 'x', { n: 7, color: GREEN })), at('beam', -5, 1, -1, 'z', { n: 3, color: GREEN }), at('beam', -4, 1, 0, 'x', { n: 1, color: DARK }),
    at('beam', 0, 1, -1, 'z', { n: 3, color: DARK }), at('beam', 1, 1, 0, 'x', { n: 3, color: DARK }), at('beam', 4, 1, -1, 'z', { n: 3, color: GREEN }), at('beam', 0, 2, 0, 'y', { n: 1, color: DARK }),
    at('emotor', 0, 3, 0), at('gear8', -1, 3, 0), at('gear24', -1, 1, 0), at('axle', -2, 1, 0, 'x', { n: 2 }), at('diff', -3, 1, 0),
    ...pair(at('axle', -3, 1, 1, 'z', { n: 4 })), ...pair(at('wheelM', -3, 1, 4, 'z')),
    at('beam', -3, 2, 0, 'y', { n: 1, color: YELLOW }), at('clutch', -3, 3, 0, 'z', { tune: 0 }), ...pair(at('gear16', -3, 3, 1, 'z')), ...pair(at('gear16', -3, 1, 1, 'z')),
    at('seat', 2, 2, 0, 'x', { color: YELLOW }), ...pair(at('lamp', 4, 2, 1)),
    ...homemadeFront(GREEN),
  ] },
  { name: 'Homemade 4x4', blurb: 'Four sprung wheels, all driven, and the front two steer as well. Universal joints carry the power round every bend.', parts: [
    // one shaft down the middle turns a differential at each end
    at('emotor', 0, 3, 0), at('emotor', 2, 3, 0), at('gear8', -1, 3, 0), at('gear24', -1, 1, 0), at('diff', -2, 1, 0), at('axle', 0, 1, 0, 'x', { n: 3 }), at('diff', 3, 1, 0),
    at('beam', -3, 1, 0, 'y', { n: 3, color: BLUE }), at('beam', -3, 4, 0, 'x', { n: 5, color: BLUE }), at('beam', 1, 2, 0, 'x', { n: 4, color: BLUE }), at('beam', 4, 1, -1, 'z', { n: 3, color: BLUE }),
    at('seat', 4, 3, 0, 'x', { color: YELLOW }), ...pair(at('lamp', 4, 2, 1)), at('magnet', 5, 1, 0),
    // back: each arm folds on a hinge, and the shaft bends on the same line
    ...pair(at('hinge', -3, 1, 1, 'z')), ...pair(at('beam', -3, 1, 2, 'z', { n: 2, color: DARK })), ...pair(at('beam', -2, 1, 3, 'x', { n: 1, color: DARK })),
    ...pair(at('ujoint', -2, 1, 1, 'z')), ...pair(at('axle', -2, 1, 2, 'z', { n: 3 })), ...pair(at('wheelM', -2, 1, 4, 'z')),
    ...pair(at('beam', -3, 4, 1, 'z', { n: 1, color: BLUE })), ...pair(at('shock', -3, 4, 1, 'x', { to: [0, -3, 2], tune: 3 })),
    // front: the Homemade Buggy's arms and servos, with two joints on each side: one bends with the arm, the other with the servo
    ...pair(at('beam', 0, 4, 1, 'z', { n: 1, color: BLUE })), ...homemadeFront(BLUE), ...pair(at('ujoint', 3, 1, 1, 'z')), ...pair(at('ujoint', 3, 1, 2, 'z')), ...pair(at('axle', 3, 1, 3, 'z', { n: 2 })),
  ] },
  { name: 'Dune Buggy', blurb: 'Eight sloping arms made of links, long soft shocks and a frame high off the ground. Drive it over things and watch the wheels move.', parts: [
    // a tall, narrow frame; its middle is open so the big gear has room
    ...pair(at('beam', -6, 6, 1, 'x', { n: 14, color: ORANGE })), ...pair(at('beam', 3, 4, 1, 'x', { n: 5, color: ORANGE })), ...pair(at('beam', -6, 4, 1, 'x', { n: 5, color: ORANGE })),
    ...[-6, -2, 3, 7].flatMap(x => pair(at('beam', x, 5, 1, 'y', { n: 1, color: DARK }))), at('beam', 7, 6, 0, 'x', { n: 1, color: DARK }), at('beam', -6, 6, 0, 'x', { n: 1, color: DARK }), at('beam', 3, 4, 0, 'x', { n: 1, color: DARK }), at('beam', -2, 4, 0, 'x', { n: 1, color: DARK }),
    // four motors turn one shaft down the middle, with a differential at each end
    at('emotor', 1, 6, 0), at('emotor', 3, 6, 0), at('emotor', -2, 6, 0), at('emotor', -4, 6, 0), at('gear8', 0, 6, 0), at('gear24', 0, 4, 0), at('axle', -3, 4, 0, 'x', { n: 8 }), at('diff', 5, 4, 0), at('diff', -4, 4, 0),
    ...[5, -4].flatMap(x => [
      ...pair(at('axle', x, 4, 1, 'z', { n: 1 })), ...pair(at('beam', x, 2, 4, 'y', { n: x > 0 ? 5 : 3, color: DARK })), ...pair(at('axle', x, 2, 3, 'z', { n: 3 })), ...pair(at('wheelL', x, 2, 5, 'z')),
      ...[-2, 2].flatMap(d => [4, 6].flatMap(y => pair(at('link', x + d, y, 1, 'x', { to: [-d, -2, 3], color: CREAM })))), ...pair(at('driveshaft', x, 4, 1, 'x', { to: [0, -2, 2] })),
      ...pair(at('beam', x, 7, 1, 'y', { n: 1, color: DARK })), ...pair(at('beam', x, 8, 1, 'z', { n: 2, color: ORANGE })), ...pair(at('shock', x, 8, 2, 'x', { to: [0, -4, 2], tune: 2 })),
    ]),
    // the fifth rod of each corner keeps the wheel straight; at the front a servo pushes and pulls it
    ...pair(at('beam', 3, 6, 4, 'x', { n: 2, color: DARK })), at('servo', 1, 7, 0, 'y'), at('beam', 1, 8, 0, 'x', { n: 2, color: DARK }), at('beam', 3, 8, -1, 'z', { n: 3, color: DARK }), ...pair(at('link', 3, 8, 1, 'x', { to: [0, -2, 3], color: YELLOW })),
    ...pair(at('beam', -3, 3, 4, 'x', { n: 2, color: DARK })), ...pair(at('link', -2, 5, 1, 'x', { to: [0, -2, 3], color: YELLOW })),
    at('seat', -2, 7, 0, 'x', { color: BLUE }), ...pair(at('lamp', 7, 7, 1)),
  ] },
  { name: 'Sunday Roadster', blurb: 'Petrol engine, gearbox and differential. Shift with Q and E.', parts: [
    ...pair(at('beam', -5, 1, 1, 'x', { n: 11, color: GREEN })),
    at('beam', 5, 1, 0, 'x', { n: 1, color: GREEN }), at('beam', 3, 1, 0, 'x', { n: 1, color: DARK }), at('beam', -5, 1, 0, 'x', { n: 1, color: GREEN }),
    at('petrol', 0, 1, 0), at('gearbox', -1, 1, 0, '-x'), at('diff', -3, 1, 0),
    ...pair(at('axle', -3, 1, 1, 'z', { n: 1 })), ...pair(at('spring', -3, 1, 2, 'z')), ...pair(at('wheelM', -3, 1, 3, 'z')),
    ...pair(at('steer', 4, 1, 2, 'z')), ...pair(at('wheelM', 4, 1, 3, 'z')),
    at('seat', -2, 2, 0, 'x', { color: YELLOW }), ...pair(at('lamp', 5, 2, 1)), at('wedge', 5, 2, 0, 'x', { color: GREEN }),
    ...pair(at('wedge', -5, 2, 1, '-x', { color: GREEN })),
  ] },
  { name: 'Steam Tractor', blurb: 'Slow, stubborn and very strong. Carries heavy things on its tail, with a weight on the nose to keep it down.', parts: [
    ...pair(at('beam', -2, 2, 1, 'x', { n: 7, color: BLUE })), at('beam', -2, 2, 0, 'x', { n: 1, color: BLUE }),
    at('steam', 0, 2, 0), at('diff', -1, 2, 0),
    ...pair(at('axle', -1, 2, 1, 'z', { n: 3 })), ...pair(at('wheelL', -1, 2, 3, 'z')),
    ...pair(at('beam', 4, 1, 1, 'x', { n: 1, color: BLUE })), ...pair(at('steer', 4, 1, 2, 'z')), ...pair(at('wheelM', 4, 1, 3, 'z')),
    at('seat', -2, 3, 0, 'x', { color: RED }), at('lamp', 4, 2, 0), at('ballast', 4, 1, 0), // without it a heavy load on the tail lifts the front wheels, and it cannot steer
    at('magnet', -3, 2, 0, '-x'),
  ] },
  { name: 'Crane Truck', blurb: 'R and F slew the crane, T and G raise the boom, C works the magnet.', parts: [
    ...buggy(YELLOW), at('seat', -4, 2, 0, 'x', { color: GREEN }), ...pair(at('lamp', 4, 2, 2)),
    at('worm', 2, 2, 0, 'x', { up: '-z' }), at('emotor', 3, 2, 0, 'x', { channel: 'a', tune: 1 }), at('turn', 2, 3, 0, 'y'),
    at('beam', 2, 4, 0, 'x', { n: 1, color: DARK }), at('worm', 2, 5, 0), at('emotor', 0, 5, 0, 'x', { channel: 'b', tune: 1, spin: 'ccw' }), at('ballast', -1, 5, 0),
    at('turn', 2, 5, 1, 'z'), at('beam', 2, 5, 2, 'x', { n: 8, color: ORANGE }), at('beam', 9, 3, 2, 'y', { n: 2, color: DARK }),
    at('magnet', 9, 2, 2, '-y'), at('emotor', -3, 3, 0),
  ] },
  { name: 'Windmill', blurb: 'Not everything needs wheels.', parts: [
    at('beam', -3, 0, 0, 'x', { n: 7, color: DARK }), ...pair(at('beam', 0, 0, 1, 'z', { n: 3, color: DARK })),
    at('beam', 0, 1, 0, 'y', { n: 8, color: CREAM }),
    at('worm', 0, 9, 0, 'z'), at('emotor', 0, 9, -2, 'z', { channel: 'on', tune: 1 }), at('turn', 1, 9, 0),
    at('beam', 2, 5, 0, 'y', { n: 9, color: RED }), ...pair(at('beam', 2, 9, 1, 'z', { n: 4, color: CREAM })),
    at('seat', -3, 1, 0, 'x', { color: ORANGE }),
  ] },
  { name: 'Little Airship', blurb: 'Two propellers to steer, two to climb with R and F. Their blades mirror each other, so the machine does not twist round.', parts: [
    at('beam', -3, 4, 0, 'x', { n: 7, color: CREAM }), at('seat', 0, 5, 0, 'x', { color: RED }),
    at('balloon', -3, 5, 0, 'x', { color: RED }), at('balloon', 3, 5, 0, 'x', { color: ORANGE }),
    ...pair(at('beam', 0, 4, 1, 'z', { n: 2, color: CREAM })), ...pair(at('emotor', -1, 4, 3, 'x', { tune: 1 })), ...pair(at('prop', -2, 4, 3)),
    ...pair(at('emotor', 0, 3, 2, '-y', { channel: 'a', tune: 1 })), ...pair(at('prop', 0, 1, 2, 'y')),
    at('beam', -3, 0, 0, 'y', { n: 4, color: DARK }), at('beam', 3, 0, 0, 'y', { n: 4, color: DARK }), at('lamp', 4, 4, 0),
  ] },
  { name: 'First Motorbike', blurb: 'A chain drives the back wheel. Still has its stabilisers, and no reverse.', parts: [
    at('beam', -4, 1, 2, 'x', { n: 9, color: RED }), at('beam', -4, 1, -2, 'x', { n: 9, color: RED }), at('beam', 1, 1, -1, 'z', { n: 3, color: DARK }), at('beam', 0, 1, -1, 'z', { n: 2, color: DARK }),
    at('petrol', 0, 2, -1, 'z'), at('seat', -1, 3, 0, 'x', { color: BLUE }), at('beam', 1, 2, 0, 'y', { n: 3, color: RED }), at('beam', 1, 5, -1, 'z', { n: 3, color: DARK }), at('lamp', 2, 4, 0),
    at('axle', -4, 1, -2, 'z', { n: 5 }), at('wheelL', -4, 1, 0, 'z'), at('steer', 4, 1, 1, '-z'), at('wheelL', 4, 1, 0, 'z'),
    ...pair(at('beam', -1, 0, 2, 'z', { n: 2, color: DARK })), ...pair(at('wheelS', -1, 0, 4, 'z')),
    at('sprocket8', 0, 2, 1, 'z'), at('sprocket24', -4, 1, 1, 'z'), chain(0, 2, 1, 'z', [-4, -1, 0]),
  ] },
  { name: 'Tall Mill', blurb: 'The motor stays on the ground and a long chain climbs to the sails.', parts: [
    at('beam', 0, 0, -3, 'z', { n: 7, color: DARK }), at('beam', -3, 0, 1, 'x', { n: 3, color: DARK }), at('beam', 1, 0, 1, 'x', { n: 3, color: DARK }),
    at('beam', 0, 1, 1, 'y', { n: 11, color: CREAM }), at('beam', 0, 1, -1, 'y', { n: 1, color: DARK }), at('worm', 0, 2, -1), at('emotor', 1, 2, -1, 'x', { channel: 'on', tune: 1 }),
    at('axle', 0, 11, 0, 'z', { n: 2 }), at('turn', 0, 11, 2, 'z'), at('beam', 0, 7, 3, 'y', { n: 9, color: BLUE }), at('beam', -4, 11, 3, 'x', { n: 4, color: CREAM }), at('beam', 1, 11, 3, 'x', { n: 4, color: CREAM }),
    at('sprocket16', 0, 2, 0, 'z'), at('sprocket16', 0, 11, 0, 'z'), chain(0, 2, 0, 'z', [0, 9, 0]), at('seat', 3, 1, 1, 'x', { color: ORANGE }),
  ] },
  { name: 'Delivery Airship', blurb: 'Dangles its load on a magnet. R and F to climb and sink, C to grab.', parts: [
    at('beam', -5, 4, 0, 'x', { n: 11, color: CREAM }), at('seat', 2, 5, 0, 'x', { color: YELLOW }),
    at('balloon', -4, 5, 0, 'x', { color: YELLOW }), at('balloon', 0, 5, 0, 'x', { color: BLUE }), at('balloon', 4, 5, 0, 'x', { color: YELLOW }),
    ...pair(at('beam', 0, 4, 1, 'z', { n: 2, color: CREAM })), ...pair(at('emotor', -1, 4, 3, 'x', { tune: 1 })), ...pair(at('prop', -2, 4, 3)),
    ...pair(at('emotor', 0, 3, 2, '-y', { channel: 'a', tune: 1 })), ...pair(at('prop', 0, 1, 2, 'y')),
    at('beam', -3, 0, 0, 'y', { n: 4, color: DARK }), at('beam', 3, 0, 0, 'y', { n: 4, color: DARK }),
    at('beam', -2, 0, 0, 'x', { n: 2, color: DARK }), at('magnet', 0, 0, 0, '-y'), at('beam', 1, 0, 0, 'x', { n: 2, color: DARK }), at('lamp', 6, 4, 0),
  ] },
  { name: 'Open Gear Crane', blurb: 'Every gear out in the open: two bevels turn the corner to the back wheels, and a worm lifts the boom. R and F lift, C works the magnet.', parts: [
    ...pair(at('beam', -6, 2, 2, 'x', { n: 14, color: GREEN })), at('beam', -6, 2, -1, 'z', { n: 3, color: GREEN }), at('beam', 4, 2, -1, 'z', { n: 3, color: DARK }), at('beam', 7, 2, -1, 'z', { n: 3, color: GREEN }), at('beam', 1, 1, -2, 'z', { n: 5, color: DARK }),
    at('steam', 0, 2, 0), at('bevel16', -1, 2, 0), at('bevel32', -3, 2, 1, 'z'), at('axle', -3, 2, -4, 'z', { n: 9 }), ...pair(at('wheelL', -3, 2, 4, 'z')),
    ...pair(at('steer', 6, 2, 3, 'z')), ...pair(at('wheelL', 6, 2, 4, 'z')), ...pair(at('lamp', 7, 3, 1)),
    ...pair(at('beam', 4, 3, 1, 'y', { n: 5, color: CREAM })), at('emotor', 3, 7, 0, 'x', { channel: 'a', tune: 1 }), at('screw', 5, 7, 0), at('gear24', 5, 5, 0, 'z'), at('turn', 5, 5, 1, 'z'),
    at('beam', 5, 5, 2, 'x', { n: 8, color: YELLOW }), at('beam', 12, 5, 0, 'z', { n: 2, color: YELLOW }), at('magnet', 12, 4, 0, '-y'),
    at('seat', -6, 3, 0, 'x', { color: RED }), ...pair(at('ballast', -6, 3, 1)),
  ] },
  // ---- showpieces: listed first in the Garage, with a picture ----
  { name: 'Red Comet', show: true, blurb: 'A racing car with two V8s in a row. Upside-down wings press it onto the road. Hold W and shift up with E.', parts: [
    at('v8', -1, 1, 0), at('v8', -4, 1, 0), at('gearbox', -5, 1, 0, '-x'), at('diff', -7, 1, 0),
    ...pair(at('beam', -6, 1, 2, 'x', { n: 9, color: RED })), ...pair(at('axle', -7, 1, 1, 'z', { n: 1 })), ...pair(at('spring', -7, 1, 2, 'z')), ...pair(at('wheelL', -7, 1, 3, 'z')),
    at('seat', 2, 1, 0, 'x', { color: CREAM }), ...pair(at('beam', 2, 1, 1, 'x', { n: 2, color: RED })), ...pair(at('wedge', 4, 1, 1, 'x', { up: 'z', color: RED })), ...pair(at('wedge', 3, 1, 2, 'x', { color: RED })),
    at('beam', 3, 1, 0, 'x', { n: 5, color: RED }), at('beam', 4, 2, 0, 'x', { n: 1, color: CREAM }), at('wedge', 5, 2, 0, 'x', { color: CREAM }),
    ...pair(at('beam', 6, 1, 1, 'z', { n: 1, color: DARK })), ...pair(at('steer', 6, 1, 2, 'z')), ...pair(at('wheelM', 6, 1, 3, 'z')),
    at('wing', 9, 1, -2, 'z', { up: '-y', n: 5, color: CREAM }), ...pair(at('beam', 9, 1, 3, 'x', { n: 2, color: RED })),
    ...pair(at('beam', -8, 1, 2, 'y', { n: 3, color: DARK })), at('wing', -9, 4, -2, 'z', { up: '-y', n: 5, color: CREAM }), ...pair(at('beam', -10, 4, 3, 'x', { n: 3, color: RED })),
  ] },
  { name: 'Mud Badger', show: true, blurb: 'A small tank with a V8. Hold W and it climbs over what stops a car. A and D brake one track, R and F turn the turret.', parts: [
    at('diff', -6, 1, 0), at('autobox', -3, 1, 0, '-x'), at('v8', -2, 1, 0), ...pair(at('beam', -6, 1, 2, 'x', { n: 13, color: GREEN })), ...pair(at('beam', -4, 0, 2, 'x', { n: 9, color: DARK })),
    at('beam', 1, 1, -1, 'z', { n: 3, color: GREEN }), at('beam', 6, 1, -1, 'z', { n: 3, color: GREEN }), at('seat', 5, 1, 0, 'x', { color: ORANGE }), ...pair(at('beam', 2, 1, 1, 'x', { n: 3, color: DARK })),
    ...pair(at('axle', -6, 1, 1, 'z', { n: 4 })), ...pair(at('gear16', -6, 1, 4, 'z')), ...pair(at('axle', 6, 1, 2, 'z', { n: 3 })), ...pair(at('wheelS', 6, 1, 4, 'z')),
    ...[-4, -2, 0, 2, 4].flatMap(x => [...pair(at('spring', x, 0, 3, 'z')), ...pair(at('wheelS', x, 0, 4, 'z'))]), ...pair(at('track', -6, 1, 4, 'z', { to: [12, 0, 0], tune: 1 })),
    at('worm', 2, 1, 0, 'x', { up: '-z' }), at('emotor', 3, 1, 0, 'x', { channel: 'a', tune: 1 }), at('turn', 2, 2, 0, 'y'), ...[1, 2, 3].map(x => at('beam', x, 3, -1, 'z', { n: 3, color: GREEN })),
    ...pair(at('beam', 1, 4, 1, 'x', { n: 3, color: GREEN })), at('beam', 2, 4, 0, 'x', { n: 5, color: DARK }), at('seat', 1, 4, 0, 'x', { color: YELLOW }),
    ...pair(at('lamp', 7, 1, 1)), at('wedge', 7, 1, 0, 'x', { color: YELLOW }), ...pair(at('beam', -6, 2, 2, 'x', { n: 4, color: CREAM })), ...pair(at('wedge', -2, 2, 2, 'x', { color: CREAM })),
  ] },
  { name: 'Mallard Mk I', show: true, blurb: 'A fighter plane with a V8 in its nose. Hold W down the ramp, then R to climb. A and D bank into a turn.', parts: [
    at('v8', 6, 3, 0), at('propL', 9, 3, 0),
    ...pair(at('panel', -3, 3, 1, 'x', { up: 'z', n: 9, color: GREEN })), at('beam', 1, 4, 0, 'x', { n: 5, color: GREEN }), at('beam', -10, 4, 0, 'x', { n: 10, color: GREEN }), at('beam', -7, 3, 0, 'x', { n: 4, color: CREAM }),
    ...pair(at('wedge', -4, 4, 1, '-x', { up: 'z', color: GREEN })), ...pair(at('wedge', -4, 3, 1, '-x', { up: 'z', color: GREEN })),
    at('seat', 0, 4, 0, 'x', { color: RED }), at('wedge', 1, 5, 0, '-x', { color: CREAM }), at('wedge', -1, 5, 0, '-x', { color: GREEN }),
    ...pair(at('wing', 3, 2, 2, 'z', { n: 9, color: GREEN })), ...pair(at('flap', 1, 2, 5, 'z', { n: 6, color: CREAM })),
    ...pair(at('flap', -10, 4, 1, 'z', { n: 4, color: CREAM })), ...pair(at('flap', -9, 4, 1, 'z', { n: 4, color: GREEN })),
    at('flap', -10, 5, 0, 'y', { up: 'z', n: 3, color: RED }), at('flap', -9, 5, 0, 'y', { up: 'z', n: 3, color: GREEN }), at('wedge', -8, 5, 0, 'x', { color: GREEN }),
    ...pair(at('beam', 4, 1, 3, 'y', { n: 1, color: DARK })), ...pair(at('spring', 4, 0, 3, 'z')), ...pair(at('wheelS', 4, 0, 4, 'z')),
    at('beam', -9, 3, 1, 'y', { n: 1, color: DARK }), at('steer', -9, 2, 1, '-z'), at('wheelS', -9, 2, 0, 'z'),
  ] },
  { name: 'Meadow Express', show: true, blurb: 'Two steam engines turn a chain on each side. The wagon hangs on two free turntables, so it follows every bend and bump.', parts: [
    at('steam', 3, 4, 0), at('steam', 7, 4, 0), at('diff', 2, 4, 0), ...pair(at('sprocket24', 2, 4, 1, 'z')), ...pair(at('sprocket16', 1, 1, 1, 'z')), ...pair(chain(2, 4, 1, 'z', [-1, -3, 0])),
    ...pair(at('axle', 1, 1, 1, 'z', { n: 4 })), ...pair(at('axle', 5, 1, 2, 'z', { n: 3 })), ...pair(at('wheelM', 1, 1, 3, 'z')), ...pair(at('wheelM', 5, 1, 3, 'z')),
    ...pair(at('sprocket24', 1, 1, 4, 'z')), ...pair(at('sprocket24', 5, 1, 4, 'z')), ...pair(chain(1, 1, 4, 'z', [4, 0, 0])),
    ...pair(at('beam', 0, 1, 2, 'x', { n: 11, color: DARK })), ...pair(at('beam', -2, 2, 2, 'x', { n: 13, color: RED })), at('beam', -2, 2, 0, 'x', { n: 2, color: DARK }), ...pair(at('beam', -2, 2, 1, 'z', { n: 1, color: DARK })),
    at('beam', 10, 2, -1, 'z', { n: 3, color: DARK }), at('beam', -1, 3, 0, 'x', { n: 12, color: DARK }), ...pair(at('steer', 10, 0, 2, 'z')), ...pair(at('wheelS', 10, 0, 3, 'z')),
    ...pair(at('beam', 4, 4, 1, 'x', { n: 7, color: GREEN })), ...pair(at('beam', 4, 5, 1, 'x', { n: 7, color: GREEN })), at('beam', 11, 4, -1, 'z', { n: 3, color: DARK }), at('beam', 11, 5, -1, 'z', { n: 3, color: DARK }), at('lamp', 12, 5, 0),
    at('beam', 11, 2, -2, 'z', { n: 5, color: RED }), ...[-2, -1, 0, 1, 2].map(z => at('wedge', 12, 2, z, 'x', { color: YELLOW })),
    at('seat', 0, 4, 0, 'x', { color: BLUE }), ...pair(at('beam', -2, 3, 2, 'x', { n: 5, color: GREEN })), ...pair(at('beam', -2, 4, 2, 'x', { n: 5, color: GREEN })), ...[-2, 2].flatMap(x => pair(at('beam', x, 5, 2, 'y', { n: 3, color: GREEN }))),
    at('panel', -2, 8, -2, 'z', { n: 5, color: RED }), at('panel', 1, 8, -2, 'z', { n: 5, color: RED }),
    at('turn', -3, 2, 0, 'y'), at('beam', -3, 3, 0, 'x', { n: 1, color: DARK }), at('turn', -4, 3, 0, 'z'), at('beam', -5, 3, 1, 'x', { n: 2, color: DARK }), at('panel', -14, 3, 0, 'x', { n: 9, color: GREEN }), ...pair(at('beam', -14, 3, 2, 'x', { n: 9, color: RED })),
    ...[-12, -7].flatMap(x => [...pair(at('beam', x, 1, 2, 'y', { n: 2, color: DARK })), ...pair(at('spring', x, 0, 2, 'z')), ...pair(at('wheelS', x, 0, 3, 'z'))]),
    at('seat', -7, 4, 0, 'x', { color: YELLOW }), ...pair(at('beam', -13, 4, 1, 'x', { n: 5, color: ORANGE })), at('beam', -13, 5, 1, 'x', { n: 5, color: ORANGE }), at('lamp', -14, 4, 0, '-x'),
  ] },
  { name: 'Duck Wheel', show: true, blurb: 'Eight ducks ride and one runs the engine. Hold W: every cabin hangs free and stays level.', parts: [
    at('steam', 3, 2, -5, 'x', { tune: 1 }), at('corner', 2, 2, -5), at('gear8', 2, 2, -4, 'z'), at('gear24', 0, 2, -4, 'z'), at('axle', 0, 2, -5, 'z', { n: 4 }), at('sprocket8', 0, 2, -3, 'z'),
    at('beam', 0, 0, -2, 'y', { n: 11, color: CREAM }), ...[1, 2, 3].flatMap(x => [x, -x].map(k => at('beam', k, 1, -2, 'y', { n: [9, 6, 3][x - 1], color: CREAM }))),
    at('turn', 0, 10, -1, 'z'), at('axle', 0, 10, -3, 'z', { n: 2 }), at('sprocket40', 0, 10, -3, 'z'), chain(0, 2, -3, 'z', [0, 8, 0]),
    at('beam', 0, 0, -5, 'y', { n: 3, color: DARK }), at('beam', 1, 1, -5, 'x', { n: 6, color: DARK }), ...[-7, 1].map(x => at('beam', x, 0, -2, 'x', { n: 7, color: DARK })), ...[-8, 8].map(x => at('beam', x, 0, -6, 'z', { n: 10, color: DARK })), at('beam', -7, 0, -5, 'x', { n: 7, color: DARK }), at('beam', 1, 0, -5, 'x', { n: 7, color: DARK }),
    at('seat', -5, 1, -2, 'x', { color: GREEN }),
    at('beam', -5, 10, 0, 'x', { n: 11, color: RED }), at('beam', 0, 11, 0, 'y', { n: 5, color: RED }), at('beam', 0, 5, 0, 'y', { n: 5, color: RED }), at('lamp', 0, 10, 1, 'z'),
    ...[1, -1].flatMap(s => [at('beam', -2, 10 + 6 * s, 0, 'x', { n: 5, color: YELLOW }), at('beam', 6 * s, 8, 0, 'y', { n: 5, color: YELLOW }), ...[1, -1].flatMap(t => [
      at('beam', s > 0 ? 2 : -4, 10 + 5 * t, 0, 'x', { n: 3, color: YELLOW }), at('beam', 5 * s, t > 0 ? 12 : 6, 0, 'y', { n: 3, color: YELLOW }), at('beam', 4 * s, 10 + 4 * t, 0, 'x', { n: 1, color: RED })])]),
    ...CABINS.flatMap(cabin),
  ] },
];

export const EXAMPLES = SETS.map(({ name, blurb, parts, show }) => ({ name, blurb, parts, show, json: () => {
  const b = new Build(); b.name = name; b.place(parts); return b.serialize();
} }));
