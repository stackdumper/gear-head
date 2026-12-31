import * as THREE from 'three';
import type { Errands } from './errands.ts';
import type { V3 } from './math.ts';
import { clamp } from './math.ts';
import { Marks } from './marks.ts';
import { PALETTE } from './parts.ts';
import { BARK, CREAM, GREEN, WOOD, YELLOW, box, draped, duck, join, mesh, orb, post, std } from './shapes.ts';
import type { Sim } from './sim.ts';
import { hall, windmill } from './sites.ts';
import type { Job } from './world.ts';
import { HALL, JOBS, PROPS, groundAt } from './world.ts';

/** Tyres and machines excluded: only what stands in the meadow. */
const MEADOW = (2 << 16) | 1;

/** Somebody who watches from `home`. Guests only come once an errand is done; whoever has a `seat` sits down on that cargo then. */
interface Duck { o: THREE.Object3D; home: V3; look: V3; size: number; joy: number; off: THREE.Vector3; guest?: string; seat?: { job: Job; at: V3 }; sat: number }
export interface MagnetView { glow?: THREE.MeshStandardMaterial; group: THREE.Object3D }

/** Everything in the meadow that belongs to the errands: cargo, places to bring it, waiting neighbours, and signs of what a magnet can do. */
export class Neighbours {
  private group = new THREE.Group();
  private cargo: THREE.Object3D[] = []; private ducks: Duck[] = [];
  private marks: Marks; private fresh = true;
  private mats: THREE.MeshStandardMaterial[] = [];
  private arrow: THREE.Mesh; private spot: THREE.Mesh;
  private frames: THREE.LineSegments[] = []; private cables: THREE.Mesh[] = [];
  private glass = std('#fff0c8', { emissive: '#ffb84d', emissiveIntensity: 0.4 });
  private beacon = new THREE.PointLight('#ffc877', 0, 60, 1.4);
  private a = new THREE.Vector3(); private b = new THREE.Vector3(); private up = new THREE.Vector3(0, 1, 0);

