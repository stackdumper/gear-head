import * as THREE from 'three';

/**
 * The scene holds some thousands of things, of which most never move, and most are drawn by a `Weld` and not by themselves. So places are worked out
 * only for what moved since the last look, and whole branches in which nothing is left to draw are kept from the renderer, which would walk through
 * them twice a frame. What is hidden is not looked at either; it is put right when it shows again.
 */
/** What is remembered of one thing. Things come in many makes, and looking into one of an unknown make is slow, so what never changes about it is kept at hand here. */
export class Mark {
  hidden = false; /** the look in which it was last visible, and the one in which its place last changed */ seen = 0; moved = 0; on: Mark | null = null; readonly kids: Mark[] = []; readonly at = new Float64Array(10).fill(NaN);
  readonly o: THREE.Object3D; readonly p: THREE.Vector3; readonly q: THREE.Quaternion; readonly s: THREE.Vector3; readonly list: THREE.Object3D[]; readonly layers: THREE.Layers; readonly draws: boolean; readonly own: boolean;
  constructor(o: THREE.Object3D) { this.o = o; this.p = o.position; this.q = o.quaternion; this.s = o.scale; this.list = o.children; this.layers = o.layers; this.draws = draws(o); this.own = o.updateMatrixWorld !== plain; }
}
type Marked = THREE.Object3D & { mark?: Mark };
export const markOf = (o: THREE.Object3D) => (o as Marked).mark;
/** Counts the looks. */
export let look = 0;

const draws = (o: THREE.Object3D) => { const k = o as unknown as Record<'isMesh' | 'isLine' | 'isPoints' | 'isSprite' | 'isLight' | 'isLOD', boolean>; return !!(k.isMesh || k.isLine || k.isPoints || k.isSprite || k.isLight || k.isLOD); }, plain = THREE.Object3D.prototype.updateMatrixWorld;

export class Stage {
  /** the topmost branches with nothing in them for the renderer */ private idle: THREE.Object3D[] = []; /** how many places were worked out in the last look */ worked = 0;
  /** Puts everything in its place. Call once a frame, before the welds read where their pieces are. */
  settle(scene: THREE.Scene) { look++; this.worked = 0; this.idle.length = 0; this.visit((scene as Marked).mark ??= new Mark(scene), null, false); }
  /** Draws with only those branches that have something to draw. */
  show(draw: () => void) { const { idle } = this; for (const o of idle) o.visible = false; try { draw(); } finally { for (const o of idle) o.visible = true; } }

  /** Says whether there is anything in this branch that the renderer has to see. */
  private visit(k: Mark, on: Mark | null, force: boolean): boolean {
    const { o } = k; if (k.hidden || k.on !== on || !k.seen) { k.hidden = false; k.on = on; force = true; } k.seen = look;
    if (k.own) { o.updateMatrixWorld(true); k.moved = look; return true; }
    const { at, p, q, s } = k;
    if ((at[0] !== p.x || at[1] !== p.y || at[2] !== p.z || at[3] !== q.x || at[4] !== q.y || at[5] !== q.z || at[6] !== q.w || at[7] !== s.x || at[8] !== s.y || at[9] !== s.z) && o.matrixAutoUpdate) {
      at[0] = p.x; at[1] = p.y; at[2] = p.z; at[3] = q.x; at[4] = q.y; at[5] = q.z; at[6] = q.w; at[7] = s.x; at[8] = s.y; at[9] = s.z; o.updateMatrix();
    }
    if (force || o.matrixWorldNeedsUpdate) { if (on) o.matrixWorld.multiplyMatrices(on.o.matrixWorld, o.matrix); else o.matrixWorld.copy(o.matrix); o.matrixWorldNeedsUpdate = false; force = true; k.moved = look; this.worked++; }
    let busy = k.draws && k.layers.mask !== 0; const { list, kids } = k, { idle } = this, from = idle.length; if (kids.length > list.length) kids.length = list.length;
    for (let i = 0; i < list.length; i++) {
      const c = list[i]; let m = kids[i]; if (m === undefined || m.o !== c) m = kids[i] = (c as Marked).mark ??= new Mark(c);
      if (!c.visible) m.hidden = true; else if (this.visit(m, k, force)) busy = true; else idle.push(c);
    }
    if (!busy) idle.length = from; return busy;
  }
}
