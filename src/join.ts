import type { V3 } from './math.ts';
import { add, axisOf, eq, key, sub } from './math.ts';
import type { Build, Part, PartSpec } from './build.ts';
import { defOf, dirOf, meshes, spec } from './build.ts';
import { PARTS } from './parts.ts';
import { isRack, rackSay } from './racks.ts';
import { chainOn } from './chain.ts';
import type { Hit, Ray } from './placement.ts';
import { besideOffsets } from './placement.ts';

/**
 * Help with putting ordinary gears next to each other: rings where the gear in hand would mesh, and, where it would
 * not, which gear or which spot would. Everything suggested here has been tried against the real rules first.
 */
export interface Join {
  part: PartSpec; why: string | null; say: string | null;
  /** gears drawn as rings: places that work */
  rings: PartSpec[];
  /** the gear a click takes into the hand instead, when the one in hand can never work here */
  take: string | null;
}
const SIZES = [8, 16, 24, 32, 40, 48].map(t => `gear${t}`);
const plain = (id: string) => !!PARTS[id]?.gear && !PARTS[id].gear!.kind;
const r = (p: { id: string }) => PARTS[p.id].gear!.r, teeth = (p: { id: string }) => `${PARTS[p.id].gear!.teeth}T`;
const a = (p: { id: string }) => `${p.id === 'gear8' ? 'an' : 'a'} ${teeth(p)}`, up = (s: string) => s[0].toUpperCase() + s.slice(1);
const axis = (p: PartSpec) => axisOf(dirOf(p));
/** How far apart two gears are, measured across their axles, and along them. */
const apart = (p: PartSpec, q: PartSpec) => { const d = sub(q.pos, p.pos), i = axis(p), along = Math.abs(d[i]); d[i] = 0; return { across: Math.hypot(...d), along }; };
const gearsLike = (build: Build, p: PartSpec) => build.parts.filter(q => plain(q.id) && axis(q) === axis(p));

/** Would a shaft or the side of a beam hold a gear here? */
export function supported(build: Build, p: PartSpec): boolean {
  const lined = (c: V3) => { const x = build.axle.get(key(c)); return !!x && axis(x) === axis(p); }, d = dirOf(p), sides = [add(p.pos, d), sub(p.pos, d)];
  return lined(p.pos) || sides.some(c => build.solid.has(key(c)) || lined(c));
}
/** Free places where this gear would mesh with that one. Places with nothing to hold a gear only count when there is no better one. */
function around(build: Build, id: string, g: PartSpec): PartSpec[] {
  const free = besideOffsets(r({ id }) + r(g), axis(g)).map(o => spec(id, add(g.pos, o), g.rot)).filter(p => !build.blocked(p)), high = free.filter(p => p.pos[1] >= 0), all = high.length ? high : free, held = all.filter(p => supported(build, p));
  return held.length ? held : all;
}

let memo: { build: Build; version: number; found: Map<string, unknown> } | null = null;
/** The bench is asked again every frame, but the answer only changes with the machine. */
function once<T>(build: Build, k: string, work: () => T): T {
  if (memo?.build !== build || memo.version !== build.version) memo = { build, version: build.version, found: new Map() };
  if (!memo.found.has(k)) memo.found.set(k, work());
  return memo.found.get(k) as T;
}
const spots = (build: Build, id: string, g: Part) => once(build, `spots ${id} ${g.uid}`, () => around(build, id, g));

/** Another gear in place of `g` that would mesh with `p`, without costing `g` a neighbour it already turns. */
function instead(build: Build, p: PartSpec, g: Part): string | null {
  if (defOf(g).gear!.ring) return null; const mates = build.parts.filter(q => q !== g && meshes(g, q));
  return [p.id, ...SIZES].find(id => { const n = { ...g, id }; return id !== g.id && meshes(n, p) && mates.every(q => meshes(n, q)) && build.without([g.uid], () => !build.trial([n, p])); }) ?? null;
}
/** Gears of some sizes never line up on the grid: 8T, 24T and 40T are one family, 16T, 32T and 48T the other. */
export const needChain = (p: PartSpec, q: PartSpec) => plain(p.id) && plain(q.id) && !besideOffsets(r(p) + r(q), 2).length;
/** What to do about a gear that does not mesh with the one beside it. */
function remedy(build: Build, p: PartSpec, g: Part, no: boolean, carried: boolean): Pick<Join, 'rings' | 'take'> & { text: string } {
  const never = !besideOffsets(r(p) + r(g), axis(g)).length, own = never ? [] : spots(build, p.id, g);
  const lead = never ? `${teeth(p)} and ${teeth(g)} gears never join directly, only with a chain` : `Too ${apart(p, g).across < r(p) + r(g) ? 'close to' : 'far from'} the ${teeth(g)} gear to join it`;
  const fits = SIZES.map(id => ({ ...p, id })).find(q => q.id !== p.id && meshes(q, g) && !build.blocked(q));
  const click = no && !carried, answer = (text: string, rings: PartSpec[], take: string | null = null) => ({ text: `${lead}. ${text.trim()}`, rings, take });
  // Two gears that stay apart can still share a chain.
  const chain = !no && !build.trial([p, spec('chain', p.pos, g.rot, { to: sub(g.pos, p.pos) })]) ? (never ? ' ' : ', or link them with a chain') : '';
  if (own.length) return answer(`Put it on a ring${chain ? chain : fits ? `, or use ${a(fits)} here` : ''}`, own);
  if (fits) return click ? answer(`Click to take ${a(fits)}, which fits here`, [fits], fits.id) : answer(`${up(a(fits))} would join it here${chain}`, [fits]);
  const other = instead(build, p, g), swap = other ? (other === p.id ? `use ${teeth(p)}s for both` : `change the ${teeth(g)} to ${a({ id: other })}`) : null;
  const near = SIZES.filter(id => id !== p.id).flatMap(id => spots(build, id, g)).sort((x, y) => apart(x, p).across - apart(y, p).across)[0];
  if (near) return answer(`${click ? `Click to take ${a(near)} for the ring` : `${up(a(near))} fits on the ring`}${chain ? chain : swap ? `, or ${swap}` : ''}`, [near], click ? near.id : null);
  if (chain) return answer('Link them with a chain', []);
  if (swap) return answer(up(swap), []);
  return answer(never ? '8T, 24T and 40T gears all join each other, and so do 16T, 32T and 48T' : 'There is no free spot beside it. Make some room first', []);
}

