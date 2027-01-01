import { airFacts, pace } from './airfacts.ts';
import { balance } from './balance.ts';
import type { Part } from './build.ts';
import { defOf, dirOf } from './build.ts';
import { turning } from './direction.ts';
import type { Drive, Machine } from './drivetrain.ts';
import { clamp } from './math.ts';
import type { V3 } from './math.ts';
import type { Sim } from './sim.ts';
import { halfOf, sidesOf } from './track.ts';
import { TREAD, digsIn, dugIn, pressOf, underTrack } from './treads.ts';
import { GRIP } from './tyre.ts';
import { weight } from './units.ts';

/** What tracks have to say, on the bench and on the way. */
const forward = (parts: Part[]): V3 => { const s = parts.find(p => p.id === 'seat'); return s ? dirOf(s) : [1, 0, 0]; };
/** Grip in a marsh for something that presses this hard for its size, as in footing.ts. */
const marsh = (press: number) => Math.max(0.3, 1 - 0.48 * clamp(press / 4.5, 0.45, 1.7));
/** How much better these tracks hold in a marsh than six wheels under the same weight. */
export function marshGain(m: Machine, t: Machine['tracks'][number], mass: number): number {
  const live = m.tracks.filter(x => !x.why), wheel = marsh(mass / 6 / (1.8 * 1.8 * 0.9)) * GRIP, own = underTrack({ hold: marsh(pressOf(mass / Math.max(1, live.length), t.flat, halfOf(t.part))), drag: 1, dust: '' }).hold * TREAD.grip + dugIn(t.flat * 2 * halfOf(t.part), (mass * 20) / Math.max(1, live.length), digsIn('marsh')) * TREAD.ahead;
  return own / wheel;
}
/** When it pays to have more track on the ground. */
const WIDE = 'Wide or double tracks hold better on grass, sand, mud and snow, most of all under a light machine, but not on rock or wood';
let kept: { of: Machine; top: string | null } | null = null;
/** The figures of a track, for its panel. */
export function trackFacts(p: Part, m: Machine, D: Drive): { big: string; small: string }[] {
  const t = m.tracks.find(x => x.part.uid === p.uid); if (!t) return []; if (t.why) return [{ big: 'Off', small: t.why }];
  const at = balance(m.parts, q => !!m.nodes[m.shaft(q.uid, 0)]?.loose), way = forward(m.parts), gain = marshGain(m, t, at.mass), wheels = t.on.filter(q => defOf(q).wheel).length;
  if (kept?.of !== m) { const top = airFacts(m, D, turning(m, D, way, at.at), at, way).top; kept = { of: m, top: top ? pace(top.speed) : null }; }
  return [
    { big: `${t.length.toFixed(0)} studs long`, small: `round ${wheels} wheel${wheels === 1 ? '' : 's'}${t.on.length > wheels ? ` and ${t.on.length - wheels} gear${t.on.length - wheels === 1 ? '' : 's'}` : ''}, ${t.flat.toFixed(0)} of it flat on the ground. Weighs ${weight(t.mass)}` },
    { big: gain > 1.05 ? `${Math.round((gain - 1) * 100)} % more grip` : 'Grips like wheels', small: `in a marsh, compared with six medium wheels under the same weight. ${WIDE}` },
    ...(kept.top ? [{ big: `About ${kept.top}`, small: 'at the most, on a road' }] : []),
  ];
}

const both = (m: Machine) => { const live = m.tracks.filter(t => !t.why); if (live.length < 2) return null; const s = sidesOf(m, forward(m.parts)); return live.find(t => s[m.tracks.indexOf(t)] < 0) && live.find(t => s[m.tracks.indexOf(t)] > 0) ? live : null; };
/** What to say on the bench when neither brakes nor motors could turn it. */
export function trackNote(m: Machine, D: Drive): { uid: number; text: string } | null {
  if (!both(m) || m.parts.some(p => p.id === 'steer' || (p.id === 'servo' || p.id === 'helm') && p.channel === 'steer' || defOf(p).air?.steers)) return null; const way = forward(m.parts), s = sidesOf(m, way), L = m.tracks[s.findIndex(x => x < 0)], R = m.tracks[s.findIndex(x => x > 0)], a = D.N[m.shaft(L.on[0].uid, 0)], b = D.N[m.shaft(R.on[0].uid, 0)];
  const aa = a.reduce((t, x) => t + x * x, 0), bb = b.reduce((t, x) => t + x * x, 0), ab = a.reduce((t, x, i) => t + x * b[i], 0); if (aa * bb - ab * ab > 1e-6 * aa * bb + 1e-12) return null;
  const lock = m.parts.find(p => p.id === 'lockdiff' && D.clutches.get(p.uid)); return lock ? null : { uid: L.part.uid, text: 'Both tracks sit on one shaft, so it can only go straight. Put a differential between them, or a motor on each side' };
}
/** Whether anybody would notice: both tracks turn as one, and the driver asks for a bend. */
export const stuckStraight = (sim: Sim) => { if (sim.treads.steers !== 'stuck') return null; const lock = sim.m!.parts.find(p => p.id === 'lockdiff'); return lock ? { what: 'The differential is locked, so both tracks turn as one', why: `Press ${lock.channel.toUpperCase()} to unlock it, then A and D brake one side` } : { what: 'Both tracks turn as one', why: 'Put a differential between them, or a motor on each side. Then A and D turn it' }; };
