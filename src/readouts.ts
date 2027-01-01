import * as THREE from 'three';
import { lockText, wayText } from './controls.ts';
import { airFacts, limit, pace, reason } from './airfacts.ts';
import type { AirFacts } from './airfacts.ts';
import { balance } from './balance.ts';
import type { Balance, Foot } from './balance.ts';
import type { Build, Part } from './build.ts';
import { cells, defOf, dirOf } from './build.ts';
import type { Drive, Machine } from './drivetrain.ts';
import { turning } from './direction.ts';
import { Flow, Turned, flatOut } from './flow.ts';
import { DOING } from './freewheel.ts';
import type { V3 } from './math.ts';
import { add, clamp, cross, dot, mul, qinv, qrot, sub } from './math.ts';
import type { Ray } from './placement.ts';
import { pick } from './placement.ts';
import { rated, reach } from './power.ts';
import { budget, drawsOn, together } from './battery.ts';
import type { Sim } from './sim.ts';
import { GRAVITY, H } from './sim.ts';
import { fold, h, key, latch, meter } from './panel.ts';
import { HP, KG, RPM, SPEED, power, rpm, torque, weight } from './units.ts';
import { groundAt } from './world.ts';

/** What stands where on the screen. */
interface Places { root: HTMLElement; sideA: HTMLElement; sideB: HTMLElement; readAt: HTMLElement }
interface World {
  build: Build; bench: THREE.Object3D; scene: THREE.Scene; camera: THREE.Camera;
  machine: () => Machine; drive: () => Drive; sim: () => Sim; driving: () => boolean; ray: () => Ray | null;
  best: () => Record<string, number>; keep: (key: string, value: unknown) => void;
}
/** The shaft a part is about: for a gearbox or a differential, the one that comes out. */
const shaftOf = (p: Part) => { const d = defOf(p); return !d.shafts.length ? -1 : d.engine || d.joint || d.wheel || d.shafts.length === 1 ? 0 : 1; };
const forward = (parts: Part[]): V3 => { const s = parts.find(p => p.id === 'seat'); return s ? dirOf(s) : [1, 0, 0]; };

/** Quiet instruments: what the engines give, what a shaft does, and where the weight is. Off until asked for. */
export class Readouts {
  on: boolean; pins: number[] = [];
  /** Switches under the rest, while driving; there is no room for them above the tray. */
  extra: HTMLElement[] = []; /** those that only matter with flaps */ airy: HTMLElement[] = [];
  button = key('Readouts', 'Weight, balance point, engines and shafts (I)', () => this.toggle(), { cap: 'I', latch: true });
  marker: THREE.Object3D;
  private w: World; private places: Places; private box = h('div', { className: 'plate panel scroll max-h-full', hidden: true }); private tags: HTMLElement[] = [];
  private rows = new Map<string, { el: HTMLElement; bar: HTMLElement; value: HTMLElement }>(); private plan = h('div'); private said = h('p', { className: 'says mt-7 font-semibold' }); private tail = h('p', { className: 'says mt-6 text-label' }); private more: HTMLElement | null = null;
  private flow: Flow | null = null; private due = 0; private version = -1; private still: Balance | null = null; private flat: { speed: number; pull: number }[] = []; private feet: number[] = []; private easy: Float64Array = new Float64Array(0); private spun: number[] = [];
  /** what the bench says about lift and drag, and what the air does on the way */ private wind: AirFacts | null = null; private met = { drag: 0, speed: 0, gain: 0 };
  private work = { drawn: 0, want: 0, give: 0, most: 0, load: 0, speed: 0 }; private pointed: number | null = null; private peak = 0;

