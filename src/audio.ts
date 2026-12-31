import type { Engine } from './sim.ts';
import { defOf } from './build.ts';
import { clamp } from './math.ts';

/** Pitch standing still, how much it climbs for each radian per second, which tones ring along, and how loud. Bigger engines growl lower. The hub motor whirrs, the fast one whines, and the two rotors of the big one beat against each other. */
const VOICE = {
  electric: { base: 60, rise: 9, parts: [1, 2.01], loud: 1 }, bigelectric: { base: 45, rise: 6.5, parts: [1, 2.01, 3.02], loud: 1.4 }, single: { base: 24, rise: 1.9, parts: [1, 0.5], loud: 0.8 }, petrol: { base: 34, rise: 2.7, parts: [1, 0.5], loud: 1 },
  four: { base: 38, rise: 3.1, parts: [1, 0.5, 2.01], loud: 1.1 }, v8: { base: 28, rise: 1.9, parts: [1, 0.5, 1.51], loud: 1.4 }, v12: { base: 32, rise: 2.8, parts: [1, 0.5, 1.5, 2.02], loud: 1.6 },
  hub: { base: 95, rise: 14, parts: [1, 2.99], loud: 0.8 }, fast: { base: 80, rise: 11, parts: [1, 1.5, 4.01], loud: 1.2 }, twinrotor: { base: 34, rise: 7.5, parts: [1, 1.018, 2.01, 4.03], loud: 1.8 }, steam: { base: 0, rise: 0, parts: [], loud: 1 },
};
const ELECTRIC = new Set<string>(['electric', 'bigelectric', 'hub', 'fast', 'twinrotor']);
/** All sound is synthesised, so there is nothing to download. */
export class Sound {
  ctx: AudioContext | null = null;
  on = localStorage.getItem('gearhead.sound') !== 'off';
  private out!: GainNode; private echo!: DelayNode; private noise!: AudioBuffer;
  private voices: { stop: () => void; set: (speed: number, load: number) => void }[] = [];
  private next = 0; private note = 4;

