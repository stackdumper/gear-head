import type { Part } from './build.ts';
import { Build, cells, defOf, dirOf, spec } from './build.ts';
import type { Machine } from './drivetrain.ts';
import { Drive } from './drivetrain.ts';
import { driving, oneWays, runsFree } from './freewheel.ts';
import type { V3 } from './math.ts';
import { ROTS, add, apply, axisOf, clamp, dot, eq, mul, qrot } from './math.ts';
import { rated } from './power.ts';
import { pulls } from './battery.ts';
import type { Engine, Input, Sim } from './sim.ts';
import { GRIP } from './tyre.ts';

/**
 * Gearboxes. What a box is stands in parts.ts, and that it is one exact equation between its two ends in drivetrain.ts. Here is
 * who shifts it and when: Q and E move all boxes for the driver together, each as far as it goes; the automatic chooses for
 * itself; and a low range box has a key of its own.
 */
export const boxOf = (p: { id: string }) => defOf(p).box;
export const LOW = 1, NORMAL = 2;
/** The gear a box is in when the machine sets off. */
export const startsIn = (p: Part) => (boxOf(p)!.by === 'low' ? (p.tune === 0 ? LOW : NORMAL) : 1);

/** Every shaft that turns with this one, without passing through a gearbox, or only not through this one. */
function along(m: Machine, from: number, not?: number): Set<number> {
  const out = new Set([from]), queue = [from];
  for (let n = queue.pop(); n !== undefined; n = queue.pop()) for (const c of m.constraints)
    if (!(c.gearbox && (not === undefined || c.gearbox.part === not)) && c.terms.some(t => t[0] === n)) for (const [k] of c.terms) if (!out.has(k)) { out.add(k); queue.push(k); }
  return out;
}
/** Boxes with a reverse that get their drive from another one with a reverse. If both turned it round, the machine would go forwards. */
function second(m: Machine): Set<number> {
  const all = m.parts.filter(p => boxOf(p)?.back), out = new Set<number>(); if (all.length < 2) return out;
  for (const a of all) { const s = along(m, m.shaft(a.uid, 1)); for (const b of all) if (b !== a && !out.has(a.uid) && s.has(m.shaft(b.uid, 0))) out.add(b.uid); }
  return out;
}
/** What the bench has to say about them. */
export function boxNotes(m: Machine): Machine['notes'] {
  const boxes = m.parts.filter(boxOf), out: Machine['notes'] = []; if (!boxes.length) return out;
  const nodes = (f: (p: Part) => unknown) => new Set(m.parts.filter(p => defOf(p).shafts.length && f(p)).map(p => m.shaft(p.uid, 0))), engines = nodes(p => defOf(p).engine), work = nodes(p => defOf(p).wheel || defOf(p).prop), any = (s: Set<number>, t: Set<number>) => [...t].some(n => s.has(n));
  for (const p of boxes) { const near = along(m, m.shaft(p.uid, 0), p.uid), far = along(m, m.shaft(p.uid, 1), p.uid); if (any(far, engines) && !any(near, engines) && any(near, work)) out.push({ uid: p.uid, text: 'It is the wrong way round: the engine is at the end the arrow points to, so low gears are fast and high ones slow. Turn it round' }); }
  // Two of the first kind do as they always did. With any other kind among them, only the first one turns back.
  if (boxes.every(p => p.id === 'gearbox')) for (const u of second(m)) out.push({ uid: u, text: 'Two of these in a row both turn round in R, so together they drive forwards. Swap one of them for another gearbox' });
  return out;
}

// ---- driving ----------------------------------------------------------------------------------------------
/** What the driver is shown: the gears there are, which one is in, and in words. */
export interface Shown { names: string[]; on: number; says: string; /** null without a low range box */ low: boolean | null; self: boolean }
/** Seconds that a gear chosen on an automatic stays in, and how fast it may roll when it changes between forwards and back. */
const MINE = 6, STOPPED = 1.5;
/** Never into a gear that would turn an engine faster than this many times its top speed. */
const OVER = 1.2;

