import type { V3 } from './math.ts';
import { ARCH, CIRCUIT } from './course.ts';
import type { Drive, Machine } from './drivetrain.ts';
import { cells, defOf } from './build.ts';
import { qinv, qrot } from './math.ts';
import { KEY_NAMES } from './controls.ts';
import type { Sim } from './sim.ts';
import { JOBS, LANTERNS, POND, PROPS, TREES, groundAt } from './world.ts';

const FIXED: [number, number, number][] = [
  ...TREES.map((t): [number, number, number] => [t.x, t.z, 0.5]), ...LANTERNS.map((l): [number, number, number] => [l[0], l[2], 0.3]), ...ARCH.map((a): [number, number, number] => [a[0], a[2], 0.3]),
  ...PROPS.filter(p => p.kind === 'plank' && p.pos[0] < -50).flatMap(p => [-1, 0, 1].map((k): [number, number, number] => [p.pos[0], p.pos[2] + k * p.size[0] * 0.7, 6])), // the hump, whose sides are too steep to climb
  // hedges, gates and the market hall, as a row of circles along their longer side
  ...PROPS.filter(p => p.kind === 'site' && p.shape === 'box').flatMap(p => { const [a, , b] = p.size, along = a > b, long = Math.max(a, b), wide = Math.min(a, b), n = Math.ceil(long / Math.max(wide, 0.8)), c = Math.cos(p.yaw ?? 0), s = Math.sin(p.yaw ?? 0);
    return Array.from({ length: 2 * n + 1 }, (_, i): [number, number, number] => { const t = ((i - n) / n) * long; return [p.pos[0] + t * (along ? c : s), p.pos[2] + t * (along ? -s : c), wide + 0.3]; }); }),
  ...PROPS.filter(p => p.kind === 'post' || p.kind === 'crate' || p.kind === 'stone' || p.kind === 'site' && p.shape === 'cyl').map((p): [number, number, number] => [p.pos[0], p.pos[2], p.shape === 'cyl' ? p.size[0] : Math.hypot(p.size[0], p.size[2])]),
];
/** Things lying about that a machine should not be set down on. */
let loose: [number, number, number][] = [];
const room = (x: number, z: number, radius: number) => [FIXED, loose].every(l => l.every(([a, b, r]) => Math.hypot(a - x, b - z) > r + radius));
/** How steep the ground is here, in studs of rise for each stud along. */
const steep = (x: number, z: number) => Math.hypot(groundAt(x + 2, z) - groundAt(x - 2, z), groundAt(x, z + 2) - groundAt(x, z - 2)) / 4;
/** Is there a clear run this way, without trees, posts, steep banks or water? */
function open(x: number, z: number, yaw: number, radius: number) {
  for (let d = 0; d <= 27; d += 3) {
    const u = x + Math.cos(yaw) * d, w = z - Math.sin(yaw) * d;
    if (!room(u, w, radius + (d ? 0.8 : 0)) || Math.hypot(u, w) > 125 || steep(u, w) > 0.24 || Math.hypot(u - POND.x, w - POND.z) < POND.r) return false;
  }
  return true;
}
/** Somewhere near `at` to set down a machine this wide, turned to face open ground and as little as possible away from where it was heading. `again` when that did not help last time: then it goes to the lane. */
export function setDown(at: V3, yaw: number, radius: number, again = false, sim: Sim | null = null): { x: number; z: number; yaw: number } {
  loose = !sim ? [] : sim.props.flatMap(({ def, body }, i): [number, number, number][] => { if (!body || sim.grip.holding(i)) return []; const t = body.translation(); return [[t.x, t.z, Math.max(def.size[0], def.size[2] ?? 0)]]; });
  const half = Math.min(radius, 6.5), spot = (x: number, z: number, from: number) => {
    if (!room(x, z, radius) || Math.hypot(x, z) > 122) return null;
    for (let k = 0; k <= 8; k++) for (const s of k % 8 ? [1, -1] : [1]) { const y = from + (s * k * Math.PI) / 8; if (open(x, z, y, half)) return { x, z, yaw: y }; }
    return null;
  };
  if (!again) for (let d = 0; d <= 24; d += 1.5) for (let i = 0; i < (d ? 16 : 1); i++) { const a = (i / 16) * Math.PI * 2, r = spot(at[0] + Math.cos(a) * d, at[2] + Math.sin(a) * d, yaw); if (r) return r; }
  const lane = CIRCUIT.map(([x, z], i) => ({ x, z, i, d: Math.hypot(x - at[0], z - at[2]) })).sort((p, q) => p.d - q.d);
  for (const p of lane) { const [u, w] = CIRCUIT[(p.i + 3) % CIRCUIT.length], r = spot(p.x, p.z, Math.atan2(p.z - w, u - p.x)); if (r) return r; }
  return { x: 0, z: 0, yaw: 0 };
}

