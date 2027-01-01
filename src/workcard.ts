import type { Part } from './build.ts';
import { defOf } from './build.ts';
import { massOf } from './balance.ts';
import { KEY_NAMES } from './controls.ts';
import type { Drive, Machine } from './drivetrain.ts';
import { rated } from './power.ts';
import type { Sim } from './sim.ts';
import { GRAVITY } from './sim.ts';
import { power, weight } from './units.ts';
import { h } from './ui.ts';
import type { Aim } from './works.ts';
import { tonnes } from './works.ts';
import { DRUM_R, JAWS, PISTON, ROPE, SLACK, WINCH, travelOf } from './workparts.ts';
import { STRENGTH } from './cargo.ts';

const line = (name: string, value: string) => h('div', { className: 'flex justify-between gap-7' }, h('span', {}, name), h('b', { className: 'text-md whitespace-nowrap tabular-nums' }, value));
const card = (says: string, ...kids: HTMLElement[]) => h('div', { className: 'mb-6 rounded-box bg-paper px-9 pt-6 pb-7' }, ...kids, h('small', { className: 'mt-4 block leading-small' }, says));
const pace = (v: number) => `${v < 9.95 ? v.toFixed(1) : Math.round(v)} studs/s`;

/** What a drum pulls with and how fast it winds, for the engine that turns it. */
export function drumFigures(m: Machine, D: Drive, p: Part): { engine: Part; slower: number; pull: number; pace: number; worm: boolean } | null {
  const n = m.shaft(p.uid, 0); let best: ReturnType<typeof drumFigures> = null;
  for (const e of m.parts) if (defOf(e).engine) {
    const i = m.shaft(e.uid, 0), x = D.effect(i), k = Math.abs(x[n] / (x[i] || 1)); if (!x[i] || k < 1e-5) continue; const r = { part: e, road: e.tune !== 1 }, q = rated(r), pull = q.torque / k / DRUM_R; if (best && best.pull > pull) continue;
    best = { engine: e, slower: 1 / k, pull, pace: q.speed * k * DRUM_R, worm: m.constraints.some(c => c.worm !== undefined) };
  }
  return best;
}
/** What these parts can do, in the machine they are in. Null for all others. */
export function workCard(m: Machine, D: Drive, p: Part): HTMLElement | null {
  const mass = m.parts.reduce((s, q) => s + massOf(q), 0), whole = mass * GRAVITY;
  if (p.id === 'winch') {
    const tied = m.ropes.find(r => r.reel === p), says = tied ? 'The Rope tied to it is its rope. It cannot be hooked onto anything else.' : WINCH.pull > whole * 1.2 ? 'Strong enough to pull this machine out of a bog, or up a steep slope.' : 'This machine is heavier than its pull. Two winches side by side share the work.';
    return card(says, line('Pulls up to', tonnes(WINCH.pull)), line('Winds, unloaded', pace(WINCH.pace)), line('Motor', power(WINCH.pull * WINCH.pace / 4)), line('Its brake holds', tonnes(WINCH.brake)), line('Rope', `${ROPE.most} studs`), line('Machine weighs', weight(mass)));
  }
  if (p.id === 'drum') {
    const f = drumFigures(m, D, p); if (!f) return card('Nothing turns it yet. Put it on the shaft of an engine, with small gears driving big ones in between.', line('Rope', `${ROPE.most} studs`), line('The rope holds', tonnes(ROPE.hold)));
    const says = f.pull > ROPE.hold ? `That is more than a rope holds, so ease off when it turns red.${f.worm ? '' : ' A Worm box keeps the load when the engine stops.'}` : f.pull < 1500 ? 'That is weak. Drive a bigger gear with a smaller one for a slower, stronger pull.' : f.worm ? 'The worm gear holds the load when the engine stops.' : 'When the engine stops, a heavy load can turn it back. A Worm box or a Freewheel prevents that.';
    return card(says, line('Pulls', tonnes(f.pull)), line('Winds, unloaded', pace(f.pace)), line('Turns', `${f.slower >= 10 ? Math.round(f.slower) : +f.slower.toFixed(1)}× slower`), line('The rope holds', tonnes(ROPE.hold)), line('Rope', `${ROPE.most} studs`));
  }
  if (p.id === 'rope') { const t = m.ropes.find(r => r.part === p); if (!t) return null; const long = Math.hypot(...p.to!) * SLACK[p.tune ?? 0]; return card(t.a === t.b ? 'Both ends are on the same piece, so it has nothing to do.' : t.reel ? 'The winch at its end winds it in and out.' : 'Its two ends can come together, but never go further apart than this.', line('Length', `${long.toFixed(1)} studs`), line('Holds', tonnes(ROPE.hold))); }
  if (p.id === 'piston') {
    const j = m.joints.find(q => q.part === p), lifts = j ? Math.min(...[j.a, j.b].map(b => m.bodies[b].reduce((s, q) => s + massOf(q), 0))) * GRAVITY : 0;
    return card(!j ? 'Build something on its yellow face, and it can move it.' : lifts > PISTON.push ? 'Too heavy to lift straight up. Use two side by side, or let it push further out from the hinge.' : 'Beside a hinge it lifts more the further from the hinge it pushes. With a Hinge at both ends it can swing along.', line('Pushes and pulls', tonnes(PISTON.push)), line('Moves, unloaded', pace(PISTON.pace)), line('Travel', `${travelOf(p)} studs`), line('Pump', power(PISTON.push * PISTON.pace / 4)), line('Holds when still', tonnes(PISTON.hold)));
  }
  if (p.id === 'grabber') return card(`A Magnet holds ${tonnes(STRENGTH)}, picks things up from two studs away and lets them dangle when it faces down. These jaws have to touch, but they hold anything, and hold it stiff.`, line('Holds', tonnes(JAWS.hold)), line('Has to be within', '1 stud'), line('Key', KEY_NAMES[p.channel])); return null;
}

