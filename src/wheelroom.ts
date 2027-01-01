import type { Part } from './build.ts';
import { cells, defOf, dirOf, halfStuds, midOf } from './build.ts';
import type { Machine } from './drivetrain.ts';
import type { V3 } from './math.ts';
import { ROTS, axisOf } from './math.ts';
import { called } from './parts.ts';
import { HUB } from './tyre.ts';

/**
 * Broad wheels are large enough to swing into the machine that carries them. So each finds out how far it can turn and rise on its hub before its tyre
 * rubs on something, and goes no further: steering stops there, and so does the spring. The old wheels are left as they were.
 */
export interface Room { /** radians each way */ turn: number; /** studs upwards */ lift: number; /** what it would touch first */ by: Part | null }
const MOST = 0.6, STEP = 0.025;
let kept = new WeakMap<Part[], Map<number, Room>>();

export function roomOf(m: Pick<Machine, 'parts' | 'hubOf'>, w: Part): Room {
  const all = kept.get(m.parts) ?? kept.set(m.parts, new Map()).get(m.parts)!, had = all.get(w.uid); if (had) return had;
  const room: Room = { turn: MOST, lift: HUB.reach, by: null }, hub = m.hubOf.get(w.uid); all.set(w.uid, room); if (!hub || !halfStuds(w)) return room;
  const { r, w: wide } = defOf(w).wheel!, a = axisOf(dirOf(w)), o = ROTS[hub.rot][0], pivot: V3 = [hub.pos[0] + o[0] * 0.4, hub.pos[1], hub.pos[2] + o[2] * 0.4], mid = midOf(w), from: V3 = [mid[0] - pivot[0], mid[1] - pivot[1], mid[2] - pivot[2]], far = r + wide + 1.5;
  const near: { c: V3; p: Part; /** half its size */ e: number }[] = [];
  for (const p of m.parts) {
    const d = defOf(p); if (p === hub || p === w || m.hubOf.get(p.uid) === hub) continue;
    if (d.layer === 'solid') { for (const c of cells(p)) if (Math.hypot(c[0] - mid[0], c[1] - mid[1], c[2] - mid[2]) < far) near.push({ c, p, e: 0.38 }); continue; }
    if (!d.wheel || axisOf(dirOf(p)) !== a) continue; const other = m.hubOf.get(p.uid); if (hub.id === 'steer' && other?.id === 'steer' && other.pos[a] === hub.pos[a]) continue; // these swing along with it
    const q = midOf(p); if (Math.hypot(q[0] - mid[0], q[1] - mid[1], q[2] - mid[2]) > far + d.wheel.r) continue;
    for (const s of [-1, 1]) for (let i = 0; i < 24; i++) { const t = (i / 24) * Math.PI * 2, c: V3 = [...q]; c[a] += (s * d.wheel.w) / 2; c[a === 0 ? 2 : 0] += Math.cos(t) * d.wheel.r; c[1] += Math.sin(t) * d.wheel.r; near.push({ c, p, e: -0.08 }); }
  }
  const touches = (turn: number, lift: number) => { const C = Math.cos(turn), S = Math.sin(turn); return near.find(({ c, e }) => {
    const x = c[0] - pivot[0], y = c[1] - pivot[1] - lift - from[1], z = c[2] - pivot[2], u = C * x - S * z - from[0], v = S * x + C * z - from[2]; const out = Math.hypot(y, a === 0 ? v : u); return Math.abs(a === 0 ? u : v) < wide * (out < r * 0.5 ? 0.3 : 0.5) + e && out < r + e - 0.03; // the rim is hollow, so what holds the hub may reach into it
  })?.p; };
  for (let l = 0.05; l <= HUB.reach; l += 0.05) { const p = touches(0, l); if (p) { room.lift = Math.max(0.1, l - 0.05); break; } }
  if (hub.id === 'steer') for (let t = STEP; t <= MOST; t += STEP) { const p = touches(t, room.lift * 0.6) ?? touches(-t, room.lift * 0.6); if (p) { room.turn = Math.max(0.02, t - STEP); room.by = p; break; } }
  return room;
}
/** How far the steering goes: all steering hubs hang on one rod, so the wheel with the least room stops them all. */
export const lockOf = (m: Pick<Machine, 'parts' | 'hubOf'>): number => Math.min(MOST, ...m.parts.filter(p => halfStuds(p) && m.hubOf.get(p.uid)?.id === 'steer').map(p => roomOf(m, p).turn));
export const degrees = (x: number) => Math.round((x * 180) / Math.PI);
/** Said on the bench when a broad wheel hardly steers. */
export function roomNotes(m: Pick<Machine, 'parts' | 'hubOf'>): Machine['notes'] {
  const tight = m.parts.filter(p => halfStuds(p) && m.hubOf.get(p.uid)?.id === 'steer').map(p => ({ p, room: roomOf(m, p) })).filter(x => x.room.turn < 0.3).sort((a, b) => a.room.turn - b.room.turn)[0];
  return tight ? [{ uid: tight.p.uid, text: `It steers only ${degrees(tight.room.turn)}° before its tyre rubs on the ${called(tight.room.by!.id)}. Move its hub further out, or take a smaller wheel` }] : [];
}