export class Shifter {
  /** Why it would not shift, for the driver. */ why = '';
  /** The gear of the automatics; 0 is reverse. */ self = 1;
  /** Seconds left in which the driver's own choice counts. */ mine = 0;
  private since = 9; private rose = 99; private wait = 0; private pause = 6; /** Speed a moment ago, and how fast that is growing. */ private was = 0; private gain = 9;
  private hands: Part[] = []; private autos: Part[] = []; private lows: Part[] = []; private after = new Set<number>(); private plain = true;
  private sim: Sim; private ends: { node: number; r: number }[] = []; private known = new Map<string, { k: number; way: number }[]>(); private flips: boolean[] = []; private turnsBack = false; private engines: Engine[] = [];
  constructor(sim: Sim) { this.sim = sim; }

  /** A new machine, or what is left of one. */
  fit(m: Machine) {
    const of = (by: string) => m.parts.filter(p => boxOf(p)?.by === by); this.hands = of('hand'); this.autos = of('self'); this.lows = of('low');
    this.plain = m.parts.every(p => !boxOf(p) || p.id === 'gearbox'); this.after = this.plain ? new Set() : second(m); this.self = 1; this.mine = 0; this.since = 9; this.rose = 99; this.wait = 0; this.pause = 6; this.was = 0; this.gain = 9; this.known.clear(); this.why = ''; this.ways = new Set(oneWays(m).map(f => f.part.uid)); this.free = { key: '-', is: [] };
  }
  /** Once the engines and wheels are known. */
  ready() {
    const { sim } = this, m = sim.m!, D = sim.drive!; this.known.clear(); if (this.plain && !this.autos.length) return; this.engines = sim.engines;
    const gets = m.nodes.map(() => false); for (const e of sim.engines) driving(m, D, e.node).effect(e.node).forEach((x, i) => { if (Math.abs(x) > 1e-9) gets[i] = true; });
    this.ends = sim.wheels.filter(w => gets[w.node]).map(w => ({ node: w.node, r: w.r })); if (!this.ends.length) this.ends = m.parts.filter(p => defOf(p).prop && gets[m.shaft(p.uid, 0)]).map(p => ({ node: m.shaft(p.uid, 0), r: 1 }));
    if (!this.ends.length) this.ends = [...this.hands, ...this.autos, ...this.lows].map(p => ({ node: m.shaft(p.uid, 1), r: 1 }));
    const f = this.autos.length ? this.per(1) : [], b = this.autos.length ? this.per(0) : []; this.flips = f.map((x, i) => x.way * b[i].way < 0);
    this.turnsBack = !this.hands.some(p => boxOf(p)!.back) && sim.engines.some((e, i) => this.flips[i] && e.part.channel === 'drive' && !defOf(e.part).engine!.reversible);
  }
  get any() { return this.hands.length + this.autos.length > 0; }
  /** The automatic is in reverse, so S drives and W brakes. */
  get back() { return this.autos.length > 0 && this.turnsBack && this.self === 0; }
  /** Does this engine push the other way round while the automatic is in reverse? */
  turned(i: number) { return this.back && !!this.flips[i]; }

