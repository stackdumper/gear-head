import type { V3 } from './math.ts';
import { DIRS, ROTS, add, apply, axisOf, eq, key, mul, sub, mod } from './math.ts';
import type { Build, PartSpec } from './build.ts';
import { cells, defOf, dirOf, mirrored, spec } from './build.ts';
import type { Hit, Tool } from './placement.ts';

/**
 * Kits: small groups of ordinary parts that go on with one click. Once placed they are just parts; nothing remembers the kit.
 * Each is written down for the +Z side of a machine that faces +X, with its origin level with the frame it fits.
 * A grip is a cell and the side of it that goes against whatever was clicked.
 */
export interface Kit {
  id: string; name: string; desc: string; parts: PartSpec[]; grips: [V3, V3][];
  /** `side` kits belong on the outside of a frame and come in left and right; `middle` ones sit across the centre line; `any` ones work whichever way up */
  sits: 'side' | 'middle' | 'any' | 'top';
  /** Lies across as much of the machine as it can: a turret rests on both rails */
  spread?: boolean;
  /** what to say while its loose shaft meets nothing yet */
  wants?: string;
}

const D: Record<string, V3> = { x: [1, 0, 0], '-x': [-1, 0, 0], y: [0, 1, 0], '-y': [0, -1, 0], z: [0, 0, 1], '-z': [0, 0, -1] };
const PAINT = -1, DARK = 5;
const at = (id: string, x: number, y: number, z: number, dir = 'x', o: Partial<PartSpec> = {}) =>
  spec(id, [x, y, z], ROTS.findIndex(r => eq(r[0], D[dir]) && eq(r[1], D[dir.endsWith('y') ? 'x' : 'y'])), { color: DARK, ...o });
const wide = [1, -1].map((s): [V3, V3] => [[0, 0, s], [0, 0, s]]);
const across = (...xs: number[]) => xs.flatMap(x => wide.map(([c, n]): [V3, V3] => [[x, 0, c[2]], n]));

