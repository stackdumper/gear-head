import type { Part } from './build.ts';
import { defOf } from './build.ts';
import type { Machine } from './drivetrain.ts';
import { clamp, smooth } from './math.ts';
import { rated } from './power.ts';
import type { RackState } from './racks.ts';
import { shockTravel } from './shock.ts';
import type { Input, Sim } from './sim.ts';
import { GRAVITY } from './sim.ts';
import type { Bond, Strain } from './strain.ts';
import type { Ground, GroundName } from './undertyre.ts';
import { GROUNDS, groundUnder } from './undertyre.ts';

/**
 * Decides what there is to hear of a machine on the move. It only looks: nothing in the simulation is ever changed from here. No sound is made here
 * either, so all of it is tested without one; roadsound.ts and audio.ts turn it into noise.
 */
export interface Heard {
  /** studs a second */ speed: number; /** 0 when still, 1 in a storm of its own making */ wind: number;
  /** all tyres together: how much rolls, and what it rolls on, mixed */ roll: number; ground: Ground; on: GroundName;
  /** how hard tyres slide, from 0 to 1, how fast, and whether they roll at the same time */ skid: number; slide: number;
  brake: number; /** the pair of teeth that works hardest: the pace at which they meet, and how loud */ whine: number; whineAt: number;
  chain: number; chainAt: number; /** a freewheel that runs free: ticks a second */ tick: number; tickAt: number; propeller: number; propellerAt: number; /** in the water, and churning it */ water: number;
}
export type News = { kind: 'thud' | 'clunk' | 'piece' | 'splash' | 'lock' | 'open' | 'range' | 'gear' | 'grind'; force: number; x: number; z: number };
/** As with engines: shafts turn slowly here, and are heard at the pace of real ones. */
export const LIVELY = 5.5;
/** Tyres always creep a little. From this much on, in studs a second, they slide, and from the second they do nothing else. */
export const SLIDES = [2.6, 10] as const;
export const skidOf = (slip: number) => smooth(SLIDES[0], SLIDES[1], slip);
/** Air pushes with the square of the speed, and is heard a little less than that. */
export const windOf = (v: number) => clamp(Math.max(0, v - 4) / 66, 0, 1.15) ** 1.7;

interface Mesh { row: number; node: number; teeth: number; box?: number; rack?: RackState }
const still = (): Ground => ({ hum: 0, humTo: 250, hiss: 0, hissAt: 1500, grit: 0, squeal: 0, scrape: 0, scrapeAt: 1200 });
const STONES = Object.keys(still()) as (keyof Ground)[], calm = (): Heard => ({ speed: 0, wind: 0, roll: 0, ground: still(), on: 'deck', skid: 0, slide: 0, brake: 0, whine: 0, whineAt: 200, chain: 0, chainAt: 1, tick: 0, tickAt: 1, propeller: 0, propellerAt: 1, water: 0 });
export class Hearing {
  readonly now = calm(); /** what happened since the last look */ news: News[] = [];
  private m: Machine | null = null; private first: unknown = null; private meshes: Mesh[] = []; private chains: Mesh[] = []; private fans: { node: number; r: number }[] = []; private locks: Part[] = []; private boxes: Part[] = []; private power = 1; private mine: boolean[] = [];
  private state = new Map<number, number>(); private under = new Map<number, GroundName>(); private press = new Map<number, number>(); private deep = new Map<number, boolean>(); private fell: ([number, number, number] | null)[] = [];
  private turn = 0; private wait = 0; private rest = 0; private wet = 0; private told = 0; private dry = 0; private hold = 0; private pick: Mesh | null = null; private rows: unknown = null; private at = new Map<number, number>();
  /** Forget everything, as when a machine is set down somewhere else. */
  reset() { this.m = null; this.first = null; }
  private fit(sim: Sim) {
    const m = this.m = sim.m!; this.first = sim.bodies[0]; for (const l of [this.under, this.press, this.deep]) l.clear(); this.fell = []; this.pick = null; this.rows = null; this.wet = this.told = sim.wade.wet; this.dry = 0.3; this.wait = 0.5; this.mine = sim.whole(m);
    const old = this.state; this.state = new Map(); const teeth = (p: Part) => defOf(p).gear?.teeth ?? defOf(p).sprocket?.teeth ?? 16; this.meshes = []; this.chains = [];
    m.constraints.forEach((c, row) => { if (c.gearbox) this.meshes.push({ row, node: m.shaft(c.gearbox.part, 0), teeth: 21, box: c.gearbox.part }); else if (c.mates && c.clutch === undefined) { const p = m.parts.find(q => q.uid === c.mates![0]); if (p) (c.chain ? this.chains : this.meshes).push({ row, node: c.terms[0][0], teeth: Math.max(6, teeth(p)) }); } });
    for (const p of m.parts) if (/^(diff|lockdiff|corner|tee|heavytee)$/.test(p.id)) { const row = m.constraints.findIndex(c => c.terms.some(t => t[0] === m.shaft(p.uid, 0)) && c.terms.some(t => t[0] === m.shaft(p.uid, 1))); if (row >= 0) this.meshes.push({ row, node: m.shaft(p.uid, 0), teeth: 14 }); }
    for (const r of sim.racks.list) this.meshes.push({ row: -1, node: r.k.node, teeth: teeth(r.k.gear), rack: r });
    this.fans = m.parts.filter(p => defOf(p).prop && !m.nodes[m.shaft(p.uid, 0)].loose).map(p => ({ node: m.shaft(p.uid, 0), r: defOf(p).prop!.r }));
    this.locks = m.parts.filter(p => defOf(p).clutch); this.boxes = m.parts.filter(p => defOf(p).box); this.power = Math.max(1, sim.engines.reduce((s, e) => { const p = rated(e); return s + p.torque * p.speed * 0.6; }, 0));
    for (const p of [...this.locks, ...this.boxes]) this.state.set(p.uid, old.get(p.uid) ?? this.stateOf(sim, p));
  }
  private stateOf(sim: Sim, p: Part) { return defOf(p).box ? sim.drive!.gears.get(p.uid) ?? 1 : sim.closing.has(p.uid) ? 1 : sim.locks(p) ? 2 : 0; }
  private tell(kind: News['kind'], force: number, x: number, z: number) { if (this.news.length < 8) this.news.push({ kind, force, x, z }); }

