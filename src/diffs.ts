import { balance } from './balance.ts';
import { defOf } from './build.ts';
import type { Machine } from './drivetrain.ts';
import { isDiff } from './parts.ts';

/** Every shaft that turns with this one through teeth, chains and boxes, without passing through this differential. */
function beyond(m: Machine, from: number, diff: number): Set<number> {
  const out = new Set([from]), queue = [from], own = [0, 1, 2].map(i => m.shaft(diff, i));
  for (let n = queue.pop(); n !== undefined; n = queue.pop()) for (const c of m.constraints)
    if (c.clutch !== diff && !(c.terms.length === 3 && c.terms.every(t => own.includes(t[0]))) && c.terms.some(t => t[0] === n)) for (const [k] of c.terms) if (!out.has(k)) { out.add(k); queue.push(k); }
  return out;
}

/**
 * A differential gives both outputs the same turning force, and that is no more than the weaker one can take. So with an engine on one
 * of its three shafts, something to drive on another and nothing at all on the third, everything runs away through the third.
 * Silent while the machine cannot stand on its wheels yet, because then somebody is still building.
 */
export function diffNotes(m: Machine): Machine['notes'] {
  const diffs = m.parts.filter(p => isDiff(p.id) && !(defOf(p).lock && p.tune)); if (!diffs.length || !m.parts.some(p => defOf(p).engine)) return [];
  const engines = new Set<number>(), work = new Set<number>(), wheels = m.parts.filter(p => defOf(p).wheel && !m.nodes[m.shaft(p.uid, 0)].loose).length;
  for (const p of m.parts) { const d = defOf(p); if (!d.shafts.length) continue; const n = m.shaft(p.uid, 0); if (d.engine) engines.add(n); else if (d.wheel || d.prop || d.joint) work.add(n); }
  for (const k of m.racks) work.add(k.node);
  const holds = new Set([...engines, ...work, ...m.parts.filter(p => p.id === 'worm' || defOf(p).gear?.kind === 'worm').map(p => m.shaft(p.uid, 0))]); // whatever can push back
  if (wheels && (wheels < 3 || balance(m.parts, p => !!m.nodes[m.shaft(p.uid, 0)]?.loose).falls)) return [];
  const reach = new Map(diffs.map(p => [p.uid, [0, 1, 2].map(i => beyond(m, m.shaft(p.uid, i), p.uid))])), across = new Set<number>();
  const out = diffs.flatMap(p => {
    const sides = reach.get(p.uid)!, has = (i: number, what: Set<number>) => [...sides[i]].some(n => what.has(n));
    const bare = [0, 1, 2].filter(i => !has(i, holds)); if (bare.length !== 1) return [];
    const [a, b] = [0, 1, 2].filter(i => i !== bare[0]); if ([...sides[a]].some(n => sides[b].has(n))) return []; // the other two settle each other, so the third shows their difference
    const ways = [[a, b], [b, a]].filter(([from, to]) => has(from, engines) && has(to, work)); if (!ways.length) return [];
    if (ways.some(([from]) => from === 0)) return [{ uid: p.uid, text: `One orange side is free, so all the drive runs away there. Drive something on both sides, or ${defOf(p).lock ? 'lock it' : 'use a Corner box'} to drive just one` }];
    across.add(p.uid); return [{ uid: p.uid, text: 'It sits sideways, so the drive runs away through its free side. Turn it a quarter: the drive goes in at yellow, the wheels go on orange' }];
  });
  // One that lies the same wrong way and hands the drive on to such a differential comes first: the row is put right from the engine outwards.
  const before = diffs.filter(p => !across.has(p.uid) && [[1, 2], [2, 1]].some(([from, to]) => {
    const s = reach.get(p.uid)!, any = (i: number, what: Set<number>) => [...s[i]].some(n => what.has(n)); return any(from, engines) && !any(0, engines) && !any(to, engines) && any(0, work) && [...across].some(u => [1, 2].some(i => s[to].has(m.shaft(u, i))));
  }));
  return [...before.map(p => ({ uid: p.uid, text: 'It sits sideways, and so does the next one, where the drive runs away. Turn both a quarter: the drive goes in at yellow, the wheels go on orange' })), ...out];
}

/**
 * Is another T-box or differential driven by the same shaft as this one, but geared the other way? Then their wheels want to turn at
 * different speeds. One that is driven through this box, or behind an open differential, does not count.
 */
export function unlike(m: Machine, uid: number): boolean {
  const own = [0, 1, 2].map(i => m.shaft(uid, i)), out = new Set([own[0]]), queue = [own[0]];
  for (let n = queue.pop(); n !== undefined; n = queue.pop()) for (const c of m.constraints)
    if (c.terms.length === 2 && c.clutch === undefined && !c.terms.every(t => own.includes(t[0])) && c.terms.some(t => t[0] === n)) for (const [k] of c.terms) if (!out.has(k)) { out.add(k); queue.push(k); }
  const geared = isDiff(m.parts.find(p => p.uid === uid)!.id); return m.parts.some(p => (p.id === 'tee' || p.id === 'heavytee' || isDiff(p.id)) && isDiff(p.id) !== geared && out.has(m.shaft(p.uid, 0)));
}
