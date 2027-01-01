import assert from 'node:assert/strict';
import test from 'node:test';
import type { PartSpec } from '../src/build.ts';
import { Build, liftNeeded, spec, standing } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { face } from '../src/examples.ts';
import { Guest, invite } from '../src/guest.ts';
import { setWorld } from '../src/land.ts';
import type { V3 } from '../src/math.ts';
import { len, qrot, sub } from '../src/math.ts';
import type { KindName, Plan } from '../src/robotplan.ts';
import { KINDS, KIND_NAMES, LEVELS, LOOKS, firm, formOf, kindOf, partsOf, planOf } from '../src/robotplan.ts';
import type { Company } from '../src/robots.ts';
import { AT_ONCE, LOOSELY, MOST, Robots, SLEEPS, WAKES, companyFrom } from '../src/robots.ts';
import { PLATES, albumOf, savedFrom } from '../src/robotsaves.ts';
import { crewsNear, spotAt, tripOf } from '../src/robottrips.ts';
import { HALF, apart } from '../src/round.ts';
import type { Input } from '../src/sim.ts';
import { H, Sim, idle } from '../src/sim.ts';
import { Strain } from '../src/strain.ts';
import { frame, groundAt } from '../src/world.ts';
import { field, machine } from './robotplayer.ts';
import { RAPIER } from './util.ts';

const x = face('x'), y = face('y'), W = (1 << 16) | 0xffff, UP = 100;
const BOLD: Plan = planOf('scamp', 1);
const built = (list: PartSpec[]) => { const b = new Build(); for (const p of list) { const why = b.blocked(p); if (why) throw new Error(`${p.id} at ${p.pos}: ${why}`); b.place([p]); } return b; };
const place = (sim: Sim): V3 => { const c = sim.bodies[sim.m!.main].worldCom(); return [c.x, c.y, c.z]; }, pace = (sim: Sim) => { const v = sim.bodies[sim.m!.main].linvel(); return Math.hypot(v.x, v.z); };
const slab = (long = 0) => [0, 1, 2, 3, 4, 5, 6, 7].slice(0, long || 3).flatMap(i => [-1, 0, 1].map(k => spec('ballast', [i, 0, k], 0)));

