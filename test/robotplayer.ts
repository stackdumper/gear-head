import { readFileSync } from 'node:fs';
import type { PartSpec } from '../src/build.ts';
import { Build, mirrored, spec, standing } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import { setWorld } from '../src/land.ts';
import type { V3 } from '../src/math.ts';
import { clamp, qrot } from '../src/math.ts';
import type { KindName } from '../src/robotplan.ts';
import { KINDS, kindOf, planOf, softSides } from '../src/robotplan.ts';
import type { Company, Robot, RobotNews } from '../src/robots.ts';
import { Robots } from '../src/robots.ts';
import type { Input } from '../src/sim.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { Strain } from '../src/strain.ts';
import { toughen } from '../src/toughness.ts';
import { frame, groundAt } from '../src/world.ts';
import { RAPIER } from './util.ts';
import { openGround } from './where.ts';

/** A plain car of about a hundred with a wide flat nose, the sort of thing somebody builds to run into others. */
export function rammer(): Build {
  const b = new Build(), at = (id: string, x: number, y: number, z: number, d = 'x', o: Partial<PartSpec> = {}) => spec(id, [x, y, z], face(d), o), both = (...l: PartSpec[]) => l.flatMap(p => [p, mirrored(p)]);
  for (const p of [at('block', -2, 1, -1, 'x', { n: 9, high: 2, wide: 3 }), at('block', 7, 1, -3, 'x', { n: 1, high: 3, wide: 7 }), at('block', -7, 1, -1, 'x', { n: 2, high: 2, wide: 3 }), at('block', -7, 3, -1, 'x', { n: 9, high: 1, wide: 3 }), at('twinmotor', -4, 1, -1, 'z'), ...both(at('axle', -4, 1, 2, 'z', { n: 2 }), at('wheelL', -4, 1, 3, 'z')), ...[-7, -5, -3, -1].map(x => at('battery', x, 4, 0)), ...both(at('battery', -7, 4, 1), at('battery', -5, 4, 1), at('ballast', 1, 4, 1), at('ballast', 3, 3, 1), at('steer', 4, 1, 2, 'z'), at('wheelL', 4, 1, 3, 'z')), at('seat', 1, 4, 0)]) { const why = b.blocked(p); if (why) throw new Error(`${why} ${p.id} ${p.pos}`); b.place([p]); } return b;
}
export const machine = (name: string): Build => { if (name === 'rammer') return rammer(); const b = new Build(), e = EXAMPLES.find(e => e.name === name); b.load(e ? e.json() : readFileSync(new URL(`./machines/${name}.json`, import.meta.url), 'utf8')); return b; };

/** Open, dry and nearly level ground in world 1, where fights are tried out. */
setWorld(1); const [openX, openZ] = openGround(150, undefined, 3); export const OPEN = { x: openX, z: openZ }, FLOOR = 300;
/** A machine on open ground, and robots of these kinds `gap` studs away, whose mind is their own. */
export function field(kinds: KindName[], { gap = 70, company = 'on' as Company, mach = 'popgun-buggy', level = 0, seed = 1, at = OPEN, world = 1 } = {}) {
  setWorld(world); const b = machine(mach), sim = new Sim(RAPIER); sim.spawn(compile(b.parts), [0, 4, 0]); sim.respawn([at.x - frame.x, groundAt(at.x - frame.x, at.z - frame.z) + standing(b.parts) + 0.3, at.z - frame.z], 0);
  const strain = new Strain(sim, b.parts); toughen(strain, 'sturdy'); const all = new Robots(sim, company); all.finds = false; all.list = []; const news: RobotNews[] = [];
  const list = kinds.map((k, i) => { const a = (seed * 1.3 + i * 0.35) * (i % 2 ? -1 : 1), d = gap + 8 * i, [lo, hi] = KINDS[k].levels, r = all.add({ x: at.x + Math.cos(a) * d, z: at.z + Math.sin(a) * d }, planOf(k, clamp(level || lo, lo, hi), seed + i)); r.yaw = -a + 2; return r; });
  const me = (): V3 => { const c = sim.bodies[sim.m!.main].worldCom(); return [c.x, c.y, c.z]; }, pace = () => { const v = sim.bodies[sim.m!.main].linvel(); return Math.hypot(v.x, v.z); };
  /** Goes on for so many seconds, or until `each` says that it is enough. */
  const run = (sec: number, input: Partial<Input> | (() => Partial<Input>) = {}, each?: (t: number) => boolean | void) => { for (let i = 0; i < sec / H; i++) { all.tick(); news.push(...all.news.splice(0)); if (each?.(i * H)) return true; sim.step({ ...idle(), ...(typeof input === 'function' ? input() : input) }); strain.after(); } return false; };
  return { b, sim, strain, all, list, r: list[0], news, run, me, pace, up: () => run(12, { brake: true }, () => list.every(r => r.awake)) };
}
type Field = ReturnType<typeof field>;