export const KITS: Kit[] = [
  { id: 'kit-frame', name: 'Car frame', sits: 'middle', desc: 'Two long rails and a driver. Put a motor kit between the rails and a wheel kit on the outside at each corner.', grips: [],
    parts: [...[-2, 2].map(z => at('beam', -5, 0, z, 'x', { n: 11, color: PAINT })), ...[-5, 3, 5].map(x => at('beam', x, 0, -1, 'z', { n: 3, color: x === 3 ? DARK : PAINT })), at('seat', 3, 1, 0, 'x', { color: 3 })] },
  { id: 'kit-drive', name: 'Motor and differential', sits: 'middle', desc: 'Two gears slow the motor down and the differential shares it between left and right. Click between two rails, then add a driven corner where each shaft comes out.', grips: across(0, 2, -1),
    parts: [...[-1, 2].map(x => at('beam', x, 0, -1, 'z', { n: 3 })), at('beam', 2, 1, 0, 'x', { n: 1 }), at('diff', 0, 0, 0), at('gear24', 1, 0, 0), at('gear8', 1, 2, 0), at('emotor', 2, 2, 0), at('axle', 0, 0, 1, 'z', { n: 2 }), at('axle', 0, 0, -2, 'z', { n: 2 })] },
  { id: 'kit-lock', name: 'Differential with clutch', sits: 'middle', desc: 'The same motor and differential, plus a clutch: press V while driving to lock both shafts together on rough ground. Click between two rails, then add driven corners.', grips: across(0, 3, -2),
    parts: [...[-2, 3].map(x => at('beam', x, 0, -1, 'z', { n: 3 })), at('beam', -1, 0, 0, 'x', { n: 1 }), at('beam', 3, 1, 0, 'x', { n: 1 }), at('diff', 0, 0, 0), at('axle', 1, 0, 0, 'x', { n: 2 }), at('gear24', 2, 0, 0), at('gear8', 2, 2, 0), at('emotor', 3, 2, 0),
      at('axle', 0, 0, 1, 'z', { n: 2 }), at('axle', 0, 0, -2, 'z', { n: 2 }), at('beam', 0, 1, 0, 'x', { n: 1 }), at('clutch', 0, 2, 0, 'z', { tune: 0 }), ...[1, -1].flatMap(z => [at('gear16', 0, 2, z, 'z'), at('gear16', 0, 0, z, 'z')])] },
  { id: 'kit-driven', name: 'Driven corner', sits: 'side', desc: 'A sprung wheel that an engine can turn: the arm folds on a hinge and the shaft bends beside it. Put it where a shaft comes out through the side of the frame.', wants: 'Fits here, but no shaft reaches it yet', grips: [[[0, 0, 0], [0, 0, -1]], [[1, 0, 0], [0, 0, -1]]],
    parts: [at('hinge', 0, 0, 0, 'z'), at('beam', 0, 1, 0, 'y', { n: 3, color: PAINT }), at('beam', 0, 0, 1, 'z', { n: 2 }), at('beam', 1, 0, 2, 'x', { n: 1 }), at('ujoint', 1, 0, 0, 'z'), at('axle', 1, 0, 1, 'z', { n: 3 }), at('wheelM', 1, 0, 3, 'z'), at('shock', 0, 3, 0, 'x', { to: [0, -3, 2], tune: 3 })] },
  { id: 'kit-steered', name: 'Steered corner', sits: 'side', desc: 'A sprung wheel that turns with A and D: a hinge and shock absorber carry the arm, and a servo at its tip steers. Click the outside of the frame; it needs no shaft.', grips: [[[0, 0, 0], [0, 0, -1]]],
    parts: [at('beam', 0, 0, 0, 'z', { n: 2, color: PAINT }), at('beam', 0, 1, 1, 'y', { n: 3, color: PAINT }), at('hinge', 1, 1, 1), at('beam', 2, 1, 1, 'x', { n: 2 }), at('servo', 4, 1, 1, '-y'), at('beam', 4, 0, 1, 'x', { n: 1 }), at('wheelM', 4, 0, 2, 'z'), at('shock', 0, 3, 1, 'x', { to: [3, -2, 0] })] },
  { id: 'kit-bevel', name: 'Corner drive', sits: 'any', desc: 'Two bevel gears take a shaft round a corner. Join a motor to one end and whatever it should turn to the other.', wants: 'Fits here. Join a shaft to either end', grips: [[[3, 0, 0], [1, 0, 0]], [[0, 0, 3], [0, 0, 1]], [[2, 0, 1], [0, -1, 0]], [[2, 0, 1], [1, 0, 0]], [[1, 0, 2], [0, 0, 1]], [[2, 0, 2], [0, -1, 0]]],
    parts: [at('beam', 2, 0, 0, 'z', { n: 3, color: PAINT }), at('beam', 0, 0, 2, 'x', { n: 2, color: PAINT }), at('axle', 1, 0, 0, 'x', { n: 3 }), at('axle', 0, 0, 1, 'z', { n: 3 }), at('bevel16', 1, 0, 0), at('bevel16', 0, 0, 1, 'z')] },
  { id: 'kit-rack', name: 'Rack steering', sits: 'middle', desc: 'A front axle that steers with A and D: a steering motor turns a small gear, the gear pushes a rack sideways, and a link on either side swings a wheel round on its hinge. Click the front of the frame.', grips: [[[0, 0, 0], [-1, 0, 0]], [[0, 0, 1], [-1, 0, 0]], [[0, 0, -1], [-1, 0, 0]]],
    parts: [...[0, 4].map(x => at('beam', x, 1, -1, 'z', { n: 3 })), at('beam', 0, 0, -1, 'z', { n: 3 }), at('panel', 0, 2, 0, 'x', { n: 5, color: PAINT }), at('beam', 4, 0, -1, 'z', { n: 3, color: PAINT }), at('helm', 3, 1, 0, 'x', { tune: 3 }), at('gear8', 2, 1, 0), at('guide', 1, 0, 0), at('rack', 2, 0, -1, 'z', { n: 3, color: 1 }),
      ...[1, -1].flatMap(s => [spec('hinge', [4, 0, 2 * s], ROTS.findIndex(r => eq(r[0], [0, 0, s]) && r[2][1] !== 0), { color: DARK }), at('beam', 2, 0, 3 * s, 'x', { n: 3, color: PAINT }), at('wheelM', 4, 0, 4 * s, 'z'), at('link', 2, 0, s, 'x', { to: [0, 0, 2 * s], color: 3 })])] },
  { id: 'kit-turret', name: 'Turret ring', sits: 'top', desc: 'A slewing ring with a worm at its rim: R and F turn it, slowly, and it stays where you leave it. Put it on top of the machine and build the turret, or a crane, on the panel.', spread: true, grips: [0, 2, -2].flatMap(z => [-2, 2, 3].map((x): [V3, V3] => [[x, -1, z], [0, -1, 0]])),
    parts: [...[-2, 2, 3].map(x => at('beam', x, -1, -2, 'z', { n: 5, color: PAINT })), at('slew', 0, 0, 0, 'y'), at('screw', 3, 0, 0, 'z'), at('emotor', 3, 0, 1, 'z', { channel: 'a', tune: 1 }), at('panel', -2, 1, 0, 'x', { n: 5, color: PAINT })] },
  { id: 'kit-crane', name: 'Crane arm', sits: 'top', desc: 'A worm lifts the arm with R and F and holds it there, and C works the magnet. Stand it on top of a beam, with something heavy at the other end.', grips: [[[-1, -2, 1], [0, -1, 0]]],
    parts: [at('beam', -1, -2, 1, 'y', { n: 5, color: PAINT }), at('turn', 0, 0, 1, 'z'), at('gear24', 0, 0, 0, 'z'), at('screw', 0, 2, 0), at('emotor', -2, 2, 0, 'x', { channel: 'a' }), at('beam', 0, 0, 2, 'x', { n: 6, color: 1 }), at('magnet', 5, -1, 2, '-y')] },
];
export const kitOf = (id: string): Kit | undefined => KITS.find(k => k.id === id);

