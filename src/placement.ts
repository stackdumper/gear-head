import type { V3 } from './math.ts';
import { ROTS, add, apply, axisOf, cross, dominant, dot, eq, key, mul, sub } from './math.ts';
import type { Build, Part, PartSpec } from './build.ts';
import { BOUNDS, cells, defOf, dirOf, discRadius, halfStuds, midOf, spec } from './build.ts';
import { PARTS, cellsOf, orientations, signature } from './parts.ts';
import { proposeAcross } from './angled.ts';
import { isHollow, threaded } from './inbox.ts';
import { pickChain } from './chain.ts';
import { compile } from './drivetrain.ts';
import { wantsOut } from './freewheel.ts';
import { isTrack, pickTrack } from './track.ts';
import { isShock, pickShock } from './shock.ts';
import { isDriveshaft, isLink, isRope, pickLink } from './link.ts';
import { workPlace } from './workparts.ts';
import { gunPlace } from './gunparts.ts';
import { finLong, rocketPlace } from './rocketplace.ts';
import { proposeRack } from './racks.ts';
import { drawnOut, inHand, lets, proposeBody, strike } from './body.ts';

export interface Ray { o: V3; d: V3 }
export interface Hit { t: number; point: V3; part: Part | null; cell: V3; normal: V3; rim: boolean }
export interface Tool {
  id: string; n: number; color: number;
  /** body pieces: height and width, and whether the player gave it a size, so that it no longer takes that of its neighbour */ high?: number; wide?: number; sized?: boolean; /** painted or glass */ tune?: number;
  /** which of the places it could go, for gears that mesh across and for kits */ turn: number;
  /** which way round the player turned it, instead of the way it would lie by itself; only on faces that point this way when `on` is set */ rot?: number; on?: string;
}
/** The way round the player has chosen for this face, if any. */
const chosen = (tool: Tool, hit: Hit) => (tool.rot !== undefined && (tool.on === undefined || tool.on === key(hit.normal)) ? tool.rot : null);

function rayBox(r: Ray, lo: V3, hi: V3): { t: number; n: V3 } | null {
  let t0 = -Infinity, t1 = Infinity, n: V3 = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(r.d[i]) < 1e-9) { if (r.o[i] < lo[i] || r.o[i] > hi[i]) return null; continue; }
    let a = (lo[i] - r.o[i]) / r.d[i], b = (hi[i] - r.o[i]) / r.d[i], s = -1;
    if (a > b) { [a, b] = [b, a]; s = 1; }
    if (a > t0) { t0 = a; n = [0, 0, 0]; n[i] = s; }
    t1 = Math.min(t1, b);
  }
  return t0 <= t1 && t0 > 0 ? { t: t0, n } : null;
}
function rayDisc(r: Ray, c: V3, a: number, rad: number, half: number): { t: number; rim: boolean } | null {
  const [i, j] = [0, 1, 2].filter(k => k !== a), o = sub(r.o, c);
  let best: { t: number; rim: boolean } | null = null;
  const take = (t: number, rim: boolean) => { if (t > 0 && (!best || t < best.t)) best = { t, rim }; };
  if (Math.abs(r.d[a]) > 1e-9) for (const s of [-half, half]) { const t = (s - o[a]) / r.d[a]; if (Math.hypot(o[i] + r.d[i] * t, o[j] + r.d[j] * t) <= rad) take(t, false); }
  const A = r.d[i] ** 2 + r.d[j] ** 2, B = o[i] * r.d[i] + o[j] * r.d[j], q = B * B - A * (o[i] ** 2 + o[j] ** 2 - rad * rad);
  if (A > 1e-9 && q > 0) { const t = (-B - Math.sqrt(q)) / A; if (Math.abs(o[a] + r.d[a] * t) <= half) take(t, true); }
  return best;
}

