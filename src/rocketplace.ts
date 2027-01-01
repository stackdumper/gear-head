import type { Build, Channel, Part, PartSpec } from './build.ts';
import { defOf, dirOf, spec } from './build.ts';
import type { V3 } from './math.ts';
import { ROTS, add, axisOf, eq, key, mul, sub } from './math.ts';
import type { Hit } from './placement.ts';
import { inRocket, isMotor, isNozzle, isTank, longOf, wideOf } from './rocketparts.ts';
import { standsOnStage } from './selflight.ts';

/** Where the parts of a rocket go on the bench. */

/** How long a fin is while nobody has chosen a length: longer on a thicker rocket. */
export const finLong = (on: { id: string; wide?: number } | null, n: number, sized?: boolean) => (sized || n !== 1 || !on || !inRocket(on.id) ? n : (wideOf(on) + 1) / 2);

/** The stud in the middle of its back end. */
export function tailOf(p: PartSpec): V3 { const e = defOf(p).shape ? (wideOf(p) - 1) / 2 : 0, R = ROTS[p.rot]; return add(p.pos, add(mul(R[1], e), mul(R[2], e))); }
const facing = (d: V3) => ROTS.findIndex(r => eq(r[0], d) && (d[1] ? r[1][0] === 1 : r[1][1] === 1));
/** One of these with the middle of its back end here. */
export function standing(id: string, tail: V3, dir: V3, n: number, wide: number, more: Partial<PartSpec> = {}): PartSpec {
  const shape = defOf({ id }).shape, rot = facing(dir), e = shape ? (wide - 1) / 2 : 0, R = ROTS[rot]; return spec(id, sub(tail, add(mul(R[1], e), mul(R[2], e))), rot, { n, ...(shape ? { high: wide, wide } : {}), ...more });
}
/** The key that a new nozzle listens to: that of its neighbours in the same row, or W for what rolls or has wings. One that sits on top of a stage gets the next pair of keys, so that it can wait. */
function keyFor(build: Build, p: PartSpec, next: boolean): Channel {
  const list = build.parts.filter(q => isNozzle(q.id)), a = axisOf(dirOf(p)), row = list.find(q => q.rot === p.rot && q.pos[a] === p.pos[a]); if (row) return row.channel;
  if (next && list.length) return (['a', 'b', 'c'] as const).find(k => !list.some(q => q.channel === k)) ?? 'a'; return list[0]?.channel ?? (build.parts.some(q => defOf(q).wheel || defOf(q).air?.steers) ? 'drive' : 'a');
}
/** Which way a rocket points, as far as this part of it tells: a tank alone points up, or ahead. */
function pointing(build: Build, p: Part): V3 {
  const a = axisOf(dirOf(p)), m = isTank(p.id) ? build.parts.find(q => inRocket(q.id) && !isTank(q.id) && axisOf(dirOf(q)) === a) : p; return m ? dirOf(m) : [0, 1, 2].map(i => +(i === a)) as V3;
}
/**
 * Where a part of a rocket goes when nobody turned it. On the bench it stands upright. On the end of a rocket it goes on in the same line, and on its side it lies along it.
 * On anything else a motor pushes against what it was put on. The first motor of a rocket goes behind the tank, whichever end was clicked.
 */
export function rocketPlace(build: Build, id: string, hit: Hit, n: number, wide: number, sized: boolean): PartSpec | null {
  if (id === 'release' && hit.part && inRocket(hit.part.id) && axisOf(hit.normal) !== axisOf(dirOf(hit.part))) return spec(id, add(hit.cell, hit.normal), facing(mul(hit.normal, -1).map(x => x + 0) as V3)); // at its side it takes hold of it, whatever that is joined to later
  if (!inRocket(id)) return null; const { part: on, normal: up, cell } = hit, axis = axisOf(up), shape = defOf({ id }).shape, mine = on && inRocket(on.id) ? on : null, line = mine ?? (on?.id === 'release' ? build.parts.find(p => isMotor(p.id)) ?? build.parts.find(p => inRocket(p.id)) : undefined);
  const rolls = build.parts.some(p => defOf(p).wheel || defOf(p).air?.steers), back = mul(up, -1).map(x => x + 0) as V3;
  const dir = !on ? up : line ? pointing(build, line) : on.id === 'release' ? up : isMotor(id) ? back : isTank(id) && axis && (axis === 2 || rolls) ? [1, 0, 0] as V3 : up, a = axisOf(dir), along = a === axis;
  if (mine && along && !sized && shape?.only!.includes(wideOf(mine))) wide = wideOf(mine); const w = shape ? wide : wideOf({ id }), long = longOf(id, n), mid = mine && a === axisOf(dirOf(mine)) && (w > 1 || wideOf(mine) === 1) ? tailOf(mine) : null;
  let tail: V3, next = false;
  if (along) {
    tail = mid ? [...mid] : [...cell]; tail[axis] = cell[axis] + up[axis] * (eq(dir, up) ? 1 : long); next = !!mine && eq(dir, up);
    if (mine && next && isMotor(id) && !build.parts.some(p => isMotor(p.id))) { next = false; let c = tailOf(mine); for (let q: Part | undefined = mine; q; q = build.solid.get(key(c))) c = sub(c, dir); tail = sub(c, mul(dir, long - 1)); }
  } else {
    tail = add(cell, mul(up, (w + 1) / 2)); const side = 3 - axis - a; if (mid) tail[side] = mid[side];
    if (mid && isMotor(id)) tail[a] = mine && dirOf(mine)[a] === dir[a] ? mid[a] : mid[a] + dirOf(mine!)[a] * (longOf(mine!.id, mine!.n) - 1); else tail[a] -= dir[a] * ((long - 1) >> 1); // side by side their tails line up
  }
  const p = standing(id, tail, dir, n, w); if (!isNozzle(id)) return p; const a0 = axisOf(dirOf(p)), row = build.parts.find(q => isNozzle(q.id) && q.rot === p.rot && q.pos[a0] === p.pos[a0]), auto = row ? row.auto : standsOnStage(build.parts, { ...p, uid: -1 }) ? 1 : undefined; return { ...p, channel: keyFor(build, p, next), ...(auto ? { auto } : {}) };
}