/** The parts of a kit as they come out of the box, for its picture. */
export const kitParts = (k: Kit, color = 0): PartSpec[] => k.parts.map(p => ({ ...p, color: p.color === PAINT ? color : p.color }));

const turned = (p: PartSpec, r: number): PartSpec => ({ ...p, pos: apply(ROTS[r], p.pos), rot: ROTS.findIndex(q => [0, 1].every(i => eq(q[i], apply(ROTS[r], ROTS[p.rot][i])))), ...(p.to ? { to: apply(ROTS[r], p.to) } : {}) });
interface Way { parts: PartSpec[]; grips: [V3, V3][] }
const made = new Map<string, Way[]>();
/** Every way round a kit can go: turned on the spot, and for corners also left and right handed. */
function ways(k: Kit): Way[] {
  let w = made.get(k.id);
  if (!w) {
    const flat = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]].map(d => ROTS.findIndex(r => eq(r[0], d as V3) && r[1][1] === 1)), all = k.sits === 'any' ? [...flat, ...ROTS.keys()].filter((r, i, l) => l.indexOf(r) === i) : flat;
    const flip = (v: V3): V3 => [v[0], v[1], -v[2] + 0], hands: Way[] = [{ parts: k.parts, grips: k.grips }];
    if (k.sits === 'side') hands.push({ parts: k.parts.map(mirrored), grips: k.grips.map(([c, n]) => [flip(c), flip(n)]) });
    made.set(k.id, w = all.flatMap(r => hands.map(h => ({ parts: h.parts.map(p => turned(p, r)), grips: h.grips.map(([c, n]): [V3, V3] => [apply(ROTS[r], c), apply(ROTS[r], n)]) }))));
  }
  return w;
}

/** The open ends of a part's shafts: the cell just beyond, and the way it faces. */
function ends(p: PartSpec): string[] {
  const def = defOf(p), R = ROTS[p.rot];
  if (p.id === 'axle') { const d = dirOf(p), b = mul(d, -1); return [`${key(add(p.pos, mul(d, p.n)))}|${key(d)}`, `${key(add(p.pos, b))}|${key(b)}`]; }
  return def.shafts.flatMap(s => s.ports.map(v => { const d = apply(R, v); return `${key(add(add(p.pos, apply(R, s.cell)), d))}|${key(d)}`; }));
}
const facing = (e: string) => { const [c, d] = e.split('|').map(s => s.split(',').map(Number) as V3); return `${key(sub(c, d))}|${key(mul(d, -1))}`; };

