import { defOf } from './build.ts';
import { clamp, lerp, smooth } from './math.ts';
import type { Dice } from './noises.ts';
import { RATE, dice, even } from './noises.ts';
import { figures, rated } from './power.ts';
import type { Engine } from './sim.ts';

/**
 * What every engine sounds like. A new engine needs one line in `VOICE`, under the `sound` it has in parts.ts or its own id. Without one it
 * gets the voice of its kind: a motor that runs both ways whines, one that burns something fires, and strong ones are deeper.
 *
 * Shafts turn far slower in this game than real cranks do, so an engine is heard at the pace a real one of its kind would have at the same
 * part of its range.
 */
export interface Fires {
  kind: 'fires'; /** turns a minute standing still and at the very top, as heard */ idle: number; red: number;
  /** when each cylinder fires, in degrees over the two turns that make a cycle */ at: number[]; /** how loud each one is at the pipe, over and over */ bank: number[];
  /** how much one bang differs from the next */ rough: number; /** seconds a bang takes to come out and to die away */ bang: [number, number];
  /** the pipe and the case: two pitches that ring along whatever the pace: how high, how much, how narrow */ body: [number, number, number][];
  /** up to which pitch it is heard with the foot off and with the foot down */ open: [number, number]; /** grit when it pulls */ bite: number; loud: number; turbo?: boolean;
  /** how much it spits when the foot comes off at speed */ spit?: number;
}
export interface Hums { kind: 'hums'; /** pitch at top speed */ top: number; /** tones that go along with it: how many times the pitch, and how loud */ tones: [number, number][]; loud: number }
export interface Puffs { kind: 'puffs'; /** puffs for one turn */ beats: number; loud: number }
export type Voice = Fires | Hums | Puffs;
const even4 = [0, 180, 360, 540];
export const VOICE: Record<string, Voice> = {
  single: { kind: 'fires', idle: 1150, red: 6400, at: [0], bank: [1], rough: 0.3, bang: [0.0003, 0.0028], body: [[175, 5, 1.6], [980, 10, 1.1]], open: [1300, 4200], bite: 1.1, loud: 0.8 },
  petrol: { kind: 'fires', idle: 1050, red: 8400, at: [0, 270], bank: [1, 0.86], rough: 0.2, bang: [0.0003, 0.0022], body: [[150, 4, 1.3], [760, 9, 0.9]], open: [1100, 5200], bite: 1.3, loud: 0.95, spit: 0.5 },
  four: { kind: 'fires', idle: 820, red: 6800, at: even4, bank: [1, 0.84, 0.95, 0.9], rough: 0.12, bang: [0.0003, 0.0024], body: [[125, 4, 1.2], [560, 8, 0.9]], open: [850, 4300], bite: 1, loud: 0.95 },
  v8: { kind: 'fires', idle: 620, red: 6000, at: [0, 97, 180, 263, 367, 450, 547, 623], bank: [1, 0.62, 1, 0.94, 0.58, 1, 0.64, 0.6], rough: 0.2, bang: [0.0004, 0.0032], body: [[92, 6, 1.3], [380, 6, 0.9]], open: [700, 3900], bite: 1.5, loud: 1.08, spit: 0.8 },
  v12: { kind: 'fires', idle: 540, red: 5300, at: Array.from({ length: 12 }, (_, i) => i * 60 + (i % 2 ? 5 : 0)), bank: [1, 0.55, 0.93, 0.6, 1, 0.52], rough: 0.13, bang: [0.0004, 0.0028], body: [[80, 6, 1.2], [320, 5, 0.9]], open: [620, 3600], bite: 1.25, loud: 1.1, turbo: true, spit: 0.5 },
  electric: { kind: 'hums', top: 880, tones: [[1, 1], [2, 0.34], [3, 0.1], [0.5, 0.3], [1.5, 0.12]], loud: 0.62 },
  bigelectric: { kind: 'hums', top: 560, tones: [[1, 1], [2, 0.45], [3, 0.2], [0.5, 0.5], [4, 0.08]], loud: 0.75 },
  hub: { kind: 'hums', top: 700, tones: [[1, 1], [3, 0.3], [0.5, 0.15], [5, 0.06]], loud: 0.55 },
  fast: { kind: 'hums', top: 1250, tones: [[1, 1], [1.5, 0.22], [2, 0.3], [0.5, 0.35], [4, 0.06]], loud: 0.62 },
  twinrotor: { kind: 'hums', top: 460, tones: [[1, 1], [2, 0.5], [3, 0.24], [0.5, 0.6], [1.5, 0.2], [4, 0.12]], loud: 0.85 },
  race: { kind: 'hums', top: 1900, tones: [[1, 1], [2, 0.5], [3, 0.36], [1.5, 0.3], [0.5, 0.16], [4, 0.16], [6, 0.07]], loud: 0.6 },
  steam: { kind: 'puffs', beats: 4, loud: 1.7 },
};
/** Any engine there is or will be: its own voice, or one that suits its kind and strength. */
export function voiceOf(id: string): Voice {
  const s = (defOf({ id }) as ReturnType<typeof defOf> | undefined)?.engine, own = VOICE[id] ?? (s && VOICE[s.sound]); if (own) return own;
  const low = clamp((200 / Math.max(20, s?.torque ?? 200)) ** 0.3, 0.6, 1.6); if (!s || s.reversible) { const v = VOICE.electric as Hums; return { ...v, top: v.top * low }; }
  const v = VOICE.four as Fires; return { ...v, idle: v.idle * low, red: v.red * low };
}
/** The shaft speed at which an engine is at the top of its voice. On Steady it never gets there: it runs slow, and sounds like it. */
export const topOf = (e: Pick<Engine, 'part'>) => rated({ part: e.part, road: true }).speed;

