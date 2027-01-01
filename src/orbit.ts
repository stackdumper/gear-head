import type { V3 } from './math.ts';
import { mod } from './math.ts';
import { ROUND } from './round.ts';
import { BIG, END, FASTEST, LOW, above, airAt, bendAt, gripOf, pullAt, roundSpeed } from './thinair.ts';

/**
 * Where something high up goes if nothing pushes it any more: how high and how low it comes, and whether it goes round the world. The path is worked out with the same air, weight and bend of the ground as the flight itself.
 * Sideways means along the ground. However high it is, the ground goes by below it at the speed it has along the ground, so once round is ROUND studs at every height. Laps add up that speed and never compare places, as those are counted anew when the land comes round.
 */
/** the same as GRAVITY in sim.ts */ export const G = 20;
/** Once round the world, along the ground: a little more than 2π × BIG, so that the land fits together where it comes round. */
export { ROUND };
const C = roundSpeed(G), middle = (y: number) => BIG + (y > LOW ? above(y) : y - LOW);
/** The height that is so far from the middle of the world; below zero it is inside the ground. */
const heightAt = (r: number) => { const a = r - BIG; return a > 0 ? LOW + (a + Math.sqrt(a * a + 800 * a)) / 2 : LOW + a; };

/** The highest and the lowest point of a path that no air gets in the way of. Its swing round the middle of the world stays the same all along it, and so does all it has of speed and height together. */
export function turns(y: number, side: number, rise: number): { high: number; low: number } {
  const r = middle(y), x = (side / C) ** 2, all = (x + (rise / C) ** 2) / 2, at = (u: number) => x / (2 * u * u) + Math.log(u) - all, mid = Math.sqrt(x), find = (out: number, near: number) => { for (let i = 0; i < 50; i++) { const u = (out + near) / 2; if (at(u) > 0) out = u; else near = u; } return (out + near) / 2; };
  let top = Math.max(1, mid) * 2; while (at(top) < 0) top *= 2; return { high: Math.max(y, heightAt(r * find(top, Math.max(1, mid)))), low: mid < 0.02 ? heightAt(0) : Math.min(y, heightAt(r * find(Math.min(0.01, mid / 4), Math.min(1, mid)))) };
}
/** How fast it has to go sideways at this height, rising or sinking this fast, so that it never comes below the last of the air. Infinite from inside the air. */
export function needed(y: number, rise = 0): number { const q = middle(y) / middle(END); return y < END ? Infinity : q * q - 1 < 1e-9 ? rise ? Infinity : C : Math.sqrt((rise * rise + 2 * C * C * Math.log(q)) / (q * q - 1)); }

/** What holds a thing back in the air, for each unit of its mass: all that thins out like the air, and its fins and wings, which lose their hold sooner. */
export interface Holds { body: number; wings: number }
export const FREE: Holds = { body: 0, wings: 0 };
export interface Path { high: number; low: number; /** it comes down to the ground */ lands: boolean; /** how far along the ground, and how high, every second or so */ points: [far: number, high: number][]; /** seconds until it is down, or as far as it was worked out */ time: number; /** seconds until it stops rising */ rises: number }
/** Follows the path ahead, air and top speed and all: until it is down, or has been round once and both at its highest and its lowest. */
export function follow(y: number, side: number, rise: number, holds: Holds = FREE): Path {
  const points: Path['points'] = [[0, y]]; let rises = 0, s = 0, v = rise, u = side, t = 0, high = y, low = y, ups = 0, downs = 0; type D = [number, number, number];
  const pull = (y: number, v: number, u: number): D => { const k = bendAt(y), air = airAt(y), d = air && (holds.body * air + holds.wings * gripOf(air)) * Math.hypot(u, v); return [v, -G * pullAt(y) + u * u * k - d * v, -u * v * k - d * u]; }, go = (a: D, h: number) => pull(y + a[0] * h, v + a[1] * h, u + a[2] * h);
  while (t < 1200 && points.length < 3000) {
    const h = y < FINE ? 0.2 : 1, a = pull(y, v, u), b = go(a, h / 2), c = go(b, h / 2), d = go(c, h), sum = (i: number) => ((a[i] + 2 * b[i] + 2 * c[i] + d[i]) * h) / 6, was = v, from = u;
    y += sum(0); v += sum(1); u += sum(2); const fast = Math.hypot(u, v); if (fast > FASTEST) { u *= FASTEST / fast; v *= FASTEST / fast; } s += ((u + from) / 2) * h; t += h; if (was > 0 && v <= 0) { ups++; rises ||= t; } if (was < 0 && v >= 0) downs++;
    points.push([s, y]); high = Math.max(high, y); low = Math.min(low, y); if (y <= 0) return { high, low: Math.min(0, low), lands: true, points, time: t, rises }; if (ups && downs && s > ROUND || s > 2.3 * ROUND) break;
  }
  return { high, low, lands: false, points, time: t, rises };
}
/** below this it is worked out in small steps */ const FINE = 6000;

