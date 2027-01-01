import type { Part } from './build.ts';
import { cells, defOf } from './build.ts';
import type { Joint, Machine } from './drivetrain.ts';
import { Drive } from './drivetrain.ts';
import { STEPS } from './gunparts.ts';
import type { Gun } from './guns.ts';
import { gunsOf } from './guns.ts';
import { HELM_TORQUE, helmReach, isHelm } from './helm.ts';
import type { V3 } from './math.ts';
import { add, axisOf, cross, dot, len, norm, signOf, sub } from './math.ts';
import { HINGE_LIMIT, SERVO_ANGLES, SLIDE_LEAD, SLIDE_TRAVEL } from './parts.ts';
import { rated } from './power.ts';
import { Spd } from './solver.ts';
import { steeringSense } from './steering.ts';
import { PISTON, travelOf } from './workparts.ts';

/**
 * Which motors turn which gun? Nobody has to say so: every motor is nudged a little on paper, through whatever gears, rings, hinges and
 * links the player built around it, and what the gun does then is written down. This is done once for a machine, and again when something
 * comes off or a gear or clutch changes. What is then done with those motors is in aim.ts.
 */
export const isSight = (p: { id: string }) => p.id === 'sight';
/** One motor that turns a gun. Its own unit is a radian of its shaft, or a stud for a piston. */
export interface Mover {
  part: Part; kind: 'engine' | 'helm' | 'servo' | 'piston'; node: number; joint: Joint | null;
  /** its fastest, in its own unit, and how hard it pushes */ speed: number; force: number;
  /** what one unit turns, piece by piece from the frame out to the gun: seen from piece `a`, the next one turns by `w` */ turns: { a: number; w: V3 }[];
  /** joints that go only so far, and how much of that one unit uses up */ stops: { joint: Joint; rate: number; lo: number; hi: number }[];
  /** how heavy all it moves is, in its own unit, from the figures of the parts */ inertia: number;
  /** what it turns the gun on, for the panel */ on: Part;
}
/** A gun, or several side by side on one piece, and the motors that are its own. */
export interface Mount { /** the one it aims with */ gun: Gun; guns: Gun[]; /** the Gun sight that looks after it */ sight: Part | null; body: number; /** the piece everything is counted from */ root: number; movers: Mover[]; /** why some motor is left alone, or why there is none */ why: string | null }

/** How every piece moves when one place is nudged: speed of its origin and turning, six numbers each. */
interface Tap { joint: Joint | null; node: number; /** how much of it one radian of its shaft makes */ per: number; x: Float64Array }
interface Paper { root: number; taps: Tap[]; paths: ({ a: number; b: number }[] | null)[] }
const papers = new WeakMap<Machine, Paper>();
const unit = (i: number): V3 => { const v: V3 = [0, 0, 0]; v[i] = 1; return v; };
const spin = (x: Float64Array, b: number): V3 => [x[b * 6 + 3], x[b * 6 + 4], x[b * 6 + 5]];
const moves = (x: Float64Array, b: number, at: V3): V3 => add([x[b * 6], x[b * 6 + 1], x[b * 6 + 2]], cross(spin(x, b), at));
const edgesOf = (m: Machine) => [...m.joints, ...m.links].filter(e => e.a !== e.b);

/** From one piece out to all others: for each the piece it was reached from, or -1. */
function spread(m: Machine, from: number) {
  const by = m.bodies.map(() => -2), far = m.bodies.map(() => Infinity), edges = edgesOf(m); by[from] = -1; far[from] = 0; const todo = [from];
  for (const b of todo) for (const e of edges) { const o = e.a === b ? e.b : e.b === b ? e.a : -1; if (o >= 0 && by[o] === -2) { by[o] = b; far[o] = far[b] + 1; todo.push(o); } }
  return { by, far };
}
/** The piece that stands on the ground: nearest to all the wheels, or else the lowest and the heaviest. The driver may well sit up in the turret. */
function rootOf(m: Machine) {
  const wheels = m.parts.filter(p => defOf(p).wheel && !m.nodes[m.shaft(p.uid, 0)].loose).map(p => m.bodyOf.get(p.uid)!), mass = m.bodies.map(b => b.reduce((s, p) => s + defOf(p).mass * (defOf(p).stretch ? p.n : 1), 0)), low = m.bodies.map(b => Math.min(...b.flatMap(p => (defOf(p).layer === 'link' ? [] : cells(p).map(c => c[1]))))), own = spread(m, m.main).far; let root = m.main, best = Infinity;
  m.bodies.forEach((_, i) => { if (own[i] === Infinity) return; const { far } = spread(m, i), score = wheels.reduce((s, w) => s + Math.min(far[w], 9), 0) + Math.min(low[i], 40) * 0.01 - mass[i] * 1e-6; if (score < best) { best = score; root = i; } });
  return root;
}