  /** Look at the machine once a frame. */
  look(dt: number, sim: Sim, input: Input, strain: Strain | null): Heard {
    const { now } = this; this.news.length = 0; if (!sim.m || !sim.drive) return now; if (sim.m !== this.m || sim.bodies[0] !== this.first) this.fit(sim); this.wait = Math.max(0, this.wait - dt); this.rest = Math.max(0, this.rest - dt);
    const m = this.m!, spin = sim.drive.speeds(), b = sim.bodies[m.main], v = b.linvel(), p = b.translation(), ease = (k: number) => 1 - Math.exp(-dt * k); now.speed = Math.hypot(v.x, v.y, v.z); now.wind = windOf(now.speed);
    this.tyres(dt, sim, spin, input, ease);
    // ---- teeth, chains, freewheels, propellers -------------------------------------------------------------
    const flow = strain?.flow, busy = Math.min(1, sim.engines.reduce((s, e) => s + Math.abs(e.give * e.speed), 0) / this.power); if (flow && flow.rows !== this.rows) { this.rows = flow.rows; this.at.clear(); flow.rows.forEach((r, i) => this.at.set(r.i, i)); }
    const works = (g: Mesh) => { const w = Math.abs(spin[g.node]); if (g.rack) return Math.min(1.2, Math.abs(g.rack.force * g.rack.k.c * w) / this.power); const r = this.at.get(g.row), t = flow && r !== undefined ? flow.through[r] : undefined; return t ? Math.min(1.2, Math.abs(t[0] * w) / this.power) : flow ? 0 : busy; };
    // In reverse and in low range the teeth are cut straight, and everybody knows that whine.
    const harsh = (g: Mesh) => { if (g.box === undefined) return 1; const box = defOf(part(m, g.box)!).box!, i = sim.drive!.gears.get(g.box) ?? 1; return i === 0 ? 2.6 : box.by === 'low' && i === 1 ? 2.2 : 1.1; };
    let best: Mesh | null = null, most = 0; for (const g of this.meshes) { const k = works(g) * harsh(g); if (k > most) { most = k; best = g; } } const held = this.pick ? works(this.pick) * harsh(this.pick) : 0; this.hold = best !== this.pick && most > held * 1.3 ? this.hold + dt : 0; if (!this.pick || this.hold > 0.25 || held < most * 0.2) this.pick = best;
    const g = this.pick, w = g ? Math.abs(spin[g.node]) : 0; now.whineAt = g ? clamp((g.teeth * w * LIVELY) / (2 * Math.PI), 40, 2600) : 200; now.whine += ((g ? clamp(works(g) * harsh(g), 0, 2) ** 0.55 * smooth(50, 190, now.whineAt) * (1 - 0.45 * smooth(1100, 2400, now.whineAt)) : 0) - now.whine) * ease(12);
    let c = 0, pace = 1; for (const l of this.chains) { const n = (l.teeth * Math.abs(spin[l.node])) / (2 * Math.PI), k = smooth(0.5, 40, n) * (0.35 + 0.65 * Math.sqrt(Math.min(1, works(l)))); if (k > c) { c = k; pace = n; } } now.chain = c; now.chainAt = pace;
    let ticks = 0, n = 0; for (const f of sim.ways?.list ?? []) if (sim.ways!.does(f.part.uid) === 'free') { ticks = Math.max(ticks, (Math.abs(spin[f.out] - spin[f.into]) * 12) / (2 * Math.PI)); n = 1; } { const w = sim.works.ticks(); if (w > ticks) { ticks = w; n = 1; } } now.tick = n && ticks > 0.7 ? 1 : 0; if (n) now.tickAt = ticks;
    let blow = 0, blades = 0, all = 0; for (const f of this.fans) { const u = Math.abs(spin[f.node]), k = Math.min(1.6, (u * f.r) / 160); blow += k * k; blades += k * u; all += k; } now.propeller = Math.min(1.4, Math.sqrt(blow)); if (all) now.propellerAt = ((blades / all) * 3 * 2.6) / (2 * Math.PI);
    // ---- what clicks into place ------------------------------------------------------------------------------
    for (const q of this.locks) { const was = this.state.get(q.uid)!, is = this.stateOf(sim, q); if (is === was) continue; this.state.set(q.uid, is); if (is === 2) this.tell('lock', 1, p.x, p.z); else if (!is) this.tell('open', 1, p.x, p.z); }
    if (sim.closing.size && !this.rest) { this.rest = 0.11; this.tell('grind', 0.5, p.x, p.z); }
    let range = false, gear = false; for (const q of this.boxes) { const is = this.stateOf(sim, q); if (is === this.state.get(q.uid)) continue; this.state.set(q.uid, is); if (defOf(q).box!.by === 'low') range = true; else gear = true; } if (range) this.tell('range', 1, p.x, p.z); if (gear) this.tell('gear', 1, p.x, p.z);
    // ---- pieces that came off, and water ---------------------------------------------------------------------
    sim.bodies.forEach((q, i) => {
      if (this.mine[i]) return; const u = q.linvel(), a = this.fell[i]; if (a) { const jolt = Math.hypot(u.x - a[0], u.y - a[1], u.z - a[2]) - GRAVITY * dt; if (jolt > 1.6 && !this.wait) { const t = q.translation(); this.tell('piece', jolt * Math.min(1.6, q.mass() ** 0.3), t.x, t.z); } a[0] = u.x; a[1] = u.y; a[2] = u.z; } else this.fell[i] = [u.x, u.y, u.z];
    });
    const pond = sim.wheels.length ? sim.wheels.filter(q => this.under.get(q.part.uid) === 'water').length / sim.wheels.length : 0, wet = Math.max(sim.wade.wet, pond * 0.5); this.dry = Math.max(0, this.dry - dt); this.told = Math.min(this.told, wet);
    // One splash for going in, and another only when it goes in deeper after that.
    if (wet - this.told > 0.08 && !this.dry && now.speed > 2.5) { this.tell('splash', clamp(0.45 + (wet - this.told) * 1.5, 0.45, 1) * clamp(now.speed / 20, 0.15, 1), p.x, p.z); this.told = wet; this.dry = 0.45; }
    this.wet += (wet - this.wet) * ease(wet > this.wet ? 5 : 1.5); now.water += (clamp(wet * 2.2, 0, 1) * smooth(0.5, 16, now.speed) - now.water) * ease(6); return now;
  }
  private tyres(dt: number, sim: Sim, spin: number[], input: Input, ease: (k: number) => number) {
    const { now } = this, list = sim.wheels, petrol = sim.engines.some(e => e.part.channel === 'drive' && !defOf(e.part).engine!.reversible); let free = 0, roll = 0, slide = 0, skid = 0, sum = 0, brake = 0; const want = this.mixed; for (const k of STONES) want[k] = 0; const counts = this.counts; counts.clear();
    // One wheel a frame looks what it stands on: that takes a moment, and the ground does not change faster than that.
    const seen = list.length ? this.turn++ % list.length : 0; list.forEach((w, i) => {
      const id = w.part.uid; if (i === seen && (w.grounded || w.track)) { const q = sim.pose(w.body), c = w.centre, [x, y, z, s] = q.q, tx = 2 * (y * c[2] - z * c[1]), ty = 2 * (z * c[0] - x * c[2]), tz = 2 * (x * c[1] - y * c[0]); this.under.set(id, groundUnder(q.p[0] + c[0] + s * tx + y * tz - z * ty, q.p[1] + c[1] + s * ty + z * tx - x * tz - w.r, q.p[2] + c[2] + s * tz + x * ty - y * tx)); }
      const was = this.press.get(id) ?? w.press; this.press.set(id, w.press); if (!w.track) free++; if (!w.grounded || w.track) return;
      const name = this.under.get(id) ?? 'grass', g = GROUNDS[name], k = clamp(w.press / (w.load || 1), 0, 2.5), v = Math.abs(spin[w.node]) * w.r, s = skidOf(w.slip); sum += k; counts.set(name, (counts.get(name) ?? 0) + k); for (const q of STONES) want[q] += (q === 'hum' ? g[q] * w.tyre.hum : q === 'grit' ? Math.max(0, g[q] + w.tyre.grit) : g[q]) * k;
      roll += k * smooth(0.6, 46, Math.min(v, now.speed + 6)); skid += s * Math.min(k, 1.2); slide = Math.max(slide, w.slip * Math.min(1, k)); if ((input.brake || petrol && input.drive < 0 && now.speed > 1) && v > 0.6) brake += k * smooth(0.5, 26, v);
      const jump = (w.press - was) / (w.load || 1); if (jump > 0.85 && !this.wait && !this.rest && now.speed > 2) { const q = sim.bodies[w.body].translation(); this.rest = 0.075; this.tell('thud', clamp(jump * 0.42, 0.2, 1.3) * clamp(0.35 + w.load / 900, 0.35, 1.2), q.x, q.z); }
      const deep = this.deep.get(id) ?? false, down = !!w.hub && w.lift > 0.76; if (down && !deep && !this.wait) this.tell('clunk', 0.6, sim.bodies[w.body].translation().x, sim.bodies[w.body].translation().z); this.deep.set(id, down || deep && w.lift > 0.6);
    });
    for (const k of sim.shocks) { const id = k.s.part.uid, far = k.length - k.value - shockTravel(k.length) + 0.25, deep = this.deep.get(id) ?? false, down = far > 0.12; if (down && !deep && !this.wait) { const q = sim.bodies[k.s.a].translation(); this.tell('clunk', 0.8, q.x, q.z); } this.deep.set(id, down || deep && far > -0.1); }
    for (const t of sim.treads.list) if (t.load > 0) { const name = this.under.get(t.on.find(o => o.wheel)?.wheel?.part.uid ?? -1) ?? 'grass', g = GROUNDS[name], q = clamp(t.load / Math.max(1, t.mass * GRAVITY), 0, 2); sum += q; counts.set(name, (counts.get(name) ?? 0) + q); for (const s of STONES) want[s] += g[s] * q; roll += q * 0.7 * smooth(0.6, 40, Math.abs(t.speed)); skid += q * 0.5 * smooth(4, 14, t.slip); slide = Math.max(slide, t.slip); }
    let on = now.on, most = 0; for (const [name, k] of counts) if (k > most) { most = k; on = name; } now.on = on; if (sum) for (const k of STONES) now.ground[k] += (want[k] / sum - now.ground[k]) * ease(9);
    // One tyre that lets go is heard as well as four of them.
    const part = free + sim.treads.list.length || 1, air = Math.min(1, (sum / part) * 1.6); now.roll += ((sum ? roll / sum : 0) * air - now.roll) * ease(14); const s = sum ? clamp(skid / Math.max(1.2, sum * 0.55), 0, 1) : 0; now.skid += (s - now.skid) * ease(s > now.skid ? 22 : 9); now.slide += (slide - now.slide) * ease(10); now.brake += ((sum ? brake / sum : 0) - now.brake) * ease(12);
  }
  private mixed = still(); private counts = new Map<GroundName, number>();
}
const part = (m: Machine, uid: number) => m.parts.find(p => p.uid === uid);

/** From where a load is first heard, long before anything shows: the machine talks to itself. */
export const MURMUR = 0.5;
/** How often it creaks and how loud, for a load as a part of what the weakest place takes. Seconds until the next one; null when all is well. */
export function groanOf(load: number): { every: number; loud: number; pitch: number } | null { if (load < MURMUR) return null; const k = clamp((load - MURMUR) / 0.75, 0, 1); return { every: 1.5 - 1.28 * k ** 0.7, loud: 0.1 + 0.9 * k ** 1.3, pitch: 0.85 + 0.45 * k }; }
export type Weak = Bond['kind'];
