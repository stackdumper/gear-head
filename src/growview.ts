import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { blades } from './ground.ts';
import type { Plank, Road } from './land.ts';
import { BEAM, BEAMS, CANYONS, DECK_HALF, DESERT, FLATS, FOREST, LAKES, LEG, MARSH, MEADOW, MOOR, MOUNTAINS, RAIL, ROAD_HALF, SLAB, at, chance, head, landAt, piece, planks, prepare, roadsIn, sample, wave } from './land.ts';
import { smooth } from './math.ts';
import type { Sort } from './plants.ts';
import { FENCE, POLE, ROCK, SHAPES, SORTS, fences, plants, poles, signs } from './plants.ts';
import { leafColor, leaves, treeShapes } from './trees.ts';
import { MEADOW_NAME, greatNames, readyPlace } from './places.ts';
import { leadsTo } from './roads.ts';
import { Onward, beside, grid, onto, turn } from './round.ts';
import { frame } from './world.ts';

/** What grows is counted in numbers that run on when those of the game begin a new trip round, so nothing has to be set up again. */
const from = new Onward();

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), C = new THREE.Color(), E = new THREE.Euler();
interface Patch { i: number; j: number; parts: { o: THREE.InstancedMesh; shape: number }[] }

/** Squares of plants round the machine. New ones are set up a few a frame while they are still too small to see; old ones hand their memory on. */
class Field {
  private patches = new Map<string, Patch>(); private spare = new Map<string, THREE.InstancedMesh[]>(); private at = ''; private todo: [number, number][] = []; private mid = [0, 0];
  /** Where square `i` begins, and the square with this spot in it. */ private org = (i: number) => i * this.size; private cell = (v: number) => Math.floor(v / this.size);
  /** A spot by the numbers in use here, and the square it is in. */ private spot(x: number, z: number) { x = beside(x, this.mid[0]); z = beside(z, this.mid[1]); return { x, z, k: `${this.cell(x)},${this.cell(z)}` }; }
  private group: THREE.Group; private size: number; private reach: { value: number }; private make: (i: number, j: number, take: (shape: number, many: number) => THREE.InstancedMesh) => void;
  constructor(group: THREE.Group, size: number, reach: { value: number }, make: Field['make']) { this.group = group; this.size = size; this.reach = reach; this.make = make; }
  /** One of them was knocked over: leave it out. */
  hide(x: number, z: number) { const s = this.spot(x, z), p = this.patches.get(s.k); if (p) for (const { o } of p.parts) if (out(o, s.x - this.org(p.i), s.z - this.org(p.j))) return; }
  /** The one that stands on this spot. */
  find(x: number, z: number): Standing | null { const s = this.spot(x, z), p = this.patches.get(s.k); if (p) for (const { o } of p.parts) { const i = which(o, s.x - this.org(p.i), s.z - this.org(p.j)); if (i >= 0) return { o, i }; } return null; }
  /** Set up the square with this spot in it afresh. */
  mend(x: number, z: number) { const { k } = this.spot(x, z); if (this.patches.has(k)) this.drop(k); this.at = ''; }
  clear() { for (const k of [...this.patches.keys()]) this.drop(k); this.at = ''; }
  private drop(k: string) { for (const { o, shape } of this.patches.get(k)!.parts) { o.visible = false; const key = `${shape}`; (this.spare.get(key) ?? this.spare.set(key, []).get(key)!).push(o); } this.patches.delete(k); }
  /** `fresh` makes a mesh when there is none to use again. Returns whether there is more to do. */
  update(x: number, z: number, fresh: (shape: number) => THREE.InstancedMesh, near: (o: THREE.InstancedMesh, shape: number, far: number) => void): boolean {
    const { size, org, cell: f } = this, reach = this.reach.value, off = (i: number, v: number) => Math.max(org(i) - v, v - org(i + 1), 0), far = (i: number, j: number) => Math.hypot(off(i, x), off(j, z)), key = `${f(x * 4)},${f(z * 4)},${reach}`;
    this.mid = [x, z]; if (key !== this.at) {
      this.at = key; for (const [k, p] of this.patches) if (far(p.i, p.j) > reach + size * 0.4) this.drop(k);
      this.todo = []; for (let i = f(x - reach); i <= f(x + reach); i++) for (let j = f(z - reach); j <= f(z + reach); j++) if (!this.patches.has(`${i},${j}`) && far(i, j) < reach) this.todo.push([i, j]); this.todo.sort((a, b) => far(...b) - far(...a));
    }
    for (const p of this.patches.values()) { const d = far(p.i, p.j); for (const q of p.parts) { q.o.position.set(org(p.i) - from.x, 0, org(p.j) - from.z); q.o.updateMatrix(); q.o.updateMatrixWorld(); q.o.visible = d < reach; near(q.o, q.shape, d); } }
    const next = this.todo.pop(); if (!next) return false; const patch: Patch = { i: next[0], j: next[1], parts: [] }; this.patches.set(next.join(), patch);
    this.make(next[0], next[1], (shape, many) => { const o = this.spare.get(`${shape}`)?.pop() ?? fresh(shape); o.count = many; o.position.set(org(next[0]) - from.x, 0, org(next[1]) - from.z); o.updateMatrix(); o.updateMatrixWorld(); o.visible = true; if (!o.parent) this.group.add(o); patch.parts.push({ o, shape }); near(o, shape, far(...next)); return o; });
    return this.todo.length > 0;
  }
}
/** One of many in a picture. */
export interface Standing { o: THREE.InstancedMesh; i: number }
function which(o: THREE.InstancedMesh, x: number, z: number) { const a = o.instanceMatrix.array as Float32Array; for (let i = 0; i < o.count; i++) if (Math.abs(a[i * 16 + 12] - x) < 0.05 && Math.abs(a[i * 16 + 14] - z) < 0.05) return i; return -1; }
/** Shrinks the one that stands on this spot to nothing. */
function out(o: THREE.InstancedMesh, x: number, z: number) { const i = which(o, x, z); if (i < 0) return false; (o.instanceMatrix.array as Float32Array).fill(0, i * 16, i * 16 + 12); o.instanceMatrix.needsUpdate = true; return true; }
const done = (o: THREE.InstancedMesh, high: number, low: number, size: number) => {
  o.instanceMatrix.clearUpdateRanges(); o.instanceMatrix.addUpdateRange(0, o.count * 16); o.instanceMatrix.needsUpdate = true; o.instanceColor!.clearUpdateRanges(); o.instanceColor!.addUpdateRange(0, o.count * 3); o.instanceColor!.needsUpdate = true;
  (o.boundingSphere ??= new THREE.Sphere()).center.set(size / 2, (high + low) / 2, size / 2); o.boundingSphere.radius = Math.hypot(size * 0.75, (high - low) / 2 + 30);
};
const instanced = (g: THREE.BufferGeometry, m: THREE.Material, many: number) => { const o = new THREE.InstancedMesh(g, m, many); o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(many * 3), 3); o.receiveShadow = true; o.matrixAutoUpdate = false; o.onBeforeRender = () => {}; return o; };

