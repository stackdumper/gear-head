import type { V3 } from './math.ts';
import { ROTS, add, apply, axisOf, eq, key, mul, signOf } from './math.ts';
import type { Part } from './build.ts';
import { cells, defOf, dirOf, meshes } from './build.ts';
import { crossTeeth, angledNotes } from './angled.ts';
import { chainEnds, isChain, teethOf } from './chain.ts';
import { isShock, shockEnds } from './shock.ts';
import type { Bend, Floating } from './ujoint.ts';
import { turningNotes } from './direction.ts';
import { drivenFrom, floating, isBend, pullsApart } from './ujoint.ts';
import { DIFF_REDUCTION, GEARS, WORM_REDUCTION } from './parts.ts';

/**
 * The machine as a set of rigid bodies plus a set of shafts.
 *
 * Every rigidly connected shaft is a node with one angular speed, measured about the positive grid axis
 * it lies on. Gears, bevels, differentials and gearboxes are linear equations between node speeds. The
 * solver finds the free motions that satisfy all of them at once (the null space), so gear ratios are
 * exact and a train that cannot turn is detected rather than fought over.
 */
export interface Node { inertia: number; parts: Set<number>; body: number; loose: boolean; axis: number }
export interface Constraint { terms: [number, number][]; gearbox?: { part: number; out: number; outSign: number }; /** only counts while this clutch is joined */ clutch?: number; /** the worm whose thread this is */ worm?: number }
export interface Joint { part: Part; a: number; b: number; node: number; dir: V3; kind: 'turn' | 'slide' | 'hinge' | 'servo'; /** positive grid axis it turns about or slides along */ about: V3 }
export interface Machine {
  parts: Part[];
  bodyOf: Map<number, number>;
  bodies: Part[][];
  nodes: Node[];
  shaft: (uid: number, i: number) => number;
  constraints: Constraint[];
  joints: Joint[];
  /** shock absorbers that have something to do, and the bodies at their two ends */
  shocks: { part: Part; a: number; b: number }[];
  /** universal joints that work, the axles that float between two of them, and for shafts driven through one, the body the drive comes from */
  bends: Bend[]; floats: (Floating & { node: number })[]; drivenFrom: Map<number, number>;
  /** `why` is set when the chain cannot stay on; `apart` when that is because its ends move, not because the build is unfinished */
  chains: { part: Part; a: Part; b: Part; why: string | null; apart: boolean }[];
  /** wheel uid -> the hub that carries it */
  hubOf: Map<number, Part>;
  main: number;
  notes: { uid: number; text: string }[];
}

class Union {
  p: number[] = [];
  add() { this.p.push(this.p.length); return this.p.length - 1; }
  find(i: number): number { while (this.p[i] !== i) { this.p[i] = this.p[this.p[i]]; i = this.p[i]; } return i; }
  join(a: number, b: number) { this.p[this.find(a)] = this.find(b); }
}

interface Seg { part: Part; shaft: number; cell: V3; axis: number; ports: V3[]; id: number }

