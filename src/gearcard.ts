import type { Part } from './build.ts';
import { cells, defOf, dirOf } from './build.ts';
import { massOf } from './balance.ts';
import { turning } from './direction.ts';
import type { Drive, Machine } from './drivetrain.ts';
import { wormLocks } from './angled.ts';
import { isRing } from './faces.ts';
import { flatOut } from './flow.ts';
import { HELM_TORQUE, helmReach, isHelm } from './helm.ts';
import type { V3 } from './math.ts';
import { add, axisOf, mul } from './math.ts';
import { isGuide, isRack, rackWay } from './racks.ts';
import { steeringSense } from './steering.ts';
import { LIMIT } from './strain.ts';
import { h } from './ui.ts';
import { push, torque, weight } from './units.ts';

const line = (name: string, value: string) => h('div', { className: 'flex justify-between gap-7' }, h('span', {}, name), h('b', { className: 'text-md whitespace-nowrap tabular-nums' }, value)), card = (says: string, lines: HTMLElement[]) => h('div', { className: 'mb-6 rounded-box bg-paper px-9 pt-6 pb-7' }, ...lines, says ? h('small', { className: 'mt-4 block leading-small' }, says) : '');
const studs = (n: number) => `${+n.toFixed(1)} ${Math.abs(n - 1) < 0.05 ? 'stud' : 'studs'}`, secs = (t: number) => `${t < 9.95 ? t.toFixed(1) : Math.round(t)} s`;
const forward = (m: Machine): V3 => { const s = m.parts.find(p => p.id === 'seat'); return s ? dirOf(s) : [1, 0, 0]; };
/** How fast and how hard a shaft turns with everything flat out, steering motors included. */
function does(m: Machine, D: Drive, node: number): { speed: number; pull: number; helm: boolean } {
  const e = D.effect(node), helm = m.parts.find(p => isHelm(p) && Math.abs(e[m.shaft(p.uid, 0)]) > 1e-9); if (helm) { const n = m.shaft(helm.uid, 0), r = Math.abs(D.effect(n)[node] / (D.effect(n)[n] || 1)); return { speed: 0, pull: r ? HELM_TORQUE / r : 0, helm: true }; }
  return { ...flatOut(m, D, turning(m, D, forward(m), [0, 0, 0]))[node], helm: false };
}
/** Figures of a rack, its guide, a slewing ring or a steering motor. Null for anything else, or while there is nothing to say. */
export function gearCard(m: Machine, D: Drive, p: Part): HTMLElement | null { const f = gearFacts(m, D, p); return f && card(f.says, f.lines.map(([a, b]) => line(a, b))); }
export function gearFacts(m: Machine, D: Drive, p: Part): { says: string; lines: [string, string][] } | null { return isRack(p) || isGuide(p) ? rackFacts(m, D, p) : isRing(p) ? ringFacts(m, D, p) : isHelm(p) ? helmFacts(m, D, p) : null; }

