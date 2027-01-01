import * as THREE from 'three';
import { Keys } from './keys.ts';
import type { Hint } from './controls.ts';
import { KEY_NAMES } from './controls.ts';
import { cells, defOf } from './build.ts';
import type { Machine } from './drivetrain.ts';
import type { Rate, Sticks, Style, Tuning } from './freestyle.ts';
import { STYLES, TUNING } from './freestyle.ts';
import type { V3 } from './math.ts';
import { clamp, cross, dot, qrot } from './math.ts';
import type { PadState } from './pad.ts';
import { short } from './round.ts';
import type { Input, Sim } from './sim.ts';
import type { UI } from './ui.ts';
import { h } from './ui.ts';
import { Osd } from './osd.ts';
import { frame, groundAt } from './world.ts';

/**
 * What a player does to fly a copter by hand, and what they see: which way it is flown, the mouse, the keys and a game controller as the two sticks of a
 * remote control, the picture from on board, and the card with the settings. How the sticks become flying is in freestyle.ts.
 */
export interface Choice { style: Style; /** the picture from on board */ onboard: boolean; tilt: number; wide: number; /** turning of roll and pitch, and of the nose */ turn: Rate; nose: Rate; mid: number; fine: number; lean: number;
  /** what the middle of a throttle stick that springs back means: hover, or nothing yet */ pad: 'hover' | 'up'; /** the mouse is moved like a stick, or turns the machine as far as it goes */ mouse: 'stick' | 'hand'; /** dots from the middle of the stick to its end */ reach: number; /** mouse forwards lifts the nose */ flipped: boolean; /** a line for the horizon */ line: boolean }
export const CHOICE: Choice = { style: 'hold', onboard: false, tilt: 30, wide: 120, turn: TUNING.roll, nose: TUNING.yaw, mid: TUNING.mid, fine: TUNING.fine, lean: TUNING.lean, pad: 'hover', mouse: 'stick', reach: 320, flipped: false, line: false };
const SAYS: Record<Style, [string, string]> = {
  hold: ['Hold', 'Let go and it stays where it is'], angle: ['Angle', 'Leans as far as you ask and levels itself. The throttle is yours'],
  horizon: ['Horizon', 'Levels itself, but all the way over it rolls and flips'], acro: ['Acro', 'Nothing levels itself. Cut the throttle and it falls'],
};
const nameOf = (s: Style) => SAYS[s][0];
/** Near the middle a stick does nothing: this much of it for the mouse, and for a game controller. */
const STILL = 0.03, LOOSE = 0.06;
/** Seconds from no throttle to all of it with the keys, how far the arrow keys push the stick, and degrees for each dot of a mouse that works like a hand. */
const LEVER = 0.9, KEYED = 0.65, DOT = 0.24;
export const eased = (x: number, dead: number) => (Math.abs(x) <= dead ? 0 : (x - Math.sign(x) * dead) / (1 - dead));
/** Where the throttle is for a stick that springs back to the middle; `y` is above zero when it is pushed up. */
export const leverOf = (y: number, middle: 'hover' | 'up', hover: number) => { const x = clamp(eased(y, LOOSE), -1, 1); return middle === 'up' ? Math.max(0, x) : x < 0 ? hover * (1 + x) : hover + (1 - hover) * x; };
/** What was saved, with everything that is missing or makes no sense as it usually is. */
export function choiceFrom(saved: unknown): Choice {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Partial<Choice>, n = (x: unknown, lo: number, hi: number, usual: number) => (typeof x === 'number' && Number.isFinite(x) ? clamp(x, lo, hi) : usual), rate = (r: Partial<Rate> | undefined, u: Rate): Rate => { const most = n(r?.most, 100, 1200, u.most); return { most, centre: Math.min(most, n(r?.centre, 20, 400, u.centre)), expo: n(r?.expo, 0, 1, u.expo) }; }, c = CHOICE;
  return { style: STYLES.includes(s.style as Style) ? s.style! : c.style, onboard: s.onboard === true, tilt: n(s.tilt, 0, 60, c.tilt), wide: n(s.wide, 70, 150, c.wide), turn: rate(s.turn, c.turn), nose: rate(s.nose, c.nose), mid: n(s.mid, 0.05, 0.95, c.mid), fine: n(s.fine, 0, 1, c.fine), lean: n(s.lean, 15, 75, c.lean), pad: s.pad === 'up' ? 'up' : 'hover', mouse: s.mouse === 'hand' ? 'hand' : 'stick', reach: n(s.reach, 80, 1200, c.reach), flipped: s.flipped === true, line: s.line === true };
}
export const tuningOf = (c: Choice): Tuning => ({ roll: c.turn, pitch: c.turn, yaw: c.nose, mid: c.mid, fine: c.fine, lean: c.lean });
/** How high the picture is, in degrees, when it is this wide on a screen of 16 by 9. */
export const tallOf = (wide: number) => (2 * Math.atan((Math.tan((wide * Math.PI) / 360) * 9) / 16) * 180) / Math.PI;

