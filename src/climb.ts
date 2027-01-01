import type * as THREE from 'three';
import type { V3 } from './math.ts';
import type { Sim } from './sim.ts';
import { Ladder, Lodger, heightOf, upThere } from './heights.ts';
import { HOLDS } from './nose.ts';
import type { Ahead, Holds, Orbits } from './orbit.ts';
import { FREE, Orbit, WAYS, ahead, beside, noteOrbit, tidyOrbits, turns, wayOf, words } from './orbit.ts';
import { OrbitCard } from './orbitcard.ts';
import { isMotor, isNozzle } from './rocketparts.ts';
import { holdsBack } from './rocketfacts.ts';
import { END, airAt } from './thinair.ts';

interface Needs { toast: (text: string, small?: string, time?: number) => void; chime: () => void; thin: (air: number) => void; store: <T>(k: string, d: T) => T; keep: (k: string, v: unknown) => void; feat: (k: string) => void; /** what the machine is called */ name: () => string }
/** from here up the card with the path is there, and a little further down it goes away again */ const CARD = 2000, AWAY = 1500;
/** falling, it may go faster down to here */ const FALLS = 2500;
/** how many times as fast it may go while nothing burns */ const QUICK = 5;
const minutes = (s: number) => (s < 99.5 ? `${Math.round(s)} s` : `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')} minutes`), many = (n: number) => `${n} ${n === 1 ? 'lap' : 'laps'}`;
/** Everything that is said and shown about height and the way round the world while a machine is on its way. main.ts calls it once a frame. */
export class Climb {
  private ladder = new Ladder(); private orbit = new Orbit(); private card: OrbitCard; private lodger: Lodger; private e: Needs; private air = 1; private was: string[]; private ahead: Ahead | null = null; private holds: { m: Sim['m']; held: Holds } | null = null; private last = 0; private left = false; private aim: V3 | null = null; private turned = false; private sped = { side: 0, t: 0, gain: 0 }; private ends = { low: 0, high: 0 }; /** the most laps before this orbit */ private most = 0;
  /** how many times as fast time goes now */ quick = 1; private able = false;
  constructor(scene: THREE.Scene, root: HTMLElement, e: Needs) { this.e = e; this.card = new OrbitCard(root); this.lodger = new Lodger(scene); this.was = e.store<string[]>('heights', []); }
  reset() { this.note(); this.ladder.reset(); this.orbit.reset(); this.lodger.reset(); this.card.hide(); this.ahead = this.holds = this.aim = null; this.last = 0; this.left = this.turned = this.able = false; this.quick = 1; this.hush(1); }
  private hush(air: number) { if (Math.abs(air - this.air) < 0.01 && !(air === 1 && this.air !== 1)) return; this.air = air; this.e.thin(air); }
  /** The first time is worth a few words and a chime. After that the name is enough. */
  private tell(id: string, name: string, says: string) { const first = !this.was.includes(id); if (first) { this.was.push(id); this.e.keep('heights', this.was); this.e.chime(); } this.e.toast(name, first ? says : '', first ? 5200 : 2200); }
  /** The best orbit of this machine is kept, lap by lap, so that closing the page loses nothing. */
  private note() { const { orbit } = this; if (!orbit.round) return; const all = this.orbits(); if (noteOrbit(all, this.e.name(), orbit.laps, orbit.time, this.ends.low, this.ends.high)) this.e.keep('orbits', all); }
  orbits(): Orbits { return tidyOrbits(this.e.store<unknown>('orbits', {})); }
  /** `dt` is the time that went by for the machine; `x` and `z` say where in the world it is. */
  update(dt: number, at: V3, v: V3, sim: Sim, x: number, z: number) {
    const y = at[1], pushed = sim.rockets.pushing; this.hush(airAt(y)); this.ladder.sink(y); const m = this.ladder.pass(y); if (m && !this.orbit.round) this.tell(m.id, `${m.name}: ${m.high.toLocaleString('en')} studs`, m.says);
    this.sped.t += dt; const side = Math.hypot(v[0], v[2]), n = this.orbit.update(dt, y, v, y < END ? -1 : turns(y, side, v[1]).low, pushed); if (n) this.told(n); this.pace(y, v[1], sim, pushed);
    if (!sim.rockets.any || y < (this.card.shown ? AWAY : CARD)) { if (this.card.shown) this.card.hide(); if (y < AWAY) this.left = false; return; } if (this.card.wants(dt / this.quick) || n) this.show(y, v, sim, x, z, pushed);
  }
  private told(n: NonNullable<ReturnType<Orbit['update']>>) {
    if (n.kind === 'in') { this.left = false; this.most = this.orbits()[this.e.name()]?.laps ?? 0; this.last = 0; this.e.feat('orbit'); this.e.chime(); this.card.cheer(); this.e.toast("You're in orbit!", 'You fall round the world, and it curves away below you just as fast. Press O to let time run faster', 9000); }
    else if (n.kind === 'lap') { this.last = n.time; this.note(); this.e.chime(); this.card.cheer(); this.e.toast(n.laps === 1 ? 'Once round the world!' : `${n.laps} times round the world`, `${minutes(n.time)} for this lap`, 5000); }
    else { this.left = true; const all = this.orbits(), { laps, time } = n; if (noteOrbit(all, this.e.name(), laps, time, this.ends.low, this.ends.high)) this.e.keep('orbits', all); this.e.toast('Out of orbit', `${laps ? `${many(laps)}, and ` : ''}${minutes(time)} in all${this.most && laps > this.most ? '. More than this machine ever did' : ''}. The path dips into the air now`, 7000); }
  }
  /** How much faster it gets sideways in a second, from one look at the path to the next. */
  private gain(side: number, pushed: boolean) { const { sped } = this, now = (side - sped.side) / Math.max(sped.t, 1e-3); this.sped = { side, t: 0, gain: pushed && sped.t < 1 ? Math.max(0, sped.gain + (now - sped.gain) * 0.5) : 0 }; return this.sped.gain; }
  private show(y: number, v: V3, sim: Sim, x: number, z: number, pushed: boolean) {
    const m = sim.m!, kg = sim.bodies[m.main].mass(); if (this.holds?.m !== m) this.holds = { m, held: m.bodies[m.main] ? holdsBack(m.bodies[m.main]) : FREE }; const { held } = this.holds, a = this.ahead = ahead(y, v, pushed, { body: held.body / kg, wings: held.wings / kg }, this.gain(Math.hypot(v[0], v[2]), pushed)), { orbit } = this; if (orbit.round && !pushed) this.ends = { low: a.low, high: a.high };
    const r = sim.rockets, head = r.heading(), { turner } = r, up = head ? Math.asin(Math.max(-1, Math.min(1, head.nose[1]))) : 0, deg = Math.round((up * 180) / Math.PI), off = a.side > 60 ? beside(x, z, v[0], v[2]) : 0, along = Math.abs(v[0]) >= Math.abs(v[2]); if (r.nose.aim) this.turned = true;
    const front = head && WAYS.findIndex(w => w.at[0] * head.ahead[0] + w.at[2] * head.ahead[2] > 0.9), led = front === null || front < 0 ? '' : ['W', 'A', 'S', 'D'].map((k, i) => `${k} ${WAYS[(front + i) % 4].name}`).join(', ');
    this.card.show({ a, y, round: orbit.round, say: words(a, { y, pushed, level: Math.sin(up), turner, round: orbit.round, laps: orbit.laps, last: this.last, left: this.left, gain: this.sped.gain, chute: r.chutes.some(p => !r.open.has(p.uid)), dry: !m.bodies[m.main].some(p => isMotor(p.id) && (isNozzle(p.id) ? r.left(p) > 0 : r.has(p) > 0)) }), way: a.side > 20 ? wayOf(v[0], v[2]) : '', over: a.side < 60 ? '' : off < 400 ? 'comes round over home' : `comes round ${(Math.round(off / 100) * 100).toLocaleString('en')} beside home`, past: along ? Math.sign(v[0]) * x : Math.sign(v[2]) * z,
      nose: head ? Math.abs(deg) > 75 ? `straight ${deg > 0 ? 'up' : 'down'}` : `${Math.abs(deg) < 5 ? 'level' : `${Math.abs(deg)}° ${deg > 0 ? 'up' : 'down'}`}, ${wayOf(head.nose[0], head.nose[2])}` : '', keys: !this.turned && turner !== 'none' && led && y > HOLDS && a.stage !== 'down' ? `Lean it: ${led}.` : this.able ? this.quick > 1 ? 'O: time as usual.' : 'O: time runs faster.' : '' });
  }
  /** Time runs faster only with everything off, above the air and on the long way down from there, and stops doing so by itself when there is something to do. The steps the flight is worked out in stay the same, there are only more of them. */
  private pace(y: number, rise: number, sim: Sim, pushed: boolean) {
    const { aim } = sim.rockets.nose; this.able = !pushed && sim.rockets.any && (y > END ? this.orbit.round || this.left || rise > 15 : y > FALLS && rise < -5); if (this.quick > 1 && (!this.able || aim !== this.aim)) { this.quick = 1; } this.aim = aim;
  }
  /** O. */
  hurry() { if (this.able) this.quick = this.quick > 1 ? 1 : QUICK; else if (this.ahead) this.e.toast('Time runs as usual here', 'High up with the motors off, when there is nothing to do but wait, O makes it run faster', 3000); }
  /** What the height display says: nothing near the ground, unless it is a flight on rocket power. */
  reads(y: number, ground: number, flying: boolean): { up: number; more: string } | null { return flying || (y > 300 && y - ground > 40) ? { up: heightOf(y, ground), more: this.orbit.round ? this.quick > 1 ? `in orbit · time × ${this.quick}` : 'in orbit' : this.quick > 1 ? `time × ${this.quick}` : upThere(y) } : null; }
  /** The satellite, for the eye. */
  look(dt: number, clock: number, at: THREE.Vector3, rise: number, camera: THREE.Camera) { if (this.lodger.update(dt, clock, at, rise, camera)) this.tell('lodger', 'Somebody lives up here', 'And waves'); }
}