/** First thing under the cursor, in bench coordinates (cell centres sit at whole numbers). */
export function pick(build: Build, ray: Ray, floor = true): Hit | null {
  let best: Hit | null = null;
  const take = (h: Hit) => { if (!best || h.t < best.t) best = h; };
  const at = (t: number) => add(ray.o, mul(ray.d, t));
  for (const p of build.parts) {
    const def = defOf(p), a = axisOf(dirOf(p));
    if (def.layer === 'link') { // chains can be pointed at with an empty hand, and never get in the way of placing
      const t = floor ? null : isTrack(p) ? pickTrack(build.parts, p, ray) : isShock(p) ? pickShock(p, ray) : isLink(p) || isDriveshaft(p) || isRope(p) ? pickLink(p, ray, build.parts) : pickChain(build.parts, p, ray);
      if (t !== null) take({ t, point: at(t), part: p, cell: p.pos, normal: [0, 1, 0], rim: false });
      continue;
    }
    if (def.layer === 'spin') {
      const mid = midOf(p), half = halfStuds(p), h = rayDisc(ray, mid, a, discRadius(def), (def.wheel || def.gear?.kind === 'worm' ? 0.45 : 0.27) + half);
      if (!h) continue;
      const point = at(h.t), off = sub(point, mid), cell: V3 = half ? [...p.pos] : p.pos; if (half) { const k = h.rim ? off[a] : Math.sign(off[a]) * half; cell[a] = Math.round(mid[a] + Math.max(-half, Math.min(half, k)) - 1e-6); }
      const n: V3 = [0, 0, 0];
      if (h.rim) { off[a] = 0; take({ t: h.t, point, part: p, cell, normal: dominant(off), rim: true }); } else { n[a] = Math.sign(off[a]); take({ t: h.t, point, part: p, cell, normal: n, rim: false }); }
      continue;
    }
    if (def.shape) { const h = strike(p, ray); if (h) take({ ...h, point: at(h.t), part: p, rim: false }); continue; }
    for (const c of cells(p)) {
      const e: V3 = def.layer === 'axle' ? (def.bends ? [0.32, 0.32, 0.32] : [0.2, 0.2, 0.2]) : [0.5, 0.5, 0.5];
      if (def.layer === 'axle') e[a] = 0.5;
      const h = rayBox(ray, sub(c, e), add(c, e));
      if (h) take({ t: h.t, point: at(h.t), part: p, cell: c, normal: h.n, rim: false });
    }
  }
  if (floor && ray.d[1] < -1e-6) {
    const t = (-0.5 - ray.o[1]) / ray.d[1], q = at(t), c: V3 = [Math.round(q[0]), -1, Math.round(q[2])];
    if (t > 0 && Math.abs(c[0]) <= BOUNDS.x && Math.abs(c[2]) <= BOUNDS.z) take({ t, point: q, part: null, cell: c, normal: [0, 1, 0], rim: false });
  }
  return best;
}

/** Every step across the grid that is this long, at right angles to an axle. */
export function besideOffsets(d: number, a: number): V3[] {
  const spots: V3[] = [], [i, j] = [0, 1, 2].filter(k => k !== a);
  for (let u = -6; u <= 6; u++) for (let v = -6; v <= 6; v++) if (Math.abs(Math.hypot(u, v) - d) < 0.06) { const s: V3 = [0, 0, 0]; s[i] = u; s[j] = v; spots.push(s); }
  return spots;
}