export interface KitProposal { parts: PartSpec[]; twin: PartSpec[]; why: string | null; say: string | null }
let last: { key: string; build: Build; out: KitProposal } | null = null;
/** Where would this kit go, given what the cursor is touching? `twin` is its mirror image, when there is room for one. */
export function proposeKit(build: Build, tool: Tool, hit: Hit, mirror: boolean): KitProposal {
  const k = JSON.stringify([build.version, tool.id, tool.turn, tool.color, hit.cell, hit.normal, mirror]);
  if (last?.build !== build || last.key !== k) last = { key: k, build, out: work(build, tool, hit, mirror) };
  return last.out;
}
function work(build: Build, tool: Tool, hit: Hit, mirror: boolean): KitProposal {
  const a = build.mid.axis, kit = kitOf(tool.id)!, open = new Set(build.parts.flatMap(ends)), solids = build.parts.flatMap(p => (defOf(p).layer === 'solid' ? cells(p) : []));
  const mean = (i: number) => (solids.length ? (Math.min(...solids.map(c => c[i])) + Math.max(...solids.map(c => c[i]))) / 2 : 0), mid: V3 = [mean(0), 0, mean(2)];
  const move = (w: Way, by: V3) => w.parts.map(p => ({ ...p, pos: add(p.pos, by), color: p.color === PAINT ? tool.color : p.color }));
  interface Spot { parts: PartSpec[]; why: string | null; joins: number; score: number[] }
  const weigh = (w: Way, by: V3, order: number): Spot => {
    const parts = move(w, by), { grips } = w;
    let why = build.trial(parts); const joins = parts.flatMap(ends).filter(e => open.has(facing(e))).length, cs = parts.flatMap(p => (defOf(p).layer === 'solid' ? cells(p) : []));
    const touches = cs.filter(c => DIRS.some(d => build.solid.has(key(add(c, d))))).length, centre = mul(cs.reduce(add, [0, 0, 0] as V3), 1 / cs.length), off = sub(centre, mid), from = sub(hit.cell, mid);
    if (kit.sits === 'middle' && new Set(kit.grips.map(g => key(g[1]))).size > 1 && hit.part && new Set(grips.filter(([c, n]) => build.solid.has(key(add(add(c, by), n)))).map(([, n]) => key(n))).size < 2) why = 'It goes between two rails, with three empty studs between them';
    // Corners go on the outside, with their wheel towards the nearer end of the frame; the rest stay close to where the cursor is.
    const lean = kit.sits === 'side' ? Math.sign(from[a] || 1) * off[a] * 2 + Math.sign(from[2 - a] || 1) * off[2 - a] : kit.sits === 'middle' ? -Math.abs(off[a]) * 2 - Math.abs(by[2 - a] - hit.cell[2 - a]) : 0;
    return { parts, why, joins, score: [why ? 0 : cs.some(c => c[1] < 0) ? 0.5 : 1, Math.min(joins, 1), -order, kit.sits === 'middle' || kit.spread ? touches : 0, lean] };
  };
  const better = (a: Spot, b: Spot) => { const i = a.score.findIndex((x, n) => Math.abs(x - b.score[n]) > 1e-9); return i < 0 ? 0 : b.score[i] - a.score[i]; };
  // For each way round, the best place near the cursor. R goes through the ways, best first.
  const spots = ways(kit).flatMap(w => {
    const list: Spot[] = [];
    if (hit.part) {
      const faces = [hit.normal, ...(kit.sits === 'any' ? [] : DIRS.filter(d => !eq(d, hit.normal)))];
      // A face that does not suit the kit passes the click on to the other sides of the same stud.
      faces.forEach((n, i) => { for (const [c, g] of w.grips) if (eq(g, mul(n, -1))) list.push(weigh(w, sub(add(hit.cell, n), c), Math.min(i, 1))); });
    }
    if (!hit.part || !kit.grips.length) {
      const low = Math.min(...w.parts.flatMap(cells).map(c => c[1])), mid = kit.sits === 'middle' && mirror && axisOf(dirOf(w.parts[0])) !== 1 ? Math.round(build.mid.at) : null, z = a === 2 && mid !== null ? mid : hit.cell[2], x = a === 0 && mid !== null ? mid : hit.cell[0];
      list.push(weigh(w, [x, -low, z], 0));
      // Clicked through the gap in a frame: settle in between its rails.
      if (kit.sits === 'middle' && kit.grips.length && solids.length) for (let y = 0; y < 4; y++) for (let dx = -2; dx <= 2; dx++) { const s = weigh(w, [x + dx, y - low, z], 0); if (!s.why && s.score[3] > 1) list.push(s); }
    }
    return list.length ? [list.sort(better)[0]] : [];
  }).sort(better);
  if (!spots.length) return { parts: move(ways(kit)[0], sub(add(hit.cell, hit.normal), kit.grips[0]?.[0] ?? [0, 0, 0])), twin: [], why: kit.sits === 'top' ? 'Stand it on top of a beam' : 'Click the side of a beam for this one', say: null };
  const best = spots[mod(tool.turn, spots.length)], twin = mirror ? best.parts.map(build.mirrored) : [], cover = (l: PartSpec[]) => l.flatMap(cells).map(key).sort().join(' ');
  const two = !best.why && twin.length && cover(twin) !== cover(best.parts) && !build.trial([...best.parts, ...twin]);
  return { parts: best.parts, twin: two ? twin : [], why: best.why, say: best.why ? null : best.joins ? 'Its shaft joins the one here' : kit.wants ?? null };
}
