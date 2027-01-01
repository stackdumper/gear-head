import { clamp } from './math.ts';
import type { Manner } from './robotplan.ts';
import { apart, short } from './round.ts';
import { SHY, fromHome } from './robotplan.ts';
import type { Input } from './sim.ts';
import { idle } from './sim.ts';

/**
 * How a robot decides what to do. It knows no more than it is told: where it is, where the player's machine is and how that moves, where its own round goes
 * on, and how far it could drive in any direction. All it can do is press the keys a player has. Places are in the world's own numbers, and a yaw of zero
 * looks along +X. When it shoots is up to robotgunner.ts.
 */
export interface Me { x: number; z: number; yaw: number; /** how fast it goes the way it looks, and how fast at all */ along: number; speed: number; /** something struck it just now */ bumped: boolean; /** and it was the player who did it, with a gun or head on */ hit?: boolean; rammed?: boolean; /** another robot right beside it */ mate?: { x: number; z: number } | null; /** somebody is coming the other way, just ahead */ meets?: boolean; /** what is left of it, from 1 down to 0 */ left?: number; /** how high it flies, for those that do */ high?: number; /** it lies on its side or its back */ over?: boolean }
export interface Foe { x: number; z: number; vx: number; vz: number; /** it can be seen from here, and is on the ground */ seen: boolean; /** it has shot lately */ shoots?: boolean }
/** Where its round goes on: a place a little ahead, and how fast to go there. `still`: it is time for a rest. */
export interface Goal { x: number; z: number; pace: number; still: boolean }
/** What it is allowed to do just now. */
export interface Orders { /** only look */ peaceful?: boolean; /** two others are at it already: stay round about, on this side of it, in radians */ waits?: number | null; /** enough is enough */ truce?: boolean; /** somebody called for help */ called?: boolean }
/**
 * `flanks`: on the way to a better side. `goes`: at it, each in its own way. `off`: past it, and away for another go. `dodges`: jumps aside. `braces`: turns its nose to what is coming.
 * `winded`: out of breath for a moment, which is the time to hit it. `hides`: gone behind a hill to mend. `seeks`: on the way to where it saw somebody last. `lands`: a flyer sits down to rest.
 */
export type Mood = 'roams' | 'looks' | 'flanks' | 'goes' | 'off' | 'dodges' | 'braces' | 'winded' | 'hides' | 'follows' | 'seeks' | 'backs' | 'flees' | 'cheers' | 'lands';
/** Somewhere that suits it: with the land between itself and the player (`hide`), or where only its gun looks over the edge (`peek`). */
export type Cover = (what: 'hide' | 'peek', near: number, far: number) => { x: number; z: number } | null;
/** How far a robot looks ahead of its wheels. */
export const LOOK = 26;
/** Nearer than this it hears a machine, whatever is in between. */
const HEARS = 18;
/** Seconds after which it lets somebody go who only runs away. */
const PATIENCE = 14;
const WAYS = [0, 0.3, -0.3, 0.65, -0.65, 1.05, -1.05, 1.5, -1.5], around = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** Which way it is from here to there. */
const way = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.atan2(short(a.z - b.z), short(b.x - a.x));
/** Seconds for which one may stand over somebody before it walks off for another go, so that nobody is held for long. */
const LOOMS = 6;
const FIGHTS: Mood[] = ['flanks', 'goes', 'off', 'dodges', 'braces', 'winded', 'hides', 'seeks'];

