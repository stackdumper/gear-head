import type { PerspectiveCamera } from 'three';
import { clamp, smooth } from './math.ts';

/** What makes speed feel fast: the camera sits closer, sees wider and trembles a little. None of it touches the physics. */
const fast = (v: number) => smooth(5, 60, v);
export const wideness = (v: number) => 44 + 26 * fast(v);
/** A wider view shrinks the machine, so the camera moves in to make up for most of it. */
export const closeness = (v: number) => 0.88 - 0.24 * fast(v);
export const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
let rough = 0;
/** Shakes with the speed of the ground and with an engine that works hard. */
export function shake(camera: PerspectiveCamera, v: number, grounded: boolean, power: number, clock: number, dt: number) {
  if (calm) return;
  const want = (grounded ? 0.05 * clamp((v - 14) / 50, 0, 1) ** 1.3 : 0) + 0.018 * power; rough += (want - rough) * Math.min(1, dt * 5); if (rough < 0.001) return;
  const n = (k: number, o: number) => Math.sin(clock * k + o) * 0.6 + Math.sin(clock * k * 1.73 + o * 2.1) * 0.4;
  camera.position.y += rough * n(41, 0); camera.rotateZ(rough * 0.05 * n(23, 1)); camera.translateX(rough * 0.6 * n(33, 2));
}
/** How hard the engines shake the machine: only the big ones do, and those on battery packs run smoothly. */
export const rumble = (engines: { part: { id: string }; load: number }[], hp: (id: string) => number) => clamp(engines.reduce((s, e) => s + e.load * hp(e.part.id), 0) / 700, 0, 1);
