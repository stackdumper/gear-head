import { choirs, doing, shares } from './enginesound.ts';
import type { Choir } from './enginesound.ts';
import { EngineRoom } from './enginevoice.ts';
import type { Weak } from './hearing.ts';
import { Hearing, groanOf } from './hearing.ts';
import { defOf } from './build.ts';
import { clamp } from './math.ts';
import type { Bus, Play, Volumes } from './mixer.ts';
import { Knob, Loop, Mixer, volumesFrom } from './mixer.ts';
import type { ShotName } from './noises.ts';
import { RoadSound } from './roadsound.ts';
import type { Engine, Input, Sim } from './sim.ts';
import type { Strain } from './strain.ts';
import { Surroundings, sideOf } from './surroundings.ts';

const read = (k: string) => { try { return localStorage.getItem(`gearhead.${k}`); } catch { return null; } }, write = (k: string, v: string) => { try { localStorage.setItem(`gearhead.${k}`, v); } catch { /* storage full or blocked: play on */ } };
const saved = () => { try { return volumesFrom(JSON.parse(read('volume') ?? 'null')); } catch { return volumesFrom(null); } };
/** What each part of a machine sounds like when it gives way. */
const BREAKS: Record<Weak, ShotName> = { stud: 'breakstud', teeth: 'breakteeth', chain: 'breakchain', track: 'breaktrack', joint: 'breaklink', link: 'breaklink', shaft: 'breakshaft', box: 'breakbox', ring: 'breakbox', wheel: 'breakshaft' };
/** And how it complains before that. */
const GROANS: Record<Weak, ShotName> = { stud: 'creak', teeth: 'grind', chain: 'creak', track: 'creak', joint: 'groan', link: 'groan', shaft: 'groan', box: 'grind', ring: 'groan', wheel: 'groan' };
const FAR = 24, /** engines run all the time, so they stay well under everything that only happens now and then */ ENGINES = 0.27;

/**
 * All sound is made here, so there is nothing to download. This is the desk that the rest of the game plays on: one short word for everything
 * that happens. How each noise is made stands in noises.ts and enginesound.ts, what there is to hear on the road in hearing.ts.
 */
export class Sound {
  ctx: AudioContext | null = null; on = read('sound') !== 'off'; volumes: Volumes = saved();
  private m: Mixer | null = null; private room!: EngineRoom; private road!: RoadSound; private place_!: Surroundings; private roar!: Loop; private echo!: DelayNode; private zoom!: Knob; private ear = new Hearing();
  private groups: Choir[] = []; private then = 0; private camera = { x: 0, z: 0, yaw: 0.7, far: 26 }; private noise = 0; private out = false; private tired = 0; private linked = 0; private weak: Weak = 'stud'; private look = 0; private count = 0;