export class Wits {
  mood: Mood = 'roams'; input: Input = idle(); /** seconds for which it has tried to go somewhere and got nowhere */ lost = 0; /** go up each time it notices somebody, loses them, learns something, or calls the others */ alarms = 0; puzzled = 0; learnt = 0; calls = 0; /** now would be the time for its bang */ bang = false;
  /** How often the player has run into it: from twice on it expects that, jumps sooner and keeps further off. */ rams = 0; /** how high a flyer wants to be over the ground */ high = 15; /** standing where it is good to shoot from */ posted = false; /** it has been away to mend once */ mended = false;
  private how: Manner; private luck: () => number; private left = 0; private blind = 0; private stuck = 0; private next: Mood = 'roams'; private turn = 0; /** rather forwards, since something is behind it */ private fore = false; private from = { x: 1e9, z: 1e9 };
  private skids: boolean; private flies: boolean; /** seconds since it saw whom it is after */ private unseen = 0; /** which way round */ private side: number; /** seconds until it can jump again */ private tired = 0; private warned = 0; private chase = 0; private looms = 0; private air = 0; private to = { x: 0, z: 0 }; private spot: { x: number; z: number } | null = null; private post = 0; private way = 0; private runs = 0; private since = 99; /** which way it turns on the spot, and for how long */ private spin = 0; private spun = 0; /** for how long it has been backing now */ private backed = 0; /** the direction it settled for last: it does not change its mind ten times a second */ private course = 0;
  constructor(how: Manner, luck: () => number, skids = false, flies = false) { this.how = how; this.luck = luck; this.skids = skids; this.flies = flies; this.side = luck() < 0.5 ? 1 : -1; }

  /** It has lost something, and from now on goes about it in another way. */
  learn(how: Manner) { this.how = how; if (this.stirred) { this.spot = null; this.go('flanks', 6); } }
  get does() { return this.how.does; }
  /** It means harm, in its way, and begins by itself. */
  get fierce() { return this.how.does !== 'follows' && this.how.does !== 'hauls'; }
  private get now() { return this.mood === 'backs' ? this.next : this.mood; }
  /** It is after somebody, or on the run. */
  get stirred() { const m = this.now; return m !== 'roams' && m !== 'cheers'; }
  /** It fights, and does not only look about. */
  get hunts() { return FIGHTS.includes(this.now) && this.how.does !== 'follows' || this.how.does === 'hauls' && this.now === 'flees'; }
  get wary() { return this.rams >= 2; }

  private go(m: Mood, left = 0) { this.mood = m; this.left = left; this.stuck = 0; }
  /** Lets it be, and goes on with what it was about. */
  forget(blind = 5) { this.blind = blind; this.chase = 0; this.posted = false; this.spot = null; this.go('roams'); }
  /** It stands because it was told to, which is not the same as being stuck. */
  waits() { this.lost = this.stuck = 0; }
  /** It is stuck where it can be seen: harder now, one way and then the other. */
  struggle() { this.tries++; this.back(this.now, 2.5); this.fore = this.tries % 2 > 0; this.turn = [1, 0, -1][this.tries % 3]; this.lost = 0; } private tries = 0;
  /** Somebody else saw it first. */
  private starts() { this.unseen = this.chase = 0; this.runs = 0; this.spot = null; this.go(this.how.does === 'follows' ? 'follows' : this.how.does === 'hauls' ? 'flees' : 'flanks', 9); }

