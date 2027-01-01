import { defOf, dirOf } from './build.ts';
import type { Machine } from './drivetrain.ts';
import { DIRT, groundSeen } from './dirt.ts';
import { GRIME } from './grime.ts';
import type { V3 } from './math.ts';
import { add, clamp, cross, qrot, smooth, sub } from './math.ts';
import type { Puffs } from './puffs.ts';
import type { Ripples } from './ripples.ts';
import type { Sim } from './sim.ts';
import { hubPivot } from './sim.ts';
import { halfOf } from './track.ts';
import type { GroundName } from './undertyre.ts';
import { waterAt } from './wet.ts';
import { floorAt } from './world.ts';

/** One place where the machine meets the world: a wheel, an end of a track, or a corner of the frame. */
interface Spot {
  /** where it touches, or would */ at: V3; /** the way it rolls, level */ f: V3; /** speed of the machine there */ v: V3; /** how fast its underside runs over the machine, along `f` */ roll: number;
  r: number; half: number; down: boolean; share: number; /** a frame only splashes */ frame: boolean;
}
interface Kept { x: number; z: number; ground: GroundName; seen: number; gx: number; gz: number; air: number; fall: number; wet: boolean; drip: number; foam: number; fresh: boolean }
interface Fan { node: number; body: number; at: V3; axis: V3; r: number }
const any = (n: number) => (Math.random() - 0.5) * n, some = (n: number) => Math.floor(n + Math.random()), pick = (l: string[]) => l[Math.floor(Math.random() * l.length)], FOAM = '#eef7f8', DROP = '#d3ebf2';
/** Tyres always creep a little; from here on they slip, in studs a second. */
const CREEP = 1.6;

/** Decides what a machine throws up as it goes. It only looks at the simulation, and never changes it. */
export class Kickup {
  /** share of all of it that is shown; less on a slow computer */ much = 1; private p: Puffs; private w: Ripples; private kept = new Map<string, Kept>(); private m: Machine | null = null; private first: unknown = null; private corners: { at: V3; r: number }[] = []; private fans: Fan[] = []; private turn = 0; private scrapes = 0; private hull = 0; private thrown = 0;
  constructor(p: Puffs, w: Ripples) { this.p = p; this.w = w; }
  clear() { this.kept.clear(); this.m = this.first = null; GRIME.low.value = GRIME.high.value = 0; }
  shift(x: number, z: number) { for (const k of this.kept.values()) { k.x += x; k.z += z; k.gx += x; k.gz += z; } }

