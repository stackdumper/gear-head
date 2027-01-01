import type { PartSpec } from './build.ts';
import { mirrored, spec } from './build.ts';
import { face } from './examples.ts';
import type { V3 } from './math.ts';
import { ROTS, axisOf } from './math.ts';

/**
 * What each kind of robot is built of: ordinary parts, the same as on the bench. Every kind has a body of its own, made so that it is known from afar by
 * its outline. `luck` picks what may differ from one to the next. Nothing here says how strong or how clever a robot is; that stands in robotplan.ts.
 * Colours are 0, 1 and 2 for the three of its livery, and 4 and 5 for what is cream or dark on everybody. Everything faces along X, with z = 0 in the middle.
 */
export type More = Partial<PartSpec> & { up?: string };
export const at = (id: string, x: number, y: number, z: number, dir = 'x', { up, ...o }: More = {}) => spec(id, [x, y, z], face(dir, up), o), both = (...l: PartSpec[]) => l.flatMap(p => [p, mirrored(p)]);
const A = 0, B = 1, C = 2;
export const CREAM = 4, DARK = 5;
/** A body shape in the box that starts at `lo` and is `size` studs long, high and wide, whichever way it faces. */
export const body = (id: string, lo: V3, size: V3, color: number, dir = 'x', { up, ...o }: More = {}) => {
  const rot = face(dir, up), R = ROTS[rot], pos = lo.map((v, i) => (R.some(r => r[i] < 0) ? v + size[i] - 1 : v)) as V3, [n, high, wide] = R.map(r => size[axisOf(r)]); return spec(id, pos, rot, { n, high, wide, color, ...o });
};
export const beam = (x: number, y: number, z: number, n: number, dir = 'x', color = DARK) => at('beam', x, y, z, dir, { n, color });
type Wheel = 'wheelS' | 'wheelM' | 'wheelL';
/** A wheel on each side, `z` being the stud beside the hull. `how`: it steers, it is driven, both or neither. */
const wheels = (id: Wheel, x: number, y: number, z: number, how: 'sd' | 'd' | 's' | '') => {
  const s = +how.includes('s'), d = +how.includes('d'); return both(...(s ? [at('steer', x, y, z, 'z')] : []), ...(d ? [at('hubmotor', x, y, z + s, 'z')] : s ? [] : [at('spring', x, y, z, 'z')]), at(id, x, y, z + Math.max(1, s + d), 'z'));
};
/** Batteries in a row along the middle with walls on both sides, so that nobody sees them. */
const packed = (x: number, y: number, n: number, color: number) => [...Array.from({ length: n }, (_, i) => at('battery', x + i * 2, y, 0)), ...both(body('block', [x, y, 1], [n * 2, 1, 1], color))];
/** One very big motor across the hull, with a wheel on each side: for those that have to push. It takes three studs along and two up. */
const strong = (id: Wheel, x: number, y: number) => [at('twinmotor', x, y, -1, 'z'), ...both(at('axle', x, y, 2, 'z', { n: 2 }), at(id, x, y, 3, 'z'))];
/** Two motors on each side, one behind the other on the same axle: for those that are heavy for their wheels. Each side turns by itself, so that it still gets round corners. */
const eager = (id: Wheel, x: number, y: number, color: number) => [body('block', [x, y, 0], [1, 1, 1], color), ...both(at('emotor', x, y, 1, 'z'), at('hubmotor', x, y, 3, 'z'), at(id, x, y, 4, 'z'))];
/** Two curves back to back. */
export const hoop = (x: number, y: number, l: number, h: number, w: number, color: number, back = color) => [body('curve', [x + l, y, -(w - 1) / 2], [l, h, w], color), body('curve', [x, y, -(w - 1) / 2], [l, h, w], back, '-x')];

/** Where its eyes are, in the bench's own numbers: the middle between them, how far apart, how big, and how far the surface leans back. `on`: a stud of the part they sit on. */
export interface Face { at: V3; gap: number; r: number; lean?: number; on: V3; mouth?: 'smile' | 'teeth' | 'grim' | 'none'; /** how far below the eyes, and how wide */ low?: number; wide?: number; /** one eye only */ one?: boolean }
export interface Form { parts: PartSpec[]; face: Face; /** the stud on which its pennant stands; no part of it is real */ mast: V3; /** where smoke comes out */ pipes?: V3[]; /** what it wears only to be looked at; see robotface.ts */ wears?: string[] }
export type Luck = (salt: number) => number;
const pick = <T>(luck: Luck, salt: number, list: T[]) => list[Math.floor(luck(salt) * list.length)];