export function compile(parts: Part[]): Machine {
  const notes: Machine['notes'] = [];
  const solidAt = new Map<string, Part>();
  for (const p of parts) if (defOf(p).layer === 'solid') for (const c of cells(p)) solidAt.set(key(c), p);

  // ---- structure -------------------------------------------------------------------------
  const bu = new Union(); const bid = new Map<number, number>();
  for (const p of parts) bid.set(p.uid, bu.add());
  const headCell = (p: Part): V3 => add(p.pos, mul(dirOf(p), defOf(p).cells.length));
  for (const p of parts) {
    if (defOf(p).layer !== 'solid') continue;
    const head = defOf(p).joint ? headCell(p) : null;
    for (const c of cells(p)) for (const d of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0], [0, 0, -1]] as V3[]) {
      const at = add(c, d), q = solidAt.get(key(at));
      if (!q || q === p) continue;
      if (head && eq(at, head)) continue; // held by the moving face, not the housing
      if (defOf(q).joint && eq(c, headCell(q))) continue;
      bu.join(bid.get(p.uid)!, bid.get(q.uid)!);
    }
  }

  // ---- shafts ----------------------------------------------------------------------------
  const segs: Seg[] = [], nu = new Union(), first = new Map<string, number>();
  for (const p of parts) {
    const def = defOf(p), R = ROTS[p.rot];
    const defs = def.id === 'axle'
      ? Array.from({ length: p.n }, (_, i) => ({ cell: [i, 0, 0] as V3, axis: [1, 0, 0] as V3, ports: [[1, 0, 0], [-1, 0, 0]] as V3[], s: 0 }))
      : def.shafts.map((s, i) => ({ ...s, s: def.engine ? 0 : i }));
    for (const s of defs) {
      const k = `${p.uid}:${s.s}`;
      if (!first.has(k)) first.set(k, nu.add());
      segs.push({ part: p, shaft: s.s, cell: add(p.pos, apply(R, s.cell)), axis: axisOf(apply(R, s.axis)), ports: s.ports.map(v => apply(R, v)), id: first.get(k)! });
    }
  }
  const at = new Map<string, Seg[]>();
  for (const s of segs) { const k = key(s.cell); if (at.has(k)) at.get(k)!.push(s); else at.set(k, [s]); }
  for (const s of segs) {
    for (const o of at.get(key(s.cell))!) if (o.axis === s.axis && o.part !== s.part) nu.join(s.id, o.id); // threaded on
    for (const d of s.ports) for (const o of at.get(key(add(s.cell, d))) ?? [])
      if (o.axis === s.axis && o.ports.some(q => eq(q, mul(d, -1)))) nu.join(s.id, o.id); // butted together
  }

  const nodes: Node[] = [], nodeIdx = new Map<number, number>();
  const nodeOf = (id: number) => {
    const r = nu.find(id);
    let i = nodeIdx.get(r);
    if (i === undefined) { i = nodes.length; nodeIdx.set(r, i); nodes.push({ inertia: 0.15, parts: new Set(), body: -1, loose: true, axis: 0 }); }
    return i;
  };
  const shaft = (uid: number, i: number) => nodeOf(first.get(`${uid}:${i}`)!);
  for (const s of segs) {
    const n = nodeOf(s.id), node = nodes[n], def = defOf(s.part);
    node.axis = s.axis;
    if (!node.parts.has(s.part.uid)) {
      node.parts.add(s.part.uid);
      const r = def.gear?.r ?? def.sprocket?.r ?? def.wheel?.r ?? def.prop?.r ?? 0;
      node.inertia += r ? 0.5 * def.mass * r * r : def.engine ? 0.35 : 0.05;
    }
  }
  // ---- who holds each shaft --------------------------------------------------------------
  const holders = new Map<number, Set<number>>();
  const hold = (n: number, p: Part) => { if (!holders.has(n)) holders.set(n, new Set()); holders.get(n)!.add(p.uid); };
  for (const s of segs) {
    const n = nodeOf(s.id);
    if (defOf(s.part).layer === 'solid') hold(n, s.part);
    const inside = solidAt.get(key(s.cell));
    if (inside && inside !== s.part) hold(n, inside);
  }
  // A wheel or gear pushed against a beam is pinned there and rolls freely.
  for (const s of segs) {
    const n = nodeOf(s.id);
    if (holders.has(n) || defOf(s.part).layer !== 'spin') continue;
    for (const d of s.ports) { const q = solidAt.get(key(add(s.cell, d))); if (q) { hold(n, q); break; } }
  }
  const bending = new Set(parts.filter(isBend).map(p => p.uid)); // these belong to both sides, and must not weld them together
  for (const [n, hs] of holders) {
    const list = [...hs];
    for (const h of list) bu.join(bid.get(list[0])!, bid.get(h)!);
    for (const uid of nodes[n].parts) if (!bending.has(uid)) bu.join(bid.get(list[0])!, bid.get(uid)!);
    nodes[n].loose = false;
  }
  for (const n of nodes) { const u = [...n.parts].filter(x => !bending.has(x)); for (const x of u) bu.join(bid.get(u[0])!, bid.get(x)!); }

  const hung = floating(nodes, n => holders.has(n), parts);
  for (const p of parts) if (isBend(p)) { const n = [0, 1].map(i => shaft(p.uid, i)).find(i => holders.has(i)); if (n !== undefined) bu.join(bid.get(p.uid)!, bid.get([...holders.get(n)!][0])!); }
  for (const [n, f] of hung) { for (const p of f.parts) bu.join(bid.get(p.uid)!, bid.get(f.ends[0].uid)!); nodes[n].loose = false; }

  const chained = parts.filter(isChain).flatMap(part => { const e = chainEnds(part, parts); return e ? [{ part, a: e[0], b: e[1] }] : []; });
  for (const c of chained) bu.join(bid.get(c.part.uid)!, bid.get(c.a.uid)!); // drawn with its first sprocket, holds nothing together
  for (const p of parts) if (isShock(p)) { const e = shockEnds(p, parts); if (e) bu.join(bid.get(p.uid)!, bid.get(e[0].uid)!); } // likewise

  const bodies: Part[][] = [], bodyIdx = new Map<number, number>(), bodyOf = new Map<number, number>();
  for (const p of parts) {
    const r = bu.find(bid.get(p.uid)!);
    let i = bodyIdx.get(r);
    if (i === undefined) { i = bodies.length; bodyIdx.set(r, i); bodies.push([]); }
    bodies[i].push(p); bodyOf.set(p.uid, i);
  }
  for (const n of nodes) n.body = bodyOf.get([...n.parts].find(u => !bending.has(u)) ?? [...n.parts][0])!;
  const mass = (b: Part[]) => b.reduce((m, p) => m + defOf(p).mass * (defOf(p).stretch ? p.n : 1) + (p.id === 'seat' ? 1000 : 0), 0);
  let main = 0;
  bodies.forEach((b, i) => { if (mass(b) > mass(bodies[main])) main = i; });

  // ---- ratios ----------------------------------------------------------------------------
  const constraints: Constraint[] = [];
  const gears = parts.filter(p => defOf(p).gear);
  gears.forEach((p, i) => { for (const q of gears.slice(i + 1)) if (meshes(p, q))
    if (defOf(p).gear!.kind || defOf(q).gear!.kind) {
      const [a, b] = crossTeeth(p, q), worm = [p, q].find(g => defOf(g).gear!.kind === 'worm');
      constraints.push({ terms: [[shaft(p.uid, 0), a], [shaft(q.uid, 0), b]], ...(worm ? { worm: worm.uid } : {}) });
    } else constraints.push({ terms: [[shaft(p.uid, 0), defOf(p).gear!.teeth], [shaft(q.uid, 0), defOf(q).gear!.teeth]] }); });
  const joints: Joint[] = [];
  for (const p of parts) {
    const R = ROTS[p.rot], sx = signOf(R[0]), sz = signOf(R[2]);
    if (p.id === 'corner') constraints.push({ terms: [[shaft(p.uid, 0), sx], [shaft(p.uid, 1), sz]] });
    if (p.id === 'worm') constraints.push({ terms: [[shaft(p.uid, 0), sx], [shaft(p.uid, 1), sz * WORM_REDUCTION]] });
    if (p.id === 'diff') constraints.push({ terms: [[shaft(p.uid, 0), sx], [shaft(p.uid, 1), sz * DIFF_REDUCTION / 2], [shaft(p.uid, 2), sz * DIFF_REDUCTION / 2]] });
    if (p.id === 'gearbox') constraints.push({ terms: [[shaft(p.uid, 1), 1], [shaft(p.uid, 0), -GEARS[1]]], gearbox: { part: p.uid, out: shaft(p.uid, 1), outSign: 1 } });
    if (defOf(p).clutch) constraints.push({ terms: [[shaft(p.uid, 0), 1], [shaft(p.uid, 1), -1]], clutch: p.uid });
    const kind = defOf(p).joint;
    if (kind) {
      const q = solidAt.get(key(headCell(p)));
      if (!q) { notes.push({ uid: p.uid, text: 'Nothing is attached to the yellow face' }); continue; }
      const a = bodyOf.get(p.uid)!, b = bodyOf.get(q.uid)!;
      if (a === b) notes.push({ uid: p.uid, text: 'What it should move is also joined to the frame, so it is stuck' });
      else {
        const about: V3 = [0, 0, 0]; about[axisOf(R[kind === 'hinge' ? 2 : 0])] = 1;
        joints.push({ part: p, a, b, node: defOf(p).shafts.length ? shaft(p.uid, 0) : -1, dir: dirOf(p), kind, about });
      }
    }
  }
  const shocks: Machine['shocks'] = [];
  for (const p of parts) if (isShock(p)) {
    const e = shockEnds(p, parts); if (!e) continue;
    const a = bodyOf.get(e[0].uid)!, b = bodyOf.get(e[1].uid)!;
    if (a === b) notes.push({ uid: p.uid, text: 'Both ends are on the same piece, so it cannot squeeze. Put a hinge between them' });
    else shocks.push({ part: p, a, b });
  }
  const held = new Set(shocks.flatMap(s => [s.a, s.b]).filter(b => b !== main && !joints.some(j => j.a === b || j.b === b)));
  for (const b of held) notes.push({ uid: bodies[b][0].uid, text: 'Only shock absorbers hold this piece, so it will flop over. Give it a hinge as well' });
  joints.forEach((j, i) => { // two hinges on one arm must share a line, like the hinges of a door
    if (j.kind !== 'hinge') return;
    const ax = axisOf(j.about), other = joints.slice(0, i).find(k => k.kind === 'hinge' && ((k.a === j.a && k.b === j.b) || (k.a === j.b && k.b === j.a)) && (axisOf(k.about) !== ax || [0, 1, 2].some(c => c !== ax && k.part.pos[c] !== j.part.pos[c])));
    if (other) notes.push({ uid: j.part.uid, text: 'Another hinge holds the same piece on a different line, so neither can bend' });
  });

  // ---- universal joints ------------------------------------------------------------------
  const bends: Bend[] = [], through: [number, number][] = [], turned = [...constraints];
  for (const p of parts) if (isBend(p)) {
    const n = [shaft(p.uid, 0), shaft(p.uid, 1)], own = bodyOf.get(p.uid)!, sides = n.map(i => (hung.has(i) ? own : nodes[i].body)) as [number, number], floats = n.map(i => hung.has(i)) as [boolean, boolean];
    const far = n.map(i => hung.get(i)?.ends.find(e => e !== p)).find(e => e);
    const why = n.some(i => nodes[i].loose) ? null : pullsApart(p.pos, far ? own : sides[0], far ? bodyOf.get(far.uid)! : sides[1], !!far, joints);
    if (why && !(far && notes.some(k => k.uid === far.uid))) notes.push({ uid: p.uid, text: why });
    if (why) continue;
    bends.push({ part: p, sides, floats }); constraints.push({ terms: [[n[0], 1], [n[1], -1]] }); through.push([n[0], n[1]]);
  }

  // ---- which hub carries which wheel -----------------------------------------------------
  const hubOf = new Map<number, Part>();
  for (const h of parts) if (defOf(h).hub) {
    const d = dirOf(h), ax = axisOf(d);
    for (let i = 1; i < 6; i++) {
      const here = parts.filter(p => p !== h && defOf(p).layer !== 'solid' && !isChain(p) && axisOf(dirOf(p)) === ax && cells(p).some(c => eq(c, add(h.pos, mul(d, i)))));
      if (!here.length || solidAt.has(key(add(h.pos, mul(d, i))))) break;
      for (const p of here) if (p.id !== 'axle' || p.n === 1) hubOf.set(p.uid, h);
    }
  }

  // ---- chains ----------------------------------------------------------------------------
  const linked = bodies.map((_, i) => i); // bodies that joints connect
  for (const j of joints) { const a = linked[j.a], b = linked[j.b]; linked.forEach((g, i) => { if (g === b) linked[i] = a; }); }
  const chains = chained.map(({ part, a, b }) => {
    const p = bodyOf.get(a.uid)!, q = bodyOf.get(b.uid)!, steers = hubOf.get(a.uid)?.id === 'steer' || hubOf.get(b.uid)?.id === 'steer';
    const apart = steers || (p !== q && linked[p] === linked[q]);
    const why = steers ? 'The steering hub swings one end away, so it would come off. Use the inner side of the hub'
      : apart ? 'Its two ends can move apart, so it would come off. Join both to the same frame'
      : p !== q ? 'Its two ends are on separate pieces. Join them to the same frame' : null;
    if (why) notes.push({ uid: part.uid, text: why });
    // The chain passes the same number of links over both ends, so both turn the same way.
    if (!apart) constraints.push({ terms: [[shaft(a.uid, 0), teethOf(a)], [shaft(b.uid, 0), -teethOf(b)]] });
    return { part, a, b, why, apart };
  });

  // ---- advice ----------------------------------------------------------------------------
  for (const n of nodes) if (n.loose) {
    const u = [...n.parts], bend = u.find(x => bending.has(x));
    if (bend === undefined) notes.push({ uid: u[0], text: 'Not held by a beam, so it will fall off' });
    else notes.push({ uid: bend, text: u.length === 1 ? 'It needs a shaft on both sides' : 'It holds nothing up. Run the shaft beyond it through a beam, or put a second universal joint at its other end' });
  }
  const m: Machine = { parts, bodyOf, bodies, nodes, shaft, constraints, joints, shocks, bends, floats: [...hung].map(([node, f]) => ({ ...f, node })), drivenFrom: new Map(), chains, hubOf, main, notes };
  if (bends.length) m.drivenFrom = drivenFrom(nodes, through, constraints.filter(c => turned.includes(c) || !through.some(t => t[0] === c.terms[0][0] && t[1] === c.terms[1][0])), nodes.map(n => n.body), new Set(parts.filter(p => defOf(p).engine).map(p => shaft(p.uid, 0))));
  notes.push(...angledNotes(m));
  const N = freedom(m, () => 1, startsJoined(m));
  for (const p of parts) if (defOf(p).engine) {
    const n = shaft(p.uid, 0);
    if (N[n].every(x => Math.abs(x) < 1e-7)) notes.push({ uid: p.uid, text: chains.length ? 'Jammed: these gears and chains fight each other, so nothing can turn' : 'Jammed: these gears fight each other, so nothing can turn' });
    else if (nodes[n].parts.size === 1) notes.push({ uid: p.uid, text: 'Not connected to anything yet' });
  }
  notes.push(...turningNotes(m));
  if (parts.some(p => defOf(p).layer === 'solid')) bodies.forEach((b, i) => {
    if (i === main || joints.some(j => j.a === i || j.b === i) || shocks.some(s => s.a === i || s.b === i) || b.every(p => defOf(p).layer !== 'solid')) return;
    notes.push({ uid: b[0].uid, text: 'Not attached to the rest of the machine' });
  });
  return m;
}

