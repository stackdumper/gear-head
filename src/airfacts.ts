import type { Balance } from './balance.ts';
import { defOf, dirOf } from './build.ts';
import { dragging, lifting, panels, propeller, sideways, strips, trailing } from './air.ts';
import type { Lift } from './air.ts';
import type { Turning } from './direction.ts';
import type { Machine } from './drivetrain.ts';
import { Drive } from './drivetrain.ts';
import { settle } from './freewheel.ts';
import type { V3 } from './math.ts';
import { axisOf, clamp, cross, dot } from './math.ts';
import { NORMAL, boxOf } from './gearbox.ts';
import { pull, rated, reach, strongest } from './power.ts';
import type { Rated } from './power.ts';
import { budget, feed, hp, powered, short, together } from './battery.ts';
import { GRAVITY } from './sim.ts';
import { GRIP, ROLLING } from './tyre.ts';
import { TREAD } from './treads.ts';
import { SPEED } from './units.ts';

/** What the readouts say about the air: where lift and drag take hold, how fast the machine can get, and what stops it there. */
export type Limit = 'air' | 'revs' | 'pull' | 'packs';
export interface Top { speed: number; by: Limit; /** power that goes into the air there */ air: number; /** what this machine could reach with gears that let its engines give their best */ could: number; /** pulled by propellers */ blades: boolean; /** how fast it gets in every gear, slowest first */ each: number[]; /** when the battery packs hold it back: the power its motors could use, and what there is */ packs?: { wants: number; gives: number } }
export interface AirFacts { drag: { k: number; at: V3 }; lift: Lift | null; plane: boolean; top: Top | null; /** one sentence about how it will fly, and whether that is a warning */ says: string; bad: boolean }

export const pace = (v: number) => `${Math.round(v * SPEED.each)} ${SPEED.name}`;
/** The shaft speed at which an engine gives the most power. */
const keen = (e: Rated) => { let best = 0, at = 0; const top = rated(e).speed; for (let w = top / 60; w <= top; w += top / 60) { const p = pull(e, w) * w; if (p > best) { best = p; at = w; } } return at; };
/** Why it goes no faster, from what the engines give and where that goes. */
export function limit(list: Rated[], speeds: number[], give: number, air: number, m?: Machine): Limit {
  if (m && short(m, list, speeds)) return 'packs'; const most = m ? together(m, list) : list.reduce((s, e) => s + strongest(e), 0); if (give > 0.8 * most || air > 0.6 * give && give > 0.6 * most) return 'air';
  return list.reduce((s, e, i) => s + (speeds[i] - keen(e)) * strongest(e), 0) > 0 ? 'revs' : 'pull';
}
export const reason = (t: Top) => t.by === 'packs' ? `The Battery packs give all they have at about ${pace(t.speed)}: ${t.packs ? `${hp(t.packs.gives)}, and the motors could use ${hp(t.packs.wants)}. ` : ''}Another pack or a smoother shape makes it faster`
  : t.by === 'air' ? `The air stops it at about ${pace(t.speed)}. A smoother shape or more power makes it faster`
  : t.by === 'revs' ? `It runs out of revs at about ${pace(t.speed)}, before the air stops it.${t.could > t.speed * 1.1 ? ` ${t.blades ? 'With blades for speed, or a taller gear, it could come nearer to' : 'Geared for speed it could do about'} ${pace(t.could)}` : ''}`
  : `Its engines turn too slowly for their best at about ${pace(t.speed)}.${t.could > t.speed * 1.1 ? ` ${t.blades ? 'With blades for climbing it would pull harder' : `Geared down it could do about ${pace(t.could)}`}` : ''}`;

