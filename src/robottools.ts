import type { Part } from './build.ts';
import { alive } from './battery.ts';
import type { Guest } from './guest.ts';
import type { Act } from './inventtools.ts';
import type { Manner } from './robotplan.ts';
import type { Mood } from './robotwits.ts';
import type { Input } from './sim.ts';

/**
 * The hands of a robot: which keys it presses for what it has besides wheels and guns. Each tool has a moment at which it is of use, and what has come off
 * is of no use any more. It knows no more than where the player is.
 */
export interface Sees { /** seconds since last time */ dt: number; /** how far the player is, and how far round from where its nose points, in radians; Infinity when there is nobody */ far: number; off: number; seen: boolean; /** it means it, and may */ fights: boolean; stirred: boolean; mood: Mood; along: number }
/** What is left of its weapons. */
export interface Left { deeds: Set<Act['does']>; guns: number }
/** How long one blow takes, and how long the way back. */
const BLOW: Partial<Record<Act['does'], [go: number, back: number]>> = { strikes: [0.75, 1], lifts: [0.8, 1.1], stabs: [0.45, 0.75] };
/** So long it stands against somebody, pushing and working its tools; then it lets go and backs off, and it starts afresh. Nobody is held for ever. */
const HOLDS = 4.5, LETS = 1.8;
/** Seconds of holding still before rockets leave: time enough to get out of the way. */
const AIMS = 0.9;

export class Toolbox {
  private acts: Act[]; private reads?: (left: Left) => Manner; private t = 0; private used = new Set<number>(); private had = -1; private aims = 0; private held = 0; private lets = 0; /** goes up whenever it is about to let something fly */ warnings = 0;
  constructor(k: { acts?: Act[]; reads?: (left: Left) => Manner }) { this.acts = k.acts ?? []; this.reads = k.reads; }
  /** Put together afresh: everything is there again. */
  rest() { this.used.clear(); this.had = -1; this.t = this.aims = this.held = this.lets = 0; }
  private works(sim: Guest, a: Act) { const p = sim.m!.parts.find(q => q.uid === a.on); return !!p && !this.used.has(a.on) && alive(sim.m!, p as Part); }
  /** Call as often as it thinks, after its wits have said where to drive. Says how it goes about things from now on, if it has lost something that mattered. */
  step(i: Input, sim: Guest, s: Sees): Manner | null {
    if (!this.reads) return null; const acts = this.acts.filter(a => this.works(sim, a)), near = Math.abs(s.off) < 0.6; this.t -= s.dt;
    for (const a of acts) switch (a.does) {
      case 'spins': i.c = s.stirred ? a.sign : 0; break;
      case 'strikes': case 'lifts': case 'stabs': { const [go, back] = BLOW[a.does]!; if (this.t <= 0 && s.fights && near && s.far < a.reach + 4) this.t = go + back; i.c = this.t > back ? a.sign : this.t > 0 && a.does !== 'strikes' ? -a.sign : 0; break; }
      case 'boosts': if (s.fights && s.mood === 'goes' && s.seen && Math.abs(s.off) < 0.14 && s.far > 22 && s.far < a.reach && s.along > 8) { sim.rockets.press(a.keys); this.used.add(a.on); } break;
      case 'launches': { const good = s.fights && s.seen && Math.abs(s.off) < 0.1 && s.far > 16 && s.far < a.reach; if (good && !this.aims) this.warnings++; this.aims = good ? this.aims + s.dt : 0; if (this.aims > AIMS) { sim.releases.press(a.keys); sim.rockets.press(a.keys); this.used.add(a.on); this.aims = 0; } break; }
      case 'drops': if (s.fights && Math.abs(s.off) > 2.2 && s.far < a.reach && Math.abs(s.along) > 6) { sim.releases.press(a.keys); this.used.add(a.on); } break;
    }
    if (this.lets > 0) { this.lets -= s.dt; i.drive = -1; i.steer = 0; i.brake = false; this.t = 0; for (const a of acts) if (a.keys === 'c' && a.does !== 'spins') i.c = a.does === 'strikes' ? 0 : -a.sign; } else { this.held = s.fights && near && s.far < 11 && Math.abs(s.along) < 5 ? this.held + s.dt : Math.max(0, this.held - s.dt); if (this.held > HOLDS) { this.held = 0; this.lets = LETS; } }
    const guns = sim.guns.list.length, n = acts.length * 16 + guns, was = this.had; this.had = n; return was >= 0 && n < was ? this.reads({ deeds: new Set(acts.map(a => a.does)), guns }) : null;
  }
}
