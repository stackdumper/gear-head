import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { Stand } from './breaks.ts';
import type { Channel, Part } from './build.ts';
import { cells, defOf, dirOf } from './build.ts';
import { reel, turnBetween } from './cargo.ts';
import type { Machine } from './drivetrain.ts';
import { compile } from './drivetrain.ts';
import { isRope, linkEnds } from './link.ts';
import type { Quat, V3 } from './math.ts';
import { add, clamp, cross, dot, key, len, mul, norm, qinv, qmul, qrot, sub } from './math.ts';
import type { Sim } from './sim.ts';
import { JOBS, PROPS } from './world.ts';
import { DRUM_R, JAWS, PISTON, ROPE, SLACK, WINCH, travelOf } from './workparts.ts';

/**
 * Parts that pull, push and grip. A rope is one row in the solver that only ever draws its two ends together; what winds it, a motor of its own or
 * a shaft of the machine, feels exactly that pull. A piston is a slide with a force and a speed of its own. Jaws are six rows between
 * two things that keep the place in which they met. All of it is solved together with the tyres and joints, so every force has its opposite.
 */
type Body = RAPIER_NS.RigidBody;
interface State { v: V3; w: V3; im: number; com: V3; p: V3; q: Quat }
interface Force { bias?: number; gamma?: number; lo?: number; hi?: number }
interface Felt { lam: number }
type Row = (a: number, la: V3, aa: V3, b: number, lb: V3, ab: V3, node: number, coef: number, o: Force) => Felt;
type Note = (body: number, uid: number, node: number, at: V3, f: V3, t?: V3 | null) => void;

/** A rope between two parts. One end on a winch or a drum makes that wind it, and then `a` is that end. */
export interface Tied { part: Part; a: number; b: number; ends: [Part, Part]; at: [V3, V3]; reel: Part | null }
/** What a rope or a pair of jaws holds on to: a loose body, another piece of the machine, or a fixed place in the world. */
export interface End { body: Body | null; /** which piece of the machine, or -1 */ own: number; uid: number; /** in the axes of that body, or in the world */ at: V3; stand: Stand | null; prop: number; what: string; /** how much it has given already, 1 when it comes down */ worn: number }
/** A rope at work. `out` is how long it is, `now` how far apart its ends are, and `pull` how hard it draws them together. */
export interface Line { part: Part; rope: Part | null; kind: 'winch' | 'drum' | 'rope'; body: number; at: V3; face: V3 | null; node: number; sign: number; end: End | null; out: number; now: number; pull: number; /** studs a second at which it winds in */ pace: number; /** what the key asks for, from -1 to 1 */ asked: number; /** wound in so far, for the eye and the ear */ wound: number; worn: number; row: Felt | null; most: number; way: V3 }
export interface Jaw { part: Part; body: number; at: V3; dir: V3; end: End | null; /** the spot they touched first: it is drawn in between them */ to: V3; rel: Quat; pull: number; twist: number; off: number; rows: Felt[]; link: RAPIER_NS.ImpulseJoint | null; groups: number[] }
/** A piston. `load` is what it pushes with now, below zero when it pulls. */
export interface Ram { uid: number; load: number; asked: number; stuck: number; rows: Felt[] }
export type WorkNews = { kind: 'snapped' | 'slipped' | 'felled' | 'lost'; what: string; at: V3; force: number };
/** Something in reach of a winch. */
export interface Aim { line: Line; end: End; at: V3; far: number; /** how hard it can be pulled before it comes down */ holds: number }

/** A thing that stands in the ground comes down when it is pulled this many times harder than the blow that would break it: a blow is over at once, a pull goes on. */
export const PULLED = 36;
const GIVES = 0.3, HAND = (0xffff << 16) | (0xffff & ~2), HELD = (4 << 16) | 0xffff, SURE = 80000;
const NAMES: Record<string, string> = { ball: 'ball', crate: 'crate', pin: 'pin', stone: 'stone', trunk: 'log', deck: 'bench', plank: 'ramp', site: 'landing', lantern: 'lantern', post: 'post', fence: 'fence', sign: 'sign', hedge: 'hedge', bush: 'bush', cactus: 'cactus', pole: 'pole' };
const local = (p: V3): V3 => [p[0], p[1] + 0.5, p[2]], xyz = (v: V3) => ({ x: v[0], y: v[1], z: v[2] }), v3 = (a: { x: number; y: number; z: number }): V3 => [a.x, a.y, a.z], quat = (b: Body): Quat => { const r = b.rotation(); return [r.x, r.y, r.z, r.w]; };
/** A pull or push as the weight it would carry. */
export const tonnes = (f: number) => { const t = Math.abs(f) / 20 * 25 / 1000; return t < 0.95 ? `${Math.round(t * 100) * 10} kg` : `${t < 9.95 ? t.toFixed(1) : Math.round(t)} t`; };