  /** How fast each engine turns for every stud a second the machine goes, with the automatics in this gear, or with the boxes set as given; and which way. */
  private per(gear: number | null, change?: Map<number, number>) {
    const D = this.sim.drive!, gears = new Map([...D.gears, ...(gear === null ? [] : this.autos.map((p): [number, number] => [p.uid, this.step(p, gear)])), ...(change ?? [])]), key = `${[...gears.values()]}|${this.clutched(D)}`; let out = this.known.get(key); if (out) return out;
    const T = D.copy(); T.loosen(); for (const [k, v] of gears) T.gears.set(k, v); T.rebuild();
    out = this.sim.engines.map(e => { const r = driving(D.m, T, e.node).effect(e.node); let far = 0, way = 0, n = 0; for (const w of this.ends) { const x = r[w.node] * w.r; if (Math.abs(x) > 1e-9) { far += Math.abs(x); way += Math.sign(x) * Math.sign(r[e.node]); n++; } } return n ? { k: Math.abs(r[e.node]) * n / far, way: Math.sign(way) } : { k: 0, way: 0 }; });
    if (this.known.size > 60) this.known.clear(); this.known.set(key, out); return out;
  }
  private step(p: Part, gear: number) { return gear < 1 && this.after.has(p.uid) ? 1 : gear; }
  /** How fast it goes over the ground, or how fast the ends turn when it has no wheels; null while all driven wheels are in the air. */
  private road(): number | null {
    const { sim } = this, on = sim.wheels.filter(w => this.ends.some(e => e.node === w.node)); if (!on.length) { const w = sim.drive!.speeds(); return this.ends.reduce((s, e) => s + Math.abs(w[e.node]), 0) / (this.ends.length || 1); }
    if (!on.some(w => w.grounded)) return null; const b = sim.bodies[sim.m!.main], v = b.linvel(); return dot([v.x, v.y, v.z], qrot(sim.pose(sim.m!.main).q, sim.forward()));
  }
  /** Which clutches are joined; whether a freewheel happens to drive makes no difference. */
  private clutched(D: Drive) { return [...D.clutches].map(([u, on]) => (this.ways.has(u) ? D.solid.has(u) : on)); }
  private ways = new Set<number>(); private free: { key: string; is: boolean[] } = { key: '', is: [] };
  /** The most any engine would turn, as a part of its top speed. `safe`: leave out those that the wheels cannot turn, because a freewheel lets them run ahead. */
  private revs(k: { k: number }[], v: number, safe = false) { const D = this.sim.drive!; if (safe && this.ways.size) { const key = String(this.clutched(D)); if (this.free.key !== key) this.free = { key, is: this.engines.map(e => runsFree(D.m, D, e.node, this.ends.map(w => w.node))) }; } return Math.max(0, ...this.engines.map((e, i) => (safe && this.free.is[i] ? 0 : k[i].k * Math.abs(v) / rated(e).speed))); }
  private set(list: Part[], gear: number) { const D = this.sim.drive!; for (const p of list) D.gears.set(p.uid, this.step(p, gear)); D.loosen(); D.rebuild(); }

  /** Q and E. */
  shift(d: number): boolean {
    this.why = ''; const { sim, hands, autos } = this; if (!d || !sim.drive || !this.any) return false;
    if (hands.length) {
      const g = clamp(sim.gear + d, hands.some(p => boxOf(p)!.back) ? 0 : 1, Math.max(...hands.map(p => boxOf(p)!.gears.length))); if (g === sim.gear) return false;
      if (!this.plain) {
        const v = this.road() ?? 0; if ((g === 0 || sim.gear === 0) && Math.abs(v) > 3) { this.why = 'Come to a stop first'; return false; }
        if (g < sim.gear && g && this.revs(this.per(null, new Map(hands.map(p => [p.uid, this.step(p, g)]))), v, true) > OVER) { this.why = `Too fast for gear ${g}. Slow down first`; return false; }
      }
      sim.gear = g; this.set(hands, g); return true;
    }
    if (this.back) return false; const g = clamp(this.self + d, 1, this.top(autos)); this.mine = MINE; if (g === this.self) return false;
    if (g < this.self && this.revs(this.per(g), this.road() ?? 0, true) > OVER) { this.why = `Too fast for gear ${g}. Slow down first`; return false; }
    this.go(g); return true;
  }
  private top(l: Part[]) { return Math.max(...l.map(p => boxOf(p)!.gears.length)); }
  private go(g: number) { this.rose = g > this.self ? 0 : this.rose; this.self = g; this.since = 0; this.set(this.autos, g); }
  /** Low or normal, for every low range box on this key: together, as locks do. Gives back those it changed. */
  range(channel: Part['channel']): Part[] {
    this.why = ''; const list = this.lows.filter(p => p.channel === channel), D = this.sim.drive; if (!list.length || !D) return [];
    const to = list.some(p => D.gears.get(p.uid) !== LOW) ? LOW : NORMAL;
    if (to === LOW && this.revs(this.per(null, new Map(list.map(p => [p.uid, LOW]))), this.road() ?? 0, true) > OVER) { this.why = 'Too fast for Low. Slow down first'; return []; }
    this.set(list, to); return list;
  }