/** Sends it down an endless flat road, or through the air, in the head: one speed for the machine and the real drivetrain. */
export function topSpeed(m: Machine, D: Drive, all: Turning[], fwd: V3, b: Balance, drag: number, lift: Lift | null, idle: number, plane: boolean, range = NORMAL): Top | null {
  const engines = powered(m, all);
  const { mass } = b; if (!engines.length) return null; const solid = (uid: number) => !m.nodes[m.shaft(uid, 0)].loose, up: V3 = [0, 1, 0];
  // Pulling moves weight onto the driven wheels, hence a bit more grip than at rest.
  const wheels = m.parts.filter(p => defOf(p).wheel && solid(p.uid)).map(p => { const a: V3 = [0, 0, 0]; a[axisOf(dirOf(p))] = 1; return { node: m.shaft(p.uid, 0), hold: 1.6 * GRIP * GRAVITY * (b.feet.find(f => f.uid === p.uid)?.load ?? 0), r: defOf(p).wheel!.r * dot(cross(a, up), fwd) }; }).filter(w => Math.abs(w.r) > 0.1);
  const fans = m.parts.filter(p => defOf(p).prop && solid(p.uid) && Math.abs(dot(dirOf(p), fwd)) > 0.5).map(p => ({ p, node: m.shaft(p.uid, 0), way: Math.sign(fwd[axisOf(dirOf(p))]) })); if (!wheels.length && !fans.length) return null;
  const flying = plane && !!lift && fans.length > 0, W = mass * GRAVITY, slow = Math.max(4, lift?.slow ?? 4), skin = flying ? lift!.skin : idle, held = (v: number) => (flying && lift ? lift.cost * (W / Math.max(v, slow)) ** 2 : 0), belts = m.tracks.filter(t => !t.why), onBelts = flying || !belts.length ? 0 : Math.min(1, b.feet.reduce((s, f) => s + (belts.some(t => t.on.some(p => p.uid === f.uid)) ? f.load : 0), 0) / (mass || 1)), roll = flying ? 0 : (ROLLING + (TREAD.roll - ROLLING) * onBelts) * W, chafe = onBelts * W * 0.8 * TREAD.loss + belts.reduce((s, t) => s + t.mass * 24, 0) * TREAD.loss, push = (v: number) => (drag + skin) * v * v + held(v) + chafe * v;
  const battery = budget(m, engines); let best: Top | null = null; const each: number[] = [], gears = m.parts.map(boxOf).filter(b => b && b.by !== 'low').map(b => b!.gears.length);
  for (let gear = 1; gear <= Math.max(1, ...gears); gear++) {
    const test = new Drive(m); for (const [k, v] of D.clutches) test.clutches.set(k, v); for (const p of m.parts) if (boxOf(p)) test.gears.set(p.uid, boxOf(p)!.by === 'low' ? range : gear); test.solid = new Set(D.solid); test.loosen(); test.rebuild(); if (!test.dof) return null;
    const ran = settle(m, test, engines, test => {
    const { N, dof } = test, h = 1 / 20, q = new Float64Array(dof), row = (n: number) => { const r = test.respond(n); return { J: N[n], r, k: N[n].reduce((s, x, i) => s + x * r[i], 0) }; }, spin = (r: { J: number[] }) => { let s = 0; for (let i = 0; i < dof; i++) s += r.J[i] * q[i]; return s; }, turn = (r: { r: readonly number[] }, l: number) => { for (let i = 0; i < dof; i++) q[i] += r.r[i] * l; };
    const runs = engines.map(e => row(e.node)), rubs = m.nodes.map((_, n) => row(n)), rolls = wheels.map(w => row(w.node)), blades = fans.map(f => row(f.node)); let v = flying ? slow * 1.5 : 0, was = v, give = 0; const lw = wheels.map(() => 0), on = m.nodes.map(() => 0);
    const air = fans.map(() => 0), le = engines.map(() => 0);
    for (let t = 0; t < 3000; t++) {
      for (let i = 0; i < fans.length; i++) { const f = fans[i], r = blades[i], go = propeller(defOf(f.p).prop!, f.p.tune, spin(r), v * f.way); v += (go.thrust * f.way * h) / (mass + go.grip * h); if (go.stiff > 1e-9) { const l = -(spin(r) - go.free) / (r.k + 1 / (h * go.stiff)); turn(r, l); air[i] = l / h; } else air[i] = 0; }
      v -= (push(v) * h) / (mass + 2 * (drag + skin) * v * h) + (v > 0 ? Math.min(v, (roll * h) / mass) : 0); lw.fill(0); le.fill(0); on.fill(0); const fed = feed(m, engines, runs.map((r, i) => spin(r) * engines[i].sign));
      for (let it = 0; it < 8; it++) {
        engines.forEach((e, i) => { const r = runs[i]; if (r.k < 1e-9) return; const p = fed?.[i] ?? rated(e), w = spin(r) * e.sign, g = (p.speed * p.fade) / (h * p.torque), l = clamp(le[i] + (p.speed - w - g * le[i]) / (r.k + g), -p.torque * h, reach(p, Math.max(0, w)) * h); turn(r, (l - le[i]) * e.sign); le[i] = l; });
        if (!it) rubs.forEach((r, n) => { if (r.k < 1e-9) return; const l = clamp(-spin(r) / r.k, -0.35 * h, 0.35 * h); turn(r, l); on[n] += l / h; });
        wheels.forEach((w, i) => { const r = rolls[i], k = w.r * w.r * r.k + 1 / mass, l = clamp(lw[i] + (spin(r) * w.r - v) / k, -w.hold * h, w.hold * h), d = l - lw[i]; lw[i] = l; v += d / mass; turn(r, -d * w.r); });
      }
      give = le.reduce((s, l, i) => s + Math.max(0, (l / h) * spin(runs[i]) * engines[i].sign), 0); if (t % 40 === 39) { if (Math.abs(v - was) < 0.05) break; was = v; }
    }
    engines.forEach((e, i) => { on[e.node] += (le[i] / h) * e.sign; }); wheels.forEach((w, i) => { on[w.node] -= (lw[i] / h) * w.r; }); fans.forEach((f, i) => { on[f.node] += air[i]; });
    test.q = [...q]; return { v, give, speeds: runs.map((r, i) => Math.abs(spin(r) * engines[i].sign)), push: on }; }), { v, give } = ran;
    each.push(v); if (best && best.speed >= v) continue; const air = push(v) * v, most = together(m, engines) * (wheels.length && !flying ? 0.93 : 0.72); let could = 1; while (could < 400 && (push(could) + roll) * could < most) could += 0.5;
    best = { speed: v, by: limit(engines, ran.speeds, give, air, m), air, could, blades: !wheels.length || flying, each, ...(battery ? { packs: battery } : {}) };
  }
  return best && best.speed > 1 ? best : null;
}

