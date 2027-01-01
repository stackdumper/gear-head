import type { V3 } from './math.ts';
import { ROTS, add, axisOf, clamp, cross, dominant, dot, eq, mul, qrot, signOf, sub } from './math.ts';
import type { Build, Part, PartSpec } from './build.ts';
import { cells, defOf, dirOf, spec } from './build.ts';
import type { Constraint, Joint, Machine } from './drivetrain.ts';
import { heads } from './faces.ts';
import type { Hit, Tool } from './placement.ts';
import { PARTS, orientations } from './parts.ts';

/**
 * Racks: straight bars with teeth. The pitch line, where gear and rack roll on each other, is the face of the stud on the toothed side,
 * so a gear fits when its rim comes to a whole stud less a half: 8T, 24T and 40T. A rack slides on a guide, and gear and guide
 * both have to stay on it: that alone says how far it can go. Racks end to end in one line work as a single long one.
 */
export const isRack = (p: { id: string }) => !!defOf(p).rack, isGuide = (p: { id: string }) => p.id === 'guide';
/** The way the teeth of a rack point. */
export const teethSide = (p: PartSpec): V3 => ROTS[p.rot][1];
const plain = (p: { id: string }) => { const g = defOf(p).gear; return !!g && !g.kind && !g.ring; };
const fits = (r: number) => (r + 0.5) % 1 === 0;
export const ONLY = 'A rack takes 8T, 24T and 40T gears. The others never line up with it';

/** Does this gear run on this rack, in either order? */
export function onRack(p: PartSpec, q: PartSpec): boolean {
  const [g, k] = isRack(q) ? [p, q] : [q, p]; if (!isRack(k) || !plain(g)) return false;
  const up = teethSide(k), x = dirOf(k), d = sub(g.pos, k.pos), across = 3 - axisOf(up) - axisOf(x), along = dot(d, x);
  return axisOf(dirOf(g)) === across && d[across] === 0 && dot(d, up) === defOf(g).gear!.r + 0.5 && along >= 0 && along < k.n;
}

/** A gear on a rack. The rack belongs to piece `b`, the gear to piece `a`; for one turn of the shaft by a radian the rack moves `c` studs along `dir`, past the gear. */
export interface RackMesh { gear: Part; rack: Part; node: number; a: number; b: number; dir: V3; /** where they touch, on the bench */ at: V3; c: number; /** the guide between the two pieces, and whether it counts the same way */ guide: Joint; way: 1 | -1 }
interface Made { parts: Part[]; bodyOf: Map<number, number>; joints: Joint[]; constraints: Constraint[]; shaft: (uid: number, i: number) => number }
/** Several racks in one line, as one: from and to are studs along the axis. */
interface Run { racks: Part[]; body: number; axis: number; from: number; to: number }

function runsOf(m: Made): Run[] {
  const runs: Run[] = [], list = m.parts.filter(isRack).map(p => { const a = axisOf(dirOf(p)), cs = cells(p).map(c => c[a]); return { p, a, from: Math.min(...cs), to: Math.max(...cs) }; }).sort((x, y) => x.from - y.from);
  for (const { p, a, from, to } of list) {
    const on = runs.find(r => { const q = r.racks[0]; return r.axis === a && r.body === m.bodyOf.get(p.uid) && r.to === from - 1 && eq(teethSide(q), teethSide(p)) && [0, 1, 2].every(i => i === a || q.pos[i] === p.pos[i]); });
    if (on) { on.racks.push(p); on.to = to; } else runs.push({ racks: [p], body: m.bodyOf.get(p.uid)!, axis: a, from, to });
  }
  return runs;
}