/** Where the cursor crosses the plane a gear turns in. */
function crossing(ray: Ray, g: PartSpec): { t: number; at: V3 } | null {
  const i = axis(g); if (Math.abs(ray.d[i]) < 0.05) return null;
  const t = (g.pos[i] - ray.o[i]) / ray.d[i]; return t > 0 ? { t, at: [0, 1, 2].map(k => (k === i ? g.pos[i] : ray.o[k] + ray.d[k] * t)) as V3 } : null;
}
/** The gear the player is most likely trying to join: the one beside the spot, or else the one nearest the cursor. */
function neighbour(build: Build, id: string, hit: Hit | null, ray: Ray, p: PartSpec | null): Part | null {
  let best: Part | null = null, least = 1.01;
  const on = hit?.part;
  if (p && on && plain(on.id) && axis(on) === axis(p) && apart(p, on).along === 0) return on;
  if (p) for (const g of gearsLike(build, p)) { const { across, along } = apart(p, g), gap = across - r(p) - r(g); if (along === 0 && gap < least) { least = gap; best = g; } }
  if (best) return best;
  least = 2 * PARTS[id].gear!.r + 0.7;
  for (const g of build.parts) if (plain(g.id)) {
    const c = crossing(ray, g); if (!c || hit && c.t > hit.t + 2) continue;
    const gap = Math.hypot(...sub(c.at, g.pos)) - r(g); if (gap < least) { least = gap; best = g; }
  }
  return best;
}

/** Look again at where a gear in hand is about to go. `got` is what plain placement makes of it. */
export function join(build: Build, id: string, hit: Hit | null, ray: Ray, got: { part: PartSpec; why: string | null } | null, carried = false): Join | null {
  const as = (j: Partial<Join> = {}): Join | null => (got ? { ...got, say: null, rings: [], take: null, ...j } : null);
  const racked = got && !got.why && (isRack({ id }) || plain(id)) ? rackSay(build, got.part) : null; if (racked) return as({ say: racked });
  if (!plain(id)) return as();
  const g = neighbour(build, id, hit, ray, got?.part ?? null); if (!g) return as();
  const own = spots(build, id, g), c = crossing(ray, g);
  // A ring is easy to hit: its middle always counts, and all of it when there is nothing better under the cursor.
  if (c && (!hit || c.t < hit.t) && !(hit?.part && defOf(hit.part).layer === 'axle' && got && !got.why)) {
    const off = (p: PartSpec) => Math.hypot(...sub(p.pos, c.at)), near = [...own].sort((x, y) => off(x) - off(y))[0];
    if (near && off(near) < (!got || got.why ? Math.max(0.5, PARTS[id].gear!.r * 0.9) : 0.5)) got = { part: { ...(got?.part ?? near), pos: near.pos, rot: near.rot }, why: null };
  }
  if (!got) return null;
  const { part, why } = got, k = `${id} ${key(part.pos)} ${g.uid} ${part.rot}`;
  if (why) return /^Too close to|never line up/.test(why) && axis(g) === axis(part) && apart(part, g).along === 0 && apart(part, g).across - r(part) - r(g) < 0.95 && !meshes(part, g) ? once(build, `${k} no ${carried}`, () => { const m = remedy(build, part, g, true, carried); return as({ why: m.text, rings: m.rings, take: m.take }); }) : as({ rings: own });
  return once(build, k, () => {
    const joins = gearsLike(build, part).filter(q => meshes(part, q)), rings = own.filter(p => !eq(p.pos, part.pos));
    if (joins.length) return as({ rings, say: `Joins the ${[...new Set(joins.map(teeth))].join(' and ')} gear${joins.length > 1 ? 's' : ''}${supported(build, part) ? '' : ', but nothing holds it up yet'}` });
    const near = beside(build, part); if (!near) return as({ rings });
    // Stacked on a gear that was just placed, that would read as if the new one did not touch.
    if (apart(part, near).along && gearsLike(build, part).some(q => apart(part, q).across === 0 && apart(part, q).along === 1)) return as({ rings });
    if (apart(part, near).along) return as({ rings, say: `Not level with the ${teeth(near)} gear, so they do not touch` });
    const m = remedy(build, part, near, false, carried); return as({ rings: m.rings, say: m.text });
  });
}
/** A gear so near to this one that they look joined, though nothing on this one meshes. */
export function beside(build: Build, p: PartSpec): Part | null {
  if (!plain(p.id) || build.parts.some(q => meshes(p, q)) || chainOn(build.parts, p)) return null;
  let best: Part | null = null, least = 1.01;
  for (const g of gearsLike(build, p)) { const { across, along } = apart(p, g), gap = across - r(p) - r(g) + (along ? 0.5 : 0); if (across > 0 && along < 2 && gap < least) { least = gap; best = g; } }
  return best;
}
export const notTouching = (build: Build, p: Part) => once(build, `beside ${p.uid}`, () => { const g = beside(build, p); return g && `does not touch the ${teeth(g)} gear${needChain(p, g) ? '. These two sizes need a chain' : ''}`; });
