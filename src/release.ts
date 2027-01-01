import type { Channel, Part } from './build.ts';
import { cells, defOf, dirOf } from './build.ts';
import type { Machine } from './drivetrain.ts';
import { compile, pair } from './drivetrain.ts';
import { onRocket } from './follow.ts';
import { WAITS } from './gunparts.ts';
import type { V3 } from './math.ts';
import { add, key } from './math.ts';
import { isWarhead } from './rocketparts.ts';
import type { Sim } from './sim.ts';
import { frame } from './world.ts';
import { apart } from './round.ts';

/**
 * A Release is an ordinary solid part. What touches its yellow face is held just as firmly as by any other part, until the
 * key is pressed: then that one connection counts as gone, like one that gave way, and the machine goes on in the pieces that are left.
 */
export const waitOf = (p: { tune?: number }) => WAITS[p.tune ?? 0] ?? 0;
/** The part a Release holds on to, or none. */
export function heldBy(parts: Part[], p: Part): Part | null { const at = key(add(p.pos, dirOf(p))); return parts.find(q => q !== p && defOf(q).layer === 'solid' && cells(q).some(c => key(c) === at)) ?? null; }

export class Releases {
  /** Those that still hold something. */ list: { part: Part; held: Part }[] = []; /** seconds until each lets go, once its key was pressed */ waits = new Map<number, number>();
  /** Where something came loose, since somebody last looked. */ news: V3[] = [];
  /** What was let go, from where, and for how long it has been on its way. */ private thrown: { uid: number; x: number; z: number; age: number }[] = [];
  private sim: Sim;
  constructor(sim: Sim) { this.sim = sim; }
  fit(m: Machine) { this.list = m.parts.filter(p => p.id === 'release').flatMap(part => { const held = heldBy(m.parts, part); return held && !this.sim.cuts.has(pair(part.uid, held.uid)) ? [{ part, held }] : []; }); }
  /** The key of this channel was pressed. Says how many will let go. */
  press(channel: Channel) { let n = 0; for (const r of this.list) if (r.part.channel === channel && !this.waits.has(r.part.uid)) { this.waits.set(r.part.uid, waitOf(r.part)); n++; } return n; }
  /** These let go without their key. */
  free(list: number[]) { for (const r of this.list) if (list.includes(r.part.uid) && !this.waits.has(r.part.uid)) this.waits.set(r.part.uid, waitOf(r.part)); }
  /** Before a step. */
  tick(H: number) {
    if (!this.waits.size || !this.sim.m) return; const { sim } = this, go: Part[] = [];
    for (const [u, t] of this.waits) { if (t > 0) { this.waits.set(u, t - H); continue; } this.waits.delete(u); const r = this.list.find(q => q.part.uid === u); if (!r) continue; sim.cuts.add(pair(u, r.held.uid)); go.push(r.part); this.thrown.push({ uid: r.held.uid, x: 0, z: 0, age: -1 }); }
    if (!go.length) return;
    for (const p of go) { const i = sim.m!.bodyOf.get(p.uid)!, o = sim.pose(i), d = dirOf(p); this.news.push(place(o, [p.pos[0] + d[0] * 0.6, p.pos[1] + 0.5 + d[1] * 0.6, p.pos[2] + d[2] * 0.6])); }
    sim.reform(compile(sim.m!.parts, sim.cuts));
  }
  /** Calls out how far something flew, once it has come down; not for a stage that a rocket dropped on its way. `dt` is the time since the last call. */
  landed(dt: number): number | null {
    let out: number | null = null; const { sim } = this, whole = this.thrown.length ? sim.whole() : [], stages = this.thrown.length > 0 && onRocket(sim);
    this.thrown = this.thrown.filter(t => { const i = sim.m!.bodyOf.get(t.uid); if (i === undefined || whole[i] || stages && !sim.m!.bodies[i].some(p => isWarhead(p.id))) return false; const b = sim.bodies[i], p = b.translation(), v = b.linvel(), x = p.x + frame.x, z = p.z + frame.z; if (t.age < 0) { t.x = x; t.z = z; } t.age = Math.max(0, t.age) + dt; if (t.age < 1 || Math.hypot(v.x, v.y, v.z) > 2.5 && t.age < 12) return true; out = Math.max(out ?? 0, apart(x, z, t.x, t.z)); return false; }); return out;
  }
}
const place = (o: { p: V3; q: [number, number, number, number] }, l: V3): V3 => { const [x, y, z, w] = o.q, t: V3 = [2 * (y * l[2] - z * l[1]), 2 * (z * l[0] - x * l[2]), 2 * (x * l[1] - y * l[0])]; return [o.p[0] + l[0] + w * t[0] + y * t[2] - z * t[1], o.p[1] + l[1] + w * t[1] + z * t[0] - x * t[2], o.p[2] + l[2] + w * t[2] + x * t[1] - y * t[0]]; };

/** Advice about releases. Something held still by one only for now is not stuck, so that advice goes. */
export function letGoNotes(m: Machine, cuts?: Set<string>) {
  const all = m.parts.filter(p => p.id === 'release'); if (!all.length || cuts?.size) return; const open = new Set<string>(), holds: { part: Part; held: Part }[] = [];
  for (const part of all) { const held = heldBy(m.parts, part); if (!held) { m.notes.push({ uid: part.uid, text: 'Nothing is on the yellow face, so it has nothing to let go of' }); continue; } open.add(pair(part.uid, held.uid)); holds.push({ part, held }); }
  if (!holds.length) return; const after = compile(m.parts, open);
  for (const { part, held } of holds) if (after.bodyOf.get(part.uid) === after.bodyOf.get(held.uid)) m.notes.push({ uid: part.uid, text: `The ${defOf(held).name.toLowerCase()} on it is also joined to the rest somewhere else, so it will not come off` });
  m.notes = m.notes.filter(n => !/so it is stuck|so it cannot squeeze/.test(n.text) || after.notes.some(a => a.uid === n.uid && a.text === n.text));
}