// ---- on the bench ---------------------------------------------------------------------------------------
/** How short the rope gets: right up to a load, but a machine that pulls itself along stops short of the tree. */
const leastOf = (l: Line) => (l.rope ? ROPE.least : l.end!.body || l.end!.own >= 0 ? ROPE.least + 0.4 : ROPE.least + 2.4);
const winds = (p: Part) => p.id === 'winch' || p.id === 'drum';
const mouth = (p: Part): V3 => (p.id === 'winch' ? add(p.pos, dirOf(p)) : p.pos);
export function tieRopes(parts: Part[], bodyOf: Map<number, number>, notes: Machine['notes'], cuts?: Set<string>): Tied[] {
  const used = new Set<number>(), out: Tied[] = [];
  for (const part of parts) {
    if (!isRope(part) || cuts?.has(`off:${part.uid}`)) continue; const e = linkEnds(part, parts); if (!e) continue; let ends = e, at: [V3, V3] = [part.pos, add(part.pos, part.to!)];
    const i = [0, 1].find(k => winds(e[k]) && !used.has(e[k].uid)); if (i === 1) { ends = [e[1], e[0]]; at = [at[1], at[0]]; }
    const reel = i === undefined ? null : ends[0], a = bodyOf.get(ends[0].uid)!, b = bodyOf.get(ends[1].uid)!; if (reel) used.add(reel.uid);
    if (a === b) notes.push({ uid: part.uid, text: 'Both ends are on the same piece, so it has nothing to pull. Put a hinge, or something loose, between them' });
    else if (!reel && e.some(winds)) notes.push({ uid: part.uid, text: 'A winch winds one rope, and it has one already. This one is only tied to it' });
    out.push({ part, a, b, ends, at, reel });
  }
  return out;
}
/** Advice about these parts. */
export function workNotes(m: Machine): Machine['notes'] {
  const out: Machine['notes'] = [], solid = new Map<string, Part>(); if (!m.parts.some(p => winds(p) || p.id === 'grabber')) return out;
  for (const p of m.parts) if (defOf(p).layer === 'solid') for (const c of cells(p)) solid.set(key(c), p);
  for (const p of m.parts) {
    const tied = m.ropes.some(r => r.reel === p), front = p.id === 'winch' ? solid.get(key(add(mouth(p), dirOf(p)))) : p.id === 'grabber' ? solid.get(key(add(p.pos, dirOf(p)))) : undefined;
    if (p.id === 'winch' && front && !tied) out.push({ uid: p.uid, text: `The ${defOf(front).name.toLowerCase()} is right in front of the rope. Turn the yellow ring to where the rope should go` });
    if (p.id === 'grabber' && front && m.bodyOf.get(front.uid) === m.bodyOf.get(p.uid)) out.push({ uid: p.uid, text: `The ${defOf(front).name.toLowerCase()} is between its jaws, so they cannot close on anything else` });
    if (p.id !== 'drum') continue; const n = m.shaft(p.uid, 0); if (m.nodes[n].parts.size === 1 && !m.constraints.some(c => c.terms.some(t => t[0] === n))) out.push({ uid: p.uid, text: 'Nothing turns it yet. Put it on the shaft of an engine, with gears between them for a stronger pull' });
  }
  return out;
}

// ---- on the move ----------------------------------------------------------------------------------------
export class Works {
  lines: Line[] = []; jaws: Jaw[] = []; rams = new Map<number, Ram>(); /** what happened since somebody last looked */ news: WorkNews[] = [];
  /** How much stronger or weaker than usual ropes are, and Infinity when nothing may break. */ strength = Infinity;
  private sim: Sim; private parting: { link: RAPIER_NS.ImpulseJoint; t: number }[] = [];
  constructor(sim: Sim) { this.sim = sim; }
  get any() { return this.lines.length > 0 || this.jaws.length > 0; }

  fit(m: Machine) {
    const { sim } = this; this.lines = []; this.jaws = []; this.rams.clear();
    const line = (part: Part, kind: Line['kind'], at: V3, o: Partial<Line> = {}): Line => ({ part, rope: null, kind, body: m.bodyOf.get(part.uid)!, at: local(at), face: null, node: -1, sign: part.spin === 'ccw' ? -1 : 1, end: null, out: 0, now: 0, pull: 0, pace: 0, asked: 0, wound: 0, worn: 0, row: null, most: 0, way: [0, 0, 0], ...o });
    for (const p of m.parts) if (winds(p)) {
      const l = line(p, p.id as 'winch' | 'drum', mouth(p), p.id === 'winch' ? { face: dirOf(p) } : { node: m.shaft(p.uid, 0) });
      if (l.node >= 0) for (const e of sim.engines) { const x = sim.drive!.effect(e.node)[l.node] * e.sign; if (Math.abs(x) > 1e-6) { l.sign *= Math.sign(x); break; } }
      const t = m.ropes.find(r => r.reel === p); if (t) this.tie(l, t); this.lines.push(l);
    } else if (p.id === 'grabber') { const dir = dirOf(p); this.jaws.push({ part: p, body: m.bodyOf.get(p.uid)!, at: add(local(p.pos), mul(dir, 0.75)), dir, end: null, to: [0, 0, 0], rel: [0, 0, 0, 1], pull: 0, twist: 0, off: 0, rows: [], link: null, groups: [] }); }
    else if (p.id === 'piston') this.rams.set(p.uid, { uid: p.uid, load: 0, asked: 0, stuck: 0, rows: [] });
    for (const t of m.ropes) if (!t.reel && t.a !== t.b) { const l = line(t.part, 'rope', t.at[0], { body: t.a }); this.tie(l, t); this.lines.push(l); }
  }
  private tie(l: Line, t: Tied) { l.rope = t.part; if (t.a === t.b) return; l.at = local(t.at[0]); l.end = { body: null, own: t.b, uid: t.ends[1].uid, at: local(t.at[1]), stand: null, prop: -1, what: 'part', worn: 0 }; l.out = l.now = len(t.part.to!) * SLACK[t.part.tune ?? 0]; }
  /** Before the bodies of the machine are taken away. */
  clear() { for (const j of this.jaws) this.open(j); for (const p of this.parting) this.sim.world.removeImpulseJoint(p.link, true); this.parting = []; this.lines = []; this.jaws = []; this.rams.clear(); }

