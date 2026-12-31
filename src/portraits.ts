import * as THREE from 'three';
import type { PartSpec } from './build.ts';
import { Build } from './build.ts';
import { chainEnds, isChain } from './chain.ts';
import { fitChain, swell } from './chainview.ts';
import { isTrack } from './track.ts';
import { fitTrack } from './trackview.ts';
import { couplings, fitCouplings } from './couplings.ts';
import type { View } from './meshes.ts';
import { alignTeeth, holeAxis, makeView } from './meshes.ts';

const W = 432, H = 270;

const cache = new Map<string, string>();
let queue: { img: HTMLImageElement; json: string }[] = [], studio: ReturnType<typeof open> | null = null;

/** Fill in these pictures one a frame, so the Garage opens at once however many machines there are. */
export function portraits(list: { img: HTMLImageElement; json: string }[]) {
  const idle = !queue.length; queue = list.filter(({ img, json }) => { const done = cache.get(json); if (done) img.src = done; return !done; });
  const next = () => {
    const q = queue.shift(); if (!q) { studio?.close(); studio = null; return; }
    try { studio ??= open(); const b = new Build(); b.load(q.json); const url = studio.take(b.parts); if (cache.size > 80) cache.clear(); cache.set(q.json, url); q.img.src = url; } catch { /* a machine without a picture still opens */ }
    requestAnimationFrame(next);
  };
  if (idle && queue.length) requestAnimationFrame(next);
}

/** Takes pictures of whole machines, seen from where the bench camera stands. */
function open() {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(W, H, false); r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 0.9;
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200), at = new THREE.Vector3();
  scene.add(new THREE.HemisphereLight('#ffffff', '#b8c4cc', 2.4));
  const sun = new THREE.DirectionalLight('#fff4e0', 3); sun.position.set(4, 8, 6); scene.add(sun);
  cam.position.set(Math.cos(0.72) * 60, 27, Math.sin(0.72) * 60); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
  const take = (parts: PartSpec[]) => {
    const b = new Build(), views = new Map<number, View>(), all = new THREE.Group(), chains: { dispose(): void }[] = []; b.place(parts);
    const linked = b.parts.flatMap(p => { const e = isChain(p) && chainEnds(p, b.parts); return e ? [{ a: e[0], b: e[1] }] : []; }), phase = alignTeeth(b.parts, linked);
    for (const p of b.parts) {
      const ends = isChain(p) && chainEnds(p, b.parts);
      if (ends) { const c = fitChain(ends, phase.get(ends[0].uid)); chains.push(c); all.add(c.group); continue; }
      if (isTrack(p)) { const t = fitTrack(p, b.parts); if (t) { chains.push(t); all.add(t.group); } continue; }
      const v = makeView(p, holeAxis(p, b.axle)); const on = linked.find(c => c.a === p || c.b === p), k = on ? swell(p, [on.a, on.b]) : 1; for (const s of v.spinners) { s.obj.rotation.x = phase.get(p.uid) ?? 0; s.obj.scale.set(1, k, k); }
      all.add(v.group); if (v.head) all.add(v.head); views.set(p.uid, v);
    }
    fitCouplings(couplings(b.parts), u => views.get(u));
    // Fit what the camera sees, not the box around it: long machines stand at an angle.
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    all.updateMatrixWorld(true);
    for (const o of all.children) {
      const box = new THREE.Box3().setFromObject(o); if (box.isEmpty()) continue;
      for (let i = 0; i < 8; i++) { at.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(cam.matrixWorldInverse); x0 = Math.min(x0, at.x); x1 = Math.max(x1, at.x); y0 = Math.min(y0, at.y); y1 = Math.max(y1, at.y); }
    }
    const h = Math.max((x1 - x0) * (H / W), y1 - y0) * 0.51, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    cam.left = cx - (h * W) / H; cam.right = cx + (h * W) / H; cam.top = cy + h; cam.bottom = cy - h; cam.updateProjectionMatrix();
    scene.add(all); r.render(scene, cam); const url = r.domElement.toDataURL(); scene.remove(all); chains.forEach(c => c.dispose()); return url;
  };
  return { take, close() { r.dispose(); r.forceContextLoss(); } };
}