// ---- what they are ---------------------------------------------------------------------------------------
/** One robot of this kind, alone on a flat floor high up, that does as it is told. */
function alone(kind: KindName, level = KINDS[kind].levels[0], look = 0) {
  const host = new Sim(RAPIER); host.world.createCollider(RAPIER.ColliderDesc.cuboid(1500, 1, 1500).setTranslation(0, UP - 1, 0).setCollisionGroups(W)); host.world.step(); const block = built([spec('ballast', [0, 0, 0], 0)]); host.spawn(compile(block.parts), [0, UP + 1, -400]);
  const parts = partsOf(planOf(kind, level, look)), g = new Guest(host); g.aim.every = true; g.spawn(compile(parts), [0, UP + standing(parts) + 0.03, 0]); const strain = new Strain(g, parts); strain.how = { ...LOOSELY, strength: LEVELS[level - 1].holds }; let broke = 0, input: Input = idle(); invite(host, [g], () => input);
  return { host, g, parts, get broke() { return broke; }, up: () => qrot(g.pose(g.m!.main).q, [0, 1, 0])[1], run: (sec: number, i: Partial<Input> = {}, each?: () => void) => { input = { ...idle(), ...i }; for (let k = 0; k < sec / H; k++) { if (strain.after()) broke++; each?.(); host.step(idle()); } } };
}
for (const kind of KIND_NAMES) test(`${KINDS[kind].name}: every look can be built, stands, drives, steers and holds together`, () => {
  const { flies, manner: { tall } } = kindOf({ kind }), outlines = new Set<string>();
  for (let look = 0; look < LOOKS; look++) {
    const form = formOf({ kind, look }); assert.deepEqual(compile(form.parts).notes, [], `look ${look}`); outlines.add(KINDS[kind].liveries[look].join()); const s = alone(kind, KINDS[kind].levels[0], look); s.run(1.5); assert.ok(s.up() > 0.97, 'stands');
    const way = () => { const f = qrot(s.g.pose(s.g.m!.main).q, [1, 0, 0]); return Math.atan2(-f[2], f[0]); };
    if (flies) { s.run(4, { a: 1 }); assert.ok(place(s.g)[1] > UP + 8, `flies: ${place(s.g)[1] - UP}`); s.run(3, { drive: 1 }); assert.ok(pace(s.g) > 8, `goes: ${pace(s.g)}`); const was = way(); s.run(2, { steer: 1 }); assert.ok(way() - was > 0.15, `turns: ${way() - was}`); s.run(6, { a: -1 }); assert.ok(s.up() > 0.9 && place(s.g)[1] < UP + 6, 'comes down'); }
    else { s.run(4, { drive: 1 }); assert.ok(pace(s.g) > 9, `drives: ${pace(s.g)}`); s.run(1.5, { drive: -0.3 }); const was = way(); const turns = { drive: tall ? 0.5 : 0.7, steer: tall ? 0.6 : 1 }; s.run(1.5, turns); /* whoever stands high takes bends with care, as it does by itself */ const d = way() - was, turned = Math.atan2(Math.sin(d), Math.cos(d)); s.run(1.5, turns); assert.ok(kindOf({ kind }).skids || turned > 0.12, `steers: ${turned}`); if (!tall) { s.run(3, { brake: true }); assert.ok(pace(s.g) < 1.5, `stops: ${pace(s.g)}`); } else s.run(3); /* what stands high leans in a turn, and must come back */ assert.ok(s.up() > 0.9, `still upright: ${s.up()}`); }
    assert.equal(s.broke, 0); s.host.free();
  } assert.equal(outlines.size, LOOKS, 'each in its own colours');
});
for (const kind of KIND_NAMES.filter(k => kindOf({ kind: k }).gun && !kindOf({ kind: k }).flies)) test(`${KINDS[kind].name} hits what it aims at, at every level`, () => {
  const [lo, hi] = KINDS[kind].levels; for (const level of lo === hi ? [lo] : [lo, hi]) {
    const s = alone(kind, level), to: V3 = [55, UP + 2, 20]; s.run(1.5);
    s.g.aim.at(to); s.run(0.5, { brake: true }); const o = s.g.aim.mounts[0]; if (/sideways/.test(o.trouble ?? '')) { const m = s.g.aim.muzzle(o); s.g.aim.at(m.at.map((v, i) => (to[i] = v + m.dir[i] * 45)) as V3); } let t = 0; while (t++ < 30 && (o.off > 0.05 || t < 3)) s.run(0.5, { brake: true }); assert.ok(o.off < 0.12, `after ${t / 2} s: ${o.off.toFixed(3)} ${o.trouble}`);
    s.g.guns.fire(o.gun.breech.channel); let near = Infinity; s.run(1.6, { brake: true }, () => { for (const p of [...s.g.guns.rounds.map(r => r.p), ...s.g.guns.shells.map(q => { const t = q.body.translation(); return [t.x, t.y, t.z] as V3; })]) near = Math.min(near, len(sub(p, to))); }); assert.ok(near < 2.6, `level ${level}: ${near} studs off`); assert.equal(s.broke, 0); s.host.free(); }
});

// ---- what was kept ---------------------------------------------------------------------------------------
test('choices and counts from older versions load, whatever state they are in', () => {
  for (const [kept, c] of [[null, 'off'], [undefined, 'off'], ['much', 'off'], [true, 'off'], ['peaceful', 'peaceful'], ['on', 'on']] as const) assert.equal(companyFrom(kept), c); const from = (o: Record<string, unknown>) => savedFrom((k, normal) => (k in o ? o[k] : normal));
  assert.deepEqual(from({}), { company: 'off', count: 0, kinds: {}, flags: 0, plates: [] });
  const old = from({ robots: 'on', robotsbeaten: 12, robotkinds: { scamp: 3, hornet: 4, pepperpot: 2, pip: 1 }, robothomes: ['1:2,3', '1:4,5'] }), album = albumOf(old); assert.equal(old.company, 'on'); assert.equal(old.count, 12); assert.equal(old.flags, 2);
  assert.ok(album.some(a => a.t === 'Scamp: 3' && a.done)); assert.ok(album.some(a => a.t === 'Older kinds, no longer about: 6')); assert.ok(album.some(a => /^White flags.*2$/.test(a.t))); assert.ok(album.some(a => a.t === 'The Duke' && !a.done)); assert.equal(album.length, KIND_NAMES.length + 2);
  const odd = from({ robots: 7, robotsbeaten: 'many', robotkinds: [1, 2], robothomes: 'none', robotplates: [null, 4, { k: 'duke', n: 'Biscuit', l: 5 }, { k: 'duke' }] }); assert.deepEqual(odd, { company: 'off', count: 0, kinds: {}, flags: 0, plates: [{ k: 'duke', n: 'Biscuit', l: 5 }] });
  assert.equal(from({ robotplates: Array.from({ length: PLATES + 50 }, () => ({ k: 'pip', n: 'Boots', l: 1 })) }).plates.length, PLATES); assert.ok(albumOf(from({ robotkinds: { duke: 2 }, robotplates: [{ k: 'duke', n: 'Biscuit', l: 5 }] })).some(a => a.t === 'The Duke: 2 (Biscuit)'));
});

