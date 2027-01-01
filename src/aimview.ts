import * as THREE from 'three';
import type { Aimed } from './aim.ts';
import { sees } from './aim.ts';
import type { Sound } from './audio.ts';
import type { Channel } from './build.ts';
import { cells } from './build.ts';
import type { Hint } from './controls.ts';
import { KEY_NAMES } from './controls.ts';
import type { V3 } from './math.ts';
import { clamp, smooth } from './math.ts';
import { isSight } from './mounts.ts';
import type { Sim } from './sim.ts';
import type { UI } from './ui.ts';
import { h } from './panel.ts';
import { floorAt } from './world.ts';

/**
 * Aiming with the mouse: looking around, the two marks, and the click that fires. It only runs while driving a machine with a Gun sight.
 * Where the player looks goes to `sim.aim`, and what the guns do about that is none of its business.
 */
interface View { yaw: number; pitch: number; dist: number; y: number; d: number; at: THREE.Vector3; touched: number }
interface Game { ui: UI; canvas: HTMLCanvasElement; view: View; sound: Sound; sim: () => Sim; driving: () => boolean; /** a click means something else just now */ taken: () => boolean; /** show the keys again */ hints: () => void; keep: (k: string, v: unknown) => void; store: <T>(k: string, d: T) => T }
/** Turning for each dot the mouse moves, how steeply one may look down and up, and how much nearer the right button brings everything. */
const TURN = 0.0021, DOWN = 1.1, LIFT = -0.62, CLOSER = 3.2;
/** While aiming, whatever else turns the camera moves it away from here, and that is added to where the player looks. */
const EVEN = 0.3;
const svg = (inside: string, size: number) => { const e = h('div', { className: 'absolute top-0 left-0' }); e.innerHTML = `<svg width="${size}" height="${size}" viewBox="${-size / 2} ${-size / 2} ${size} ${size}" fill="none" stroke-linecap="round" style="display:block;margin:${-size / 2}px">${inside}</svg>`; return e; };
/** Each line twice: dark and wide, and then light on top, so that it shows on grass and sky alike. */
const both = (shape: string) => `<g stroke="var(--color-ink)" stroke-width="5">${shape}</g><g class="lit" stroke="var(--color-white)" stroke-width="2.4">${shape}</g>`;
const LOOKS = both('<path d="M-13 0H-6M13 0H6M0 13V6"/>') + '<circle r="2.6" fill="var(--color-ink)"/><circle class="dot" r="1.6" fill="var(--color-white)"/>';
const R = 19, AROUND = 2 * Math.PI * R;
const GUN = `<circle r="${R}" stroke="var(--color-ink)" stroke-width="5.5" opacity=".85"/><circle r="${R}" stroke="var(--color-white)" stroke-width="2.4" opacity=".45"/><circle class="lit load" r="${R}" stroke="var(--color-white)" stroke-width="2.8" transform="rotate(-90)" stroke-dasharray="${AROUND}"/>`;
interface Mark { e: HTMLElement; load: SVGElement; x: number; y: number; lit: boolean; full: number; fresh: boolean }