/** Whether each clutch begins joined or open. */
const startsJoined = (m: Machine) => { const open = new Set(m.parts.filter(p => defOf(p).clutch && !p.tune).map(p => p.uid)); return (uid: number) => !open.has(uid); };

/** Null space of all ratio constraints: node speeds = N * q for any q. */
export function freedom(m: Machine, gearOf: (uid: number) => number, joined: (clutch: number) => boolean = () => true): number[][] {
  const n = m.nodes.length;
  const rows = m.constraints.filter(c => c.clutch === undefined || joined(c.clutch)).map(c => {
    const r = new Array<number>(n).fill(0);
    c.terms.forEach(([i, k], t) => { r[i] += c.gearbox && t === 1 ? -GEARS[gearOf(c.gearbox.part)] : k; });
    const big = Math.max(...r.map(Math.abs)) || 1;
    return r.map(x => x / big);
  });
  const pivots: number[] = [];
  let row = 0;
  for (let c = 0; c < n && row < rows.length; c++) {
    let best = row;
    for (let i = row; i < rows.length; i++) if (Math.abs(rows[i][c]) > Math.abs(rows[best][c])) best = i;
    if (Math.abs(rows[best][c]) < 1e-9) continue;
    [rows[row], rows[best]] = [rows[best], rows[row]];
    const pv = rows[row][c];
    for (let j = 0; j < n; j++) rows[row][j] /= pv;
    for (let i = 0; i < rows.length; i++) if (i !== row && rows[i][c]) {
      const f = rows[i][c];
      for (let j = 0; j < n; j++) rows[i][j] -= f * rows[row][j];
    }
    pivots.push(c); row++;
  }
  const free = Array.from({ length: n }, (_, i) => i).filter(i => !pivots.includes(i));
  const N = Array.from({ length: n }, () => new Array<number>(free.length).fill(0));
  free.forEach((f, k) => { N[f][k] = 1; pivots.forEach((p, i) => { N[p][k] = -rows[i][f]; }); });
  return N;
}