/** Which gears move which racks on this machine, and how far every guide lets go. A rack that is fast to the piece with its gear holds that gear still. */
export function fitRacks(m: Made, notes: Machine['notes'], off: (a: number, b: number) => boolean): { racks: RackMesh[]; travel: Map<number, [number, number]> } {
  const racks: RackMesh[] = [], travel = new Map<number, [number, number]>(), guides = m.joints.filter(j => isGuide(j.part)); if (!m.parts.some(isRack)) { for (const j of guides) notes.push({ uid: j.part.uid, text: EMPTY }); return { racks, travel }; }
  const runs = runsOf(m), ends = new Map<string, [number, number]>(), pairOf = (j: Joint) => `${j.a} ${j.b} ${axisOf(j.about)}`, cut = (k: string, lo: number, hi: number) => { const e = ends.get(k) ?? [-Infinity, Infinity]; ends.set(k, [Math.max(e[0], lo), Math.min(e[1], hi)]); };
  for (const j of guides) {
    const at = heads(j.part)[0], run = runs.find(r => r.racks.some(p => cells(p).some(c => eq(c, at)))), a = axisOf(j.about);
    if (!run) notes.push({ uid: j.part.uid, text: EMPTY }); else if (run.axis !== a) notes.push({ uid: j.part.uid, text: 'It slides across the rack instead of along it. Turn it a quarter' }); else cut(pairOf(j), at[a] - run.to, at[a] - run.from);
  }
  for (const run of runs) for (const gear of m.parts) {
    const rack = plain(gear) ? run.racks.find(p => onRack(gear, p) && !off(gear.uid, p.uid)) : undefined; if (!rack) continue;
    const a = m.bodyOf.get(gear.uid)!, b = run.body, node = m.shaft(gear.uid, 0);
    if (a === b) { m.constraints.push({ terms: [[node, 1]], still: true }); notes.push({ uid: rack.uid, text: 'This rack is fast to the same piece as its gear, so neither can move. Hold it only with a Rack guide, and keep its ends and its back clear of the frame' }); continue; }
    const guide = guides.find(j => axisOf(j.about) === run.axis && (j.a === a && j.b === b || j.a === b && j.b === a));
    if (!guide) { notes.push({ uid: rack.uid, text: 'Nothing leads this rack past its gear, so they do not hold together. Put a Rack guide between it and the piece with the gear' }); continue; }
    const way = guide.a === a ? 1 : -1, x = gear.pos[run.axis], up = teethSide(rack), dir: V3 = [0, 0, 0], ax: V3 = [0, 0, 0]; dir[run.axis] = 1; ax[axisOf(dirOf(gear))] = 1;
    if (way > 0) cut(pairOf(guide), x - run.to, x - run.from); else cut(pairOf(guide), run.from - x, run.to - x);
    const r = defOf(gear).gear!.r; racks.push({ gear, rack, node, a, b, dir, at: add([gear.pos[0], gear.pos[1] + 0.5, gear.pos[2]], mul(up, -r)), c: -r * dot(cross(ax, up), dir), guide, way });
  }
  for (const j of guides) { const e = ends.get(pairOf(j)); if (!e) continue; travel.set(j.part.uid, e[0] <= e[1] ? e : [0, 0]); if (e[1] - e[0] < 0.5) notes.push({ uid: j.part.uid, text: 'This rack is too short to go anywhere: gear and guide have to stay on it. Make it longer' }); }
  return { racks, travel };
}
const EMPTY = 'It holds no rack yet. Put a Rack on its yellow side, with the teeth away from it';

// ---- on the move ------------------------------------------------------------------------------------------
/** The most a rack can be pushed with before its teeth jump over those of the gear, and how far apart two teeth are. */
export const PUSH = 24000, TOOTH = Math.PI / 8;
type RowOf = (a: number, la: V3, aa: V3, b: number, lb: V3, ab: V3, node: number, coef: number, o: object) => { lam: number };
interface State { p: V3; q: [number, number, number, number]; com: V3 }
export interface RackState { k: RackMesh; /** what is left between the turning of the gear and the place of the rack; NaN until it is first looked at */ offset: number; /** how hard the gear pushes the rack along `dir`, evened out */ force: number; row: { lam: number } | null }
export class Racks {
  list: RackState[] = [];
  fit(m: Machine) { this.list = m.racks.map(k => ({ k, offset: NaN, force: 0, row: null })); }
  /** In the middle of a step: gear and rack move as one where they touch, with the same push on both. */
  step(S: State[], row: RowOf, angle: number[], slid: (j: Joint) => number, H: number) {
    for (const r of this.list) {
      const { a, b, dir, at, c, node } = r.k, A = S[a], B = S[b], d = qrot(A.q, dir), x = add(A.p, qrot(A.q, at)), ra = sub(x, A.com), rb = sub(x, B.com), gone = slid(r.k.guide) * r.k.way - c * angle[node];
      if (Number.isNaN(r.offset)) r.offset = gone; let err = gone - r.offset; if (Math.abs(err) > TOOTH / 2) { const by = Math.sign(err) * TOOTH; r.offset += by; err -= by; }
      r.row = row(a, mul(d, -1), mul(cross(ra, d), -1), b, d, cross(rb, d), node, -c, { bias: clamp(err, -0.2, 0.2) * 12, lo: -PUSH * H, hi: PUSH * H });
    }
  }
  after(H: number) { for (const r of this.list) if (r.row) { r.force += (r.row.lam / H - r.force) * 0.3; r.row = null; } }
}
/** What a guide does: the rack does not twist in it, rubs a little, and comes to a stop where its teeth end. */
export function glides(value: number, ends: [number, number] | undefined, ax: V3, firm: (r: never) => void, point: unknown, twist: unknown, H: number) {
  const on = point as (d: V3, o?: object) => never, [lo, hi] = ends ?? [-1, 1]; firm((twist as typeof on)(ax)); on(ax, { lo: -6 * H, hi: 6 * H });
  if (value < lo + 0.3) on(ax, { bias: ((value - lo) / H) * 0.2, lo: 0 }); if (value > hi - 0.3) on(ax, { bias: ((value - hi) / H) * 0.2, hi: 0 });
}