/** A head that looks round on a neck, with a gun at its left side. It turns with a Steering motor and nods with a servo. */
export const neck = (x: number, y: number, color: number, gun: PartSpec[]) => [at('helm', x, y, 0, 'y', { channel: 'a', tune: 5 }), at('turn', x, y + 1, 0, 'y'), body('block', [x - 1, y + 2, 0], [3, 1, 1], color), at('servo', x, y + 2, 1, 'z', { channel: 'b', tune: 2 }), ...gun];
/** A turret on a slewing ring with a worm screw, as on a good tank. `up`: so many studs higher, to clear what stands on the hull. */
export const turret = (x: number, y: number, tune: number, n: number, twin: boolean, up: number, shell: (g: number) => PartSpec[]) => {
  const g = y + 2 + up, gun = (z: number) => [at('servo', x + 1, g, z, 'z', { channel: 'c', tune: 2 }), at('breech', x + 1, g, z + 1, 'x', { tune }), at('barrel', x + 3, g, z + 1, 'x', { n, color: DARK })];
  return [at('slew', x, y, 0, 'y'), at('screw', x + 3, y, 0, 'z'), at('emotor', x + 3, y, 1, 'z', { channel: 'b', tune: 1 }), ...shell(g), ...gun(1), ...(twin ? gun(1).map(p => ({ ...mirrored(p), ...(p.id === 'breech' ? { channel: 'x' as const } : {}) })) : [])];
};
/** Wide tracks, and two very big motors across the hull: the one at the back turns the left track, the one in front the right one. */
const tracks = (list: [x: number, y: number, idle?: boolean][], tune: number) => {
  const xs = list.map(w => w[0]), x = Math.min(...xs), y = list.find(w => w[0] === x)![1];
  return [...list.filter(w => !w[2]).flatMap(w => { const l = [at('axle', w[0], w[1], 2, 'z', { n: 3 }), body('block', [w[0], w[1], -4], [1, 1, 2], DARK)], s = w[0] < 0; return [at('twinmotor', w[0], w[1], -1, 'z', { tune }), ...(s ? [l[0], body('block', [w[0], w[1], -3], [1, 1, 2], DARK)] : [mirrored(l[0]), body('block', [w[0], w[1], 2], [1, 1, 2], DARK)])]; }),
    ...list.flatMap(w => [...(w[2] ? both(beam(w[0], w[1], 2, 2, 'y'), at('axle', w[0], w[1], 2, 'z', { n: 3 })) : []), ...both(at('wheelM', w[0], w[1], 4, 'z'))]), ...both(at('track', x, y, 4, 'z', { to: [Math.max(...xs) - x, 0, 0], tune: 1 }))];
};

