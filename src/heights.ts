import * as THREE from 'three';
import { spec } from './build.ts';
import { clamp, lerp, smooth } from './math.ts';
import type { V3 } from './math.ts';
import { makeView } from './meshes.ts';
import { END, LOW, airAt, pullAt } from './thinair.ts';

/** The way up: heights with a name, what is said about air and weight, and who lives up there. */
export interface Mark { id: string; high: number; name: string; says: string }
export const MARKS: Mark[] = [
  { id: 'peaks', high: 1200, name: 'Above every mountain', says: 'Nothing that stands on the ground reaches up here' },
  { id: 'clouds', high: 1800, name: 'Above the clouds', says: 'Up here it never rains. The air begins to thin' },
  { id: 'thin', high: 2500, name: 'Thin air', says: 'Propellers and wings find little to hold on to, and everything weighs less' },
  { id: 'stars', high: 5000, name: 'Stars by day', says: 'Almost all of the air is below you. Look up' },
  { id: 'space', high: 10000, name: 'The edge of space', says: 'The last of the air is gone. It is very quiet, and the land is round after all' },
  { id: 'far', high: 15000, name: 'Farther than the ducks', says: 'Nobody has a name for what comes next' },
];
/** Notices the heights that are passed on the way up, each once in a flight. */
export class Ladder {
  private next = 0;
  reset() { this.next = 0; }
  /** The highest mark that was passed just now. */
  pass(y: number): Mark | null { let m: Mark | null = null; while (this.next < MARKS.length && y >= MARKS[this.next].high) m = MARKS[this.next++]; return m; }
  /** Far enough down again, the lower ones count anew. */
  sink(y: number) { if (y < 150) this.next = 0; }
}
const part = (x: number) => { const p = x * 100; return p > 0 && p < 1 ? 'under 1 %' : `${Math.round(p)} %`; };
/** Air and weight at this height, in a few words. Empty where both are as they are on the ground. */
export const upThere = (y: number) => (pullAt(y) > 0.985 && airAt(y) > 0.985 ? '' : `air ${airAt(y) ? part(airAt(y)) : 'none'} · weight ${part(pullAt(y))}`);
/** What that means for a rocket which gets this high, for the bench. */
export function meaning(y: number): string {
  return y < LOW + 250 ? '' : y < 2500 ? 'The higher it goes, the thinner the air and the less it weighs.' : y < 6000 ? 'In air that thin it goes much faster, and fins hardly steer. A nozzle that swivels still does, and so does a Flight controller.' : y < END ? 'Hardly any air is left up there, so fins do nothing and only a nozzle that swivels or a Flight controller can steer.' : 'It gets past the last of the air, to the edge of space. Only a nozzle that swivels or a Flight controller can steer there.';
}
/** Number for the eye: over the ground low down, and over the meadow high up, without a step in between. */
export const heightOf = (y: number, ground: number) => lerp(y - ground, y, smooth(LOW, LOW + 600, y));