/** What is still missing. `up`: its highest point is in the air still. `more`: it needs more speed sideways. `stop`: the whole path is above the air, and the motors still burn. `round`: that, with the motors off. `down`: it has passed its highest point, and comes down before it can be helped. */
export type Stage = 'up' | 'more' | 'stop' | 'round' | 'down';
export interface Ahead { high: number; low: number; side: number; rise: number; /** how much faster it has to go sideways: now, or at the top if it is not above the air yet */ lacks: number; /** how fast that is then, and has to be */ then: [now: number, need: number]; stage: Stage; path: Path }
/** All there is to know about the path of something at this height with this speed. `gain`: how much faster it gets sideways in a second. A throttle takes a moment to close and pushes on meanwhile, so it has to be told to stop that much sooner. */
export function ahead(y: number, v: V3, pushed: boolean, holds: Holds = FREE, gain = 0): Ahead {
  const side = Math.hypot(v[0], v[2]), rise = v[1], path = follow(y, side, rise, holds), bare = turns(y, side, rise); let { high, low } = bare;
  // Where no air is in the way the two agree, but for the speed that nothing can go beyond. That matters to what has been very high.
  if (rise > 0) high = path.points.length > 1 ? topOf(path) : high; if (low >= END) low = Math.min(low, Math.max(path.low, 0)); else if (high > HIGH) low = Math.min(low, follow(y, side, rise).low);
  const clear = low >= END, out = y >= END, top = out ? y : high, now = out ? side : (side * middle(y)) / middle(high), need = needed(top), lacks = clear ? 0 : Math.max(0, need - now);
  const enough = clear || pushed && out && gain > 0 && turns(y, side + gain * CLOSES, rise).low >= END;
  return { high, low, side, rise, lacks, then: [now, need], path, stage: enough ? (pushed ? 'stop' : 'round') : !out && high < END + (pushed ? ROOM : ROOM * 0.3) ? (rise < -5 && !pushed ? 'down' : 'up') : !out && rise < -5 && !pushed ? 'down' : 'more' };
}
/** seconds of full push that are still to come while a throttle closes */ const CLOSES = 0.45;
/** How far above the air the highest point should be before it burns sideways. Close to the air all of it is harder: whatever it sinks while it burns puts it back in. */
export const ROOM = 1000;
/** a path that goes beyond this may come down as fast as anything can go */ const HIGH = 16000;
const topOf = (p: Path) => { let t = p.points[0][1]; for (const [, y] of p.points) { if (y < t) break; t = y; } return t; };

