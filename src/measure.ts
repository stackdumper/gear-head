import type * as THREE from 'three';
import type { Robots } from './robots.ts';
import type { Sim } from './sim.ts';
import type { KindName } from './robotplan.ts';
import { KINDS, planOf } from './robotplan.ts';
import { frame } from './world.ts';

/** One of each of the dearest kinds. */
const DEAR: KindName[] = ['duke', 'oldiron', 'wasp', 'longshot', 'haulier', 'bruiser'];

/** What there is to look at, as the page hands it out while developing. */
export interface Rig { readonly sim: Sim; readonly driving: boolean; renderer: THREE.WebGLRenderer; runaways: { robots: Robots | null; choose(c: 'on'): void; tick(): void } }
/** Milliseconds, except for the counts. `slowMotion`: how fast time went, 1 when the computer keeps up. */
export interface Costs { robots: number; middle: number; slow: number; longest: number; step: number; steps: number; drawing: number; calls: number; triangles: number; slowMotion: number }

/**
 * For developers: what a picture costs, with this many robots around the machine. In `npm run dev`, take a machine well away from home and type
 * `await gearhead.measure(6)` in the console, then `gearhead.measure(0)` on a fresh outing. Time spent waiting for the screen does not count. The robots stay until the machine is back on the bench.
 */
export async function measure(rig: Rig, robots = 0, seconds = 5): Promise<Costs> {
  if (!rig.driving) throw new Error('Take the machine out first'); const { sim, renderer, runaways } = rig, rest = (s: number) => new Promise(r => setTimeout(r, s * 1000));
  if (robots) {
    runaways.choose('on'); const all = runaways.robots!; all.finds = false; // and all of them stay, however slow it gets
    const t = sim.bodies[sim.m!.main].translation(); for (let i = all.about.length; i < robots; i++) { const kind = DEAR[i % DEAR.length], a = i * 2.4, d = 34 + (i % 3) * 12; all.add({ x: t.x + frame.x + Math.cos(a) * d, z: t.z + frame.z + Math.sin(a) * d }, planOf(kind, KINDS[kind].levels[1])); }
    for (let n = 0; n < 60 && all.about.length < robots; n++) await rest(0.5); await rest(1);
  }
  const pictures: number[] = [], calls: number[] = [], triangles: number[] = []; let stepped = 0, steps = 0, drawn = 0; const { step } = sim, { render } = renderer, { tick } = runaways, ask = window.requestAnimationFrame, { info } = renderer, since = performance.now();
  sim.step = input => { const t = performance.now(); step.call(sim, input); stepped += performance.now() - t; steps++; };
  runaways.tick = () => { const t = performance.now(); tick.call(runaways); stepped += performance.now() - t; };
  renderer.render = (scene, camera) => { const t = performance.now(); render.call(renderer, scene, camera); drawn += performance.now() - t; };
  info.autoReset = false; window.requestAnimationFrame = f => ask.call(window, now => { info.reset(); const t = performance.now(); f(now); pictures.push(performance.now() - t); calls.push(info.render.calls); triangles.push(info.render.triangles); });
  try { await rest(seconds); } finally { sim.step = step; runaways.tick = tick; renderer.render = render; info.autoReset = true; window.requestAnimationFrame = ask; }
  const at = (l: number[], k: number) => [...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * k))] ?? 0, n = Math.max(1, pictures.length), cut = (v: number) => Math.round(v * 100) / 100;
  return { robots: runaways.robots?.about.length ?? 0, middle: cut(at(pictures, 0.5)), slow: cut(at(pictures, 0.95)), longest: cut(at(pictures, 1)), step: cut(stepped / Math.max(1, steps)), steps: cut(steps / n), drawing: cut(drawn / n), calls: at(calls, 0.5), triangles: at(triangles, 0.5), slowMotion: cut(steps / 120 / ((performance.now() - since) / 1000)) };
}
