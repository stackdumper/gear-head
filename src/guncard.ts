import type { Part } from './build.ts';
import { defOf } from './build.ts';
import { massOf } from './balance.ts';
import { KEY_NAMES } from './controls.ts';
import type { Machine } from './drivetrain.ts';
import { isBarrel, isGun } from './gunparts.ts';
import { BLAST, gunFigures, gunWith, kindOf } from './guns.ts';
import { comesOff, motorFacts, planOf } from './rocketfacts.ts';
import { advice, like } from './rocketpanel.ts';
import { WARHEADS, isBooster, isMotor, isNozzle, isTank, isWarhead, wideOf } from './rocketparts.ts';
import { CHUTE, STRIKES, burnTime, capacity, thrustOf } from './rockets.ts';
import type { Lever } from './rockets.ts';
import { myMotors } from './follow.ts';
import type { Sim } from './sim.ts';
import { SPEED, push, weight } from './units.ts';
import { h } from './ui.ts';
import { isSight } from './mounts.ts';
import { sightCard } from './sightcard.ts';

const speed = (v: number) => `${v < 9.95 ? (v * SPEED.each).toFixed(1) : Math.round(v * SPEED.each)} ${SPEED.name}`, near = (n: number) => (n >= 100 ? Math.round(n / 10) * 10 : Math.round(n));
const line = (name: string, value: string) => h('div', { className: 'flex justify-between gap-7' }, h('span', {}, name), h('b', { className: 'text-md whitespace-nowrap tabular-nums' }, value)), card = (says: string, ...lines: HTMLElement[]) => h('div', { className: 'mb-6 rounded-box bg-paper px-9 pt-6 pb-7' }, ...lines, h('small', { className: 'mt-4 block leading-small' }, says));
/** What the whole gun does, beside its breech or its barrel; or a rocket motor or a warhead. Null for anything else, or while it is not a gun yet. */
export function gunCard(m: Machine, p: Part): HTMLElement | null {
  if (isSight(p)) return sightCard(m, p);
  if (isMotor(p.id)) return motorCard(m, p); if (isWarhead(p.id)) return warheadCard(m, p); if (isTank(p.id)) return tankCard(p); if (p.id === 'chute') return chuteCard(m);
  if (!isGun(p.id) && !isBarrel(p.id)) return null; const g = gunWith(m, p); if (!g?.length) return null;
  const f = gunFigures(m, g, massOf), deg = Math.round((f.lift * 180) / Math.PI), light = kindOf(g.breech).every, reaches = [line(deg ? `Reaches, at ${deg}°` : 'Reaches, held level', `${near(f.level)} studs`), line(`Farthest, at ${f.best}°`, `${near(f.far)} studs`)], blast = f.blast ? [line('Blast reaches', `${f.blast.toFixed(1)} studs`)] : [];
  if (light) return card(f.steady > 5 ? 'Holding the key pushes so light a machine back hard. More weight or fewer guns helps.' : f.steady > 1.5 ? 'Holding the key pushes this machine back: on wheels that turn freely it may roll away.' : 'This machine hardly notices the kick.',
    line('Fires', `${Math.round(f.rate)} a second`), line('Muzzle speed', speed(f.speed)), line('Kick a second', `${speed(f.steady)} back`), ...reaches, ...blast, line('The gun weighs', weight(f.mass)));
  const says = f.kick > 6 ? 'That is a hard kick for so light a machine: it will throw it about. A smaller charge, more weight or a Recoil slide with a shock absorber helps.' : f.kick > 2.5 ? 'Each shot will rock this machine. Keep the gun low, or soak up the kick with a Recoil slide and a shock absorber.' : 'This machine is heavy enough to take the kick.';
  return card(says, line('Muzzle speed', speed(f.speed)), line('Kick', `${speed(f.kick)} backwards`), ...reaches, ...(g.breech.id === 'breech' ? [] : blast), line('Loads in', `${f.reload.toFixed(1)} s`), line('The gun weighs', weight(f.mass)));
}
const studs = (n: number) => `${near(n)} studs`;
/** A nozzle or a booster: what it gives by itself, and what the rocket it belongs to does with it. */
function motorCard(m: Machine, p: Part) {
  const f = motorFacts(p, m), plan = planOf(m, p), own = [line('Thrust', push(f.thrust)), line('Lifts', weight(f.thrust / 28)), line('Burns for', f.burn > 0 && Number.isFinite(f.burn) ? `${f.burn.toFixed(1)} s` : 'no fuel yet')];
  if (isBooster(p.id)) { const { min, max } = defOf(p).stretch!, more = p.n < max ? p.n + 1 : p.n - 1, q = { ...p, n: more }, way = (a: number, b: number) => `${b > a ? '+' : '−'}${Math.round(Math.abs(b / a - 1) * 100)}%`; if (more >= min) own.push(line(p.n < max ? '1 longer' : '1 shorter', `${way(f.thrust, thrustOf(q))} push, ${way(burnTime(p), burnTime(q))} time`)); const w = wideOf(p), next = [1, 3, 5].find(x => x > w); if (next) own.push(line(`${next} studs thick`, `${+((next / w) ** 2).toFixed(1)} × the push`)); }
  const what = `Lifts about ${like(f.thrust / 28)}, itself included. ` + (isNozzle(p.id) ? f.share > 1 ? `It shares ${weight(f.fuel)} of fuel with ${f.share - 1} other nozzle${f.share > 2 ? 's' : ''}, all at full throttle. ` : f.fuel ? `It drinks from ${weight(f.fuel)} of fuel, at full throttle. Less throttle lasts longer. ` : 'Put a Fuel tank on its yellow end. ' : 'Once it is lit nothing stops it. At the end it burns through its yellow front and lights what touches it there. ');
  return card(what + (plan && f.fuel ? plan.upright ? advice(plan) : '' : ''), ...own, ...(plan && f.fuel ? [line('Pushes', `${plan.lifts.toFixed(1)} × its weight`), ...(plan.lifts > 1 ? [line('Goes', plan.upright ? `${studs(plan.high[1])} up` : `${studs(plan.far[1])} far`)] : [line('Top speed about', speed(plan.fast))])] : []));
}
function tankCard(p: Part) { const fuel = capacity(p); return card('Any nozzle on the same piece drinks from it, through blocks and beams too. A Release keeps the fuel apart. Full tanks burst when they are hit hard, empty ones do not.', line('Fuel', weight(fuel)), line('Full', weight(massOf(p))), line('Empty', weight(massOf(p) - fuel))); }
function chuteCard(m: Machine) { let kg = 0; for (const p of m.parts) kg += massOf(p) - capacity(p); const v = Math.sqrt((kg * 20) / (CHUTE.drag * m.parts.filter(p => p.id === 'chute').length)); return card(v > 14 ? 'A hard landing for so heavy a machine. Put on one or two more.' : 'Put it near the top, so that it comes down the right way up.', line('Comes down at', speed(v)), line('Its key', 'V')); }
function warheadCard(m: Machine, p: Part) {
  const { power } = WARHEADS[p.id];
  return card(comesOff(m, p) ? 'It leaves with its Release, so it goes off somewhere else.' : 'Nothing lets go of this yet: it goes off right here, on the machine. Hold it, or its rocket, with a Release.', line('Blast reaches', `${(BLAST.reach * Math.cbrt(power)).toFixed(1)} studs`), line('Next to a shell', power === 1 ? 'as strong' : `${power} × as strong`), ...(p.tune ? [] : [line('Goes off at', speed(STRIKES))]), line('Its key', KEY_NAMES[p.channel]));
}

