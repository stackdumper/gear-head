import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Quat, V3 } from './math.ts';
import { add, qmul, qrot } from './math.ts';
import type { Live, Range, Shape } from './range.ts';
import { FAR_SIGNS, LAYOUT, PLATES, POSTS, SIGNS, SLAB, facing, lying, standing } from './range.ts';
import { RANGE, RANGE_YAW, fromRange, onRange } from './rangeground.ts';
import { frame, groundAt } from './world.ts';

/** Draws the firing range: all blocks in two draw calls, and what never moves in one. */
const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), C = new THREE.Color();
const WOOD = '#a8875c', PALE = '#efe3c8', SEE = 1500;

function board(lines: string[], arrow: number | null, w = 512, h = 220): THREE.Texture {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!, t = new THREE.CanvasTexture(c), font = "700 60px 'Barlow Semi Condensed'", draw = () => { g.fillStyle = '#f6ecd4'; g.fillRect(0, 0, w, h); g.strokeStyle = '#c9583f'; g.lineWidth = 12; g.strokeRect(6, 6, w - 12, h - 12); g.fillStyle = '#2f353b'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const room = arrow === null ? w : w - 130, big = Math.min(96, (h - 40) / lines.length); lines.forEach((t, i) => { g.font = `700 ${i ? big * 0.62 : big}px 'Barlow Semi Condensed', sans-serif`; g.fillText(t, (arrow === -1 ? 130 : 0) + room / 2, (h / lines.length) * (i + 0.53), room - 40); });
  if (arrow !== null) { const x = arrow < 0 ? 78 : w - 78, s = arrow; g.fillStyle = '#c9583f'; g.beginPath(); g.moveTo(x + s * 46, h / 2); g.lineTo(x - s * 6, h / 2 - 52); g.lineTo(x - s * 6, h / 2 - 20); g.lineTo(x - s * 46, h / 2 - 20); g.lineTo(x - s * 46, h / 2 + 20); g.lineTo(x - s * 6, h / 2 + 20); g.lineTo(x - s * 6, h / 2 + 52); g.fill(); } };
  draw(); if (!document.fonts.check(font)) void document.fonts.load(font).then(() => { draw(); t.needsUpdate = true; }); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const coloured = (g: THREE.BufferGeometry, color: string) => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); const n = q.attributes.position.count, k = new Float32Array(n * 3); C.set(color); for (let i = 0; i < n; i++) C.toArray(k, i * 3); q.setAttribute('color', new THREE.BufferAttribute(k, 3)); return q; };

