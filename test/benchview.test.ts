import test from 'node:test';
import assert from 'node:assert/strict';
import type { View } from '../src/benchview.ts';
import { readFileSync } from 'node:fs';
import { HIGH, LOW, NEAR, Outside, SIDE, boxes, clearer, drag, lookAt, onward, pan, tilt, wayOut, zoom } from '../src/benchview.ts';
import { BOUNDS, Build, cells, liftNeeded, spec } from '../src/build.ts';
import { EXAMPLES, face } from '../src/examples.ts';
import type { V3 } from '../src/math.ts';
import { pick, propose } from '../src/placement.ts';
import { PART_LIST } from '../src/parts.ts';
import { proposeSpan, spanStud } from '../src/link.ts';

const view = (o: Partial<View> = {}): View => ({ yaw: 0.72, pitch: 0.42, dist: 40, target: { x: 0, y: 5, z: 0 }, ...o }), mill = () => { const b = new Build(); b.load(EXAMPLES.find(e => e.name === 'Tall Mill')!.json()); return b; };
/** Where a point of the machine is in the picture, in studs at the middle of it. */
const seen = (v: View, p: V3) => { const c = Math.cos(v.yaw), s = Math.sin(v.yaw), q = Math.sin(v.pitch), r = Math.cos(v.pitch), d = [p[0] - v.target.x, p[1] - v.target.y, p[2] - v.target.z], deep = v.dist - (d[0] * c * r + d[1] * q + d[2] * s * r); return [((d[0] * s - d[2] * c) * v.dist) / deep, ((-d[0] * c * q + d[1] * r - d[2] * s * q) * v.dist) / deep]; };

test('the view goes from below the deck to above the tallest thing that can be built, and no further', () => {
  const v = view(); for (let i = 0; i < 250; i++) pan(v, 0, 1, 0); assert.equal(v.target.y, HIGH); for (let i = 0; i < 250; i++) pan(v, 0, -1, 0); assert.equal(v.target.y, LOW); assert.ok(LOW < 0);
  const b = new Build(); b.place([spec('beam', [0, 0, 0], face('y'), { n: 14 })]); b.place([spec('wheelL', [2, 0, 0], face('z'))]); assert.ok(HIGH > BOUNDS.y + 1 + liftNeeded(b.parts), 'even on big wheels');
  for (let i = 0; i < 100; i++) pan(v, 1, 0, 1); assert.ok(Math.abs(v.target.x) <= SIDE && Math.abs(v.target.z) <= SIDE);
});
test('the picture goes exactly the way the hand goes, whichever way the camera looks', () => {
  for (const yaw of [0, 0.72, 2, -2.5]) for (const pitch of [-1.5, -0.8, -0.1, 0, 0.42, 1.5]) { const v = view({ yaw, pitch }), p: V3 = [v.target.x, v.target.y, v.target.z]; drag(v, 30, 20, 0.05); const [x, y] = seen(v, p); assert.ok(Math.abs(x - 1.5) < 1e-6 && Math.abs(y + 1) < 1e-6, `${yaw} ${pitch}: ${x} ${y}`); }
});
test('coming closer keeps what is under the cursor under it, and going back leaves the height alone', () => {
  const v = view(), p: V3 = [2, 13, 1], angle = () => seen(v, p).map(q => q / v.dist), was = angle(); for (let i = 0; i < 12; i++) { zoom(v, 0.85, 130, p); const now = angle(); assert.ok(Math.hypot(now[0] - was[0], now[1] - was[1]) < 1e-6); }
  assert.equal(v.dist, NEAR); assert.ok(v.target.y > 11); const { y } = v.target; for (let i = 0; i < 40; i++) zoom(v, 1.2, 130, p); assert.equal(v.target.y, y); assert.equal(v.dist, 130);
});
test('a close-up has the part in the middle and all of it in the picture', () => {
  const b = mill(), top = b.parts.reduce((a, p) => (p.pos[1] > a.pos[1] ? p : a)), v = view(); lookAt(v, [top], 0); assert.ok(v.target.y > 10 && v.dist < 40 && v.dist >= NEAR); const far = v.dist; lookAt(v, [b.parts[0]], 0); assert.ok(v.dist <= far && v.target.y < 2);
});
test('the camera is never inside a part, nor under the deck unless it looks up, from any side, at any height, however close', () => {
  const free = (p: V3, all: ReturnType<typeof boxes>) => all.every(([lo, hi]) => p.some((c, i) => c < lo[i] - 0.45 || c > hi[i] + 0.45)); let pushed = 0;
  for (const e of EXAMPLES) {
    const b = new Build(); b.load(e.json()); const all = b.parts.flatMap(boxes), rise = liftNeeded(b.parts), o = new Outside();
    for (let y = LOW; y <= HIGH; y += 3) for (let yaw = 0; yaw < 6.2; yaw += 0.7) for (const pitch of [-1.5, -0.9, -0.12, 0, 0.3, 1.5]) for (const dist of [NEAR, 12]) {
      const at = () => ({ x: Math.cos(yaw) * Math.cos(pitch) * dist, y: y + Math.sin(pitch) * dist, z: Math.sin(yaw) * Math.cos(pitch) * dist }); let c = at(); for (let i = 0; i < 90; i++) { const was = c; c = at(); o.update(c, { yaw, pitch, dist }, 1 / 60, b, rise); if (i && Math.abs(c.x - was.x) + Math.abs(c.y - was.y) + Math.abs(c.z - was.z) < 1e-7) break; } // until it has come to rest
      if (Math.hypot(c.x - at().x, c.z - at().z) > 0.1) pushed++; assert.ok((pitch < 0 || c.y >= 0.69) && free([c.x, c.y - rise - 0.5, c.z], all), `${e.name}, ${y} ${yaw} ${pitch} ${dist}: ${JSON.stringify(c)}`);
    }
  }
  assert.ok(pushed > 100); assert.equal(wayOut([0, 0, 0], [1, 0, 0], [[[3, -1, -1], [4, 1, 1]]]), 0, 'something further out is no reason to move');
});


