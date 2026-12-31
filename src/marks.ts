import * as THREE from 'three';
import { clamp, smooth } from './math.ts';
import type { V3 } from './math.ts';
import { seeThrough } from './scenery.ts';
import { BARK, CREAM, WOOD, YELLOW, box, duck, join, mesh, orb, post, std } from './shapes.ts';
import type { Sim } from './sim.ts';
import { HALL, JOBS, POND, groundAt, inYard, rng } from './world.ts';

/** What the marks may look at: where the machine is (if one is out), and how dark it is. */
export interface Now { dt: number; time: number; sim: Sim; machine: V3 | null; dusk: number; glow: number }
interface Mark { group: THREE.Group; grown: number; tick(now: Now, grown: number): void }
/** Nothing here can be bumped into; it only shows. */
const quiet = (o: THREE.Object3D) => { o.traverse(m => { m.castShadow = m.receiveShadow = false; }); return o; };
const pop = (k: number) => { const t = clamp(k, 0, 1); return t < 1 ? 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2 : 1; };

/** Every finished errand leaves something living behind. It grows in when the delivery is made, and is simply there when a save is loaded. */
export class Marks {
  private marks = new Map<string, Mark>(); private first = true;
  constructor(scene: THREE.Object3D, sails: THREE.Object3D) {
    const add = (id: string, tick: Mark['tick']) => { const group = new THREE.Group(); group.visible = false; scene.add(group); this.marks.set(id, { group, grown: 0, tick }); return group; };
    const job = (id: string) => JOBS.find(j => j.id === id)!;
    this.picnic(add, job('picnic').to); this.sparrows(add, job('birdhouse').prop); add('bench', () => {}); this.pond(add, job('lantern').to);
    this.mill(add, sails); this.market(add, job('market').to); this.flowers(add, job('seeds').to);
    for (const m of this.marks.values()) m.group.traverse(o => { if ((o as THREE.Mesh).isMesh && !o.userData.quiet) o.castShadow = o.receiveShadow = true; });
  }
  /** How far along a mark is, from 0 to 1. */
  grown(id: string) { return this.marks.get(id)?.grown ?? 0; }

  update(now: Now, done: Set<string>) {
    for (const [id, m] of this.marks) {
      m.grown = this.first && done.has(id) ? 1 : clamp(m.grown + (done.has(id) ? now.dt * 0.5 : -now.dt * 2), 0, 1);
      m.group.visible = m.grown > 0; if (m.grown || id === 'millstone') m.tick(now, m.grown);
    }
    this.first = false;
  }

  /** A parasol, and a plate for everybody. */
  private picnic(add: (id: string, tick: Mark['tick']) => THREE.Group, [x, , z]: V3) {
    const shade = new THREE.Group(), g = add('picnic', (n, k) => { shade.scale.setScalar(Math.max(0.01, pop(k * 1.4))); shade.rotation.z = 0.1 + Math.sin(n.time * 0.9) * 0.015; });
    shade.position.set(x + 2.6, groundAt(x + 2.6, z + 3.2), z + 3.2); g.add(shade); // on the side away from the track
    mesh(post(0.09, 5, [0, 2.5, 0]), std(CREAM), shade); mesh(orb(0.18, [0, 5.1, 0]), std(YELLOW), shade);
    for (const odd of [0, 1]) mesh(join(...[0, 1, 2, 3].map(i => new THREE.ConeGeometry(2.5, 0.95, 5, 1, false, ((i * 2 + odd) * Math.PI) / 4, Math.PI / 4).translate(0, 4.6, 0))), std(odd ? CREAM : '#d9483b', { side: THREE.DoubleSide }), shade);
    const plates: THREE.BufferGeometry[] = [], bread: THREE.BufferGeometry[] = [], jam: THREE.BufferGeometry[] = [];
    for (const a of [0.5, 1.7, 2.9, 5.2]) {
      const u = x + Math.cos(a) * 2.75, w = z + Math.sin(a) * 2.75, y = groundAt(u, w) + 0.1, slice = (h: number, t: number) => post(0.27, t, [0, 0, 0], 0.27, 3).rotateY(a * 3).translate(u, y + h, w);
      plates.push(post(0.4, 0.06, [u, y + 0.03, w], 0.46, 20)); bread.push(slice(0.1, 0.08), slice(0.24, 0.08)); jam.push(slice(0.17, 0.06));
    }
    mesh(join(...plates), std('#fbf8f0', { roughness: 0.4 }), g); mesh(join(...bread), std('#e2b878'), g); mesh(join(...jam), std('#4f9d69'), g);
  }