/** Every place where a motor can take hold, and how the whole machine answers to it. */
function paperOf(m: Machine): Paper {
  const done = papers.get(m); if (done) return done; const root = rootOf(m), { by } = spread(m, root), size = 6 * m.bodies.length, D = new Drive(m); for (const k of D.clutches.keys()) D.clutches.set(k, true); D.rebuild();
  const engines = m.parts.filter(p => defOf(p).engine || isHelm(p)).map(p => m.shaft(p.uid, 0)), turned = m.nodes.map(() => false); for (const n of engines) D.effect(n).forEach((x, i) => { if (Math.abs(x) > 1e-12) turned[i] = true; });
  const rows: [number, number][][] = [], taps: (Tap & { row: number })[] = [], tap = (joint: Joint | null, node: number, per: number) => { taps.push({ joint, node, per, x: new Float64Array(size), row: rows.length - 1 }); };
  const point = (a: number, b: number, at: V3, d: V3, w = 1) => { const c = cross(at, d), r: [number, number][] = []; for (let i = 0; i < 3; i++) r.push([a * 6 + i, -d[i] * w], [a * 6 + 3 + i, -c[i] * w], [b * 6 + i, d[i] * w], [b * 6 + 3 + i, c[i] * w]); rows.push(r); };
  const twist = (a: number, b: number, d: V3, w = 1) => { const r: [number, number][] = []; for (let i = 0; i < 3; i++) r.push([a * 6 + 3 + i, -d[i] * w], [b * 6 + 3 + i, d[i] * w]); rows.push(r); };
  for (const j of m.joints) for (let i = 0; i < 3; i++) {
    const main = i === axisOf(j.about), slides = j.kind === 'slide', held = j.kind === 'servo' || j.part.id === 'piston' || j.node >= 0 && turned[j.node];
    // What no motor holds is given a trace of friction, so that nothing moves unless it has to.
    point(j.a, j.b, j.part.pos, unit(i), slides && main && !held ? 0.03 : 1); if (slides && main && held) tap(j, j.part.id === 'piston' ? -1 : j.node, j.part.id === 'piston' ? signOf(j.dir) : SLIDE_LEAD);
    twist(j.a, j.b, unit(i), !slides && main && !held ? 0.003 : 1); if (!slides && main && held) tap(j, j.kind === 'servo' ? -1 : j.node, 1);
  }
  for (const r of m.racks) if (turned[r.node]) { point(r.a, r.b, sub(r.at, [0, 0.5, 0]), r.dir); tap(null, r.node, r.c); }
  for (const l of m.links) { point(l.a, l.b, l.part.pos, norm(l.part.to!)); if (!l.pin) continue; point(l.a, l.b, add(l.part.pos, l.part.to!), l.pin); for (let i = 0; i < 3; i++) if (!l.pin[i]) twist(l.a, l.b, unit(i)); }
  for (const s of m.shocks) point(s.a, s.b, s.part.pos, s.part.to!, 0.01);
  const A = new Float64Array(size * size); for (const r of rows) for (const [i, x] of r) for (const [k, y] of r) A[i * size + k] += x * y;
  for (let i = 0; i < size; i++) A[i * size + i] += i >= root * 6 && i < root * 6 + 6 ? 1e6 : 1e-8;
  if (taps.length) { const solver = new Spd(A, size); for (const t of taps) { for (const [i, k] of rows[t.row]) t.x[i] += k; solver.solve(t.x); } }
  const paths = m.bodies.map((_, i) => { if (by[i] === -2) return null; const out: { a: number; b: number }[] = []; for (let b = i; by[b] >= 0; b = by[b]) out.unshift({ a: by[b], b }); return out; });
  const p = { root, taps, paths }; papers.set(m, p); return p;
}

