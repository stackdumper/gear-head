import type { V3 } from './math.ts';
import { ROTS, add, apply, axisOf, eq, key, mul, signOf } from './math.ts';
import type { Part } from './build.ts';
import { cells, defOf, dirOf, meshes } from './build.ts';
import { bulk } from './body.ts';
import { bearing, grips, isRing, ontop, ringNotes } from './faces.ts';
import type { RackMesh } from './racks.ts';
import { fitRacks } from './racks.ts';
import { crossTeeth, angledNotes } from './angled.ts';
import { chainEnds, isChain, teethOf } from './chain.ts';
import { isShock, shockEnds } from './shock.ts';
import type { Track } from './track.ts';
import { fitTracks, isTrack, trackEnds } from './track.ts';
import type { Freedom, LinkHold } from './link.ts';
import { looseEnds } from './loose.ts';
import { FROZEN, driveEnds, holdLinks, isDriveshaft, isFixed, isLink, isRope, linkEnds } from './link.ts';
import type { Bend, Floating } from './ujoint.ts';
import { turningNotes } from './direction.ts';
import { diffNotes } from './diffs.ts';
import { freewheelNotes } from './freewheel.ts';
import { boxNotes, startsIn } from './gearbox.ts';
import { batteryNotes, rides } from './battery.ts';
import { coolingNotes } from './cooling.ts';
import { gunNotes } from './guns.ts';
import { roomNotes } from './wheelroom.ts';
import { letGoNotes } from './release.ts';
import { rocketNotes } from './rocketfacts.ts';
import { copterNotes } from './rotors.ts';
import type { Tied } from './works.ts';
import { tieRopes, workNotes } from './works.ts';
import { SPLIT, drivenFrom, floating, isBend, pullsApart } from './ujoint.ts';
import { DIFF_REDUCTION, WORM_REDUCTION, isCorner, isDiff, ratioOf, shaftAt } from './parts.ts';
import { openEnds } from './inbox.ts';

/**
 * The machine as a set of rigid bodies plus a set of shafts.
 *
 * Every rigidly connected shaft is a node with one angular speed, measured about the positive grid axis
 * it lies on. Gears, bevels, differentials and gearboxes are linear equations between node speeds. The
 * solver finds the free motions that satisfy all of them at once (the null space), so gear ratios are
 * exact and a train that cannot turn is detected rather than fought over.
 */
export interface Node { inertia: number; parts: Set<number>; body: number; loose: boolean; axis: number }
export interface Constraint { terms: [number, number][]; gearbox?: { part: number; /** speed of the far end for one turn of the near one */ ratio: (gear: number) => number }; /** only counts while this clutch is joined */ clutch?: number; /** that clutch is a freewheel: its yellow side comes first */ oneway?: boolean; /** holds a shaft still */ still?: boolean; /** the worm whose thread this is */ worm?: number; /** the box whose bevels these are */ corner?: number; /** the two gears that mesh or share a chain */ mates?: [number, number]; chain?: number; /** wheels that share this track */ track?: number }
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
  /** links with the bodies at their two ends, and drive shafts with the shafts they join and the bodies that carry those */
  links: LinkHold[]; drives: { part: Part; nodes: [number, number]; sides: [number, number] }[];
  /** links with fixed ends that hold: both their ends are on one body */ fixed: Part[];
  /** ropes between two parts, and the winch that winds each */ ropes: Tied[];
  /** can these two bodies still move against each other? */
  play: (a: number, b: number) => boolean;
  /** universal joints that work, the axles that float between two of them, and for shafts driven through one, the body the drive comes from */
  bends: Bend[]; floats: (Floating & { node: number })[]; drivenFrom: Map<number, number>;
  /** `why` is set when the chain cannot stay on; `apart` when that is because its ends move, not because the build is unfinished */
  chains: { part: Part; a: Part; b: Part; why: string | null; apart: boolean }[];
  /** tracks, and the wheels they go round */ tracks: Track[];
  /** gears that run on racks, and how far every rack guide lets go each way */ racks: RackMesh[]; travel: Map<number, [number, number]>;
  /** wheel uid -> the hub that carries it; also for a Hub motor between the two */
  hubOf: Map<number, Part>;
  main: number;
  /** `loose` is the piece that a note is about, when it hangs on links that let it sway */
  notes: { uid: number; text: string; loose?: number }[];
  /** freewheels with nothing on their yellow side, which the machine holds there */ stops: Set<number>;
  /** how the pieces can move, when there are links */
  free: Freedom | null;
}