/** Reduced drivetrain: mass matrix over the free motions, and how each node responds to torque. */
export class Drive {
  N: number[][] = [];
  Minv: number[][] = [];
  dof = 0;
  q: number[] = [];
  m: Machine;
  gears = new Map<number, number>();
  /** clutch uid -> joined? Call rebuild() after changing one. */
  clutches = new Map<number, boolean>();
  constructor(m: Machine) { this.m = m; for (const p of m.parts) if (defOf(p).clutch) this.clutches.set(p.uid, !!p.tune); for (const p of m.parts) if (p.id === 'gearbox') this.gears.set(p.uid, 1); this.rebuild(); }

  rebuild() {
    const w = this.N.length ? this.speeds() : this.m.nodes.map(() => 0);
    this.N = freedom(this.m, u => this.gears.get(u) ?? 1, u => this.clutches.get(u) ?? true);
    this.dof = this.N[0]?.length ?? 0;
    const M = Array.from({ length: this.dof }, (_, i) => Array.from({ length: this.dof }, (_, j) => this.N.reduce((s, r, k) => s + r[i] * r[j] * this.m.nodes[k].inertia, 0)));
    this.Minv = invert(M);
    // Carry momentum across a gear change.
    const h = Array.from({ length: this.dof }, (_, i) => this.N.reduce((s, r, k) => s + r[i] * w[k] * this.m.nodes[k].inertia, 0));
    this.q = this.Minv.map(r => r.reduce((s, x, i) => s + x * h[i], 0));
  }
  speeds() { return this.N.map(r => r.reduce((s, x, i) => s + x * this.q[i], 0)); }
  /** Change in free-motion speed caused by a unit impulse on a node. */
  respond(node: number) { return this.Minv.map(r => r.reduce((s, x, i) => s + x * this.N[node][i], 0)); }
  /** Change in every node's speed caused by a unit impulse on one node. */
  effect(node: number) { const d = this.respond(node); return this.N.map(r => r.reduce((s, x, i) => s + x * d[i], 0)); }
}

function invert(A: number[][]): number[][] {
  const n = A.length, M = A.map((r, i) => [...r, ...r.map((_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let i = c; i < n; i++) if (Math.abs(M[i][c]) > Math.abs(M[p][c])) p = i;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-12;
    for (let j = 0; j < 2 * n; j++) M[c][j] /= d;
    for (let i = 0; i < n; i++) if (i !== c && M[i][c]) { const f = M[i][c]; for (let j = 0; j < 2 * n; j++) M[i][j] -= f * M[c][j]; }
  }
  return M.map(r => r.slice(n));
}