// ---- off, asleep and awake -------------------------------------------------------------------------------
test('robots that are off cost nothing, and those far away do not move a machine by a hair', () => {
  setWorld(1); const drive = (robots: Company | null) => { const b = machine('First Buggy'), sim = new Sim(RAPIER); sim.spawn(compile(b.parts), [0, liftNeeded(b.parts) + 0.02, 0]); const all = robots ? new Robots(sim, robots) : null; if (robots === 'off') { all!.end(); assert.equal(all!.list.length, 0); } for (let i = 0; i < 6 / H; i++) { if (robots !== 'off') all?.tick(); sim.step({ ...idle(), drive: 1, steer: i > 300 ? 0.4 : 0 }); } assert.equal(sim.guests.length, 0); if (robots !== 'on') assert.equal(sim.ahead.length, 0); const at = sim.pose(sim.m!.main); sim.free(); return at; };
  const bare = drive(null); assert.deepEqual(drive('off'), bare); assert.deepEqual(drive('on'), bare);
});
/** The player far out, beside the round of some crew, with everybody who travels there. */
function travellers(company: Company = 'peaceful', at = (c: { x: number; z: number }) => [c.x, c.z], far = 90, world = 1, near: [number, number] = [-1200, -900]) {
  setWorld(world); const b = machine('popgun-buggy'), sim = new Sim(RAPIER); sim.spawn(compile(b.parts), [0, 4, 0]); const c = crewsNear(...near, 1500).find(c => tripOf(c) && !kindOf(c.plans[0]).flies)!, [X, Z] = at(c), put = (x: number, z: number) => sim.respawn([x - frame.x, groundAt(x - frame.x, z - frame.z) + standing(b.parts) + 1, z - frame.z]), from = spotAt(tripOf(c)!, c.from * tripOf(c)!.time), away = apart(from.x, from.z, X, Z) < 300 ? 400 : 20; put(X + away, Z); /* nobody appears before the eyes of the player */ const all = new Robots(sim, company); all.find(60000); all.tick(); all.finds = false;
  const lead = all.list.find(r => r.party?.crew === c)!; put(lead.x + far, lead.z); return { sim, all, c, lead, put, b };
}
test('far away one is only a place on its round, near by it is a machine, and it goes on from where it was', () => {
  const s = travellers(), { all, sim, lead } = s, bodies = () => sim.world.bodies.len(), bare = (() => { for (let i = 0; i < 120; i++) sim.step({ ...idle(), brake: true }); return bodies(); })(); let was = [lead.x, lead.z], jump = 0, woke = false; assert.equal(lead.state, 'away'); assert.equal(lead.sim.bodies.length, 0);
  for (let i = 0; i < 8 / H; i++) { all.tick(); sim.step({ ...idle(), brake: true }); if (i > 60 && (lead.x !== was[0] || lead.z !== was[1])) jump = Math.max(jump, apart(lead.x, lead.z, was[0], was[1])); was = [lead.x, lead.z]; woke ||= lead.awake; } assert.ok(woke, 'it woke up'); assert.ok(jump < 5, `it jumped by ${jump}`); assert.ok(bodies() > bare); assert.equal(sim.guests.length, all.about.length); const theirs = all.about.flatMap(r => [...r.sim.bodies]); assert.ok(theirs.length);
  s.put(lead.x + SLEEPS + 120, lead.z); for (let i = 0; i < 60; i++) { all.tick(); sim.step(idle()); } assert.equal(lead.state, 'away'); assert.ok(lead.far > WAKES); all.end(); assert.equal(sim.guests.length, 0); assert.equal(sim.breaks.not, null); assert.ok(theirs.every(b => !b.isValid()), 'nothing of them is left'); sim.step(idle()); sim.free();
});
test('nobody is set down afresh before the eyes of the player, however stuck it is', () => {
  const s = field(['scamp'], { company: 'peaceful', gap: 45 }); assert.ok(s.up()); s.run(1, { brake: true }); const g = s.r.sim; for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2, [cx, , cz] = s.r.at; s.sim.world.createCollider(RAPIER.ColliderDesc.cuboid(k % 2 ? 9 : 1, 8, k % 2 ? 1 : 9).setTranslation(cx + Math.cos(a) * 9, s.r.at[1], cz + Math.sin(a) * 9).setCollisionGroups(W)); }
  s.r.wits.lost = 30; let was = place(g), jump = 0; s.run(25, { brake: true }, () => { s.r.wits.lost += H; const p = place(g); jump = Math.max(jump, len(sub(p, was))); was = p; }); assert.ok(jump < 1, `it jumped by ${jump}`); assert.ok(s.r.awake); assert.ok(!s.news.some(n => n.kind === 'up')); assert.equal(s.all.beaten, 0); s.sim.free();
});
test('only so many go for the player at once, and never more than six are awake, the nearest', () => {
  const s = field(['haulier', 'doorstop', 'oldiron', 'scamp', 'wasp', 'bruiser', 'stilts', 'fizz', 'longshot'], { gap: 60 }); let most = 0, at = 0, long = 0; s.run(35, { brake: true }, () => { most = Math.max(most, s.all.about.length); const n = s.all.about.filter(r => r.wits.fierce && r.wits.hunts && r.orders.waits === null).length; at = Math.max(at, n); long = n > AT_ONCE ? long + 1 : 0; assert.ok(long < 30, `${n} of them go for the player`); assert.equal(s.sim.guests.length, s.all.about.length); }); assert.equal(most, MOST); assert.ok(at >= 1); s.sim.free();
});
test('where places are counted from another point all at once, and where the world comes round, it drives on as if nothing happened', () => {
  for (const line of [8192, HALF]) {
    const b = machine('popgun-buggy'), sim = new Sim(RAPIER); sim.spawn(compile(b.parts), [0, 4, 0]); const X = line - 60; let Z = 400, w = 2; const good = () => firm(X, Z) && firm(X + 70, Z) && firm(X + 140, Z) && firm(X + 35, Z); for (; w < 30; w++) { setWorld(w); Z = 400; for (let k = 0; k < 80 && !good(); k++) Z = (k % 2 ? 1 : -1) * k * 20 + 400; if (good()) break; } sim.respawn([X + 30 - frame.x, groundAt(X + 30 - frame.x, Z - frame.z) + 4, Z - frame.z]); const all = new Robots(sim, 'peaceful'); all.finds = false; const r = all.add({ x: X, z: Z }, BOLD); let changes = 0; sim.onRecentre = () => { changes++; };
    const run = (sec: number, each?: () => void) => { for (let i = 0; i < sec / H; i++) { all.tick(); sim.step({ ...idle(), brake: true }); each?.(); } }; run(4); assert.equal(r.state, 'about', `at ${line}`); changes = 0; let was = [r.at[0] + frame.x, r.at[2] + frame.z], jump = 0;
    const t0 = place(sim), up = groundAt(t0[0] + 90, t0[2]) - groundAt(t0[0], t0[2]) + 2; for (const q of sim.bodies) { const t = q.translation(); q.setTranslation({ x: t.x + 90, y: t.y + up, z: t.z }, true); } run(5, () => { const now = [r.at[0] + frame.x, r.at[2] + frame.z]; jump = Math.max(jump, apart(now[0], now[1], was[0], was[1])); was = now; }); if (line === 8192) assert.ok(changes, 'counted from elsewhere'); assert.ok(jump < 0.7, `it jumped by ${jump} at ${line}`); assert.equal(r.state, 'about'); assert.ok(r.far < 220, `${r.far} at ${line}, ${r.x}, ${r.z}, ${place(sim)}, ${frame.x}`); assert.ok(Math.abs(r.at[1] - groundAt(r.at[0], r.at[2])) < 5); sim.free(); }
});
for (const [name, world, near] of [['', 1, [-1200, -900]], [' over the line where the world comes round', 2, [HALF - 200, 3000]]] as const) test(`a crew travels its round${name} without getting stuck for long`, () => {
  setWorld(world); const crews = crewsNear(near[0], near[1], name ? 4000 : 1600).filter(c => { const t = tripOf(c); return t && c.errand !== 'wander' && !kindOf(c.plans[0]).flies && (!name || [...t.x].some(v => v > HALF) && [...t.x].some(v => v < HALF)); }).slice(0, 2); assert.ok(crews.length > 0, 'there is one'); let held = 0, all = 0, went = 0, due = 0;
  for (const c of crews) { const s = travellers('peaceful', () => [c.x, c.z], 90, world, [c.x, c.z]), robots = s.all.parties.get(c.id)!.robots, from = new Map(robots.map(r => [r, { x: r.x, z: r.z, t: 0 }])); const [lead] = robots, t = c.trip!; if (name) { let k = 0; while (!(t.x[k] < HALF && t.x[k] > HALF - 90)) k++; s.all.parties.get(c.id)!.late = c.from * t.time + s.all.clock - t.t[k]; for (const r of robots) r.travel(s.all.clock, 0); }
    let px = lead.x, pz = lead.z; for (let i = 0; i < 40 / H; i++) { if (i % 360 === 0) s.put(lead.x - Math.sin(lead.yaw) * 80, lead.z - Math.cos(lead.yaw) * 80); s.all.tick(); s.sim.step({ ...idle(), brake: true }); if (i % 30) continue; went += apart(px, pz, lead.x, lead.z); px = lead.x; pz = lead.z; due += c.pace / 4; for (const r of robots) { if (!r.awake) continue; const f = from.get(r)!, rests = r.kind.flies || r.wits.input.brake && !r.wits.input.drive; all++; if (rests || apart(r.x, r.z, f.x, f.z) > 4) { f.x = r.x; f.z = r.z; f.t = 0; } else if ((f.t += 0.25) > 3) held++; } } s.sim.free(); }
  assert.ok(all > 150, `${all} looks at somebody awake`); assert.ok(held < all * 0.15, `held for ${((held / all) * 100).toFixed(0)}% of the time: ${crews.map(c => `${c.id} ${c.plans[0].kind}`)}`); assert.ok(went > due * 0.25, `${went.toFixed(0)} studs of ${due.toFixed(0)}`); setWorld(1);
});

