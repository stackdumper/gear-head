import { balance } from './balance.ts';
import type { Part, PartSpec } from './build.ts';
import { defOf, halfStuds } from './build.ts';
import type { Machine } from './drivetrain.ts';
import { STUFF, chord, settle } from './mire.ts';
import { isTrack } from './track.ts';
import { TYRES } from './tyres.ts';
import type { Tyre } from './tyres.ts';
import { h } from './ui.ts';
import { weight } from './units.ts';
import { degrees, roomOf } from './wheelroom.ts';

const DEEP = 3; /** units of mass it is judged by while it stands nowhere yet */ const USUAL = 18;
/** How far it goes down in deep mud under a load, as a unit of mass, and how well it holds there against the all-terrain tyre of the same size. */
export function inMud(id: string, load: number): { sinks: number; holds: number } {
  const { r, w, tyre } = defOf({ id }).wheel!, S = STUFF.mud, area = (foot: number) => (z: number) => w * foot * chord(r, z), to = (T: Tyre) => settle(load * 20, S.firm, 0, DEEP, area(T.foot));
  const hold = (T: Tyre) => { const z = to(T); return Math.min(0.92 * Math.max(1, T.mud.hold), S.hold * T.mud.hold + (S.stick * T.mud.stick * area(T.foot)(Math.max(0.1, z))) / Math.max(25, load * 20)) * (1 - 0.18 * Math.min(1, z / r)); }; return { sinks: to(TYRES[tyre]), holds: hold(TYRES[tyre]) / hold(TYRES.all) };
}
export interface WheelFacts { lines: [string, string][]; grip: [string, number][]; best: string; worst: string; more: string }
/** What a wheel is good for, in figures. With a machine and the wheel in it, for the weight it carries there. */
export function wheelFacts(p: PartSpec, m: Machine | null = null): WheelFacts {
  const d = defOf(p), { r, w, tyre } = d.wheel!, T = TYRES[tyre], placed = m && 'uid' in p ? (p as Part) : null, tracked = !!placed && m!.parts.some(isTrack) && m!.tracks.some(t => t.on.some(q => q.uid === placed.uid)), load = (placed && balance(m!.parts).feet.find(f => f.uid === placed.uid)?.load) || 0, on = load > 0.5 ? load : USUAL * Math.max(1, (r / 2.25) ** 2), mud = inMud(p.id, on), pct = (x: number) => Math.round(x * 100);
  const lines: [string, string][] = [['Size', `${+(2 * r).toFixed(1)} × ${+w.toFixed(1)} studs`], ['Weight', weight(d.mass)], ['One turn carries it', `${Math.round(2 * Math.PI * r)} studs`]]; if (load > 0.5) lines.push(['It carries', weight(load)]);
  if (!tracked) lines.push([`Sinks in deep mud${load > 0.5 ? '' : `, under ${weight(on)}`}`, `${mud.sinks.toFixed(1)} studs`]); const steers = placed && m!.hubOf.get(placed.uid)?.id === 'steer' && halfStuds(placed) ? roomOf(m!, placed) : null; if (steers) lines.push(['Steers', `${degrees(steers.turn)}° each way`]);
  return { lines, grip: [['Road', pct(T.holds.earth)], ['Deck', pct(T.holds.hard)], ['Grass', pct(T.holds.grass)], ['Rock', pct(T.holds.rock)], ['Sand', pct(T.holds.sand)], ['Mud', pct(mud.holds)], ['Snow', pct(T.holds.snow)]], best: T.best, worst: T.worst, more: tracked ? 'It runs in a track now, so the track does the gripping.' : '' };
}
export function wheelCard(p: PartSpec, m: Machine | null = null): HTMLElement | null {
  if (!defOf(p).wheel) return null; const f = wheelFacts(p, m), row = ([a, b]: [string, string]) => h('div', { className: 'flex justify-between gap-7' }, h('span', {}, a), h('b', { className: 'text-md whitespace-nowrap tabular-nums' }, b)), say = (a: string, b: string) => h('div', {}, h('b', {}, `${a} `), b);
  return h('div', { className: 'wheelcard mb-6 rounded-box bg-paper px-9 pt-6 pb-7' }, say('Best:', f.best), say('Worst:', f.worst), h('div', { className: 'mt-4' }, ...f.lines.map(row)), ...(defOf(p).wheel!.tyre === 'all' ? [] : [h('small', { className: 'mt-4 block leading-small' }, 'Grip, in % of the All-terrain tyre'), h('div', { className: 'flex flex-wrap gap-x-10' }, ...f.grip.map(([a, b]) => h('span', { className: 'whitespace-nowrap' }, `${a} `, h('b', { className: 'tabular-nums' }, String(b)))))]), f.more ? h('small', { className: 'mt-4 block leading-small' }, f.more) : '');
}