/**
 * Somebody at the keys with one idea in mind. `ram`: straight at it, wherever it looks. `behind`: round it first, and then into its side or back.
 * `soft`: what the tip says: round to where it glows, and only then into it. `flank`: the same, and shooting on the way.
 * `shoot`: stands still to shoot, and makes room when somebody comes. `circle`: round and round it, as fast as it goes, and shoots at it meanwhile. `strafe`: at it, shooting, past it, and round again, for guns that only look ahead.
 */
export type Idea = 'soft' | 'flank' | 'ram' | 'behind' | 'shoot' | 'circle' | 'strafe';
export function player(s: Field, idea: Idea): () => Partial<Input> {
  let past = false, stuck = 0, back = 0, side = 1, down = 0; const { sim } = s;
  return () => {
    const m = sim.m!, p = s.me(), q = sim.pose(m.main).q, f = qrot(q, sim.forward()), yaw = Math.atan2(-f[2], f[0]), fast = s.pace(), foe = s.list.filter(r => r.awake).sort((a, b) => a.far - b.far)[0]; if (!foe) return { brake: true };
    // On its side it is set upright, as with Backspace.
    down = qrot(q, [0, 1, 0])[1] < 0.3 && fast < 2.5 ? down + H : 0; if (down > 2.5) { down = 0; sim.respawn([p[0], groundAt(p[0], p[2]) + standing(s.b.parts) + 0.4, p[2]], yaw); return {}; }
    const a = foe.at, dx = a[0] - p[0], dz = a[2] - p[2], far = Math.hypot(dx, dz), c = Math.cos(foe.yaw), n = -Math.sin(foe.yaw), /** how far I am in front of it, and to its side */ ahead = -(dx * c + dz * n), aside = dx * n - dz * c; let to = [a[0], a[2]], drive = 1, shoots = !['ram', 'behind', 'soft'].includes(idea);
    if (idea === 'ram') { const t = Math.min(1, far / 40); to = [a[0] + foe.vx * t, a[2] + foe.vz * t]; }
    if (idea === 'behind') { const t = Math.min(0.9, far / 45); if (ahead > far * 0.3 && foe.wits.mood !== 'winded') { const s = Math.sign(aside) || 1, out = 24; to = [a[0] + foe.vx * 0.6 - c * 6 - n * out * -s, a[2] + foe.vz * 0.6 - n * 6 - c * out * s]; } else to = [a[0] + foe.vx * t, a[2] + foe.vz * t]; }
    if (idea === 'soft' || idea === 'flank') {
      const sides = softSides(kindOf(foe.plan)), nose = ahead / (far || 1), back = sides.includes('back') && !sides.includes('side'), there = !sides.length || foe.wits.mood === 'winded' && nose < 0.5 || (back ? nose < -0.58 : nose < 0.62 && nose > -0.5), s = Math.sign(aside) || 1, out = 26, t = Math.min(0.9, far / 45); const spot = (f: number, l: number) => [a[0] + foe.vx * 0.7 + c * f + n * l * s, a[2] + foe.vz * 0.7 + n * f - c * l * s];
      if (there) to = [a[0] + foe.vx * t, a[2] + foe.vz * t]; else to = back ? (nose > 0 || Math.abs(aside) < 12 ? spot(nose > 0.4 ? 0 : -14, out) : spot(-26, 6)) : spot(0, out); shoots = idea === 'flank';
    }
    if (idea === 'circle') { const r = 26, k = clamp((far - r) / 20, -1, 1), w = Math.atan2(-dz, dx) + side * (1.5 - k * 1.1); to = [p[0] + Math.cos(w) * 30, p[2] - Math.sin(w) * 30]; }
    if (idea === 'strafe') { if (far > 70) past = false; else if (far < 22) past = true; const t = Math.min(0.6, far / 60), w = Math.atan2(-dz, dx) + Math.PI + side * 0.6; to = past ? [p[0] + Math.cos(w) * 30, p[2] - Math.sin(w) * 30] : [a[0] + foe.vx * t, a[2] + foe.vz * t]; shoots = !past; }
    if (idea === 'shoot') drive = far > 90 ? 0.7 : far < 28 ? -1 : 0;
    const want = Math.atan2(p[2] - to[1], to[0] - p[0]), off = Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw)); stuck = drive && fast < 1 ? stuck + H : 0; if (stuck > 1.2) { back = 1.2; stuck = 0; side = -side; } back -= H;
    if (shoots && sim.aim.mounts.length) { const v = foe.sim.bodies[foe.sim.m!.main].linvel(); sim.aim.every = true; sim.aim.at([a[0], a[1] + 0.3, a[2]], [v.x, v.y, v.z]); if (far < 120) sim.guns.fire('fire'); }
    return { steer: clamp(off * 1.6, -1, 1) * Math.min(1, 15 / Math.max(fast, 1)) * (back > 0 || drive < 0 ? -1 : 1), drive: back > 0 ? -1 : Math.abs(off) > 1 && fast > 16 && drive > 0 ? 0.2 : drive, brake: !drive && back <= 0 };
  };
}
/** One fight to the end, or for so many seconds. */
export function bout(kind: KindName, mach: string, idea: Idea, { level = 0, seed = 1, sec = 120 } = {}) {
  const s = field([kind], { mach, level, seed }), keys = player(s, idea), from = s.b.parts.filter(p => p.id.startsWith('wheel')).length; let won = 0, hits = 0, was = 1, t0 = 0; const marks: string[] = [];
  s.run(sec, keys, t => { if (!t0 && s.r.awake) t0 = t; if (s.r.left < was - 0.03) { hits++; marks.push(`${(t - t0).toFixed(0)}s ${s.r.left.toFixed(2)}`); } was = Math.min(was, s.r.left); if (s.r.state === 'beaten') { won = t - t0; return true; } });
  const whole = s.sim.whole(), wheels = s.sim.wheels.filter(w => whole[w.body]).length, out = { won, left: s.r.left, hits, marks, wheels: `${wheels}/${from}`, why: s.news.find(n => n.kind === 'beaten')?.why, touched: s.r.touched, robot: s.r as Robot, news: s.news.map(n => n.kind) }; s.sim.free(); return out;
}
/** One good ram at full speed into its nose, its side or its back, while it minds its own business. What is left of it, and did it go on? */
export function ramOnce(kind: KindName, where: 'nose' | 'side' | 'back', level: number, speed = 30) {
  const s = field([kind], { mach: 'rammer', level, company: 'peaceful', gap: 60 }), { r, sim } = s; r.yaw = { nose: Math.PI, side: Math.PI / 2, back: 0 }[where]; r.x = OPEN.x + 60; r.z = OPEN.z; r.y = groundAt(r.x - frame.x, r.z - frame.z); if (!s.up()) throw new Error('it did not wake up'); s.run(0.3, { brake: true });
  // Both of them go up onto a level floor, so that the bumps of the land there have no say in it.
  const up = FLOOR - groundAt(r.at[0], r.at[2]); sim.world.createCollider(RAPIER.ColliderDesc.cuboid(400, 1, 400).setTranslation(r.at[0], FLOOR - 1, r.at[2]).setCollisionGroups((1 << 16) | 0xffff)); for (const b of r.sim.bodies) { const t = b.translation(); b.setTranslation({ x: t.x, y: t.y + up + 0.1, z: t.z }, true); } s.run(0.7, { brake: true });
  const a = r.at, t0 = s.me(), y = FLOOR + t0[1] - groundAt(t0[0], t0[2]);
  for (const b of sim.bodies) { const t = b.translation(); b.setTranslation({ x: t.x - t0[0] + a[0] - 22, y: t.y - t0[1] + y + 0.3, z: t.z - t0[2] + a[2] }, true); b.setLinvel({ x: speed, y: 0, z: 0 }, true); } const spin = sim.angle.map(() => 0); for (const w of sim.wheels) spin[w.node] = speed / w.r; sim.drive!.adopt(spin);
  s.run(5); const out = { left: r.left, state: r.state, why: s.news.find(n => n.kind === 'beaten')?.why, wheels: r.sim.m ? r.sim.wheels.length : 0 }; sim.free(); return out;
}
/** So many seconds of fire at its nose, its side or its back, from forty studs off, while it minds its own business. What is left of it. */
export function shootOnce(kind: KindName, where: 'nose' | 'side' | 'back', level: number, { mach = 'Bullseye', sec = 14 } = {}) {
  const s = field([kind], { mach, level, company: 'peaceful', gap: 42 }), { r, sim } = s; r.yaw = { nose: Math.PI, side: Math.PI / 2, back: 0 }[where]; r.x = OPEN.x + 42; r.z = OPEN.z; r.y = groundAt(r.x - frame.x, r.z - frame.z); if (!s.up()) throw new Error('it did not wake up'); sim.aim.every = true; let keep = r.left;
  s.run(sec, () => { if (r.state !== 'about') return { brake: true }; r.wits.forget(9); const a = r.at; sim.aim.at([a[0], a[1] + 0.3, a[2]], [0, 0, 0]); sim.guns.fire('fire'); for (const b of r.sim.bodies) { b.setLinvel({ x: 0, y: Math.min(0, b.linvel().y), z: 0 }, true); } return { brake: true }; }, () => { keep = r.left; return r.state !== 'about'; }); sim.free(); return { left: keep };
}