  constructor(places: Places, w: World, on: boolean) {
    this.w = w; this.places = places; this.on = on; places.sideA.append(this.box); places.readAt.append(this.button);
    this.marker = this.ball(); this.marker.add(this.disc('lift', '#2f8fd0', 'M32 14L46 32H37V49H27V32H18z'), this.disc('drag', '#d2691e', 'M14 32L32 18V27H49V37H32V46z')); w.scene.add(this.marker); this.show();
  }
  /** The black and white ball that engineers draw where the weight is, with a line down to the ground. */
  ball() {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!;
    for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(32, 32); g.arc(32, 32, 28, (k * Math.PI) / 2, ((k + 1) * Math.PI) / 2); g.fillStyle = k % 2 ? '#fff' : '#1d2a33'; g.fill(); } g.beginPath(); g.arc(32, 32, 28, 0, 7); g.lineWidth = 6; g.strokeStyle = '#ffc22e'; g.stroke();
    const o = new THREE.Group(), s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true })); s.scale.setScalar(0.95); s.renderOrder = 9;
    const l = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 6), new THREE.MeshBasicMaterial({ color: '#1d2a33', depthTest: false, transparent: true, opacity: 0.75 })); l.renderOrder = 8; l.name = 'line'; o.add(l, s); return o;
  }
  /** Where the wings carry it: a blue ball with an arrow up. Where the air holds it back: an orange one with an arrow backwards. */
  private disc(name: string, colour: string, arrow: string) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!; g.beginPath(); g.arc(32, 32, 28, 0, 7); g.fillStyle = colour; g.fill(); g.lineWidth = 5; g.strokeStyle = '#fff'; g.stroke(); g.fillStyle = '#fff'; g.fill(new Path2D(arrow));
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true })); s.scale.setScalar(0.8); s.renderOrder = name === 'lift' ? 10 : 7; s.name = name; s.visible = false; return s;
  }
  toggle() { this.on = !this.on; this.w.keep('readouts', this.on); this.show(); }
  private show() {
    latch(this.button, this.on); this.box.hidden = !this.on; this.marker.visible = this.on; this.due = 0; if (!this.on) { this.flow = null; const s = this.w.sim(); if (s) this.listen(s, false); this.pointed = null; this.tag(); }
  }
  private listen(s: Sim, on: boolean) { if (!on) { if (!this.needed) s.turned = null; } else if (!s.turned && s.m) s.turned = new Turned(s.m.nodes.length); }
  /** Set while something else also reads what turns the shafts. */
  needed = false;
  /** The machine went out, came back or changed: start afresh. */
  reset() { this.flow = null; this.version = -1; this.feet = []; this.peak = 0; this.due = 0; this.easy = new Float64Array(0); this.pins = this.pins.filter(u => this.w.build.parts.some(p => p.uid === u)); (this.w.driving() ? this.places.sideB : this.places.sideA).append(this.box); this.layout = ''; this.tag(); }

  // ---- shafts ----------------------------------------------------------------------------------
  /** What a shaft does while driving, or could do, for the tip beside the cursor. */
  about(p: Part): string {
    const i = shaftOf(p); if (!this.on || i < 0) return ''; const m = this.w.machine(), n = m.shaft(p.uid, i);
    if (this.w.driving()) { const w = this.spun[n] ?? 0, t = this.easy[n] ?? 0; return `${rpm(w)}, ${torque(t)}, ${power(w * t)}`; }
    this.bench(); const f = this.flat[n]; return !f || f.pull < 1e-3 ? '' : `flat out ${rpm(f.speed)}, or ${torque(f.pull)} held still`;
  }
  /** A click on a turning part pins its figures to it, and another takes them off. */
  pin() { const p = this.on ? this.under() : null; if (!p) return; this.pins = this.pins.includes(p.uid) ? this.pins.filter(u => u !== p.uid) : [...this.pins.slice(-2), p.uid]; this.tag(); }
  /** The part under the cursor on a machine that moves. */
  under(any = false): Part | null {
    const ray = this.w.ray(), s = this.w.sim(); if (!ray || !s.m) return null; let best: { t: number; p: Part } | null = null;
    s.m.bodies.forEach((list, i) => {
      const { p, q } = s.pose(i), back = qinv(q), o = qrot(back, sub(ray.o, p)), at = { o: [o[0], o[1] - 0.5, o[2]] as V3, d: qrot(back, ray.d) }, solid = list.filter(x => defOf(x).layer !== 'link'), first = pick({ parts: solid } as Build, at, false);
      // The end of an axle in the hole of a beam counts as the axle.
      const turns = !any && first?.part && shaftOf(first.part) < 0 ? pick({ parts: solid.filter(x => shaftOf(x) >= 0) } as Build, at, false) : null, got = turns?.part && turns.t < first!.t + 1.1 ? turns : first;
      if (got?.part && (!best || got.t < best.t)) best = { t: got.t, p: got.part };
    });
    const hit = (best as { t: number; p: Part } | null)?.p ?? null; return hit && (any || shaftOf(hit) >= 0) ? hit : null;
  }
  private tag() {
    const want = this.on && this.w.driving() ? [...new Set([...this.pins, ...(this.pointed === null ? [] : [this.pointed])])] : [];
    while (this.tags.length < want.length) { const e = h('div', { className: 'tag' }); this.tags.push(e); this.places.root.append(e); }
    this.tags.forEach((e, i) => { e.hidden = i >= want.length; e.dataset.uid = String(want[i] ?? ''); e.classList.toggle('pinned', this.pins.includes(want[i])); });
  }

  // ---- every frame ---------------------------------------------------------------------------------
  tick(dt: number) {
    if (!this.on) return; const { sim, driving } = this.w, s = sim(), out = driving();
    if (out) this.ride(dt, s); else { this.bench(); this.due -= dt; if (this.due <= 0) { this.due = 0.2; this.rest(); } }
    this.place(out, s);
  }
  private ride(dt: number, s: Sim) {
    if (this.version !== this.w.build.version) this.bench();
    const m = s.m!; this.listen(s, true); if (!this.flow || this.easy.length !== m.nodes.length) { this.flow = new Flow(m); this.easy = new Float64Array(m.nodes.length); this.spun = m.nodes.map(() => 0); }
    const t = s.turned!, k = 1 - Math.exp(-dt * 7); if (t.steps && !this.needed) { this.flow.read(t, s.drive!, H); t.clear(); } else if (this.needed) this.flow = this.shared ?? this.flow;
    s.drive!.speeds().forEach((w, i) => { this.easy[i] += (this.flow!.carried[i] - this.easy[i]) * k; this.spun[i] += (w - this.spun[i]) * k; });
    let give = 0, full = 0, push = 0, speed = 0, drawn = 0, want = 0; for (const e of s.engines) { give += Math.max(0, e.give * e.speed); if (drawsOn(e.part)) { drawn += Math.max(0, e.give * e.speed); want += e.want; } push += Math.max(0, e.give); full += reach(rated(e), Math.abs(e.speed)); speed = Math.max(speed, Math.abs(e.speed)); }
    const o = this.work; o.give += (give - o.give) * k; o.most = together(m, s.engines); o.drawn += (drawn - o.drawn) * k; o.want += (want - o.want) * k; o.load += ((full ? push / full : 0) - o.load) * k; o.speed += (speed - o.speed) * k;
    s.wheels.forEach((w, i) => { const l = w.grounded ? w.press : 0; this.feet[i] = (this.feet[i] ?? l) + (l - (this.feet[i] ?? l)) * k; });
    // The fastest shaft of all: what a gearbox built for speed is about.
    let top = 0; m.nodes.forEach((n, i) => { if (!n.loose) top = Math.max(top, Math.abs(this.spun[i])); }); this.peak = top;
    const name = this.w.build.name, best = this.w.best(), now = Math.round(top * RPM); if (now > (best[name] ?? 0) + 1) { delete best[name]; best[name] = now; const ks = Object.keys(best); if (ks.length > 40) delete best[ks[0]]; this.dirty = true; }
    const p = this.under(); this.pointed = p?.uid ?? null; this.tag(); this.due -= dt; if (this.due > 0) return; this.due = 0.16;
    if (s.engines.length) { this.row('Power', o.most ? o.give / o.most : 0, `${Math.round(Math.max(0, o.give) * HP).toLocaleString('en-US')} of ${power(o.most)}`); this.row('Load', o.load, `${Math.round(clamp(o.load, 0, 1) * 100)} %`); this.row(s.engines.length > 1 ? 'Engines' : 'Engine', o.speed / Math.max(...s.engines.map(e => rated(e).speed)), rpm(o.speed)); }
    const cell = budget(m, s.engines); if (cell) this.row('Battery', cell.gives ? o.drawn / cell.gives : 0, cell.gives ? `${Math.round(o.drawn * HP).toLocaleString('en-US')} of ${power(cell.gives)}` : 'no pack');
    const lock = lockText(s); if (lock) this.row('Diff lock', -1, lock); const way = wayText(s); if (way) this.row('Freewheel', -1, way); const gear = s.shifter.shown()?.says; if (gear) this.row('Gear', -1, gear);
    const flies = this.fly(s, dt), v = this.met.speed, air = this.met.drag * v, eats = o.give > 1 ? air / o.give : 0; if (v > 4) this.row('Air', eats, `${power(air)}`);
    const topped = v > 8 && o.load > 0.05 && Math.abs(this.met.gain) < 0.35 && s.engines.length > 0 && s.engines.some(e => e.load > 0.1), why = topped ? limit(s.engines, s.engines.map(e => Math.abs(e.speed)), o.give, air, m) : null;
    const record = best[name] ?? 0; this.row('Fastest', record ? (top * RPM) / record : 0, rpm(top)); this.say(this.tail, `Fastest shaft so far: ${record.toLocaleString('en-US')} RPM. ${cell && !cell.gives ? 'The motors have no Battery pack to run on. ' : cell && o.want > cell.gives * 1.05 ? `The motors could use ${power(o.want)} now, and the packs give ${power(cell.gives)}. ` : ''}${why === 'packs' ? 'Top speed: the packs give no more. ' : why === 'air' ? `Top speed: the air takes ${Math.round(clamp(eats, 0, 1) * 100)} % of the power. ` : why === 'revs' ? 'Top speed: out of revs, not held by the air. A taller gear would go faster. ' : why === 'pull' ? 'Top speed: geared too high for the engines to give their best. ' : ''}${this.pins.length ? 'Click a pinned part to let it go.' : 'Point at a gear or wheel to read it, click to pin.'}`);
    const c = this.middle(s), f = s.forward(), main = s.pose(m.main), at = qrot(qinv(main.q), sub(c.at, main.p)); this.draw(at, s.wheels.map((w, i) => ({ x: w.centre[0], z: w.centre[2], load: (this.feet[i] ?? 0) / GRAVITY })), c.mass, 0, null, f, m.parts);
    this.shown([...(flies ? ['Airspeed', 'Height'] : []), ...(gear ? ['Gear'] : []), ...(lock ? ['Diff lock'] : []), ...(way ? ['Freewheel'] : []), ...(s.engines.length ? ['Power', ...(v > 4 ? ['Air'] : []), 'Load', s.engines.length > 1 ? 'Engines' : 'Engine', ...(cell ? ['Battery'] : [])] : []), 'Fastest']);
  }
  /** Speed through the air, height, and how near the wings are to letting go. Says whether it flies at all. */
  private fly(s: Sim, dt: number): boolean {
    const b = s.bodies[s.m!.main], v = b.linvel(), c = b.worldCom(), speed = Math.hypot(v.x, v.y, v.z), step = Math.max(dt, 0.16), k = 0.35; this.met.gain += ((speed - this.met.speed) / step - this.met.gain) * 0.3; this.met.speed += (speed - this.met.speed) * k; this.met.drag += (Math.max(0, s.air.drag) - this.met.drag) * k;
    if (!s.flaps.length && !s.m!.parts.some(p => defOf(p).lift)) return false; const slow = s.flaps.length ? s.slow : 0;
    this.row('Airspeed', s.flaps.length ? 1 - s.air.near : -1, slow ? `${Math.round(speed * SPEED.each)}, min ${Math.round(slow * SPEED.each)}` : pace(speed)); this.row('Height', -1, `${Math.max(0, Math.round(c.y - groundAt(c.x, c.z)))} studs`); return true;
  }
  /** Set by whoever reads the shafts already, so they are not read twice. */
  shared: Flow | null = null;
  dirty = false;
  private middle(s: Sim) { let mass = 0, at: V3 = [0, 0, 0]; const mine = s.whole(); for (const b of s.bodies.filter((_, i) => mine[i])) { // without what came off
    const c = b.worldCom(), k = b.mass(); mass += k; at = add(at, mul([c.x, c.y, c.z], k)); } return { mass, at: mul(at, 1 / (mass || 1)) }; }
  /** Weigh what is on the bench, and try its engines in the head. */
  private bench() {
    const { build, machine, drive } = this.w; if (this.version === build.version) return; this.version = build.version; const m = machine();
    this.still = balance(build.parts, p => !!m.nodes[m.shaft(p.uid, 0)]?.loose); const way = forward(build.parts), runs = turning(m, drive(), way, this.still.at); this.flat = flatOut(m, drive(), runs); this.wind = build.parts.length ? airFacts(m, drive(), runs, this.still, way) : null;
  }
  private rest() {
    const b = this.still!, { build, machine } = this.w, m = machine(), engines = m.parts.filter(p => defOf(p).engine), runs = engines.map(part => ({ part, road: part.tune !== 1 })), power1 = together(m, runs), cell = budget(m, runs);
    this.box.classList.toggle('empty', !build.parts.length); let top = 0, who: Part | null = null; m.nodes.forEach((n, i) => { const f = this.flat[i]; if (!n.loose && f && f.speed > top + 1e-6) { top = f.speed; who = build.parts.find(p => n.parts.has(p.uid) && !defOf(p).engine) ?? null; } });
    if (engines.length) { this.row('Engines', -1, `${Math.round(power1 * HP).toLocaleString('en-US')} hp`); this.row('Per tonne', -1, `${Math.round((power1 * HP) / (b.mass * KG / 1000))} hp`); if (top) this.row('Fastest', -1, rpm(top)); }
    if (cell) { this.row('Packs give', -1, cell.gives ? power(cell.gives) : 'nothing yet'); this.row('Wanted', -1, power(cell.wants)); }
    const air = this.wind, go = air?.top; if (go) this.row('Top speed', -1, pace(go.speed)); if (air?.plane) this.row('Lifts off', -1, pace(air.lift!.slow * 1.3));
    this.shown([...(engines.length ? ['Engines', 'Per tonne', ...(cell ? ['Packs give', 'Wanted'] : []), ...(top ? ['Fastest'] : [])] : []), ...(go ? ['Top speed'] : []), ...(air?.plane ? ['Lifts off'] : [])]); this.draw(b.at, b.feet, b.mass, b.lift, b.falls, forward(build.parts), build.parts);
    const best = this.w.best()[build.name], w = who as Part | null; this.say(this.tail, go ? `${reason(go)}.` : engines.length && top ? `${w ? `The ${defOf(w).name} turns fastest` : 'That is'} with nothing to push.${best ? ` Best on a drive: ${best.toLocaleString('en-US')} RPM.` : ''} Point at any shaft for its own figures.` : cell && !cell.gives ? 'These motors run on Battery packs, and there is none on the machine yet.' : '');
  }

  // ---- drawing --------------------------------------------------------------------------------------
  private say(e: HTMLElement, t: string) { if (e.textContent !== t) e.textContent = t; e.hidden = !t; }
  private row(name: string, part: number, value: string) {
    let r = this.rows.get(name); if (!r) { const { e, bar } = meter(0, 'flex-1'), v = h('b', { className: 'val' }), el = h('div', { className: 'fact' }, h('span', { className: 'lab w-54' }, name), e, v); r = { el, bar, value: v }; this.rows.set(name, r); }
    if (r.value.textContent !== value) r.value.textContent = value; r.bar.parentElement!.style.visibility = part < 0 ? 'hidden' : ''; r.bar.style.width = `${clamp(part, 0, 1) * 100}%`;
  }
  private layout = '';
  private shown(names: string[]) { const out = this.w.driving(), air = out && this.w.sim().flaps.length > 0, k = `${names.join()}${out}${air}`; if (this.layout === k) return; this.layout = k; for (const e of this.airy) e.hidden = !air; if (out) this.more ??= fold('ways', 'Helpers, breaking and robots', false, ...this.extra); this.box.replaceChildren(h('h2', { className: 'mb-5 border-b-2 border-text pb-5' }, 'Readouts'), ...names.map(n => this.rows.get(n)!.el), this.plan, this.said, this.tail, ...(out && this.more ? [this.more] : [])); }
  /** The machine from above, nose up: its wheels with what each carries, and the balance point. */
  private draw(at: V3, feet: Foot[], mass: number, lift: number, falls: [number, number] | null, f: V3, parts: Part[]) {
    const r = cross(f, [0, 1, 0]), W = 240, HH = 128, seen = (x: number, z: number): [number, number] => [x * r[0] + z * r[2], -(x * f[0] + z * f[2])];
    const all = parts.filter(p => p.id !== 'balloon').flatMap(p => cells(p)).map(c => seen(c[0], c[2])).concat(feet.map(p => seen(p.x, p.z))); if (!all.length) { this.plan.replaceChildren(); this.say(this.said, ''); return; }
    const lo = [0, 1].map(i => Math.min(...all.map(a => a[i])) - 0.5), hi = [0, 1].map(i => Math.max(...all.map(a => a[i])) + 0.5), many = feet.length > 6, k = Math.min((W - (many ? 20 : 96)) / (hi[0] - lo[0]), (HH - 16) / (hi[1] - lo[1]), 12), mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2], X = (x: number) => (W / 2 + (x - mid[0]) * k).toFixed(1), Y = (y: number) => (HH / 2 + (y - mid[1]) * k).toFixed(1);
    const sum = feet.reduce((s, p) => s + p.load, 0) || 1, wheels = feet.map(p => { const [x, y] = seen(p.x, p.z), left = x < mid[0] - 0.01, part = p.load / sum, w = Math.max(3.5, k * 0.9), t = Math.max(8, k * 2.2); return `<rect x="${+X(x) - w / 2}" y="${+Y(y) - t / 2}" width="${w}" height="${t}" rx="2" class="${part < 0.02 ? 'fill-none stroke-label stroke-[1.5]' : 'fill-glow'}"/>${many ? '' : `<text class="fill-glow font-mono text-tiny font-semibold" x="${left ? +X(x) - w / 2 - 4 : +X(x) + w / 2 + 4}" y="${+Y(y) + 5}" text-anchor="${left ? 'end' : 'start'}">${Math.round(p.load * KG).toLocaleString('en-US')}</text>`}`; }).join('');
    const [cx, cy] = seen(at[0], at[2]), a = +X(cx), b = +Y(cy), q = 7; this.plan.className = 'screen mt-9 rounded-key'; this.plan.innerHTML = `<svg class="block w-full" viewBox="0 0 ${W} ${HH}" role="img" aria-label="Seen from above: the balance point and the weight on each wheel, in kg"><rect class="fill-well" x="${X(lo[0])}" y="${Y(lo[1])}" width="${((hi[0] - lo[0]) * k).toFixed(1)}" height="${((hi[1] - lo[1]) * k).toFixed(1)}" rx="5"/><path class="fill-label" d="M${X(mid[0])} 1l5 6h-10z"/>${wheels}<circle cx="${a}" cy="${b}" r="${q}" class="fill-glow stroke-screen stroke-2"/><path d="M${a} ${b}v-${q}a${q} ${q} 0 0 1 ${q} ${q}zM${a} ${b}v${q}a${q} ${q} 0 0 1 -${q} -${q}z" class="fill-screen"/>${this.spots(seen, X, Y)}</svg>`;
    const line = feet.map(p => dot([p.x, 0, p.z], f)), half = (Math.min(...line) + Math.max(...line)) / 2, front = feet.reduce((s, p, i) => s + (line[i] > half + 0.01 ? p.load : 0), 0) / sum, two = Math.max(...line) - Math.min(...line) > 0.5, total = weight(mass);
    const way = falls && (Math.abs(falls[0] * f[0] + falls[1] * f[2]) > 0.7 ? (falls[0] * f[0] + falls[1] * f[2] < 0 ? 'forwards' : 'backwards') : 'to the side');
    if (this.wind?.says && (!this.w.driving() || !feet.some(f => f.load > mass * 0.02))) { this.say(this.said, `${total}. ${this.wind.says}`); this.said.classList.toggle('text-alarm', this.wind.bad); return; }
    this.say(this.said, `${total}${lift ? `, balloons lift ${weight(lift / GRAVITY)}` : ''}. ${falls ? `It will tip ${way}: the balance point is outside the wheels` : feet.length && two ? `${Math.round(front * 100)} % on the front wheels, ${100 - Math.round(front * 100)} % on the back` : 'The ball shows the balance point'}`); this.said.classList.toggle('text-alarm', !!falls);
  }
  /** Lift and drag points, on the plan of the machine from above. */
  private spots(seen: (x: number, z: number) => [number, number], X: (x: number) => string, Y: (y: number) => string) {
    const w = this.wind; if (!w?.plane) return ''; const [lx, ly] = seen(w.lift!.at[0], w.lift!.at[2]); return `<circle cx="${X(lx)}" cy="${Y(ly)}" r="6" class="fill-lift stroke-screen stroke-[1.5]"/><path d="M${X(lx)} ${+Y(ly) - 4}l3.6 5h-7.2z" class="fill-screen"/>`;
  }
  private P = new THREE.Vector3();
  /** Keep the ball and the tags where they belong. */
  private place(out: boolean, s: Sim) {
    const { bench, camera, build } = this.w, ball = this.marker; let ground = 0;
    if (out) { const c = this.middle(s); ball.position.set(...c.at); ground = c.at[1] - 1.4; } else { const b = this.still; ball.visible = !!b && b.mass > 0; if (b) ball.position.set(b.at[0], b.at[1] + bench.position.y, b.at[2]); }
    const w = this.wind, q0 = out ? s.pose(s.m!.main) : null, home = out ? ball.position : null; for (const [name, at] of [['lift', w?.plane ? w.lift!.at : null], ['drag', w && w.drag.k && (w.top || w.plane) ? w.drag.at : null]] as const) {
      const o = ball.getObjectByName(name)!; o.visible = !!at; if (!at) continue; if (q0 && home) o.position.set(...add(q0.p, qrot(q0.q, at))).sub(home); else o.position.set(at[0] - ball.position.x, at[1] + bench.position.y - ball.position.y, at[2] - ball.position.z);
    }
    const l = ball.getObjectByName('line')!, d = Math.max(0.05, ball.position.y - ground); l.scale.y = d; l.position.y = -d / 2;
    for (const e of this.tags) if (!e.hidden) {
      const uid = +e.dataset.uid!, p = build.parts.find(q => q.uid === uid), b = s.m?.bodyOf.get(uid); if (!p || b === undefined) { e.hidden = true; continue; } const { p: at, q } = s.pose(b), cs = cells(p), c = cs[cs.length >> 1], v = this.P.set(...add(at, qrot(q, [c[0], c[1] + 0.5, c[2]]))).project(camera);
      e.style.visibility = v.z < 1 ? '' : 'hidden'; e.style.transform = `translate(${Math.round((v.x + 1) * innerWidth / 2 + 14)}px, ${Math.round((1 - v.y) * innerHeight / 2 - 44)}px)`; const name = defOf(p).name + (defOf(p).oneway && s.ways ? `: ${DOING[s.ways.does(uid)].toLowerCase()}` : ''), t = this.about(p).split(', '), k = `${name}|${t.join('|')}`; if (e.dataset.k !== k && (this.due > 0.13 || !e.dataset.k)) { e.dataset.k = k; e.replaceChildren(h('span', {}, name), h('b', {}, t[0]), h('span', {}, `${t[1]}, ${t[2]}`)); }
    }
  }
}