  // ---- what they hold ------------------------------------------------------------------------------------
  /** Bodies that do not belong to the machine but hang on it, so the solver has to know them. */
  bodies(): Body[] {
    const out: Body[] = []; if (!this.any) return out; const held = this.sim.grip.holds;
    for (const { end } of [...this.lines, ...this.jaws]) if (end?.body?.isValid() && !out.some(b => b.handle === end.body!.handle) && !held.some(h => h.body.handle === end.body!.handle)) out.push(end.body); return out;
  }
  has(b: Body) { return this.lines.some(l => l.end?.body?.handle === b.handle) || this.jaws.some(j => j.end?.body?.handle === b.handle); }
  /** Is this prop between the jaws of a grabber? */
  holding(prop: number) { return this.jaws.some(j => j.end?.prop === prop); }
  /** Let go of a prop, whatever has it. */
  drop(prop: number) { for (const l of this.lines) if (l.end?.prop === prop) this.unhook(l); for (const j of this.jaws) if (j.end?.prop === prop) this.open(j); }
  /** Where an end is now. */
  spot(e: End): V3 { const b = e.own >= 0 ? this.sim.bodies[e.own] : e.body; return b ? add(v3(b.translation()), qrot(quat(b), e.at)) : e.at; }
  from(l: Line): V3 { const b = this.sim.bodies[l.body]; return add(v3(b.translation()), qrot(quat(b), l.at)); }
  mouth(j: Jaw): V3 { const b = this.sim.bodies[j.body]; return add(v3(b.translation()), qrot(quat(b), j.at)); }
  /** What this collider belongs to, and whether a rope or jaws can hold it. */
  private meet(c: RAPIER_NS.Collider, at: V3, mine: number): End | null {
    const { sim } = this, b = c.parent(), base = { stand: null, prop: -1, uid: -1, own: -1, worn: 0 };
    if (!b || !b.isDynamic()) { if (c.shape.type === sim.R.ShapeType.HeightField || c.shape.type === sim.R.ShapeType.TriMesh && !sim.breaks.of(c.handle)) return null; const s = sim.breaks.of(c.handle), prop = sim.props.find(p => !p.body && !p.def.gives && Math.hypot(...sub(v3(c.translation()), p.def.pos)) < 0.01)?.def; if (prop?.kind === 'site') return null; return { ...base, body: null, at, stand: s, what: s ? standName(s) : prop ? NAMES[prop.kind] ?? 'something solid' : c.shape.type === sim.R.ShapeType.ConvexPolyhedron ? 'bridge' : 'something solid' }; }
    const l = qrot(qinv(quat(b)), sub(at, v3(b.translation()))), own = sim.bodies.findIndex(q => q.handle === b.handle);
    if (own >= 0) return own === mine || !c.collisionGroups() ? null : { ...base, body: null, own, uid: sim.partOf.get(c.handle) ?? -1, at: l, what: 'other piece' };
    if (sim.guns.bodies().some(q => q.handle === b.handle)) return null; const theirs = sim.whose(c.handle); if (theirs) return { ...base, body: b, uid: theirs.uid, at: l, what: 'robot' };
    const prop = sim.props.findIndex(p => p.body?.handle === b.handle), f = prop < 0 ? sim.breaks.fallen.find(q => q.body?.handle === b.handle) : null;
    return { ...base, body: b, at: l, prop, what: prop >= 0 ? (PROPS[prop].job !== undefined ? JOBS[PROPS[prop].job!].item : NAMES[PROPS[prop].kind] ?? 'load') : f ? (f.s.kind === 'tree' ? 'felled trunk' : f.s.kind === 'rock' ? 'piece of rock' : `broken ${NAMES[f.s.kind]}`) : sim.ridge.nameOf(b) ?? 'loose thing' };
  }
  /** How hard this can be pulled before it comes down. */
  holds(e: End) { return e.stand ? e.stand.strength * PULLED : Infinity; }