/** Where the camera ends up when it has come to rest. */
const rest = (v: View, b: Build | null, rise = 0, floor = 0, o = new Outside()) => { let c = { x: 0, y: 0, z: 0 }; for (let i = 0; i < 90; i++) { c = { x: v.target.x + Math.cos(v.yaw) * Math.cos(v.pitch) * v.dist, y: v.target.y + Math.sin(v.pitch) * v.dist, z: v.target.z + Math.sin(v.yaw) * Math.cos(v.pitch) * v.dist }; o.update(c, v, 1 / 60, b, rise, floor); } return { ...c, below: o.below }; };
const frameOn = (y: number) => { const b = new Build(); b.place([spec('beam', [-3, y, -1], 0, { n: 7 }), spec('beam', [-3, y, 1], 0, { n: 7 })]); assert.equal(b.parts.length, 2); return b; };
/** What the middle of the picture points at. */
const ahead = (b: Build, v: View, floor = true) => { const c = rest(v, b), o: V3 = [c.x, c.y - 0.5, c.z], d: V3 = [v.target.x - c.x, v.target.y - c.y, v.target.z - c.z], l = Math.hypot(...d); return pick(b, { o, d: [d[0] / l, d[1] / l, d[2] / l] }, floor); };

test('on the bench the camera tilts from straight above to straight below; on the drive as little as ever', () => {
  assert.equal(tilt(-9, false), -1.5); assert.equal(tilt(9, false), 1.5); assert.equal(tilt(-9, true), -0.12); assert.equal(tilt(9, true), 1.5); assert.equal(tilt(-0.4, false), -0.4);
  assert.equal(onward(0.42), 1); assert.equal(onward(-0.3), 1); assert.equal(onward(-1.4), -1);
});
test('looking up goes through the deck without a jump, and looking down never does', () => {
  const b = frameOn(6);
  for (const y of [LOW, 0, 3, 12]) for (const dist of [NEAR, 26, 110]) {
    let last: number | null = null; for (let pitch = 1.5; pitch >= -1.5; pitch -= 0.01) { const c = { x: 0, y: y + Math.sin(pitch) * dist, z: 0 }; new Outside().update(c, { yaw: 0, pitch, dist }, 0, b, 0); if (pitch >= 0) assert.ok(c.y >= 0.69); if (last !== null) assert.ok(Math.abs(c.y - last) < 0.012 * dist + 0.2, `${y} ${dist} ${pitch}: ${last} ${c.y}`); last = c.y; }
    assert.ok(rest(view({ pitch: -1.2, dist, target: { x: 0, y, z: 0 } }), b).y < y); assert.equal(rest(view({ pitch: 0.3, dist, target: { x: 0, y, z: 0 } }), b).below, false);
  }
  assert.equal(rest(view({ pitch: -0.9 }), b).below, true); assert.equal(rest(view({ pitch: -0.02, target: { x: 0, y: 5, z: 0 } }), b).below, false, 'still above the deck');
});
test('driving off while looking from below, the camera comes up quickly but not at once, and then stays above the ground as always', () => {
  const o = new Outside(), v = view({ pitch: -1, dist: 20 }), low = rest(v, frameOn(6), 0, 0, o).y, c = { x: 0, y: low, z: 0 }; o.update(c, v, 1 / 60, null, 0, 0); assert.ok(c.y - low < 3 && c.y > low);
  for (let i = 0; i < 90; i++) { c.y = -5; o.update(c, v, 1 / 60, null, 0, 2); } assert.ok(c.y >= 2.69 && !o.below); const fresh = { x: 0, y: -5, z: 0 }; new Outside().update(fresh, view({ pitch: -0.12 }), 1 / 60, null, 0, 0); assert.equal(fresh.y, 0.7);
});
test('from below the underside is what is pointed at, and the deck never is', () => {
  for (const y of [0, 4]) { const b = frameOn(y); for (const pitch of [-0.9, -1.5]) {
    const h = ahead(b, view({ pitch, yaw: 0, target: { x: 0, y: y + 0.1, z: 1 } }))!; assert.ok(h.part, `${y} ${pitch}`); assert.deepEqual(h.normal, [0, -1, 0]);
    assert.equal(ahead(b, view({ pitch, target: { x: 0, y: 3, z: 9 } })), null, 'past the machine there is nothing to put a part on');
  } }
});
test('every part goes on the underside from below: against it, and never into anything', () => {
  let put = 0; for (const y of [0, 5]) for (const def of PART_LIST.filter(p => p.layer !== 'link')) {
    const b = frameOn(y), h = ahead(b, view({ pitch: -1.3, yaw: 0, target: { x: 0, y, z: 1 } }))!, { part, why } = propose(b, { id: def.id, n: def.stretch?.initial ?? 1, color: 0, turn: 0 }, h); if (why) continue;
    const highest = Math.max(...cells(part).map(c => c[1])); assert.ok(highest <= y - 1 || def.layer === 'axle', `${def.id} reaches up to ${highest}`); const got = b.place([part]); assert.equal(got.length, 1, def.id); put++; assert.ok(b.parts.every(p => p.pos[1] >= 0), `${def.id} would be under the deck`);
  }
  assert.ok(put > PART_LIST.length, `${put}`);
});
test('links, shocks and drive shafts take hold of the underside from below', () => {
  const b = new Build(); b.place([spec('beam', [-3, 5, 1], 0, { n: 7 }), spec('beam', [-3, 2, 1], 0, { n: 3 })]); const from = ahead(b, view({ pitch: -1.3, yaw: 0, target: { x: 2, y: 5.2, z: 1 } }))!, stud = spanStud(b, 'link', from); assert.ok(stud); assert.equal(stud[1], 5);
  const to = ahead(b, view({ pitch: -1.3, yaw: 0, target: { x: -3, y: 2.2, z: 1 } }))!, r = proposeSpan(b, 'link', stud, to); assert.ok(r.part && !r.why, r.why ?? r.say ?? '');
});
test('a close-up goes below for what only shows there, and otherwise stays where it is', () => {
  const b = new Build(); b.place([spec('beam', [-3, 4, 0], 0, { n: 7 })]); for (let z = -4; z <= 4; z++) b.place([spec('beam', [-4, 5, z], 0, { n: 9 })]); const v = view({ pitch: 1, dist: 14, target: { x: 0, y: 5, z: 0 } });
  assert.ok(clearer(b, v, [b.parts[0]], 0) < -0.3); assert.equal(clearer(b, v, [b.parts[5]], 0), 1); assert.equal(clearer(b, { ...v, pitch: -0.7 }, [b.parts[0]], 0), -0.7);
});
test('nothing that happens to the machine moves the point the camera turns round', () => { // read from the source, as it is all wired up there; the game itself was tried in a browser
  const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8'), body = (from: string, to: string) => { const i = main.indexOf(from), j = main.indexOf(to, i); assert.ok(i > 0 && j > i, from); return main.slice(i, j); };
  for (const part of [body('function changed()', 'let raisedSeen'), body('const moving = new Moving(', '\n});'), body('lift += (liftNeeded', 'sways.update(')]) assert.doesNotMatch(part, /\b(pan|aim|lookAt|frameBench|wholeView|zoom)\(|view\.(target|at)\b/);
});