  /** Every step: does the automatic want another gear? */
  think(input: Input, dt: number) {
    if (!this.autos.length || !this.engines.length) return; this.since += dt; this.rose += dt; this.wait = Math.max(0, this.wait - dt); this.mine = Math.max(0, this.mine - dt);
    const now = this.road(); if (now === null) return; const v = Math.abs(now), max = this.top(this.autos), cur = this.self; this.gain += ((v - this.was) / dt - this.gain) * Math.min(1, dt * 2.5); this.was = v;
    if (this.turnsBack) { if (cur && input.drive < 0 && now < STOPPED) { this.mine = 0; this.go(0); return; } if (!cur && input.drive > 0 && now > -STOPPED) { this.go(1); return; } }
    if (!cur || this.since < 0.3) return; if (this.mine && v > 1) return; this.mine = 0;
    const all = Array.from({ length: max }, (_, i) => this.per(i + 1)), revs = all.map(k => this.revs(k, v)), ask = input.drive < 0 && this.turnsBack || input.brake ? 0 : Math.max(0, ...this.engines.map(e => (e.part.channel === 'drive' ? Math.abs(input.drive) : e.ask)));
    if (ask < 0.05) { // rolling or braking: stay, but be ready to pull again, and spare the engine downhill
      if (revs[cur - 1] > 1.02 && cur < max) this.go(cur + 1); else if (cur > 1 && revs[cur - 1] < 0.32 && revs[cur - 2] < 0.62) this.go(cur - 1); return;
    }
    // What each gear would push with at this speed. More than the tyres can hold is of no use, so then a higher gear does as well.
    const push = all.map(k => { const gives = pulls(this.sim.m!, this.engines, k.map(x => x.k * v)); return this.engines.reduce((s, e, i) => s + (e.ask > 0.05 || e.part.channel === 'drive' ? gives[i] * k[i].k : 0), 0); }), tyres = this.sim.wheels.reduce((s, w) => s + (w.grounded && this.ends.some(e => e.node === w.node) ? w.press : 0), 0) * GRIP * 1.1 || Infinity;
    const best = Math.max(...push), need = Math.min(best, tyres) * Math.max(0.3, ask), good = (at: number) => push.reduce((g, p, i) => (p >= need * at ? i + 1 : g), 0); if (best < 1e-6) { if (cur < max) this.go(cur + 1); return; }
    if (push[cur - 1] < need * 0.9) {
      const g = good(0.97) || cur; if (g < cur) { if (this.rose < 5) { this.wait = this.pause; this.pause = Math.min(48, this.pause * 2); } else if (this.rose > 30) this.pause = 6; this.go(g); return; } // it had only just shifted up: a hill it cannot climb in that gear, so do not try again at once
      if (g > cur && (!this.wait || push[g - 1] > push[cur - 1] * 1.25)) this.go(g); return;
    }
    // Once it goes no faster, as uphill, a higher gear must really pull harder: a little less and it would slow down and have to come back.
    const g = good(0.98); if (g > cur && !this.wait && this.since > 0.5 && (this.gain > 0.4 || push[g - 1] > push[cur - 1] * 1.02)) this.go(g);
  }