/** Everything about the air that can be said on the bench. `range` is what low range boxes are in. */
export function airFacts(m: Machine, D: Drive, engines: Turning[], b: Balance, fwd: V3, range = NORMAL): AirFacts {
  const flaps = m.parts.filter(p => defOf(p).air?.steers), body = panels(m), wings = strips(m, flaps.map(part => ({ part, pitch: 0, bank: 0, turn: 0, tip: 0 }))), W = b.mass * GRAVITY - b.lift, drag = dragging(body, fwd), lift = lifting(wings, W);
  const plane = flaps.length > 0 && !!lift && lift.area > 0 && W > 0, top = b.lift ? null : topSpeed(m, D, engines, fwd, b, drag.k, lift, trailing(wings), plane, range); let says = '', bad = false;
  if (plane) {
    const back = dot(b.at, fwd) - dot(lift!.at, fwd), fin = dot(b.at, fwd) - sideways(body, wings, fwd).at, studs = (x: number) => `${Math.abs(x).toFixed(1)} studs`;
    if (back < 0.05) { bad = true; says = `The lift point is ${back < -0.05 ? `${studs(back)} in front of` : 'level with'} the balance point, so it wants to tip over backwards. Put weight in the nose, or more flap at the tail`; }
    else if (fin < 0.7) { bad = true; says = 'Too little keeps it pointing forwards. Stand a flap up at the tail as a fin'; }
    else if (back < 0.6) says = `Lively: the lift point is only ${studs(back)} behind the balance point. More tail or a heavier nose calms it`;
    else if (back > 7) says = `Nose-heavy: the lift point is ${studs(back)} behind the balance point, so it is hard to lift. Move the wings forwards or weight back`;
    else says = `Steady: the lift point is ${studs(back)} behind the balance point`;
  }
  return { drag, lift, plane, top, says, bad };
}