/** Engines that turn as one and are of one kind sound as one, however many there are: a bigger engine rather than a row of the same. */
export interface Choir { id: string; /** places in the list of engines */ of: number[]; /** how strong all of them are, in hp */ hp: number }
const MOST = 6;
/** `turns` says for each shaft how it goes with the engines, as `Drive.N` does; without it, all engines of a kind count as turning together. */
export function choirs(list: Pick<Engine, 'part' | 'node'>[], turns?: number[][]): Choir[] {
  const same = (a: number, b: number) => { if (!turns) return true; const p = turns[a], q = turns[b]; if (!p || !q) return true; const s = p.reduce((n, x, i) => n + x * q[i], 0) < 0 ? -1 : 1; return p.every((x, i) => Math.abs(x - s * q[i]) < 0.02 * (Math.abs(x) + 1)); };
  const out: Choir[] = []; list.forEach((e, i) => { const c = out.find(o => o.id === e.part.id && same(list[o.of[0]].node, e.node)), hp = figures(e.part.id).hp; if (c) { c.of.push(i); c.hp += hp; } else out.push({ id: e.part.id, of: [i], hp }); });
  out.sort((a, b) => b.hp - a.hp); while (out.length > MOST) { const c = out.pop()!, to = out.find(o => o.id === c.id) ?? out.at(-1)!; to.of.push(...c.of); to.hp += c.hp; } return out;
}
/** Big machines are louder, but only a little: a hundred times the power is about twice as loud. The parts of all choirs together make up the whole. */
export function shares(list: Choir[]): number[] { const all = list.reduce((s, c) => s + c.hp, 0) || 1, whole = clamp((all / 100) ** 0.1, 0.72, 1.45); return list.map(c => whole * Math.sqrt(c.hp / all)); }

// ---- the bangs, drawn into loops ---------------------------------------------------------------------------
export type Layer = 'low' | 'pull' | 'coast';
/** At what pace each loop was drawn, as a part of the whole range. Played faster or slower it covers the rest. */
export const drawnAt = (v: Fires, layer: Layer) => (layer === 'low' ? v.idle * 1.7 : v.red * 0.62);
/**
 * Several cycles of `n` engines on one shaft. All three layers fire at the same moments, so they can fade into each other. In a choir every
 * engine is a little early or late and drifts to and fro by a small part of the time between two bangs. Their low notes stay together, so nothing
 * beats, and the high ones spread: that makes it wide instead of loud.
 */