/** Cargo that has ended up underneath, where it can lift the wheels off the ground. */
export function stuckOn(sim: Sim): string | null {
  const { p, q } = sim.pose(sim.m!.main);
  for (const j of JOBS) {
    const b = sim.props[j.prop].body!, t = b.translation(), at = qrot(qinv(q), [t.x - p[0], t.y - p[1], t.z - p[2]]); if (sim.grip.holding(j.prop)) continue;
    if (sim.m!.parts.some(k => defOf(k).layer === 'solid' && cells(k).some(c => Math.abs(c[0] - at[0]) < j.size[0] + 0.6 && Math.abs(c[2] - at[2]) < j.size[2] + 0.6 && c[1] + 0.5 > at[1]))) return j.item;
  }
  return null;
}
/** The wheels that steer hang in the air while others stand on the ground: a heavy tail. */
export const noseUp = (sim: Sim) => { const s = sim.wheels.filter(w => w.steerSign || w.steered); return s.length > 0 && s.every(w => !w.grounded) && sim.wheels.some(w => w.grounded); };
/** Why a machine that is asked to go stays where it is, in plain words. */
export function whyStill(m: Machine, sim: Sim): string {
  const engines = sim.engines, drive = engines.filter(e => e.part.channel === 'drive'), turns = (d: Drive, n: number) => { const e = d.effect(n); return sim.wheels.some(w => Math.abs(e[w.node]) > 1e-6) || m.parts.some(p => defOf(p).prop && Math.abs(e[m.shaft(p.uid, 0)]) > 1e-6); };
  const under = stuckOn(sim); if (under) return `The ${under} is caught underneath. ⌫ sets you down beside it`;
  if (!engines.length) return 'It has no engine yet. Add one from Engines';
  if (!drive.length) return `Nothing answers to W. Its ${defOf(engines[0].part).name.toLowerCase()} is set to ${KEY_NAMES[engines[0].part.channel]}`;
  if (m.notes[0]) { const p = m.parts.find(q => q.uid === m.notes[0].uid); return `${p ? `${defOf(p).name}: ` : ''}${m.notes[0].text}`; }
  if (sim.flaps.length && drive.some(e => turns(sim.drive!, e.node))) return 'It needs a clear run to take off. ⌫ puts it back on the bench';
  if (!drive.some(e => turns(sim.drive!, e.node))) return 'The engine is not joined to any wheel or propeller yet';
  if (noseUp(sim)) return 'Its front wheels are in the air, so it cannot steer. Put Ballast on the nose';
  return 'Perhaps it is stuck, or needs a smaller gear driving a bigger one. ⌫ turns it towards open ground';
}
/** What an engine on R / F, T / G or Y / H moves, for the hints while driving. */
export function whatItMoves(sim: Sim, node: number): string {
  const m = sim.m!, e = sim.drive!.effect(node), on = (n: number) => Math.abs(e[n] ?? 0) > 1e-6, j = m.joints.find(q => q.node >= 0 && on(q.node) && (q.kind === 'turn' || q.kind === 'slide'));
  if (m.parts.some(p => defOf(p).prop && on(m.shaft(p.uid, 0)))) return 'propeller';
  return !j ? 'motor' : j.kind === 'slide' ? 'push, pull' : Math.abs(j.dir[1]) === 1 ? ((sim.engines.find(q => q.node === node)?.sign ?? 1) * (e[j.node] ?? 0) * j.dir[1] > 0 ? 'swing left, right' : 'swing right, left') : 'raise, lower';
}
