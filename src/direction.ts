import type { V3 } from './math.ts';
import { axisOf, cross, dot, signOf, sub } from './math.ts';
import type { Part } from './build.ts';
import { bladesOf, cells, defOf, dirOf } from './build.ts';
import type { Machine } from './drivetrain.ts';
import { trackSide } from './track.ts';
import { Drive } from './drivetrain.ts';
import { driving, oneWays } from './freewheel.ts';
import { steeringSense } from './steering.ts';

/** Which way every engine turns, about its positive grid axis; `side` is how it answers A and D when nothing else steers. `sure` when wheels or propellers settle it. */
export interface Turning { part: Part; node: number; sign: number; side: number; sure: boolean; /** set to Full: it gives all it has; see power.ts */ road: boolean; /** it drives wheels or propellers that move the machine along or up */ travels: boolean }

const middle = (p: Part): V3 => [p.pos[0], p.pos[1] + 0.5, p.pos[2]], along = (p: Part): V3 => { const a: V3 = [0, 0, 0]; a[axisOf(dirOf(p))] = 1; return a; };
/** What an engine turns. If an open clutch cuts it off, look past that clutch, so W still means forwards once it joins. */
export function reachOf(m: Machine, D: Drive, node: number, matters: number[]): number[] {
  const e = driving(m, D).effect(node), counts = (x: number[]) => matters.some(n => Math.abs(x[n]) > 1e-9);
  if (!D.clutches.size || counts(e)) return e;
  const uids = [...D.clutches.keys()];
  for (const pick of [uids, ...uids.map(u => [u])]) {
    const other = new Drive(m); for (const u of pick) other.clutches.set(u, true);
    other.rebuild(); const f = other.effect(node); if (counts(f)) return f; if (oneWays(m).length) { const g = driving(m, other, node).effect(node); if (counts(g)) return g; }
  }
  return e;
}

/** Works out which way each engine must turn to go forwards, so W always means "go", and so that engines on the same gears pull together. */
export function turning(m: Machine, D: Drive, fwd: V3, com: V3, sense = steeringSense(m, fwd)): Turning[] {
  const spin = (p: Part) => m.shaft(p.uid, 0), wheels = m.parts.filter(p => defOf(p).wheel && !m.nodes[spin(p)].loose), fans = m.parts.filter(p => defOf(p).prop && !m.nodes[spin(p)].loose), matters = [...wheels, ...fans].map(spin);
  const steers = m.parts.some(q => q.id === 'steer') || m.joints.some(j => j.part.channel === 'steer' && sense.get(j.part.uid)?.wheels.size) || m.parts.some(p => defOf(p).helm && p.channel === 'steer' && sense.get(p.uid)?.wheels.size);
  // Electric motors that only fan a balloon along, or lift on R and F, turn slowly: such machines are steered by a feather touch.
  const floats = m.parts.some(p => defOf(p).lift), calm = (e: number[]) => floats && !wheels.some(w => Math.abs(e[spin(w)]) > 1e-9);
  const out = m.parts.filter(p => defOf(p).engine).map((p): Turning & { e: number[] } => {
    const node = spin(p), e = reachOf(m, D, node, matters); let go = 0, yaw = 0;
    const push = (at: V3, f: V3) => { go += dot(f, fwd) + f[1] * 0.6; yaw += cross(sub(at, com), f)[1] / Math.max(1, Math.hypot(at[0] - com[0], at[2] - com[2])); };
    for (const w of wheels) { const f = cross([0, 1, 0], along(w)), k = -e[spin(w)] * defOf(w).wheel!.r; push(middle(w), [f[0] * k, f[1] * k, f[2] * k]); }
    for (const f of fans) { const a = along(f), k = e[spin(f)] * bladesOf(f); push(middle(f), [a[0] * k, a[1] * k, a[2] * k]); }
    // Other channels: positive input lifts if there is a propeller on the shaft, else turns about the engine's own axis.
    const lift = fans.reduce((s, f) => s + e[spin(f)] * along(f)[1] * bladesOf(f), 0), ways = Math.abs(go) > 1e-9, lifts = Math.abs(lift) > 1e-9;
    const natural = p.channel === 'drive' ? (go < -1e-9 ? -1 : 1) : lifts ? Math.sign(lift) : signOf(dirOf(p));
    const sign = p.spin === 'cw' ? 1 : p.spin === 'ccw' ? -1 : natural;
    const track = steers || p.channel !== 'drive' ? null : trackSide(m, e, fwd), side = track !== null ? track * sign : !steers && defOf(p).engine!.reversible && p.channel === 'drive' && Math.abs(yaw) > 0.35 * Math.abs(go) ? Math.sign(yaw) * sign : 0;
    return { part: p, node, sign, side, road: p.tune !== 1, travels: matters.some(n => Math.abs(e[n]) > 1e-9) && (defOf(p).engine!.reversible ? p.channel === 'drive' && !calm(e) : p.channel === 'drive' || lifts), sure: p.spin !== 'auto' || (p.channel === 'drive' ? ways : lifts), e };
  });
  // Nothing says which way is forwards: go along with an engine that turns the same gears, one set by hand if there is one.
  const lead = [...out].sort((a, b) => +b.sure - +a.sure);
  lead.forEach((t, i) => {
    if (t.sure) return;
    const to = lead.slice(0, i).find(l => l.part.channel === t.part.channel && Math.abs(l.e[t.node]) > 1e-9); if (to) t.sign = to.sign * Math.sign(to.e[t.node]);
  });
  return out.map(({ e: _, ...t }) => t);
}

/** Engines that work against each other because somebody set them so, and propellers that do. */
export function turningNotes(m: Machine): Machine['notes'] {
  return [...fighting(m), ...against(m)];
}
function against(m: Machine): Machine['notes'] {
  const fans = m.parts.filter(p => defOf(p).prop && !m.nodes[m.shaft(p.uid, 0)].loose); if (fans.length < 2) return [];
  const D = driving(m, new Drive(m)), way = (p: Part) => axisOf(dirOf(p));
  const bad = fans.find((p, i) => { const e = D.effect(m.shaft(p.uid, 0)); return fans.slice(0, i).some(q => way(q) === way(p) && e[m.shaft(q.uid, 0)] * bladesOf(p) * bladesOf(q) < -1e-9); });
  return bad ? [{ uid: bad.uid, text: `It pushes against another propeller on the same shafts. Set its blades to ${bad.tune ? 'Normal' : 'Mirrored'}` }] : [];
}
function fighting(m: Machine): Machine['notes'] {
  const engines = m.parts.filter(p => defOf(p).engine); if (engines.length < 2 || !engines.some(p => p.spin !== 'auto')) return [];
  const D = new Drive(m), seat = m.parts.find(p => p.id === 'seat'), all = m.bodies[m.main].flatMap(cells), mid = [0, 1, 2].map(i => all.reduce((s, c) => s + c[i], 0) / (all.length || 1)) as V3;
  const J = driving(m, D), list = turning(m, D, seat ? dirOf(seat) : [1, 0, 0], mid), out: Machine['notes'] = [];
  list.forEach((t, i) => {
    if (t.side) return; const e = J.effect(t.node), foe = list.slice(0, i).find(o => !o.side && o.part.channel === t.part.channel && e[o.node] * t.sign * o.sign < -1e-9); if (!foe) return;
    const p = t.part.spin !== 'auto' ? t.part : foe.part; if (!out.some(n => n.uid === p.uid)) out.push({ uid: p.uid, text: 'It pushes against another engine on the same gears. Set its direction to Auto and they will pull together' });
  });
  return out;
}