  constructor() { if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => this.settle()); }
  /** Browsers only allow sound after a click or key press. */
  wake() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.settle(); return; } if (typeof AudioContext === 'undefined') return;
    const c = this.ctx = new AudioContext({ latencyHint: 'balanced' }), m = this.m = new Mixer(c, this.volumes); this.room = new EngineRoom(m); this.road = new RoadSound(m); this.place_ = new Surroundings(m); this.roar = new Loop(m, 'roar', 'effects', 'lowpass', 3000, 0.5); this.zoom = new Knob(c, m.bus.engines.gain, ENGINES, 0.2);
    this.echo = c.createDelay(1); this.echo.delayTime.value = 0.38; const fb = c.createGain(); fb.gain.value = 0.34; this.echo.connect(fb).connect(this.echo); fb.connect(m.bus.music); this.settle();
  }
  /** Heard now: switched on, and the window is in front. */
  private get live() { return this.on && !!this.m && !(typeof document !== 'undefined' && document.hidden); }
  private settle() {
    const { ctx, m } = this; if (!ctx || !m) return; m.master(this.live ? 1 : 0);
    if (this.live) void ctx.resume().catch(() => {}); else setTimeout(() => { if (!this.live) void ctx.suspend().catch(() => {}); }, 250); // nobody hears it, so nothing needs working out
    m.master(this.live ? this.whole : 0);
  }
  private get whole() { return (this.volumes.all / 0.8) ** 1.8 * 0.8; }
  toggle() { this.on = !this.on; write('sound', this.on ? 'on' : 'off'); this.settle(); return this.on; }
  /** Sets a volume, from 0 to 1, and remembers it. */
  volume(n: 'all' | Bus, x: number) { this.volumes[n] = clamp(x, 0, 1); write('volume', JSON.stringify(this.volumes)); if (n === 'all') { if (this.live) this.m!.master(this.whole); } else this.m?.volume(n, this.volumes[n]); }

  private play(n: ShotName, p?: Play) { return this.live && this.m!.play(n, p); }
  private pluck(freq: number, vol: number, len: number, type: OscillatorType = 'sine', when = 0, bus: Bus = 'effects', wet = true, pan = 0) {
    if (!this.live) return; const c = this.ctx!, t = c.currentTime + when, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + len); if (pan) o.connect(g).connect(new StereoPannerNode(c, { pan })).connect(this.m!.bus[bus]); else o.connect(g).connect(this.m!.bus[bus]); if (wet) g.connect(this.echo); o.start(t); o.stop(t + len); o.onended = () => g.disconnect();
  }
  /** How far to the left or right of the picture a place is, and how much is left of a sound from there. */
  side(x: number, z: number) { const { camera: c } = this, dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz); return sideOf(dx, dz, c.yaw) * clamp(d / 14, 0, 0.85); }

  // ---- at the bench. Small and close, and a little softer when a lot of it comes in a row -----------------------
  private touch(n: ShotName, level: number, rate = 1) { this.tired = Math.min(6, this.tired + 1); this.play(n, { level: level / (1 + 0.13 * this.tired), rate: rate * (0.97 + 0.06 * Math.random()) }); }
  click() { this.touch('turn', 0.2, 0.92); }
  pop() { this.touch('remove', 0.17); }
  nope() { this.touch('nope', 0.2); }
  /** Parts put on the bench: what they are is heard, and that heavy ones are heavy. */
  place(ids: string[], joins = false) {
    let n: ShotName = 'place', mass = 0; for (const id of ids) { const d = defOf({ id }); if (d.mass < mass) continue; mass = d.mass; n = d.engine || d.box && d.mass > 2 ? 'placeengine' : d.wheel ? 'placewheel' : d.gear || d.sprocket ? 'placegear' : d.layer === 'axle' ? 'placeaxle' : d.layer === 'link' ? 'placelink' : 'place'; }
    this.touch(n, 0.24, clamp(1.08 - 0.1 * Math.log2(1 + mass), 0.75, 1.1)); if (joins) this.m && this.live && this.m.play('mesh', { level: 0.13, when: 0.07 });
  }
  turn(back = false) { this.touch('turn', 0.18, back ? 0.9 : 1.04); }
  /** Longer goes up, shorter goes down; `size` is how long it is now. */
  stretch(by: number, size = 5) { this.touch('stretch', 0.2, clamp(1.25 - 0.3 * Math.log2(Math.max(1, size)) / 3 + 0.06 * Math.sign(by), 0.7, 1.4)); }
  swap() { this.touch('mesh', 0.2); }
  paint() { this.touch('paint', 0.11); }
  undo() { this.touch('undo', 0.2); }
  redo() { this.touch('undo', 0.2, 1.12); }
  leave() { this.play('out', { level: 0.22 }); }

  // ---- out there ---------------------------------------------------------------------------------------------------
  private knocked = 0;
  /** Things bumping into each other: harder is louder, further away is softer. */
  knock(kind: 'wood' | 'pin' | 'ball' | 'frame' | 'piece', force: number, far: number, pan = 0) {
    const c = this.ctx; if (!c || c.currentTime < this.knocked) return; this.knocked = c.currentTime + 0.045; // a tumbling tower is a rattle, not a roar
    const own = kind === 'frame', k = clamp(force / (own ? 13 : 9), 0.1, 1); this.play(kind, { level: k ** 0.8 * (own ? 0.62 : 0.4) / (1 + far / FAR), rate: (1.1 - 0.22 * k) * (0.95 + 0.1 * Math.random()), pan });
  }
  private creaked = 0;
  /** Something is close to its limit: a groan that comes faster, louder and higher the closer it gets. What it is, is heard too. */
  creak(load: number) { const c = this.ctx, g = groanOf(load); if (!c || !g || c.currentTime < this.creaked) return; this.creaked = c.currentTime + g.every * (0.8 + 0.4 * Math.random()); this.play(GROANS[this.weak], { level: 0.42 * g.loud, rate: g.pitch * (0.94 + 0.12 * Math.random()), pan: 0.5 * Math.random() - 0.25, must: load > 1 }); }
  private warned = 0;
  /** The reed in a wing that hums before it stalls, and then does not stop. */
  stall(near: number) { const c = this.ctx; if (!c || c.currentTime < this.warned) return; const k = clamp((near - 0.85) / 0.35, 0, 1); this.warned = c.currentTime + 0.34 - 0.18 * k; this.pluck(620 + 60 * k, 0.045 + 0.05 * k, 0.16, 'square', 0, 'effects', false); this.pluck(626 + 60 * k, 0.045 + 0.04 * k, 0.16, 'sawtooth', 0, 'effects', false); }
  /** It let go. Everything else steps back for a moment. */
  snap(kind: Weak = 'stud') { if (!this.live) return; this.m!.duck(); this.play(BREAKS[kind], { level: 0.85, rate: 0.94 + 0.12 * Math.random(), must: true }); }
  /** Something of the meadow snaps: a dry crack, then it comes down. Leaves only rustle. */
  crack(kind: string, force: number, far: number, pan = 0) {
    const v = clamp(0.3 + force / 45, 0.3, 1) * 0.6 / (1 + far / FAR), leafy = kind === 'hedge' || kind === 'bush', big = kind === 'tree' || kind === 'pole'; this.play(kind === 'rock' ? 'crumble' : leafy ? 'rustle' : big ? 'snaptree' : 'snaptwig', { level: v, rate: 0.9 + 0.2 * Math.random(), pan }); if (kind === 'lantern') this.play('glass', { level: v * 0.7, when: 0.05, pan });
  }
  /** Links of a track running over their wheels; call it every frame. */
  clatter(speed: number, _dt = 0) { if (!this.live) return; this.linked = 3; this.road.links(speed); }
  shift() { this.play('shift', { level: 0.24, rate: 0.96 + 0.08 * Math.random() }); }
  private sucked = 0;
  /** Wheels churning through mud: wet slaps, more of them the harder they churn. Loose sand is heard from the tyres alone. */
  squelch(loud: number, sand: boolean) {
    if (sand || !this.live || loud < 0.04) return; const t = performance.now() / 1000; if (t < this.sucked) return; const k = clamp(loud, 0, 1); this.sucked = t + 0.24 - 0.13 * k + Math.random() * 0.06;
    this.play('squelch', { level: 0.09 + 0.17 * k, rate: 0.8 + 0.45 * Math.random() });
  }
  private busyUntil: Record<string, number> = {};
  /** Many small guns at once are a rattle, not a roar: the same noise again only after a moment. */
  private often(n: ShotName, every: number, p: Play) { const c = this.ctx; if (!c || c.currentTime < (this.busyUntil[n] ?? 0)) return; this.busyUntil[n] = c.currentTime + every; this.play(n, p); }
  /** A gun goes off. `power` is its push, `of` which gun it is. */
  shot(power: number, far: number, pan = 0, of = 'breech') {
    if (of === 'machinegun') { this.often('rattle', 0.045, { level: 0.36 / (1 + far / 80), rate: 0.94 + 0.12 * Math.random(), pan }); return; } if (of === 'autocannon') { this.often('pound', 0.06, { level: 0.5 / (1 + far / 95), rate: 0.95 + 0.1 * Math.random(), pan }); return; }
    if (of === 'heavybreech') { this.m?.duck(0.35, 0.6); this.play('heavygun', { level: 0.95 / (1 + far / 160), rate: 0.96 + 0.08 * Math.random(), pan, must: true }); return; } const k = clamp(power / 260, 0, 1); this.m?.duck(); this.play('gun', { level: (0.5 + 0.4 * k) / (1 + far / 110), rate: 1.25 - 0.4 * k, pan, must: true }); }
  /** A rocket motor lights, and all that burn now, as loud as they are together from here. */
  ignite(far: number, big: boolean, pan = 0) { this.play('ignite', { level: 0.6 / (1 + far / 90), rate: big ? 0.72 : 1.05, pan, must: true }); }
  burn(loud: number, big: boolean, pan = 0) { if (this.live) this.roar.set(Math.min(0.75, loud), big ? 0.75 : 1.1, big ? 2200 : 3600, pan); }
  /** A small round strikes something. */
  tap(on: 'ground' | 'machine' | 'thing', power: number, far: number, pan = 0) { this.often(on === 'ground' ? 'thud' : 'ping', 0.07, { level: Math.min(0.3, 0.07 + power / 90) / (1 + far / 60), rate: 0.9 + 0.3 * Math.random(), pan }); }
  /** A shell goes off, or something `size` times as strong. */
  blast(far: number, pan = 0, size = 1) { if (size < 0.6) { this.often('burst', 0.05, { level: 0.5 / (1 + far / 100), rate: 0.94 + 0.12 * Math.random(), pan }); return; } if (size > 1.2) { this.m?.duck(0.35, 0.6); this.play('boom', { level: 1 / (1 + far / 180), rate: 0.74 + 0.08 * Math.random(), pan, must: true }); return; } this.play('boom', { level: 0.9 / (1 + far / 130), rate: 0.94 + 0.12 * Math.random(), pan, must: far < 150 }); }
  /** A solid shell strikes something. */
  hit(on: 'ground' | 'machine' | 'thing', power: number, far: number, pan = 0) { this.play(on === 'machine' ? 'clang' : on === 'ground' ? 'thud' : 'crumble', { level: Math.min(0.7, 0.2 + power / 300) / (1 + far / 70), rate: 0.9 + 0.2 * Math.random(), pan }); }
  /** One note higher for every ring. */
  ring(n: number) { const f = [523, 587, 659, 784, 880, 1047, 1175, 1319][(n - 1) % 8]; this.pluck(f, 0.14, 0.9); this.pluck(f * 1.5, 0.07, 1.1, 'sine', 0.07); }
  /** A runaway robot: up when it is after somebody, down when it runs away, and long when it has just noticed. Four short ones mean that it is about to shoot. `quack` is the duck, and it is not amused. */
  robot(says: 'cross' | 'shy' | 'after' | 'away' | 'hello' | 'aims' | 'huh' | 'cheers' | 'down' | 'quack', far: number, pan = 0) { const loud = 0.12 / (1 + far / 60), n = { cross: [440, 440, 660], shy: [880, 740, 587], after: [440, 554], away: [784, 659], hello: [659, 880], aims: [1319, 1319, 1319, 1319], huh: [392, 370], cheers: [523, 659, 784, 1047], down: [587, 440, 330, 220], quack: [310, 250] }[says], gap = says === 'aims' ? 0.09 : 0.11; n.forEach((f, i) => this.pluck(f, loud * (n.length > 2 ? 1.5 : 1), says === 'aims' ? 0.07 : 0.16, says === 'quack' ? 'sawtooth' : 'triangle', i * gap, 'effects', false, pan)); }
  chime() { this.m?.duck(0.6, 0.6); [659, 880, 1109, 1319].forEach((f, i) => this.pluck(f, 0.13, 1.2, 'sine', i * 0.08)); }

  /** The engines of a machine that sets off, or none when it is back. `turns` says which of them turn together; see `choirs`. */
  engines(list: Engine[], turns?: number[][]) { if (!this.m) return; this.count = list.length; this.groups = choirs(list, turns); this.room.fit(list, this.groups, shares(this.groups)); this.ear.reset(); if (!list.length) this.road.hush(); this.out = list.length > 0; this.then = 0; this.noise = 0; }
  drive(list: Engine[]) { if (!this.live) return; if (list.length !== this.count) this.engines(list); const now = this.ctx!.currentTime, dt = clamp(now - this.then, 0, 0.1); this.then = now; this.room.set(list, doing, dt); let most = 0; for (const e of list) most = Math.max(most, e.load * 0.6 + 0.25); this.noise += (most - this.noise) * Math.min(1, dt * 2); }
  /** What the machine does on its way, once a frame. */
  travel(dt: number, sim: Sim, input: Input, strain: Strain | null) {
    if (!this.live) return; const h = this.ear.look(dt, sim, input, strain); this.road.set(h, dt); this.out = true; this.noise = Math.max(this.noise, clamp(h.speed / 40, 0, 1));
    for (const n of this.ear.news) {
      const pan = this.side(n.x, n.z); switch (n.kind) {
        case 'thud': this.play('thud', { level: 0.34 * n.force, rate: 1.15 - 0.2 * Math.min(1, n.force), pan }); break; case 'clunk': this.play('clunk', { level: 0.34 * n.force, pan }); break; case 'splash': this.play('splash', { level: 0.6 * n.force, rate: 1.25 - 0.4 * n.force }); break;
        case 'piece': this.knock('piece', n.force, Math.hypot(n.x - this.camera.x, n.z - this.camera.z), pan); break; case 'lock': this.play('lock', { level: 0.34, must: true }); break; case 'open': this.play('open', { level: 0.22 }); break; case 'range': this.play('range', { level: 0.36, must: true }); this.room.ease(); break;
        case 'gear': this.room.ease(); break; case 'grind': this.play('grind', { level: 0.13 * n.force, rate: 0.8 }); break;
      }
    }
    if ((this.look -= dt) < 0 && strain) { this.look = 0.15; const t = strain.quiet ? null : strain.top(); if (t) { this.weak = t.kind; this.creak(t.load); } }
  }

  private next = 0; private note = 4; private left = 9;
  /** High up there is little air to carry a sound. */
  thin(air: number) { const m = this.m; if (!m) return; const t = this.ctx!.currentTime; m.bus.around.gain.setTargetAtTime(air, t, 0.3); m.bus.effects.gain.setTargetAtTime(0.35 + 0.65 * air, t, 0.3); }
  /** Once a frame, always: the place around, and a slow, wandering music box that rests now and then. */
  ambient(dt = 1 / 60, x = 0, z = 0, yaw = 0.7, dusk = 0, far = 26) {
    if (!this.live) return; const c = this.ctx!, m = this.m!; Object.assign(this.camera, { x, z, yaw, far }); m.tend(); this.tired = Math.max(0, this.tired - dt * 1.4); if (this.linked && !--this.linked) this.road.links(0); if (!this.out) this.noise = Math.max(0, this.noise - dt); this.zoom.to(ENGINES * clamp((34 / (far + 8)) ** 0.7, 0.35, 1.1)); this.place_.update(dt, x, z, yaw, dusk, this.noise);
    if (c.currentTime < this.next) return; this.next = c.currentTime + [0.75, 0.75, 1.5, 1.5, 3][Math.floor(Math.random() * 5)]; if (!this.left--) { this.left = 6 + Math.floor(Math.random() * 9); this.next += 14 + 26 * Math.random(); }
    const scale = [196, 220, 261.6, 293.7, 329.6, 392, 440, 523.3, 587.3, 659.3]; if (Math.random() < 0.8) { this.note = clamp(this.note + Math.floor(Math.random() * 5) - 2, 0, 9); this.pluck(scale[this.note], 0.025, 2.6, 'sine', 0, 'music'); if (Math.random() < 0.3) this.pluck(scale[Math.max(0, this.note - 4)] / 2, 0.026, 3.2, 'sine', 0, 'music'); }
  }
  /** Short sounds and voices that are heard now, for tests. */
  get busy() { return this.m ? this.m.busy + this.room.many : 0; }
}