  /** What stands high on its wheels would go over if it braked hard: it slows down with its motors first. */
  think(...a: Parameters<Wits['plans']>): Input { const i = this.plans(...a), v = a[1].along; if ((this.how.tall || this.how.gentle) && i.brake && Math.abs(v) > 6) { i.brake = false; i.drive = -0.45 * Math.sign(v); } return i; }
  /** Call a dozen times a second. `open` tells how far it could drive in a direction, `LOOK` at most. */
  private plans(dt: number, me: Me, foe: Foe | null, goal: Goal, open: (yaw: number) => number, orders: Orders = {}, cover: Cover = () => null): Input {
    const { how } = this, { peaceful = false, waits = null, truce = false, called = false } = orders, dx = foe ? short(foe.x - me.x) : 0, dz = foe ? short(foe.z - me.z) : 0, far = foe ? Math.hypot(dx, dz) : Infinity, aware = !!foe && (foe.seen || far < HEARS), straight = Math.atan2(-dz, dx), left = me.left ?? 1;
    this.left -= dt; this.blind -= dt; this.tired -= dt; this.bang = false; this.posted = false;

    // ---- what goes on ------------------------------------------------------------------------------------
    if (this.stirred && (far > how.loses || fromHome(me.x, me.z) < SHY + 12 || how.does !== 'follows' && foe && fromHome(foe.x, foe.z) < SHY)) this.forget();
    if (truce && this.stirred) { if (this.hunts) this.go('cheers', 3); else this.forget(); } if (this.mood === 'cheers' && this.left <= 0) this.forget(12);
    if (this.hunts) {
      if (aware) { this.unseen = 0; if (this.mood === 'seeks') this.go('flanks', 7); } else if ((this.unseen += dt) > 1.2 && !['seeks', 'backs', 'hides', 'flees'].includes(this.mood) && how.does !== 'snipes') { this.go('seeks', 11); this.to = { x: foe!.x, z: foe!.z }; }
      if (this.mood === 'seeks' && (this.left <= 0 || apart(me.x, me.z, this.to.x, this.to.z) < 10)) { this.puzzled++; this.forget(2); }
      // Whoever only wants to get away gets away.
      const flight = foe ? (foe.vx * dx + foe.vz * dz) / (far || 1) : 0; this.chase = flight > 7 && far > 34 && !foe?.shoots ? this.chase + dt : Math.max(0, this.chase - dt * 2); if (this.chase > PATIENCE) this.forget(25);
    }
    this.since += dt; if (me.rammed && foe && this.since > 2) { this.since = 0; this.rams++; if (this.rams === 2) this.learnt++; }
    const provoked = (me.hit || me.rammed) && foe && !truce && far < how.loses;
    if (provoked && (this.now === 'roams' || this.now === 'looks' || this.now === 'follows')) { if (peaceful || how.does === 'follows') { this.go('flees', 7); } else { this.alarms++; this.calls++; this.starts(); } }
    if (this.mood === 'roams' && !peaceful && !truce && foe && fromHome(foe.x, foe.z) > SHY + 10 && (called && far < how.loses * 0.95 && how.does !== 'follows' || this.blind <= 0 && how.does !== 'hauls' && foe.seen && far < how.sees)) { this.alarms++; this.go('looks', how.does === 'follows' ? 0.6 : 1.1); }
    if (this.mood === 'looks' && this.left <= 0) this.starts();
    if (this.mood === 'flees' && this.left <= 0 && (how.does !== 'hauls' || far > 120)) this.forget(8);
    if (how.hides && !this.mended && left < 0.4 && this.hunts && this.mood !== 'hides' && foe) { this.spot = cover('hide', 50, 130); if (this.spot) { this.mended = true; this.go('hides', 30); } }
    if (this.mood === 'hides' && (this.left <= 0 || left > 0.62 || this.left < 24 && foe!.seen && far < 40)) this.go('flanks', 8);
    if (this.mood === 'backs') { // far enough that it gets round next time, as long as there is room behind it
      this.backed += dt; const behind = open(me.yaw + Math.PI); if (!this.fore && behind < 1.5 && me.along < -1 && open(me.yaw) > 3) { this.fore = true; this.turn = -this.turn; this.left = Math.min(this.left, 0.5); }
      if (this.left <= 0) { if (!this.fore && this.backed < 2.6 && behind > 4 && Math.max(open(me.yaw), open(me.yaw - 0.35 * Math.sign(this.turn))) < 8) this.left = 0.3; else this.go(this.next, 6); }
    }

    // ---- something is coming at it -------------------------------------------------------------------------
    if (foe && this.stirred && far < 60) {
      const cx = foe.vx - Math.cos(me.yaw) * me.along, cz = foe.vz + Math.sin(me.yaw) * me.along, c = -(cx * dx + cz * dz) / (far || 1), theirs = -(foe.vx * dx + foe.vz * dz) / (far || 1), t = (far - 5) / Math.max(c, 0.1), miss = Math.abs(cx * dz - cz * dx) / (Math.hypot(cx, cz) || 1), sooner = this.wary ? 1.5 : 1;
      if (theirs > 9 && c > 9 && t < 1.25 * sooner && miss < 7 && foe.seen) { if (!this.warned) this.warned = dt; else this.warned += dt; } else this.warned = 0;
      if (this.warned > how.wakes / sooner && !['dodges', 'winded', 'lands', 'backs'].includes(this.mood)) {
        if (how.meets === 'dodges' && this.tired <= 0 && !this.flies) { // to the side on which it is already, if there is room
          const past = Math.sign(foe.vx * dz - foe.vz * dx) || this.side, room = (s: number) => open(Math.atan2(-foe.vz, foe.vx) - s * 1.35); this.way = past; if (room(past) < 12 && room(-past) > 12) this.way = -past; this.tired = how.rests / sooner + 1; this.go('dodges', 0.95); this.turn = Math.atan2(-foe.vz, foe.vx) - this.way * 1.35;
        } else if (how.meets === 'braces' && this.mood !== 'braces' && !(how.does === 'charges' && this.mood === 'goes')) this.go('braces', 1.6);
      }
    } else this.warned = 0;
    if (this.mood === 'dodges' && this.left <= 0) this.go('winded', how.rests * 0.5); if (this.mood === 'winded' && this.left <= 0) this.go(this.hunts ? 'flanks' : 'follows', 8); if (this.mood === 'braces' && this.left <= 0) this.go('flanks', 7);

    const stand = () => { const i = this.input = idle(); i.brake = true; this.lost = 0; this.stuck = 0; return i; };
    if (this.mood === 'looks' || this.mood === 'winded' && !this.flies) return stand();
    if (this.mood === 'cheers') { const i = this.input = idle(); i.steer = this.side; i.drive = this.skids ? 0 : 0.5; this.lost = 0; return i; }
    if (apart(me.x, me.z, this.from.x, this.from.z) > 5) { this.from = { x: me.x, z: me.z }; this.lost = 0; } else this.lost += far < 20 ? dt / 3 : dt; // locked together with somebody is not lost

    // ---- where to, and how fast ------------------------------------------------------------------------------
    let want = way(me, goal), pace = goal.pace, still = goal.still && apart(me.x, me.z, goal.x, goal.z) < 14, blindly = false, astride = false; const [near, wide] = how.room, { mood } = this, off = around(straight - me.yaw), lead = clamp(far / 32, 0, 1.1), ahead = foe ? Math.atan2(-dz - foe.vz * lead, dx + foe.vx * lead) : 0;
    /** to a place beside the player: so far off, and at this angle from where it is heading */
    const beside = (r: number, a: number) => { const course = Math.hypot(foe!.vx, foe!.vz) > 4 ? Math.atan2(-foe!.vz, foe!.vx) : straight + Math.PI, t = 0.7, x = dx + foe!.vx * t + Math.cos(course + a) * r, z = dz + foe!.vz * t - Math.sin(course + a) * r; return { yaw: Math.atan2(-z, x), d: Math.hypot(x, z) }; };
    if (this.stirred) still = false; else { if (how.careful) pace = Math.min(pace, how.careful); if (!this.flies) pace = Math.min(pace, Math.max(7, pace * (1.3 - 0.75 * Math.abs(around(want - me.yaw))))); if (me.meets && !this.flies) { want -= 0.35; pace = Math.min(pace, Math.max(6, pace * 0.65)); } } // everybody keeps to the right
    if (waits !== null && this.hunts && !['backs', 'dodges', 'braces', 'hides', 'flees'].includes(mood)) { // round about, each on a side of its own, until it is its turn
      const q = beside(wide * 0.5 + 34, waits); want = q.yaw; pace = clamp(q.d * 0.6, 0, how.pace * 0.8); still = q.d < 9; if (mood === 'goes') this.go('flanks', 5);
    } else if (mood === 'flanks') this.flank(me, foe!, far, straight, beside, cover, v => { want = v.want; pace = v.pace; still = v.still; });
    else if (mood === 'goes') {
      want = ahead; pace = how.pace; blindly = far < 13;
      if (how.does === 'tags') { if (me.bumped && far < 14 || far < 5 || this.left <= 0) { this.runs++; this.side = this.luck() < 0.5 ? 1 : -1; this.go('off', 3.2); } }
      else if (how.does === 'charges') { // it picks a line, and then it is too heavy to change its mind
        if (far < near) { if (this.turn === 99) this.turn = ahead; want = this.turn; blindly = far < 20; } else this.turn = 99;
        if (me.bumped && far < 14 || this.turn !== 99 && Math.abs(off) > 1.9 && far > 9 || this.left <= 0) { this.runs++; this.go('winded', how.rests * (me.bumped ? 0.4 : 0.7)); }
      } else if (how.does === 'bursts') { if (far < 8 || me.bumped && far < 14) this.bang = true; } else if (how.does === 'looms') { this.looms = far < 15 ? this.looms + dt : Math.max(0, this.looms - dt); if (this.looms > LOOMS) { this.looms = 0; this.side = this.luck() < 0.5 ? 1 : -1; this.go('off', 5); } pace = far < 9 ? how.pace * 0.5 : how.pace; if (me.bumped && far < 10 && Math.abs(me.along) < 2 && this.luck() < 0.1) this.back('goes', 1.4, me, foe!); }
      else this.go('flanks', 8);
    } else if (mood === 'off') { want = straight + this.side * (far < near ? 2 : 2.8); pace = how.pace; astride = how.does === 'looms' && far < 15; if (far > Math.max(near * 1.6, 30) || this.left <= 0) this.go('flanks', 7); }
    else if (mood === 'dodges') { want = this.turn; pace = 99; blindly = true; }
    else if (mood === 'braces') { want = straight; blindly = true; pace = Math.abs(off) < 0.35 ? how.pace * 0.6 : 7; if (Math.abs(off) > 2.2 && !this.skids) pace = -9; }
    else if (mood === 'hides') { const s = this.spot!; want = way(me, s); pace = how.pace * 1.1; still = apart(me.x, me.z, s.x, s.z) < 9; }
    else if (mood === 'follows') { still = far < wide && far > near; if (far > wide) { want = straight; pace = Math.min(how.pace, 6 + (far - wide) * 0.8); } else { want = straight + Math.PI; pace = how.pace; } }
    else if (mood === 'flees') { if (how.does === 'hauls') pace = how.pace; else { want = straight + Math.PI + 0.5 * this.side; pace = Math.max(how.pace, 20); } still = false; }
    else if (mood === 'seeks') { want = way(me, this.to); pace = Math.min(how.pace, 18); }

    if (this.flies) return this.fly(me, foe, far, want, pace, still, straight, dt, open);
    if (still) return stand(); if (this.posted) this.lost = 0;
    if (this.mood !== 'backs') { this.stuck = me.speed < 0.8 ? this.stuck + dt : 0; if (this.stuck > 1.4 && !(this.mood === 'goes' && far < 9 && how.does === 'looms')) { this.side = -this.side; this.back(this.mood, 1.1 + this.luck() * 0.9, me, blindly && foe ? foe : this.to); } }
    else { this.stuck = me.speed < 0.5 ? this.stuck + dt : 0; if (this.stuck > 0.8) { this.fore = !this.fore; this.stuck = 0; this.left = Math.max(this.left, 1); } } // not that way either

    // ---- which keys ----------------------------------------------------------------------------------------
    const i = this.input = idle(); if (this.mood === 'backs') { i.drive = this.fore ? 1 : -0.8; i.steer = this.fore || this.skids ? -this.turn : this.turn; /* tracks turn the same way round, forwards or back */ i.brake = me.along * i.drive < -2; return i; }
    if (astride) { i.drive = Math.cos(off) > 0 ? -0.9 : 1; i.brake = me.along * i.drive < -2; return i; } // straight off somebody it stands over, and not along with them
    if (me.mate) { const ox = short(me.x - me.mate.x), oz = short(me.z - me.mate.z), d = Math.hypot(ox, oz) || 1, k = 1.3 * clamp(1 - d / 20, 0, 1); want = Math.atan2(Math.sin(want) - (oz / d) * k, Math.cos(want) + (ox / d) * k); }
    if (pace < 0) { i.drive = -0.9; i.steer = Math.sign(off) * -1; i.brake = me.along > 2; return i; } // round backwards is quicker
    // Of all the ways it could turn, the one that is open for long enough and leads most nearly there. Close to what it is after it no longer looks where it goes.
    let best = 0, most = -Infinity, free = LOOK; const ways: number[] = []; for (const w of WAYS) { const d = blindly ? LOOK : open(me.yaw + w); ways.push(d); const k = Math.cos(around(want - me.yaw - w)) + 1.7 * Math.min(1, d / LOOK) - (d < 7 ? 1.5 : 0) - Math.abs(w) * 0.06 + (this.skids ? 0.5 : 0.25) * Math.cos(around(me.yaw + w - this.course)); if (k > most) { most = k; best = w; free = d; } }
    this.course = me.yaw + best;
    // Nothing open in front of it: wheels do not turn on the spot, so first it goes back a little.
    if (!blindly && !this.skids && me.along < 4 && best && Math.max(...WAYS.map((w, k) => (Math.abs(w) < 0.8 ? ways[k] : -9))) < 3) { this.back(this.mood, 0.9 + this.luck() * 0.7, me, { x: me.x + Math.cos(me.yaw + best), z: me.z - Math.sin(me.yaw + best) }); return i; }
    if (free < 5 && !blindly) { this.side = -this.side; this.back(this.mood, 1.2 + this.luck(), me); return i; }
    const turn = around(want - me.yaw), aim = blindly || Math.abs(best) < 0.01 && Math.abs(turn) < 0.3 ? turn : best || Math.sign(turn) * (Math.abs(turn) > 1.2 ? 0.4 : 0);
    if (this.skids && Math.abs(aim) > 0.55) { const s = Math.sign(aim); this.spun = this.spin ? this.spun + dt : 0; if (!this.spin || s !== this.spin && this.spun > 1.5) { this.spin = s; this.spun = 0; } i.steer = this.spin; if (this.spun > 2 && me.along < 6) i.drive = 0.6; this.stuck = Math.min(this.stuck, 0.7); this.lost = Math.max(0, this.lost - dt * 0.7); return i; } this.spin = 0; // first round, then off
    const heavy = how.does === 'charges' && mood === 'goes' && this.turn !== 99 ? 0.35 : 1; i.steer = clamp(aim * 1.8, -1, 1) * heavy; pace *= 1 - 0.45 * Math.abs(i.steer) * +!blindly; pace = Math.min(pace, 6 + free * (this.stirred ? 1.6 : 1)); i.drive = clamp((pace - me.along) * 0.35, -0.5, 1); i.brake = me.along < -2; return i;
  }