let away = { at: '', is: false };
function turnsAway(build: Build, hit: Hit): boolean {
  const q = hit.part!, i = Math.max(0, defOf(q).shafts.findIndex(s => eq(add(q.pos, apply(ROTS[q.rot], s.cell)), hit.cell) && s.ports.some(v => eq(apply(ROTS[q.rot], v), hit.normal)))), at = `${build.era} ${build.version} ${q.uid} ${i}`; if (away.at !== at) away = { at, is: wantsOut(compile(build.parts), q.uid, defOf(q).engine ? 0 : i) }; return away.is;
}
/** Where would this tool put its part, given what the cursor is touching? */
export function propose(build: Build, tool: Tool, hit: Hit): { part: PartSpec; why: string | null } {
  const def = PARTS[tool.id], list = orientations(def), other = hit.part ? defOf(hit.part) : null, n = tool.id === 'fin' ? finLong(hit.part, tool.n, tool.sized) : def.stretch ? tool.n : 1, own = chosen(tool, hit);
  const xIs = (d: V3, up?: V3) => Math.max(0, list.findIndex(r => eq(ROTS[r][0], d) && (!up || eq(ROTS[r][1], up))));
  const make = (pos: V3, idx: number): PartSpec => spec(tool.id, pos, list[idx], { n, color: tool.color });
  const done = (part: PartSpec, why: string | null = null) => ({ part, why: why ?? build.blocked(part) });
  const out = add(hit.cell, hit.normal);
  const along = (d: V3) => { const i = list.findIndex(r => axisOf(ROTS[r][0]) === axisOf(d)); return i < 0 ? 0 : i; };

  const rocket = own === null ? rocketPlace(build, tool.id, hit, n, def.shape ? inHand(tool)[2] : 1, !!tool.sized) : null; if (rocket) return done({ ...rocket, color: tool.color });
  if (def.shape) return done(proposeBody(build, tool, hit, own));
  const geared = own === null || def.layer === 'spin' ? proposeRack(build, tool, hit) : null; if (geared) return done(geared.part, geared.why);
  if (def.layer === 'spin') {
    const onAxle = hit.part && (other!.layer === 'axle' ? hit.part : null);
    if (def.wheel && halfStuds(def)) { // a broad wheel reaches away from what holds it, or the way the player turned it
      const way = (d: V3) => list[Math.max(0, list.findIndex(r => eq(ROTS[r][0], d)))], a = axisOf(onAxle ? dirOf(onAxle) : hit.normal), at = onAxle ? hit.cell : out, mine = own !== null && (!onAxle || axisOf(ROTS[own][0]) === a) ? own : null;
      if (mine !== null) return done({ ...make(at, 0), rot: mine }); if (!hit.part) return done({ ...make(at, 0), rot: way([0, 0, at[2] < 0 ? -1 : 1]) }); if (!onAxle) return done({ ...make(at, 0), rot: way(hit.normal) });
      const p = { ...make(at, 0), rot: way(dirOf(onAxle)) }; return done({ ...p, rot: build.outward(p) });
    }
    if (onAxle) return done({ ...make(hit.cell, 0), rot: list[along(dirOf(onAxle))] });
    const corner = proposeAcross(build, tool, hit, d => list[along(d)]); if (corner) return corner;
    if (def.gear && other?.gear && !(other.gear.ring && axisOf(hit.normal) === axisOf(dirOf(hit.part!)))) {
      const g = hit.part!, a = axisOf(dirOf(g)), off = sub(hit.point, g.pos); off[a] = 0;
      const far = Math.hypot(...off);
      if (hit.rim || far > Math.max(0.35, other.gear.r * 0.5)) {
        const d = def.gear.r + other.gear.r, rot = list[along(dirOf(g))];
        // Usually straight out from the rim, but a 3-4-5 triangle lets big gears sit diagonally as well.
        const spots = besideOffsets(d, a);
        if (!spots.length) { const p = make(add(g.pos, mul(dominant(off), Math.ceil(d))), 0); p.rot = rot; return done(p, `${def.name}s and ${other.name}s never line up on the grid. 8T, 24T and 40T join each other, and so do 16T, 32T and 48T`); }
        spots.sort((p, q) => dot(q, off) / Math.hypot(...q) - dot(p, off) / Math.hypot(...p));
        return done({ ...make(add(g.pos, spots[0]), 0), rot });
      }
    }
    if (own !== null) return done({ ...make(out, 0), rot: own });
    if (!hit.part) return done(make(out, along([0, 0, 1])));
    return done(make(out, along(hit.normal)));
  }
  if (def.bends) {
    // On the end of a shaft it carries straight on; beside a hinge it lies across the pin, ready to bend with it; and pointing at the side of an axle means its nearer end.
    const on = hit.part, axis = on && dirOf(on), side = on && other!.layer === 'axle' && axisOf(axis!) !== axisOf(hit.normal);
    if (side) { const d = dot(sub(hit.point, on.pos), axis!) > (on.n - 1) / 2 ? add(on.pos, mul(axis!, on.n)) : sub(on.pos, axis!); return done(make(d, along(axis!))); }
    if (own !== null) return done({ ...make(out, 0), rot: own });
    const pin = other?.joint === 'hinge' && axisOf(hit.normal) === axisOf(ROTS[on!.rot][2]);
    return done(make(out, along(pin ? axis! : on ? hit.normal : [0, 0, 1])));
  }
  if (def.layer === 'axle') {
    let start = out, d = hit.normal;
    if ((own === null || axisOf(ROTS[own][0]) === axisOf(d)) && hit.part && (lets(hit.part, axisOf(d)) || hit.part.id === 'beam' || hit.part.id === 'panel') && (lets(hit.part, axisOf(d)) || hit.part.n === 1 && hit.part.id === 'beam' || axisOf(dirOf(hit.part)) !== axisOf(d)) && !build.axle.has(key(hit.cell))) start = hit.cell; // push it into the hole
    // Into a box as well, as far as it lets an axle, when at least one more stud fits outside: then it needs no collar.
    if ((own === null || axisOf(ROTS[own][0]) === axisOf(d)) && hit.part && isHollow(hit.part) && !build.axle.has(key(hit.cell)) && n > 1) { const two = { ...make(hit.cell, along(d)), n: 2 }; if (!eq(dirOf(two), d)) two.pos = out; if (!build.blocked(two)) start = hit.cell; }
    if (!hit.part) d = [0, 0, 1];
    if (hit.rim) d = dirOf(hit.part!);
    const p = own === null ? make(start, along(d)) : { ...make(start, 0), rot: own }, dir = dirOf(p);
    const flip = axisOf(dir) === axisOf(d) && !eq(dir, d), long = (k: number): PartSpec => ({ ...p, n: k, pos: flip ? add(p.pos, mul(dir, -(k - 1))) : p.pos });
    // Something in the way further along: as long as fits, so that it closes the gap between two shafts.
    // Down to the bench is long enough, unless it starts below: then the machine makes room.
    for (const under of [false, true]) for (let k = n; k > 0; k--) if ((under || cells(long(k)).every(c => c[1] >= 0)) && !build.blocked(long(k))) return done(long(k));
    return done(long(n));
  }
  // Solid parts.
  if (def.clutch && !def.lock && other?.layer === 'axle' && axisOf(hit.normal) !== axisOf(dirOf(hit.part!))) return done(make(hit.cell, along(dirOf(hit.part!))), `A ${def.name.toLowerCase()} goes at the end of a shaft, with the next one on its other side`);
  if (other?.layer === 'axle') {
    if (def.id === 'beam' || def.id === 'panel') { // thread a beam onto an axle
      const ok = list.map((_, i) => i).filter(i => n === 1 || axisOf(ROTS[list[i]][0]) !== axisOf(dirOf(hit.part!)));
      return done({ ...make(hit.cell, 0), rot: own !== null && (n === 1 || axisOf(ROTS[own][0]) !== axisOf(dirOf(hit.part!))) ? own : list[ok[0]] });
    }
  }
  if (other?.layer === 'axle' && !other.bends && axisOf(hit.normal) !== axisOf(dirOf(hit.part!))) { const p = threaded(build, def.id, hit.cell, hit.part!, own === null ? list : [own, ...list], { color: tool.color }); if (p) return done(p); } // a box goes onto an axle too
  if (def.hub && own === null) return done(make(out, hit.normal[1] ? xIs([0, 0, 1]) : xIs(hit.normal)));
  // Line a shaft up with the shaft we are touching.
  const live = build.parts.some(q => defOf(q).shafts.some((s, k) => {
    const R = ROTS[q.rot];
    if (defOf(q).layer === 'axle') return cells(q).some(c => eq(c, hit.cell)) && axisOf(dirOf(q)) === axisOf(hit.normal);
    return k >= 0 && eq(add(q.pos, apply(R, s.cell)), hit.cell) && s.ports.some(v => eq(apply(R, v), hit.normal));
  }));
  if (live && def.shafts.length) {
    const back = mul(hit.normal, -1), fits: { rot: number; pos: V3; rank: number }[] = [];
    for (const r of list) def.shafts.forEach((s, k) => { for (const v of s.ports) if (eq(apply(ROTS[r], v), back)) fits.push({ rot: r, pos: sub(out, apply(ROTS[r], s.cell)), rank: k * 4 + (ROTS[r][1][1] === 1 ? 0 : 1) }); });
    // A freewheel takes the drive in on the shaft that is touched, unless that one leads to wheels and has no engine.
    if (def.oneway && turnsAway(build, hit)) for (const f of fits) f.rank = 7 - f.rank;
    fits.sort((a, b) => a.rank - b.rank);
    const uniq = fits.filter((f, i) => fits.findIndex(g => g.rot === f.rot && eq(g.pos, f.pos)) === i);
    const f = own === null ? uniq[0] : uniq.find(q => signature(def, q.rot) === signature(def, own)); if (f) { return done(spec(tool.id, f.pos, own ?? f.rot, { n, color: tool.color })); }
  }
  if (def.engine?.inWheel && own === null) return done(make(out, along(hit.normal[1] ? [0, 0, 1] : hit.normal))); // ready for a wheel
  if (def.joint === 'hinge' && own === null) { // bends up and down on a side
    const faces = list.filter((r, i) => list.findIndex(q => eq(ROTS[q][0], ROTS[r][0])) === i), k = faces.findIndex(r => eq(ROTS[r][0], hit.normal)), d = ROTS[faces[Math.max(0, k)]][0];
    const ways = list.filter(r => eq(ROTS[r][0], d)).sort((a, b) => Number(axisOf(ROTS[a][2]) === 1) - Number(axisOf(ROTS[b][2]) === 1));
    return done(spec(tool.id, out, ways[0]));
  }
  const gun = own === null ? gunPlace(tool.id, hit, list, n) ?? workPlace(tool.id, hit, list) : null; if (gun) return done(spec(tool.id, gun.pos, gun.rot, { n, color: tool.color }));
  // Wings reach out sideways from what they are put on; a flap on top of something stands up as a fin.
  const span = def.air && (hit.normal[1] ? (def.air.steers && hit.part ? 1 : 2) : axisOf(hit.normal));
  const p = own !== null ? { ...make(out, 0), rot: own } : make(out, def.air ? Math.max(0, list.findIndex(r => axisOf(ROTS[r][0]) === span && (span === 1 ? ROTS[r][1][2] : ROTS[r][1][1] === 1))) : def.joint || def.magnet ? xIs(hit.normal) : xIs([1, 0, 0], def.stretch ? undefined : [0, 1, 0]));
  // Slide the part back until it just touches the face that was clicked.
  const lo = Math.min(...cellsOf(def, n).map(c => dot(apply(ROTS[p.rot], c), hit.normal)));
  p.pos = add(p.pos, mul(hit.normal, -lo));
  return done(p);
}

