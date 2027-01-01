import type { Channel } from './build.ts';
import { isNozzle } from './rocketparts.ts';
import { defOf } from './build.ts';
import { Drive } from './drivetrain.ts';
import { DOING, oneWays, reached, runsFree } from './freewheel.ts';
import { LOW } from './gearbox.ts';
import { myMotors } from './follow.ts';
import type { Sim } from './sim.ts';

/** What to call each pair of keys, or single key, on the bench and in the meadow. */
export const KEY_NAMES: Record<Channel, string> = { drive: 'W / S', a: 'R / F', b: 'T / G', c: 'Y / H', on: 'Always on', steer: 'A / D', v: 'V', x: 'X', z: 'Z', fire: 'Enter' };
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
/** What is told only as long as it is so. */
const LEVER = 'throttle up, down', PASSING = new Set(['light booster', 'parachute', 'let go', LEVER, 'rocket throttle', 'tilt the nozzle', 'lean that way']);
/** Adds servos, clutches and gearboxes to the hints shown while driving, or brings those already there up to date. */
/** What the keys do for a rocket: each throttle, boosters that are not lit yet, and parachutes. */
function rocketHints(sim: Sim, also: (key: string, what: string) => void) {
  const r = sim.rockets, motors = myMotors(sim); for (const { part: p } of motors) if (isNozzle(p.id)) also(KEY_NAMES[p.channel].replace(' /', ''), p.channel === 'on' ? '' : p.channel === 'drive' ? 'rocket throttle' : LEVER); else if (!r.lit.has(p.uid) && r.has(p) > 0) also(KEY_NAMES[p.channel], 'light booster');
  if (r.chutes.some(p => !r.open.has(p.uid))) also('V', 'parachute'); const swings = motors.filter(q => q.part.tune && isNozzle(q.part.id)); if (r.turner === 'pilot') also('W A S D', 'high up: turn the nose'); else if (swings.length) also('W A S D', swings.some(q => q.part.tune === 2) ? 'tilt the nozzle' : 'lean that way');
}
export function jointHints(sim: Sim, hints: Hint[]): Hint[] {
  const out = hints.map((x): Hint => [...x]), set = (key: string, what: string, over: boolean) => { const old = out.find(h => h[0] === key); if (!old) out.push([key, what]); else if (over) out[out.indexOf(old)] = [key, what]; };
  for (const h of out) h[1] = h[1].split(/, (?!down)/).filter(w => !PASSING.has(w)).join(', '); // told again below, as long as it is so
  for (let i = out.length - 1; i >= 0; i--) if (!out[i][1]) out.splice(i, 1);
  for (const j of sim.joints) if (j.j.kind === 'servo') set(KEY_NAMES[j.j.part.channel].replace(' /', ''), j.j.part.channel === 'steer' && sim.wheels.some(w => w.steered) ? 'steer' : 'servo', false);
  for (const h of sim.helms) set(KEY_NAMES[h.part.channel].replace(' /', ''), h.gain ? 'steer' : 'turn and back', false);
  for (const p of sim.m!.parts) if (defOf(p).clutch || defOf(p).box?.by === 'low') set(KEY_NAMES[p.channel], clutchText(sim, p.channel), true);
  const also = (key: string, what: string) => { const old = out.find(h => h[0] === key); if (!old) out.push([key, what]); else if (!`, ${old[1]}, `.includes(`, ${what}, `)) old[1] += `, ${what}`; }; // guns may share a key with a clutch
  for (const x of sim.guns.list) if (x.length && !x.blocked) also(KEY_NAMES[x.breech.channel], 'fire'); for (const x of sim.releases.list) also(KEY_NAMES[x.part.channel], 'let go'); rocketHints(sim, also); for (const x of sim.rockets.heads) also(KEY_NAMES[x.channel], 'set off');
  for (const p of sim.m!.parts) if (p.id === 'winch' || p.id === 'piston') { const turned = p.spin === 'ccw'; also(KEY_NAMES[p.channel].replace(' /', ''), p.id === 'winch' ? turned ? 'let out, wind in' : 'wind in, let out' : turned ? 'piston in, out' : 'piston out, in'); }
  for (const j of sim.works.jaws) { const key = KEY_NAMES[j.part.channel], old = out.find(h => h[0] === key), held = sim.works.jaws.some(q => q.part.channel === j.part.channel && q.end); if (old) old[1] = old[1].split(', ').filter(w => w !== 'grab' && w !== 'open the grabber').join(', '); const says = held ? 'open the grabber' : 'grab'; if (!old) out.push([key, says]); else old[1] += `${old[1] ? ', ' : ''}${says}`; }
  if (sim.works.free.length) set('U', sim.works.hooked.length ? 'let go of the rope' : 'hook the rope on', true);
  const g = sim.shifter.shown(); if (g?.names.length) set('Q E', g.self ? `take over (${g.says})` : `gear ${g.says}`, true);
  const last = (h: Hint) => +['K', 'L', '⌫'].includes(h[0]); return out.sort((a, b) => last(a) - last(b)); // what every machine has comes last
}
/** Pairs of keys that do the same stand side by side, with the words once. */
export function together(hints: Hint[]): { keys: string[]; what: string }[] {
  const out: { keys: string[]; what: string }[] = [], pair = (k: string) => k.split(' ').length === 2;
  for (const [key, what] of hints) { const o = pair(key) && out.find(q => q.what === what && pair(q.keys[0])); if (o) o.keys.push(key); else out.push({ keys: [key], what }); } return out;
}
/** What goes first when there is no room for all: what is the same for every machine, or can be found again without its key. */
const LATER = ['6', 'Right-click', 'Tab', 'K', 'Shift', '5', 'Click', '1 2 3 4'];
/** The few keys worth showing all the time: what this machine can do now, without what every machine has and without the gears, which stand beside the speed. In the order they came in. */
export function atHand(hints: Hint[], most = 6): { keys: string[]; what: string }[] {
  const all = together(hints.filter(([k, what]) => k !== 'L' && k !== '⌫' && !(k === 'Q E' && /^(gear |take over)/.test(what)))), late = (o: { keys: string[] }) => LATER.indexOf(o.keys[0]);
  while (all.length > most) { const l = all.map(late).filter(i => i >= 0); all.splice(l.length ? all.findIndex(o => late(o) === Math.min(...l)) : all.length - 1, 1); } return all;
}
/** Keys that work with any machine on the move. */
export const ALWAYS: Hint[] = [['M', 'map'], ['I', 'readouts'], ['P', 'picture'], ['N', 'afternoon, dusk'], ['Space', 'back to bench']];
/** True when an engine that should turn cannot, because the clutches now join shafts that disagree. */
export const seized = (sim: Sim) => {
  let D = sim.drive!; if (sim.closing.size) { const was = D; D = new Drive(sim.m!); for (const [k, v] of was.clutches) D.clutches.set(k, v || sim.closing.has(k)); D.solid = new Set([...was.solid, ...sim.closing.keys()]); for (const [k, v] of was.gears) D.gears.set(k, v); D.rebuild(); }
  const ways = oneWays(sim.m!); if (ways.length) { D = D.copy(); D.loosen(); for (const f of ways) if (f.stop) D.clutches.set(f.part.uid, false); D.rebuild(); } // one that drives, or that holds a shaft on purpose, is no jam
  return sim.engines.some(e => D.N[e.node].every(x => Math.abs(x) < 1e-7));
};