  /** Getting into the right place first is what makes it clever: not from the front, not all from one side, and with a hill in between where that helps. */
  private flank(me: Me, foe: Foe, far: number, straight: number, beside: (r: number, a: number) => { yaw: number; d: number }, cover: Cover, set: (v: { want: number; pace: number; still: boolean }) => void) {
    const { how } = this, [near, wide] = how.room, more = this.wary ? 1.25 : 1, moves = Math.hypot(foe.vx, foe.vz), facing = moves > 4 ? Math.cos(Math.atan2(-foe.vz, foe.vx) - straight - Math.PI) : -1; // 1: it comes straight at me
    if (how.does === 'tags') { const q = beside(near * more, this.side * 2.1); set({ want: q.yaw, pace: how.pace, still: false }); if (q.d < 15 || far < near * 1.3 && facing < 0.3 || this.left <= 0) this.go('goes', 4.5); return; }
    if (how.does === 'charges') { const q = beside(near * more, this.side * 1.5); set({ want: far < near * 0.8 ? straight + Math.PI * 0.85 : q.yaw, pace: how.pace * 0.8, still: false }); this.turn = 99; if (far > near * 0.9 && (q.d < 18 || facing < 0.2) || this.left <= 0) this.go('goes', 6); return; }
    if (how.does === 'bursts' || how.does === 'looms') { set({ want: straight, pace: how.pace, still: false }); this.go('goes', 1e9); return; }
    // Those with a big gun: to a good place, stand there for a few shots, and on to another.
    const post = this.spot, d = post ? apart(me.x, me.z, post.x, post.z) : 0;
    if (how.does === 'snipes' && far < near * more) { this.post = 0; this.spot = null; const away = this.side * 0.7; set({ want: straight + Math.PI + away, pace: how.pace, still: false }); return; }
    if (me.hit && this.post < 4) this.post = 0; // somebody has its range
    if (!post || this.post <= 0 && d < 10 || far > wide * 1.35 || this.left < -12) { this.spot = far > wide * 1.35 ? null : cover('peek', near * more, wide); this.post = 7 + this.luck() * 4; this.left = 0; if (!this.spot) { const q = beside(clamp(far, near * more, wide) * 0.9, this.side * (Math.PI * 0.7)); set({ want: far > wide ? straight : q.yaw, pace: how.pace, still: far < wide && far > near && q.d < 12 }); this.posted = far < wide; if (this.luck() < 0.01) this.side = -this.side; return; } }
    const here = d < 9 || foe.seen && far < wide && far > near && this.post < 5; if (here) { this.post -= 1 / 12; this.posted = true;
      // A tank keeps its thick nose to whoever it fights, as far as it can turn on the spot.
      const off = around(straight - me.yaw); set({ want: straight, pace: this.skids && Math.abs(off) > 0.5 ? 3 : 0, still: !(this.skids && Math.abs(off) > 0.5) }); return; }
    set({ want: way(me, this.spot!), pace: how.pace, still: false });
  }