  constructor(scene: THREE.Scene) {
    scene.add(this.group); this.group.add(this.beacon);
    const add = (o: THREE.Object3D) => { o.traverse(m => { m.castShadow = m.receiveShadow = true; }); this.group.add(o); return o; };
    let sails!: THREE.Object3D;
    const welcome = (color: number, size: number, home: V3, look: V3, o: Partial<Duck> = {}) => this.ducks.push({ o: add(duck(color, size)), home, look, size, joy: 0, off: new THREE.Vector3(), sat: 0, ...o });
    for (const j of JOBS) {
      const paint = std(PALETTE[j.color]), cream = std(CREAM), [x, y, z] = j.to;
      const start = mesh(draped(j.from[0], j.from[2], 1.9, 2.2, 0.07), paint); start.receiveShadow = true; this.group.add(start);
      const mat = std(PALETTE[j.color], { emissive: PALETTE[j.color], emissiveIntensity: 0 }); this.mats.push(mat);
      if (j.look === 'millstone') { const o = new THREE.Group(); sails = windmill(j, paint, o); add(o); }
      if (j.roof) { const o = new THREE.Group(); hall(j, mat, o); add(o); }
      else if (!j.stand) {
        for (const [r0, r1, m] of [[0, 2.3, cream], [2.3, j.r, mat]] as [number, number, THREE.Material][]) { const o = mesh(draped(x, z, r0, r1, 0.08), m); o.receiveShadow = true; this.group.add(o); }
      } else if (j.look === 'lantern') this.lighthouse(add, j, mat, paint, cream);
      else {
        const o = new THREE.Group(); o.position.set(x, y, z);
        mesh(join(post(2.05, j.stand + 1, [0, -j.stand / 2 - 0.55, 0], 1.88, 12), ...[0, 1, 2, 3, 4].map(k => box(1.4, 0.7, 0.6, [2.1, -j.stand + 0.1, 0]).rotateY(k * 1.26))), std(BARK, { flatShading: true }), o);
        mesh(post(1.8, 0.08, [0, -0.03, 0], 1.8, 24), std('#d9b27c'), o); mesh(new THREE.TorusGeometry(1.45, 0.09, 6, 36).rotateX(Math.PI / 2), mat, o); add(o);
      }
      const c = add(this.goods(j)); this.cargo.push(c);
      welcome(j.color, 2.1, j.duck, j.to, j.look === 'bench' ? { seat: { job: j, at: [0.1, 0.02, -0.55] } } : {});
    }
    this.marks = new Marks(this.group, sails);
    // Company, once there is something to come for.
    const by = (id: string, u: number, w: number, color: number, size: number) => { const t = JOBS.find(j => j.id === id)!.to, x = t[0] + u, z = t[2] + w; welcome(color, size, [x, id === 'market' && Math.abs(u) < HALL.hx && Math.abs(w) < HALL.hz ? t[1] - 0.12 : groundAt(x, z), z], t, { guest: id }); };
    by('picnic', -1.6, 3.6, 1, 1.15); by('picnic', 0.1, 4, 1, 1.15); by('picnic', 3.8, 0.9, 3, 1.8);
    { const j = JOBS.find(q => q.look === 'bench')!; welcome(1, 1.15, j.duck, j.to, { guest: j.id, seat: { job: j, at: [0.1, 0.02, 0.75] } }); }
    by('market', 1.6, 5.4, 0, 1.8); by('market', 2.2, 4.1, 1, 1.15); by('market', -1.8, -5.3, 3, 1.9); by('market', 6.6, -5, 2, 1.8);
    by('seeds', -4.6, 2.4, 1, 1.15); by('seeds', -4.9, 0.9, 1, 1.15);
    const tip = new THREE.MeshStandardMaterial({ color: YELLOW, emissive: '#c98500', emissiveIntensity: 0.6, roughness: 0.4, fog: false });
    this.arrow = mesh(join(new THREE.ConeGeometry(0.75, 1.1, 20).rotateX(Math.PI).translate(0, 0.55, 0), post(0.28, 0.9, [0, 1.5, 0])), tip); this.group.add(this.arrow);
    this.spot = mesh(new THREE.RingGeometry(0.75, 0.95, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: YELLOW, transparent: true, opacity: 0.85, depthWrite: false })); this.group.add(this.spot);
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), line = new THREE.LineBasicMaterial({ color: YELLOW }), steel = std('#3b4148', { roughness: 0.5 });
    for (let i = 0; i < 4; i++) { const f = new THREE.LineSegments(edges, line), c = mesh(post(0.05, 1, [0, 0.5, 0]), steel); f.visible = c.visible = false; this.frames.push(f); this.cables.push(c); this.group.add(f, c); }
  }

  private lighthouse(add: (o: THREE.Object3D) => void, j: Job, mat: THREE.Material, paint: THREE.Material, cream: THREE.Material) {
    const o = new THREE.Group(), H = j.stand; o.position.set(...j.to);
    const at = (h: number) => 2.45 - (h / H) * 0.75, slice = (a: number, b: number) => post(at(a), b - a, [0, (a + b) / 2 - H, 0], at(b), 28);
    mesh(join(slice(-1, 1.6), slice(3.2, 4.8), slice(6.4, H - 0.4)), cream, o); mesh(join(slice(1.6, 3.2), slice(4.8, 6.4)), std('#d9483b'), o);
    mesh(post(3.5, 0.4, [0, -0.2, 0], 3.5, 32), std(WOOD), o); mesh(new THREE.TorusGeometry(2.3, 0.1, 6, 40).rotateX(Math.PI / 2), mat, o);
    mesh(join(...Array.from({ length: 16 }, (_, i) => box(0.12, 0.7, 0.12, [3.38, 0.35, 0]).rotateY((i / 16) * Math.PI * 2)), new THREE.TorusGeometry(3.38, 0.08, 6, 48).rotateX(Math.PI / 2).translate(0, 0.72, 0).toNonIndexed()), paint, o);
    const door = join(box(0.2, 1.9, 1.1, [2.36, 0.9 - H, 0]), post(0.55, 0.2, [0, 0, 0]).rotateZ(Math.PI / 2).translate(2.36, 1.85 - H, 0)); mesh(door.rotateY(0.9), std('#6b4c37'), o);
    mesh(join(...[2.7, 5.2].map((h, i) => box(0.2, 0.8, 0.6, [at(h) - 0.02, h - H, 0]).rotateY(0.9 + i * 0.7))), std('#3d7ea6', { roughness: 0.3 }), o);
    add(o); this.beacon.position.set(j.to[0], j.to[1] + 1.6, j.to[2]);
  }

  private goods(j: Job) {
    const o = new THREE.Group(), [x, y, z] = j.size, wood = std(WOOD), dark = std(BARK), paint = std(PALETTE[j.color]), cream = std(CREAM);
    if (j.look === 'basket') {
      mesh(join(box(x * 2, 0.75, z * 2, [0, -y + 0.375, 0]), ...[0.15, 0.4, 0.65].map(h => box(x * 2 + 0.08, 0.08, z * 2 + 0.08, [0, -y + h, 0]))), wood, o);
      mesh(join(...[-0.5, 0, 0.5].map(k => box(0.27, 0.06, z * 2 + 0.12, [k, -y + 0.79, 0]))), paint, o); mesh(box(x * 2 + 0.1, 0.05, z * 2 + 0.1, [0, -y + 0.78, 0]), cream, o);
      mesh(new THREE.TorusGeometry(0.62, 0.06, 8, 24, Math.PI).scale(1, 0.62, 1).translate(0, y - 0.45, 0), dark, o);
    } else if (j.look === 'birdhouse') {
      mesh(box(x * 1.6, 1, z * 1.6, [0, -y + 0.5, 0]), cream, o);
      const gable = new THREE.Shape(); gable.moveTo(-x * 0.8, 0); gable.lineTo(x * 0.8, 0); gable.lineTo(0, 0.5); mesh(new THREE.ExtrudeGeometry(gable, { depth: z * 1.6, bevelEnabled: false }).translate(0, -y + 1, -z * 0.8), cream, o);
      mesh(join(...[-1, 1].map(s => box(1, 0.1, z * 2, [0, 0, 0]).rotateZ(-s * 0.72).translate(s * 0.36, y - 0.36, 0))), paint, o);
      mesh(join(post(0.24, 0.06, [0, 0, 0]).rotateX(Math.PI / 2).translate(0, -y + 0.65, z * 0.8), post(0.05, 0.3, [0, 0, 0]).rotateX(Math.PI / 2).translate(0, -y + 0.28, z * 0.9)), dark, o);
    } else if (j.look === 'bench') {
      mesh(join(...[-0.5, -0.1, 0.3].map(k => box(0.34, 0.12, z * 2, [k + 0.18, -0.05, 0])), ...[0.3, 0.6].map(h => box(0.1, 0.24, z * 2, [-0.62, h, 0]))), paint, o);
      mesh(join(...[-1, 1].flatMap(s => [box(0.16, 0.7, 0.16, [0.55, -y + 0.35, s * 1.25]), box(0.16, y * 2, 0.16, [-0.7, 0, s * 1.25]), box(1.3, 0.12, 0.14, [-0.06, 0.3, s * 1.25]), box(0.12, 0.4, 0.12, [0.55, 0.12, s * 1.25])])), dark, o);
    } else if (j.look === 'millstone') {
      const disc = new THREE.Shape().absarc(0, 0, x, 0, Math.PI * 2); disc.holes.push(new THREE.Path().absarc(0, 0, 0.34, 0, Math.PI * 2, true));
      mesh(new THREE.ExtrudeGeometry(disc, { depth: y * 2 - 0.12, bevelSize: 0.06, bevelThickness: 0.06, bevelOffset: -0.06, bevelSegments: 2, curveSegments: 28 }).rotateX(-Math.PI / 2).translate(0, -y + 0.06, 0), std('#b9b2a4'), o);
      mesh(join(...[-1, 1].flatMap(s => Array.from({ length: 10 }, (_, k) => box(x - 0.62, 0.03, 0.09, [x / 2 + 0.22, s * y, 0]).rotateY((k / 10) * Math.PI * 2)))), std('#8b8578'), o); mesh(new THREE.TorusGeometry(x - 0.02, 0.06, 6, 40).rotateX(Math.PI / 2), paint, o);
    } else if (j.look === 'apples') {
      mesh(join(box(x * 2 - 0.1, 0.1, z * 2 - 0.1, [0, -y + 0.05, 0]), ...[-1, 1].flatMap(s => [0.22, 0.62].flatMap(h => [box(x * 2, 0.3, 0.1, [0, -y + h, s * (z - 0.05)]), box(0.1, 0.3, z * 2, [s * (x - 0.05), -y + h, 0])]))), wood, o); mesh(join(...[-1, 1].flatMap(s => [-1, 1].map(t => box(0.16, 0.86, 0.16, [s * (x - 0.12), -y + 0.43, t * (z - 0.12)])))), dark, o);
      const at = [-0.42, 0, 0.42].flatMap(u => [-0.42, 0, 0.42].map(w => [u, w])); mesh(join(...at.map(([u, w], k) => orb(0.23, [u, y - 0.32 + (k === 4 ? 0.12 : 0), w]))), std('#d9483b', { roughness: 0.4 }), o); mesh(join(...at.map(([u, w], k) => box(0.12, 0.04, 0.06, [u + 0.05, y - 0.08 + (k === 4 ? 0.12 : 0), w]))), std('#4f9d69'), o);
    } else if (j.look === 'seeds') {
      mesh(join(box(x * 2, 0.42, 0.1, [0, -y + 0.21, z - 0.05]), box(x * 2, 0.42, 0.1, [0, -y + 0.21, 0.05 - z]), box(0.1, 0.42, z * 2, [x - 0.05, -y + 0.21, 0]), box(0.1, 0.42, z * 2, [0.05 - x, -y + 0.21, 0])), paint, o); mesh(box(x * 2 - 0.15, 0.32, z * 2 - 0.15, [0, -y + 0.17, 0]), std('#6b4c37'), o);
      const at = [-0.5, 0, 0.5].flatMap(u => [-0.28, 0.28].map(w => [u, w])); mesh(join(...at.map(([u, w]) => post(0.03, 0.4, [u, -y + 0.5, w])), ...at.flatMap(([u, w], k) => [0, 1].map(s => new THREE.SphereGeometry(0.15, 8, 5).scale(1.2, 0.35, 0.7).translate(0.13, 0, 0).rotateZ(0.4).rotateY(k + s * Math.PI).translate(u, -y + 0.66, w)))), std('#6fae4b'), o); mesh(join(...at.slice(0, 5).map(([u, w]) => orb(0.08, [u, -y + 0.76, w]))), std('#f6c3cf'), o);
    } else {
      mesh(join(post(0.62, 0.2, [0, -y + 0.1, 0], 0.55, 8), post(0.55, 0.12, [0, y - 0.52, 0], 0.62, 8), new THREE.ConeGeometry(0.64, 0.4, 8).translate(0, y - 0.26, 0), ...[0, 1, 2, 3].map(k => box(0.08, 1.1, 0.08, [0.46, -0.15, 0]).rotateY((k * Math.PI) / 2))), std('#3b4148', { roughness: 0.5, metalness: 0.3 }), o);
      mesh(post(0.36, 1, [0, -0.15, 0], 0.36, 12), this.glass, o); mesh(new THREE.TorusGeometry(0.14, 0.04, 6, 16).translate(0, y - 0.12, 0), std('#d9a441', { metalness: 0.6, roughness: 0.3 }), o);
    }
    return o;
  }

  cheer(i: number) { for (const [k, d] of this.ducks.entries()) if (k === i || d.guest === JOBS[i].id) d.joy = 6; }

  update(dt: number, time: number, sim: Sim, errands: Errands, driving: boolean, view: (uid: number) => MagnetView | undefined, eye: THREE.Vector3, glow: number, dusk: number) {
    JOBS.forEach((j, i) => { const { p, q } = sim.propPose(j.prop); this.cargo[i].position.set(...p); this.cargo[i].quaternion.set(...q); });
    const goal = driving ? errands.goal(sim) : null, lit = errands.done.has('lantern');
    this.glass.emissiveIntensity = lit ? 0.6 + glow * 1.2 : 0.4; this.beacon.intensity = lit ? dusk * 260 : 0;

    // Neighbours watch whoever comes by, step out of the way, and hop when their delivery arrives.
    const near = driving && sim.bodies.length ? sim.pose(sim.m!.main).p : null;
    this.marks.update({ dt, time, sim, machine: near, dusk, glow }, errands.done);
    for (const d of this.ducks) {
      const [x, y, z] = d.home, come = d.guest ? this.marks.grown(d.guest) : 1; let look = d.look; d.o.visible = come > 0; if (!come) continue;
      this.a.set(0, 0, 0);
      if (near) { const dx = x - near[0], dz = z - near[2], l = Math.hypot(dx, dz); if (l < 30) look = near; if (l < 9) this.a.set(dx / (l || 1), 0, dz / (l || 1)).multiplyScalar(9 - l); }
      d.off.lerp(this.a, Math.min(1, dt * 5)); d.joy = Math.max(0, d.joy - dt);
      const walking = d.off.lengthSq() > 0.05 && this.a.distanceTo(d.off) > 0.2, px = x + d.off.x, pz = z + d.off.z, hop = d.joy ? Math.abs(Math.sin(time * 8)) * 0.9 : walking ? Math.abs(Math.sin(time * 12)) * 0.25 : Math.max(0, Math.sin(time * 1.7 + x)) * 0.05;
      d.o.position.set(px, (d.off.lengthSq() > 0.01 ? Math.max(groundAt(px, pz), d.off.lengthSq() < 9 ? y : -99) : y) + 0.14 + hop, pz); d.o.scale.setScalar(d.size * clamp(come * 1.5, 0.01, 1));
      let want = Math.atan2(-(look[2] - pz), look[0] - px), still = false;
      if (d.seat) { // on the bench, unless it is being moved, lies on its back or somebody drives right up to it
        const { job, at } = d.seat, { p, q } = sim.propPose(job.prop), Q = new THREE.Quaternion(...q), level = this.b.set(0, 1, 0).applyQuaternion(Q).y > 0.9, busy = sim.grip.holding(job.prop) || (near && Math.hypot(near[0] - p[0], near[2] - p[2]) < 6.5);
        still = errands.done.has(job.id) && !d.joy && level && !busy; d.sat = clamp(d.sat + (still ? dt : -dt) * 1.8, 0, 1); if (this.fresh && still) d.sat = 1;
        if (d.sat) { const k = d.sat * d.sat * (3 - 2 * d.sat); this.b.set(...at).applyQuaternion(Q).add(this.a.set(...p)); d.o.position.lerp(this.b, k); d.o.position.y += Math.sin(k * Math.PI) * 1.2; if (k > 0.5) { this.b.set(1, 0, 0).applyQuaternion(Q); want = Math.atan2(-this.b.z, this.b.x) + Math.sin(time * 0.4 + d.size) * 0.25; } }
      }
      d.o.rotation.y += Math.atan2(Math.sin(want - d.o.rotation.y), Math.cos(want - d.o.rotation.y)) * Math.min(1, dt * 4);
    }
    this.fresh = false;

    // One arrow, over whatever comes next.
    this.arrow.visible = !!goal && goal.stage !== 'letgo';
    if (goal) {
      const lift = goal.stage === 'bring' && goal.job.roof ? goal.job.roof + 2 : goal.stage === 'collect' ? goal.job.size[1] + 1.4 : 2.6 + goal.job.size[1], k = clamp(eye.distanceTo(this.a.set(...goal.at)) / 34, 1, 4);
      this.arrow.position.set(goal.at[0], goal.at[1] + lift * Math.sqrt(k) + Math.sin(time * 3) * 0.25 * k, goal.at[2]); this.arrow.scale.setScalar(k); this.arrow.rotation.y = time;
    }
    this.mats.forEach((m, i) => { m.emissiveIntensity = goal?.index === i && goal.stage === 'letgo' ? 0.45 + Math.sin(time * 6) * 0.25 : goal?.index === i && goal.stage === 'bring' ? 0.15 : 0; });

    // What the magnets are doing: grey when idle, yellow with a frame round anything in reach, green while holding.
    const { grip } = sim, reach = driving ? grip.reach() : []; let hang: THREE.Vector3 | null = null, drop = 0;
    this.frames.forEach((f, i) => {
      const r = reach[i]; f.visible = !!r; if (!r) return;
      const { p, q } = sim.propPose(r.prop), d = PROPS[r.prop], s = d.shape === 'ball' ? [d.size[0], d.size[0], d.size[0]] : d.shape === 'cyl' ? [d.size[0], d.size[1], d.size[0]] : d.size, w = 2.12 + Math.sin(time * 6) * 0.05;
      f.position.set(...p); f.quaternion.set(...q); f.scale.set(s[0] * w, s[1] * w, s[2] * w);
    });
    this.cables.forEach(c => { c.visible = false; });
    if (driving) grip.magnets.forEach((m, i) => {
      const v = view(m.part.uid); if (!v) return;
      const h = grip.heldBy(m), can = reach.some(r => r.mag === m);
      if (v.glow) { const c = h ? GREEN : can ? YELLOW : '#8d979c'; v.glow.color.set(c); v.glow.emissive.set(c); v.glow.emissiveIntensity = h ? 0.9 : can ? 0.7 + Math.sin(time * 8) * 0.4 : 0.05; }
      v.group.updateWorldMatrix(true, false); const from = v.group.localToWorld(this.a.set(0.5, 0, 0));
      if (!m.hang) return;
      if (h && this.cables[i]) {
        const { p, q } = sim.propPose(h.prop), c = this.cables[i], ext = 1 - 0.4 / Math.hypot(...h.at), Q = new THREE.Quaternion(...q);
        this.b.set(...h.at).multiplyScalar(ext).applyQuaternion(Q).add(new THREE.Vector3(...p)); c.visible = true; c.position.copy(from);
        const d = this.b.clone().sub(from); c.scale.set(1, d.length(), 1); c.quaternion.setFromUnitVectors(this.up, d.normalize()); drop = PROPS[h.prop].size[1];
      }
      if (!hang) hang = (h ? this.b : from).clone();
    });
    // A ring on the ground straight below a dangling magnet, to judge where things will land.
    const from = hang as THREE.Vector3 | null, hit = from && sim.world.castRayAndGetNormal(new sim.R.Ray({ x: from.x, y: from.y - 0.1, z: from.z }, { x: 0, y: -1, z: 0 }), 80, true, undefined, MEADOW);
    this.spot.visible = !!hit && hit.timeOfImpact > drop * 2 + 0.4;
    if (hit && from) { this.spot.position.set(from.x, from.y - hit.timeOfImpact, from.z); this.spot.quaternion.setFromUnitVectors(this.up, this.a.set(hit.normal.x, hit.normal.y, hit.normal.z)); this.spot.translateY(0.12); }
  }
}