/** Trees, rocks, grass, flowers, bridges and poles of the wide land. */
export class GrowView {
  group = new THREE.Group(); private fields: { f: Field; fresh: (shape: number) => THREE.InstancedMesh; near: (o: THREE.InstancedMesh, shape: number, d: number) => void }[] = [];
  private roads = new Map<Road, THREE.Object3D[]>(); private beat = 0; /** 1 at best; less on a slow computer */ private lush = 1; private reaches: { value: number }[] = []; private groundReach: { value: number }; private mats = side();
  constructor(kit: ReturnType<typeof blades>, reach: { value: number }) {
    this.groundReach = reach; this.group.matrixAutoUpdate = false; for (const s of SORTS) this.grove(s); this.lawn(kit);
  }
  private grove(s: Sort) {
    const reach = { value: s.reach }, skin = leaves(reach), shapes = treeShapes(), most = (Math.ceil(s.size / s.gap) + 1) ** 2, found: number[][] = Array.from({ length: SHAPES }, () => []); this.reaches.push(reach);
    const f = new Field(this.group, s.size, reach, (i, j, take) => {
      for (const l of found) l.length = 0; const x0 = i * s.size, z0 = j * s.size; let high = -1e9, low = 1e9;
      plants(s, x0, z0, x0 + s.size, z0 + s.size, (x, y, z, k, shape, turn, shade) => { found[shape].push(x - x0, y, z - z0, k, turn, shade); high = Math.max(high, y); low = Math.min(low, y); });
      found.forEach((l, shape) => {
        if (!l.length) return; const o = take(shape, l.length / 6);
        for (let n = 0; n < l.length; n += 6) { const k = l[n + 3], wide = shape === ROCK ? 1 : 0.86 + 0.28 * ((l[n + 5] * 5.1) % 1); if (shape === ROCK) Q.setFromEuler(E.set(l[n + 4], l[n + 4] * 3, l[n + 4] * 2)); else Q.setFromAxisAngle(Y, l[n + 4]);
          o.setMatrixAt(n / 6, M.compose(P.set(l[n], l[n + 1], l[n + 2]), Q, S.set(k * wide, k, k * wide))); if (shape === ROCK) { sample(l[n] + x0, l[n + 2] + z0, 10); C.setRGB(at.rockR, at.rockG, at.rockB).multiplyScalar(0.85 + l[n + 5] * 0.3); } else leafColor(shape, l[n + 5], C); o.setColorAt(n / 6, C); }
        done(o, high, low, s.size);
      });
    });
    this.fields.push({ f, fresh: shape => instanced(shapes[shape][1], skin, most), near: (o, shape, d) => { const g = shapes[shape][d < 190 * this.lush ? 0 : 1]; if (o.geometry !== g) o.geometry = g; o.castShadow = d < 90; } });
  }
  private lawn({ tuft, flower, grass, petals }: ReturnType<typeof blades>) {
    const { size: SIZE, many } = grid(51.2), N = 19, GAP = SIZE / N, bloom = ['#f4efe2', '#d9b84a', '#a48fc4', '#cf8a9c'].map(c => new THREE.Color(c)), list: number[][] = [[], []];
    const f = new Field(this.group, SIZE, this.groundReach, (i, j, take) => {
      for (const l of list) l.length = 0; const x0 = i * SIZE, z0 = j * SIZE, { w } = at, I = turn(i, many) * N, J = turn(j, many) * N; let high = -1e9, low = 1e9;
      for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) {
        const u = I + a, v = J + b, x = x0 + (a + chance(u, v, 30)) * GAP, z = z0 + (b + chance(u, v, 31)) * GAP, luck = chance(u, v, 32), X = onto(x), Z = onto(z); if (Math.abs(X) < 124 && Math.abs(Z) < 124) continue;
        const thick = 0.25 + 0.75 * smooth(-0.25, 0.3, wave(X, Z, 18.75, 51)); if (luck > thick) continue; const h = sample(x, z, 2.5); if (h < at.water + 0.5 || at.snow > 0.6 || at.soft > 0.12 || at.way < 6 || at.road < ROAD_HALF + 1.2 || at.span < DECK_HALF && h > at.deck - 2.5) continue;
        const grows = w[MEADOW] + 0.75 * w[FOREST] + w[MOOR] + 1.1 * w[MARSH] + w[LAKES] + 0.5 * w[MOUNTAINS] + 0.16 * w[CANYONS] + 0.03 * w[DESERT] + 0 * w[FLATS] - 1.4 * at.snow - 1.2 * at.ash; if (luck > thick * grows) continue;
        const k = chance(u, v, 33), petal = k < 0.22 * smooth(0.1, 0.5, wave(X, Z, 75, 52)) * (w[MEADOW] + w[MOOR] + w[LAKES]), t = list[petal ? 1 : 0]; high = Math.max(high, h); low = Math.min(low, h);
        const size = (petal ? 0.8 : 0.72 + 0.7 * w[MARSH]) * (0.65 + ((k * 13) % 1) * 0.8), tone = 0.9 + ((k * 31) % 1) * 0.24; if (petal) C.copy(bloom[Math.floor((wave(X, Z, 75, 53) + 1) * 2 + k * 3) & 3]); else C.setRGB(at.r * tone, at.g * tone, at.b * tone);
        t.push(x - x0, h - 0.06, z - z0, size, k * 40, C.r, C.g, C.b);
      }
      list.forEach((l, shape) => { if (!l.length) return; const o = take(shape, l.length / 8); for (let n = 0; n < l.length; n += 8) { const k = l[n + 3]; o.setMatrixAt(n / 8, M.compose(P.set(l[n], l[n + 1], l[n + 2]), Q.setFromAxisAngle(Y, l[n + 4]), S.set(k, k, k))); o.instanceColor!.setXYZ(n / 8, l[n + 5], l[n + 6], l[n + 7]); } done(o, high, low, SIZE); });
    });
    this.fields.push({ f, fresh: shape => instanced(shape ? flower : tuft, shape ? petals : grass, shape ? 200 : N * N), near: () => {} });
  }
  /** Bridges and poles, a road at a time. */
  private along(r: Road): THREE.Object3D[] {
    const out: THREE.Object3D[] = [], list = planks(r), ox = r.x[0], oz = r.z[0], add = (g: THREE.BufferGeometry, m: THREE.Material, many: number, shadow = true) => { const o = new THREE.InstancedMesh(g, m, many); o.castShadow = o.receiveShadow = shadow; o.userData.at = [ox, oz]; o.matrixAutoUpdate = false; this.group.add(o); out.push(o); return o; }, { bridge, pole, wire } = this.mats;
    for (let a = 0; a < list.length;) { let b = a + 1; while (b < list.length && !list[b].first) b++; const o = new THREE.Mesh(span(list.slice(a, b), ox, oz), bridge); o.castShadow = o.receiveShadow = true; o.userData.at = [ox, oz]; o.matrixAutoUpdate = false; this.group.add(o); out.push(o); a = b; } // a mesh for each bridge, so that those out of sight cost nothing
    const at: number[][] = []; poles(r, (x, y, z, yaw, k) => at.push([x - ox, y, z - oz, yaw, k])); const own = at.length; if (r.next) poles(r.next, (x, y, z, yaw, k) => { if (!k) at.push([x - ox, y, z - oz, yaw, r.x.length - 1]); }); /* the wire goes on to the first pole of the next piece */ const O = add(postShape, pole, Math.max(1, own)); O.count = own;
    const line: number[] = [], arm = (a: number[], s: number) => [a[0] - Math.sin(a[3]) * s, a[1] + POLE - 1.1, a[2] - Math.cos(a[3]) * s];
    at.forEach((a, i) => { if (i < own) O.setMatrixAt(i, M.compose(P.set(a[0], a[1], a[2]), Q.setFromAxisAngle(Y, a[3]), S.set(1, 1, 1))); const b = at[i + 1]; if (!b || b[4] !== a[4] + 5) return; for (const s of [-1.5, 1.5]) { const p = arm(a, s), q = arm(b, s); for (let k = 0; k < 6; k++) for (const t of [k / 6, (k + 1) / 6]) line.push(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t - 6 * t * (1 - t), p[2] + (q[2] - p[2]) * t); } });
    if (line.length) { const w = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(line, 3)), wire); w.userData.at = [ox, oz]; w.matrixAutoUpdate = false; this.group.add(w); out.push(w); }
    const rows: number[][] = []; fences(r, (x, y, z, yaw, half) => rows.push([x - ox, y, z - oz, yaw, half])); if (rows.length) { const F = add(railShape, this.mats.fence, rows.length); rows.forEach((a, i) => F.setMatrixAt(i, M.compose(P.set(a[0], a[1], a[2]), Q.setFromAxisAngle(Y, a[3]), S.set(a[4] * 2, 1, 1)))); }
    signs(r, (x, y, z, yaw, back) => {
      const way = leadsTo(r, back); if (!way) return; const { stop, far } = way, v = stop.kind === 'village' || stop.kind === 'mark' ? greatNames().find(g => g.n === stop.n && g.village === (stop.kind === 'village')) : null, b = new THREE.Mesh(signShape, this.mats.fence), t = new THREE.Mesh(plate, new THREE.MeshLambertMaterial({ map: letters(v ? v.name : stop.kind === 'exit' ? MEADOW_NAME : 'The road ends', v ? (v.village ? 'Village' : 'Worth a trip') : 'The bench', far) }));
      for (const m of [b, t]) { m.userData.at = [ox, oz]; m.userData.stand = [x - ox, y, z - oz, yaw]; m.matrixAutoUpdate = false; m.castShadow = m === b; this.group.add(m); out.push(m); }
    });
    for (const o of out) if (o instanceof THREE.InstancedMesh) o.computeBoundingSphere(); return out;
  }
  private broken: [number, number][] = []; private mid = [0, 0];
  /** Something out there was knocked over: it no longer stands where it stood. */
  fell(x: number, z: number, kind: string) {
    this.broken.push([x, z]); x = beside(x, this.mid[0]); z = beside(z, this.mid[1]); if (kind !== 'pole' && kind !== 'fence' && kind !== 'sign') { for (const { f } of this.fields.slice(0, SORTS.length)) f.hide(x, z); return; }
    for (const [r, l] of this.roads) { const [a, b, c, d] = r.box; if (x < a - 20 || x > c + 20 || z < b - 20 || z > d + 20) continue; if (kind === 'fence') { for (const o of l) if (o instanceof THREE.InstancedMesh && o.geometry === railShape && out(o, x - r.x[0], z - r.z[0])) return; } else { this.forget(l); this.roads.set(r, this.along(r)); } } // a pole takes its wires along
  }
  /** The picture of whatever grows on this spot. */
  find(x: number, z: number): Standing | null { for (const { f } of this.fields.slice(0, SORTS.length)) { const s = f.find(x, z); if (s) return s; } return null; }
  /** Everything stands again. */
  mend() {
    for (const [u, w] of this.broken) { const x = beside(u, this.mid[0]), z = beside(w, this.mid[1]); for (const { f } of this.fields.slice(0, SORTS.length)) f.mend(x, z); for (const [r, l] of this.roads) { const [a, b, c, d] = r.box; if (x > a - 20 && x < c + 20 && z > b - 20 && z < d + 20) { this.forget(l); this.roads.delete(r); } } }
    this.broken.length = 0;
  }
  trim() { this.lush = 0.45; this.full = []; SORTS.forEach((s, i) => { this.reaches[i].value = s.reach * (i === 1 ? 0.7 : 0.62); }); }
  renew() { for (const { f } of this.fields) f.clear(); for (const l of this.roads.values()) this.forget(l); this.roads.clear(); }
  private forget(l: THREE.Object3D[]) { for (const o of l) { o.removeFromParent(); if (o instanceof THREE.InstancedMesh) o.dispose(); else if (o.userData.stand) { const m = (o as THREE.Mesh).material as THREE.MeshLambertMaterial; if (m.map) { m.map.dispose(); m.dispose(); } } else (o as THREE.LineSegments).geometry.dispose(); } }

  /** Roads and places that will be needed soon, one at a time. */
  private ahead(x: number, z: number) { if (!prepare(x, z, 3000)) readyPlace(x, z, 3000); }
  private full: number[] = [];
  /** From high up a tree is smaller than a dot: those far off go first, and above 3000 studs there is nothing to draw. */
  private high(y: number) {
    const k = 1 - smooth(1500, 3000, y), R = this.reaches; if (k === 1 && !this.full.length) return false; if (!this.full.length) this.full = R.map(r => r.value); R.forEach((r, i) => { r.value = this.full[i] * k; }); if (k === 1) this.full = []; return !(this.group.visible = k > 0.02);
  }
  /** `all`: everything at once, before the first picture or after a jump. */
  update(focus: THREE.Vector3, all = false) {
    from.go(frame.x, frame.z); const x = focus.x + from.x, z = focus.z + from.z, t = performance.now(); this.mid = [x, z]; this.beat++; if (this.high(focus.y - Math.max(0, landAt(focus.x + frame.x, focus.z + frame.z))) && !all) { if (this.beat % 4 === 0) this.ahead(x, z); return; }
    const lay = (o: THREE.Object3D) => { const [a, b] = o.userData.at, s = o.userData.stand; o.position.set(a - from.x, 0, b - from.z); if (s) { o.position.x += s[0]; o.position.y = s[1]; o.position.z += s[2]; o.rotation.y = s[3]; } o.updateMatrix(); o.updateMatrixWorld(); };
    if (all || this.beat % 20 === 0) {
      const R = 1700, now = new Set(roadsIn(x - R, z - R, x + R, z + R)); let made = false; for (const [r, l] of this.roads) if (!now.has(r)) { const [a, b, c, d] = r.box; if (x < a - R * 1.2 || x > c + R * 1.2 || z < b - R * 1.2 || z > d + R * 1.2) { this.forget(l); this.roads.delete(r); } }
      for (const r of now) if (!this.roads.has(r) && (all || !made)) { this.roads.set(r, this.along(r)); made = true; } if (made && !all) { for (const l of this.roads.values()) l.forEach(lay); return; }
    }
    for (const l of this.roads.values()) l.forEach(lay);
    if (!all && this.beat % 4 === 0) this.ahead(x, z);
    for (const { f, fresh, near } of this.fields) { let more = true; do more = f.update(x, z, fresh, near); while (more && (all || performance.now() - t < 1.6)); }
  }
}