const studs = (n: number) => Math.round(n).toLocaleString('en');
/** What the card says: what is missing and what to do about it. `now` is for what should be done this moment. */
export interface Say { title: string; text: string; tone: '' | 'now' | 'good' }
/** `level`: how steeply the nose points up, 1 for straight up. `turner`: what can turn it. `left`: it was in orbit, and is no more. `last`: seconds the last lap took. */
export function words(a: Ahead, o: { y: number; pushed: boolean; level: number; turner: 'none' | 'nozzle' | 'pilot'; round: boolean; laps: number; last: number; left: boolean; /** it has no fuel left */ dry: boolean; /** how much faster it gets sideways in a second */ gain?: number; /** it has a parachute left to open */ chute?: boolean }): Say {
  const { stage, rise, lacks, path } = a, down = path.lands ? ` Down in ${Math.round(path.time)} s` : '', soft = o.chute === false ? 'It falls back.' : 'V opens the parachute, low down where there is air.', stuck = o.turner === 'none' ? 'Nothing turns it up here. A Flight controller would' : '';
  const home = o.dry ? 'No fuel is left to come home with, but Space always brings it back to the bench' : 'To come home, turn round and burn near the highest point';
  if (o.round || stage === 'round') return { title: o.round ? "You're in orbit" : 'Above the air all the way', text: o.laps ? `${o.laps} ${o.laps === 1 ? 'lap' : 'laps'}${o.last ? `, the last in ${Math.round(o.last)} s` : ''}. ${home}` : `You fall round the world and never come down. ${home}`, tone: 'good' };
  if (stage === 'stop') return { title: 'Stop burning now', text: 'The whole path is above the air. Motors off, and you are in orbit', tone: 'now' };
  if (o.left) return path.lands && a.low < GROUND ? { title: 'Coming home', text: `${soft}${down}`, tone: '' } : { title: 'Out of orbit', text: o.dry ? 'No fuel is left, but at every pass the air takes a little speed, until it comes down' : 'The lowest point is in the air. To come home, burn backwards until it is in the ground', tone: '' };
  if (o.dry) return { title: 'Out of fuel', text: a.low > 9000 ? `So close: the lowest point is only ${studs(END - a.low)} studs inside the air` : `${soft}${down}`, tone: '' };
  if (stage === 'down') return { title: 'Coming down', text: `${soft}${down}`, tone: '' };
  if (stage === 'up') return { title: 'Higher first', text: stuck && o.y > 2000 ? stuck : rise > 5 || o.pushed ? 'The air ends at 10,000. Aim for a highest point of 11,000, to have some room' : `Burn upwards, or it falls back.${down}`, tone: '' };
  const over = a.low < 0 ? 'in the ground' : 'in the air';
  if (o.y < END || rise > 12 + Math.min(lacks, 346) / 7 && !o.pushed) return { title: o.pushed ? 'High enough: stop burning' : 'Coast to the top', text: stuck || (o.level > 0.3 ? 'Meanwhile turn the nose level, with W, A, S or D' : `Burn sideways near the top${path.rises ? `, in ${Math.round(path.rises)} s` : ''}`), tone: o.pushed ? 'now' : '' };
  return { title: o.pushed ? 'Faster sideways' : 'Burn sideways now', text: stuck || (o.level > 0.3 ? 'The nose is not level yet: hold W, A, S or D' : o.level < -0.3 ? 'The nose points down: hold W, A, S or D until it is level' : `${lacks < 1 ? 'A little more' : `${studs(lacks)} studs/s more${o.pushed && o.gain! > 6 ? `, in about ${Math.max(1, Math.round(lacks / o.gain!))} s` : ''}`}. The lowest point is still ${over}`), tone: o.pushed ? '' : 'now' };
}
/** a path that comes this low soon ends */ const GROUND = 5000;

