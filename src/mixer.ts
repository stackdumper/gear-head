import { clamp } from './math.ts';
import type { LoopName, ShotName } from './noises.ts';
import { LOOPS, RATE, SHOTS, drawLoop, drawShot } from './noises.ts';

/** Where sounds go: each has a volume of its own. */
export type Bus = 'engines' | 'effects' | 'around' | 'music';
export type Volumes = Record<'all' | Bus, number>;
export const NORMAL: Volumes = { all: 0.8, engines: 0.8, effects: 0.8, around: 0.8, music: 0.6 };
/** Whatever was saved, made sense of: anything missing or odd is as usual. */
export function volumesFrom(kept: unknown): Volumes { const k = (kept && typeof kept === 'object' ? kept : {}) as Record<string, unknown>, out = { ...NORMAL }; for (const n of Object.keys(out) as (keyof Volumes)[]) { const x = k[n]; if (typeof x === 'number' && Number.isFinite(x)) out[n] = clamp(x, 0, 1); } return out; }
/** A slider at half sounds half as loud; the usual place is 1, and right up is a good deal louder. */
export const gainOf = (slider: number, usual: number) => (slider / usual) ** 1.8;

/** How many short sounds may be heard at once. Of more than that nobody could tell one from another. */
export const VOICES = 22;
/** Bends the very loudest peaks over instead of cutting them off: straight up to 0.6, and never more than 0.96. */
const soft = () => { const c = new Float32Array(2049); for (let i = 0; i < c.length; i++) { const x = (i / 1024 - 1) * 2, a = Math.abs(x); c[i] = Math.sign(x) * (a < 0.6 ? a : 0.6 + 0.36 * Math.tanh((a - 0.6) / 0.36)); } return c; };
interface Channel { gain: GainNode; pan: StereoPannerNode | null; src: AudioBufferSourceNode | null; level: number; until: number }
export interface Play { level?: number; rate?: number; /** from -1 on the left to 1 on the right */ pan?: number; bus?: Bus; /** seconds from now */ when?: number; /** never dropped, however much is going on */ must?: boolean }

/** Everything that touches Web Audio: the desk with its volumes, short sounds from a fixed row of channels, and loops that sleep while they are not heard. */
export class Mixer {
  readonly ctx: BaseAudioContext; readonly bus: Record<Bus, GainNode>; private vol: Record<Bus, GainNode>; private all: GainNode; private low: GainNode;
  private rows: Record<Bus, Channel[]>; private shots = new Map<string, AudioBuffer>(); private loops = new Map<string, AudioBuffer>(); private last = new Map<ShotName, number>(); private jobs: (() => void)[] = []; private ears: Loop[] = [];
  constructor(ctx: BaseAudioContext, v: Volumes) {
    this.ctx = ctx; const g = (to: AudioNode, x = 1) => { const n = ctx.createGain(); n.gain.value = x; n.connect(to); return n; };
    // Last in line: what lies under hearing is taken away, loud moments are held back gently, and nothing can go past the top.
    this.all = g(ctx.destination, 0); const top = ctx.createWaveShaper(); top.curve = soft(); top.connect(this.all); const halve = g(top, 0.5);
    const press = ctx.createDynamicsCompressor(); press.threshold.value = -15; press.knee.value = 12; press.ratio.value = 4; press.attack.value = 0.006; press.release.value = 0.22; press.connect(halve);
    const deep = ctx.createBiquadFilter(); deep.type = 'highpass'; deep.frequency.value = 38; deep.Q.value = 0.6; deep.connect(press);
    this.low = g(deep); const bus = (n: Bus) => g(n === 'effects' ? deep : this.low, gainOf(v[n], NORMAL[n])); this.vol = { engines: bus('engines'), effects: bus('effects'), around: bus('around'), music: bus('music') };
    this.bus = { engines: g(this.vol.engines), effects: g(this.vol.effects), around: g(this.vol.around), music: g(this.vol.music) };
    const row = (n: Bus, many: number): Channel[] => Array.from({ length: many }, () => { const gain = ctx.createGain(), pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null; if (pan) gain.connect(pan).connect(this.bus[n]); else gain.connect(this.bus[n]); return { gain, pan, src: null, level: 0, until: 0 }; });
    this.rows = { engines: row('engines', 3), effects: row('effects', VOICES - 8), around: row('around', 5), music: [] };
    for (const n of Object.keys(LOOPS) as LoopName[]) this.jobs.push(() => this.loop(n)); for (const n of (Object.keys(SHOTS) as ShotName[]).reverse()) for (let k = 0; k < SHOTS[n].takes; k++) this.jobs.push(() => this.take(n, k)); // the last one here is drawn first
  }
  /** Fades to this loudness: nothing while the sound is off or the window is hidden. */
  master(x: number) { this.all.gain.setTargetAtTime(x, this.ctx.currentTime, 0.03); }
  volume(n: Bus, x: number) { this.vol[n].gain.setTargetAtTime(gainOf(x, NORMAL[n]), this.ctx.currentTime, 0.03); }
  /** Everything else steps back for a moment, so that something important is heard. */
  duck(to = 0.45, long = 0.35) { const { gain } = this.low, t = this.ctx.currentTime; gain.cancelScheduledValues(t); gain.setTargetAtTime(to, t, 0.012); gain.setTargetAtTime(1, t + long, 0.25); }
  private keep(o: Float32Array<ArrayBuffer>, rate = RATE) { const b = this.ctx.createBuffer(1, o.length, rate); b.getChannelData(0).set(o); return b; }
  private take(n: ShotName, k: number) { const key = n + k; let b = this.shots.get(key); if (!b) this.shots.set(key, b = this.keep(drawShot(n, k))); return b; }
  /** A loop, drawn the first time and kept. `draw` is for those that depend on the machine. */
  loop(key: string, draw?: () => Float32Array<ArrayBuffer>, rate?: number) { let b = this.loops.get(key); if (!b) this.loops.set(key, b = this.keep(draw ? draw() : drawLoop(key as LoopName), rate)); return b; }
  /** Once a frame: draw one more sound ahead of time, so that the first knock does not have to wait for it, and let silent loops sleep. */
  tend() { this.jobs.pop()?.(); for (const l of this.ears) l.tend(); }
  add(l: Loop) { this.ears.push(l); return l; }