class Union {
  p: number[] = [];
  add() { this.p.push(this.p.length); return this.p.length - 1; }
  find(i: number): number { while (this.p[i] !== i) { this.p[i] = this.p[this.p[i]]; i = this.p[i]; } return i; }
  join(a: number, b: number) { this.p[this.find(a)] = this.find(b); }
}

/** One stud of a shaft: which part it belongs to, the line it lies on, and the ways it can be joined to a neighbour. */
export interface Seg { part: Part; shaft: number; cell: V3; axis: number; ports: V3[] }
export function segments(parts: Part[]): Seg[] {
  const open = openEnds(parts);
  return parts.flatMap(p => {
    const def = defOf(p), R = ROTS[p.rot];
    const defs = def.id === 'axle'
      ? Array.from({ length: p.n }, (_, i) => ({ cell: [i, 0, 0] as V3, axis: [1, 0, 0] as V3, ports: ([[1, 0, 0], [-1, 0, 0]] as V3[]).filter(v => i !== (v[0] > 0 ? p.n - 1 : 0) || open(add(p.pos, apply(R, [i, 0, 0])), apply(R, v))), s: 0 }))
      : def.shafts.map((s, i) => ({ ...s, s: shaftAt(def, i) }));
    return defs.map(s => ({ part: p, shaft: s.s, cell: add(p.pos, apply(R, s.cell)), axis: axisOf(apply(R, s.axis)), ports: s.ports.map(v => apply(R, v)) }));
  });
}
/** Is `o`, one stud from `s` in this direction, joined to it end to end? */
export const buttsOn = (s: Seg, o: Seg, d: V3) => o.axis === s.axis && o.ports.some(q => eq(q, mul(d, -1)));

