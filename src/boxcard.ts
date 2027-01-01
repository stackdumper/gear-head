import { airFacts } from './airfacts.ts';
import { balance } from './balance.ts';
import type { Part } from './build.ts';
import { defOf, dirOf } from './build.ts';
import type { Machine } from './drivetrain.ts';
import { Drive, compile, stripped } from './drivetrain.ts';
import { turning } from './direction.ts';
import { flatOut } from './flow.ts';
import { LOW, NORMAL, boxOf } from './gearbox.ts';
import type { V3 } from './math.ts';
import { ratioOf } from './parts.ts';
import type { Step } from './toughness.ts';
import { STEPS, TOUGH } from './toughness.ts';
import { fact, h, meter } from './panel.ts';
import { KG, SPEED, torque } from './units.ts';

const round = (x: number) => String(+x.toFixed(x < 10 ? 2 : 1));
/** "3 : 1" is three turns in for one out. */
export const asRatio = (r: number) => (Math.abs(r) > 1.0001 ? `1 : ${round(Math.abs(r))}` : `${round(1 / Math.abs(r))} : 1`);
const names = (id: string) => { const b = boxOf({ id })!; return b.by === 'low' ? ['Low', 'Normal'] : b.gears.map((_, i) => String(i + 1)); };
/** One line for the tray. */
export const boxInShort = (id: string) => { const b = boxOf({ id })!; return [b.by === 'low' ? 'Low and normal' : `${b.back ? 'R and ' : ''}${b.gears.length} gears`, `${asRatio(b.gears[0])} to ${asRatio(b.gears.at(-1)!)}`, `takes ${torque(b.hold)}`, `${Math.round(defOf({ id }).mass * KG)} kg`].join('   '); };
/** The same for a box that turns a corner. */
export const cornerInShort = (id: string) => `takes ${torque(defOf({ id }).corner!)}   ${Math.round(defOf({ id }).mass * KG)} kg`;

export interface BoxFacts { /** top speed in every gear, slowest first; empty when nothing says so yet */ speeds: number[]; /** the most turning force the engines can bring to its near end */ gets: number }
/** What this box does in this machine. */
export function boxFacts(parts: Part[], p: Part): BoxFacts {
  const m = compile(parts), D = new Drive(m), seat = parts.find(q => q.id === 'seat'), fwd: V3 = seat ? dirOf(seat) : [1, 0, 0], b = balance(parts, q => !!m.nodes[m.shaft(q.uid, 0)]?.loose), runs = turning(m, D, fwd, b.at);
  const apart: Machine = compile(parts, new Set([stripped(p.uid)])), E = new Drive(apart), near = flatOut(apart, E, turning(apart, E, fwd, b.at))[apart.shaft(p.uid, 0)]; // with nothing passed on, only the engines before it are left
  const each = (r: number) => airFacts(m, D, runs, b, fwd, r).top?.each ?? []; let speeds = boxOf(p)!.by === 'low' ? [LOW, NORMAL].map(r => Math.max(0, ...each(r))) : each(NORMAL); if (!speeds.some(v => v > 1)) speeds = []; return { speeds, gets: near?.pull ?? 0 };
}
/** The gears with what each does, what the box takes, and what it gets. */
export function boxCard(p: Part, { speeds, gets }: BoxFacts, step: Step): HTMLElement {
  const b = boxOf(p)!, list = [...b.gears.map((r, i) => ({ name: names(p.id)[i], r, v: speeds[i] })), ...(b.back ? [{ name: 'R', r: ratioOf(b, 0), v: undefined }] : [])], top = Math.max(...speeds, 1), holds = b.hold * TOUGH[step === 'off' ? 'sturdy' : step].boxes, over = gets > holds;
  const row = ({ name, r, v }: (typeof list)[number]) => h('div', { className: 'grid min-h-22 grid-cols-[46px_66px_1fr_26px] items-center gap-6 border-b border-hair/70' }, h('b', { className: 'text-sm' }, name), h('span', { className: 'val' }, asRatio(r)), speeds.length ? meter(v ? v / top : 0, v ? '' : 'invisible').e : h('span', {}), h('b', { className: 'val text-right' }, v ? String(Math.round(v * SPEED.each)) : ''));
  return h('div', { className: 'facts' }, ...list.map(row), fact('Takes', torque(holds)),
    h('p', { className: 'says' }, `${step === 'off' ? 'That is on Sturdy. Now nothing breaks.' : `That is on ${STEPS.find(s => s[0] === step)![1]}.`} ${asRatio(b.gears[0])} means ${round(1 / b.gears[0])} turns in for one out: slower, but stronger.${speeds.length ? ` The bars show the top speed in each gear, in ${SPEED.name}.` : ''}`),
    ...(gets > 1 ? [h('p', { className: `says ${over ? 'font-semibold text-alarm' : ''}` }, over ? `Your engines bring up to ${torque(gets)}: too much. Choose a stronger one, or put it before the gears that slow things down.` : `Your engines bring up to ${torque(gets)}, so it holds.`)] : []));
}
