import type { Choir, Doing, Mix, Voice } from './enginesound.ts';
import { PUFF_RATE, drawEngine, drawMotor, drawPuffs, drawnAt, mixOf, newMix, spool, topOf, voiceOf } from './enginesound.ts';
import { clamp, smooth } from './math.ts';
import type { Mixer } from './mixer.ts';
import { Knob, Loop } from './mixer.ts';
import { PACE, dice } from './noises.ts';
import type { Engine } from './sim.ts';

/** A group of engines that turn together, as one voice: loops played faster and slower, through the pipe and the case. */
class ChoirVoice {
  readonly v: Voice; private m: Mixer; private srcs: AudioBufferSourceNode[] = []; private rates: Knob[] = []; private gains: Knob[] = []; private open: Knob; private out: GainNode; private cut: Knob | null = null; private mix: Mix = newMix(); private age = 0; private held = 0; private share: number; private top: number; private fresh: boolean; private nodes: AudioNode[] = [];
  constructor(m: Mixer, c: Choir, list: Pick<Engine, 'part'>[], share: number, pan: number, fresh: boolean) {
    const { ctx } = this.m = m, v = this.v = voiceOf(c.id), n = c.of.length; this.share = share; this.fresh = fresh; this.top = topOf(list[c.of[0]]);
    const add = <T extends AudioNode>(x: T) => { this.nodes.push(x); return x; }, out = this.out = add(ctx.createGain()), low = add(ctx.createBiquadFilter()); low.type = 'lowpass'; low.Q.value = 0.5; this.open = new Knob(ctx, low.frequency, 800, 0.05, 2); low.connect(out);
    out.gain.setValueAtTime(0, ctx.currentTime); out.gain.setTargetAtTime(1, ctx.currentTime + (fresh && v.kind === 'fires' ? 0.3 : 0), 0.08); if (ctx.createStereoPanner && pan) { const p = add(ctx.createStereoPanner()); p.pan.value = pan; out.connect(p).connect(m.bus.engines); } else out.connect(m.bus.engines);
    const src = (key: string, draw: () => Float32Array<ArrayBuffer>, into: AudioNode | AudioParam, rate = 1, own?: number, from = 0) => { const s = add(ctx.createBufferSource()); s.buffer = m.loop(`${key}:${n}`, draw, own); s.loop = true; s.connect(into as AudioNode); s.start(ctx.currentTime, from); this.srcs.push(s); this.rates.push(new Knob(ctx, s.playbackRate, rate, 0.04, 1e-3)); };
    if (v.kind === 'fires') {
      let to: AudioNode = low; for (const [hz, up, q] of v.body) { const f = add(ctx.createBiquadFilter()); f.type = 'peaking'; f.frequency.value = hz; f.gain.value = up; f.Q.value = q; f.connect(to); to = f; }
      for (const layer of ['low', 'pull', 'coast'] as const) { const g = add(ctx.createGain()); this.gains.push(new Knob(ctx, g.gain, 0, 0.045)); g.connect(to); src(`${c.id}:${layer}`, () => drawEngine(v, n, layer), g, v.idle / drawnAt(v, layer)); }
      // The limiter: fuel cut for a few hundredths of a second, over and over, but only at the very top.
      const chop = add(ctx.createGain()); this.cut = new Knob(ctx, chop.gain, 0, 0.03, 0.01); chop.connect(out.gain); src('limiter', () => { const o = new Float32Array(16000), r = dice(5); for (let i = 0; i < 26; i++) { const at = Math.floor(((i + 0.3 * r()) / 26) * o.length), long = 230 + 90 * r(); for (let k = 0; k < long; k++) o[(at + k) % o.length] = -Math.min(1, k / 24, (long - k) / 40); } return o; }, chop, 1, 8000);
    } else if (v.kind === 'hums') { const g = add(ctx.createGain()); this.gains.push(new Knob(ctx, g.gain, 0, 0.05)); g.connect(low); src(c.id, () => drawMotor(v, n), g, 0.02); }
    else { const f = add(ctx.createBiquadFilter()), puff = add(ctx.createGain()), g = add(ctx.createGain()); f.type = 'bandpass'; f.frequency.value = 620; f.Q.value = 0.45; puff.gain.value = 0.05; f.connect(puff).connect(g).connect(low); this.gains.push(new Knob(ctx, g.gain, 0, 0.05)); const s = add(ctx.createBufferSource()); s.buffer = m.loop('pink'); s.loop = true; s.connect(f); s.start(); this.srcs.push(s); this.rates.push(new Knob(ctx, s.playbackRate, 1)); src(c.id, () => drawPuffs(v, n), puff.gain, 0.02, PUFF_RATE); }
  }
  set(d: Doing, dt: number) {
    this.age += dt; const { v, share } = this;
    if (v.kind === 'fires') {
      const catching = this.fresh ? Math.exp(-Math.max(0, this.age - 0.42) / 0.3) : 0, m = mixOf(v, d, this.mix); if (catching > 0.02) { const up = 1 + 1.5 * catching; m.low[0] *= up; m.pull[0] *= up; m.coast[0] *= up; } // it starts with a little roar
      [m.low, m.pull, m.coast].forEach(([rate, level], i) => { this.rates[i].to(rate); this.gains[i].to(level * share); }); this.open.to(m.open); this.held = m.cut > 0.2 ? this.held + dt : Math.max(0, this.held - dt * 2); this.cut!.to(m.cut * (0.1 + 0.7 * (1 - smooth(0.5, 1.6, this.held)))); // who stays up there for good hears no more than a flutter
    } else if (v.kind === 'hums') { const x = clamp(d.x, 0, 1.3); this.rates[0].to(Math.max(0.02, x)); this.gains[0].to(v.loud * share * smooth(0.005, 0.12, x) * (0.2 + 0.18 * x + 0.62 * d.load)); this.open.to(700 + 2300 * d.load + 1500 * x); }
    else { const x = d.x, turns = (x * this.top) / (2 * Math.PI); this.rates[1].to(Math.max(0.01, turns)); this.gains[0].to(v.loud * share * (0.3 + 2.1 * smooth(0, 0.03, x) * (0.45 + 0.55 * d.load))); this.open.to(1100 + 2600 * d.load); }
  }
  stop() { const { ctx } = this.m, t = ctx.currentTime; this.out.gain.cancelScheduledValues(t); this.out.gain.setTargetAtTime(0, t, 0.13); this.rates.forEach((r, i) => { if (this.v.kind !== 'puffs' || i) r.to(0.05); }); for (const s of this.srcs) s.stop(t + 0.9); this.srcs[0].onended = () => { for (const n of this.nodes) n.disconnect(); }; }
}