/** The name of the connection between two parts. */
export const pair = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);
/** The name of the place where two shafts are joined end to end: `cell` is the stud on the lower side. */
export const sheared = (cell: V3, axis: number) => `cut:${key(cell)}|${axis}`;
/** The name of what is inside a gearbox or a T-box: once that is gone, its two ends turn apart. */
export const stripped = (uid: number) => `box:${uid}`;
/** The name of what holds a broad wheel on. */
export const lostWheel = (uid: number) => `wheel:${uid}`;
/** `cuts` are connections that gave way on a drive: pairs of parts, places where joined shafts parted, the insides of gearboxes, and `off:` with the uid of a link or chain. */
export function compile(parts: Part[], cuts?: Set<string>): Machine {
  const notes: Machine['notes'] = [];
  const solidAt = new Map<string, Part>();
  for (const p of parts) if (defOf(p).layer === 'solid') for (const c of cells(p)) solidAt.set(key(c), p);

  // ---- structure -------------------------------------------------------------------------
  const bu = new Union(); const bid = new Map<number, number>();
  for (const p of parts) bid.set(p.uid, bu.add());
  for (const p of parts) {
    if (defOf(p).layer !== 'solid') continue;
    for (const c of cells(p)) for (const d of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0], [0, 0, -1]] as V3[]) {
      const at = add(c, d), q = solidAt.get(key(at));
      if (!q || q === p || cuts?.has(pair(p.uid, q.uid))) continue;
      if (!grips(p, c, at) || !grips(q, at, c)) continue; // held by the moving face, not the housing
      bu.join(bid.get(p.uid)!, bid.get(q.uid)!);
    }
  }

  const above = new Map(parts.filter(isRing).map(p => [p.uid, ontop(p, solidAt, q => !!cuts?.has(pair(p.uid, q.uid)))])); // all of it is bolted to the deck of the ring
  for (const l of above.values()) for (const q of l) bu.join(bid.get(l[0].uid)!, bid.get(q.uid)!);

  // ---- shafts ----------------------------------------------------------------------------
  const nu = new Union(), first = new Map<string, number>();
  const off = new Set(cuts?.size ? parts.filter(p => cuts.has(lostWheel(p.uid))).map(p => p.uid) : []); // wheels that broke off
  const segs = segments(parts).map(s => { const k = `${s.part.uid}:${s.shaft}`; if (!first.has(k)) first.set(k, nu.add()); return { ...s, id: first.get(k)! }; });
  const at = new Map<string, typeof segs>();
  for (const s of segs) { const k = key(s.cell); if (at.has(k)) at.get(k)!.push(s); else at.set(k, [s]); }
  for (const s of segs) {
    for (const o of at.get(key(s.cell))!) if (o.axis === s.axis && o.part !== s.part && !(off.size && (off.has(s.part.uid) || off.has(o.part.uid)))) nu.join(s.id, o.id); // threaded on
    for (const d of s.ports) for (const o of at.get(key(add(s.cell, d))) ?? [])
      if (buttsOn(s, o, d) && !(off.size && s.part !== o.part && (off.has(s.part.uid) || off.has(o.part.uid))) && !cuts?.has(sheared(d[s.axis] > 0 ? s.cell : o.cell, s.axis))) nu.join(s.id, o.id); // butted together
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
      node.inertia += r ? 0.5 * def.mass * r * r : def.engine ? def.engine.rotor ?? Math.max(0.35, def.mass * 0.07) : 0.05;
    }
  }
  // ---- who holds each shaft --------------------------------------------------------------
  const holders = new Map<number, Set<number>>();
  const hold = (n: number, p: Part) => { if (!holders.has(n)) holders.set(n, new Set()); holders.get(n)!.add(p.uid); };
  for (const s of segs) {
    const n = nodeOf(s.id);
    if (defOf(s.part).layer === 'solid') hold(n, s.part);
    if (off.has(s.part.uid)) continue; const inside = solidAt.get(key(s.cell));
    if (inside && inside !== s.part) hold(n, inside);
  }
  // A wheel or gear pushed against a beam is pinned there and rolls freely.
  for (const s of segs) {
    const n = nodeOf(s.id);
    if (holders.has(n) || defOf(s.part).layer !== 'spin' || off.has(s.part.uid)) continue;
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

  const chained = parts.filter(p => isChain(p) && !cuts?.has(`off:${p.uid}`)).flatMap(part => { const e = chainEnds(part, parts); return e ? [{ part, a: e[0], b: e[1] }] : []; });
  for (const c of chained) bu.join(bid.get(c.part.uid)!, bid.get(c.a.uid)!); // drawn with its first sprocket, holds nothing together
  for (const p of parts) if (isShock(p)) { const e = shockEnds(p, parts); if (e) bu.join(bid.get(p.uid)!, bid.get(e[0].uid)!); } // likewise
  for (const p of parts) { const e = isTrack(p) && trackEnds(p, parts); if (e) bu.join(bid.get(p.uid)!, bid.get(e[0].uid)!); }
  for (const p of parts) { const q = isLink(p) || isRope(p) ? linkEnds(p, parts)?.[0] : isDriveshaft(p) ? driveEnds(p, parts)?.[0].part : null; if (q) bu.join(bid.get(p.uid)!, bid.get(q.uid)!); }
  // A fixed link makes one piece of what it joins. Remember what was apart without it, for the advice.
  const firm = parts.filter(p => isFixed(p) && !cuts?.has(`off:${p.uid}`) && linkEnds(p, parts)), loose = firm.length ? new Map(parts.map(p => [p.uid, bu.find(bid.get(p.uid)!)])) : null, frozen = (p: Part, q: Part) => !!loose && loose.get(p.uid) !== loose.get(q.uid);
  for (const p of firm) { const [q, r] = linkEnds(p, parts)!; bu.join(bid.get(q.uid)!, bid.get(r.uid)!); }

  const bodies: Part[][] = [], bodyIdx = new Map<number, number>(), bodyOf = new Map<number, number>();
  for (const p of parts) {
    const r = bu.find(bid.get(p.uid)!);
    let i = bodyIdx.get(r);
    if (i === undefined) { i = bodies.length; bodyIdx.set(r, i); bodies.push([]); }
    bodies[i].push(p); bodyOf.set(p.uid, i);
  }
  for (const n of nodes) n.body = bodyOf.get([...n.parts].find(u => !bending.has(u)) ?? [...n.parts][0])!;
  let main = heaviest(bodies, []);

  // ---- ratios ----------------------------------------------------------------------------
  const constraints: Constraint[] = [];
  const gears = parts.filter(p => defOf(p).gear);
  gears.forEach((p, i) => { for (const q of gears.slice(i + 1)) if (meshes(p, q) && !cuts?.has(pair(p.uid, q.uid)) && !((isRing(p) || isRing(q)) && bodyOf.get(p.uid) !== bodyOf.get(q.uid)))
    if (defOf(p).gear!.kind || defOf(q).gear!.kind) {
      const [a, b] = crossTeeth(p, q), worm = [p, q].find(g => defOf(g).gear!.kind === 'worm');
      constraints.push({ terms: [[shaft(p.uid, 0), a], [shaft(q.uid, 0), b]], mates: [p.uid, q.uid], ...(worm ? { worm: worm.uid } : {}) });
    } else constraints.push({ terms: [[shaft(p.uid, 0), defOf(p).gear!.teeth], [shaft(q.uid, 0), defOf(q).gear!.teeth]], mates: [p.uid, q.uid] }); });
  const joints: Joint[] = [];
  for (const p of parts) {
    const R = ROTS[p.rot], sx = signOf(R[0]), sz = signOf(R[2]);
    if (isCorner(p.id) && !cuts?.has(stripped(p.uid))) constraints.push({ terms: [[shaft(p.uid, 0), sx], [shaft(p.uid, 1), sz]], corner: p.uid });
    if (p.id === 'worm') constraints.push({ terms: [[shaft(p.uid, 0), sx], [shaft(p.uid, 1), sz * WORM_REDUCTION]] });
    if (isDiff(p.id)) constraints.push({ terms: [[shaft(p.uid, 0), sx], [shaft(p.uid, 1), sz * DIFF_REDUCTION / 2], [shaft(p.uid, 2), sz * DIFF_REDUCTION / 2]] });
    const box = defOf(p).box; if (box && !cuts?.has(stripped(p.uid))) constraints.push({ terms: [[shaft(p.uid, 1), 1], [shaft(p.uid, 0), -ratioOf(box, 1)]], gearbox: { part: p.uid, ratio: g => ratioOf(box, g) } });
    if (defOf(p).clutch) { const k = defOf(p).lock ? 1 : 0; constraints.push({ terms: [[shaft(p.uid, k), 1], [shaft(p.uid, k + 1), -1]], clutch: p.uid, ...(defOf(p).oneway ? { oneway: true } : {}) }); }
    const kind = defOf(p).joint;
    if (kind) {
      const q = above.get(p.uid)?.[0] ?? ontop(p, solidAt)[0]; if (cuts?.has(bearing(p.uid))) continue;
      if (!q) { notes.push({ uid: p.uid, text: 'Nothing is attached to the yellow face' }); continue; }
      if (cuts?.has(pair(p.uid, q.uid))) continue;
      const a = bodyOf.get(p.uid)!, b = bodyOf.get(q.uid)!;
      if (a === b) notes.push({ uid: p.uid, text: frozen(p, q) ? `${FROZEN} holds both its sides together, so it is stuck. Set the ends of that link to Automatic, or move it` : 'What it should move is also joined to the frame, so it is stuck' });
      else {
        const about: V3 = [0, 0, 0]; about[axisOf(R[kind === 'hinge' || p.id === 'rail' || defOf(p).glides ? 2 : 0])] = 1; // a recoil slide goes along its face, not out of it
        joints.push({ part: p, a, b, node: defOf(p).shafts.length ? shaft(p.uid, 0) : -1, dir: dirOf(p), kind, about });
      }
    }
  }
  for (const j of joints) if (isRing(j.part) && j.b === main) main = j.a; // a driver up in the turret still drives what is below it
  const { racks, travel } = fitRacks({ parts, bodyOf, joints, constraints, shaft }, notes, (a, b) => !!cuts?.has(pair(a, b)));
  const shocks: Machine['shocks'] = [];
  for (const p of parts) if (isShock(p)) {
    const e = shockEnds(p, parts); if (!e) continue;
    const a = bodyOf.get(e[0].uid)!, b = bodyOf.get(e[1].uid)!;
    if (a === b) notes.push({ uid: p.uid, text: frozen(...e) ? `${FROZEN} holds both its ends still, so it cannot squeeze. Set the ends of that link to Automatic` : 'Both ends are on the same piece, so it cannot squeeze. Put a hinge between them' });
    else shocks.push({ part: p, a, b });
  }
  const rods = parts.filter(p => isLink(p) && !isFixed(p) && !cuts?.has(`off:${p.uid}`)).flatMap(part => { const e = linkEnds(part, parts); return e ? [{ part, a: bodyOf.get(e[0].uid)!, b: bodyOf.get(e[1].uid)! }] : []; });
  const { holds: links, free } = rods.length ? holdLinks(rods, joints, bodies.length) : { holds: [], free: null }, play = (a: number, b: number) => a !== b && (!free || free.loose(a, b) > 0);
  const linked = bodies.map((_, i) => i); // bodies that joints and links connect
  for (const j of [...joints, ...links]) { const a = linked[j.a], b = linked[j.b]; linked.forEach((g, i) => { if (g === b) linked[i] = a; }); }
  const sways: Machine['notes'] = [];
  if (free) {
    for (const s of shocks) if (!play(s.a, s.b)) notes.push({ uid: s.part.uid, text: 'The links hold both its ends still, so it cannot squeeze. Leave the piece a way to move' });
    sways.push(...looseEnds(parts, bodies, main, joints, links, shocks, free, linked));
  }
  const held = new Set(shocks.flatMap(s => [s.a, s.b]).filter(b => b !== main && ![...joints, ...links].some(j => j.a === b || j.b === b)));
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
    const why = n.some(i => nodes[i].loose) ? null : pullsApart(p.pos, far ? own : sides[0], far ? bodyOf.get(far.uid)! : sides[1], !!far, joints, links);
    if (why && !(far && notes.some(k => k.uid === far.uid))) notes.push({ uid: p.uid, text: why });
    if (why) continue;
    bends.push({ part: p, sides, floats }); constraints.push({ terms: [[n[0], 1], [n[1], -1]] }); through.push([n[0], n[1]]);
  }

  const drives: Machine['drives'] = [];
  for (const p of parts) if (isDriveshaft(p)) {
    const e = driveEnds(p, parts); if (!e) continue;
    const n = e.map(x => shaft(x.part.uid, x.i)) as [number, number], sides = n.map(i => nodes[i].body) as [number, number];
    if (n[0] === n[1] || n.some(i => nodes[i].loose)) continue;
    if (sides[0] !== sides[1] && linked[sides[0]] !== linked[sides[1]]) { notes.push({ uid: p.uid, text: 'Its two ends are on separate pieces, and it holds nothing together. Join those with links or a hinge' }); continue; }
    drives.push({ part: p, nodes: n, sides }); constraints.push({ terms: [[n[0], 1], [n[1], -1]] }); through.push(n);
  }

  // ---- which hub carries which wheel -----------------------------------------------------
  const hubOf = new Map<number, Part>();
  for (const h of parts) if (defOf(h).hub) {
    const d = dirOf(h), ax = axisOf(d);
    for (let i = 1; i < 6; i++) {
      const motor = i === 1 && solidAt.get(key(add(h.pos, d))); if (motor && rides(parts, h, motor) && bodyOf.get(motor.uid) === bodyOf.get(h.uid)) { hubOf.set(motor.uid, h); continue; }
      const here = parts.filter(p => p !== h && defOf(p).layer !== 'solid' && !isChain(p) && !isTrack(p) && axisOf(dirOf(p)) === ax && cells(p).some(c => eq(c, add(h.pos, mul(d, i)))));
      if (!here.length || solidAt.has(key(add(h.pos, mul(d, i))))) break;
      for (const p of here) if (p.id !== 'axle' || p.n === 1) hubOf.set(p.uid, h);
    }
  }

  // ---- chains ----------------------------------------------------------------------------
  const chains = chained.map(({ part, a, b }) => {
    const p = bodyOf.get(a.uid)!, q = bodyOf.get(b.uid)!, steers = hubOf.get(a.uid)?.id === 'steer' || hubOf.get(b.uid)?.id === 'steer';
    const apart = steers || (p !== q && linked[p] === linked[q]);
    const why = steers ? 'The steering hub swings one end away, so it would come off. Use the inner side of the hub'
      : apart ? 'Its two ends can move apart, so it would come off. Join both to the same frame'
      : p !== q ? 'Its two ends are on separate pieces. Join them to the same frame' : null;
    if (why) notes.push({ uid: part.uid, text: why });
    // The chain passes the same number of links over both ends, so both turn the same way.
    if (!apart) constraints.push({ terms: [[shaft(a.uid, 0), teethOf(a)], [shaft(b.uid, 0), -teethOf(b)]], mates: [a.uid, b.uid], chain: part.uid });
    return { part, a, b, why, apart };
  });

  const tracks = fitTracks({ parts, bodyOf, bodies, nodes, shaft, constraints, joints, hubOf, main, linked }, notes, cuts);

  // A freewheel with nothing on its yellow side holds on to the machine there. One that lost its shaft on a drive does not.
  const ways = parts.filter(p => defOf(p).oneway), whole = ways.length && cuts?.size ? compile(parts).stops : null, stops = new Set(ways.filter(p => {
    const n = shaft(p.uid, 0); return !nodes[n].loose && nodes[n].parts.size === 1 && !constraints.some(c => c.clutch !== p.uid && c.terms.some(t => t[0] === n)) && (!whole || whole.has(p.uid));
  }).map(p => p.uid));
  for (const u of stops) constraints.push({ terms: [[shaft(u, 0), 1]], still: true });

  // ---- advice ----------------------------------------------------------------------------
  for (const n of nodes) if (n.loose) {
    const u = [...n.parts], bend = u.find(x => bending.has(x));
    if (bend === undefined) notes.push({ uid: u[0], text: 'Not held by a beam, so it will fall off' });
    else notes.push({ uid: bend, text: u.length === 1 ? 'It needs a shaft on both sides' : 'It holds nothing up. Run the shaft beyond it through a beam, or put a second universal joint at its other end' });
  }
  const m: Machine = { parts, bodyOf, bodies, nodes, shaft, constraints, joints, shocks, links, drives, fixed: firm, ropes: tieRopes(parts, bodyOf, notes, cuts), play, bends, floats: [...hung].map(([node, f]) => ({ ...f, node })), drivenFrom: new Map(), chains, tracks, racks, travel, hubOf, main, stops, free, notes };
  if (through.length) m.drivenFrom = drivenFrom(nodes, through, constraints.filter(c => turned.includes(c) || !through.some(t => t[0] === c.terms[0][0] && t[1] === c.terms[1]?.[0])), nodes.map(n => n.body), new Set(parts.filter(p => defOf(p).engine).map(p => shaft(p.uid, 0))));
  notes.push(...angledNotes(m));
  const N = freedom(m, () => 1, startsJoined(m));
  for (const p of parts) if (defOf(p).engine) {
    const n = shaft(p.uid, 0);
    if (N[n].every(x => Math.abs(x) < 1e-7)) notes.push({ uid: p.uid, text: chains.length ? 'Jammed: these gears and chains fight each other, so nothing can turn' : 'Jammed: these gears fight each other, so nothing can turn' });
    else if (nodes[n].parts.size === 1) notes.push({ uid: p.uid, text: 'Not connected to anything yet' });
  }
  notes.push(...turningNotes(m));
  const roped = new Set(m.ropes.flatMap(r => (r.a === r.b ? [] : [linked[r.a], linked[r.b]])));
  if (parts.some(p => defOf(p).layer === 'solid')) bodies.forEach((b, i) => {
    if (linked[i] === linked[main] || bodies.findIndex((c, k) => linked[k] === linked[i] && c.some(p => defOf(p).layer === 'solid')) !== i || roped.has(linked[i]) || shocks.some(s => s.a === i || s.b === i) || b.every(p => defOf(p).layer !== 'solid')) return;
    notes.push({ uid: b[0].uid, text: 'Not attached to the rest of the machine' });
  });
  notes.push(...batteryNotes(m), ...coolingNotes(m), ...sways, ...diffNotes(m), ...boxNotes(m), ...freewheelNotes(m), ...gunNotes(m), ...roomNotes(m), ...workNotes(m), ...ringNotes(m, meshes)); letGoNotes(m, cuts); rocketNotes(m, cuts); notes.unshift(...copterNotes(m, cuts));
  return m;
}