  // ---- ropes ---------------------------------------------------------------------------------------------
  /** Winches with a rope that is free to be hooked on somewhere. */
  get free() { return this.lines.filter(l => l.kind !== 'rope' && !l.rope); }
  /** A rope is pulling the machine along, or letting it go: no time for a parking brake. */
  get hauls() { return this.lines.some(l => !l.rope && l.end && l.kind !== 'rope' && Math.abs(l.pace) > 0.02); }
  get hooked() { return this.free.filter(l => l.end); }
  /** What each free rope would be hooked onto now: the thing under the pointer, or else the nearest that is worth it, ahead of the yellow ring. */
  aims(ray: { o: V3; d: V3 } | null = null): Aim[] {
    const { sim } = this, { R, world } = sim, out: Aim[] = [], idle = this.free.filter(l => !l.end); if (!idle.length) return out; let named = -1, spot: V3 | null = null;
    const seen = ray && world.castRayAndGetNormal(new R.Ray(xyz(ray.o), xyz(ray.d)), 300, true, undefined, HAND); if (ray && seen && (seen.normal.y < 0.7 || seen.collider.parent() || sim.breaks.of(seen.collider.handle))) { named = seen.collider.handle; spot = add(ray.o, mul(ray.d, seen.timeOfImpact)); } // a floor is nothing to hook onto
    for (const line of idle) {
      const from = this.from(line), b = sim.bodies[line.body], q = quat(b), face = line.face && qrot(q, line.face), list: { a: Aim; c: RAPIER_NS.Collider; score: number; /** higher up, when the ground hides its foot */ high: V3 }[] = [], start = face ? add(from, mul(face, 0.6)) : from, r = ROPE.reach;
      world.collidersWithAabbIntersectingAabb(xyz(from), { x: r, y: sim.ridge.near ? 40 : 25, z: r }, c => {
        const p = c.projectPoint(xyz(from), true); if (!p || p.isInside) return true; const it = c.handle === named, foot = this.sim.breaks.of(c.handle)?.kind === 'tree' ? c.translation().y - c.halfHeight() : null, low = foot === null ? p : c.projectPoint({ x: from[0], y: clamp(from[1], foot + 0.4, foot + 1.6), z: from[2] }, true)!, at = it && spot ? spot : v3(low.point), /* round the foot of a tree, not up in its leaves */ far = len(sub(at, from)); if (far > r || far < 1.2) return true;
        const cos = face ? dot(norm(sub(at, from)), face) : 1; if (cos < 0.05) return true; const end = this.meet(c, at, line.body); if (!end || !it && (end.own >= 0 || !end.stand && !end.body && at[1] < from[1] - far * 0.7)) return true; // not its own wheel, nor the road underneath
        const holds = this.holds(end), weak = holds < 1000 ? 6 : holds < 2500 ? 3 : holds < 8000 ? 1.4 : 1, post = !end.stand && !end.body && sim.ridge.isPost(c), dull = post ? 0.5 : end.stand || end.body ? 1 : sim.ridge.near ? 6 : 1.5; if (post) end.what = 'post'; /* made to be hooked onto, and above the edge it stands on */ list.push({ a: { line, end, at, far, holds }, c, high: v3(post ? c.projectPoint({ x: from[0], y: c.translation().y + c.halfHeight() - 0.6, z: from[2] }, true)!.point : p.point), score: it ? -1 : far * (2 - cos) * weak * dull }); return true;
      });
      list.sort((a, b) => a.score - b.score);
      const clear = (to: V3, c: RAPIER_NS.Collider) => { const d = sub(to, start), l = len(d); return !world.castRay(new R.Ray(xyz(start), xyz(mul(d, 1 / l))), Math.max(0, l - 0.25), true, undefined, HAND, undefined, undefined, o => o.handle !== c.handle); };
      for (const { a, c, high } of list.slice(0, 12)) { // the rope runs straight, so nothing may stand between
        if (!clear(a.at, c)) { if (a.end.body || a.end.own >= 0 || !clear(high, c)) continue; a.at = a.end.at = high; } out.push(a); break;
        const d = sub(a.at, start), l = len(d), hit = world.castRay(new R.Ray(xyz(start), xyz(mul(d, 1 / l))), Math.max(0, l - 0.25), true, undefined, HAND, undefined, undefined, o => o.handle !== c.handle); if (hit) continue; out.push(a); break;
      }
    }
    return out;
  }
  /** One key does both: let go if any rope is hooked on, otherwise hook every free one onto what it aims at. */
  toggle(ray: { o: V3; d: V3 } | null = null): Aim[] | 'released' | 'nothing' {
    const on = this.hooked; if (on.length) { for (const l of on) this.unhook(l); return 'released'; } const list = this.aims(ray); for (const a of list) this.hook(a.line, a.end); return list.length ? list : 'nothing';
  }
  hook(l: Line, end: End) { l.end = end; l.now = l.out = Math.max(ROPE.least, len(sub(this.spot(end), this.from(l))) + 0.05); l.pull = l.worn = l.pace = 0; }
  unhook(l: Line) { if (l.rope) return; l.end = null; l.pull = l.pace = l.now = l.out = 0; }