/** All engines of the machine, with what they share: the air they draw in together, and their turbos. */
export class EngineRoom {
  private m: Mixer; private voices: { v: ChoirVoice; c: Choir; share: number }[] = []; private air: Loop; private whistle: Loop; private wound = 0; private eased = 0; private asked = 0; private spat = 0; private key = '';
  constructor(m: Mixer) { this.m = m; this.air = new Loop(m, 'pink', 'engines', 'bandpass', 700, 0.6); this.whistle = new Loop(m, 'turbo', 'engines', 'bandpass', 2500, 0.5); }
  get many() { return this.voices.length; }
  fit(list: Engine[], groups: Choir[], part: number[]) {
    const key = groups.map(c => `${c.id}*${c.of.length}`).join(), same = key && key === this.key; if (same) { this.voices.forEach((q, i) => { q.c = groups[i]; }); return; } // set upright: the engines never stopped
    this.key = key; for (const q of this.voices) q.v.stop(); this.wound = 0; const fresh = !this.voices.length; this.voices = groups.map((c, i) => ({ v: new ChoirVoice(this.m, c, list, part[i], groups.length > 1 ? [-0.12, 0.16, -0.3, 0.3, 0, 0.08][i] : 0, fresh), c, share: part[i] })); if (!groups.length) { this.air.set(0); this.whistle.set(0); }
    if (fresh) { const strong = this.voices.filter(q => q.v.v.kind === 'fires'); if (strong.length) this.m.play('starter', { bus: 'engines', level: 0.16, rate: clamp(1.25 - strong[0].c.hp / 2500, 0.7, 1.15) }); else if (this.voices.some(q => q.v.v.kind === 'puffs')) this.m.play('relief', { bus: 'engines', level: 0.12 }); }
  }
  /** For a moment no drive goes through, because the gears change. */
  ease() { this.eased = 0.16; }
  set(list: Engine[], how: (c: Choir, list: Engine[]) => Doing, dt: number) {
    if (!this.voices.length) return; this.eased = Math.max(0, this.eased - dt); let breath = 0, turbo: Doing | null = null, share = 0, fast = 0, ask = 0, spit = 0;
    for (const q of this.voices) { const d = how(q.c, list); if (this.eased) d.load *= 0.15; q.v.set(d, dt); const v = q.v.v; if (v.kind !== 'fires') continue; breath += q.share * q.share * (d.load * smooth(0.05, 0.7, d.x)) ** 2; if (v.turbo) { turbo = d; share = Math.max(share, q.share); } if (v.spit && d.x > 0.45) spit = Math.max(spit, v.spit * q.share); fast = Math.max(fast, d.x); ask = Math.max(ask, d.ask); }
    const air = Math.sqrt(breath); this.air.set(air * 0.42, 1, 420 + 900 * fast); this.spat = Math.max(0, this.spat - dt); const off = this.asked - ask > 0.4 || (this.eased > 0.12 && ask > 0.5);
    if (turbo) { const was = this.wound; this.wound = spool(was, turbo, dt); this.whistle.set(this.wound ** 2 * 0.085 * Math.min(1.3, share), 0.32 + 0.68 * this.wound, (PACE.turbo * (0.32 + 0.68 * this.wound))); if (off && was > 0.4 && !this.spat) { this.m.play('blowoff', { bus: 'engines', level: 0.2 * was * Math.min(1.2, share), rate: 0.9 + 0.15 * Math.random() }); this.spat = 0.5; this.wound *= 0.5; } }
    if (off && spit && !turbo && !this.spat) { this.spat = 0.6; for (let i = 0; i < 2; i++) this.m.play('backfire', { bus: 'engines', level: spit * (0.12 + 0.12 * Math.random()), when: 0.09 + i * (0.12 + 0.15 * Math.random()), rate: 0.85 + 0.3 * Math.random() }); }
    this.asked = ask;
  }
}
