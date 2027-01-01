import * as THREE from 'three';
import type { Machine } from './drivetrain.ts';
import type { V3 } from './math.ts';
import { isMotor, isTank } from './rocketparts.ts';
import type { Plan } from './rocketfacts.ts';
import { planOf } from './rocketfacts.ts';
import { push, weight } from './units.ts';
import { PARTS } from './parts.ts';
import { h } from './panel.ts';
import { meaning, upThere } from './heights.ts';

const studs = (n: number) => `${n >= 100 ? Math.round(n / 10) * 10 : Math.round(n)}`, secs = (s: number) => `${s < 9.95 ? s.toFixed(1) : Math.round(s)} s`;
/** What weighs about that much, in things that people know. */
export function like(mass: number): string {
  const one = PARTS.ballast.mass; return mass < 0.5 * one ? 'a few small parts' : mass < 1.5 * one ? 'a Ballast' : mass < 30 ? `${Math.round(mass / one)} Ballasts` : mass < 60 ? 'a small car' : mass < 120 ? 'a big car' : mass < 250 ? 'a heavy truck' : `${Math.round(mass / 50)} cars`;
}
/** What the plan says in one friendly line. It is advice, and never more than that. */
export function advice(p: Plan): string {
  if (!p.upright && p.rolls) return 'It pushes along the ground, so wheels and a little push are enough.';
  if (p.aside > 0.45) return 'The arrow passes the balance point by, so it will turn to one side. Put the push and the weight in one line.';
  if (!p.upright) return p.lifts > 1 ? 'It points to the side. Let go of it about 40° up and it flies far.' : 'It points to the side, and is too heavy to fly.';
  if (p.lifts < 1) return 'Too heavy to lift itself. A bigger nozzle helps, or one more beside it, or a shorter tank.';
  if (p.lifts < 1.25) return 'It only just lifts itself: fine for hovering, slow for going up.';
  if (p.leans) return p.straight > p.high[1] * 1.15 ? `It wobbles and leans over on its way up. Fins on all four sides, right at the back, would take it to about ${studs(p.straight)} studs.` : 'It leans over a little on its way up. Fins at the back keep it straight.';
  if (p.lifts > 8) return 'That is a wild push for so light a rocket. A longer tank would take it much higher.';
  return 'Ready to go up.';
}
/** While building: what the rocket on the bench will do, and in the picture the ball where its weight is and an arrow along its push. */
export class RocketPanel {
  o = new THREE.Group(); plan: Plan | null = null; private box = h('div', { className: 'plate slip rocketcard', hidden: true }); private side: HTMLElement; private ball: THREE.Object3D; private arrow: THREE.Group; private skin = new THREE.MeshBasicMaterial({ color: '#2f9e5b', depthTest: false, transparent: true, opacity: 0.88 });
  constructor(side: HTMLElement, scene: THREE.Object3D, ball: THREE.Object3D) {
    this.side = side; side.append(this.box); this.ball = ball; this.arrow = new THREE.Group(); const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1, 10).translate(0, 0.5, 0), this.skin), tip = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.8, 16).translate(0, 0.4, 0), this.skin); shaft.name = 'shaft'; tip.name = 'tip'; shaft.renderOrder = tip.renderOrder = 7; this.arrow.add(shaft, tip); this.o.add(this.ball, this.arrow); this.o.visible = false; scene.add(this.o);
  }
  /** The machine on the bench is another one now. */
  show(m: Machine) {
    this.plan = m.parts.some(p => isMotor(p.id)) ? planOf(m) : null; const p = this.plan; this.box.hidden = true; if (!p) { const dry = m.parts.some(q => isMotor(q.id)) ? 'This nozzle has nothing to burn yet. Put a Fuel tank on its yellow end.' : m.parts.some(q => isTank(q.id)) ? 'Now a nozzle: put one on the lower end of the tank.' : ''; if (dry) { this.box.replaceChildren(h('h2', { className: 'text-lg' }, 'Your rocket'), h('p', { className: 'says mt-5' }, dry)); this.box.hidden = false; } return; }
    const many = p.stages.length > 1, row = (name: string, ...v: string[]) => h('div', { className: 'fact' }, h('span', { className: 'lab flex-1' }, name), ...v.map(x => h('b', { className: `val text-right ${v.length > 1 ? 'w-74' : ''} ${name ? '' : 'text-label'}` }, x))), all = many ? 'All' : '';
    this.box.replaceChildren(h('h2', { className: 'mb-4 text-lg' }, p.lifts >= 1 || !p.upright ? 'Your rocket' : 'Your rocket, still too heavy'),
      row('Pushes', `${p.lifts.toFixed(1)} × its weight`), h('p', { className: 'lab mb-4' }, `${push(p.thrust)} for ${weight(p.mass)}`), ...(many ? [row('', '1st stage', all)] : []), row('Burns', ...(many ? [secs(p.burn[0]), secs(p.burn[1])] : [secs(p.burn[0])])),
      ...(p.upright && p.lifts > 1 ? [row('Goes up', ...(many ? [studs(p.high[0]), `${studs(p.high[1])} studs`] : [`${p.leans ? 'about ' : ''}${studs(p.high[1])} studs`]))] : []), ...(!p.upright && p.rolls ? [row('Top speed', `about ${studs(p.fast)}`)] : []), ...(p.lifts > 1 ? [row('Goes far', ...(many ? [studs(p.far[0]), `${studs(p.far[1])} studs`] : [`${studs(p.far[1])} studs`]))] : []), ...(p.hover > 3 && p.lifts < 2.5 ? [row('Hovers', secs(p.hover))] : []), ...(p.upright && p.lifts >= 1.25 ? [row('Can carry', `${weight(p.spare)} more`), h('p', { className: 'lab mb-4' }, `about ${like(p.spare)}, and still leave the ground well`)] : []), ...(p.upright && upThere(p.high[1]) ? [row('Up there', upThere(p.high[1]))] : []), h('p', { className: 'says mt-8 border-t-2 border-text pt-6' }, [advice(p), p.upright ? meaning(p.high[1]) : ''].filter(Boolean).join(' ')));
    this.box.hidden = false; this.ball.position.set(...p.at); const line = this.ball.getObjectByName('line'); if (line) line.visible = false; this.skin.color.set(p.aside > 0.45 && !(p.rolls && !p.upright) ? '#e07b1a' : '#2f9e5b');
    // The arrow runs along the line of the push, from the flame to well past the balance point.
    const ahead = p.dir.reduce((t, x, i) => t + x * (p.at[i] - p.from[i]), 0), long = Math.max(3, ahead + 3.5), up = new THREE.Vector3(...(p.dir as V3)); this.arrow.position.set(...p.from); this.arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up); this.arrow.getObjectByName('shaft')!.scale.y = long; this.arrow.getObjectByName('tip')!.position.y = long;
  }
  /** Only on the bench, and out of the way of a booklet. */
  tick(driving: boolean, busy: boolean) { const on = !driving && !!this.plan; if (this.o.visible !== on) this.o.visible = on; this.side.classList.toggle('flying', driving || busy); }
}