/** While driving: what every rope does, and what U would hook onto. */
export class WorkHud {
  private box = h('span', { className: 'sheet absolute right-0 bottom-full mb-8 flex items-center gap-12 px-12 py-6 whitespace-nowrap max-desk:hidden', hidden: true }); private said = '';
  constructor(root: HTMLElement) { root.querySelector('.dash')!.append(this.box); }
  hide() { this.box.hidden = true; this.said = ''; }
  update(sim: Sim, aims: Aim[]) {
    const { works } = sim, rows: string[][] = []; for (const l of works.lines) { if (!l.end) continue; const most = l.kind === 'winch' ? Math.min(WINCH.brake, ROPE.hold * works.strength) : ROPE.hold * Math.min(works.strength, 2.5); if (l.kind === 'rope') continue; rows.push([l.rope ? 'Rope' : `Hooked onto the ${l.end.what}`, `${l.out.toFixed(0)} ${l.out < 1.5 ? 'stud' : 'studs'}`, l.pull < 20 ? 'slack' : `pulls ${tonnes(l.pull)}`, String(Math.round(Math.min(1, l.pull / most) * 20) * 5), l.end.stand && l.pull > works.holds(l.end) * 0.7 ? 'it is giving way' : '']); }
    if (works.free.some(l => !l.end) && !works.hooked.length) { const a = aims[0]; rows.push(a ? [`Hook onto the ${a.end.what}`, a.holds === Infinity ? 'it holds anything' : `it comes down at ${tonnes(a.holds)}`] : ['Nothing in reach of the rope']); }
    for (const r of works.rams.values()) if (r.stuck > 0.3) { rows.push(['The piston is overloaded']); break; }
    for (const j of works.jaws) { const key = KEY_NAMES[j.part.channel], e = j.end ?? works.within(j); if (e) rows.push([j.end ? `Holds the ${e.what}` : `Grab the ${e.what}`, j.end ? j.pull < 20 ? '' : tonnes(j.pull) : '', '', '', j.pull > JAWS.hold * 0.85 ? 'it is slipping' : '', j.end ? '' : key]); }
    const said = rows.slice(0, 3).map(r => r.join('|')).join('#'); if (said === this.said) return; this.said = said; this.box.hidden = !rows.length;
    this.box.replaceChildren(...rows.slice(0, 3).map(r => { const k = r[0].startsWith('Hook onto') ? 'U' : r[5], i = h('i', {}); if (r[3]) i.style.width = `${r[3]}%`; return h('span', { className: 'flex items-center gap-6' }, !!k && h('kbd', {}, k), h('b', {}, r[0]), !!r[1] && h('span', {}, r[1]), !!r[2] && h('span', { className: 'tabular-nums' }, r[2]), !!r[3] && h('span', { className: 'gauge w-50' }, i), !!r[4] && h('b', { className: 'text-alarm' }, r[4])); }));
  }
}