const cuboid = (x: number, y: number, z: number, a = 0, b = 0, c = 0) => new THREE.BoxGeometry(x, y, z).translate(a, b, c);
const DECKING = ['#9b8f7e', '#978b7b', '#9f9382'].map(c => new THREE.Color(c)), RAILS = new THREE.Color('#d8d2c4'), PIER = new THREE.Color('#8f8a80'), GIRDER = new THREE.Color('#857a6b');
/** The sides of a piece of bridge, as corners of it: top, bottom, the two along it, and its ends. */
const SIDES = [[4, 5, 6, 7], [3, 2, 1, 0], [2, 6, 5, 1], [0, 4, 7, 3], [1, 5, 4, 0], [3, 7, 6, 2]], ALONG = SIDES.slice(0, 4), UPRIGHT = SIDES.slice(2);
/** A whole bridge, of the same pieces the physics knows. Only the railings are drawn finer: two rails on posts, just as wide and as high as what is there to bump into. */
function span(list: Plank[], ox: number, oz: number): THREE.BufferGeometry {
  const posts = (p: Plank) => Math.max(1, Math.round(p.long / 4.3)), most = list.reduce((n, p) => n + 24 * 8 + 36 + 48 * (posts(p) + 2) + 60 * p.legs.length, 100) * 3, pos = new Float32Array(most), nor = new Float32Array(most), col = new Float32Array(most); let n = 0;
  const corner = (x: number, y: number, z: number, a: number, b: number, c: number, k: THREE.Color) => { pos[n] = x; pos[n + 1] = y; pos[n + 2] = z; nor[n] = a; nor[n + 1] = b; nor[n + 2] = c; col[n] = k.r; col[n + 1] = k.g; col[n + 2] = k.b; n += 3; };
  const put = (c: Float32Array, p: Plank, k: THREE.Color, sides = ALONG) => {
    const X = p.x - ox, Y = p.y, Z = p.z - oz, face = (a: number, b: number, d: number) => {
      a *= 3; b *= 3; d *= 3; const ux = c[b] - c[a], uy = c[b + 1] - c[a + 1], uz = c[b + 2] - c[a + 2], vx = c[d] - c[a], vy = c[d + 1] - c[a + 1], vz = c[d + 2] - c[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.sqrt(x * x + y * y + z * z) || 1;
      for (const i of [a, b, d]) corner(c[i] + X, c[i + 1] + Y, c[i + 2] + Z, x / l, y / l, z / l, k);
    };
    for (const q of sides) { const [a, b, d, e] = q, more = c[a * 3 + 1] + c[d * 3 + 1] - c[b * 3 + 1] - c[e * 3 + 1]; if ((q === SIDES[1] ? -more : more) >= 0) { face(a, b, d); face(a, d, e); } else { face(b, d, e); face(b, e, a); } } // where a plank is twisted it folds outwards, as in the physics
  };
  for (const p of list) {
    const sides = p.first || p.last ? SIDES : ALONG; put(piece(p, -DECK_HALF, DECK_HALF, -SLAB, 0), p, DECKING[p.k % 3], sides); for (const o of BEAMS) put(piece(p, o - BEAM.half, o + BEAM.half, -BEAM.down, -SLAB), p, GIRDER, sides); if (p.legs.length) put(head(p), p, PIER, SIDES);
    for (const s of [-1, 1]) { if (!p.rails[s < 0 ? 0 : 1]) continue;
      const [a, b] = s < 0 ? [-RAIL.out, -RAIL.in] : [RAIL.in, RAIL.out], many = posts(p), t = 0.17 / p.long, post = (from: number, to: number) => put(piece(p, a, b, 0, RAIL.high, from, to), p, RAILS, UPRIGHT);
      for (const [low, high] of [[0.62, 0.86], [RAIL.high - 0.28, RAIL.high]]) put(piece(p, a, b, low, high), p, RAILS); for (let i = 0; i < many; i++) post((i + 0.5) / many - t, (i + 0.5) / many + t); if (p.first) post(0, t * 3); if (p.last) post(1 - t * 3, 1);
    }
    const { position: g, normal: m } = leg.attributes; for (const l of p.legs) for (let i = 0; i < g.count; i++) corner(g.getX(i) + l.x - ox, l.foot + g.getY(i) * (l.top - l.foot), g.getZ(i) + l.z - oz, m.getX(i), 0, m.getZ(i), PIER);
  }
  const g = new THREE.BufferGeometry(); for (const [name, a] of [['position', pos], ['normal', nor], ['color', col]] as [string, Float32Array][]) g.setAttribute(name, new THREE.BufferAttribute(a.subarray(0, n), 3)); g.computeBoundingSphere(); return g;
}
const leg = new THREE.CylinderGeometry(LEG.r, LEG.r, 1, 10, 1, true).translate(0, 0.5, 0).toNonIndexed();
export const postShape = mergeGeometries([new THREE.CylinderGeometry(0.2, 0.32, POLE, 7).translate(0, POLE / 2, 0), cuboid(0.24, 0.26, 3.6, 0, POLE - 1.2, 0)])!;
/** A panel of fence, one stud long before it is stretched. */
export const railShape = mergeGeometries([...[0.55, 1.05, 1.5].map(y => cuboid(1, 0.2, 0.09, 0, y, 0)), ...[-0.25, 0.25].map(x => cuboid(0.045, FENCE + 0.6, 0.24, x, FENCE / 2, -0.12))])!;
/** Someone coming from where the road starts looks along x at the board. */
export const signShape = mergeGeometries([cuboid(0.4, 6.4, 0.4, 0.3, 3.2, 0), cuboid(0.3, 2.9, 6.4, 0, 5, 0)])!; const plate = new THREE.PlaneGeometry(6, 2.6).rotateY(-Math.PI / 2).translate(-0.17, 5, 0);
function letters(land: string, place: string, far: number) {
  const c = document.createElement('canvas'); c.width = 384; c.height = 166; const g = c.getContext('2d')!, t = new THREE.CanvasTexture(c), font = "700 60px 'Barlow Semi Condensed'", draw = () => { g.fillStyle = '#f4ecd9'; g.fillRect(0, 0, 384, 166); g.strokeStyle = '#7b5f45'; g.lineWidth = 7; g.strokeRect(5, 5, 374, 156); g.fillStyle = '#2b353c'; g.textAlign = 'center';
  g.font = "700 60px 'Barlow Semi Condensed', sans-serif"; g.fillText(land, 192, 66, 350); g.font = "600 34px 'Barlow Semi Condensed', sans-serif"; g.fillText(place, 192, 108, 350); g.fillStyle = '#a8442f'; g.fillText(`${(Math.round(far / 100) * 100).toLocaleString('en')} studs`, 192, 146, 350); };
  draw(); if (!document.fonts.check(font)) void document.fonts.load(font).then(() => { draw(); t.needsUpdate = true; }); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const side = () => { const std = (color: string) => new THREE.MeshLambertMaterial({ color }); return { bridge: new THREE.MeshLambertMaterial({ vertexColors: true }), pole: std('#6d5a48'), fence: std('#a8977c'), wire: new THREE.LineBasicMaterial({ color: '#39434a', transparent: true, opacity: 0.55 }) }; };