/** For every key a rocket answers to: how far its throttle is open, and the fuel behind it. */
function fuels(sim: Sim): { p: Part; title: string; word?: string; full: () => number }[] {
  const r = sim.rockets, out: ReturnType<typeof fuels> = [], motors = myMotors(sim), keys = new Set(motors.map(q => q.part.channel)); for (const k of keys) {
    const own = motors.filter(q => q.part.channel === k), nozzles = own.filter(q => isNozzle(q.part.id)), solids = own.filter(q => isBooster(q.part.id)), groups = new Set(nozzles.map(q => q.group)), mean = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0);
    if (nozzles.length) { const p = nozzles[0].part; if (k === 'a' || k === 'b' || k === 'c') out.push({ p, title: 'Throttle', full: () => r.lever[k as Lever] }); out.push({ p, title: 'Fuel in the tanks', ...(k === 'a' || k === 'b' || k === 'c' ? { word: 'fuel' } : {}), full: () => mean([...groups].map(g => r.left(nozzles.find(q => q.group === g)!.part))) }); }
    if (solids.length) out.push({ p: solids[0].part, title: 'Fuel in the boosters', full: () => mean(solids.map(q => r.left(q.part))) });
  } return out;
}
/** While driving: a little bar for each gun that fills up as it is loaded, and for a rocket how far each throttle is open, the fuel that is left, and how high it is. */
export class GunHud {
  private box = h('span', { className: 'sheet absolute bottom-full left-1/2 mb-8 flex -translate-x-1/2 items-center gap-10 px-12 py-6 whitespace-nowrap', hidden: true }); private bars: HTMLElement[] = []; private tall = h('b', { className: 'tabular-nums', hidden: true }); private keys = '';
  constructor(root: HTMLElement) { root.querySelector('.dash')!.append(this.box); }
  hide() { this.box.hidden = true; this.keys = ''; }
  /** How high a rocket is now, in the same row; nothing on the ground. */
  high(up: number | null, best: number, more = '') { const t = up === null ? '' : `${Math.round(Math.max(0, up))} up${best ? ` · record ${Math.round(best)}` : ''}${more && ` · ${more}`}`; if (this.tall.textContent !== t) { this.tall.textContent = t; if (up !== null) this.box.hidden = false; } if (!this.tall.isConnected && up !== null) this.box.append(this.tall); this.tall.hidden = up === null; }
  update(sim: Sim) {
    // A gun that loads itself in a moment is always ready, so its bar stays full instead of flickering.
    const list = [...sim.guns.list.filter(g => g.length && !g.blocked).map(g => ({ p: g.breech, title: 'Loaded when the bar is full', full: () => (kindOf(g.breech).every ? 1 : sim.guns.loaded(g)) })), ...fuels(sim)].slice(0, 7), keys = list.map(g => `${g.p.uid}${g.p.channel}`).join(); if (keys !== this.keys) {
      this.keys = keys; this.box.hidden = !list.length; this.bars = list.map(() => h('i', {})); this.box.replaceChildren(...list.map((g, i) => h('span', { className: 'flex items-center gap-5', title: g.title }, 'word' in g && g.word ? String(g.word) : h('kbd', {}, KEY_NAMES[g.p.channel]), h('span', { className: 'gauge w-50' }, this.bars[i]))));
    }
    list.forEach((g, i) => { const t = `${Math.round(g.full() * 100)}%`; if (this.bars[i].style.width !== t) this.bars[i].style.width = t; });
  }
}
