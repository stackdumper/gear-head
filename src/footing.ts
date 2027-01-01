import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { Machine } from './drivetrain.ts';
import { cells, defOf } from './build.ts';
import type { V3 } from './math.ts';
import { floats } from './body.ts';
import { add, clamp, cross, qrot, sub } from './math.ts';
import { CANYONS, CLEAR, DECK_HALF, DESERT, FLATS, LAKES, MARSH, MOOR, MOUNTAINS, at, landAt, waterLevel, lie, sample } from './land.ts';
import { ROUGH, SLICK, crag } from './ridge.ts';
import { SIZE, frame } from './world.ts';
import { TYRES } from './tyres.ts';

/** What the ground is like to drive on, off the roads: part of the usual grip, and how much harder it is to roll over. Roads, bridges and the meadow are as ever. */
export interface Soil { hold: number; drag: number; dust: string }
const USUAL = 4.5, /** how far from the middle a road is firm */ FIRST = CLEAR + 0.5;
const FIRM: Soil = { hold: 1, drag: 1, dust: '#ead8b4' }, soft: Soil = { ...FIRM }, KINDLY = 0.93;
/** `x`, `z` as the physics counts them; `y`: where the tyre touches; `press`: what the wheel carries for its size. Light on big wheels sinks in least. */
export function soil(x: number, y: number, z: number, press = USUAL): Soil {
  x += frame.x; z += frame.z; if (Math.max(Math.abs(x), Math.abs(z)) < SIZE / 2 + 40) return FIRM;
  const h = sample(x, z, 2.5, false); if (at.road < FIRST || y > h + 1.2 || at.span < DECK_HALF && y > at.deck - 0.5) return FIRM; lie(); const { w, snow, ash } = at, off = clamp((at.road - FIRST) / 5, 0, 1);
  let hold = KINDLY, drag = 1.5; const more = (k: number, g: number, d: number) => { hold += (g - KINDLY) * w[k]; drag += (d - 1.5) * w[k]; };
  more(DESERT, 0.7, 7); more(MARSH, 0.52, 12); more(FLATS, 1.04, 0.9); more(MOUNTAINS, 0.98, 1.6); more(CANYONS, 0.98, 1.6); more(MOOR, 0.84, 2.6); more(LAKES, 0.86, 2.2);
  hold += (0.6 - hold) * snow; drag += (3 - drag) * snow; hold += (0.74 - hold) * ash; drag += (4 - drag) * ash; if (h < at.water + 1.5) { const t = clamp((at.water + 1.5 - h) / 2, 0, 1); hold += (0.62 - hold) * t; drag += (4 - drag) * t; }
  const sink = clamp(press / USUAL, 0.45, 1.7) * off; soft.hold = Math.max(0.3, 1 + (hold - 1) * (hold > 1 ? off : sink)); soft.drag = 1 + (drag - 1) * (drag < 1 ? off : sink); if (crag.on && crag.rock > 0.5) { soft.hold = crag.slick ? SLICK : ROUGH; soft.drag = 1; } soft.dust = snow > 0.5 ? '#f4f6f8' : ash > 0.5 ? '#8d857c' : w[DESERT] > 0.5 ? '#e3bd84' : w[FLATS] > 0.5 ? '#f1ebdd' : w[MARSH] > 0.4 ? '#6d5f45' : w[CANYONS] > 0.5 ? '#d39a6c' : '#d8cda8'; return soft;
}

interface Float { body: number; at: V3; lift: number; half: number; area: number; wheel: boolean; /** how well its tyre paddles */ row?: number }
/** Water carries what is light for its size: tyres and wide panels a lot, engines hardly at all. */
export class Wade {
  private floats: Float[] = []; /** how much of the machine is under water, from 0 to 1 */ wet = 0;
  fit(m: Machine) {
    this.wet = 0; this.floats = m.parts.flatMap((p): Float[] => { const d = defOf(p), body = m.bodyOf.get(p.uid); if (body === undefined || d.layer === 'link' || d.layer === 'axle') return []; if (d.shape) return floats(p).map(f => ({ ...f, body, lift: f.lift * 0.75, wheel: false })); const c = cells(p), mid: V3 = [0, 0, 0]; for (const q of c) for (let k = 0; k < 3; k++) mid[k] += q[k] / c.length; mid[1] += 0.5;
      const lift = d.wheel ? d.wheel.r * d.wheel.r * d.wheel.w * 1.25 * TYRES[d.wheel.tyre].float : d.lift ? 6 : p.id === 'panel' ? c.length * 0.95 : p.id === 'beam' ? c.length * 0.55 : Math.min(c.length * 0.5, d.mass * 0.6); return [{ body, at: mid, lift: lift * 0.75, half: d.wheel ? d.wheel.r : 0.5, area: d.wheel ? d.wheel.r : Math.min(3, c.length * 0.4), wheel: !!d.wheel, row: d.wheel ? TYRES[d.wheel.tyre].row : 1 }]; });
  }
  /** Lift and drag for one step. Paddling: wheels that turn under water push the machine along a little. `turn` is how fast the tyres run over the ground. */
  push(bodies: RAPIER_NS.RigidBody[], h: number, g: number, turn: number, ahead: V3) {
    this.wet = 0; if (!this.floats.length) return; const t0 = bodies[this.floats[0].body].translation(); if (t0.y > waterLevel(t0.x + frame.x, t0.z + frame.z) + 14 || Math.max(Math.abs(t0.x + frame.x), Math.abs(t0.z + frame.z)) < SIZE / 2 + 10) return;
    const seen = bodies.map(b => { const t = b.translation(), r = b.rotation(), v = b.linvel(), w = b.angvel(), c = b.worldCom(); return { p: [t.x, t.y, t.z] as V3, q: [r.x, r.y, r.z, r.w] as [number, number, number, number], v: [v.x, v.y, v.z] as V3, w: [w.x, w.y, w.z] as V3, c: [c.x, c.y, c.z] as V3, mass: b.mass() }; }); let under = 0;
    for (const f of this.floats) {
      const s = seen[f.body], p = add(s.p, qrot(s.q, f.at)), X = p[0] + frame.x, Z = p[2] + frame.z, level = waterLevel(X, Z), deep = clamp((level - p[1] + f.half) / (2 * f.half), 0, 1); if (!deep || landAt(X, Z) > level) continue; under += deep;
      const v = add(s.v, cross(s.w, sub(p, s.c))), k = deep * h, most = (s.mass / this.floats.length) * 20 * h, drag = (x: number, n: number) => clamp(-x * n * f.area * k * (1 + Math.abs(x) * 0.25), -Math.abs(x) * most, Math.abs(x) * most), j: V3 = [drag(v[0], 0.5), f.lift * g * k + drag(v[1], 2.6), drag(v[2], 0.5)];
      if (f.wheel && turn) { const d = add([0, 0, 0], qrot(s.q, ahead)), gain = clamp(turn * 0.35 - (v[0] * d[0] + v[2] * d[2]), -12, 12) * f.half * 1.7 * (f.row ?? 1) * k; j[0] += d[0] * gain; j[2] += d[2] * gain; }
      bodies[f.body].applyImpulseAtPoint({ x: j[0], y: j[1], z: j[2] }, { x: p[0], y: p[1], z: p[2] }, true);
    }
    this.wet = under / this.floats.length;
  }
}
/** How much the water could carry, as a part of what a machine weighs. Over 1 it floats. */
export const buoyancy = (m: Machine, mass: number) => { const w = new Wade(); w.fit(m); return (w as unknown as { floats: Float[] }).floats.reduce((s, f) => s + f.lift, 0) / mass; };
