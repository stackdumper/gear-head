import * as THREE from 'three';
import type { Sound } from './audio.ts';
import type { Effects } from './effects.ts';
import { clamp } from './math.ts';
import type { Company, Robot, Why } from './robots.ts';
import { COMPANY, MOST, Robots, Story } from './robots.ts';
import type { Saved } from './robotsaves.ts';
import { OTHERS, PLATES, albumOf, savedFrom } from './robotsaves.ts';
import type { KindName, Plan } from './robotplan.ts';
import { KINDS, LEVELS, levelOf, liveryOf } from './robotplan.ts';
import { PlateView } from './robotplate.ts';
import { RobotView } from './robotview.ts';
import type { Sim } from './sim.ts';
import { H } from './sim.ts';
import type { UI } from './ui.ts';
import { h } from './ui.ts';
import { world } from './land.ts';
import { apart, beside, onto } from './round.ts';
import { isInvented } from './invent.ts';
import { gallery } from './robotgallery.ts';
import type { Place } from './places.ts';

/** A robot on the map, in the world's own numbers: where it is, or where it was when you last saw or heard it. `css`: the colour of its level. `age`: from 0, just now, to 1, long ago. */
export interface Dot { x: number; z: number; name: string; look: 'calm' | 'cross' | 'beaten' | 'was'; css?: string; id?: string; age?: number }
/** What the player knows of one: where it was last, whether that was seen or only heard, and when. */
interface Known { x: number; z: number; yaw: number; plan: Plan; heard: boolean; at: number }
/** From how far off one is noticed, by eye and by ear; and seconds until the map forgets it. */
const EYES = 750, EARS = 260, FORGETS = 900;
/** Nearer than this an awake robot that is out of the picture gets a mark at the edge, whatever it is up to. */
const NEAR = 110, BEEPS = 1.3, SMOKES = 14;
const DOWN: Record<Why, string> = { wheels: 'It has run out of wheels', tipped: 'It cannot get up again', stuck: 'It is well and truly stuck', drive: 'Nothing is left to drive with', home: 'It came to rest', worn: 'It fell apart', bang: 'Its own bang got it' };
/** Seconds in which the same kind is not announced again. */
const AGAIN = 50;
const ago = (s: number) => (s < 50 ? 'just now' : s < 100 ? 'a minute ago' : `${Math.round(s / 60)} minutes ago`), COURSE = ['east', 'north-east', 'north', 'north-west', 'west', 'south-west', 'south', 'south-east'], course = (yaw: number) => COURSE[(Math.round(yaw / (Math.PI / 4)) + 8) % 8];