/** Where the camera is bolted on: in front of the foremost part in the middle, so that nothing of the machine stands before it. */
export function mountOf(m: Machine, body: number, forward: V3): V3 {
  const side = cross(forward, [0, 1, 0]), list = m.bodies[body].filter(p => defOf(p).layer === 'solid').flatMap(p => cells(p)), mid = list.reduce((s, c) => s + dot(c, side), 0) / (list.length || 1), lane = list.filter(c => Math.abs(dot(c, side) - mid) < 0.75), near = lane.length ? lane : list;
  const best = near.reduce((a, c) => { const d = dot(c, forward) - dot(a, forward); return d > 0.01 || d > -0.01 && c[1] > a[1] ? c : a; }, near[0] ?? [0, 0, 0]); return [best[0] + forward[0] * 0.66, best[1] + 0.62, best[2] + forward[2] * 0.66];
}

/** The two sticks. It knows of keys, mouse and game controller, and of nothing else. */
export class Hands {
  throttle = 0; /** where the mouse holds the right stick */ x = 0; y = 0; /** the left and the right mouse button */ full = false; cut = false;
  private since = 0; private keyed: [number, number, number] = [0, 0, 0]; private left: [number, number] = [0, 0]; private by: 'keys' | 'pad' = 'keys'; private armed = false;
  reset(throttle = 0) { this.throttle = throttle; this.middle(); this.full = this.cut = false; this.keyed = [0, 0, 0]; this.armed = throttle > 0; }
  middle() { this.x = this.y = 0; this.left = [0, 0]; }
  /** The mouse went this many dots to the right and towards the player. */
  move(dx: number, dy: number, c: Choice) { const s = c.flipped ? 1 : -1; this.since = 0; if (c.mouse === 'hand') { this.left = [this.left[0] + dx * DOT, this.left[1] + dy * DOT * s]; return; } this.x = clamp(this.x + dx / c.reach, -1, 1); this.y = clamp(this.y + (dy * s) / c.reach, -1, 1); }
  read(dt: number, on: (...k: string[]) => number, pad: PadState | null, c: Choice, o: { hover: number; resting: boolean; over: boolean; rolls: boolean; lever: [string, string] }): Sticks {
    this.since += dt; if (c.mouse === 'stick' && this.since > 0.12 && Math.hypot(this.x, this.y) < 0.07) { const k = Math.exp(-dt * 14); this.x *= k; this.y *= k; } // nobody can feel where the middle is, so it helps the last bit
    const go = Math.min(1, dt * 9), lever = (o.rolls ? 0 : on('w') - on('s')) + on(o.lever[0]) - on(o.lever[1]), want = [on('arrowright') - on('arrowleft'), on('arrowup') - on('arrowdown'), on('d') - on('a')]; this.keyed = this.keyed.map((k, i) => (want[i] ? k + (want[i] - k) * go : 0)) as [number, number, number];
    const [lx, ly, rx, ry] = pad?.raw ?? [0, 0, 0, 0]; if (lever) this.by = 'keys'; else if (Math.abs(ly) > 0.25 || Math.hypot(rx, ry) > 0.3) this.by = 'pad'; if (!pad) this.by = 'keys';
    const keys = this.by === 'keys'; if (o.resting) { if (!keys) this.armed = -ly > 0.2; else if (!lever) this.throttle = 0; } else this.armed = true; if (o.over) this.throttle = 0; else if (keys) this.throttle = clamp(this.throttle + (clamp(lever, -1, 1) * dt) / LEVER, 0, 1); else this.throttle = this.armed ? leverOf(-ly, c.pad, o.hover) : 0;
    const both = (a: number, b: number, d: number) => clamp(eased(a, STILL) + eased(b, LOOSE) + d, -1, 1), flip = lever > 0 || !keys && -ly > 0.3 || this.full, out: Sticks = { throttle: o.over || this.cut ? 0 : this.full ? 1 : this.throttle, roll: both(this.x, rx, this.keyed[0] * KEYED), pitch: both(this.y, -ry, this.keyed[1] * KEYED), yaw: clamp(eased(lx, LOOSE) + this.keyed[2], -1, 1), flip: o.over && flip };
    if (c.mouse === 'hand' && !out.roll && !out.pitch) { const k = Math.min(1, dt / 0.045), t = this.left.map(a => clamp((a * k) / Math.max(dt, 1e-3), -c.turn.most, c.turn.most)) as [number, number]; this.left = this.left.map((a, i) => a - t[i] * dt) as [number, number]; out.turn = t; } return out;
  }
}