  /** Sparrows round the bird house, wherever that ends up; one of them likes the roof better. */
  private sparrows(add: (id: string, tick: Mark['tick']) => THREE.Group, prop: number) {
    const birds: { o: THREE.Group; wings: THREE.Object3D[] }[] = [], brown = std('#9a6b45'), pale = std('#ecd9bb'), dark = std('#5d4030'), beak = std(YELLOW);
    const wing = new THREE.SphereGeometry(0.3, 10, 6).scale(0.75, 0.14, 1.25).translate(0, 0, 0.32);
    const g = add('birdhouse', (n, k) => {
      const { p } = n.sim.propPose(prop), v = n.sim.props[prop].body!.linvel(), moving = n.sim.grip.holding(prop) || Math.hypot(v.x, v.y, v.z) > 0.3;
      birds.forEach(({ o, wings }, i) => {
        const sitting = i === 0 && !moving, t = n.time * (0.75 + i * 0.09) + i * 2.1, r = 2.6 + (i % 3) * 0.9 + Math.sin(n.time * 0.6 + i) * 0.4, out = 1 + (1 - k) * 5;
        if (sitting) { o.position.set(p[0], p[1] + 1.02 + Math.max(0, Math.sin(n.time * 5)) * 0.1 * +(n.time % 5 < 1.2), p[2]); o.rotation.set(0, Math.floor(n.time / 2.6) * 2.4, 0); }
        else { o.position.set(p[0] + Math.cos(t) * r * out, p[1] + 1 + (i % 2) * 0.9 + Math.sin(n.time * 1.3 + i * 2) * 0.55 + (1 - k) * 4, p[2] - Math.sin(t) * r * out); o.rotation.set(0.35, t + Math.PI / 2, 0, 'YXZ'); }
        const flap = sitting ? -1.05 : Math.sin(n.time * 19 + i * 1.7) * 0.75 * smooth(-0.6, 0.2, Math.sin(n.time * 1.7 + i)) + 0.15; wings[0].rotation.x = -flap; wings[1].rotation.x = Math.PI + flap;
      });
    });
    for (let i = 0; i < 5; i++) {
      const o = new THREE.Group(), wings = [0, 1].map(() => mesh(wing, brown, o)); g.add(o); birds.push({ o, wings }); o.scale.setScalar(1.15);
      mesh(join(orb(0.27, [0, 0, 0]).scale(1.35, 0.95, 0.95), orb(0.2, [0.36, 0.17, 0]), box(0.4, 0.06, 0.2, [-0.48, 0.04, 0])), brown, o); mesh(orb(0.24, [0.06, -0.06, 0]).scale(1.2, 0.95, 0.9), pale, o);
      mesh(new THREE.ConeGeometry(0.06, 0.18, 6).rotateZ(-Math.PI / 2).translate(0.6, 0.15, 0), beak, o); mesh(join(orb(0.035, [0.48, 0.24, 0.13]), orb(0.035, [0.48, 0.24, -0.13])), dark, o);
    }
  }