test('one that lies on its side while somebody looks at it hops back onto its wheels, and one that is caught hops out', () => {
  for (const kind of ['scamp', 'oldiron', 'bruiser'] as const) {
    const s = field([kind], { gap: 45, company: 'peaceful' }), { r } = s; assert.ok(s.up(), kind); const up = () => qrot(r.sim.pose(r.sim.m!.main).q, [0, 1, 0])[1]; s.run(1, { brake: true }); const c = r.sim.bodies[r.sim.m!.main].worldCom(), k = Math.SQRT1_2;
    for (const b of r.sim.bodies) { const t = b.translation(), q = b.rotation(), [x, y, z] = [t.x - c.x, t.y - c.y, t.z - c.z]; b.setTranslation({ x: t.x, y: c.y + 2 - z, z: c.z + y }, true); b.setRotation({ x: k * q.w + k * q.x, y: k * q.y - k * q.z, z: k * q.z + k * q.y, w: k * q.w - k * q.x }, true); b.setLinvel({ x: 0, y: 0, z: 0 }, true); b.setAngvel({ x: 0, y: 0, z: 0 }, true); }
    s.run(0.3, { brake: true }); assert.ok(Math.abs(up()) < 0.6, `${kind} lies: ${up()}`); let t = -1, high = 0; s.run(14, { brake: true }, now => { high = Math.max(high, r.at[1] - groundAt(r.at[0], r.at[2])); if (up() > 0.9) t = now; return up() > 0.9 && now > 1 && s.r.sim.wheels.filter(w => w.grounded).length > 1; }); assert.ok(t > 0, `${kind} got up`); assert.ok(high < 9, `${kind} hopped ${high}`); s.sim.free(); }
});