  /** Browsers only allow sound after a click or key press. */
  wake() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const c = this.ctx = new AudioContext();
    this.out = c.createGain(); this.out.gain.value = this.on ? 0.7 : 0; this.out.connect(c.destination);
    this.echo = c.createDelay(1); this.echo.delayTime.value = 0.38; const fb = c.createGain(); fb.gain.value = 0.38;
    this.echo.connect(fb).connect(this.echo); fb.connect(this.out);
    this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const wind = this.hiss(320, 0.6), g = c.createGain(); g.gain.value = 0.018; wind.f.connect(g).connect(this.out);
  }
  toggle() { this.on = !this.on; localStorage.setItem('gearhead.sound', this.on ? 'on' : 'off'); if (this.ctx) this.out.gain.setTargetAtTime(this.on ? 0.7 : 0, this.ctx.currentTime, 0.05); return this.on; }

  private hiss(freq: number, q: number) { const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(); s.buffer = this.noise; s.loop = true; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; s.connect(f); s.start(); return { s, f }; }
  private pluck(freq: number, vol: number, len: number, type: OscillatorType = 'sine', when = 0, wet = true) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + when, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(this.out); if (wet) g.connect(this.echo); o.start(t); o.stop(t + len);
  }
  click() { this.pluck(620 + Math.random() * 120, 0.16, 0.05, 'triangle', 0, false); this.pluck(210, 0.2, 0.07, 'sine', 0.012, false); }
  pop() { this.pluck(240, 0.16, 0.09, 'triangle', 0, false); }
  nope() { this.pluck(150, 0.12, 0.12, 'triangle', 0, false); }
  private knocked = 0;
  /** Things bumping into each other: harder is louder, further away is softer. */
  knock(kind: 'wood' | 'pin' | 'ball' | 'frame', force: number, far: number) {
    const c = this.ctx; if (!c || c.currentTime < this.knocked) return; this.knocked = c.currentTime + 0.045; // a tumbling tower is a rattle, not a roar
    const v = clamp(force / 9, 0.12, 1) * 0.24 / (1 + far / 22), r = 1 + Math.random() * 0.16;
    if (kind === 'pin') { this.pluck(760 * r, v * 0.8, 0.09, 'triangle', 0, false); this.pluck(410 * r, v * 0.6, 0.12, 'sine', 0, false); }
    else if (kind === 'ball') { this.pluck(150 * r, v, 0.2, 'sine', 0, false); this.pluck(300 * r, v * 0.3, 0.07, 'triangle', 0, false); }
    else if (kind === 'wood') { this.pluck(330 * r, v * 0.8, 0.08, 'triangle', 0, false); this.pluck(175 * r, v, 0.13, 'sine', 0, false); }
    else { this.pluck(74 * r, v * 1.2, 0.2, 'sine', 0, false); this.pluck(520 * r, v * 0.25, 0.05, 'triangle', 0.01, false); this.pluck(690 * r, v * 0.18, 0.05, 'triangle', 0.05, false); }
  }
  private creaked = 0;
  /** Something is close to its limit: a groan that comes faster and higher the closer it gets. */
  creak(load: number) {
    const c = this.ctx; if (!c || c.currentTime < this.creaked) return; const k = clamp((load - 0.7) / 0.6, 0, 1); this.creaked = c.currentTime + 0.42 - 0.27 * k;
    for (let i = 0; i < 4; i++) this.pluck((170 + 190 * k) * (1 + i * 0.07 + Math.random() * 0.05), 0.07 + 0.1 * k, 0.05, 'sawtooth', i * 0.028, false);
  }
  private warned = 0;
  /** The reed in a wing that hums before it stalls, and then does not stop. */
  stall(near: number) { const c = this.ctx; if (!c || c.currentTime < this.warned) return; const k = clamp((near - 0.85) / 0.35, 0, 1); this.warned = c.currentTime + 0.34 - 0.18 * k; this.pluck(620 + 60 * k, 0.05 + 0.06 * k, 0.16, 'square', 0, false); this.pluck(626 + 60 * k, 0.05 + 0.05 * k, 0.16, 'sawtooth', 0, false); }
  /** It let go. */
  snap() {
    const c = this.ctx; if (!c) return; const { s, f } = this.hiss(1700, 0.4), g = c.createGain(), t = c.currentTime; g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16); f.connect(g).connect(this.out); s.stop(t + 0.18);
    this.pluck(1150, 0.2, 0.07, 'square', 0, false); this.pluck(95, 0.34, 0.24, 'triangle', 0, false); this.pluck(540, 0.12, 0.09, 'triangle', 0.06, false);
  }
  /** Something snaps: a dry crack, then the clatter of it coming down. Leaves only rustle. */
  crack(kind: string, force: number, far: number) {
    const c = this.ctx; if (!c) return; const v = clamp(0.25 + force / 40, 0.25, 1) * 0.3 / (1 + far / 26), r = 0.9 + Math.random() * 0.25, t = c.currentTime, leafy = kind === 'hedge' || kind === 'bush', big = kind === 'tree' || kind === 'pole';
    const h = this.hiss(leafy ? 2600 : big ? 700 : 1500, leafy ? 0.5 : 0.9), g = c.createGain(); g.gain.setValueAtTime(v * (leafy ? 0.9 : 1.5), t); g.gain.exponentialRampToValueAtTime(0.0001, t + (leafy ? 0.32 : big ? 0.22 : 0.09)); h.f.connect(g).connect(this.out); h.s.stop(t + 0.4);
    if (leafy) return; this.pluck((big ? 120 : 300) * r, v, big ? 0.3 : 0.12, 'triangle', 0, false); this.pluck((big ? 62 : 170) * r, v, big ? 0.45 : 0.16, 'sine', 0.01, false);
    if (kind === 'lantern') for (const [f, w] of [[1900, 0.03], [2500, 0.08], [2150, 0.15]]) this.pluck(f * r, v * 0.35, 0.18, 'sine', w, false); else for (const w of big ? [0.7, 0.95] : [0.16, 0.27]) this.pluck((big ? 95 : 260) * r, v * 0.5, 0.14, 'triangle', w, false);
  }
  private clack = 0;
  /** Links of a track running over their wheels. */
  clatter(speed: number, dt: number) { const v = Math.abs(speed); if (v < 0.4) return; this.clack += dt * Math.min(17, 1.5 + v / 1.8); if (this.clack < 1) return; this.clack %= 1; const loud = 0.012 + 0.03 * clamp(v / 30, 0, 1); this.pluck(150 + Math.random() * 50, loud, 0.045, 'square', 0, false); this.pluck(900 + Math.random() * 300, loud * 0.3, 0.02, 'triangle', 0, false); }
  shift() { this.pluck(320, 0.12, 0.05, 'square', 0, false); this.pluck(180, 0.16, 0.08, 'triangle', 0.05, false); }
  /** One note higher for every ring. */
  ring(n: number) { const f = [523, 587, 659, 784, 880, 1047, 1175, 1319][(n - 1) % 8]; this.pluck(f, 0.14, 0.9); this.pluck(f * 1.5, 0.07, 1.1, 'sine', 0.07); }
  chime() { [659, 880, 1109, 1319].forEach((f, i) => this.pluck(f, 0.13, 1.2, 'sine', i * 0.08)); }

  engines(list: Engine[]) {
    this.voices.forEach(v => v.stop()); this.voices = [];
    const c = this.ctx; if (!c) return;
    const vol = 0.5 / Math.sqrt(Math.max(1, list.length));
    for (const e of list.slice(0, 6)) {
      const kind = defOf(e.part).engine!.sound, g = c.createGain(), lp = c.createBiquadFilter(); g.gain.value = 0; lp.type = 'lowpass'; lp.connect(g).connect(this.out);
      const ramp = (p: AudioParam, v: number) => p.setTargetAtTime(v, c.currentTime, 0.05);
      if (kind === 'steam') {
        const h = this.hiss(900, 0.5), puff = c.createGain(), lfo = c.createOscillator(), depth = c.createGain(); puff.gain.value = 0.5; depth.gain.value = 0.5; lfo.type = 'sawtooth'; lfo.connect(depth).connect(puff.gain); lfo.start(); h.f.connect(puff).connect(lp); lp.frequency.value = 1500;
        this.voices.push({ stop: () => { ramp(g.gain, 0); h.s.stop(c.currentTime + 0.3); lfo.stop(c.currentTime + 0.3); }, set: (s, l) => { ramp(lfo.frequency, 0.6 + s * 0.65); ramp(g.gain, vol * (0.06 + 0.3 * l + s * 0.015)); } });
        continue;
      }
      const elec = ELECTRIC.has(kind), { base, rise, parts, loud } = VOICE[kind], osc = parts.map((m, i) => { const o = c.createOscillator(); o.type = elec ? 'triangle' : i ? 'square' : 'sawtooth'; o.connect(lp); o.start(); return { o, m }; });
      // Working hard, an engine breathes in, and you hear that over everything else.
      const air = this.hiss(elec ? 2400 : 420, 0.8), gasp = c.createGain(); gasp.gain.value = 0; air.f.connect(gasp).connect(this.out);
      this.voices.push({ stop: () => { ramp(g.gain, 0); ramp(gasp.gain, 0); osc.forEach(({ o }) => o.stop(c.currentTime + 0.3)); air.s.stop(c.currentTime + 0.3); }, set: (s, l) => {
        const f = base + Math.max(0, s) * rise, run = clamp(s / 30, 0, 1);
        osc.forEach(({ o, m }) => ramp(o.frequency, f * m)); ramp(lp.frequency, elec ? 400 + s * 22 + l * 500 : 220 + l * 900 + s * 9);
        ramp(g.gain, vol * loud * (elec ? run * (0.05 + 0.09 * l) : 0.07 + l * 0.15)); ramp(gasp.gain, vol * loud * l * run * (elec ? 0.015 : 0.09));
      } });
    }
  }
  drive(list: Engine[]) { this.voices.forEach((v, i) => v.set(Math.abs(list[i].speed), list[i].load)); }

  /** A slow, wandering music box and the odd bird. */
  ambient() {
    const c = this.ctx; if (!c || !this.on || c.currentTime < this.next) return;
    this.next = c.currentTime + [0.75, 0.75, 1.5, 1.5, 3][Math.floor(Math.random() * 5)];
    const scale = [196, 220, 261.6, 293.7, 329.6, 392, 440, 523.3, 587.3, 659.3];
    if (Math.random() < 0.72) { this.note = clamp(this.note + Math.floor(Math.random() * 5) - 2, 0, 9); this.pluck(scale[this.note], 0.045, 2.6); if (Math.random() < 0.3) this.pluck(scale[Math.max(0, this.note - 4)] / 2, 0.05, 3.2); }
    if (Math.random() < 0.08) for (let i = 0; i < 3; i++) this.pluck(2300 + Math.random() * 700, 0.012, 0.1, 'sine', i * 0.13);
  }
}