/** A part picked up from the bench keeps its orientation, and hangs from the cell it was picked up by. */
export interface Carried { like: PartSpec; cell: number }
export function carry(build: Build, tool: Tool, held: Carried, hit: Hit): { part: PartSpec; why: string | null } {
  const def = PARTS[tool.id], { like } = held, own = { channel: like.channel, spin: like.spin, ...(like.tune === undefined ? {} : { tune: like.tune }) };
  if (def.layer !== 'solid' || def.hub) { const r = propose(build, tool, hit); return { part: { ...r.part, ...own }, why: r.why }; }
  const rot = chosen(tool, hit) ?? like.rot;
  const on = hit.part; if (on && defOf(on).layer === 'axle' && !defOf(on).bends && axisOf(hit.normal) !== axisOf(dirOf(on))) { const p = threaded(build, def.id, hit.cell, on, [rot, ...orientations(def)], { ...own, color: tool.color }); if (p) return { part: p, why: build.blocked(p) }; }
  const out = add(hit.cell, hit.normal), p = spec(tool.id, out, rot, { ...own, n: tool.n, color: tool.color, ...(def.shape ? { high: tool.high, wide: tool.wide } : {}) });
  p.pos = sub(out, sub(cells(p)[held.cell] ?? out, out));
  p.pos = add(p.pos, mul(hit.normal, -Math.min(...cells(p).map(c => dot(sub(c, out), hit.normal)))));
  return { part: p, why: build.blocked(p) };
}

