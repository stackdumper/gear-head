import type { Machine } from './drivetrain.ts';
import { cells, defOf } from './build.ts';
import type { V3 } from './math.ts';
import { clamp, cross, dot, len, mul, norm, sub } from './math.ts';
import type { Wheel } from './sim.ts';
import { Ruts } from './ruts.ts';
import { softAt, softTile, spot } from './soft.ts';
import { TILE, landAt } from './land.ts';
import type { Tyre } from './tyres.ts';
import { TYRES } from './tyres.ts';
import { frame } from './world.ts';

/**
 * Driving through mud and loose sand. Firm ground lies under it, and is what the physics engine knows; the soft layer on top holds up a wheel by itself:
 * the more of the wheel is in it, the more it carries. So a wheel goes down until as much of it presses on the mud as its load asks for, and one that is
 * wide, large or lightly loaded stays near the top. Pushing mud aside holds it back; and a wheel that slips throws out what it stands on, and goes down.
 * One spinning on the spot is on the firm ground below, or on its axle, in a few seconds.
 */
interface Stuff { /** what a stud of footprint carries for every stud it is down */ firm: number; /** grip as a part of the load, and what sticks to every stud of footprint besides */ hold: number; stick: number; /** how fast slipping digs, in studs for every stud slipped */ dig: number; /** what a wheel leaves softer behind it without slipping */ soup: number; /** turning in it costs this part of the load, when half the wheel is in */ churn: number; /** how much of what it takes to push it aside is felt */ plough: number; dust: string }
export const STUFF: { mud: Stuff; sand: Stuff } = {
  mud: { firm: 185, hold: 0.4, stick: 19, dig: 0.018, soup: 0.25, churn: 0.2, plough: 1, dust: '#4a3826' },
  sand: { firm: 330, hold: 0.56, stick: 0, dig: 0.025, soup: 0.15, churn: 0.14, plough: 1.15, dust: '#e2c388' },
};
/** Seconds in which a wheel sinks most of the way, and how far it has to roll to come up out of its own hole. */
const SINKS = 0.35, CLIMBS = 2.2;
/** What a belly dragged through mud feels like. */
const BELLY = { firm: 95, rub: 0.42 };

/** How far something with this footprint goes down under a load. `area` tells the footprint at a depth. */
export function settle(load: number, firm: number, loose: number, most: number, area: (z: number) => number): number {
  let a = 0, b = Math.max(0, most - loose); if (firm * area(b) * b <= load) return most; for (let i = 0; i < 9; i++) { const c = (a + b) / 2; if (firm * area(c) * c < load) a = c; else b = c; } return loose + (a + b) / 2;
}
/** The part of a round wheel's length that is in the mud when it is this deep. */
export const chord = (r: number, z: number) => 2 * Math.sqrt(Math.max(0, 2 * r * Math.min(z, r) - Math.min(z, r) ** 2));

/** What a wheel, or a piece of a track, feels of the soft ground. */
export interface Sunk {
  /** how deep it is in, how deep the ground is soft here, and where its top lies */ z: number; most: number; top: number; sand: boolean; n: V3;
  /** grip as `soil` tells it */ hold: number; /** turning force it takes to stir it, as a part of the load */ churn: number; /** what holds it back when it goes forwards, and backwards */ fore: number; aft: number; slip: number; /** when it was last felt */ at: number; dug: number;
}
const steep = (x: number, z: number): V3 => norm([(landAt(x - 1, z) - landAt(x + 1, z)) / 2, 1, (landAt(x, z - 1) - landAt(x, z + 1)) / 2]);