export function drawEngine(v: Fires, n: number, layer: Layer, r: Dice = dice(77)): Float32Array<ArrayBuffer> {
  const rpm = drawnAt(v, layer), long = (120 / rpm) * RATE, cycles = Math.max(8, Math.round((layer === 'low' ? 3 : 2.4) * RATE / long)), size = Math.round(long * cycles), o = new Float32Array(size), pull = layer === 'pull', low = layer === 'low', many = Math.min(n, 9);
  const [quick, slow] = v.bang, rise = quick * (pull ? 0.6 : 1.8), fall = slow * (pull ? 0.8 : low ? 1.25 : 1.1), under = fall * 2.6, len = Math.ceil(Math.min(under * 5 * RATE, long * 0.9)), bang = new Float32Array(len + 1), air = new Float32Array(8192);
  for (let i = 0; i < len; i++) { const t = i / RATE; bang[i] = (1 - Math.exp(-t / rise)) * (Math.exp(-t / fall) - (fall / under) * Math.exp(-t / under)) * Math.min(1, (len - i) / (len * 0.2)); }
  let a = 0, b = 0; for (let i = 0; i < air.length; i++) { const w = r() * 2 - 1; a += (w - a) * 0.75; b += (a - b) * 0.09; air[i] = a - b; }
  const breath = Math.ceil(RATE * (pull ? 0.005 : 0.006)), fade = Float32Array.from({ length: breath }, (_, i) => Math.min(1, i / (RATE * 0.0004)) * Math.exp(-i / (breath * 0.28)) * (pull ? 0.85 : low ? 0.35 : 0.16));
  for (let e = 0; e < many; e++) {
    const beat = dice(4321 + e), gap = 720 / v.at.length, off = (e % 3 === 2 ? 360 : 0) + (e ? 0.45 * gap * (beat() - 0.5) : 0), uneven = v.at.map(() => 1 + v.rough * (beat() - 0.5)), drift = [1, 2, 3, 5].map(k => [k, beat() * 6.283, (many > 1 ? 0.055 * Math.min(gap, 200) : 1.5) * (beat() - 0.5) * 2]);
    for (let c = 0; c < cycles; c++) for (let k = 0; k < v.at.length; k++) {
      let deg = v.at[k] + off; const turn = c / cycles + k / (v.at.length * cycles); for (const [q, p, d] of drift) deg += d * Math.sin(6.2832 * q * turn + p); deg += v.rough * (beat() - 0.5) * (low ? 16 : 7);
      const at = (c + deg / 720) * long, from = Math.floor(at), f = at - from, hard = v.bank[k % v.bank.length] * uneven[k] * (1 + (low || !pull ? 1.5 : 0.8) * v.rough * (beat() - 0.5)), s = Math.floor(r() * (air.length - breath));
      for (let i = 0; i < len; i++) { const at = (from + i + size * 2) % size; o[at] += hard * (bang[i] * (1 - f) + (i ? bang[i - 1] : 0) * f); }
      for (let i = 0; i < breath; i++) o[(from + i + size * 2) % size] += hard * fade[i] * air[s + i];
    }
  }
  let sum = 0; for (const x of o) sum += x * x; const g = 1 / Math.sqrt(sum / size || 1); for (let i = 0; i < size; i++) o[i] = Math.tanh(o[i] * g * (pull ? v.bite : 0.7)); return even(o, 0.2);
}
/** A motor at top speed: a few clean tones that waver a little. */
export function drawMotor(v: Hums, n: number, r: Dice = dice(78)): Float32Array<ArrayBuffer> {
  const size = RATE * 2, o = new Float32Array(size), many = Math.min(n, 2), w = new Float32Array(size);
  for (let e = 0; e < many; e++) {
    const q = [2, 3, 5].map(x => [x, r() * 6.283, 0.3 + 0.5 * r()]); for (let i = 0; i < size; i++) { const t = i / size; w[i] = 0; for (const [x, y, d] of q) w[i] += d * Math.sin(6.28318 * x * t + y); }
    for (const [k, a] of v.tones) { const step = (6.283185307 * Math.round(v.top * k * 2)) / size, p = r() * 6.283; for (let i = 0; i < size; i++) o[i] += a * Math.sin(step * i + p + w[i] * k); }
  }
  let a = 0, b = 0; for (let i = 0; i < size; i++) { a += (r() * 2 - 1 - a) * 0.3; b += (a - b) * 0.06; o[i] += (a - b) * 0.9 * Math.sin((Math.PI * i) / size) ** 0.02; } return even(o, 0.2); // brushes and bearings
}
/** How far the valve of a steam engine is open, over eight turns; this shapes a steady hiss into puffs, so their pitch stays while their pace changes. */
export const PUFF_RATE = 8000;
export function drawPuffs(v: Puffs, n: number, r: Dice = dice(79)): Float32Array<ArrayBuffer> {
  const turns = 8, o = new Float32Array(turns * PUFF_RATE), all = turns * v.beats; for (let e = 0; e < Math.min(n, 3); e++) for (let b = 0; b < all; b++) { const at = Math.floor(((b + (e ? 0.07 * e : 0) + 0.05 * r()) / all) * o.length), a = [1, 0.72, 0.88, 0.7][b % 4] * (0.9 + 0.2 * r()) / (e ? 1.6 : 1); for (let i = 0; i < o.length / all; i++) { const t = i / (o.length / all); o[(at + i) % o.length] += a * Math.min(1, t / 0.07) * Math.exp(-t * 5) * (1 - t); } } return o;
}