function rackFacts(m: Machine, D: Drive, p: Part) {
  const w = rackWay(m, p); if (!w) return null; const { back, ahead, mesh } = w, all = back + ahead, lines: [string, string][] = [['Slides', studs(all)], ['Each way from here', back === ahead ? studs(back) : `${+back.toFixed(1)} and ${studs(ahead)}`]];
  if (!mesh) return { says: 'No gear drives it. It slides when something pushes it. Put an 8T, 24T or 40T gear on its teeth, held by the same piece as the guide.', lines };
  const r = Math.abs(mesh.c), g = does(m, D, mesh.node), f = g.pull / r; lines.push([`One turn of the ${defOf(mesh.gear).gear!.teeth}T`, studs(2 * Math.PI * r)]);
  if (g.speed > 0.01) lines.push(['End to end in', secs(all / (g.speed * r))]); if (f > 1) lines.push(['Pushes with', push(f)], ['Could lift', weight(f / 20)]);
  const locked = wormLocks(m).some(l => l.beyond.has(mesh.node)); return { says: f > LIMIT.teeth ? 'That is more than the teeth take on Realistic. It is fine as long as nothing blocks it halfway; at the ends it may strip them. A bigger gear pushes less.' : locked ? 'The worm holds it wherever you stop, under any load.' : g.helm ? 'It comes back to the middle when you let go of the key.' : g.pull > 1 ? 'Its motor holds it against a light push. For a heavy load, drive it through a Worm screw, which never gives way.' : 'Nothing turns this gear yet, but pushing the rack turns it.', lines };
}
function ringFacts(m: Machine, D: Drive, p: Part) {
  const j = m.joints.find(q => q.part === p); if (!j) return null; const node = m.shaft(p.uid, 0), g = does(m, D, node), top = m.bodies[j.b], mass = top.reduce((s, q) => s + massOf(q), 0), a = axisOf(j.dir);
  const at = mul(top.reduce((s, q) => { const cs = cells(q), k = massOf(q) / cs.length; return cs.reduce((t, c) => add(t, mul(c, k)), s); }, [0, 0, 0] as V3), 1 / (mass || 1)), out = Math.hypot(...[0, 1, 2].filter(i => i !== a).map(i => at[i] - p.pos[i])), lean = (mass * 20 * out) / LIMIT.tip;
  const lines: [string, string][] = [['Stands on it', weight(mass)], ['Its weight sits', out < 0.3 ? 'over the middle' : `${studs(out)} out`]], locked = wormLocks(m).some(l => l.beyond.has(node));
  if (g.speed > 0.001) lines.push(['One full turn in', secs((2 * Math.PI) / g.speed)]); if (g.pull > 1) lines.push(['Turns with', torque(g.pull)]);
  return { says: lean > 0.5 ? 'The load hangs far out. Put a counterweight on the other side.' : g.speed > 2.1 && !g.helm ? 'That is fast for something heavy, and it runs on when you let go. A Worm screw at the rim, or Steady on the motor, makes it easier to aim.' : locked ? 'The worm holds it exactly where you stop.' : g.pull > 1 ? 'Its motor holds it when you let go. A Worm screw at the rim holds it against anything.' : 'Nothing turns it yet. Put an 8T gear or a Worm screw at its rim, with a motor on R and F.', lines };
}
function helmFacts(m: Machine, D: Drive, p: Part) {
  const most = helmReach(p), n = m.shaft(p.uid, 0), e = D.effect(n), by = (k: number) => Math.abs(e[k] / (e[n] || 1)), k = m.racks.find(r => by(r.node) > 1e-9), gain = steeringSense(m, forward(m)).get(p.uid)?.gain ?? 0, lines: [string, string][] = [['Turns its shaft', `${Math.round((most * 180) / Math.PI)}° each way`]]; let far = most, stop = false;
  if (k) { const c = by(k.node) * Math.abs(k.c), w = m.travel.get(k.guide.part.uid), room = w ? Math.min(-w[0], w[1]) : Infinity; stop = most * c > room + 0.05; far = Math.min(most, room / c); lines.push(['Moves the rack', `${studs(far * c)} each way`]); }
  const deg = (Math.asin(Math.min(1, gain * far)) * 180) / Math.PI; if (gain) lines.push(['Swings the wheels', `about ${Math.round(deg)}°`]);
  return { says: gain && deg < 12 ? 'That steers very little. Let it turn further, use a bigger gear, or shorten the arms on the wheels.' : stop ? 'The rack reaches its end before the motor does. That does no harm; a longer rack goes further.' : gain ? 'Left and right sort themselves out. At speed it turns less, like the steering hubs.' : k || m.joints.some(j => j.kind === 'turn' && j.node >= 0 && by(j.node) > 1e-9) ? 'It comes back to the middle when you let go.' : 'Put a gear on its shaft, and a Rack, a Slewing ring or another gear next to that.', lines };
}
