import * as THREE from 'three';
import type { Machine } from './drivetrain.ts';
import type { Bar } from './loose.ts';
import { brace, looseParts } from './loose.ts';

/** Goes with a note about a piece that sways: thin yellow lines where links would hold it, and the piece itself lit up for a moment. */
export class LooseView {
  bars: Bar[] = []; o = new THREE.Group(); private look = new THREE.MeshBasicMaterial({ color: '#ffc22e', transparent: true, depthTest: false }); private edge = new THREE.MeshBasicMaterial({ color: '#1d2a33', transparent: true, depthTest: false }); private rod = new THREE.CylinderGeometry(1, 1, 1, 10).translate(0, 0.5, 0); private ball = new THREE.SphereGeometry(1, 14, 10); private uids = new Set<number>(); private lit = -99; private now = 0;
  constructor(bench: THREE.Object3D) { this.o.visible = false; bench.add(this.o); }
  /** The note that is on the screen, if it is about such a piece. */
  show(m: Machine, loose: number | undefined) {
    this.o.clear(); this.bars = loose === undefined ? [] : brace(m, loose); this.uids = new Set(loose === undefined ? [] : looseParts(m, loose)); this.o.visible = !!this.bars.length;
    for (const { pos, to } of this.bars) { const d = new THREE.Vector3(...to), l = d.length(), one = new THREE.Group(); one.position.set(pos[0], pos[1] + 0.5, pos[2]); one.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); this.o.add(one);
      for (const [m, r, k] of [[this.edge, 0.17, 6], [this.look, 0.1, 7]] as const) { const rod = new THREE.Mesh(this.rod, m), ends = [0, l].map(y => { const b = new THREE.Mesh(this.ball, m); b.position.y = y; b.scale.setScalar(r * 2); return b; }); rod.scale.set(r, l, r); for (const x of [rod, ...ends]) { x.renderOrder = k; one.add(x); } } }
  }
  /** Light up the piece. Says whether there is one. */
  point() { if (!this.uids.size) return false; this.lit = this.now; return true; }
  /** `dye` colours what is drawn, piece by piece, and `who` says which part each belongs to. */
  update(clock: number, dye: Float32Array, who: ArrayLike<number>) {
    const was = this.now - this.lit < 2.6; this.now = clock; this.look.opacity = 0.8 + 0.2 * Math.sin(clock * 4); this.edge.opacity = this.look.opacity * 0.8; const on = clock - this.lit < 2.6; if (!on && !was) return;
    for (let i = 0; i < who.length; i++) if (this.uids.has(who[i])) { dye[i * 4] = 1; dye[i * 4 + 1] = 0.53; dye[i * 4 + 2] = 0.03; dye[i * 4 + 3] = on ? 0.75 * (0.5 + 0.5 * Math.cos((clock - this.lit) * 7)) : 0; } else dye[i * 4 + 3] = 0;
  }
}