// ---- what is heard now -----------------------------------------------------------------------------------------
/** What a choir does: how fast it turns as a part of its range, how hard it works and how far the pedal is down. */
export interface Doing { x: number; load: number; ask: number }
/** The hardest worker counts most, so one engine that struggles is heard among others that idle. */
export function doing(c: Choir, list: Pick<Engine, 'speed' | 'load' | 'ask' | 'part'>[]): Doing { let x = 0, load = 0, ask = 0, w = 0; for (const i of c.of) { const e = list[i]; if (!e) continue; const k = 0.3 + e.load; x += k * Math.abs(e.speed) / topOf(e); load += k * e.load; ask = Math.max(ask, e.ask); w += k; } return w ? { x: x / w, load: load / w, ask } : { x: 0, load: 0, ask: 0 }; }
export interface Mix { /** how fast to play each layer, and how loud it is */ low: [rate: number, level: number]; pull: [number, number]; coast: [number, number]; /** highest pitch let through */ open: number; /** how hard the limiter cuts in, from 0 to 1 */ cut: number; rpm: number }
/** How a petrol engine sounds in this moment. Written into `out`, so that nothing is left behind sixty times a second. */
export function mixOf(v: Fires, d: Doing, out: Mix): Mix {
  // Nothing here has a clutch pedal, so a standing engine idles, and pulling away it revs up a little as if one slipped.
  const x = clamp(d.x, 0, 1.25), slip = d.ask * (1 - smooth(0, 0.3, x)), rpm = v.idle + (v.red - v.idle) * x + v.idle * 0.95 * slip, up = (rpm - v.idle) / (v.red - v.idle);
  const low = 1 - smooth(0.12, 0.36, up), pull = clamp(d.load * 1.15, 0, 1), level = v.loud * (0.42 + 0.23 * Math.min(1, up) + 0.45 * pull * (0.55 + 0.45 * up));
  out.rpm = rpm; out.cut = d.ask > 0.5 ? smooth(0.97, 0.992, d.x) : 0;
  out.low[0] = rpm / drawnAt(v, 'low'); out.low[1] = level * low * 0.9; out.pull[0] = out.coast[0] = rpm / drawnAt(v, 'pull'); out.pull[1] = level * (1 - low) * pull; out.coast[1] = level * (1 - low) * (1 - pull) * 0.45;
  out.open = lerp(v.open[0], v.open[1], clamp(0.25 * up + 0.75 * pull * (0.5 + 0.5 * up), 0, 1)); return out;
}
export const newMix = (): Mix => ({ low: [1, 0], pull: [1, 0], coast: [1, 0], open: 1000, cut: 0, rpm: 0 });
/** Turbos wake with the exhaust that drives them, take a moment, and run on when the foot comes off. */
export function spool(now: number, d: Doing, dt: number): number { const want = clamp(d.load * 1.3, 0, 1) * smooth(0.12, 0.6, d.x); return now + (want - now) * (1 - Math.exp(-dt / (want > now ? 0.55 : 0.8))); }