/** The four ways along the axes of the land, as on the map: each of them comes round over the same place again. */
export const WAYS: { name: string; at: V3 }[] = [{ name: 'east', at: [1, 0, 0] }, { name: 'north', at: [0, 0, -1] }, { name: 'west', at: [-1, 0, 0] }, { name: 'south', at: [0, 0, 1] }];
const EIGHT = ['east', 'north-east', 'north', 'north-west', 'west', 'south-west', 'south', 'south-east'];
/** The way this goes along the ground, in a word. */
export const wayOf = (x: number, z: number) => EIGHT[mod(Math.round(Math.atan2(-z, x) / (Math.PI / 4)), 8)];
/** How far beside home something passes that is here now and goes this way, when it has come round. */
export function beside(x: number, z: number, vx: number, vz: number): number {
  const a = Math.abs(vx) >= Math.abs(vz), fore = a ? x : z, side = a ? z : x, v = a ? vx : vz, w = a ? vz : vx; if (!v) return 0; const left = ROUND - mod(Math.sign(v) * fore, ROUND), at = side + (w / Math.abs(v)) * left;
  return Math.abs(mod(at + ROUND / 2, ROUND) - ROUND / 2);
}

/** So little below the end of the air there is nothing to notice yet, and an orbit that only just holds is not told off for a stud or two. */
export const DIP = 15;
export type News = { kind: 'in' } | { kind: 'lap'; laps: number; time: number } | { kind: 'out'; laps: number; time: number; burnt: boolean };
/** Keeps count: when it begins to go round, every time it is round, and when that is over. */
export class Orbit {
  /** it goes round now */ round = false; laps = 0; /** seconds since it began */ time = 0; /** how far along the ground since it took off; backwards counts as less */ far = 0; private since = 0; private lapped = 0; private next = ROUND; private way: [number, number] | null = null; private sense = 1;
  reset() { this.round = false; this.laps = this.time = this.far = this.since = this.lapped = 0; this.next = ROUND; this.way = null; this.sense = 1; }
  /** `up` is how far it is above the ground, and `low` the lowest point of its path. */
  update(dt: number, up: number, v: V3, low: number, pushed: boolean): News | null {
    const side = Math.hypot(v[0], v[2]); if (up < 8) { this.far = 0; this.sense = 1; this.way = null; } else if (side > 1) { const w: [number, number] = [v[0] / side, v[2] / side]; if (this.way && w[0] * this.way[0] + w[1] * this.way[1] < -0.5) this.sense *= -1; this.way = w; this.far += side * dt * this.sense; }
    if (!this.round) { this.since = !pushed && low >= END ? this.since + dt : 0; if (this.since < 0.7) return null; this.round = true; this.laps = this.time = this.lapped = 0; this.next = Math.abs(this.far) + ROUND; return { kind: 'in' }; }
    this.time += dt; if (low < END - DIP) { this.round = false; this.since = 0; return { kind: 'out', laps: this.laps, time: this.time, burnt: pushed }; }
    if (Math.abs(this.far) < this.next) return null; const time = this.time - this.lapped; this.lapped = this.time; this.laps++; this.next += ROUND; return { kind: 'lap', laps: this.laps, time };
  }
}
/** The best there was: for each machine how often it went round in one go, for how long, and how nearly the same height it kept. */
export type Orbits = Record<string, { laps: number; time: number; low: number; high: number }>;
/** Writes it down if it is the best of this machine. */
export function noteOrbit(all: Orbits, name: string, laps: number, time: number, low: number, high: number): boolean { const o = all[name]; if (o && (o.laps > laps || o.laps === laps && o.time >= time)) return false; all[name] = { laps, time: Math.round(time), low: Math.round(low), high: Math.round(high) }; return true; }
/** The list in Goals, the longest first. */
export const orbitLines = (all: Orbits) => Object.entries(all).sort(([, a], [, b]) => b.laps - a.laps || b.time - a.time).slice(0, 12).map(([name, o]) => ({ name, text: `${o.laps || 'Less than a'} ${o.laps < 2 ? 'lap' : 'laps'}, ${Math.floor(o.time / 60)}:${String(o.time % 60).padStart(2, '0')} minutes, between ${studs(o.low)} and ${studs(o.high)} studs high` }));
export const tidyOrbits = (x: unknown): Orbits => Object.fromEntries(Object.entries(x && typeof x === 'object' ? x : {}).filter(([, o]) => o && [o.laps, o.time, o.low, o.high].every(Number.isFinite))) as Orbits;
