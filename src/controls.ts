import type { Channel } from './build.ts';
import { defOf } from './build.ts';
import type { Sim } from './sim.ts';

/** What to call each pair of keys, or single key, on the bench and in the meadow. */
export const KEY_NAMES: Record<Channel, string> = { drive: 'W / S', a: 'R / F', b: 'T / G', c: 'Y / H', on: 'Always on', steer: 'A / D', v: 'V', x: 'X', z: 'Z' };
export type Hint = [string, string];

const clutchText = (sim: Sim, channel: Channel) => {
  const all = sim.m!.parts.filter(p => defOf(p).clutch && p.channel === channel), joined = all.filter(p => sim.drive!.clutches.get(p.uid)).length;
  return `${all.length > 1 ? 'clutches' : 'clutch'} ${joined === all.length ? 'joined' : joined ? 'swapped' : 'open'}`;
};
/** Adds servos and clutches to the hints shown while driving, or brings those already there up to date. */
export function jointHints(sim: Sim, hints: Hint[]): Hint[] {
  const out = [...hints], set = (key: string, what: string, over: boolean) => { const old = out.find(h => h[0] === key); if (!old) out.push([key, what]); else if (over) out[out.indexOf(old)] = [key, what]; };
  for (const j of sim.joints) if (j.j.kind === 'servo') set(KEY_NAMES[j.j.part.channel].replace(' /', ''), j.j.part.channel === 'steer' && sim.wheels.some(w => w.steered) ? 'steer' : 'servo', false);
  for (const p of sim.m!.parts) if (defOf(p).clutch) set(KEY_NAMES[p.channel], clutchText(sim, p.channel), true);
  return out;
}
/** True when an engine that should turn cannot, because the clutches now join shafts that disagree. */
export const seized = (sim: Sim) => sim.engines.some(e => sim.drive!.N[e.node].every(x => Math.abs(x) < 1e-7));