  /** Short sounds that are heard now. */
  get busy() { const t = this.ctx.currentTime; let n = 0; for (const k in this.rows) for (const c of this.rows[k as Bus]) if (c.until > t) n++; return n; }
  /** Play a short sound once. False when there was no room for it. */
  play(n: ShotName, { level = 1, rate = 1, pan = 0, bus = 'effects', when = 0, must = false }: Play = {}): boolean {
    if (level < 0.003) return false; const { ctx } = this, t = ctx.currentTime, row = this.rows[bus]; let c: Channel | null = null;
    for (const q of row) if (q.until <= t) { c = q; break; }
    if (!c) { for (const q of row) if (!c || q.level < c.level) c = q; if (!c || !must && c.level > level * 0.7) return false; try { c.src?.stop(); } catch { /* it had ended */ } }
    const { takes } = SHOTS[n], was = this.last.get(n) ?? -1; let k = Math.floor(Math.random() * takes); if (k === was && takes > 1) k = (k + 1) % takes; this.last.set(n, k);
    const b = this.take(n, k), s = ctx.createBufferSource(), at = t + when; s.buffer = b; s.playbackRate.value = rate; c.gain.gain.cancelScheduledValues(0); c.gain.gain.setValueAtTime(level, t); if (c.pan) c.pan.pan.value = clamp(pan, -1, 1);
    s.connect(c.gain); s.onended = () => { s.disconnect(); if (c.src === s) c.src = null; }; s.start(at); c.src = s; c.level = level; c.until = at + b.duration / rate; return true;
  }
}
/** Tells a knob where to go, but only when that makes a difference: most frames nothing has changed. */
export class Knob {
  private p: AudioParam; private ctx: BaseAudioContext; private was: number; private soft: number; private least: number;
  constructor(ctx: BaseAudioContext, p: AudioParam, start: number, soft = 0.05, least = 1e-4) { this.ctx = ctx; this.p = p; this.was = start; this.soft = soft; this.least = least; p.value = start; }
  to(x: number) { if (Math.abs(x - this.was) <= Math.max(this.least, Math.abs(this.was) * 0.008) && (x !== 0 || this.was === 0)) return; this.was = x; this.p.setTargetAtTime(x, this.ctx.currentTime, this.soft); }
}
/** A sound that goes on: a loop through one filter. While it is not heard there is nothing for the computer to work out. */
export class Loop {
  private m: Mixer; private key: string; private src: AudioBufferSourceNode | null = null; private f: BiquadFilterNode; private g: GainNode; private level: Knob; private tone: Knob; private pace: Knob | null = null; private side: Knob | null = null; private quiet = 0; private want = 0; private rate = 1; private trim: number;
  constructor(m: Mixer, key: LoopName, bus: Bus, type: BiquadFilterType = 'lowpass', hz = 18000, q = 0.7, pan = 0) {
    this.m = m; this.key = key; this.trim = bus === 'effects' ? 0.8 : 1; const { ctx } = m; this.f = ctx.createBiquadFilter(); this.f.type = type; this.f.Q.value = q; this.g = ctx.createGain(); this.f.connect(this.g); this.level = new Knob(ctx, this.g.gain, 0, 0.06); this.tone = new Knob(ctx, this.f.frequency, hz, 0.06, 1);
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); this.side = new Knob(ctx, p.pan, pan, 0.2, 0.01); this.g.connect(p).connect(m.bus[bus]); } else this.g.connect(m.bus[bus]); m.add(this);
  }
  set(level: number, rate = 1, hz?: number, pan?: number) {
    this.want = level < 4e-4 ? 0 : level; this.rate = rate; if (this.want && !this.src) this.wake(); this.level.to(this.want * this.trim); if (!this.src || !this.want) return;
    this.pace!.to(rate); if (hz !== undefined) this.tone.to(hz); if (pan !== undefined) this.side?.to(pan);
  }
  private wake() { const { ctx } = this.m, s = this.src = ctx.createBufferSource(); s.buffer = this.m.loop(this.key); s.loop = true; this.pace = new Knob(ctx, s.playbackRate, this.rate, 0.05, 1e-3); s.connect(this.f); s.start(0, Math.random() * s.buffer.duration); this.quiet = 0; }
  tend() { if (!this.src || this.want) { this.quiet = 0; return; } if (++this.quiet < 60) return; this.src.stop(); this.src.disconnect(); this.src = null; }
  get awake() { return !!this.src; }
}