const heft = (g: Gun) => STEPS.gun.indexOf(g.breech.id) * 100 + g.length;
/** The sight that looks after this gun: the nearest one on its own piece or on one that carries it. */
function sightOf(m: Machine, p: Paper, g: Gun, sights: Part[]): Part | null {
  const b = m.bodyOf.get(g.breech.uid)!, path = p.paths[b]; if (!path) return null; const way = [p.root, ...path.map(e => e.b)]; for (let i = way.length - 1; i >= 0; i--) { const s = sights.find(q => m.bodyOf.get(q.uid) === way[i]); if (s) return s; } return null;
}

/** All guns that are looked after, the biggest first, each with its motors. With `all` every gun is, also without a sight. */
export function mountsOf(m: Machine, D: Drive, guns = gunsOf(m), all = false): Mount[] {
  const sights = m.parts.filter(isSight); if (!guns.length || !all && !sights.length) return []; const p = paperOf(m), out: Mount[] = [];
  for (const g of [...guns].sort((a, b) => heft(b) - heft(a))) {
    const sight = sightOf(m, p, g, sights), body = m.bodyOf.get(g.breech.uid)!; if (!g.length || !p.paths[body] || !sight && !all) continue;
    const beside = out.find(o => o.body === body && dot(o.gun.dir, g.dir) > 0.5); if (beside) beside.guns.push(g); else out.push({ gun: g, guns: [g], sight, body, root: p.root, movers: [], why: null });
  }
  const makers = makersOf(m, D, p); for (const o of out) {
    let left: string | null = null; for (const k of makers) {
      const x = k.x, gun = x && spin(x, o.body); if (!x || !gun || len(gun) < 1e-4) continue; if (k.why) { left ??= k.why; continue; } if (k.taken) continue; k.taken = true;
      const path = p.paths[o.body]!, turns = path.map(e => ({ a: e.a, w: sub(spin(x, e.b), spin(x, e.a)) })).filter(t => len(t.w) > 1e-5); let inertia = k.shafts;
      m.bodies.forEach((parts, b) => { if (b === p.root) return; const w = spin(x, b); for (const q of parts) { const v = moves(x, b, q.pos), kg = defOf(q).mass * (defOf(q).stretch ? q.n : 1); inertia += kg * (dot(v, v) + 0.3 * dot(w, w)); } });
      const stops: Mover['stops'] = []; for (const j of m.joints) { const end = endsOf(m, j); if (!end) continue; const about = j.kind === 'slide' && j.part.id !== 'rail' && !defOf(j.part).glides ? j.dir : j.about, rate = j.kind === 'slide' ? dot(sub(moves(x, j.b, j.part.pos), moves(x, j.a, j.part.pos)), about) : dot(sub(spin(x, j.b), spin(x, j.a)), about); if (Math.abs(rate) > 1e-4) stops.push({ joint: j, rate, lo: end[0], hi: end[1] }); }
      const first = path.find(e => len(sub(spin(x, e.b), spin(x, e.a))) > 1e-5), on = m.joints.find(j => first && (j.a === first.a && j.b === first.b || j.a === first.b && j.b === first.a))?.part ?? k.part;
      o.movers.push({ part: k.part, kind: k.kind, node: k.node, joint: k.joint, speed: k.speed, force: k.force, turns, stops, inertia, on });
    }
    if (!o.movers.length) o.why = left ?? 'Nothing here turns this gun';
  }
  return out;
}
/** How far a joint goes each way, for those that do not turn for ever. */
function endsOf(m: Machine, j: Joint): [number, number] | null {
  if (j.kind === 'hinge') return [-HINGE_LIMIT, HINGE_LIMIT]; if (j.kind === 'servo') { const a = (SERVO_ANGLES[j.part.tune ?? 0] * Math.PI) / 180; return [-a, a]; } if (j.kind !== 'slide') return null;
  return j.part.id === 'piston' ? [0, travelOf(j.part)] : defOf(j.part).glides ? m.travel.get(j.part.uid) ?? [-1, 1] : j.part.id === 'rail' ? null : [0, SLIDE_TRAVEL];
}