  // ---- jaws ----------------------------------------------------------------------------------------------
  /** What is between these jaws. */
  within(j: Jaw): End | null {
    const { sim } = this, { R, world } = sim, at = this.mouth(j); let best: End | null = null, least = JAWS.reach;
    world.intersectionsWithShape(xyz(at), { x: 0, y: 0, z: 0, w: 1 }, new R.Ball(JAWS.reach), c => {
      const p = c.projectPoint(xyz(at), true); if (!p) return true; const x = p.isInside ? at : v3(p.point), far = len(sub(x, at)); if (far >= least) return true;
      const e = this.meet(c, x, j.body); if (e) { best = e; least = e.stand || !e.body && e.own < 0 ? far + 0.05 : far; } return true;
    });
    return best;
  }
  /** The key of these jaws was pressed: open them if any are closed, or else close all on what they touch. Null when none are on this key. */
  press(channel: Channel): 'held' | 'released' | 'nothing' | null {
    const mine = this.jaws.filter(j => j.part.channel === channel); if (!mine.length) return null;
    if (mine.some(j => j.end)) { for (const j of mine) this.open(j); return 'released'; }
    let n = 0; for (const j of mine) { const e = this.within(j); if (e) { this.close(j, e); n++; } } return n ? 'held' : 'nothing';
  }
  private close(j: Jaw, end: End) {
    const { sim } = this, A = sim.bodies[j.body], other = end.own >= 0 ? sim.bodies[end.own] : end.body, o = { x: 0, y: 0, z: 0 }; j.to = end.at; end.at = other ? qrot(qinv(quat(other)), sub(this.mouth(j), v3(other.translation()))) : this.mouth(j); // it starts from right where the jaws are
    j.end = end; j.rel = qmul(qinv(quat(A)), other ? quat(other) : [0, 0, 0, 1]); j.pull = j.twist = j.off = 0; j.groups = [];
    if (!other) return; j.link = sim.world.createImpulseJoint(sim.R.JointData.rope(1000, o, o), A, other, true); j.link.setContactsEnabled(false); // only so that the two may touch
    if (end.body) for (let i = 0; i < other.numColliders(); i++) { const c = other.collider(i), g = c.collisionGroups(); j.groups.push(g); if (g) c.setCollisionGroups(HELD); } // tyres look through what is held
  }
  open(j: Jaw) {
    const { end } = j; if (!end) return; if (end.body?.isValid()) j.groups.forEach((g, i) => end.body!.collider(i).setCollisionGroups(g)); if (j.link) this.parting.push({ link: j.link, t: 0.4 });
    j.end = null; j.link = null; j.pull = j.twist = j.off = 0; j.rows = [];
  }

  /** Pieces that push off from one another with a piston. One that stands on the ground without wheels is held up inside the solver, or all it does would be lost in the ground. */
  braced(): number[] { return this.rams.size ? [...new Set(this.sim.m!.joints.flatMap(j => (j.part.id === 'piston' ? [j.a, j.b] : [])))] : []; }