  /** A flyer: over somebody, down to sting, up again, and after a while it has to sit down and get its breath. */
  private fly(me: Me, foe: Foe | null, far: number, want: number, pace: number, still: boolean, straight: number, dt: number, open: (yaw: number) => number): Input {
    const i = this.input = idle(), { how } = this, high = me.high ?? 0, fights = this.hunts && foe; this.lost = 0; let level = 15;
    if (fights && this.mood !== 'lands') this.air += dt; if (this.air > 26 && far > 30) { this.air = 0; this.go('lands', 7); } if (this.mood === 'lands' && this.left <= 0) this.go('flanks', 9); if (this.mood === 'winded' || this.mood === 'dodges' || this.mood === 'braces') this.go('flanks', 6);
    if (this.mood === 'lands') { level = -1; pace = high < 3 ? 0 : 6; if (me.hit) { this.air = 12; this.go('off', 3); } }
    else if (fights) { const [near, wide] = how.room; if (this.mood === 'flanks') { const r = (near + wide) / 2, k = clamp((far - r) / 20, -1, 1); want = straight + this.side * (1.45 - k * 1.1); pace = how.pace * 0.75; level = 13; if (this.left <= 0) this.go('goes', 6); } else if (this.mood === 'goes') { want = straight; pace = how.pace; level = far > 40 ? 12 : 7; if (far < near) this.go('off', 2.6); if (this.left <= 0) this.go('flanks', 5); } else if (this.mood === 'off') { want = me.yaw; pace = how.pace; level = 14; if (this.left <= 0) { this.side = this.luck() < 0.5 ? 1 : -1; this.go('flanks', 4 + this.luck() * 3); } } if (this.warned > how.wakes) { level = 19; } }
    else if (still) { level = -1; pace = high < 3 ? 0 : 5; } this.high = level;
    if (me.mate) { const ox = short(me.x - me.mate.x), oz = short(me.z - me.mate.z), d = Math.hypot(ox, oz) || 1, k = 1.3 * clamp(1 - d / 20, 0, 1); want = Math.atan2(Math.sin(want) - (oz / d) * k, Math.cos(want) + (ox / d) * k); }
    // Trees are taller than it flies.
    if (high > 2) { let most = -Infinity, best = want; for (const w of WAYS) { const k = Math.cos(w) + 1.7 * Math.min(1, open(want + w) / LOOK); if (k > most) { most = k; best = want + w; } } want = best; if (open(want) < 15) { level = Math.min(36, high + 9); pace *= 0.35; } this.high = level; }
    // While it shoots its nose has to follow, wherever it is going; so it goes sideways as well.
    const look = fights && this.mood !== 'off' && this.mood !== 'lands' ? straight : want, turn = around(look - me.yaw), rel = around(want - me.yaw); i.steer = clamp(turn * 1.6, -1, 1); const p = clamp(pace / 21, 0, 1); i.drive = Math.cos(rel) * p; i.side = -Math.sin(rel) * p;
    i.a = level < 0 ? -1 : clamp((level - high) * 0.4, -1, 1); if (level < 0 && high < 1.2) i.drive = i.side = i.steer = 0; if (Math.abs(i.a) < 0.15) i.a = 0; return i;
  }
  /** Reverse for a moment, turning so that the nose comes round to where it wants to be. */
  private back(next: Mood, long: number, me?: Me, to: { x: number; z: number } = this.to) { this.next = next; this.fore = false; this.backed = 0; this.go('backs', long); if (!me) return; const off = around(way(me, to) - me.yaw); this.turn = Math.abs(off) < 0.25 ? 0 : -Math.sign(off); }
}