interface Maker { part: Part; kind: Mover['kind']; node: number; joint: Joint | null; speed: number; force: number; x: Float64Array | null; shafts: number; why: string | null; taken?: boolean }
/** Every motor, what one unit of it does to all pieces, and whether it has other work as well. */
function makersOf(m: Machine, D: Drive, p: Paper): Maker[] {
  const servos = m.joints.some(j => j.kind === 'servo') || m.parts.some(isHelm), sense = servos ? steeringSense(m, [1, 0, 0]) : null, wheels = m.parts.filter(q => (defOf(q).wheel || defOf(q).prop || q.id === 'drum') && !m.nodes[m.shaft(q.uid, 0)].loose).map(q => m.shaft(q.uid, 0)), out: Maker[] = [], busy = 'The motor that turns this gun does other work too, so the sight leaves it alone';
  for (const q of m.parts) {
    const engine = defOf(q).engine; if (engine || isHelm(q)) {
      const node = m.shaft(q.uid, 0), e = D.effect(node), own = e[node]; if (Math.abs(own) < 1e-12) continue; const by = (n: number) => e[n] / own, x = new Float64Array(6 * m.bodies.length), r = engine ? rated({ part: q, road: q.tune !== 1 }) : { speed: 5, torque: HELM_TORQUE }; let any = false, other = wheels.some(n => Math.abs(by(n)) > 1e-9) || !!sense?.get(q.uid)?.wheels.size;
      for (const t of p.taps) if (t.node >= 0 && Math.abs(by(t.node)) > 1e-9) { any = true; const k = by(t.node) * t.per; for (let i = 0; i < x.length; i++) x[i] += t.x[i] * k; }
      if (!any) continue; for (const t of p.taps) if (t.node >= 0 && t.joint && Math.abs(by(t.node)) > 1e-9 && !carriesGun(m, t.x)) other = true;
      out.push({ part: q, kind: engine ? 'engine' : 'helm', node, joint: null, speed: r.speed, force: r.torque, x, shafts: m.nodes.reduce((s, n, i) => s + n.inertia * by(i) ** 2, 0), why: other ? busy : engine && !engine.reversible ? 'This engine only turns one way. An electric motor can aim' : null });
    } else if (defOf(q).joint === 'servo' || q.id === 'piston') {
      const t = p.taps.find(k => k.joint?.part === q); if (!t) continue; const piston = q.id === 'piston', x = piston ? t.x.map(v => v * t.per) : t.x;
      out.push({ part: q, kind: piston ? 'piston' : 'servo', node: -1, joint: t.joint, speed: piston ? PISTON.pace : 2.6, force: piston ? PISTON.push : 1500, x, shafts: 0, why: sense?.get(q.uid)?.wheels.size ? busy : null });
    }
  }
  return out;
}
const guns = new WeakMap<Machine, number[]>();
/** Does this nudge turn any gun at all? If not, it is other work. */
function carriesGun(m: Machine, x: Float64Array) { let l = guns.get(m); if (!l) guns.set(m, l = [...new Set(gunsOf(m).map(g => m.bodyOf.get(g.breech.uid)!))]); return l.some(b => len(spin(x, b)) > 1e-3); }

/** What the bench says about a sight that has nothing to do. */
export function sightNotes(m: Machine): Machine['notes'] {
  const sights = m.parts.filter(isSight); if (!sights.length) return []; const p = paperOf(m), used = new Set(gunsOf(m).filter(g => g.length).map(g => sightOf(m, p, g, sights)));
  if (used.size && [...used].some(Boolean)) return []; /* a second one, as from the mirror, does no harm */ return sights.filter(s => !used.has(s)).map(s => ({ uid: s.uid, text: 'It has no gun to aim. Put it on the piece that holds the gun, or on the turret under it' }));
}