  /** By day a little boat comes out on the pond. After dusk the light goes round. */
  private pond(add: (id: string, tick: Mark['tick']) => THREE.Group, [x, y, z]: V3) {
    const boat = new THREE.Group(), beam = new THREE.Group(), light = new THREE.MeshBasicMaterial({ color: '#ffd58a', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, vertexColors: true });
    let at = 2, speed = 0.11, way = 1;
    const g = add('lantern', (n, k) => {
      const m = n.machine, bx = POND.x + Math.cos(at) * 4.6, bz = POND.z + Math.sin(at) * 4.6, near = !!m && Math.hypot(m[0] - bx, m[2] - bz) < 8;
      if (near) way = Math.sin(Math.atan2(m![2] - POND.z, m![0] - POND.x) - at) > 0 ? -1 : 1; // sails off the other way
      speed += ((near ? 0.55 : 0.11) * way - speed) * Math.min(1, n.dt * 1.5); at += speed * n.dt;
      boat.position.set(bx, POND.level + 0.06 + Math.sin(n.time * 1.1) * 0.05, bz); boat.scale.setScalar(Math.max(0.01, pop(k))); boat.rotation.set(Math.sin(n.time * 0.9) * 0.05, Math.atan2(-Math.cos(at) * speed, -Math.sin(at) * speed), Math.sin(n.time * 1.3) * 0.04);
      beam.visible = n.dusk > 0.02; beam.rotation.y = n.time * 0.35; light.opacity = n.dusk * 0.1 * k;
    });
    g.add(boat, beam); beam.position.set(x, y + 1.7, z);
    mesh(join(box(1.9, 0.5, 1.1, [-0.2, 0.15, 0]), post(0.55, 0.5, [0.75, 0.15, 0], 0.55, 20)), std('#d9483b'), boat); mesh(join(box(2.1, 0.12, 1.24, [-0.2, 0.42, 0]), post(0.62, 0.12, [0.8, 0.42, 0], 0.62, 20)), std(CREAM), boat); mesh(post(0.07, 2.9, [0.25, 1.7, 0]), std(BARK), boat);
    const sheet = (pts: [number, number][]) => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(p => new THREE.Vector2(...p))), { depth: 0.05, bevelEnabled: false });
    mesh(sheet([[0.12, 0.8], [0.12, 3], [-1.25, 0.8]]), std('#fff8e8', { side: THREE.DoubleSide }), boat); mesh(sheet([[0.4, 0.8], [0.4, 2.6], [1.2, 0.8]]), std(YELLOW, { side: THREE.DoubleSide }), boat);
    const sailor = duck(3, 0.95); sailor.position.set(-0.75, 0.36, 0); boat.add(sailor);
    for (const s of [0, 1]) { // brightest at the lamp and gone at the far end
      const c = new THREE.CylinderGeometry(4.2, 0.5, 34, 24, 8, true).rotateZ(-Math.PI / 2).translate(18, 0, 0), p = c.attributes.position; c.setAttribute('color', new THREE.BufferAttribute(new Float32Array(p.count * 3).map((_, i) => (1 - smooth(0, 35, p.getX(Math.floor(i / 3)))) ** 1.5), 3));
      mesh(c.rotateZ(-0.04).rotateY(s * Math.PI), light, beam).userData.quiet = true;
    }
  }

  /** The sails turn, and there is flour and bread by the door. */
  private mill(add: (id: string, tick: Mark['tick']) => THREE.Group, sails: THREE.Object3D) {
    let turn = 0; const goods = new THREE.Group();
    const g = add('millstone', (n, k) => { turn += (k * (0.55 + Math.sin(n.time * 0.4) * 0.12) - turn) * Math.min(1, n.dt); sails.rotation.z -= turn * n.dt; goods.scale.setScalar(Math.max(0.01, pop(k * 1.3 - 0.3))); });
    const [x, z] = inYard(4.6, 5.7); goods.position.set(x, groundAt(x, z), z); goods.rotation.y = -0.38; g.add(goods);
    const sack = (u: number, h: number, w: number) => join(orb(0.55, [u, h + 0.5, w], 1.05), post(0.2, 0.3, [u, h + 1.1, w], 0.32, 10));
    mesh(join(sack(-0.7, 0, 0.5), sack(0.5, 0, 0.6), sack(-0.1, 0, -0.4), sack(0, 0.85, 0.3)), std('#efe3c8'), goods); mesh(join(...[[-0.7, 0, 0.5], [0.5, 0, 0.6], [-0.1, 0, -0.4], [0, 0.85, 0.3]].map(([u, h, w]) => post(0.23, 0.07, [u, h + 1.02, w]))), std('#8c6bb1'), goods);
    mesh(join(box(1.9, 0.14, 1, [2.4, 1, -0.2]), ...[-1, 1].map(s => box(0.14, 1, 0.8, [2.4 + s * 0.75, 0.5, -0.2]))), std(WOOD), goods);
    mesh(join(...[[1.8, 0], [2.4, 0.12], [3, -0.02]].map(([u, w]) => orb(0.3, [0, 0, 0]).scale(1, 0.75, 1.35).translate(u, 1.27, w - 0.2))), std('#c9853f'), goods);
  }

  /** Full counters, flags along the eaves, and lamps for the evening. */
  private market(add: (id: string, tick: Mark['tick']) => THREE.Group, [x, y, z]: V3) {
    const H = HALL, piles = new THREE.Group(), flags = new THREE.Group(), lamp = std('#fff0c8', { emissive: '#ffb84d', emissiveIntensity: 0.4 });
    const g = add('market', (n, k) => { piles.scale.setScalar(Math.max(0.01, pop(k * 1.4))); flags.children.forEach((f, i) => { f.rotation.x = Math.sin(n.time * 2.2 + i * 0.8) * 0.22; f.scale.setScalar(Math.max(0.01, pop(k * 2.4 - i * 0.07))); }); lamp.emissiveIntensity = 0.3 + n.glow * 0.7; });
    g.position.set(x, y, z); g.add(piles, flags); piles.position.y = 1.19;
    const R = rng(5), heap = (u: number, s: number, r: number, squash = 1) => [[-1, -0.6], [0, -0.6], [1, -0.6], [-0.5, 0.35], [0.5, 0.35], [0, -0.2]].map(([a, b], i) => orb(r, [u + a * r * 1.9 + R() * 0.04, r * squash + (i === 5 ? r * 1.5 : 0) + 0.12, s * (H.hz - 0.5) + b * r * 1.2], squash));
    const tray = (u: number, s: number) => box(1.5, 0.16, 0.95, [u, 0.08, s * (H.hz - 0.5)]);
    mesh(join(...[-1, 1].flatMap(s => [-2.3, 0, 2.3].map(u => tray(u, s)))), std(BARK), piles);
    mesh(join(...heap(-2.3, 1, 0.24), ...heap(2.3, -1, 0.24)), std('#d9483b', { roughness: 0.4 }), piles); mesh(join(...heap(0, 1, 0.27, 0.8), ...heap(-2.3, -1, 0.27, 0.8)), std('#e8863a'), piles); mesh(join(...heap(2.3, 1, 0.26, 0.9), ...heap(0, -1, 0.26, 0.9)), std('#7fae4d', { flatShading: true }), piles);
    const flag = new THREE.ExtrudeGeometry(new THREE.Shape([[-0.32, 0], [0.32, 0], [0, -0.7]].map(p => new THREE.Vector2(p[0], p[1]))), { depth: 0.04, bevelEnabled: false }).rotateY(Math.PI / 2), cloth = ['#d9483b', '#f2b632', '#4f9d69', '#3d7ea6'].map(c => seeThrough(std(c)));
    for (const s of [-1, 1]) for (let i = 0; i < 12; i++) { const f = mesh(flag, cloth[(i + (s > 0 ? 0 : 2)) % 4], flags), t = (i + 0.5) / 12; f.rotation.order = 'ZXY'; f.position.set(s * (H.hx + 0.58), H.roof + 0.72 - Math.sin(t * Math.PI) * 0.25, (t * 2 - 1) * H.hz); }
    for (const s of [-1, 1]) { const u = s * (H.hz - 2); mesh(join(post(0.03, 0.5, [0, H.roof - 0.25, u])), std(BARK), g); mesh(orb(0.3, [0, H.roof - 0.65, u]), lamp, g); }
  }

  /** The bare patch comes into flower, and the butterflies find it. */
  private flowers(add: (id: string, tick: Mark['tick']) => THREE.Group, [x, , z]: V3) {
    const N = 190, R = rng(17), M = new THREE.Matrix4(), S = new THREE.Vector3(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), C = new THREE.Color(), spots = Array.from({ length: N }, () => { const a = R() * 6.283, r = 3.9 + Math.sqrt(R()) * 4.6, u = x + Math.cos(a) * r, w = z + Math.sin(a) * r; return { u, w, y: groundAt(u, w) - 0.05, s: 0.95 + R() * 0.8, late: ((r - 3.9) / 4.6) * 0.6, turn: R() * 6 }; });
    const petals = join(...[0, 1, 2, 3, 4].map(i => new THREE.SphereGeometry(0.17, 8, 5).scale(1.25, 0.4, 0.8).translate(0.2, 0.86, 0).rotateY((i / 5) * Math.PI * 2))), stem = join(post(0.035, 0.85, [0, 0.42, 0], 0.03, 5), orb(0.13, [0, 0.9, 0], 0.7), new THREE.SphereGeometry(0.16, 6, 4).scale(1.4, 0.25, 0.6).translate(0.18, 0.3, 0));
    const heads = new THREE.InstancedMesh(petals, std('#ffffff'), N), stems = new THREE.InstancedMesh(stem, std('#5f9448'), N), hearts = new THREE.InstancedMesh(orb(0.13, [0, 0.94, 0], 0.7), std(YELLOW), N); let shown = -1;
    spots.forEach((_, i) => heads.setColorAt(i, C.set(['#f6c3cf', '#fff6e0', '#e4574a', '#b79adb', '#f2b632', '#f08fa8'][i % 6]))); for (const m of [heads, stems, hearts]) m.frustumCulled = false;
    const flies: { o: THREE.Group; wings: THREE.Object3D[] }[] = [], half = new THREE.CircleGeometry(0.34, 14).scale(0.8, 1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.32);
    const g = add('seeds', (n, k) => {
      if (shown !== k) { shown = k; spots.forEach((p, i) => { const s = Math.max(0.001, 0.65 * p.s * pop((k * 1.6 - p.late) / 1)); M.compose(P.set(p.u, p.y, p.w), Q.setFromAxisAngle(S.set(0, 1, 0), p.turn), S.set(s, s, s)); for (const m of [heads, stems, hearts]) m.setMatrixAt(i, M); }); for (const m of [heads, stems, hearts]) m.instanceMatrix.needsUpdate = true; }
      flies.forEach(({ o, wings }, i) => { const t = n.time * 0.42 + i * 1.9, r = 3.6 + Math.sin(t * 1.7 + i) * 2.4, u = x + Math.cos(t) * r, w = z + Math.sin(t * 1.2 + i) * r; o.scale.setScalar(Math.max(0.01, k)); o.position.set(u, groundAt(u, w) + 1.9 + Math.sin(n.time * 1.9 + i * 2) * 0.45 + Math.abs(Math.sin(n.time * 4 + i)) * 0.15, w); o.rotation.y = -t * 1.3 + i; const f = 0.35 + Math.abs(Math.sin(n.time * 8 + i)) * 0.95; wings[0].rotation.x = -f; wings[1].rotation.x = Math.PI + f; });
    });
    g.add(heads, stems, hearts);
    for (let i = 0; i < 6; i++) { const o = new THREE.Group(), m = std(['#f2b632', '#fff6e0', '#e8863a', '#8fb8e0', '#f6c3cf', '#fff6e0'][i], { side: THREE.DoubleSide }), wings = [0, 1].map(() => { const w = mesh(half, m, o); w.userData.quiet = true; return w; }); mesh(post(0.05, 0.5).rotateZ(Math.PI / 2), std('#5d4030'), o).userData.quiet = true; quiet(o); g.add(o); flies.push({ o, wings }); }
  }
}
