import * as THREE from 'three';
import type { V3 } from './math.ts';
import { cross } from './math.ts';
import type { PartSpec } from './build.ts';
import { cells, defOf, dirOf, discRadius } from './build.ts';
import type { Turn } from './turning.ts';
import { TURNS, pinFor, sides } from './turning.ts';
import { cap, h } from './panel.ts';

const v3 = (v: V3) => new THREE.Vector3(...v), SPAN = 1.5;
/** Three curved arrows round a part, each with its key: that is the way it goes when the key is pressed. */
export class TurnArrows {
  o = new THREE.Group(); private arcs: Record<Turn, THREE.Group>; private chips: Record<Turn, HTMLElement>; private key = ''; private size = 0; private bench: THREE.Object3D; private at = new THREE.Vector3();
  constructor(bench: THREE.Object3D, root: HTMLElement) {
    this.bench = bench; bench.add(this.o); this.o.visible = false; const paint = new THREE.MeshBasicMaterial({ color: '#ffc22e', transparent: true, opacity: 0.95, depthTest: false, depthWrite: false }), edge = new THREE.MeshBasicMaterial({ color: '#1f2933', transparent: true, opacity: 0.9, depthTest: false, depthWrite: false });
    const make = () => { const g = new THREE.Group(); for (const [m, fat] of [[edge, 0.035], [paint, 0]] as const) {
      const arc = new THREE.Mesh(new THREE.TorusGeometry(1, 0.035 + fat * 0.6, 8, 40, SPAN), m), head = new THREE.Mesh(new THREE.ConeGeometry(0.11 + fat, 0.24 + fat * 2, 16), m); head.position.set(Math.cos(SPAN + 0.08), Math.sin(SPAN + 0.08), 0); head.rotation.z = SPAN + 0.08; arc.renderOrder = head.renderOrder = m === edge ? 8 : 9; g.add(arc, head); } this.o.add(g); return g; };
    this.arcs = { spin: make(), tip: make(), roll: make() };
    this.chips = Object.fromEntries(TURNS.map(t => { const c = h('div', { className: 'pointer-events-none top-0 left-0', hidden: true }, cap(t.key, '[--cap:var(--color-marker)]')); root.append(c); return [t.turn, c]; })) as unknown as Record<Turn, HTMLElement>;
  }
  hide() { if (!this.o.visible) return; this.o.visible = false; this.key = ''; for (const t of TURNS) this.chips[t.turn].hidden = true; }
  /** `can` tells which turns would change something here. */
  show(p: PartSpec, yaw: number, can: Record<Turn, boolean>) {
    const { near, right } = sides(yaw), k = JSON.stringify([p.id, p.pos, p.rot, p.n, p.high, p.wide, near, can]); if (k === this.key) return; this.key = k;
    const cs = cells(p), r = discRadius(defOf(p)), ax = dirOf(p), lo = [0, 1, 2].map(i => Math.min(...cs.map(c => c[i]))), hi = [0, 1, 2].map(i => Math.max(...cs.map(c => c[i]))), half = lo.map((l, i) => (hi[i] - l) / 2 + (ax[i] ? 0.5 : Math.max(0.5, r))), mid = lo.map((l, i) => (l + hi[i]) / 2) as V3;
    const reach = (d: V3) => Math.abs(d[0]) * half[0] + Math.abs(d[1]) * half[1] + Math.abs(d[2]) * half[2]; this.size = Math.min(2.6, Math.max(1.15, Math.max(...half) * 0.8 + 0.35)); this.o.position.set(mid[0], mid[1] + 0.5, mid[2]); this.o.visible = true;
    const lay = (turn: Turn, from: V3, off: V3) => { // starts at `from` and goes round the way the key turns it
      const g = this.arcs[turn], z = pinFor(turn, yaw); g.visible = can[turn]; g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(v3(from), v3(cross(z, from)), v3(z))); g.scale.setScalar(this.size); g.position.set(...off);
    };
    const side = (d: V3, by: number): V3 => [d[0] * by, d[1] * by, d[2] * by], back = Math.min(2.2, reach(right)) + 0.35, out = Math.min(2.2, reach(near)) + 0.2;
    // The turntable goes round at the foot, the tipping one stands on the left and the rolling one in front, so none hides another.
    lay('spin', near, [0, -Math.min(1.6, half[1]) + 0.1, 0]); lay('tip', [0, 1, 0], side(right, -back)); lay('roll', [0, 1, 0], side(near, out));
  }
  /** Keep the letters at the points of the arrows, above the parts tray. */
  follow(camera: THREE.Camera, floor: number) {
    if (!this.o.visible) return; this.bench.updateWorldMatrix(true, true);
    for (const { turn } of TURNS) { const g = this.arcs[turn], c = this.chips[turn]; if (c.hidden === g.visible) c.hidden = !g.visible; if (!g.visible) continue;
      this.at.set(Math.cos(SPAN + 0.42) * 1.05, Math.sin(SPAN + 0.42) * 1.05, 0).applyMatrix4(g.matrixWorld).project(camera); c.style.transform = `translate(${(((this.at.x + 1) / 2) * innerWidth).toFixed(1)}px, ${Math.min(floor - 16, ((1 - this.at.y) / 2) * innerHeight).toFixed(1)}px) translate(-50%, -50%)`; }
  }
}