export class Mire {
  ruts = new Ruts(); /** by part, for wheels; and by track and station */ state = new Map<string | number, Sunk>(); beat = 0;
  /** Is there anything soft near the machine? Everything here costs nothing until there is. It is only looked up when somebody asks, so what flies need not know. */ get near() { if (this.due) { this.found = this.look(...this.due); this.due = null; } return this.found; }
  private found = false; private due: [number, number] | null = null;
  private belly: { body: number; at: V3 }[] = []; private pressed = new Map<string | number, { x: number; z: number; beat: number; dig: number }>();
  /** how hard the frame lies on the mud, as a force */ lying = 0;
  fit(m: Machine) {
    this.state.clear(); this.pressed.clear(); this.lying = 0; this.belly = [];
    m.bodies.forEach((list, body) => { // the underside, as a spot for every two studs
      const low = new Map<string, V3>(); let many = 0; for (const p of list) { if (defOf(p).layer !== 'solid' || defOf(p).hub) continue; for (const c of cells(p)) { many++; const k = `${Math.floor(c[0] / 2)},${Math.floor(c[2] / 2)}`, o = low.get(k); if (!o || c[1] < o[1]) low.set(k, [c[0], c[1], c[2]]); } }
      if (many > 4) for (const at of low.values()) this.belly.push({ body, at });
    });
  }
  begin(x: number, z: number) { this.beat++; if (this.beat % 6 === 1) { this.due = [x + frame.x, z + frame.z]; if (this.state.size && !this.near) this.state.clear(); } }
  private look(x: number, z: number) { const f = (v: number) => Math.floor(v / TILE), r = 16; let any = false; for (let i = f(x - r); i <= f(x + r); i++) for (let j = f(z - r); j <= f(z + r); j++) if (softTile(i, j)) any = true; return any; }