// ---- ordinary physics ------------------------------------------------------------------------------------
/** The player's machine at one end of a flat floor high above the meadow, and a robot `gap` studs in front of it that does as it is told. */
function arena(b: Build, gap: number, does: Partial<Input> = {}, turned = 0) {
  const sim = new Sim(RAPIER); sim.world.createCollider(RAPIER.ColliderDesc.cuboid(800, 1, 800).setTranslation(0, UP - 1, 0).setCollisionGroups(W)); sim.world.step(); sim.spawn(compile(b.parts), [0, UP + liftNeeded(b.parts) + 0.02, 0]);
  const parts = partsOf(BOLD), bot = new Guest(sim); bot.spawn(compile(parts), [gap, UP + standing(parts) + 0.03, 0], turned); const strain = new Strain(bot, parts); strain.how = LOOSELY; let lost = 0; invite(sim, [bot], () => ({ ...idle(), ...does }));
  const run = (sec: number, input: Partial<Input> = {}, each?: () => void) => { for (let i = 0; i < sec / H; i++) { if (strain.after()) lost++; each?.(); sim.step({ ...idle(), ...input }); } }; return { sim, bot, run, get lost() { return lost; } };
}
test('two machines push each other as hard as each is heavy, in one step of the world', () => {
  const s = arena(machine('popgun-buggy'), 22); s.run(1); for (const b of s.sim.bodies) b.setLinvel({ x: 18, y: 0, z: 0 }, true); const push = () => [s.sim, s.bot].reduce((t, q) => t + q.bodies.reduce((u, b) => u + b.mass() * b.linvel().x, 0), 0), was = push(); let met = -1, after = 0, k = 0;
  s.run(1.4, {}, () => { k++; if (met < 0 && pace(s.bot) > 1) met = k; if (met > 0 && k === met + 4) after = push(); }); assert.ok(met > 0, 'they met'); assert.ok(place(s.bot)[0] > 23, `${place(s.bot)}`); assert.ok(Math.abs(after - was) < was * 0.35, `${was} ${after}`); s.sim.free();
});
const cannon = (tune: number) => built([...slab(), spec('breech', [0, 1, 0], x, { tune }), spec('barrel', [2, 1, 0], x, { n: 5 })]);
test('a shell and its blast go to the part they hit', () => {
  for (const tune of [6, 7]) { const s = arena(cannon(tune), 24, {}, Math.PI / 2); s.run(1); let hits = 0; s.sim.guns.fire('fire'); s.run(2.5, {}, () => { hits += s.bot.guns.blows.length; }); assert.ok(tune === 6 || hits > 0, 'blast'); assert.ok(pace(s.bot) > 0.3 || len(sub(place(s.bot), [24, UP, 0])) > 2, `${tune}: ${place(s.bot)}`); s.sim.free(); }
});
test('a warhead that goes off beside it, and the flame of a big rocket motor, push it away', () => {
  const s = arena(built([spec('ballast', [0, 0, 0], 0), spec('warhead', [0, 1, 0], y, { channel: 'v' })]), 4.6, {}, Math.PI / 2); s.run(1); s.sim.rockets.press('v'); let most = 0; s.run(1, {}, () => { most = Math.max(most, Math.hypot(...Object.values(s.bot.bodies[0].linvel()))); }); assert.equal(s.sim.rockets.gone.size, 1); assert.ok(most > 0.5, `${most}`); s.sim.free();
  const f = arena(built([...slab(8), spec('booster', [0, 2, 0], x, { n: 6, channel: 'x', high: 3, wide: 3 })]), -10); f.run(1); const [from] = place(f.bot); assert.equal(f.sim.rockets.press('x'), 1); f.run(1.5); assert.ok(from - place(f.bot)[0] > 1, `${from - place(f.bot)[0]}`); f.sim.free();
});
test('a winch hooks onto it and pulls it in, also after something came off, and lets go when it leaves the world', () => {
  const s = arena(built([...slab(), spec('winch', [3, 0, 0], x)]), 24); s.run(1); const did = s.sim.works.toggle(null); assert.ok(Array.isArray(did), String(did)); assert.equal(did[0].end.what, 'robot'); const far = () => len(sub(place(s.bot), place(s.sim))), was = far(); s.run(2, { a: 1 }); const mid = far(); assert.ok(mid < was - 1.2, `${was} ${mid}`);
  s.bot.reform(compile(s.bot.m!.parts, s.bot.cuts)); assert.ok(s.sim.works.lines[0].end?.body?.isValid()); s.run(2, { a: 1 }); assert.ok(far() < mid - 0.8, `${mid} ${far()}`); invite(s.sim, [], idle); s.bot.leave(); for (let i = 0; i < 60; i++) s.sim.step(idle()); assert.equal(s.sim.works.lines[0].end, null); s.sim.free();
});