interface Game { ui: UI; canvas: HTMLCanvasElement; scene: THREE.Scene; keys: Keys; sim: () => Sim; driving: () => boolean; hints: () => void; click: () => void; keep: (k: string, v: unknown) => void; store: <T>(k: string, d: T) => T }
export class Fpv {
  choice: Choice; readonly hands = new Hands(); private g: Game; private osd: Osd; private locked = false; private ours = false; private m: Machine | null = null; private at: V3 = [0, 0, 0]; private home: { x: number; z: number } | null = null; private time = 0; private up = false; private told = false; private card: HTMLElement | null = null; private last: Sticks | null = null; private q = new THREE.Quaternion(); private p = new THREE.Vector3(); private turn = new THREE.Quaternion();
  constructor(g: Game) {
    this.g = g; this.choice = choiceFrom(g.store<unknown>('fpv', null)); this.osd = new Osd(g.ui.root, () => this.open()); const el = this.osd.pane;
    document.addEventListener('pointerlockchange', () => { const was = this.locked; this.locked = document.pointerLockElement === el; if (this.locked && !this.free) this.let(); if (was && !this.locked) { this.hands.middle(); this.hands.full = this.hands.cut = false; if (!this.ours && this.free) g.ui.toast('The mouse is free', 'Click the picture to fly with it again', 2600); this.ours = false; } });
    addEventListener('pointermove', e => { if (!this.locked) return; for (const q of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) this.hands.move(clamp(q.movementX, -300, 300), clamp(q.movementY, -300, 300), this.choice); e.stopPropagation(); }, true);
    addEventListener('mousedown', e => { if (!this.locked) return; if (e.button === 0) this.hands.full = true; else if (e.button === 2) this.hands.cut = true; else this.hands.middle(); e.preventDefault(); }, true); addEventListener('mouseup', e => { if (e.button === 0) this.hands.full = false; else if (e.button === 2) this.hands.cut = false; }, true);
    el.addEventListener('contextmenu', e => e.preventDefault()); g.canvas.addEventListener('click', () => { if (this.free && !this.locked && !g.ui.busy) this.take(); }); addEventListener('blur', () => { this.hands.full = this.hands.cut = false; });
  }
  /** Is there something here to fly? */ get any() { return this.g.driving() && this.g.sim().copter.any; }
  /** Flown by hand just now. */ get free() { return this.any && this.choice.style !== 'hold'; }
  /** The picture is the one from on board. */ get onboard() { return this.any && this.choice.onboard; }
  /** Time stands still while the settings are open, for nobody holds the sticks. */ get paused() { return !!this.card || this.free && this.g.ui.busy; }
  /** Some seconds into a flight seen from on board, the panel with the keys makes way for the view. It is back on the ground. */ private bare(on: boolean) { this.g.ui.root.classList.toggle('onboard', on); }
  private save() { this.g.keep('fpv', this.choice); }
  private take() { if (this.locked) return; try { const p = this.osd.pane.requestPointerLock() as unknown as Promise<void> | undefined; p?.catch?.(() => {}); } catch { /* then there are the arrow keys */ } }
  private let() { if (document.pointerLockElement === this.osd.pane) { this.ours = true; document.exitPointerLock(); } }
  /** The machine was taken out, or is in new pieces. */
  begin() { this.home = null; this.time = 0; this.up = false; this.m = null; this.hands.reset(); this.apply(); if (this.free) this.take(); if (this.any && !this.told && this.choice.style === 'hold' && this.g.sim().engines.some(e => e.part.id === 'racemotor')) { this.told = true; this.g.ui.toast('This one can loop', 'Press 4 for Acro, or 2 to begin with Angle. 5 looks out from on board', 7000); } }
  end() { this.close(); this.let(); this.osd.hide(); this.bare(false); this.hands.reset(); }
  /** Set upright somewhere: nobody wants it to shoot off. */ calm() { this.hands.reset(); this.home = null; this.up = false; this.time = 0; }
  private apply() { const c = this.g.sim().copter; c.style = this.choice.style; c.free.tuning = tuningOf(this.choice); }
  set(style: Style) {
    const { ui } = this.g, was = this.choice.style, c = this.g.sim().copter; if (!this.any) return; const first = !this.g.store('fpvtold', false) && (style === 'acro' || style === 'horizon'); this.choice = { ...this.choice, style, onboard: this.choice.onboard || first }; if (first) this.g.keep('fpvtold', true); this.save(); this.apply();
    if (was === 'hold' && style !== 'hold') { c.free.reset(); c.free.weigh(c.lifters, Math.max(c.weight, 0.1) * 20); this.hands.reset(c.flying ? c.free.hover : 0); } if (style === 'hold') this.let(); else this.take(); this.g.click(); this.g.hints();
    ui.toast(nameOf(style), style === 'hold' ? SAYS.hold[1] : `${SAYS[style][1]}. ${first ? 'The mouse is the stick, W and S the throttle' : was === 'hold' ? 'W and S move the throttle, and it stays there' : ''}`.replace(/ $/, ''), first ? 6000 : 2600);
  }
  view() { if (!this.any) return; this.choice = { ...this.choice, onboard: !this.choice.onboard }; this.save(); this.g.click(); this.g.hints(); }
  next() { this.set(STYLES[(STYLES.indexOf(this.choice.style) + 1) % STYLES.length]); }
  /** True when the key was meant for this. */
  key(e: KeyboardEvent): boolean {
    if (!this.any) return false; if (this.card) { if (e.key === ' ') { this.close(); return false; } if (e.key === 'Escape' || e.code === 'Digit6') { e.preventDefault(); this.close(); } return true; }
    const n = /^(?:Digit|Numpad)([1-6])$/.exec(e.code)?.[1]; if (!n) return false; if (e.repeat) return true; if (+n < 5) this.set(STYLES[+n - 1]); else if (n === '5') this.view(); else this.open(); return true;
  }
  /** Fills in the sticks, and takes the keys for them away from everything else. */
  fill(i: Input, pad: PadState | null, dt: number) {
    if (!this.free) { this.last = null; return; } const c = this.g.sim().copter, on = (...k: string[]) => (k.some(x => this.g.keys.has(x)) ? 1 : 0), ch = c.part!.channel as 'a' | 'b' | 'c', resting = !c.flying, rolls = c.rolls && resting, ends = KEY_NAMES[ch].toLowerCase().split(' / ') as [string, string];
    i.sticks = this.last = this.hands.read(dt, on, pad, this.choice, { hover: c.free.hover, resting, over: c.over, rolls, lever: ends }); i[ch] = 0; i.side = 0; if (!rolls) i.drive = i.steer = 0;
  }
  hints(list: Hint[]): Hint[] {
    if (!this.any) return list; const { style, onboard } = this.choice, c = this.g.sim().copter, lift = KEY_NAMES[c.part!.channel].replace(' /', ''), more: Hint[] = [['1 2 3 4', style === 'hold' ? 'ways to fly' : `way to fly: ${nameOf(style)}`], ['5', onboard ? 'view from behind' : 'view from on board'], ['6', 'settings']]; if (style === 'hold') { const k = list.findIndex(x => ['K', 'L', '⌫'].includes(x[0])); return k < 0 ? [...list, ...more] : [...list.slice(0, k), ...more, ...list.slice(k)]; }
    const gone: Record<string, RegExp> = { [lift]: /^up, down$/, 'W S': /^forwards, back$/, 'A D': /^turn$/, 'Q E': /^sideways$/ }, rest = list.flatMap(([k, w]): Hint[] => { const left = gone[k] ? w.split(', ').filter(x => !['up', 'down', 'forwards', 'back', 'turn', 'sideways'].includes(x)).join(', ') : w; return left ? [[k, left]] : []; }); return [['W S', 'throttle'], ['A D', 'nose left, right'], ['Mouse', 'roll and pitch'], ['Click', 'full throttle'], ['Right-click', 'cut'], ...rest, ...more].map((x): Hint => [x[0] as string, x[1] as string]);
  }
  /** After everything else has moved the camera: from on board it sits on the machine, and nothing smooths it. */
  look(camera: THREE.PerspectiveCamera, groups: THREE.Group[], dt: number) {
    if (!this.any) { this.osd.hide(); this.bare(false); return; } const sim = this.g.sim(), { copter } = sim, m = sim.m!, body = m.bodyOf.get(copter.part!.uid)!, f = sim.forward(), g = groups[body]; if (this.g.ui.busy) this.let(); if (this.m !== m) { this.m = m; this.at = mountOf(m, body, f); } if (!g) return;
    if (this.choice.onboard) { const a = (this.choice.tilt * Math.PI) / 180, to = (v: V3) => new THREE.Vector3(...v), ahead = to([f[0] * Math.cos(a), Math.sin(a), f[2] * Math.cos(a)]), high = to([-f[0] * Math.sin(a), Math.cos(a), -f[2] * Math.sin(a)]), right = new THREE.Vector3().crossVectors(ahead, high);
      this.turn.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, high, ahead.negate())); camera.position.copy(this.p.set(...this.at).applyQuaternion(g.quaternion).add(g.position)); camera.quaternion.copy(g.quaternion).multiply(this.turn); const tall = tallOf(this.choice.wide); if (Math.abs(camera.fov - tall) > 1e-3) { camera.fov = tall; camera.updateProjectionMatrix(); } camera.updateMatrixWorld(); }
    const b = sim.bodies[body], c = b.worldCom(), v = b.linvel(), x = c.x + frame.x, z = c.z + frame.z; if (!this.home) this.home = { x, z }; if (copter.flying && !this.paused) { if (!this.up) { this.up = true; this.time = 0; this.home = { x, z }; } this.time += dt; } else if (!copter.flying) this.up = false; this.bare(this.free && this.choice.onboard && this.up && this.time > 6 && !this.card);
    if (!this.choice.onboard && this.choice.style === 'hold') { this.osd.hide(); return; } const nose = qrot([g.quaternion.x, g.quaternion.y, g.quaternion.z, g.quaternion.w], f), dx = short(this.home.x - x), dz = short(this.home.z - z), s = this.last;
    this.osd.show({ mode: nameOf(this.choice.style), speed: Math.hypot(v.x, v.y, v.z) * 1.8, high: Math.max(0, c.y - groundAt(c.x, c.z)) / 2, throttle: this.choice.style === 'hold' ? null : s?.throttle ?? 0, time: this.time, far: Math.hypot(dx, dz) / 2, home: Math.atan2(nose[0] * dz - nose[2] * dx, nose[0] * dx + nose[2] * dz), over: copter.over && this.free, stick: this.locked && this.choice.mouse === 'stick' ? [this.hands.x, this.hands.y] : null, aim: this.choice.onboard, line: this.choice.line && this.choice.onboard ? camera : null, free: this.free && !this.locked && !this.card });
  }
  // ---- the settings ----
  private open() { if (!this.any || this.card) return; this.let(); this.card = this.make(); this.g.ui.root.append(this.card); }
  close() { if (!this.card) return; this.card.remove(); this.card = null; if (this.free) this.take(); }
  private make(): HTMLElement {
    const put = (c: Partial<Choice>) => { this.choice = choiceFrom({ ...this.choice, ...c }); this.save(); this.apply(); }, slide = (name: string, hint: string, lo: number, hi: number, step: number, unit: string, get: () => number, set: (x: number) => void) => { const now = h('span', { className: 'w-58 text-right tabular-nums' }), say = () => { now.textContent = `${Math.round(get())}${unit}`; }, e = h('input', { type: 'range', min: String(lo), max: String(hi), step: String(step), value: String(Math.round(get())), className: 'min-w-0 flex-1 cursor-pointer accent-ink', 'aria-label': name }); e.addEventListener('input', () => { set(Number(e.value)); say(); }); e.addEventListener('change', () => e.blur()); say(); return h('label', { className: 'mt-6 block', title: hint }, h('span', { className: 'font-semibold' }, name), h('span', { className: 'flex items-center gap-9' }, e, now)); };
    const pick = <T,>(name: string, list: [T, string, string][], get: () => T, set: (x: T) => void) => { const row = h('div', { className: 'row mt-3' }), draw = () => row.replaceChildren(...list.map(([v, l, t]) => h('button', { className: `btn${v === get() ? ' on' : ''}`, title: t, onclick: () => { set(v); draw(); } }, l))); draw(); return h('div', { className: 'mt-6' }, h('span', { className: 'font-semibold' }, name), row); };
    const yes: [boolean, string, string][] = [[false, 'Off', ''], [true, 'On', '']], c = () => this.choice, renew = () => { const was = this.card; if (was) { this.card = this.make(); was.replaceWith(this.card); } };
    return h('div', { className: 'sheet top-1/2 left-1/2 z-6 max-h-[calc(100vh-40px)] w-[min(620px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto px-18 pt-13 pb-16', role: 'dialog', 'aria-label': 'Flying settings' },
      h('header', { className: 'flex items-center justify-between gap-12' }, h('h2', { className: 'm-0' }, 'Flying'), h('div', { className: 'row' }, h('button', { className: 'btn', title: 'All of this as it was at first', onclick: () => { const { style, onboard } = this.choice; this.choice = { ...CHOICE, style, onboard }; this.save(); this.apply(); renew(); } }, 'As it was'), h('button', { className: 'btn', onclick: () => this.close() }, 'Close'))),
      h('p', { className: 'mt-4' }, 'Time stands still while this is open. It flies well as it is, so there is no need to change anything.'),
      h('div', { className: 'grid grid-cols-[1fr_1fr] gap-x-24 max-desk:grid-cols-[1fr]' },
        h('div', {}, h('h3', { className: 'mt-4 mb-0' }, 'Picture'), slide('Camera tilt', 'How far the camera looks up. More for flying fast, for the nose is down then', 0, 60, 5, '°', () => c().tilt, tilt => put({ tilt })), slide('Width of the view', 'From side to side', 80, 140, 5, '°', () => c().wide, wide => put({ wide })), pick('Horizon line', yes, () => c().line, line => put({ line })),
          h('h3', { className: 'mb-0' }, 'Mouse'), pick('It works like', [['stick', 'A stick', 'How far it is from the middle says how fast the machine turns. Middle-click centres it'], ['hand', 'A hand', 'The machine turns as far as the mouse moves, and stops when it stops. Only in Acro']] as [Choice['mouse'], string, string][], () => c().mouse, mouse => put({ mouse })), slide('Way to the end of the stick', 'In dots of the mouse. Less is quicker', 100, 900, 20, '', () => c().reach, reach => put({ reach })), pick('Push forwards for nose', [[false, 'Down', 'As on a real remote control'], [true, 'Up', '']] as [boolean, string, string][], () => c().flipped, flipped => put({ flipped }))),
        h('div', {}, h('h3', { className: 'mt-4 mb-0' }, 'Turning'), slide('Roll and pitch at most', 'Degrees a second with the stick all the way', 200, 1000, 10, '°/s', () => c().turn.most, most => put({ turn: { ...c().turn, most } })), slide('Roll and pitch near the middle', 'How lively it is for a small touch', 40, 300, 10, '°/s', () => c().turn.centre, centre => put({ turn: { ...c().turn, centre } })), slide('Calm middle', 'How far from the middle it stays gentle: expo', 0, 100, 5, '%', () => c().turn.expo * 100, x => put({ turn: { ...c().turn, expo: x / 100 } })), slide('Nose left and right at most', 'Degrees a second', 100, 800, 10, '°/s', () => c().nose.most, most => put({ nose: { ...c().nose, most } })), slide('Leans at most', 'In Angle and Horizon', 20, 75, 5, '°', () => c().lean, lean => put({ lean })),
          h('h3', { className: 'mb-0' }, 'Throttle'), slide('Finest at', 'The throttle is the finest here: near the one that hovers is best', 10, 90, 5, '%', () => c().mid * 100, x => put({ mid: x / 100 })), slide('How fine', 'Throttle expo', 0, 100, 5, '%', () => c().fine * 100, x => put({ fine: x / 100 })), pick('Game controller, stick in the middle', [['hover', 'Hovers', 'Pull down to sink, push up to climb'], ['up', 'Motors off', 'All of the throttle is in the upper half']] as [Choice['pad'], string, string][], () => c().pad, pad => put({ pad })))));
  }
}