export class AimView {
  /** The mouse looks around and the guns follow. */ on = false;
  private g: Game; private any = false; private locked = false; private ours = false; private down = false; private tap = false; private near = false; private zoom = 1; private blend = 0; private since = 0; private yaw = 0; private pitch = 0.08; private y = 0; private p = 0.08; private d = 20; private high = 5; private asked = 0; private from: { x: number; y: number } | null = null;
  private box = h('div', { className: 'pointer-events-none inset-0 overflow-hidden', hidden: true, 'aria-hidden': 'true' }); private look = svg(LOOKS, 40); private far = h('span', { className: 'absolute top-10 left-28 font-mono text-xs font-semibold whitespace-nowrap text-white tabular-nums [text-shadow:0_0_3px_var(--color-ink),0_0_3px_var(--color-ink),0_1px_2px_var(--color-ink)]' }); private says = h('div', { className: 'absolute top-[calc(50%+58px)] left-1/2 max-w-330 -translate-x-1/2 rounded-cap bg-screen px-11 py-5 text-center text-sm leading-small font-semibold text-glow transition-opacity', hidden: true }); private marks: Mark[] = [];
  private wrong = { text: '', for: 0, clear: 0 }; private told = new Map<string, number>(); private off = true; private P = new THREE.Vector3(); private Q = new THREE.Quaternion();
  constructor(g: Game) {
    this.g = g; this.look.append(this.far); this.look.style.left = this.look.style.top = '50%'; this.box.append(this.look, this.says); g.ui.root.prepend(this.box); const opt = { capture: true };
    document.addEventListener('pointerlockchange', () => { const was = this.locked; this.locked = document.pointerLockElement === g.canvas; if (this.locked && !this.on) this.free(); else if (was && !this.locked) { if (!this.ours) this.leave(); this.ours = false; } });
    // These hear of the mouse before the rest of the game does, and keep to themselves what is meant for the gun.
    addEventListener('pointerdown', e => { if (e.target !== g.canvas || e.pointerType === 'touch') return; if (!this.on) { this.from = this.any && e.button === 0 ? { x: e.clientX, y: e.clientY } : null; return; } if (e.button === 0) { if (!this.locked) this.take(); } else if (!this.locked) return; g.sound.wake(); g.canvas.focus(); e.stopPropagation(); }, opt);
    // A second button, pressed while the first is down, is only told as a mouse button.
    let finger = false; addEventListener('pointerdown', e => { finger = e.pointerType === 'touch'; }, opt); addEventListener('mousedown', e => { if (!this.on || finger || e.target !== g.canvas) return; if (e.button === 0) this.down = this.tap = true; if (e.button === 2) this.near = true; }, opt); addEventListener('mouseup', e => { if (e.button === 0) this.down = false; if (e.button === 2) this.near = false; }, opt);
    addEventListener('pointerup', e => { if (this.on && this.locked && e.target === g.canvas) { e.stopPropagation(); return; } const f = this.from; this.from = null; if (!this.on && f && e.button === 0 && g.driving() && !g.taken() && Math.hypot(e.clientX - f.x, e.clientY - f.y) < 5) this.enter(); }, opt);
    addEventListener('pointermove', e => { if (!this.on || !this.locked) return; this.turn(clamp(e.movementX, -250, 250) * TURN, clamp(e.movementY, -250, 250) * TURN); e.stopPropagation(); }, opt);
    addEventListener('keydown', e => { if (e.key === 'Tab' && this.any && g.driving() && !g.ui.busy) e.preventDefault(); if (e.key === 'Escape' && this.on && !g.ui.busy) this.leave(); }, opt); addEventListener('blur', () => { this.down = this.near = false; });
  }
  private turn(x: number, y: number) { const k = 1 / this.zoom; this.yaw += x * k; this.pitch = clamp(this.pitch + y * k, LIFT, DOWN); }

  /** A new outing. It starts looking along the gun, from behind. */
  begin() {
    const sim = this.g.sim(), { mounts } = sim.aim; this.any = mounts.length > 0; this.told.clear(); this.wrong = { text: '', for: 0, clear: 0 }; this.zoom = 1; this.blend = 0; if (!this.any) return;
    const m = sim.m!, c = sim.bodies[m.main].worldCom(), top = Math.max(...m.parts.flatMap(p => cells(p).map(q => q[1] + 1))) + sim.pose(m.main).p[1]; this.high = top - c.y + 0.9; const { dir } = sim.aim.muzzle(mounts[0]); this.yaw = Math.atan2(-dir[2], -dir[0]); this.pitch = 0.09; this.enter();
    const n = this.g.store<number>('aimed', 0); if (n < 3) { this.g.keep('aimed', n + 1); this.g.ui.toast(mounts.some(o => o.movers.length) ? 'The gun follows your mouse' : 'The ring shows where your gun shoots', 'Click to fire, and hold the right button for a closer look. Esc frees the mouse, a click takes it back', 6500); }
  }
  end() { this.on = this.any = this.down = this.near = false; this.free(); this.box.hidden = true; for (const m of this.marks) m.e.remove(); this.marks = []; }
  /** Tab: from aiming to a free mouse, and back. */
  toggle() { if (!this.any) return; if (this.on) this.leave(); else this.enter(); }
  private enter() { const { view } = this.g; this.on = true; this.since = 0; if (this.blend < 0.01) { this.y = view.y; this.p = view.pitch; this.d = view.d; if (Math.abs(Math.atan2(Math.sin(view.yaw - this.yaw), Math.cos(view.yaw - this.yaw))) > 0.02 && this.told.has('left')) this.yaw = view.yaw; } this.yaw = this.y + Math.atan2(Math.sin(this.yaw - this.y), Math.cos(this.yaw - this.y)); view.pitch = EVEN; this.take(); this.hint(); }
  /** The mouse is free again. The guns stay as they are, and their keys move them. */
  private leave() { if (!this.on) return; const { view } = this.g; this.on = this.down = this.tap = this.near = false; this.told.set('left', 1); view.yaw = this.yaw; view.pitch = clamp(this.pitch, 0.08, 1); view.touched = this.asked; this.g.sim().aim.rest(); this.free(); this.hint(); }
  private take() { if (this.locked) return; try { const p = this.g.canvas.requestPointerLock() as unknown as Promise<void> | undefined; p?.catch?.(() => {}); } catch { /* without it the right button looks around */ } }
  private free() { if (document.pointerLockElement === this.g.canvas) { this.ours = true; document.exitPointerLock(); } }
  private hint() { if (this.g.driving()) this.g.hints(); }
  /** The mouse among the keys shown while driving. */
  hints(l: Hint[]): Hint[] { if (!this.any) return l; const { aim, m } = this.g.sim(), mine = new Set(aim.mounts.flatMap(o => [...o.movers.map(k => k.part), ...o.guns.map(g => g.breech)])), by = this.on ? (['a', 'b', 'c', 'fire'] as const).filter(c => m!.parts.every(p => p.channel !== c || mine.has(p))).map(c => KEY_NAMES[c].replace(' /', '')) : [], out = l.filter(x => !by.includes(x[0])); return [...(this.on ? [['Mouse', 'aim'], ['Click', 'fire']] : [['Click', 'aim again']]) as Hint[], ...out, ['Tab', this.on ? 'free the mouse' : 'aim again']]; }