/** A little satellite with somebody in it, who comes by to wave when something slows down high enough up. Nobody has to find it: get up there, and it finds you. */
export const LIVES = 5500;
export class Lodger {
  o = new THREE.Group(); private duck: THREE.Object3D; private lamp: THREE.MeshBasicMaterial; private wing: THREE.Object3D; private t = -1; private calm = 0; private from = new THREE.Vector3(); private way = new THREE.Vector3(); private done = false;
  constructor(scene: THREE.Scene) {
    const std = (color: string, more: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, ...more }), put = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, to: THREE.Object3D = this.o) => { const q = new THREE.Mesh(g, m); q.position.set(x, y, z); to.add(q); return q; };
    const cream = std('#f6efdf'), red = std('#d9483b'), gold = std('#e7b23c', { metalness: 0.5, roughness: 0.35 }), cells = std('#2c4f8c', { roughness: 0.3, metalness: 0.2 });
    put(new THREE.CylinderGeometry(1.5, 1.7, 1.5, 24), cream, 0, -0.9); put(new THREE.CylinderGeometry(1.58, 1.58, 0.28, 24), red, 0, -0.35); put(new THREE.CylinderGeometry(0.7, 1.1, 0.5, 20), gold, 0, -1.9);
    for (const s of [-1, 1]) { put(new THREE.CylinderGeometry(0.09, 0.09, 1.4, 8).rotateZ(Math.PI / 2), gold, s * 2.2, -0.9); for (const k of [0, 1, 2]) put(new THREE.BoxGeometry(1.5, 0.07, 2.2), cells, s * (3.6 + k * 1.58), -0.9).rotation.x = 0.35; }
    put(new THREE.CylinderGeometry(0.04, 0.04, 1.8, 6), gold, -1.1, 0.7, -0.9); this.lamp = new THREE.MeshBasicMaterial({ color: '#ff6a4d', fog: false }); put(new THREE.SphereGeometry(0.15, 12, 8), this.lamp, -1.1, 1.65, -0.9);
    const d = this.duck = makeView(spec('seat', [0, 0, 0], 0, { color: 3 })).duck!; d.removeFromParent(); d.scale.setScalar(1.15); d.position.y = -0.2; this.o.add(d);
    put(new THREE.SphereGeometry(1.42, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#dff3ff', transparent: true, opacity: 0.2, roughness: 0.05, metalness: 0.1, depthWrite: false }), 0, -0.2);
    this.wing = new THREE.Group(); this.wing.position.set(0.2, 0.55, 1.5); put(new THREE.BoxGeometry(0.06, 0.95, 0.06), gold, 0, 0.45, 0, this.wing); put(new THREE.BoxGeometry(0.7, 0.42, 0.04), red, 0.36, 0.72, 0, this.wing); this.o.add(this.wing); this.o.scale.setScalar(1.25); this.o.visible = false; scene.add(this.o);
  }
  get here() { return this.t >= 0; }
  reset() { this.t = -1; this.o.visible = false; this.done = false; }
  /** `at` is the machine. True when it has just come into view. */
  update(dt: number, clock: number, at: THREE.Vector3, rise: number, camera: THREE.Camera): boolean {
    if (this.t < 0) {
      this.calm = this.done || at.y < LIVES || Math.abs(rise) > 45 ? 0 : this.calm + dt; if (this.calm < 1.5) return false; this.done = true; this.t = 0; // it drifts by between the machine and the camera, a little to one side
      const eye = camera.position, axis = (n: number) => new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, n), ahead = this.way.set(at.x - eye.x, 0, at.z - eye.z).normalize(), side = axis(0), far = clamp(at.distanceTo(eye) * 0.45, 24, 55);
      this.from.copy(eye).sub(at).addScaledVector(axis(2), -far).addScaledVector(side, far * 0.2).addScaledVector(axis(1), far * 0.16); this.o.rotation.set(0, Math.atan2(-ahead.x, -ahead.z), 0); this.way.copy(side); this.o.visible = true; this.place(at); return false;
    }
    const was = this.t; this.t += dt; if (this.t > 26) { this.t = -1; this.o.visible = false; return false; } this.place(at); this.o.rotation.z = Math.sin(clock * 0.5) * 0.09; this.wing.rotation.z = Math.sin(clock * 5) * 0.5 * smooth(5, 7, this.t) * (1 - smooth(19, 21, this.t)); this.duck.position.y = -0.2 + Math.abs(Math.sin(clock * 3.4)) * 0.07; this.lamp.color.set(Math.sin(clock * 4) > 0.2 ? '#ff6a4d' : '#6b2b22');
    return was < 6 && this.t >= 6;
  }
  /** Comes in from one side, lingers, and goes on. */
  private place(at: THREE.Vector3) { const k = (this.t - 13) / 13; this.o.position.copy(at).add(this.from).addScaledVector(this.way, (Math.abs(k) ** 3 * Math.sign(k) * 150) + k * 6); }
}
