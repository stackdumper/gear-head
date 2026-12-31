import type { Figures } from './power.ts';
import { curves, figures } from './power.ts';
import { PART_LIST } from './parts.ts';
import { drawsOn, needs } from './battery.ts';
import { h } from './ui.ts';

const thousands = (n: number) => n.toLocaleString('en-US');
const ROWS: [keyof Figures, string, string][] = [['hp', 'Power', 'hp'], ['nm', 'Torque', 'N m'], ['rpm', 'Top speed', 'RPM'], ['kg', 'Weight', 'kg']];
/** One line for the tray. */
export const inShort = (id: string) => { const f = figures(id); return ROWS.map(([k, , unit]) => `${thousands(f[k])} ${unit}`).join('   ') + (drawsOn({ id }) ? `   ${needs(id)}` : ''); };
let most: Figures | null = null;
/** Each figure with a bar beside it, as long as it is among all the engines. The bars follow the square root, or the small ones would vanish. */
export function engineCard(id: string, full = true): HTMLElement {
  if (!most) { const all = PART_LIST.filter(p => p.engine).map(p => figures(p.id)); most = { hp: 0, nm: 0, rpm: 0, kg: 0 }; for (const [k] of ROWS) most[k] = Math.max(...all.map(f => f[k])); }
  const f = figures(id, full), { torque, power } = curves(id, full), W = 196, H = 46, path = (l: number[]) => l.map((y, i) => `${i ? 'L' : 'M'}${((i / (l.length - 1)) * W).toFixed(1)} ${(H - y * (H - 5) - 1).toFixed(1)}`).join('');
  const chart = h('div', { title: 'From standstill on the left to top speed on the right' });
  chart.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" class="mt-6 mb-2 block w-full border-b-2 border-ink" aria-label="Torque and power from standstill to top speed"><path d="${path(torque)}" class="fill-none stroke-torque stroke-[2.5]"/><path d="${path(power)}" class="fill-none stroke-power stroke-[2.5]"/></svg>`;
  return h('div', { className: 'mb-6 rounded-box bg-paper px-9 pt-6 pb-7' }, ...ROWS.map(([k, name, unit]) => { const bar = h('i', {}); bar.style.width = `${Math.sqrt(f[k] / most![k]) * 100}%`; return h('div', { className: 'grid grid-cols-[62px_1fr_72px] items-center gap-7' }, h('span', {}, name), h('span', { className: 'gauge' }, bar), h('b', { className: 'text-right text-md whitespace-nowrap tabular-nums' }, `${thousands(f[k])} ${unit}`)); }),
    chart, h('small', { className: 'block leading-small' }, h('em', { className: 'font-bold text-torque-text not-italic' }, 'Torque'), ' and ', h('em', { className: 'font-bold text-power-text not-italic' }, 'power'), ` from standstill to top speed, at the shaft. ${full ? 'Set to Full. Steady is slower, for cranes, winches and mills.' : 'Set to Steady: slow and even, for cranes, winches and mills. Full gives all it has.'}`));
}