// ---- on the bench ------------------------------------------------------------------------------------------
const turnedTo = (id: string, x: V3, y?: V3, z?: V3) => orientations(PARTS[id]).find(r => axisOf(ROTS[r][0]) === axisOf(x) && (id === 'rack' || eq(ROTS[r][0], x)) && (!y || eq(ROTS[r][1], y)) && (!z || axisOf(ROTS[r][2]) === axisOf(z)));
/** Where a gear goes on a rack, a rack on a gear, a guide or another rack, and a guide on a rack. Null when this is something else. */
export function proposeRack(build: Build, tool: Tool, hit: Hit): { part: PartSpec; why: string | null } | null {
  const on = hit.part, def = PARTS[tool.id]; if (!on) return null; const make = (pos: V3, rot: number, n = 1) => spec(tool.id, pos, rot, { n, color: tool.color });
  if (isRack(on)) {
    const up = teethSide(on), x = dirOf(on), side = Math.abs(dot(hit.normal, x)) !== 1;
    if (plain({ id: tool.id })) { if (!side || eq(hit.normal, mul(up, -1))) return null; const d = def.gear!.r + 0.5; return { part: make(add(hit.cell, mul(up, Math.ceil(d))), turnedTo(tool.id, cross(x, up))!), why: fits(def.gear!.r) ? null : ONLY }; }
    if (tool.id === 'guide' && side && !eq(hit.normal, up)) return { part: make(add(hit.cell, hit.normal), turnedTo('guide', mul(hit.normal, -1), undefined, x)!), why: null };
    if (tool.id === 'rack' && !side) return { part: make(add(hit.cell, mul(hit.normal, dot(hit.normal, dirOf({ ...on })) > 0 ? 1 : tool.n)), on.rot, tool.n), why: null };
    return null;
  }
  if (tool.id !== 'rack') return null;
  const put = (mid: V3, x: V3, up: V3) => { const rot = turnedTo('rack', x, up)!; return make(sub(mid, mul(dirOf({ rot } as PartSpec), (tool.n - 1) >> 1)), rot, tool.n); };
  if (isGuide(on) && eq(hit.normal, dirOf(on))) {
    // Teeth towards a gear that is there already, or else away from the guide.
    const z = ROTS[on.rot][2], y = ROTS[on.rot][1], all = [dirOf(on), y, mul(y, -1)].map(up => put(heads(on)[0], z, up)); return { part: all.find(p => build.parts.some(g => onRack(g, p))) ?? all[0], why: null };
  }
  if (plain(on)) { const a = axisOf(dirOf(on)), off = sub(hit.point, on.pos); off[a] = 0; if (!hit.rim && Math.hypot(...off) < defOf(on).gear!.r * 0.5) return null; const o = dominant(off), d = defOf(on).gear!.r + 0.5; return { part: put(add(on.pos, mul(o, Math.ceil(d))), cross(dirOf(on), o), mul(o, -1)), why: fits(d - 0.5) ? null : ONLY }; }
  return null;
}
const reach = (g: PartSpec) => `one turn moves it ${(2 * Math.PI * defOf(g).gear!.r).toFixed(1)} studs`;
/** What to say about a gear or a rack in hand, when it is about a rack. */
export function rackSay(build: Build, p: PartSpec): string | null {
  if (isRack(p)) {
    const g = build.parts.find(q => onRack(q, p)), held = build.parts.some(q => isGuide(q) && cells(p).some(c => eq(c, heads(q)[0])));
    return g ? `The ${defOf(g).name} drives it: ${reach(g)}${held ? '' : '. It still needs a Rack guide behind it'}` : held ? 'It slides on its guide. An 8T, 24T or 40T gear on its teeth drives it' : build.parts.some(q => isRack(q) && cells(q).some(c => cells(p).some(d => Math.abs(signOf(sub(c, d))) === 1 && eq(sub(c, d), mul(dirOf(p), dot(sub(c, d), dirOf(p))))))) ? 'It makes the other rack longer' : 'It needs a Rack guide behind it, and room to slide';
  }
  if (!plain(p)) return null; const k = build.parts.find(q => isRack(q) && onRack(p, q)); return k ? `On the rack: ${reach(p)}` : null;
}
/** How far this rack, guide or gear on a rack can take things each way, or null when nothing slides. */
export function rackWay(m: Machine, p: Part): { back: number; ahead: number; mesh: RackMesh | null } | null {
  const mesh = m.racks.find(k => k.gear === p || k.rack === p || k.guide.part === p) ?? null, body = m.bodyOf.get(p.uid), j = mesh?.guide ?? m.joints.find(q => isGuide(q.part) && (q.part === p || isRack(p) && q.b === body)); if (!j) return null;
  const e = m.travel.get(j.part.uid); return e ? { back: -e[0] + 0, ahead: e[1], mesh } : null;
}