  // ---- one step ------------------------------------------------------------------------------------------
  /** Adds what these parts do to the forces that are solved. `all` are the bodies behind the states. */
  before(all: Body[], S: State[], row: Row, key: (c: Channel) => number, H: number) {
    if (!this.any) return; const at = new Map(all.map((b, i) => [b.handle, i])), world = (s: State, l: V3) => add(s.p, qrot(s.q, l)), find = (e: End) => (e.own >= 0 ? e.own : e.body ? at.get(e.body.handle) ?? -1 : -1);
    for (const l of this.lines) {
      l.row = null; const e = l.end; if (!e) { l.pace = 0; continue; } if (e.body && !e.body.isValid()) { this.lose(l, e); continue; }
      const A = S[l.body], b = find(e), pa = world(A, l.at), pb = b >= 0 ? world(S[b], e.at) : e.at, v = sub(pb, pa), now = len(v), d = norm(v), ra = sub(pa, A.com), rb = b >= 0 ? sub(pb, S[b].com) : [0, 0, 0] as V3; l.now = now; l.way = d;
      const stiff = ROPE.stiff / Math.max(3, l.out), damp = stiff * 0.02, soft = 1 / (H * (damp + H * stiff)), over = now - l.out, give = over > 0 ? over * stiff * H * soft : over / H; let bias = give, gamma = soft, node = -1, coef = 0; l.most = SURE;
      if (l.kind === 'winch') {
        const least = leastOf(l), want = key(l.part.channel) * l.sign, u = l.asked = want > 0 ? want * clamp((l.out - least) / 3, 0.1, 1) : want, stop = u > 0 ? l.out <= least || l.pull > WINCH.pull : l.out >= ROPE.most || over < -3; l.pace = u && !stop ? Math.sign(u) : 0; l.most = WINCH.brake;
        if (l.pace > 0) { bias += WINCH.pace * u; gamma += WINCH.pace / (WINCH.pull * H); } else if (l.pace < 0) bias += WINCH.pace * u;
      } else if (l.kind === 'drum') { const w = this.sim.drive!.speeds()[l.node] * l.sign; if (!(w > 0 && l.out <= leastOf(l)) && !(w < 0 && l.out >= ROPE.most)) { node = l.node; coef = l.sign * DRUM_R; } l.pace = node < 0 ? 0 : 1; }
      l.row = row(l.body, mul(d, -1), mul(cross(ra, d), -1), b, b >= 0 ? d : [0, 0, 0], b >= 0 ? cross(rb, d) : [0, 0, 0], node, coef, { bias, gamma, lo: -l.most * H, hi: 0 });
    }
    for (const j of this.jaws) {
      j.rows = []; const e = j.end; if (!e) continue; if (e.body && !e.body.isValid()) { this.open(j); continue; }
      if (j.off < 0.15) { const d = sub(j.to, e.at), l = len(d); if (l > 1e-4) e.at = add(e.at, mul(d, Math.min(1, 2 * H / l))); }
      const A = S[j.body], b = find(e), B = b >= 0 ? S[b] : null, pa = world(A, j.at), pb = B ? world(B, e.at) : e.at, err = sub(pb, pa), ra = sub(pb, A.com), rb = B ? sub(pb, B.com) : [0, 0, 0] as V3, wrong = turnBetween(qmul(A.q, j.rel), B ? B.q : [0, 0, 0, 1]), O: V3 = [0, 0, 0]; j.off = len(err);
      for (let i = 0; i < 3; i++) { const d: V3 = [0, 0, 0]; d[i] = 1; j.rows.push(row(j.body, mul(d, -1), mul(cross(ra, d), -1), b, B ? d : O, B ? cross(rb, d) : O, -1, 0, { bias: reel(err[i]), lo: -JAWS.hold * H, hi: JAWS.hold * H }), row(j.body, O, mul(d, -1), b, O, B ? d : O, -1, 0, { bias: reel(wrong[i]), lo: -JAWS.twist * H, hi: JAWS.twist * H })); }
    }
  }
  /** A piston, in the place of any other slide. `goal` is where it is held, and the furthest it got while it pushes. */
  ram(js: { value: number; goal: number; j: { part: Part } }, ax: V3, u: number, point: (d: V3, o?: Force) => Felt, twist: (d: V3) => Felt, firm: (r: Felt) => void, H: number) {
    const p = js.j.part, r = this.rams.get(p.uid)!, far = travelOf(p), way = Math.sign(u) * (p.spin === 'ccw' ? -1 : 1), k = Math.abs(u), { push, pace, hold } = PISTON; firm(twist(ax)); r.rows = []; r.asked = way;
    const end = way > 0 ? js.value > far - 0.01 : js.value < 0.01, lift = (o: Force) => { const q = point(ax, o); r.rows.push(q); return q; };
    if (way && !end) {
      js.goal = way > 0 ? Math.max(js.goal, js.value) : Math.min(js.goal, js.value); // the valve lets oil in and never out again, so an overload stops it but does not push it back
      lift({ gamma: pace / (push * H), bias: -way * pace * k, lo: way > 0 ? -hold * H : -push * H, hi: way > 0 ? push * H : hold * H }); const back = clamp((js.value - js.goal) * 12, -2, 2);
      lift(way > 0 ? { bias: back, lo: 0, hi: (hold - push) * H } : { bias: back, lo: -(hold - push) * H, hi: 0 });
    } else { js.goal = clamp(js.goal, js.value - 0.25, js.value + 0.25); js.goal = clamp(js.goal, 0, far); const q = lift({ bias: clamp((js.value - js.goal) * 12, -2, 2), lo: js.goal > far - 0.02 ? -Infinity : -hold * H, hi: js.goal < 0.02 ? Infinity : hold * H }); if (Math.abs(r.load) < hold * 0.8) firm(q); return; } // right in or right out it rests on its stops
    if (js.value < 0.05) point(ax, { bias: js.value / H * 0.2, lo: 0 }); if (js.value > far - 0.05) point(ax, { bias: (js.value - far) / H * 0.2, hi: 0 });
  }
  /** After everything is solved: what each of them carried, and what it did to the rope. */
  felt(note: Note, H: number) {
    if (this.rams.size) for (const r of this.rams.values()) { const f = r.rows.reduce((s, q) => s + q.lam / H, 0), js = this.sim.joints.find(j => j.j.part.uid === r.uid); r.load = f; r.stuck = r.asked && js && r.asked * f > PISTON.push * 0.97 ? r.stuck + H : 0; r.rows = []; }
    for (const l of this.lines) {
      const e = l.end; if (!e || !l.row) continue; const f = -l.row.lam / H, pa = this.from(l), J = mul(l.way, f * H); l.pull += (f - l.pull) * 0.25; note(l.body, l.kind === 'rope' ? this.ends(l)[0] : l.part.uid, -1, pa, J); if (e.own >= 0) note(e.own, e.uid, -1, this.spot(e), mul(J, -1));
      if (l.kind === 'winch') { const u = l.pace; l.pace = u > 0 ? WINCH.pace * clamp(l.asked - f / WINCH.pull, 0, 1) : u < 0 ? WINCH.pace * l.asked : 0; if (f > WINCH.brake * 0.999) { const slip = l.now - l.out - WINCH.brake * Math.max(3, l.out) / ROPE.stiff; if (slip > 0) l.pace = -slip / H; } }
      else l.pace = l.kind === 'drum' && l.pace ? this.sim.drive!.speeds()[l.node] * l.sign * DRUM_R : 0;
      l.out = clamp(l.out - l.pace * H, Math.min(l.out, leastOf(l)), ROPE.most); l.wound += l.pace * H; l.row = null;
    }
    for (const j of this.jaws) { if (!j.rows.length) continue; const [x, tx, y, ty, z, tz] = j.rows.map(r => r.lam), f: V3 = [-x, -y, -z], t: V3 = [-tx, -ty, -tz]; j.pull = len(f) / H; j.twist = len(t) / H; note(j.body, j.part.uid, -1, this.mouth(j), f, t); this.push = f; if (j.end) j.end.worn = this.tear(j.end, this.push, j.end.worn, H, this.mouth(j)); if (j.off > 0.45) { this.news.push({ kind: 'slipped', what: j.end!.what, at: this.mouth(j), force: j.pull }); this.open(j); } }
  }
  private push: V3 = [0, 0, 0];
  private ends(l: Line): [number, number] { const t = this.sim.m!.ropes.find(r => r.part === l.rope); return t ? [t.ends[0].uid, t.ends[1].uid] : [l.part.uid, -1]; }
  /** After the physics engine had its turn: what stood in the ground may come down, and a rope may snap. */
  after(H: number) {
    for (const p of this.parting) if ((p.t -= H) <= 0) this.sim.world.removeImpulseJoint(p.link, true); this.parting = this.parting.filter(p => p.t > 0); if (!this.any) return;
    const cut: Part[] = [];
    for (const l of this.lines) {
      const e = l.end; if (!e) continue; if (e.stand && !this.sim.breaks.stands(e.stand)) { this.follow(e); if (!l.end?.body) { this.lose(l, e); continue; } }
      e.worn = this.tear(e, mul(l.way, l.pull * H), e.worn, H, this.spot(e));
      const x = l.pull / (ROPE.hold * this.strength) - 1; l.worn = x > 0 ? l.worn + H * (x * 3.3 + (x > 0.6 ? 20 : 0)) : Math.max(0, l.worn - H * 0.5); if (l.worn < 1) continue;
      this.news.push({ kind: 'snapped', what: e.what, at: mul(add(this.from(l), this.spot(e)), 0.5), force: l.pull }); if (l.rope) cut.push(l.rope); else this.unhook(l);
    }
    for (const j of this.jaws) if (j.end?.stand && !this.sim.breaks.stands(j.end.stand)) { const e = j.end; this.open(j); if (this.follow(e)) this.close(j, e); }
    if (cut.length) { const { sim } = this; for (const p of cut) sim.cuts.add(`off:${p.uid}`); sim.reform(compile(sim.m!.parts, sim.cuts)); }
  }
  private lose(l: Line, e: End) { this.news.push({ kind: 'lost', what: e.what, at: this.from(l), force: 0 }); this.unhook(l); }
  /** Something that stands in the ground is pulled this way: it holds for a moment, and then it comes down. */
  private tear(e: End, j: V3, worn: number, H: number, at: V3): number {
    if (!e.stand || e.stand.strength === Infinity) return 0; const f = len(j) / H, most = this.holds(e); worn = f > most ? worn + (H / GIVES) * Math.min(3, f / most) : Math.max(0, worn - H); if (worn < 1) return worn;
    this.news.push({ kind: 'felled', what: e.what, at, force: f }); this.sim.breaks.pull(e.stand, at, mul(j, -1)); return 0;
  }
  /** What it was tied to lies on the ground now: go on holding that. */
  private follow(e: End) { const f = this.sim.breaks.fallen.find(q => q.s === e.stand && q.body), p = e.at; e.stand = null; if (!f?.body) return false; e.body = f.body; e.at = qrot(qinv(quat(f.body)), sub(p, v3(f.body.translation()))); if (f.s.kind === 'tree') e.what = 'felled trunk'; return true; }

