import type { Part } from './build.ts';
import { KEY_NAMES } from './controls.ts';
import type { Machine } from './drivetrain.ts';
import { Drive } from './drivetrain.ts';
import type { V3 } from './math.ts';
import { add, len } from './math.ts';
import type { Mount } from './mounts.ts';
import { isSight, mountsOf } from './mounts.ts';
import { called } from './parts.ts';
import { h } from './ui.ts';

const line = (name: string, value: string) => h('div', { className: 'flex justify-between gap-7' }, h('span', {}, name), h('b', { className: 'text-md whitespace-nowrap tabular-nums' }, value));
/** What the motors of a gun do with it, in degrees a second: round, and up and down. */
export function paces(o: Mount) {
  let round = 0, up = 0; for (const k of o.movers) { const w = k.turns.reduce((s, t) => add(s, t.w), [0, 0, 0] as V3), v = (len(w) * k.speed * 180) / Math.PI; if (Math.abs(w[1]) > 0.7 * len(w)) round += v; else up += v; } return { round, up };
}
const pace = (v: number) => (v ? `${Math.min(999, Math.round(v))}° a second` : 'no motor');
/** What a Gun sight on the bench has found: the guns it looks after, and what turns them. */
export function sightCard(m: Machine, p: Part): HTMLElement {
  const own = mountsOf(m, new Drive(m)).filter(o => o.sight === p), box = (says: string, ...l: HTMLElement[]) => h('div', { className: 'mb-6 rounded-box bg-paper px-9 pt-6 pb-7' }, ...l, h('small', { className: 'mt-4 block leading-small' }, says));
  if (!own.length && m.parts.some(q => q !== p && isSight(q)) && mountsOf(m, new Drive(m)).length) return box('Another Gun sight looks after the gun already. This one does no harm.');
  if (!own.length) return box('No gun to aim yet. Put this on the piece that holds the gun, or on the turret under it.');
  const rows = own.slice(0, 4).flatMap((o, i) => { const v = paces(o); return [h('div', { className: `font-bold ${i ? 'mt-6' : ''}` }, o.guns.length > 1 ? `${o.guns.length} guns side by side` : called(o.gun.breech.id).replace(/^./, c => c.toUpperCase())), ...(o.movers.length ? [line('Turns, at most', pace(v.round)), line('Rises and falls', pace(v.up))] : [])]; }), keys = [...new Set(own.flatMap(o => o.movers.map(k => k.part.channel)))].filter(c => c === 'a' || c === 'b' || c === 'c').map(c => KEY_NAMES[c]), stiff = own.find(o => !o.movers.length), v = paces(own[0]);
  const says = stiff ? `${stiff.why}. ${stiff.why?.startsWith('Nothing') ? 'The sight still shows where it shoots. To turn it, put it on a Slewing ring with an E-motor.' : ''}` : `${!v.up ? 'To hit near and far, let a motor raise it too. ' : !v.round ? 'To look around, let a motor turn it too. ' : ''}${keys.length ? `${keys.join(' and ')} still move${keys.length > 1 ? '' : 's'} it by hand while you hold them.` : 'It works by itself.'}`; return box(says, ...rows);
}
