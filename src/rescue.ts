import type { V3 } from './math.ts';
import { ARCH, CIRCUIT } from './course.ts';
import type { Drive, Machine } from './drivetrain.ts';
import { cells, defOf } from './build.ts';
import { qinv, qrot } from './math.ts';
import { KEY_NAMES } from './controls.ts';
import { driving } from './freewheel.ts';
import type { Sim } from './sim.ts';
import { softAt } from './soft.ts';
import { feetOf, mudSays } from './stuck.ts';
import { JOBS, LANTERNS, POND, PROPS, SIZE, TREES, benchGap, floorAt, frame, groundAt } from './world.ts';
import { DECK_HALF, at as here, landAt, waterLevel, roadsIn, sample } from './land.ts';
import { onRidge, onTop } from './ridge.ts';
import { ROCK, SORTS, fences, plants, poles, signs, trunk } from './plants.ts';

const FIXED: [number, number, number][] = [
  ...TREES.map((t): [number, number, number] => [t.x, t.z, 0.5]), ...LANTERNS.map((l): [number, number, number] => [l[0], l[2], 0.3]), ...ARCH.map((a): [number, number, number] => [a[0], a[2], 0.3]),
  ...PROPS.filter(p => p.kind === 'plank' && p.pos[0] < -50).flatMap(p => [-1, 0, 1].flatMap(k => [-1, 1].map((s): [number, number, number] => [p.pos[0] + s * (p.size[2] - 6), p.pos[2] + k * p.size[0] * 0.7, 6]))), // the hump, whose sides are too steep to climb
  // hedges, gates and the market hall, as a row of circles along their longer side
  ...PROPS.filter(p => p.kind === 'site' && p.shape === 'box').flatMap(p => { const [a, , b] = p.size, along = a > b, long = Math.max(a, b), wide = Math.min(a, b), n = Math.ceil(long / Math.max(wide, 0.8)), c = Math.cos(p.yaw ?? 0), s = Math.sin(p.yaw ?? 0);
    return Array.from({ length: 2 * n + 1 }, (_, i): [number, number, number] => { const t = ((i - n) / n) * long; return [p.pos[0] + t * (along ? c : s), p.pos[2] + t * (along ? -s : c), wide + 0.3]; }); }),
  ...PROPS.filter(p => p.kind === 'post' || p.kind === 'crate' || p.kind === 'stone' || p.kind === 'site' && p.shape === 'cyl').map((p): [number, number, number] => [p.pos[0], p.pos[2], p.shape === 'cyl' ? p.size[0] : Math.hypot(p.size[0], p.size[2])]),
];
/** Things lying about that a machine should not be set down on. */
let loose: [number, number, number][] = [], out = false, lean = 0.24;
/** What stands in the wide land round here. */
function wild(x: number, z: number): [number, number, number][] {
  const out: [number, number, number][] = [], X = x + frame.x, Z = z + frame.z, r = 75; for (const s of SORTS) plants(s, X - r, Z - r, X + r, Z + r, (a, _, b, k, shape) => out.push([a - frame.x, b - frame.z, shape === ROCK ? k : trunk(shape, k).r]));
  const add = (a: number, b: number, k: number) => { if (Math.abs(a - X) < r && Math.abs(b - Z) < r) out.push([a - frame.x, b - frame.z, k]); };
  for (const q of roadsIn(X - r, Z - r, X + r, Z + r)) { poles(q, (a, _, b) => add(a, b, 0.5)); signs(q, (a, _, b) => add(a, b, 1)); fences(q, (a, _, b, __, half) => add(a, b, half)); } return out;
}
const room = (x: number, z: number, radius: number) => [frame.x || frame.z ? [] : FIXED, loose].every(l => l.every(([a, b, r]) => Math.hypot(a - x, b - z) > r + radius));
/** Does water stand here, or nearly? */
const damp = (x: number, z: number) => groundAt(x, z) < waterLevel(x + frame.x, z + frame.z) + 0.5;
/** How steep the ground is here, in studs of rise for each stud along. */
const steep = (x: number, z: number) => Math.hypot(groundAt(x + 2, z) - groundAt(x - 2, z), groundAt(x, z + 2) - groundAt(x, z - 2)) / 4;
/** Partly on the deck of the bench and partly on the grass beside it, which is lower. The ramp is no such edge. */
const astride = (x: number, z: number, r: number) => { if (frame.x || frame.z || benchGap(x, z) > r) return false; const h = Array.from({ length: 12 }, (_, i) => floorAt(x + Math.cos(i * 0.524) * r, z + Math.sin(i * 0.524) * r)); return Math.max(...h) >= 0 && Math.min(...h) < -0.5; };
/** Is there a clear run this way, without trees, posts, steep banks or water? */
function open(x: number, z: number, yaw: number, radius: number) {
  for (let d = 0; d <= 27; d += 3) {
    const u = x + Math.cos(yaw) * d, w = z - Math.sin(yaw) * d;
    if (!out && d && benchGap(u, w) === 0 && floorAt(u, w) - floorAt(u - Math.cos(yaw) * 3, w + Math.sin(yaw) * 3) > 0.4) return false; // up against the side of the bench
    if (!room(u, w, radius + (d ? 0.8 : 0)) || (out ? damp(u, w) : Math.hypot(u, w) > 125) || steep(u, w) > lean || !frame.x && !frame.z && Math.hypot(u - POND.x, w - POND.z) < POND.r) return false;
  }
  return true;
}
/** The nearest stretch of road in the wide land, facing the way the machine was going. Bridges are left out. */
function roadside(at: V3, yaw: number) {
  const X = at[0] + frame.x, Z = at[2] + frame.z; let best = 1e18, r: { x: number; z: number; yaw: number } | null = null;
  for (const q of roadsIn(X - 1500, Z - 1500, X + 1500, Z + 1500)) for (let i = q.lead; i < q.x.length - 1; i++) { const d = (q.x[i] - X) ** 2 + (q.z[i] - Z) ** 2; if (d >= best || q.bridge.subarray(Math.max(0, i - 3), i + 4).some(b => b) || Math.abs(landAt(q.x[i], q.z[i]) - q.h[i]) > 1.5) continue; best = d; let t = Math.atan2(q.z[i] - q.z[i + 1], q.x[i + 1] - q.x[i]); if (Math.cos(t - yaw) < 0) t += Math.PI; r = { x: q.x[i] - frame.x, z: q.z[i] - frame.z, yaw: t }; }
  return r;
}
/** Somewhere near `at` to set down a machine this wide, turned to face open ground and as little as possible away from where it was heading. `again` when that did not help last time: then it goes to the lane. */
export function setDown(at: V3, yaw: number, radius: number, again = false, sim: Sim | null = null): { x: number; z: number; yaw: number } {
  loose = !sim ? [] : sim.props.flatMap(({ def, body }, i): [number, number, number][] => { if (!body || sim.grip.holding(i)) return []; const t = body.translation(); return [[t.x, t.z, Math.max(def.size[0], def.size[2] ?? 0)]]; });
  out = frame.x !== 0 || frame.z !== 0 || Math.max(Math.abs(at[0]), Math.abs(at[2])) > SIZE / 2 - 30; lean = 0.24; if (out) loose.push(...wild(at[0], at[2]));
  const bog = (x: number, z: number) => out && softAt(x + frame.x, z + frame.z) > 0.25, far = bog(at[0], at[2]) ? 54 : 24; // out of the mud, however wide it is
  const half = Math.min(radius, 6.5), spot = (x: number, z: number, from: number) => {
    if (!room(x, z, radius) || !out && Math.hypot(x, z) > 122 || out && damp(x, z) || bog(x, z) || astride(x, z, half)) return null; if (out && onRidge(x + frame.x, z + frame.z) && (groundAt(x, z) > at[1] + 0.5 || onTop(x + frame.x, z + frame.z) >= 0)) return null; // no lift up the rocks
    if (out) { sample(x + frame.x, z + frame.z, 2.5, false); if (here.span < DECK_HALF + radius) return null; } // not under a bridge, nor against its end
    for (let k = 0; k <= 8; k++) for (const s of k % 8 ? [1, -1] : [1]) { const y = from + (s * k * Math.PI) / 8; if (open(x, z, y, half)) return { x, z, yaw: y }; }
    return null;
  };
  if (!again) for (lean = 0.24; lean < (out ? 0.7 : 0.25); lean *= 1.6) for (let d = 0; d <= far; d += 1.5) for (let i = 0; i < (d ? 16 : 1); i++) { const a = (i / 16) * Math.PI * 2, r = spot(at[0] + Math.cos(a) * d, at[2] + Math.sin(a) * d, yaw); if (r) return r; }
  if (out) { const r = roadside(at, yaw); if (r) return r; }
  lean = 0.24; const lane = CIRCUIT.map(([x, z], i) => ({ x, z, i, d: Math.hypot(x - at[0], z - at[2]) })).sort((p, q) => p.d - q.d);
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
  const engines = sim.engines, drive = engines.filter(e => e.part.channel === 'drive'), turns = (d: Drive, n: number) => { const e = driving(m, d, n).effect(n); return sim.wheels.some(w => Math.abs(e[w.node]) > 1e-6) || m.parts.some(p => defOf(p).prop && Math.abs(e[m.shaft(p.uid, 0)]) > 1e-6); };
  const under = stuckOn(sim); if (under) return `The ${under} is caught underneath. ⌫ sets you down beside it`;
  if (!engines.length) return 'It has no engine yet. Add one from Engines or Electric';
  if (!drive.length) return `Nothing answers to W. Its ${defOf(engines[0].part).name.toLowerCase()} is set to ${KEY_NAMES[engines[0].part.channel]}`;
  if (m.notes[0]) { const p = m.parts.find(q => q.uid === m.notes[0].uid); return `${p ? `${defOf(p).name}: ` : ''}${m.notes[0].text.replace(', where the yellow lines are', '. The bench shows where')}`; }
  if (sim.flaps.length && drive.some(e => turns(sim.drive!, e.node))) return 'It needs a clear run to take off. ⌫ puts it back on the bench';
  if (!drive.some(e => turns(sim.drive!, e.node))) return 'The engine is not joined to any wheel or propeller yet';
  if (noseUp(sim)) return 'Its front wheels are in the air, so it cannot steer. Put Ballast on the nose';
  const soft = mudSays(sim, feetOf(sim), 1, 0); if (soft?.bad) return soft.text;
  return 'Perhaps it is stuck, or needs a smaller gear driving a bigger one. ⌫ turns it towards open ground';
}
/** What an engine on R / F, T / G or Y / H moves, for the hints while driving. */
export function whatItMoves(sim: Sim, node: number): string {
  const m = sim.m!, e = driving(m, sim.drive!, node).effect(node), on = (n: number) => Math.abs(e[n] ?? 0) > 1e-6, j = m.joints.find(q => q.node >= 0 && on(q.node) && (q.kind === 'turn' || q.kind === 'slide'));
  if (m.parts.some(p => defOf(p).prop && on(m.shaft(p.uid, 0)))) return 'propeller';
  if (sim.works.lines.some(l => l.node >= 0 && on(l.node))) return 'winch';
  const k = m.racks.find(r => on(r.node)); if (k && !j) { if (!k.dir[1]) return 'slide out, in'; return (sim.engines.find(q => q.node === node)?.sign ?? 1) * e[k.node] * k.c * (k.b === m.main ? -1 : 1) > 0 ? 'raise, lower' : 'lower, raise'; }
  return !j ? 'motor' : j.kind === 'slide' ? 'push, pull' : Math.abs(j.dir[1]) === 1 ? ((sim.engines.find(q => q.node === node)?.sign ?? 1) * (e[j.node] ?? 0) * j.dir[1] > 0 ? 'swing left, right' : 'swing right, left') : 'raise, lower';
}