/** Everything the player sees and hears of runaway robots, and the choice whether there are any. The rest of the game calls it once a step and once a frame. */
export class Runaways {
  robots: Robots | null = null; private saved: Saved; private sim: Sim | null = null; private view: RobotView; private ui: UI; private sound: Sound; private fx: Effects; private keep: (k: string, v: unknown) => void;
  private plate: PlateView; /** time goes on for them between outings, and begins anywhere */ private story = new Story(); private land = world(); private known = new Map<string, Known>(); private looked = 0; private told = new Map<KindName, number>(); private clock = 0; /** how annoyed the duck is, from 1 down to 0 */ cross = 0; private quacked = -9;
  private arrow = h('i', { className: 'needle h-19 w-17' }); private far = h('b', {}); private pips = h('span', { className: 'pips' }); private health = h('i', { className: 'health' }); private mark: HTMLElement; private fixed: HTMLElement[] = []; private P = new THREE.Vector3(); private beep = 0; private smoke = new Map<Robot, number>(); private puff = 0;
  constructor(ui: UI, scene: THREE.Scene, sound: Sound, fx: Effects, keep: (k: string, v: unknown) => void, load: (k: string, normal: unknown) => unknown) {
    this.ui = ui; ui.met = () => gallery(this.saved.plates); this.sound = sound; this.fx = fx; this.keep = keep; this.view = new RobotView(scene); this.saved = savedFrom(load); this.plate = new PlateView(scene); this.story.clock = Math.random() * 3600;
    this.mark = h('div', { className: 'sheet robotmark', hidden: true, 'aria-hidden': 'true' }, this.arrow, h('span', { className: 'who' }, this.far, this.pips, this.health)); ui.root.append(this.mark);
  }
  get company() { return this.saved.company; }
  /** Beaten so far, on all outings. */
  get count() { return this.saved.count; }
  /** The three steps side by side, with what the chosen one means. `stays`: it is never thrown away, like the one in the readouts. */
  steps(stays = false): HTMLElement {
    const list = COMPANY.map(([c, name, hint]) => h('button', { className: 'btn', title: hint, onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); this.choose(c); } }, name)), hint = h('small', {}), e = h('div', { className: 'tough company', role: 'group', 'aria-label': 'Runaway robots' }, h('div', { className: 'steps' }, ...list), hint);
    const look = () => COMPANY.forEach(([c, , text], i) => { const on = c === this.company; list[i].classList.toggle('on', on); list[i].setAttribute('aria-pressed', String(on)); if (on) hint.textContent = c !== 'off' && this.count ? `${text}. Beaten so far: ${this.count}` : text; });
    e.addEventListener('look', look); look(); if (stays) this.fixed.push(e); return e;
  }
  private look() { new Set([...document.querySelectorAll<HTMLElement>('.company'), ...this.fixed]).forEach(e => e.dispatchEvent(new Event('look'))); }
  /** All kinds there are, for the page with everything that was found: how many were beaten and whose plates you have, or where to look. */
  album(): { t: string; done: boolean; hint: string }[] { return albumOf(this.saved); }
  private tally(kind: KindName) { const k = isInvented(kind) ? OTHERS : kind, { saved } = this, first = !saved.kinds[k]; saved.kinds = { ...saved.kinds, [k]: (saved.kinds[k] ?? 0) + 1 }; this.keep('robotkinds', saved.kinds); return first; }
  choose(c: Company) { if (c === this.company) return; this.saved.company = c; this.keep('robots', c); this.look(); if (c === 'off') this.clear(); else if (this.robots) this.robots.peaceful = c !== 'on'; else if (this.sim?.m) this.robots = this.meet(this.sim, c); }
  /** Everybody, at the time it is now. In another world it is another story. */
  private meet(sim: Sim, c: Company) { if (this.land !== world()) { this.land = world(); this.story = new Story(); this.story.clock = Math.random() * 3600; this.known.clear(); } return new Robots(sim, c, this.story); }

  /** A new outing with this machine. */
  begin(sim: Sim) { this.clear(); this.sim = sim; if (this.company !== 'off') this.robots = this.meet(sim, this.company); }
  /** Back to the bench. The world they were in goes away with them. */
  end() { this.clear(); this.sim = null; }
  private clear() { this.robots?.end(); this.robots = null; this.smoke.clear(); this.view.update(null, 0, 0, () => {}); this.plate.clear(); this.mark.hidden = true; this.cross = 0; this.told.clear(); this.shrugged.clear(); }
  /** Before every step. */
  tick() { const { robots, sim } = this; if (!robots) return; if (sim!.guns.blows.some(b => !b.soft)) this.cross = 1; robots.tick(); this.ran++; }
  private ran = 0; private since = 0;
  /** A computer that cannot keep up with time gets fewer robots: every few seconds one less, down to three, and one more when all goes well again. */
  private ease(dt: number) { this.since += Math.min(dt, 0.3); if (this.since < 4 || !this.robots!.finds) return; const pace = (this.ran * H) / this.since, r = this.robots!; this.ran = this.since = 0; if (pace < 0.93 && r.about.length > 3) r.most = Math.max(3, r.about.length - 1); else if (pace > 0.99 && r.most < MOST && r.about.length >= r.most) { if (++this.fine > 4) { r.most++; this.fine = 0; } } else this.fine = 0; } private fine = 0;

  /** Once a frame while driving. */
  update(dt: number, alpha: number, clock: number, camera: THREE.PerspectiveCamera, me: THREE.Vector3, dim = 1) {
    const { robots, sound } = this; if (!robots) return;
    this.ease(dt); this.puff += dt; const due = this.puff > 0.16; if (due) this.puff = 0;
    this.view.update(robots, alpha, clock, (r, at) => { const t = (this.smoke.get(r) ?? 0) + dt; this.smoke.set(r, t); if (due && t < SMOKES) this.fx.puffs.put('dust', at[0], at[1] + 0.6, at[2], Math.random() - 0.5, 2.4, Math.random() - 0.5, t < 4 ? '#8b8680' : '#c9c3b8', 0.6, 1.8, 0.55 * (1 - t / SMOKES), -1e4); }, dt, me, dim);
    this.clock = clock; this.plate.update(dt, me); if ((this.looked -= dt) < 0) { this.looked = 0.4; this.watch(robots); } this.cross *= Math.exp(-dt * 2.2); if (this.cross > 0.9 && clock - this.quacked > 2.5 && this.sim!.m!.parts.some(p => p.id === 'seat')) { this.quacked = clock; sound.robot('quack', 0); }
    for (const n of robots.news.splice(0)) {
      const far = Math.hypot(n.at[0] - me.x, n.at[2] - me.z), pan = sound.side(n.at[0], n.at[2]), { plan, wits } = n.robot, kind = KINDS[plan.kind], who = called(plan);
      if (n.kind === 'seen') {
        sound.robot(wits.does === 'follows' ? 'hello' : wits.fierce ? 'cross' : 'shy', far, pan); this.beep = BEEPS; const last = this.told.get(plan.kind) ?? -99; if (clock - last < AGAIN) continue; this.told.set(plan.kind, clock);
        if (plan.kind === 'pip' && this.tally('pip')) sound.chime(); this.ui.toast(wits.fierce ? `${who} has seen you!` : wits.does === 'follows' ? `${who} says hello` : `${who} has seen you`, wits.fierce ? `${kind.says}. ${kind.tip}` : wits.does === 'follows' ? `${kind.says}. ${kind.tip}` : `${kind.says}. ${kind.tip}`, this.saved.kinds[plan.kind] ? 3600 : 6500);
      } else if (n.kind === 'warned') sound.robot('aims', far, pan); else if (n.kind === 'puzzled') sound.robot('huh', far, pan); else if (n.kind === 'spent') { sound.robot('huh', far, pan); this.ui.toast(`${who} went off`, 'That was all it had. No harm done', 2600); }
      else if (n.kind === 'cheers') { sound.robot('cheers', far, pan); if (clock - this.cheered > 20) this.ui.toast('That is enough, they say', 'They leave you alone now. Backspace sets you upright, Space takes you back to the bench with everything whole', 6000); this.cheered = clock; }
      else if (n.kind === 'learnt') { sound.robot('cross', far, pan); this.ui.toast(`${who} expects your rams now`, 'It moves sooner and keeps further off. Try something else', 3600); }
      else if (n.kind === 'hides') { sound.robot('away', far, pan); this.ui.toast(`${who} is off to mend`, 'Go after it, or it comes back in better shape', 3600); }
      else if (n.kind === 'sore') { const [x, y, z] = n.at; sound.robot('cross', far, pan); for (let i = 0; i < 9; i++) { const a = Math.random() * 6.3; this.fx.puffs.bit(this.P.set(x, y + 1, z), i % 3 ? '#ff7a1a' : '#ffc22e', [Math.cos(a), 0.5, Math.sin(a)], 4 + Math.random() * 6); } }
      else if (n.kind === 'shrugs') { const last = this.shrugged.get(n.robot.id) ?? -99; if (clock - last > 25) { this.shrugged.set(n.robot.id, clock); sound.robot('huh', far, pan); this.ui.toast(`${who} did not feel that`, kind.tip, 5200); } }
      else if (n.kind === 'calls') sound.robot('after', far, pan); else if (n.kind === 'up') sound.robot('hello', far, pan);
      else if (n.kind === 'beaten') {
        this.saved.count++; this.keep('robotsbeaten', this.count); const first = this.tally(plan.kind), crew = n.robot.party?.robots ?? []; this.saved.plates = [...this.saved.plates, { k: plan.kind, n: plan.nick, l: plan.level }].slice(-PLATES); this.keep('robotplates', this.saved.plates); this.known.delete(n.robot.id); this.look(); this.fx.snap(n.at); this.burst(n.at, liveryOf(plan)[0]); this.plate.fly(n.at, plan); sound.chime(); sound.robot('down', far, pan);
        const all = crew.length > 1 && crew.every(r => r.state === 'beaten' || r.state === 'gone') ? ' That was all of them.' : ''; this.ui.toast(`${who} is beaten!`, `${DOWN[n.why!]}.${all} Its number plate is yours: ${this.count} so far${first ? `, and your first ${isInvented(plan.kind) ? 'of those that are all different' : plan.name}` : ''}`, first ? 6000 : 4600);
      }
    }
    let nearest: Robot | null = null, d = Infinity; for (const r of robots.list) { if (!r.awake) continue; const [x, , z] = r.at, l = Math.hypot(x - me.x, z - me.z); if (l < d && (r.wits.stirred || l < NEAR)) { d = l; nearest = r; } }
    this.beep -= dt; if (nearest?.wits.stirred && this.beep <= 0) { this.beep = BEEPS * (nearest.wits.does === 'follows' ? 4 : nearest.wits.does === 'bursts' ? clamp(d / 50, 0.12, 1.5) : clamp(d / 50, 0.6, 1.8)); const [x, , z] = nearest.at; sound.robot(nearest.wits.fierce ? 'after' : nearest.wits.does === 'follows' ? 'hello' : 'away', d, sound.side(x, z)); }
    this.point(nearest, d, camera);
  }
  private cheered = -99; private shrugged = new Map<string, number>();
  /** Who can be seen or heard from here? The map remembers it for a while. */
  private watch(robots: Robots) { const now = this.story.clock; for (const r of robots.list) { if (!r.here || r.state === 'beaten' || r.state === 'gone') continue; const eyes = robots.sees(r, EYES); if (eyes || r.far < EARS && Math.hypot(r.vx, r.vz) > 3) this.known.set(r.id, { x: onto(r.x), z: onto(r.z), yaw: r.yaw, plan: r.plan, heard: !eyes, at: now }); } for (const [id, k] of this.known) if (now - k.at > FORGETS) this.known.delete(id); }
  /** Bolts and bits in the colour it had, like from a cracker. */
  private burst(at: [number, number, number], css: string) { const P = this.P; for (let i = 0; i < 26; i++) { const a = Math.random() * 6.3; this.fx.puffs.bit(P.set(at[0], at[1] + 1, at[2]), [css, '#ffc22e', '#f4efe3'][i % 3], [Math.cos(a), 0.4, Math.sin(a)], 5 + Math.random() * 9); } }
  /** Once the scene has settled: read where their pieces are now. */
  settle() { this.view.settle(); }
  /** Who it is, how tough and how much is left of it: above it while it is in the picture, and at the edge with an arrow when it is not. */
  private point(r: Robot | null, d: number, camera: THREE.PerspectiveCamera) {
    if (!r) { this.mark.hidden = true; return; } const [x, y, z] = r.at, v = this.P.set(x, y + 1, z).applyMatrix4(camera.matrixWorldInverse), behind = v.z > -0.1, t = Math.tan((camera.fov * Math.PI) / 360), k = Math.max(0.1, Math.abs(v.z)); let u = v.x / (k * t * camera.aspect), w = v.y / (k * t);
    const inside = !behind && Math.abs(u) < 0.96 && Math.abs(w) < 0.96; if (behind) w = -Math.abs(w) - 0.4; // whoever is behind is pointed at downwards
    const a = u * innerWidth, b = -w * innerHeight; if (inside) { u = innerWidth / 2 + a / 2; w = Math.max(70, innerHeight / 2 + b / 2 - 26 - (innerHeight * 2.6) / (k * t)); } else { const s = Math.min((innerWidth / 2 - 112) / Math.max(1, Math.abs(a / 2)), (innerHeight / 2 - (b > 0 ? 150 : 92)) / Math.max(1, Math.abs(b / 2))); u = innerWidth / 2 + (a / 2) * s; w = innerHeight / 2 + (b / 2) * s; }
    const { css } = levelOf(r.plan), { mark } = this; mark.hidden = false; this.arrow.hidden = inside; mark.classList.toggle('inside', inside); mark.classList.toggle('cross', r.wits.stirred && r.wits.fierce); mark.classList.toggle('aims', r.gunner.mood === 'holds'); mark.style.transform = `translate(${u.toFixed(1)}px, ${w.toFixed(1)}px) translate(-50%, -50%)`; this.arrow.style.transform = `rotate(${Math.atan2(a, -b)}rad)`;
    const text = inside ? r.plan.nick : `${r.plan.name} ${Math.round(d)}`; if (this.far.textContent !== text) this.far.textContent = text; if (this.pips.children.length !== r.plan.level) this.pips.replaceChildren(...Array.from({ length: r.plan.level }, () => h('i', {}))); this.pips.style.color = css; this.health.style.width = `${Math.round(r.left * 100)}%`; this.health.style.background = css; this.health.hidden = r.left > 0.995;
  }

  /** For the map: who is in sight, and where the others were when they were last seen or heard. */
  dots(box?: { x0: number; x1: number; z0: number; z1: number }): Dot[] {
    if (this.company === 'off' || this.land !== world()) return []; const out: Dot[] = [], now = this.story.clock, list = this.robots?.list ?? [], mx = box ? (box.x0 + box.x1) / 2 : 0, mz = box ? (box.z0 + box.z1) / 2 : 0;
    for (const [id, k] of this.known) {
      const x = beside(k.x, mx), z = beside(k.z, mz); if (box && (x < box.x0 || x > box.x1 || z < box.z0 || z > box.z1)) continue; const old = now - k.at, r = old < 1 ? list.find(q => q.id === id) : undefined, at = r ?? k;
      out.push({ x: onto(at.x), z: onto(at.z), name: r ? k.plan.name : `${k.plan.name}, ${k.heard ? 'heard' : 'seen'} ${ago(old)}`, look: !r ? 'was' : r.stirred && r.wits.fierce ? 'cross' : 'calm', css: levelOf(k.plan).css, id: `robots:${id}`, age: old / FORGETS });
    }
    for (const r of list) if (r.state === 'beaten') out.push({ x: onto(r.x), z: onto(r.z), name: `Beaten ${r.plan.name}`, look: 'beaten', css: levelOf(r.plan).css }); return out;
  }
  /** One that was seen or heard near this place on the map, to be pointed at like any other place. */
  near(x: number, z: number, r: number): Place[] {
    if (this.company === 'off' || this.land !== world()) return []; return [...this.known].filter(([, k]) => apart(x, z, k.x, k.z) < r).map(([id, k]) => ({ id: `robots:${id}`, kind: -1, name: called(k.plan), ask: `${k.heard ? 'Heard' : 'Seen'} ${ago(this.story.clock - k.at)}, heading ${course(k.yaw)}. ${LEVELS[k.plan.level - 1].says[0].toUpperCase()}${LEVELS[k.plan.level - 1].says.slice(1)} (${'●'.repeat(k.plan.level)}${'○'.repeat(LEVELS.length - k.plan.level)}). ${KINDS[k.plan.kind].says}`, x: k.x, y: 0, z: k.z, r: 90, yaw: 0, flag: [0, 0, 0], up: 0, pace: 0, blocks: [] }));
  }
}
/** Biscuit the Scamp; but whoever is called The Duke already is not called the The Duke. */
const called = (p: Plan) => `${p.nick}${p.name.startsWith('The ') ? `, ${p.name}` : p.name.startsWith('Old ') ? `, an ${p.name}` : ` the ${p.name}`}`;