  /**
   * One wheel or piece of track at this place, in the numbers of the physics. `load` is what it carries now, `half` half its width, `r` its radius or 0,
   * `long` half its length on the ground, `f` which way it rolls, `go` how fast it moves that way. Null on firm ground.
   */
  feel(id: string | number, x: number, z: number, load: number, half: number, r: number, long: number, f: V3, go: number, H: number, tyre: Tyre = TYRES.all): Sunk | null {
    if (!this.near) return null; const X = x + frame.x, Z = z + frame.z, most = softAt(X, Z); if (most < 0.05) { this.state.delete(id); return null; }
    const sand = spot.sand, S = sand ? STUFF.sand : STUFF.mud, T = sand ? tyre.sand : tyre.mud, top = landAt(X, Z), { ruts } = this; let s = this.state.get(id); if (!s) this.state.set(id, s = { z: 0, most, top, sand, n: [0, 1, 0], hold: 1, churn: 0, fore: 0, aft: 0, slip: 0, at: 0, dug: 0 });
    const area = r ? (d: number) => 2 * half * tyre.foot * chord(r, d) : () => 4 * half * long, dug = Math.min(most, ruts.dug(X, Z)), to = settle(load, S.firm, dug, most, area), rolled = Math.abs(go) * H;
    s.z = Math.min(most, to > s.z ? s.z + (to - s.z) * Math.min(1, H / SINKS + rolled / 6) : s.z + (to - s.z) * Math.min(1, rolled / CLIMBS)); s.at = this.beat; s.most = most; s.top = top; s.sand = sand; s.n = steep(X, Z); s.dug = dug;
    const deep = Math.max(0, s.z - dug * 0.6), reach = r ? Math.min(r, 0.5 + chord(r, s.z) / 2) : long + 0.4, wall = (k: number) => { // the way out, over ground that is not trodden down yet
      const ax = X + f[0] * reach * k, az = Z + f[2] * reach * k, rut = Math.min(ruts.rut(ax, az), s!.z), fresh = clamp(1 - 0.7 * (rut / Math.max(0.05, s!.z)), 0.3, 1), up = clamp((dug - ruts.dug(ax, az)) / Math.max(1, r || 1.6), 0, 0.7), there = softAt(ax, az);
      return (0.5 * S.firm * 2 * half * s!.z * Math.max(deep, s!.z * 0.5) * fresh * S.plough) * (r ? 1 : 0.5) + load * up * 0.8 + (r ? load * clamp((Math.min(s!.z, most) - there) / (r + 0.5), 0, 0.5) * 0.5 : 0);
    }; s.fore = wall(1); s.aft = wall(-1);
    const foot = area(Math.max(0.1, s.z - dug * 0.7)), fast = 1 / (1 + (s.slip / 7) ** 2); s.hold = Math.min(0.92 * Math.max(1, T.hold), (S.hold * T.hold + (S.stick * T.stick * foot) / Math.max(load, 25)) * (0.68 + 0.32 * fast) * (r ? 1 - 0.18 * clamp(s.z / r, 0, 1) : 1)); s.churn = S.churn * T.churn * clamp(s.z / (r || 1.2), 0.1, 1.2);
    // Print it into the ground, as often as it takes to leave no gaps.
    const o = this.pressed.get(id) ?? { x: 1e9, z: 1e9, beat: 0, dig: 0 }; this.pressed.set(id, o); if (load > 5) o.dig += S.dig * T.dig * Math.max(0, s.slip - 0.8) * H * clamp(load / (S.firm * 2 * half * 1.6), 0.25, 1.6);
    if (load > 5 && (Math.abs(X - o.x) + Math.abs(Z - o.z) > 0.2 || this.beat - o.beat > 7)) { const l = r ? Math.max(0.5, chord(r, s.z) / 2) : long; ruts.press(X, Z, f[0], f[2], half, l, r, s.z, s.z * S.soup, Math.sign(go), o.dig); o.x = X; o.z = Z; o.beat = this.beat; o.dig = 0; }
    return s;
  }
  /** The way the ground faces where `topUnder` last looked. */ slope: V3 = [0, 1, 0];
  /** How high the top of the soft ground lies here, before anything sank into it; null where it is firm. */
  topUnder(x: number, z: number): number | null { x += frame.x; z += frame.z; if (softAt(x, z) < 0.05) return null; this.slope = steep(x, z); return landAt(x, z); }
  /** `feel` for a wheel of the simulation. */
  wheel(w: Wheel, c: V3, axis: V3, v: V3, H: number): Sunk | null { const l = Math.hypot(axis[0], axis[2]); if (l < 0.3) return null; const f: V3 = [axis[2] / l, 0, -axis[0] / l]; return this.feel(w.part.uid, c[0], c[2], w.press, w.wide / 2, w.r, 0, f, v[0] * f[0] + v[2] * f[2], H, w.tyre); }
  /** What it takes to push a sunken wheel through the mud, along and sideways. */
  holds(s: Sunk, c: V3, axis: V3, r: number, put: (d: V3, at: V3, lo: number, hi: number) => void) {
    const f = norm(cross(s.n, axis)), side = norm(cross(f, s.n)), at = sub(c, mul(s.n, r * 0.7)), S = s.sand ? STUFF.sand : STUFF.mud, across = 0.28 * S.firm * chord(r, s.z) * s.z * s.z * 0.5; put(f, at, -s.fore, s.aft); if (across > 5) put(side, at, -across, across);
  }
  /** How far the flat top of the soft ground, less what this has sunk, reaches into a wheel at `c`: a push to be handled like any other. */
  under(s: Sunk, c: V3, axis: V3, r: number): { n: V3; pen: number } | null { const flat = sub(s.n, mul(axis, dot(s.n, axis))), l = len(flat); if (l < 0.3) return null; const pen = r - ((c[1] - s.top + s.z) * s.n[1]) / l; return pen > 0 ? { n: norm(flat), pen } : null; }

  /** Where the frame lies in the mud: the spot, how deep, and what holds it. */
  lies(poses: { p: V3; q: [number, number, number, number] }[], turn: (q: [number, number, number, number], v: V3) => V3): { body: number; p: V3; n: V3; pen: number; firm: number; rub: number }[] {
    const out: { body: number; p: V3; n: V3; pen: number; firm: number; rub: number }[] = []; this.lying = 0; if (!this.near) return out;
    for (const b of this.belly) { const { p, q } = poses[b.body], v = turn(q, [b.at[0], b.at[1], b.at[2]]), x = p[0] + v[0], y = p[1] + v[1], z = p[2] + v[2]; const X = x + frame.x, Z = z + frame.z, top = landAt(X, Z); if (y > top) continue; const most = softAt(X, Z); if (!most) continue; const pen = top - this.ruts.rut(X, Z) * 0.85 - y; if (pen > 0) out.push({ body: b.body, p: [x, y, z], n: [0, 1, 0], pen: Math.min(pen, 1.5), firm: BELLY.firm * 4, rub: BELLY.rub }); }
    return out;
  }
}