/** Stretch a beam, panel or axle from a fixed end towards the cursor. */
export function stretch(from: PartSpec, anchor: V3, ray: Ray, free = from.id === 'beam', side?: V3): PartSpec {
  if (side && defOf(from).shape) return drawnOut(from, anchor, side, ray);
  const def = defOf(from), list = orientations(def), { min, max } = def.stretch!;
  const axes: V3[] = free ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : [dirOf(from)];
  let best = { miss: Infinity, d: axes[0], t: 0 };
  for (const d of axes) {
    // closest approach between the cursor ray and the line through the anchor
    const w = sub(anchor, ray.o), b = dot(d, ray.d), D = dot(ray.d, ray.d), den = D - b * b;
    if (den < 1e-3) continue;
    const t = (b * dot(w, ray.d) - D * dot(w, d)) / den, x = cross(d, ray.d), miss = Math.abs(dot(w, x)) / Math.hypot(...x);
    if (Math.abs(t) >= 0.5 && miss < best.miss) best = { miss, d, t };
  }
  const n = Math.min(max, Math.max(min, Math.abs(Math.round(best.t)) + 1));
  const rot = eq(best.d, dirOf(from)) ? from.rot : list.find(r => axisOf(ROTS[r][0]) === axisOf(best.d))!;
  const dir = ROTS[rot][0], s = dot(dir, best.d) * Math.sign(best.t);
  return { ...from, rot, n, pos: s < 0 ? add(anchor, mul(dir, -(n - 1))) : anchor };
}