export class RangeView {
  private group = new THREE.Group(); private boxes!: THREE.InstancedMesh; private rounds!: THREE.InstancedMesh; private seen = -1; private of: Range | null = null; private slots: { o: THREE.InstancedMesh; i: number; s: Shape; grow: number; thick: number }[][] = []; private stirred = true;
  constructor(scene: THREE.Scene) {
    this.group.matrixAutoUpdate = false; scene.add(this.group); const all = LAYOUT.flatMap(s => s.pieces.map(p => ({ s, p }))), count = { box: 0, cyl: 0 };
    // A painted target is a stack of discs, each a little thinner across and a little thicker than the last.
    const list = all.map(({ p }) => p.shapes.flatMap(s => (s.rings ? [1, 0.78, 0.56, 0.34, 0.14].map((k, i) => ({ s: { ...s, color: i % 2 ? '#d9483b' : '#f6ecd4' }, grow: k, thick: 0.02 * i })) : [{ s, grow: 1, thick: 0 }])).map(q => ({ ...q, i: count[q.s.kind]++ })));
    const make = (g: THREE.BufferGeometry, n: number) => { const o = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial(), n); o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); o.castShadow = o.receiveShadow = true; o.matrixAutoUpdate = false; const [x, z] = onRange(RANGE.long / 2, 0); o.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, 4, z), RANGE.long / 2 + 60); this.group.add(o); return o; };
    this.boxes = make(new THREE.BoxGeometry(2, 2, 2), count.box); this.rounds = make(new THREE.CylinderGeometry(1, 1, 2, 28), count.cyl);
    this.slots = list.map(l => l.map(q => { const o = q.s.kind === 'box' ? this.boxes : this.rounds; o.setColorAt(q.i, C.set(q.s.color)); return { o, ...q }; }));
    this.still(scene); this.rest();
  }
  private put(k: number, at: V3, q: Quat) { for (const { o, i, s, grow, thick } of this.slots[k]) { const r = qmul(q, lying(s)); o.setMatrixAt(i, M.compose(P.set(...add(at, qrot(q, s.at))), Q.set(...(s.kind === 'box' ? q : r)), s.kind === 'box' ? S.set(...s.size) : S.set(s.size[0] * grow, s.size[1] + thick, s.size[0] * grow))); } this.stirred = true; }
  private rest() { let k = 0; for (const s of LAYOUT) for (const p of s.pieces) this.put(k++, standing(s, p), facing(p.yaw)); }
  /** Slabs, plates, the firing line and the signs. */
  private still(scene: THREE.Scene) {
    const out: THREE.BufferGeometry[] = [], turned = (g: THREE.BufferGeometry, x: number, y: number, z: number, q: Quat, color: string) => out.push(coloured(g, color).applyMatrix4(M.compose(P.set(x, y, z), Q.set(...q), S.set(1, 1, 1)))), slab = (u: number, v: number, a: number, h: number, b: number, y: number, color: string, yaw = 0) => { const [x, z] = onRange(u, v); turned(new THREE.BoxGeometry(a * 2, h * 2, b * 2), x, y, z, facing(yaw), color); };
    for (const s of LAYOUT) slab(s.u, s.v, s.slab[0], 0.5, s.slab[1], SLAB - 0.5, '#c4bba9');
    for (const p of PLATES) { const [x, z] = onRange(p.u, p.v); turned(new THREE.BoxGeometry(p.size[0] * 2, p.size[1] * 2, p.size[2] * 2), x, p.y, z, qmul(facing(0), [0, 0, Math.sin(p.pitch / 2), Math.cos(p.pitch / 2)]), '#8c979d'); for (const e of [-1, 1]) slab(p.u + 2.2, p.v + e * 2.2, 0.25, p.y / 2 + 0.6, 0.25, p.y / 2, '#5b646b'); }
    // The firing line: a strip of planks to stand on, and low white posts at its ends.
    for (let i = -6; i <= 6; i++) slab(-4, i * 2.6, 6, 0.06, 1.22, 0.05, i & 1 ? '#b79a6c' : '#c2a677'); slab(3, 0, 0.35, 0.09, 17, 0.06, '#d9483b'); for (const [u, v, i] of POSTS) slab(u, v, 0.22, 0.8, 0.22, 0.7, i & 1 ? '#d9483b' : PALE);
    const sign = (x: number, z: number, yaw: number, lines: string[], arrow: number | null, size: number, y0 = groundAt(x, z)) => {
      const q: Quat = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], at = (l: V3): V3 => add([x, y0, z], qrot(q, l)), w = size * 1.16, h = size / 2; for (const e of [-1, 1]) turned(new THREE.BoxGeometry(0.3, 2.6 + h * 2, 0.3), ...at([-0.22, 1 + h, e * w * 0.7]), q, WOOD); turned(new THREE.BoxGeometry(0.2, h * 2 + 0.3, w * 2 + 0.3), ...at([-0.02, 2.2 + h, 0]), q, WOOD);
      const t = new THREE.Mesh(new THREE.PlaneGeometry(w * 2, h * 2).rotateY(Math.PI / 2), new THREE.MeshLambertMaterial({ map: board(lines, arrow) })); t.position.set(...at([0.1, 2.2 + h, 0])); t.quaternion.set(...q); t.matrixAutoUpdate = false; t.updateMatrix(); this.group.add(t);
    };
    const back = RANGE_YAW + Math.PI, [sx, sz] = onRange(6, 24); sign(sx, sz, back, ['Firing range', 'K stands everything up again'], null, 5, 0);
    for (const { d, v, size } of FAR_SIGNS) { const [x, z] = onRange(d, v); sign(x, z, back, [String(d)], null, size, 0); }
    this.group.userData.signs = SIGNS.map(({ x, y, z, yaw, arrow }) => { // these can be driven over, so each is a thing of its own
      const o = new THREE.Group(), g = mergeGeometries([coloured(new THREE.BoxGeometry(0.4, 5.2, 0.4).translate(-0.24, 2.6, 0), WOOD), coloured(new THREE.BoxGeometry(0.2, 2.5, 5.2).translate(0, 3.9, 0), WOOD)])!, wood = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true })), face = new THREE.Mesh(new THREE.PlaneGeometry(4.9, 2.2).rotateY(Math.PI / 2).translate(0.11, 3.9, 0), new THREE.MeshLambertMaterial({ map: board(['Firing range'], arrow) })); wood.castShadow = true; o.add(wood, face); o.position.set(x, y, z); o.quaternion.set(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)); scene.add(o); return o;
    });
    const g = mergeGeometries(out)!, o = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true })); o.castShadow = o.receiveShadow = true; o.matrixAutoUpdate = false; g.computeBoundingSphere(); this.group.add(o);
  }
  update(r: Range, x: number, z: number) {
    const [u, v] = fromRange(x + frame.x, z + frame.z), far = Math.hypot(Math.max(-u, u - RANGE.long, 0), v); this.group.visible = far < SEE; this.group.position.set(-frame.x, 0, -frame.z); this.group.updateMatrix(); this.boxes.castShadow = this.rounds.castShadow = far < 400;
    if (r !== this.of || r.version !== this.seen) { this.of = r; this.seen = r.version; this.rest(); }
    r.live.forEach((l: Live, k) => { if (l.body.isSleeping()) return; const t = l.body.translation(), q = l.body.rotation(); this.put(k, [t.x + frame.x, t.y, t.z + frame.z], [q.x, q.y, q.z, q.w]); });
    if (this.stirred) { this.stirred = false; for (const o of [this.boxes, this.rounds]) { o.instanceMatrix.needsUpdate = true; } }
  }
}