  private fit(sim: Sim) {
    const m = this.m = sim.m!; this.first = sim.bodies[0]; this.kept.clear(); let low = 99, x0 = 99, x1 = -99, z0 = 99, z1 = -99;
    for (const p of m.bodies[m.main]) { if (defOf(p).wheel || defOf(p).layer === 'link') continue; const [x, y, z] = p.pos; low = Math.min(low, y); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    this.corners = low > 90 ? [] : [[x0, z0], [x1, z0], [x0, z1], [x1, z1]].map(([x, z]) => ({ at: [x, low, z] as V3, r: 0.7 })); this.p.wide = clamp(Math.hypot(x1 - x0, z1 - z0) / 2 + 1, 3, 12);
    this.fans = m.parts.filter(p => defOf(p).prop && !m.nodes[m.shaft(p.uid, 0)].loose).map(p => ({ node: m.shaft(p.uid, 0), body: m.bodyOf.get(p.uid)!, at: [p.pos[0], p.pos[1] + 0.5, p.pos[2]] as V3, axis: dirOf(p), r: defOf(p).prop!.r }));
  }

  update(dt: number, sim: Sim) {
    if (!sim.m || !sim.drive) return; if (sim.m !== this.m || sim.bodies[0] !== this.first) this.fit(sim); this.thrown = 0;
    const m = this.m!, spin = sim.drive.speeds(), poses = sim.bodies.map((b, i) => { const q = sim.pose(i), v = b.linvel(), w = b.angvel(), c = b.worldCom(); return { ...q, v: [v.x, v.y, v.z] as V3, w: [w.x, w.y, w.z] as V3, c: [c.x, c.y, c.z] as V3 }; });
    const moves = (i: number, at: V3) => add(poses[i].v, cross(poses[i].w, sub(at, poses[i].c))), spots = new Map<string, Spot>(), { mire } = sim;
    for (const w of sim.wheels) {
      if (w.track) continue; const b = poses[w.body]; let c = add(b.p, qrot(b.q, w.centre)), axis = qrot(b.q, w.axis);
      if (w.steerSign) { const a = (sim.steer * w.steerSign) / 2, up = qrot(b.q, [0, 1, 0]), k = Math.sin(a), q: [number, number, number, number] = [up[0] * k, up[1] * k, up[2] * k, Math.cos(a)], o = add(b.p, qrot(b.q, hubPivot(w.hub!))); axis = qrot(q, axis); c = add(o, qrot(q, sub(c, o))); }
      const l = Math.hypot(axis[0], axis[2]); if (l < 0.3) continue; const sunk = mire.near ? mire.state.get(w.part.uid) : undefined, y = Math.max(c[1] - w.r + w.lift, sunk && w.grounded ? sunk.top - 0.1 : -1e9);
      spots.set(`w${w.part.uid}`, { at: [c[0], y, c[2]], f: [axis[2] / l, 0, -axis[0] / l], v: moves(w.body, c), roll: spin[w.node] * w.r, r: w.r, half: defOf(w.part).wheel!.w / 2, down: w.grounded, share: 1, frame: false });
    }
    for (const t of sim.treads.list) {
      const b = poses[t.frame], u = qrot(b.q, t.h ? [0, 0, 1] : [1, 0, 0]), l = Math.hypot(u[0], u[2]) || 1, f: V3 = [u[0] / l, 0, u[2] / l], on = t.stations.filter(s => s.wp > 0), side = qrot(b.q, t.a === 0 ? [t.at, 0, 0] : t.a === 1 ? [0, t.at, 0] : [0, 0, t.at]), low = t.rings.map(r => r.y - r.r), xs = t.rings.map(r => r.x);
      // Its two ends: where it lies on the ground if it does, or else where the track hangs lowest. Dirt leaves it at the back, water at both.
      [-1, 1].forEach(e => {
        const x = e * Math.max(...xs.map(q => q * e)), hang = add(add(b.p, side), qrot(b.q, t.h ? [0, Math.min(...low), x] : [x, Math.min(...low), 0])); let at = hang; if (on.length) { const o = on.reduce((p, q) => ((q.at[0] - p.at[0]) * f[0] + (q.at[2] - p.at[2]) * f[2]) * e > 0 ? q : p); at = [o.at[0], o.sunk ? o.sunk.top - 0.1 : o.at[1], o.at[2]]; }
        spots.set(`t${t.track.part.uid}${e}`, { at, f, v: moves(t.frame, at), roll: t.speed, r: Math.min(1.3, Math.max(0.6, t.r)), half: halfOf(t.track.part), down: on.length > 0, share: (Math.sign(t.speed) || 1) === e ? 1.7 : 0.25, frame: false });
      });
    }
    this.corners.forEach((c, i) => { const b = poses[m.main], at = add(b.p, qrot(b.q, c.at)); spots.set(`c${i}`, { at, f: [1, 0, 0], v: moves(m.main, at), roll: 0, r: c.r, half: 0.6, down: false, share: 0.6, frame: true }); });
    const mine = sim.whole(m); sim.bodies.forEach((_, i) => { if (mine[i] || i === m.main) return; const b = poses[i]; spots.set(`b${i}`, { at: b.c, f: [1, 0, 0], v: b.v, roll: 0, r: 0.8, half: 0.4, down: false, share: 0.7, frame: true }); });
    sim.props.forEach(({ body }, i) => { if (!body || body.isSleeping()) return; const t = body.translation(), v = body.linvel(); if (t.y < 1) spots.set(`p${i}`, { at: [t.x, t.y - 0.4, t.z], f: [1, 0, 0], v: [v.x, v.y, v.z], roll: 0, r: 0.9, half: 0.4, down: false, share: 0.8, frame: true }); });
    // Many wheels share out what a few would throw.
    const few = this.much * Math.min(1, Math.sqrt(4 / Math.max(1, sim.wheels.filter(w => !w.track).length + sim.treads.list.length))); let muddy = 0, washed = 0, rolling = 0, n = 0;
    const fresh = this.turn++ % Math.max(1, spots.size); let i = 0;
    for (const [key, s] of spots) {
      let k = this.kept.get(key); if (!k || Math.hypot(k.x - s.at[0], k.z - s.at[2]) > 6 + Math.hypot(...s.v) * dt * 2) this.kept.set(key, k = { x: s.at[0], z: s.at[2], ground: 'grass', seen: -1, gx: 1e9, gz: 0, air: 0, fall: 0, wet: false, drip: 0, foam: 0, fresh: true });
      const look = i++ === fresh || Math.hypot(k.gx - s.at[0], k.gz - s.at[2]) > 1.5; k.x = s.at[0]; k.z = s.at[2];
      const ground = floorAt(s.at[0], s.at[2]), level = waterAt(s.at[0], s.at[2], ground), deep = level === null ? 0 : level - s.at[1];
      if (level !== null && deep > 0.05 && s.at[1] < ground + 40) { this.water(dt, s, k, level, deep, few); if (!s.frame) washed++; } else {
        if (s.down && look) { k.ground = groundSeen(s.at[0], s.at[1], s.at[2]); k.gx = s.at[0]; k.gz = s.at[2]; } if (k.wet) { k.wet = false; k.drip = 2.6; } if (k.drip > 0) this.drip(dt, s, k, few);
        if (s.down && !s.frame && k.ground !== 'water') { this.ground(dt, s, k, few); if (k.ground === 'mud') muddy++; rolling += Math.abs(s.roll); }
      }
      if (s.down) { k.air = 0; k.fall = 0; } else { k.air += dt; k.fall = Math.max(0, -s.v[1]); } k.fresh = false; if (!s.frame) n++;
    }
    if (this.kept.size > spots.size + 8) for (const k of this.kept.keys()) if (!spots.has(k)) this.kept.delete(k);
    this.scrape(dt, sim, poses, moves); this.blow(dt, sim, spin, poses); this.soil(dt, sim, n ? muddy / n : 0, n ? washed / n : 0, n ? rolling / n : 0, poses[m.main]);
  }

  private ground(dt: number, s: Spot, k: Kept, few: number) {
    const d = DIRT[k.ground] ?? DIRT.grass, { p } = this, [x, y, z] = s.at, go = Math.hypot(s.v[0], s.v[2]), px = s.v[0] + s.f[0] * s.roll, pz = s.v[2] + s.f[2] * s.roll, slip = Math.hypot(px, pz), skid = clamp((slip - CREEP) / 13, 0, 1), pace = Math.max(go, Math.abs(s.roll)), wide = s.half + 0.25;
    // The underside runs this way over the machine, so dirt that sticks comes up at that end.
    const e = Math.sign(s.roll || -(s.v[0] * s.f[0] + s.v[2] * s.f[2])) || 1, bx = x + s.f[0] * e * s.r * 0.75, bz = z + s.f[2] * e * s.r * 0.75, across = () => any(2) * wide, cap = Math.min(1, 15 / (slip + 0.1)), cx = px * cap, cz = pz * cap, size = Math.min(1.25, 0.6 + s.r * 0.35);
    const dust = d.much * (0.75 * smooth(d.from, d.from + 26, go) + 0.9 * skid * smooth(0.5, 5, pace)) * s.share;
    for (let n = some(36 * dust * few * dt); n > 0; n--) { const a = across(); p.put('dust', bx - s.f[2] * a, y + 0.25 + Math.random() * 0.3, bz + s.f[0] * a, s.v[0] * 0.18 + cx * 0.22 + any(1.6), 0.9 + skid * 1.2 + go * 0.03 + Math.random() * 1.1, s.v[2] * 0.18 + cz * 0.22 + any(1.6), d.dust, size * (0.75 + Math.random() * 0.6) * (1 + Math.min(0.5, go * 0.012)), 0.8 + Math.random() * 0.8 + go * 0.012, 0.5 + 0.35 * Math.min(1, dust), y); }
    const roll = d.sticks * (0.22 * smooth(0.3, 3, pace) + 0.55 * smooth(4, 26, pace)), rate = d.many * (roll + 1.1 * skid * smooth(1, 6, slip)) * s.share;
    for (let n = some(34 * rate * few * dt); n > 0; n--) {
      const a = across(), u = 0.3 + Math.random() * 0.45, hot = skid * cap, up = 1.2 + Math.min(9, Math.abs(s.roll) * 0.22 + slip * 0.24) * (0.35 + Math.random() * 0.75), wet = d.drops && Math.random() < 0.35, leaf = d.leaf && Math.random() < 0.22;
      p.put(wet ? 'drop' : leaf ? 'leaf' : 'clod', bx - s.f[2] * a, y + 0.1 + Math.random() * 0.3 * s.r, bz + s.f[0] * a, s.v[0] * 0.3 + px * cap * u * (0.4 + hot) - s.f[2] * a * 1.4 + any(1.6), up, s.v[2] * 0.3 + pz * cap * u * (0.4 + hot) + s.f[0] * a * 1.4 + any(1.6), wet ? d.drops! : leaf ? d.leaf! : pick(d.lumps), wet ? 0.16 + Math.random() * 0.12 : d.size * (0.45 + Math.random() * 0.8) * Math.min(1.2, 0.6 + pace * 0.03), 2.2, 6);
    }
    if (k.ground === 'mud') this.thrown += rate;
    if (k.air > 0.18 && k.fall > 4.5 && !k.fresh) this.land(x, y, z, k.ground, clamp((k.fall - 3) / 16, 0.12, 1), s.half + 0.4, few); // it came down
  }
  /** Something heavy came down here: a low ring of dust, and lumps for soft ground. */
  land(x: number, y: number, z: number, ground: GroundName, hard: number, wide: number, few = this.much) {
    const d = DIRT[ground] ?? DIRT.grass, dust = Math.max(0.25, Math.min(1, d.much + 0.15)), n = some((4 + 11 * hard) * dust * few), turn = Math.random() * 6; if (d.drops === undefined) for (let i = 0; i < n; i++) { const a = turn + (i / n) * 6.283, o = (3 + 7 * hard) * (0.7 + Math.random() * 0.5); this.p.put('dust', x + Math.cos(a) * wide, y + 0.3, z + Math.sin(a) * wide, Math.cos(a) * o, 0.5 + Math.random() * hard * 1.5, Math.sin(a) * o, d.dust, 0.7 + hard * 0.5, 0.7 + Math.random() * 0.6 + hard * 0.3, 0.7, y); }
    for (let i = some((3 + 14 * hard) * d.many * few); i > 0; i--) { const a = Math.random() * 6.283, o = 2 + Math.random() * 5 * (0.4 + hard); this.p.put(d.drops && i % 3 === 0 ? 'drop' : 'clod', x + Math.cos(a) * wide, y + 0.15, z + Math.sin(a) * wide, Math.cos(a) * o, 1.5 + Math.random() * 6 * hard, Math.sin(a) * o, d.drops && i % 3 === 0 ? d.drops : pick(d.lumps), d.size * (0.45 + Math.random() * 0.7), 2, 6); }
  }

  private water(dt: number, s: Spot, k: Kept, level: number, deep: number, few: number) {
    const { p, w } = this, [x, , z] = s.at, go = Math.hypot(s.v[0], s.v[2]), px = s.v[0] + s.f[0] * s.roll, pz = s.v[2] + s.f[2] * s.roll, spin = s.frame ? 0 : clamp((Math.hypot(px, pz) - CREEP - 1) / 16, 0, 1), dx = go > 0.3 ? s.v[0] / go : s.f[0], dz = go > 0.3 ? s.v[2] / go : s.f[2];
    if (!k.wet) { k.wet = true; const hit = Math.max(0, -s.v[1]) * 0.075 + go * 0.018; if (hit > 0.1 && !k.fresh) this.splash(x, level, z, Math.min(1, hit) * (s.frame ? 0.7 : 1), s.r * 0.8, few, s.v[0] * 0.3, s.v[2] * 0.3); }
    const over = deep > s.r * 2.6 ? 0 : 1 - 0.72 * smooth(s.r * 0.7, s.r * 2, deep); // deep under, a wheel stirs the water but throws none
    const fan = smooth(2, 22, go) * over * (s.frame ? 0.35 : 1), nx = x + dx * s.r * 0.6, nz = z + dz * s.r * 0.6, share = Math.min(1, s.share + 0.35);
    for (let n = some(70 * fan * few * share * dt); n > 0; n--) { const side = Math.random() < 0.5 ? -1 : 1, o = (1 + go * 0.2) * (0.5 + Math.random() * 0.8) * side; p.put('drop', nx - dz * side * s.half, level + 0.1, nz + dx * side * s.half, s.v[0] * (0.35 + Math.random() * 0.3) - dz * o, 1.4 + go * (0.1 + Math.random() * 0.17), s.v[2] * (0.35 + Math.random() * 0.3) + dx * o, DROP, 0.14 + Math.random() * 0.2, 2, 6); }
    for (let n = some(26 * fan * few * share * dt); n > 0; n--) { const side = Math.random() < 0.5 ? -1 : 1, o = (0.6 + go * 0.15) * side; p.put('mist', nx - dz * side * s.half, level + 0.35, nz + dx * side * s.half, s.v[0] * 0.45 - dz * o + any(1), 1.5 + go * 0.09, s.v[2] * 0.45 + dx * o + any(1), FOAM, 0.55 + go * 0.018, 0.5 + Math.random() * 0.35, 0.8, level); }
    if (spin > 0.02 && over) { const cap = 0.9 * Math.min(1, 14 / Math.hypot(px, pz)); for (let n = some(60 * spin * over * few * s.share * dt); n > 0; n--) { const u = 0.35 + Math.random() * 0.6; p.put('drop', x + any(s.half * 2), level + 0.1, z + any(s.half * 2), px * cap * u + any(2.4), 2 + Math.random() * 7 * spin, pz * cap * u + any(2.4), DROP, 0.14 + Math.random() * 0.2, 2, 6); } for (let n = some(12 * spin * over * few * s.share * dt); n > 0; n--) p.put('mist', x, level + 0.3, z, px * cap * 0.4 + any(1.5), 2 + 2 * spin, pz * cap * 0.4 + any(1.5), FOAM, 0.7, 0.6, 0.7, level); }
    // Foam in its wake, or rings when it hardly moves.
    const stir = Math.max(smooth(1.5, 20, go), spin * 0.8); k.foam -= dt * (0.4 + stir * 1.6) * Math.min(1, few * 1.3); if (k.foam > 0) return;
    if (stir > 0.05) { k.foam = 0.2; const side = Math.random() < 0.5 ? -1 : 1, o = (0.6 + go * 0.09) * side; w.foam(x - dz * side * s.half, level, z + dx * side * s.half, (0.55 + 0.5 * s.r) * (0.8 + 0.5 * stir), 0.9 + 1.2 * stir, 0.3 + 0.32 * stir, s.v[0] * 0.12 - dz * o, s.v[2] * 0.12 + dx * o); } else { k.foam = 0.8 + Math.random() * 0.8; if (deep < 3 && go + Math.abs(s.v[1]) > 0.25) w.ring(x, level, z, s.r * 0.6, s.r * 2.2, 0.35); }
  }
  /** Something falls into the water, or is thrown up from it. `hard` goes from 0 to 1. */
  splash(x: number, y: number, z: number, hard: number, wide: number, few = this.much, vx = 0, vz = 0) {
    const { p, w } = this; for (let i = some((6 + 26 * hard) * few); i > 0; i--) { const a = Math.random() * 6.283, o = (1.2 + 4.5 * hard) * (0.4 + Math.random()); p.put('drop', x + Math.cos(a) * wide, y + 0.1, z + Math.sin(a) * wide, vx + Math.cos(a) * o, (2.5 + 9 * hard) * (0.4 + Math.random() * 0.7), vz + Math.sin(a) * o, DROP, 0.16 + Math.random() * 0.24, 2.5, 6); }
    for (let i = some((2 + 7 * hard) * few); i > 0; i--) { const a = Math.random() * 6.283; p.put('mist', x + Math.cos(a) * wide, y + 0.4, z + Math.sin(a) * wide, vx + Math.cos(a) * 2.5, 2 + 5 * hard * Math.random(), vz + Math.sin(a) * 2.5, FOAM, 0.7 + hard * 0.8, 0.6 + 0.4 * hard, 0.85, y); }
    w.ring(x, y, z, wide, wide + 2 + 5 * hard, 0.45 + 0.3 * hard); if (hard > 0.3) { w.ring(x, y, z, wide * 0.4, wide + 1 + 2.5 * hard, 0.6); w.foam(x, y, z, wide + 0.8, 1.8, 0.7); }
  }
  private drip(dt: number, s: Spot, k: Kept, few: number) { k.drip -= dt; for (let n = some(13 * (k.drip / 2.6) * few * Math.min(1, s.share) * dt); n > 0; n--) this.p.put('drop', s.at[0] + any(s.half * 2), s.at[1] + (s.frame ? 0 : s.r * 0.5), s.at[2] + any(s.half * 2), s.v[0] * 0.8 + any(1), Math.min(2, s.v[1]), s.v[2] * 0.8 + any(1), DROP, 0.14 + Math.random() * 0.08, 2, 6); }

  /** Pieces of the frame that drag over something: sparks on what is hard, dirt from what is soft. */
  private scrape(dt: number, sim: Sim, poses: { v: V3 }[], moves: (i: number, at: V3) => V3) {
    this.scrapes += dt; if (this.scrapes < 0.03) return; const gone = Math.min(0.1, this.scrapes); this.scrapes = 0; let left = 4;
    const all: [number, number][] = []; sim.bodies.forEach((b, i) => { if (Math.hypot(...poses[i].v) > 3) for (let k = 0; k < b.numColliders(); k++) all.push([i, k]); });
    for (let n = Math.min(24, all.length); n > 0 && left > 0; n--) {
      const [i, k] = all[this.hull++ % all.length], c = sim.bodies[i].collider(k); if (!c.collisionGroups()) continue;
      sim.world.contactPairsWith(c, o => {
        if (left <= 0 || o.parent() && !o.parent()!.isFixed()) return; sim.world.contactPair(c, o, (man, flipped) => {
          for (let j = Math.floor(Math.random() * 2); j < man.numContacts() && left > 0; j++) { if (man.contactDist(j) > 0.06) continue; const q = flipped ? man.localContactPoint2(j) : man.localContactPoint1(j); if (!q) continue; const t = c.translation(), r = c.rotation(), at = add([t.x, t.y, t.z], qrot([r.x, r.y, r.z, r.w], [q.x, q.y, q.z])), v = moves(i, at), n = man.normal(), into = v[0] * n.x + v[1] * n.y + v[2] * n.z, fast = Math.hypot(v[0] - n.x * into, v[1] - n.y * into, v[2] - n.z * into); if (fast < 4) continue; left--; this.grind(at, v, fast, Math.abs(n.y) < 0.6 ? 'stone' : groundSeen(...at), gone * Math.max(1, all.length / 24)); break; }
        });
      });
    }
  }
  private grind(at: V3, v: V3, fast: number, ground: GroundName, dt: number) {
    const k = smooth(4, 24, fast) * this.much, hard = ground === 'stone' || ground === 'gravel' || ground === 'salt' ? 1 : ground === 'road' ? 0.45 : ground === 'planks' || ground === 'deck' ? 0.25 : 0, [x, y, z] = at;
    for (let n = Math.min(6, some(70 * k * hard * dt)); n > 0; n--) this.p.put('spark', x, y + 0.1, z, v[0] * (0.2 + Math.random() * 0.5) + any(5), 1.5 + Math.random() * 4.5, v[2] * (0.2 + Math.random() * 0.5) + any(5), Math.random() < 0.5 ? '#ffd27a' : '#ffb04a', 0.09 + Math.random() * 0.06, 0.22 + Math.random() * 0.3, 2);
    const d = DIRT[ground]; if (!d) return; for (let n = Math.min(3, some(22 * k * d.many * dt)); n > 0; n--) this.p.put('clod', x, y + 0.15, z, v[0] * 0.45 + any(4), 1.5 + Math.random() * 3.5, v[2] * 0.45 + any(4), pick(d.lumps), d.size * (0.4 + Math.random() * 0.6), 2, 6);
    for (let n = Math.min(2, some(12 * k * d.much * dt)); n > 0; n--) this.p.put('dust', x, y + 0.3, z, v[0] * 0.25 + any(1.5), 0.9, v[2] * 0.25 + any(1.5), d.dust, 0.8, 0.9, 0.6, y);
  }

  /** The wind of a propeller close to the ground or the water. */
  private blow(dt: number, sim: Sim, spin: number[], poses: { p: V3; q: [number, number, number, number] }[]) {
    for (const f of this.fans) {
      const u = Math.abs(spin[f.node]), k = Math.min(1.3, (u * f.r) / 110); if (k < 0.12) continue; const b = poses[f.body], c = add(b.p, qrot(b.q, f.at)), ax = qrot(b.q, f.axis), upright = Math.abs(ax[1]), ahead = qrot(b.q, sim.forward()), back = Math.sign(ax[0] * ahead[0] + ax[2] * ahead[2]) || 1;
      const ox = c[0] - ax[0] * back * f.r * 0.8, oz = c[2] - ax[2] * back * f.r * 0.8, ground = floorAt(ox, oz), level = waterAt(ox, oz, ground), y = level ?? ground, high = c[1] - y, reach = f.r * (1.5 + 2.4 * upright) + 1; if (high > reach || high < -4) continue; const near = (high < 0 ? 1 : 1 - (high / reach) ** 2) * k * this.much;
      const place = () => { const a = Math.random() * 6.283, o = f.r * (0.5 + Math.random() * 0.7), out = 3 + 7 * k; return { x: ox + Math.cos(a) * o, z: oz + Math.sin(a) * o, vx: Math.cos(a) * out * (0.35 + upright) - ax[0] * back * 9 * k, vz: Math.sin(a) * out * (0.35 + upright) - ax[2] * back * 9 * k }; };
      if (level !== null) { for (let n = some(26 * near * dt); n > 0; n--) { const q = place(); this.p.put('mist', q.x, y + 0.3, q.z, q.vx, 1.2, q.vz, FOAM, 0.6, 0.6, 0.6, y); } for (let n = some((high < f.r ? 46 : 14) * near * dt); n > 0; n--) { const q = place(); this.p.put('drop', q.x, y + 0.1, q.z, q.vx, 1.5 + Math.random() * 4 * k, q.vz, DROP, 0.16, 1.5, 6); } if (Math.random() < 7 * near * dt) this.w.ring(ox, y, oz, f.r * 0.6, f.r * 2.4, 0.5); if (Math.random() < 9 * near * dt) { const q = place(); this.w.foam(q.x, y, q.z, 0.7, 1, 0.5, q.vx * 0.5, q.vz * 0.5); } continue; }
      const d = DIRT[groundSeen(ox, y, oz)] ?? DIRT.grass; for (let n = some((8 + 20 * d.much) * near * dt); n > 0; n--) { const q = place(); this.p.put('dust', q.x, y + 0.3, q.z, q.vx, 0.5, q.vz, d.dust, 0.8, 0.9 + Math.random() * 0.4, 0.4 + 0.2 * d.much, y); } if (d.leaf) for (let n = some(9 * near * dt); n > 0; n--) { const q = place(); this.p.put('leaf', q.x, y + 0.2, q.z, q.vx, 1 + Math.random() * 2, q.vz, d.leaf, 0.32, 1.6, 5); }
    }
  }

  /** Mud that sticks: it comes with what is thrown, runs off in water, and falls off little by little on firm ground. */
  private soil(dt: number, sim: Sim, muddy: number, washed: number, rolling: number, b: { p: V3; q: [number, number, number, number]; c: V3 }) {
    const { low, high, base, up, dry } = GRIME, to = (u: { value: number }, d: number, most = 1) => { u.value = clamp(u.value + d * dt, 0, Math.max(most, u.value)); };
    if (muddy) { to(low, muddy * (0.06 + 0.16 * smooth(0.5, 12, rolling)), 0.95); to(high, muddy * Math.min(0.09, this.thrown * 0.022), 0.62); dry.value = Math.max(0, dry.value - dt * 0.5); } else { to(low, -0.006 * smooth(1, 20, rolling) - 0.0015); to(high, -0.003); dry.value = Math.min(1, dry.value + dt / 40); }
    if (washed) { to(low, -0.4 * washed); to(high, -0.35 * clamp(sim.wade.wet * 2.5 + (sim.wade.wet > 0 ? 0.15 : 0), 0, 1)); } if (!low.value && !high.value) return;
    const m = this.m!; let y = 0; for (const p of m.parts) if (defOf(p).wheel) y = Math.min(y, p.pos[1] + 0.5 - defOf(p).wheel!.r); up.value.set(...qrot(b.q, [0, 1, 0])); base.value.set(...add(b.p, qrot(b.q, [0, y, 0])));
  }
}