export const FORMS = {
  /** A round little thing on three wheels that are too big for it. */
  pip: () => ({
    parts: [at('battery', -2, 1, 0), at('ballast', 0, 1, 0), body('block', [1, 1, 0], [1, 1, 1], A), ...both(body('block', [-2, 1, 1], [4, 1, 1], A)), ...hoop(-2, 2, 2, 3, 3, A, B), ...wheels('wheelM', -1, 1, 2, 'd'), beam(2, 1, -1, 1), beam(2, 1, -2, 2), at('steer', 4, 1, -2, 'z'), at('hubmotor', 4, 1, -1, 'z'), at('wheelM', 4, 1, 0, 'z')],
    face: { at: [1.35, 3.4, 0], gap: 0.62, r: 0.62, lean: 0.55, on: [0, 2, 0], mouth: 'smile', low: 1.1, wide: 0.9 }, mast: [-1, 5, 0], wears: ['antenna'],
  }),
  /** Flat and fast, with a big wing behind. */
  scamp: luck => ({
    parts: [...packed(-2, 1, 1, A), body('block', [-4, 1, -1], [1, 1, 3], A), body('block', [-5, 1, -1], [1, 1, 3], DARK), body('block', [0, 1, -1], [4, 1, 3], A), body('slope', [4, 1, -1], [5, 1, 3], A), ...both(body('plate', [6, 1, 2], [2, 1, 3], B)), body('slope', [0, 2, -1], [3, 1, 3], C, 'x', { tune: 1 }), body('slope', [-4, 2, -1], [4, 1, 3], A, '-x'),
      ...both(beam(-5, 2, 1, 3, 'y')), body('plate', [-6, 5, -4], [pick(luck, 1, [2, 3]), 1, 9], B), ...eager('wheelM', -3, 1, A), ...wheels('wheelM', 3, 1, 2, 'sd')],
    face: { at: [5.3, 2.05, 0], gap: 0.85, r: 0.5, lean: 1.15, on: [4, 1, 0], mouth: 'none' }, mast: [-5, 5, 0], wears: ['stripe'],
  }),
  /** A shark: a very wide flat snout that gets under things, and a fin. */
  doorstop: luck => ({
    parts: [...packed(-1, 1, 2, A), body('block', [3, 1, -1], [3, 1, 3], A), body('block', [-1, 2, -1], [7, 1, 3], A), body('block', [-5, 1, -1], [1, 2, 3], A), body('block', [-5, 3, -1], [4, 1, 3], A), body('slope', [-1, 3, -1], [3, 1, 3], A), body('slope', [6, 0, -5], [4, 3, 11], A),  body('slope', [-9, 1, -1], [4, 2, 3], A, '-x'), body('slope', [-4, 4, 0], [3, pick(luck, 1, [3, 4]), 1], B), body('slope', [-8, 3, 0], [2, 3, 1], B), ...strong('wheelL', -3, 1), ...wheels('wheelL', 3, 1, 2, 'sd')],
    face: { at: [7, 2.5, 0], gap: 2.3, r: 0.6, lean: 1.1, on: [5, 2, 0], mouth: 'teeth', low: 2.9, wide: 4.6 }, mast: [-5, 4, 0], wears: [],
  }),
  /** A ball high up on four thin legs, with a weight that swings between them. */
  stilts: luck => ({
    parts: [...packed(-2, 8, 2, B), ...hoop(-2, 9, 2, 3, 3, A), beam(-2, 7, -3, 7, 'z'), beam(1, 7, -3, 7, 'z'), ...both(...[[-2, -5], [1, 4]].flatMap(([x, to]) => [beam(to, 2, 2, 3, 'z'), ...[3, 2].map(z => at('link', x, 7, z, 'x', { to: [to - x, -5, 1], tune: 2, color: B }))])), ...both(at('bigmotor', -5, 1, 1, 'z', { up: 'x' }), at('axle', -5, 1, 4, 'z', { n: 1 }), at('wheelM', -5, 1, 5, 'z'), at('ballast', 4, 1, 3), at('ballast', 4, 1, 2)), ...wheels('wheelM', 4, 1, 4, 'sd'), body('block', [-1, 7, 0], [2, 1, 1], DARK),
      at('hinge', 0, 6, 0, '-y'), beam(0, 5, 0, 3, '-y'), at('ballast', 0, 2, 0), ...(luck(1) < 0.5 ? [beam(0, 12, 0, 2, 'y', C)] : [])],
    face: { at: [1.35, 10.6, 0], gap: 0.72, r: 0.78, lean: 0.5, on: [0, 9, 0], mouth: 'grim', low: 1.35, wide: 1 }, mast: [-1, 12, 0], wears: ['hat'],
  }),
  /** It flies: four propellers on thin arms, a round belly in stripes and a sting. */
  wasp: () => ({
    parts: [body('tube', [-2, 1, -1], [1, 3, 3], DARK), body('tube', [-1, 1, -1], [1, 3, 3], A), body('tube', [0, 1, -1], [1, 3, 3], DARK), body('tube', [1, 1, -1], [1, 3, 3], A), body('nosecone', [-5, 1, -1], [3, 3, 3], A, '-x'), body('curve', [2, 2, -1], [1, 2, 3], A), at('pilot', 0, 4, 0), ...both(beam(1, 3, 2, 4, 'x'), beam(-4, 3, 2, 5, 'x'), beam(4, 3, 3, 3, 'z', B), beam(-4, 3, 3, 3, 'z', B)),
      ...[4, -4].flatMap((x, i) => [1, -1].flatMap((s, k) => [at('emotor', x, 3, 6 * s, 'y'), at('prop', x, 5, 6 * s, 'y', { tune: 6 + (i + k) % 2 })])), ...both(beam(-1, 0, 1, 3, 'x')), beam(2, 1, 0, 1), at('servo', 3, 1, 0, 'z', { channel: 'b', tune: 3 }), at('machinegun', 3, 1, 1)],
    face: { at: [2.35, 3.7, 0], gap: 0.95, r: 0.85, lean: 0.4, on: [1, 2, 0], mouth: 'none' }, mast: [-1, 4, 0], wears: ['feelers'],
  }),
  /** A round black bomb on wheels, with a bar in front so that a tree does not set it off. */
  fizz: () => ({
    parts: [...packed(-2, 1, 1, DARK), at('ballast', 0, 1, 0), ...both(body('block', [0, 1, 1], [1, 1, 1], DARK)), body('block', [1, 1, -1], [1, 1, 3], DARK), ...hoop(-2, 2, 2, 4, 3, DARK), at('bigwarhead', 2, 2, 0, 'x'), ...both(beam(1, 2, 2, 5)), beam(5, 1, -2, 5, 'z'), beam(0, 6, 0, 2, 'y', C), ...wheels('wheelM', -1, 1, 2, 'd'), ...wheels('wheelM', 3, 1, 2, 'sd'), ...both(beam(1, 1, 2, 2, 'x', B))],
    face: { at: [1.3, 4.1, 0], gap: 0.68, r: 0.7, lean: 0.55, on: [0, 2, 0], mouth: 'smile', low: 1.35, wide: 1.1 }, mast: [-1, 6, 0], wears: ['fuse'],
  }),
  /** A merry-go-round: a round foot on three wheels, and weights that hang from two long arms. */
  whirligig: luck => ({
    parts: [...packed(-1, 1, 1, A), body('block', [1, 1, -1], [1, 1, 3], A), ...both(body('block', [-1, 1, 2], [3, 1, 1], A)), body('tube', [-2, 2, -2], [5, 1, 5], B, 'y'), body('block', [2, 1, -1], [1, 1, 3], A), beam(3, 1, 1, 2), beam(3, 1, -2, 2), beam(3, 1, -1, 1), at('steer', 5, 1, -2, 'z'), at('hubmotor', 5, 1, -1, 'z'), at('wheelM', 5, 1, 0, 'z'), ...eager('wheelM', -2, 1, A), at('bigmotor', 0, 3, 0, 'y', { channel: 'c' }), at('turn', 0, 6, 0, 'y'),
      ...[-1, 1].flatMap(s => [beam(s, 7, 0, 7, s < 0 ? '-x' : 'x', A), beam(7 * s, 6, 0, 3, '-y', B), at('ballast', 7 * s, 3, 0)]), body('block', [0, 7, 0], [1, 1, 1], C), body('nosecone', [-1, 8, -1], [3, pick(luck, 1, [2, 3]), 3], C, 'y')],
    face: { at: [2.55, 2.55, 0], gap: 0.98, r: 0.72, lean: 0, on: [2, 1, 0], mouth: 'none' }, mast: [-2, 3, 0], wears: [],
  }),
  /** A steamroller: a drum as wide as itself, a boiler with a chimney, and a cab at the back. */
  bruiser: luck => ({
    parts: [...packed(-5, 1, 2, A), ...packed(2, 1, 1, A), body('block', [-6, 2, -1], [5, 2, 3], A), body('block', [-1, 3, -1], [3, 1, 3], A), body('block', [2, 2, -1], [1, 2, 3], A), body('block', [-6, 1, -1], [1, 1, 3], A), body('tube', [-1, 4, -1], [8, 3, 3], B), body('tube', [7, 4, -1], [1, 3, 3], DARK), body('tube', [5, 7, 0], [1, pick(luck, 1, [3, 4]), 1], DARK, 'y'), body('block', [-5, 4, -1], [4, 2, 3], A), ...both(beam(-5, 6, 1, 3, 'y'), beam(-2, 6, 1, 3, 'y')), body('block', [-6, 9, -3], [6, 1, 7], C),
      ...both(body('block', [3, 1, 2], [1, 1, 3], A), beam(4, 1, 4, 3), at('hubmotor', 6, 1, 3, '-z'), at('axle', 6, 1, 1, 'z', { n: 2 }), at('wheelL', 6, 1, 2, 'z'), at('wheelL', 6, 1, 1, 'z')), at('axle', 6, 1, 0, 'z', { n: 1 }), at('wheelL', 6, 1, 0, 'z'), ...wheels('wheelL', -4, 1, 2, 'sd'), ...strong('wheelL', 0, 1)],
    face: { at: [7.58, 5.95, 0], gap: 0.72, r: 0.62, on: [7, 5, 0], mouth: 'grim', low: 1.15, wide: 1.2 }, mast: [-6, 10, 0], pipes: [[5, 10.8, 0]], wears: [],
  }),
  /** A lorry with a long trailer, and somebody on the back who looks after the load. */
  haulier: luck => {
    const load = pick(luck, 1, ['barrels', 'logs', 'crates']);
    return {
      parts: [...packed(3, 1, 1, A), ...packed(6, 1, 2, A), body('block', [11, 1, -1], [1, 1, 3], A), body('block', [6, 2, -1], [3, 4, 3], A), body('slope', [9, 4, -1], [1, 2, 3], C, 'x', { tune: 1 }), body('block', [9, 2, -1], [3, 2, 3], A), body('block', [12, 1, -2], [1, 2, 5], DARK), ...both(body('tube', [5, 2, 1], [1, 5, 1], DARK, 'y')), body('block', [10, 1, -1], [1, 1, 3], A), ...wheels('wheelM', 10, 1, 2, 'sd'), ...eager('wheelM', 5, 1, A),
        at('hinge', 2, 1, 0, '-x', { up: 'z' }), beam(1, 1, 0, 2, '-x'), body('block', [-13, 2, -2], [15, 1, 5], B), ...both(at('hubmotor', -6, 1, 2, 'z'), at('wheelM', -6, 1, 3, 'z'), at('hubmotor', -10, 1, 2, 'z'), at('wheelM', -10, 1, 3, 'z')),
        ...(load === 'barrels' ? [-6, -3, 0].map((x, i) => body('tube', [x, 3, -1], [3, 3, 3], [A, CREAM, A][i], 'z')) : load === 'logs' ? [[3, -2], [3, -1], [3, 0], [3, 1], [3, 2], [4, -1], [4, 0], [4, 1]].map(([y, z], i) => body('tube', [-7, y, z], [8, 1, 1], i % 2 ? CREAM : C)) : [[-7, 3, 2, 3], [-4, 2, 1, CREAM], [-2, 3, 2, 3], [1, 1, 1, C]].map(([x, l, h, c]) => body('block', [x, 3, -2], [l, h, 5], c === 3 ? A : c))),
        ...neck(-11, 3, A, [at('machinegun', -12, 5, 2)])],
      face: { at: [12.05, 3.45, 0], gap: 1.05, r: 0.6, on: [11, 2, 0], mouth: 'grim', low: 1, wide: 1.6 }, mast: [7, 6, 0], pipes: [[5, 7.3, 1]], wears: [],
    };
  },
  /** Long and thin on eight wheels, with a gun as long as itself on a tall neck. */
  longshot: luck => ({
    parts: [...packed(-7, 1, 1, A), body('block', [-5, 1, -1], [1, 1, 3], A), ...packed(-2, 1, 1, A), body('block', [0, 1, -1], [1, 1, 3], A), body('block', [3, 1, -1], [2, 1, 3], A), body('block', [-8, 1, -1], [1, 1, 3], A), body('slope', [5, 1, -1], [3, 1, 3], B), ...wheels('wheelM', -7, 1, 2, 'sd'), ...eager('wheelM', -3, 1, A), body('block', [-4, 1, -1], [1, 1, 3], A), ...eager('wheelM', 1, 1, A), body('block', [2, 1, -1], [1, 1, 3], A), ...wheels('wheelM', 5, 1, 2, 'sd'), body('block', [-7, 2, -1], [8, 2, 3], B),
      ...turret(-4, 4, 2, pick(luck, 1, [10, 11]), false, 2, g => [body('block', [-6, 5, -1], [5, 1, 3], A), body('block', [-6, 6, -1], [3, 2, 3], A), body('block', [-3, 6, 0], [2, 2, 1], A), body('slope', [-9, 6, -1], [3, 2, 3], B, '-x'), at('ballast', -7, 5, 0), body('block', [-5, g, -1], [1, 1, 1], DARK), body('block', [-4, g, 0], [2, 1, 1], A), body('block', [-7, g + 1, 2], [5, 1, 1], A), at('ballast', -7, g, 2), at('ballast', -6, g, 2)])],
    face: { at: [-0.45, 7.3, 0], gap: 0, r: 0.9, on: [-2, 7, 0], mouth: 'none', one: true }, mast: [-6, 8, -1], wears: ['scope'],
  }),
  /** A heavy tank with a low round turret. */
  oldiron: luck => ({
    parts: [body('block', [-4, 1, -1], [9, 2, 3], A), body('slope', [8, 1, -2], [3, 3, 5], A), ...both(body('block', [-4, 2, 2], [9, 1, 1], A)), ...[-1, 0, 1].map(z => at('battery', -6, 3, z)), body('plate', [-7, 4, -2], [3, 1, 5], B), ...both(body('block', [-7, 3, 2], [3, 1, 1], B)), body('block', [-7, 3, -1], [1, 1, 3], DARK), ...both(body('tube', [-7, 5, 1], [1, pick(luck, 1, [2, 3]), 1], DARK, 'y')), ...tracks([[-6, 1], [-2, 0, true], [2, 0, true], [6, 1]], 1),
      ...turret(0, 3, 1, 6, false, 0, () => [body('block', [-2, 4, -1], [4, 1, 3], A), body('block', [-2, 5, -1], [3, 1, 2], A), body('curve', [1, 5, -1], [1, 1, 2], A), body('dome', [-1, 6, -1], [2, 1, 1], B), at('ballast', -3, 4, 0)])],
    face: { at: [9.55, 3, 0], gap: 1.2, r: 0.62, lean: 0.75, on: [8, 1, 0], mouth: 'teeth', low: 1.35, wide: 2.4 }, mast: [-2, 6, 0], pipes: [[-7, 7.4, 1], [-7, 7.4, -1]], wears: [],
  }),
  /** A castle on tracks, with two guns and a crown. */
  duke: () => ({
    parts: [body('block', [-6, 1, -1], [13, 2, 3], A), body('slope', [10, 1, -2], [3, 3, 5], A), ...both(body('block', [-6, 2, 2], [13, 1, 1], A)), ...[-1, 0, 1].map(z => at('battery', -8, 3, z)), at('battery', -6, 3, 0), ...both(at('ballast', -5, 3, 1), body('block', [-6, 3, 1], [1, 1, 1], A), body('block', [-9, 3, 2], [3, 1, 1], A), body('block', [-4, 3, 1], [1, 1, 1], A)), body('block', [-9, 3, -1], [1, 1, 3], A), body('block', [-9, 4, -2], [4, 1, 5], B), ...both(body('block', [-9, 5, 2], [1, 2, 1], B), body('block', [-6, 5, 2], [1, 1, 1], B)), body('block', [-9, 5, 0], [1, 1, 1], B), ...tracks([[-8, 1], [-3, 0, true], [3, 0, true], [8, 1]], 0),
      ...turret(0, 3, 1, 7, true, 0, () => [body('block', [-2, 4, -1], [5, 1, 3], A), body('block', [-2, 5, -1], [3, 3, 3], A), body('slope', [1, 5, 0], [2, 1, 1], B), at('ballast', -3, 4, 0), ...both(body('block', [-2, 8, 1], [1, 1, 1], C), body('block', [0, 8, 1], [1, 1, 1], C)), body('block', [-2, 8, 0], [1, 1, 1], DARK)])],
    face: { at: [0.55, 7.25, 0], gap: 0.78, r: 0.62, on: [0, 7, 0], mouth: 'teeth', low: 0.95, wide: 1.5 }, mast: [-1, 8, 0], wears: ['banner'],
  }),
} satisfies Record<string, (luck: Luck) => Form>;