/** The heaviest of these bodies, where the seat counts for a thousand more. A driver up in a turret still drives what is below it. */
export function heaviest(bodies: Part[][], joints: Joint[], among = bodies.map((_, i) => i)): number {
  const mass = (b: Part[]) => b.reduce((m, p) => m + defOf(p).mass * bulk(p) + (p.id === 'seat' ? 1000 : 0), 0); let main = among[0] ?? 0, most = mass(bodies[main] ?? []);
  for (const i of among) { const w = mass(bodies[i]); if (w > most) { most = w; main = i; } } for (const j of joints) if (isRing(j.part) && j.b === main && among.includes(j.a)) main = j.a; return main;
}
/** Whether each clutch begins joined or open. */
const startsJoined = (m: Machine) => { const open = new Set(m.parts.filter(p => defOf(p).clutch && (!p.tune || m.stops.has(p.uid))).map(p => p.uid)); return (uid: number) => !open.has(uid); };

/** Null space of all ratio constraints: node speeds = N * q for any q. */
export function freedom(m: Machine, gearOf: (uid: number) => number, joined: (clutch: number) => boolean = () => true): number[][] {
  const n = m.nodes.length;
  const rows = m.constraints.filter(c => c.clutch === undefined || joined(c.clutch)).map(c => {
    const r = new Array<number>(n).fill(0);
    c.terms.forEach(([i, k], t) => { r[i] += c.gearbox && t === 1 ? -c.gearbox.ratio(gearOf(c.gearbox.part)) : k; });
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
  m: Machine; /** what `respond` found since the last change, by node */ private known: (number[] | undefined)[] = [];
  /** gearbox uid -> the gear it is in: 0 is reverse, 1 the lowest. Call rebuild() after changing one. */
  gears = new Map<number, number>();
  /** clutch uid -> joined? Call rebuild() after changing one. */
  clutches = new Map<number, boolean>();
  /** Freewheels that are locked. The others are in `clutches` as joined for as long as they drive. */
  solid = new Set<number>();
  constructor(m: Machine) { this.m = m; for (const p of m.parts) if (defOf(p).clutch) { this.clutches.set(p.uid, !!p.tune); if (defOf(p).oneway && p.tune) this.solid.add(p.uid); } for (const p of m.parts) if (defOf(p).box) this.gears.set(p.uid, startsIn(p)); this.rebuild(); }

  rebuild() {
    const w = this.N.length ? this.speeds() : this.m.nodes.map(() => 0);
    this.N = freedom(this.m, u => this.gears.get(u) ?? 1, u => this.clutches.get(u) ?? true);
    this.dof = this.N[0]?.length ?? 0;
    const M = Array.from({ length: this.dof }, (_, i) => Array.from({ length: this.dof }, (_, j) => this.N.reduce((s, r, k) => s + r[i] * r[j] * this.m.nodes[k].inertia, 0)));
    this.Minv = invert(M); this.known = [];
    // Carry momentum across a gear change.
    const h = Array.from({ length: this.dof }, (_, i) => this.N.reduce((s, r, k) => s + r[i] * w[k] * this.m.nodes[k].inertia, 0));
    this.q = this.Minv.map(r => r.reduce((s, x, i) => s + x * h[i], 0));
  }
  /** The same drivetrain once more, in the same gears, standing still. */
  copy() { const T = new Drive(this.m); T.clutches = new Map(this.clutches); T.gears = new Map(this.gears); T.solid = new Set(this.solid); T.rebuild(); return T; }
  /** Let every freewheel that is not locked find out anew whether it drives. Call before rebuild() when something else changes. */
  loosen() { for (const p of this.m.parts) if (defOf(p).oneway && !this.solid.has(p.uid)) this.clutches.set(p.uid, false); }
  speeds() { const { N, q } = this, out: number[] = new Array(N.length); for (let k = 0; k < N.length; k++) { const r = N[k]; let s = 0; for (let i = 0; i < r.length; i++) s += r[i] * q[i]; out[k] = s; } return out; }
  /** Take over the speeds the shafts had before the machine changed. */
  adopt(w: number[]) { const h = Array.from({ length: this.dof }, (_, i) => this.N.reduce((s, r, k) => s + r[i] * w[k] * this.m.nodes[k].inertia, 0)); this.q = this.Minv.map(r => r.reduce((s, x, i) => s + x * h[i], 0)); }
  /** Change in free-motion speed caused by a unit impulse on a node. The same list every time until something changes, so only to read. */
  respond(node: number): readonly number[] { return this.known[node] ??= this.Minv.map(r => r.reduce((s, x, i) => s + x * this.N[node][i], 0)); }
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
