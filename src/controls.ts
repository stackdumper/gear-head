import type { Channel } from './build.ts';
import { defOf } from './build.ts';
import { Drive } from './drivetrain.ts';
import { DOING, oneWays, reached, runsFree } from './freewheel.ts';
import { LOW } from './gearbox.ts';
import type { Sim } from './sim.ts';

/** What to call each pair of keys, or single key, on the bench and in the meadow. */
export const KEY_NAMES: Record<Channel, string> = { drive: 'W / S', a: 'R / F', b: 'T / G', c: 'Y / H', on: 'Always on', steer: 'A / D', v: 'V', x: 'X', z: 'Z' };
export type Hint = [string, string];

const clutchText = (sim: Sim, channel: Channel) => {
  const low = sim.m!.parts.filter(p => defOf(p).box?.by === 'low' && p.channel === channel), here = sim.m!.parts.filter(p => defOf(p).clutch && p.channel === channel), all = here.filter(p => !defOf(p).lock && !defOf(p).oneway), ways = here.filter(p => defOf(p).oneway), locks = here.filter(p => defOf(p).lock), joined = all.filter(p => sim.drive!.clutches.get(p.uid)).length;
  return [...(all.length ? [`${all.length > 1 ? 'clutches' : 'clutch'} ${joined === all.length ? 'joined' : joined ? 'swapped' : 'open'}`] : []), ...(locks.length ? [`${locks.length > 1 ? 'differentials' : 'differential'} ${locks.some(p => sim.closing.has(p.uid)) ? 'locking' : sim.locks(locks[0]) ? 'locked' : 'open'}`] : []), ...(ways.length ? [`${ways.length > 1 ? 'freewheels' : 'freewheel'} ${ways.some(p => sim.closing.has(p.uid)) ? 'locking' : sim.locks(ways[0]) ? 'locked' : 'open'}`] : []), ...(low.length ? [`low range ${sim.drive!.gears.get(low[0].uid) === LOW ? 'on' : 'off'}`] : [])].join(', ');
};
/** The state of the differential locks for the readouts, or nothing without any. */
export function lockText(sim: Sim): string | null {
  const locks = sim.m!.parts.filter(p => defOf(p).lock), keys = [...new Set(locks.map(p => p.channel))]; if (!locks.length) return null;
  const on = (k: Channel) => locks.some(p => p.channel === k && sim.locks(p)); return keys.length > 1 ? keys.map(k => `${KEY_NAMES[k]} ${on(k) ? 'on' : 'off'}`).join(', ') : locks.some(p => sim.closing.has(p.uid)) ? 'Locking' : on(keys[0]) ? 'Locked' : 'Open';
}
/** What the freewheels do, for the readouts, or nothing without any. */
export function wayText(sim: Sim): string | null {
  const l = (sim.ways?.list ?? []).map(f => sim.ways!.does(f.part.uid)); if (!l.length) return null; const kinds = [...new Set(l)];
  return kinds.length === 1 ? (l.length > 1 ? `All ${DOING[kinds[0]].toLowerCase()}` : DOING[kinds[0]]) : (['drives', 'free', 'locked', 'locking', 'rests'] as const).filter(k => l.includes(k)).map(k => `${l.filter(x => x === k).length} ${k === 'free' ? 'free' : DOING[k].toLowerCase()}`).join(', ');
}
/** S does nothing because a freewheel lets that engine turn backwards by itself: what to say about it, or nothing. */
export function wayBack(sim: Sim): string | null {
  const m = sim.m!, D = sim.drive!, ways = sim.ways?.list ?? [], ends = [...sim.wheels.map(w => w.node), ...m.parts.filter(p => defOf(p).prop).map(p => m.shaft(p.uid, 0))], drive = sim.engines.filter(e => e.part.channel === 'drive'); if (!ways.length || drive.some(e => !defOf(e.part).engine!.reversible)) return null;
  const held = ways.find(f => f.stop && !D.solid.has(f.part.uid) && drive.some(e => reached(m, D.gears, e.node, 1).has(f.out))); if (held) return 'A freewheel with nothing on its yellow side keeps this shaft from turning back. Take it off to go backwards';
  if (!drive.length || !drive.every(e => runsFree(m, D, e.node, ends))) return null; const keys = [...new Set(ways.filter(f => !f.stop && !sim.locks(f.part) && drive.some(e => reached(m, D.gears, e.node, 1).has(f.into))).map(f => KEY_NAMES[f.part.channel]))];
  return keys.length ? `S does not get through a freewheel. Press ${keys.join(' and ')} to lock ${ways.length > 1 ? 'them' : 'it'}, and the motors drive backwards too` : null;
}
/** Adds servos, clutches and gearboxes to the hints shown while driving, or brings those already there up to date. */
export function jointHints(sim: Sim, hints: Hint[]): Hint[] {
  const out = [...hints], set = (key: string, what: string, over: boolean) => { const old = out.find(h => h[0] === key); if (!old) out.push([key, what]); else if (over) out[out.indexOf(old)] = [key, what]; };
  for (const j of sim.joints) if (j.j.kind === 'servo') set(KEY_NAMES[j.j.part.channel].replace(' /', ''), j.j.part.channel === 'steer' && sim.wheels.some(w => w.steered) ? 'steer' : 'servo', false);
  for (const p of sim.m!.parts) if (defOf(p).clutch || defOf(p).box?.by === 'low') set(KEY_NAMES[p.channel], clutchText(sim, p.channel), true);
  const g = sim.shifter.shown(); if (g?.names.length) set('Q E', g.self ? `take over (${g.says})` : `gear ${g.says}`, true);
  return out;
}
/** True when an engine that should turn cannot, because the clutches now join shafts that disagree. */
export const seized = (sim: Sim) => {
  let D = sim.drive!; if (sim.closing.size) { const was = D; D = new Drive(sim.m!); for (const [k, v] of was.clutches) D.clutches.set(k, v || sim.closing.has(k)); D.solid = new Set([...was.solid, ...sim.closing.keys()]); for (const [k, v] of was.gears) D.gears.set(k, v); D.rebuild(); }
  const ways = oneWays(sim.m!); if (ways.length) { D = D.copy(); D.loosen(); for (const f of ways) if (f.stop) D.clutches.set(f.part.uid, false); D.rebuild(); } // one that drives, or that holds a shaft on purpose, is no jam
  return sim.engines.some(e => D.N[e.node].every(x => Math.abs(x) < 1e-7));
};