  // ---- when the machine changes --------------------------------------------------------------------------
  /** Everything fixed is counted from another point now. */
  shift(x: number, z: number) { for (const o of [...this.lines, ...this.jaws]) { const e = o.end, far = (p: V3): V3 => [p[0] + x, p[1], p[2] + z]; if (e && !e.body && e.own < 0) { e.at = far(e.at); if ('to' in o) o.to = far(o.to); } } }
  /** Another machine that this one holds on to is about to be put together again from what is left of it. Call the result when that is done, with where each part went. */
  through(theirs: (b: Body) => boolean): (body: (uid: number) => Body | undefined) => void {
    const on = (e: End | null) => !!e?.body?.isValid() && theirs(e.body), lines = this.lines.filter(l => on(l.end)), jaws = this.jaws.filter(j => on(j.end)).map(j => ({ j, end: { ...j.end! }, rel: j.rel })); for (const { j } of jaws) this.open(j);
    return body => { for (const l of lines) l.end!.body = body(l.end!.uid) ?? null; for (const l of lines) if (!l.end!.body) this.unhook(l); for (const { j, end, rel } of jaws) { const b = body(end.uid), { at } = end; if (!b) continue; this.close(j, { ...end, body: b }); j.end!.at = j.to = at; j.rel = rel; } };
  }
  /** What to remember while the machine is put together again after something came off. */
  keep() { return { lines: this.lines.map(l => ({ ...l })), jaws: this.jaws.filter(j => j.end).map(j => ({ uid: j.part.uid, end: { ...j.end! }, rel: j.rel })) }; }
  again(was: ReturnType<Works['keep']>) {
    const m = this.sim.m!, own = (e: End | null): End | null => (!e || e.own < 0 ? e : m.bodyOf.has(e.uid) ? { ...e, own: m.bodyOf.get(e.uid)! } : null);
    for (const o of was.lines) { const l = this.lines.find(q => q.part.uid === o.part.uid); if (!l) continue; const end = l.rope ? l.end : o.rope ? null : own(o.end); if (end && end.own !== l.body) Object.assign(l, { end, out: o.out, now: o.now, pull: o.pull, wound: o.wound, worn: o.worn, sign: o.sign }); }
    for (const o of was.jaws) { const j = this.jaws.find(q => q.part.uid === o.uid), e = own(o.end); if (j && e && e.own !== j.body) { const { at } = e; this.close(j, e); e.at = j.to = at; j.rel = o.rel; } }
  }
  /** What the jaws hold comes along when the machine is put down somewhere else. Ropes are let go. */
  pack() { return this.jaws.flatMap(j => { const b = j.end?.body; if (!b) return []; return [{ uid: j.part.uid, end: { ...j.end! }, rel: j.rel }]; }); }
  unpack(list: ReturnType<Works['pack']>) {
    const { sim } = this, { R, world } = sim, moved = new Set<number>(), O = { x: 0, y: 0, z: 0 };
    for (const o of list) {
      const j = this.jaws.find(q => q.part.uid === o.uid), b = o.end.body; if (!j || !b?.isValid() || moved.has(b.handle)) continue; moved.add(b.handle); const q = qmul(quat(sim.bodies[j.body]), o.rel), p = sub(this.mouth(j), qrot(q, o.end.at));
      b.setTranslation(xyz(p), true); b.setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }, true); b.setLinvel(O, true); b.setAngvel(O, true); this.close(j, o.end); world.propagateModifiedBodyPositionsToColliders();
      for (let k = 0; k < 30; k++) { let deep = false; for (let i = 0; i < b.numColliders(); i++) { const c = b.collider(i); if (world.intersectionWithShape(c.translation(), c.rotation(), c.shape, R.QueryFilterFlags.EXCLUDE_DYNAMIC)) deep = true; } if (!deep) break; for (const x of [...sim.bodies, ...sim.grip.holds.map(h => h.body), b]) { const t = x.translation(); x.setTranslation({ x: t.x, y: t.y + 0.3, z: t.z }, true); } world.propagateModifiedBodyPositionsToColliders(); } // not into the ground
    }
  }
  /** Clicks a second from drums that turn now. */
  ticks() { let v = 0; for (const l of this.lines) if (l.kind !== 'rope' && Math.abs(l.pace) > 0.05) v = Math.max(v, Math.abs(l.pace)); return v * 5; }
}
const standName = (s: Stand) => (s.kind === 'tree' ? (s.strength === Infinity ? 'big tree' : s.size < 1 ? 'young tree' : 'tree') : s.kind === 'rock' ? (s.size > 1.6 ? 'boulder' : 'rock') : NAMES[s.kind]);
/** Of all the places where something lies on the ground, the few that say the most: always the one furthest from those chosen already, but rather one of a moment ago, so that nothing flickers. */
export function corners<T extends { p: V3 }>(list: T[], was: V3[], most = 8): T[] {
  if (!list.length) return []; const left = list.map(c => ({ c, k: was.some(w => len(sub(c.p, w)) < 0.12) ? 1.3 : 1 })), out: T[] = [], mid = mul(list.reduce((s, c) => add(s, c.p), [0, 0, 0] as V3), 1 / list.length);
  while (out.length < most && left.length) { let best = -1, far = 0.3; left.forEach(({ c, k }, i) => { const d = k * (out.length ? Math.min(...out.map(o => len(sub(o.p, c.p)))) : 1 + len(sub(c.p, mid))); if (d > far) { far = d; best = i; } }); if (best < 0) break; out.push(left.splice(best, 1)[0].c); } return out;
}
