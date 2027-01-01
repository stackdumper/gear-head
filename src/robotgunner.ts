import { clamp, type V3 } from './math.ts';
import { chargeOf, explosive, kindOf, muzzleSpeed } from './guns.ts';
import type { Aimed } from './aim.ts';
import type { Guest } from './guest.ts';
import type { Level } from './robotplan.ts';

/**
 * When a robot shoots, and at what. It is made to be fair: it follows you with its gun for all to see, then it holds still for a moment while its eye
 * blinks fast, and fires at where you would be by then. Whoever turns, brakes or speeds up in that moment is somewhere else. The first shot goes wide,
 * more so from afar and when you are fast; each further one is better, until it loses sight of you. All points are in the numbers of the physics world.
 */
export interface Sight { /** the middle of the machine it is after, and how fast that goes */ at: V3; v: V3; seen: boolean }
/** Seconds: how long it follows before its first shot, and how long it holds still before each. */
const STUDIES = 1.1, HOLDS = [1, 0.95, 0.9, 0.85, 0.75];
/** A light gun fires for so long at a time, and its stream of rounds follows so fast. */
const BURST = 1.5, SWEEPS = 5;
/** How far each gun is used: a light one is no good from afar, and the long one is made for it. */
const REACH: Record<string, number> = { machinegun: 78, autocannon: 95, breech: 135, heavybreech: 150 }, LONG = 190;
/** What is left of its error after each shot, and at best. */
const LEARNS = 0.8, BEST = 0.3;
/** A gun whose shells burst has to miss by more to miss at all: by so many studs with its first one. Anything bigger than a light gun is heavier work to load. */
const BURSTS = 7, WIDE = 2, SLOW = 1.5;

export class Gunner {
  /** `follows`: the gun is on somebody. `holds`: it is about to fire, at a point that no longer moves. `fires`: a light gun in the middle of a burst. */
  mood: 'rests' | 'follows' | 'holds' | 'fires' = 'rests'; /** goes up with every warning, and with every shot or burst */ warnings = 0; shots = 0;
  private sim: Guest; private how: Level; private level: number; private luck: () => number; private t = 0; private wait = 0; private spot: V3 = [0, 0, 0]; private skill = 1; private which = 0; private ray = 0; private clear = false;
  constructor(sim: Guest, how: Level, level: number, luck: () => number) { this.sim = sim; this.how = how; this.level = level; this.luck = luck; }

  /** Forget all about it: the gun stays where it is. */
  rest() { if (this.mood === 'rests') return; this.mood = 'rests'; this.skill = 1; this.sim.aim.rest(); }
  private get gun(): Aimed | undefined { const l = this.sim.aim.mounts; return l[this.which % Math.max(1, l.length)]; }

  /** Before every step. `may`: it is after this target, and it is its turn. */
  step(H: number, target: Sight | null, may: boolean) {
    const { sim } = this; this.wait -= H; if (!target || !sim.guns.list.length || !sim.aim.mounts.length) { this.rest(); return; } const o = this.gun!, fixed = !o.movers.length, m = sim.aim.muzzle(o), far = Math.hypot(target.at[0] - m.at[0], target.at[1] - m.at[1], target.at[2] - m.at[2]), light = !!kindOf(o.gun.breech).every;
    if (this.mood === 'rests') { this.mood = 'follows'; this.t = 0; } this.t += H;
    if (this.mood === 'follows') {
      if (!target.seen) { this.skill = Math.min(1, this.skill + H * 0.15); this.t = Math.min(this.t, STUDIES / 2); } sim.aim.at(target.at, target.v);
      if (this.ray-- <= 0) { this.ray = 15; this.clear = this.free(m.at, target.at, far); }
      const on = fixed ? o.off < 0.16 : o.off < 0.12; const reach = chargeOf(o.gun.breech) && !explosive(o.gun.breech) ? LONG : REACH[o.gun.breech.id] ?? 100; if (!may || far > reach || !target.seen || !this.clear || this.wait > 0 || this.t < STUDIES || !on) return;
      // By the time the shell is there, if nothing changes: that is where it aims, give or take. To the left or the right of it, as a flat shot that is too long would still hit.
      const hold = HOLDS[clamp(this.level, 1, 5) - 1], t = hold + far / muzzleSpeed(o.gun.breech, o.gun.length), fast = Math.hypot(target.v[0], target.v[2]), wide = this.how.aims * (light ? 1 : WIDE) * Math.min(far, 90) * this.skill * (1 + fast / 30), a = Math.atan2(target.at[2] - m.at[2], target.at[0] - m.at[0]) + (this.luck() < 0.5 ? 1 : -1) * (Math.PI / 2 + (this.luck() - 0.5) * 1.2), r = wide * (0.6 + 0.4 * this.luck()) + (light || !explosive(o.gun.breech) ? 0 : BURSTS * this.skill ** 2);
      this.spot = [target.at[0] + target.v[0] * t + Math.cos(a) * r, target.at[1] + (this.luck() - 0.6) * r * 0.3, target.at[2] + target.v[2] * t + Math.sin(a) * r]; this.mood = 'holds'; this.t = 0; this.warnings++; return;
    }
    if (this.mood === 'holds') {
      sim.aim.at(this.spot, [0, 0, 0]); if (this.t < HOLDS[clamp(this.level, 1, 5) - 1] || !(o.ready || fixed || o.off < (light ? 0.05 : sim.aim.mounts.length > 1 ? Math.max(0.03, 5.5 / far) : 0.02))) { if (this.t > 2.4) { this.mood = 'follows'; this.wait = 0.5; } return; }
      this.shots++; this.skill = Math.max(BEST, this.skill * LEARNS); this.t = 0; if (light) { this.mood = 'fires'; return; }
      sim.guns.fire(o.gun.breech.channel); this.done(); return;
    }
    // A stream of small rounds creeps after you. It is slower than you are.
    const d = [target.at[0] - this.spot[0], target.at[1] - this.spot[1], target.at[2] - this.spot[2]], l = Math.hypot(...d) || 1, go = Math.min(l, SWEEPS * H * (1 + this.level * 0.25)); this.spot = [this.spot[0] + (d[0] / l) * go, this.spot[1] + (d[1] / l) * go, this.spot[2] + (d[2] / l) * go];
    sim.aim.at(this.spot, [0, 0, 0]); if (!may || this.t > BURST || fixed && o.off > 0.5) { this.done(); return; } sim.guns.fire(o.gun.breech.channel);
  }
  private done() { this.mood = 'follows'; this.which++; const both = this.sim.aim.mounts.length > 1 && this.which % 2; this.wait = both ? 0.5 : this.how.calm * (kindOf(this.gun!.gun.breech).every ? 1 : SLOW) * (0.8 + 0.5 * this.luck()); this.t = STUDIES; }
  /** Nobody of its own stands in between, nor a wall or a hill right in front of it. */
  private free(from: V3, to: V3, far: number) {
    const host = this.sim.host!, { R, world } = host, d = { x: (to[0] - from[0]) / far, y: (to[1] - from[1]) / far, z: (to[2] - from[2]) / far }, hit = world.castRay(new R.Ray({ x: from[0], y: from[1] + 0.2, z: from[2] }, d), far, true, undefined, undefined, undefined, undefined, c => c.collisionGroups() !== 0 && !(c.parent() && this.sim.mine(c.parent()!)));
    if (!hit) return true; const who = host.whose(hit.collider.handle); return who ? who.sim === host : hit.timeOfImpact > far - 5;
  }
}