  /** For the readouts, the hints and the row of gears. */
  shown(): Shown | null {
    const { sim, hands, autos, lows } = this; if (!sim.drive || !hands.length && !autos.length && !lows.length) return null;
    const list = hands.length ? hands : autos, max = list.length ? this.top(list) : 0, back = hands.length ? hands.some(p => boxOf(p)!.back) : this.turnsBack, names = [...(back ? ['R'] : []), ...Array.from({ length: max }, (_, i) => String(i + 1))], g = hands.length ? sim.gear : this.self;
    const word = (n: number, l: Part[]) => (n ? `${n} of ${this.top(l)}` : 'Reverse'), low = lows.length ? lows.some(p => sim.drive!.gears.get(p.uid) === LOW) : null;
    const says = [...(hands.length ? [word(g, hands)] : []), ...(autos.length ? [this.mine && !hands.length ? `${word(this.self, autos)}, your choice` : `${hands.length ? 'automatic' : 'Auto,'} ${word(this.self, autos)}`] : []), ...(low === null ? [] : low ? ['Low'] : max ? [] : ['Normal'])].join(', ');
    return { names, on: g - (back ? 0 : 1), says, low, self: !hands.length && autos.length > 0 };
  }
  /** What stays the same when something breaks. */
  keep() { const { self, mine, since, rose, wait, pause } = this; return { self, mine, since, rose, wait, pause }; }
}

// ---- one in the place of another ------------------------------------------------------------------------------
const long = (id: string) => 1 + Math.max(...defOf({ id }).cells.map(c => c[0]));
/**
 * All parts as they would be with a gearbox of another kind in the place of this one, or why that does not go. One end stays where
 * it is. A shorter box gets a piece of axle to where the old one reached, and a longer one takes such a piece away again. One that
 * is bigger round about may lie any way round its shaft, upright if it can.
 */
export function rebox(parts: Part[], uid: number, id: string, fresh: () => number): Part[] | string {
  const old = parts.find(p => p.uid === uid)!, d = dirOf(old), more = long(id) - long(old.id), rolls = [old.rot, ...ROTS.map((_, i) => i).filter(i => i !== old.rot && eq(ROTS[i][0], d)).sort((a, b) => ROTS[b][1][1] - ROTS[a][1][1])]; let why = '';
  for (const far of more ? [true, false] : [true]) { // which end moves
    const way = far ? d : mul(d, -1), next = add(old.pos, far ? mul(d, long(old.id)) : way), gap = { ...spec('axle', far ? add(old.pos, mul(d, long(id))) : old.pos, old.rot, { n: Math.max(1, -more) }), uid: fresh() };
    const axle = more ? parts.find(p => p.id === 'axle' && axisOf(dirOf(p)) === axisOf(d) && [0, p.n - 1].some(k => eq(add(p.pos, mul(dirOf(p), k)), next))) : undefined, n = axle ? axle.n - more : 0, grown = !!axle && n <= 15;
    const swap: Part[] = grown ? (n > 0 ? [{ ...axle, n, pos: dot(dirOf(axle), way) > 0 ? add(axle.pos, mul(way, more)) : axle.pos }] : []) : [], extra = more < 0 && !grown && facing(parts, next, way) ? [gap] : [];
    const stay = parts.filter(p => p !== old && !(grown && p === axle));
    for (const rot of rolls) {
      const now: Part = { ...spec(id, far ? old.pos : add(old.pos, mul(d, -more)), rot, { color: old.color }), uid }, no = Build.of(stay).trial([now, ...swap, ...extra]); if (no) { why ||= no; continue; }
      return [...parts.flatMap(p => (p === old ? [now] : grown && p === axle ? swap : [p])), ...extra];
    }
  }
  return why;
}
/** Is there a shaft here to join, coming from this way? */
const facing = (parts: Part[], at: V3, way: V3) => parts.some(p => p.id === 'axle' ? axisOf(dirOf(p)) === axisOf(way) && cells(p).some(c => eq(c, at)) : defOf(p).shafts.some(s => eq(add(p.pos, apply(ROTS[p.rot], s.cell)), at) && s.ports.some(v => eq(apply(ROTS[p.rot], v), mul(way, -1)))));