  /** Is a click firing the guns on this key? Those on Enter, or all that are aimed if none is. */
  fires(ch: Channel) { if (!this.on || !this.down && !this.tap || this.g.ui.busy) return false; const keys = this.g.sim().aim.mounts.flatMap(o => o.guns.map(g => g.breech.channel)); return keys.includes('fire') ? ch === 'fire' : keys.includes(ch); }

  /** Once a frame, when the camera stands where it would without all this. */
  update(dt: number, clock: number, camera: THREE.PerspectiveCamera) {
    const { view } = this.g, sim = this.g.sim(); this.asked = clock; this.tap = false; if (!this.any || !this.g.driving()) { if (camera.zoom !== 1) { camera.zoom = 1; camera.updateProjectionMatrix(); } return; }
    const { mounts } = sim.aim, busy = this.g.ui.busy; if (!mounts.length && this.on) { this.leave(); this.any = mounts.length > 0; this.box.hidden = true; if (!sim.m!.parts.some(isSight)) return; }
    if (this.on && busy) { this.free(); this.down = false; } else if (this.on && !this.locked && !this.ours && this.told.get('busy')) this.take(); this.told.set('busy', +(this.on && busy));
    if (this.on) { view.touched = clock; this.yaw += view.yaw - this.told.get('yaw')! || 0; if (!busy) this.pitch = clamp(this.pitch + (view.pitch - EVEN), LIFT, DOWN); view.yaw = this.yaw; this.told.set('yaw', this.yaw); view.pitch = EVEN; } else this.told.delete('yaw');
    const want = this.on && this.near ? CLOSER : 1, z = Math.exp(Math.log(this.zoom) + (Math.log(want) - Math.log(this.zoom)) * (1 - Math.exp(-dt * 14))); this.zoom = Math.abs(z - want) < 0.002 ? want : z; if (camera.zoom !== this.zoom) { camera.zoom = this.zoom; camera.updateProjectionMatrix(); }
    this.since += dt; this.blend = clamp(this.blend + (this.on ? dt : -dt) * 2.4, 0, 1); const b = smooth(0, 1, this.blend);
    if (this.on) { const quick = 1 - Math.exp(-dt * (7 + 60 * smooth(0.25, 0.9, this.since))); this.y += (this.yaw - this.y) * quick; this.p += (this.pitch - this.p) * quick; view.y = this.y; }
    if (b > 0) {
      const c = Math.cos(this.p), f: V3 = [-Math.cos(this.y) * c, -Math.sin(this.p), -Math.sin(this.y) * c]; let eye: V3 = [view.at.x, view.at.y + this.high, view.at.z]; const low = Math.max(this.p, 0.05), g: V3 = [-Math.cos(this.y) * Math.cos(low), -Math.sin(low), -Math.sin(this.y) * Math.cos(low)]; let far = view.d; // what is looked at lies over the machine, not behind it. Looking up, the camera stays above the ground
      for (let i = 1; i <= 14; i++) { const t = (far * i) / 14, x = eye[0] - g[0] * t, yy = eye[1] - g[1] * t, zz = eye[2] - g[2] * t; if (yy < floorAt(x, zz) + 0.9) { far = Math.max(2, (far * (i - 1)) / 14); break; } } this.d += (far - this.d) * (1 - Math.exp(-dt * (far < this.d ? 18 : 4)));
      const was = this.P.copy(camera.position), turned = this.Q.copy(camera.quaternion); const o: V3 = [eye[0] - g[0] * this.d, eye[1] - g[1] * this.d, eye[2] - g[2] * this.d]; camera.position.set(...o); camera.lookAt(o[0] + f[0] * 50, o[1] + f[1] * 50, o[2] + f[2] * 50); eye = [o[0] + f[0] * this.d, o[1] + f[1] * this.d, o[2] + f[2] * this.d]; if (b < 1) { camera.position.lerp(was, 1 - b); camera.quaternion.slerp(turned, 1 - b); }
      if (this.on) { const { at, hit } = sees(sim, eye, f); sim.aim.at(at); this.range(hit ? Math.hypot(at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]) : null); }
    }
    this.box.hidden = busy; if (busy) return; this.look.hidden = !this.on; this.draw(dt, sim, camera); this.speak(dt, mounts[0]);
  }
  private range(d: number | null) { const t = d === null ? '' : `${d < 100 ? Math.round(d) : Math.round(d / 5) * 5}`; if (this.far.textContent !== t) this.far.textContent = t; }
  /** A ring for every gun, where its shell would come down. It fills up as the gun is loaded, and turns yellow on target. */
  private draw(dt: number, sim: Sim, camera: THREE.PerspectiveCamera) {
    const { mounts } = sim.aim, n = Math.min(mounts.length, 6), W = innerWidth / 2, H = innerHeight / 2; camera.updateMatrixWorld(); while (this.marks.length > n) this.marks.pop()!.e.remove(); while (this.marks.length < n) { const e = svg(GUN, 50); if (this.marks.length) e.style.scale = '0.72'; this.box.append(e); this.marks.push({ e, load: e.querySelector('.load')!, x: 0, y: 0, lit: false, full: -1, fresh: true }); }
    let all = this.on; this.marks.forEach((m, i) => {
      const o = mounts[i], p = sim.aim.lands(o), v = this.P.set(...p).applyMatrix4(camera.matrixWorldInverse), back = v.z > -0.5; v.applyMatrix4(camera.projectionMatrix); let x = back ? -v.x : v.x, y = back ? -v.y : v.y; const out = Math.max(Math.abs(x) / 0.94, Math.abs(y) / 0.9), gone = back || out > 1; if (gone) { if (back && out < 1e-3) x = 1; x /= Math.max(out, 1e-3); y /= Math.max(out, 1e-3); }
      const X = W + x * W, Y = H - y * H, k = m.fresh ? 1 : 1 - Math.exp(-dt * 30); m.fresh = false; m.x += (X - m.x) * k; m.y += (Y - m.y) * k; m.e.style.transform = `translate(${m.x.toFixed(1)}px,${m.y.toFixed(1)}px)`; m.e.style.opacity = gone ? '0.45' : '1';
      const lit = this.on && o.ready; if (lit !== m.lit) { m.lit = lit; this.tint(m.e, lit); } const full = o.guns.length ? Math.round(Math.max(...o.guns.map(g => sim.guns.loaded(g))) * 60) / 60 : 1; if (full !== m.full) { m.full = full; m.load.style.strokeDashoffset = String(AROUND * (1 - full)); } if (!lit) all = false;
    });
    if (all !== this.look.classList.contains('on')) { this.look.classList.toggle('on', all); this.tint(this.look, all); } const lead = mounts[0]; if (lead && this.on) { if (lead.off > 0.05) this.off = true; else if (lead.ready && this.off) { this.off = false; this.g.sound.click(); } }
  }
  private tint(e: HTMLElement, lit: boolean) { const c = `var(--color-${lit ? 'marker' : 'white'})`; e.querySelectorAll<SVGElement>('.lit').forEach(x => x.setAttribute('stroke', c)); e.querySelector('.dot')?.setAttribute('fill', c); }
  /** Why it does not get there: after a moment, for a few seconds, and not over and over. */
  private speak(dt: number, o?: Aimed) {
    const w = this.wrong, text = this.on && o && !o.byHand ? o.trouble ?? '' : ''; if (!text) { w.clear += dt; if (w.clear > 0.4) { w.for = 0; w.text = ''; } } else { w.clear = 0; if (text !== w.text) { w.text = text; w.for = 0; } w.for += dt; }
    const spent = this.told.get(w.text) ?? 0, show = !!w.text && w.for > 0.9 && spent < 4.5; if (show) this.told.set(w.text, spent + dt); if (show && this.says.textContent !== w.text) this.says.textContent = w.text; if (this.says.hidden === show) this.says.hidden = !show;
  }
}
