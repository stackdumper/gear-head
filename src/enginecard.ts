import type { Figures } from './power.ts';
import { curves, figures } from './power.ts';
import { PART_LIST } from './parts.ts';
import { drawsOn, needs } from './battery.ts';
import { fact, h } from './panel.ts';

const thousands = (n: number) => n.toLocaleString('en-US');
const ROWS: [keyof Figures, string, string][] = [['hp', 'Power', 'hp'], ['nm', 'Torque', 'N m'], ['rpm', 'Top speed', 'RPM'], ['kg', 'Weight', 'kg']];
/** One line for the tray. */
export const inShort = (id: string) => { const f = figures(id); return ROWS.map(([k, , unit]) => `${thousands(f[k])} ${unit}`).join('   ') + (drawsOn({ id }) ? `   ${needs(id)}` : ''); };
let most: Figures | null = null;
/** Each figure with a bar beside it, as long as it is among all the engines. The bars follow the square root, or the small ones would vanish. */
export function engineCard(id: string, full = true): HTMLElement {
  if (!most) { const all = PART_LIST.filter(p => p.engine).map(p => figures(p.id)); most = { hp: 0, nm: 0, rpm: 0, kg: 0 }; for (const [k] of ROWS) most[k] = Math.max(...all.map(f => f[k])); }
  const f = figures(id, full), { torque, power } = curves(id, full), W = 240, H = 48, path = (l: number[]) => l.map((y, i) => `${i ? 'L' : 'M'}${((i / (l.length - 1)) * W).toFixed(1)} ${(H - y * (H - 5) - 1).toFixed(1)}`).join('');
  const chart = h('div', { title: 'From standstill on the left to top speed on the right' });
  chart.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" class="mt-8 block w-full border-b border-text" aria-label="Torque and power from standstill to top speed"><path d="${path(torque)}" class="fill-none stroke-text stroke-2" stroke-dasharray="4 3"/><path d="${path(power)}" class="fill-none stroke-signal stroke-[2.5]"/></svg>`;
  const sign = (name: string, how: string) => h('span', { className: 'flex items-center gap-5 text-xs font-semibold' }, h('i', { className: `w-16 border-t-2 ${how}` }), name);
  return h('div', { className: 'facts' }, ...ROWS.map(([k, name, unit]) => fact(name, `${thousands(f[k])} ${unit}`, Math.sqrt(f[k] / most![k]))), chart, h('div', { className: 'mt-5 flex gap-14' }, sign('Torque', 'border-dashed border-text'), sign('Power', 'border-signal')),
    h('p', { className: 'says' }, `From standstill to top speed, at the shaft. ${full ? 'Set to Full. Steady is slower, for cranes, winches and mills.' : 'Set to Steady: slow and even, for cranes, winches and mills. Full gives all it has.'}`));
}
