import * as THREE from 'three';
import type { Part } from './build.ts';
import { cells } from './build.ts';
import { at as land, sample } from './land.ts';
import { layLinks } from './linkview.ts';
import type { V3 } from './math.ts';
import { clamp } from './math.ts';
import type { View } from './meshes.ts';
import { makeView } from './meshes.ts';
import { Puffs } from './puffs.ts';
import { coarsen } from './robotcoarse.ts';
import type { Air } from './robotface.ts';
import { Features, paint } from './robotface.ts';
import { Likenesses } from './robotfar.ts';
import { apart, short } from './round.ts';
import { formOf, liveryOf } from './robotplan.ts';
import { RobotTracks } from './robottracks.ts';
import type { Robot, Robots } from './robots.ts';
import { hubPivot } from './sim.ts';
import { isTrack } from './track.ts';
import { Weld, loose as plain } from './weld.ts';
import { frame } from './world.ts';

const UP = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), Q1 = new THREE.Quaternion(), M = new THREE.Matrix4(), T = new THREE.Matrix4(), ONE = new THREE.Vector3(1, 1, 1);
/** What its face says about what it is up to. */
const airOf = (r: Robot): Air => {
  if (r.state === 'beaten') return 'out'; const { wits } = r; if (!r.awake) return 'calm'; if (r.gunner.mood === 'holds') return 'aims';
  switch (wits.mood) { case 'roams': return 'calm'; case 'backs': return wits.hunts ? 'cross' : 'keen'; case 'looks': case 'seeks': return 'keen'; case 'follows': case 'cheers': return 'glad'; case 'winded': return 'dizzy'; case 'flees': case 'hides': case 'lands': case 'dodges': return 'scared'; default: return wits.does === 'follows' ? 'glad' : 'cross'; }
};

/** One robot as it is drawn: the parts everybody knows from the bench, welded into one mesh, its tracks as a second one. Chains are the one thing it cannot draw yet. */
class Look {
  private views = new Map<number, View>(); private homes = new Map<number, THREE.Matrix4>(); private groups: THREE.Group[] = []; private hull = new Weld(false, THREE.FrontSide, false); private face: Features; private parts: Part[]; private scene: THREE.Scene; private version = -1; private tracks: RobotTracks | null = null; readonly robot: Robot;
  constructor(scene: THREE.Scene, robot: Robot) {
    this.scene = scene; this.robot = robot; this.parts = robot.parts; this.face = new Features(robot.plan);
    if (this.parts.some(isTrack)) this.tracks = new RobotTracks(scene);
  }
  private made = 0;
  get ready() { return this.version >= 0; }
  /** Makes as many of its parts as fit into this many milliseconds. True once it has them all. */
  grow(ms: number): boolean {
    const end = performance.now() + ms; for (; this.made < this.parts.length; this.made++) { if (performance.now() > end) return false; const p = this.parts[this.made]; if (isTrack(p)) continue; const v = makeView(p), livery = liveryOf(this.robot.plan); coarsen(v.group, v.head); paint(v.group, livery); if (v.head) paint(v.head, livery); v.group.updateMatrix(); this.homes.set(p.uid, v.group.matrix.clone()); this.views.set(p.uid, v); } return true;
  }
  /** Every piece gets a place of its own, at the start and after something came off. */
  private mount() {
    const m = this.robot.sim.m!; this.groups.forEach(g => g.removeFromParent()); this.groups = m.bodies.map(() => { const g = new THREE.Group(); this.scene.add(g); return g; });
    for (const p of m.parts) { const v = this.views.get(p.uid); if (!v) continue; const j = m.joints.find(q => q.part.uid === p.uid); this.groups[m.bodyOf.get(p.uid)!].add(v.group); if (v.head) this.groups[j ? j.b : m.bodyOf.get(p.uid)!].add(v.head); }
    for (const k of [...m.shocks, ...m.links, ...m.drives]) { const v = this.views.get(k.part.uid); if (v) this.scene.add(v.group); } for (const u of this.robot.sim.rockets.gone.keys()) { const v = this.views.get(u); if (v) v.group.visible = false; } this.tracks?.fit(m);
    const { face, mast } = formOf(this.robot.plan), on = ([x, y, z]: V3) => { const p = m.parts.find(p => !isTrack(p) && cells(p).some(c => c[0] === x && c[1] === y && c[2] === z)); return this.groups[p ? m.bodyOf.get(p.uid)! : m.main]; }; on(face.on).add(this.face.root); on([mast[0], mast[1] - 1, mast[2]]).add(this.face.extras); for (const s of this.face.soft) on(s.on).add(s.root); this.version = this.robot.version;
    for (const g of this.groups) g.updateMatrixWorld(true); if (!this.hull.mesh.parent) this.scene.add(this.hull.mesh); if (!this.hull.mesh.geometry.index) this.hull.take(plain(this.face.root, this.face.extras, ...this.face.soft.map(s => s.root), ...[...this.views.values()].flatMap(v => (v.head ? [v.group, v.head] : [v.group]))));
  }
  update(alpha: number, clock: number, me: THREE.Vector3) {
    const { sim, state } = this.robot, m = sim.m; if (!m) return; if (this.version !== this.robot.version) this.mount();
    this.groups.forEach((g, i) => { const b = sim.pose(i), a = sim.prev[i] ?? b; g.position.set(...a.p).lerp(P.set(...b.p), alpha); g.quaternion.set(...a.q).slerp(Q1.set(...b.q), alpha); });
    for (const p of m.parts) for (const s of this.views.get(p.uid)?.spinners ?? []) s.obj.rotation.x = sim.angle[m.shaft(p.uid, s.shaft)] * s.sign + s.phase;
    // Steering and the give of the tyres, as for the player's machine.
    for (const w of sim.wheels) if (w.hub) for (const [uid, hub] of m.hubOf) if (hub === w.hub) { const v = this.views.get(uid)!, c = hubPivot(w.hub); M.makeTranslation(c[0], c[1] + w.lift, c[2]).multiply(T.makeRotationAxis(UP, sim.steer * w.steerSign)).multiply(T.makeTranslation(-c[0], -c[1], -c[2])).multiply(this.homes.get(uid)!); M.decompose(v.group.position, v.group.quaternion, v.group.scale); }
    for (const k of sim.shocks) { const end = (i: number, l: V3): V3 => { const g = this.groups[i]; return P.set(...l).applyQuaternion(g.quaternion).add(g.position).toArray(); }; this.views.get(k.s.part.uid)?.shock?.lay(end(k.s.a, k.la), end(k.s.b, k.lb)); } if (m.links.length + m.drives.length) layLinks(m, this.views, sim.angle, this.groups); this.tracks?.lay(m, sim.angle, this.groups, this.views);
    const air = airOf(this.robot), head = this.face.root; head.getWorldPosition(P); const q = head.parent!.getWorldQuaternion(Q1).invert(); P.sub(me).negate().applyQuaternion(q); const looks = this.robot.stirred || P.length() < 45 && state === 'about', far = Math.hypot(P.x, P.z); this.face.look(air, looks ? Math.atan2(-P.z, P.x) : Math.sin(clock * 0.6 + this.parts.length) * 0.5, looks ? Math.atan2(P.y, far) : 0, clock, this.robot.left, this.robot.sore);
  }
  /** After the stage has put everything in its place. */
  settle() { if (this.version >= 0) this.hull.sync(true); }
  /** Where its battery is, for the smoke once it is beaten. */
  get heart(): [number, number, number] { const { parts } = this.robot.sim.m!, v = this.views.get((parts.find(p => p.id === 'battery') ?? parts.find(p => this.views.has(p.uid))!).uid)!; return v.group.getWorldPosition(P).toArray(); }
  free() { this.tracks?.free(); for (const v of this.views.values()) v.group.removeFromParent(); this.groups.forEach(g => g.removeFromParent()); this.hull.mesh.removeFromParent(); this.hull.mesh.geometry.dispose(); (this.hull.mesh.material as THREE.Material).dispose(); this.hull.mesh.customDepthMaterial?.dispose(); this.face.free(); }
}

/** How one is drawn now: smoothly, whatever worked out where it is. */
class Drawn { p = new THREE.Vector3(); q = new THREE.Quaternion(); aim = new THREE.Quaternion(); y = 0; seen = 0; went = 0; whirls = 0; /** 0 to 1: it has just come into the picture */ grown = 0; /** seconds since somebody else worked out its place */ since = 9; was = ''; off = new THREE.Vector3(); beat = Math.floor(Math.random() * 30); dust = Math.random(); smoke = Math.random(); next = 0 }
/** Further off than `FADES` they get smaller, down to nothing at `ENDS`: there they are a few dots in the haze. `DUSTY`: this far their dust is drawn. */
const FADES = 1500, ENDS = 1850, DUSTY = 1100;

/** Draws every robot in the land: the near ones part by part, the others as a likeness, and the dust behind them all. */
export class RobotView {
  private looks = new Map<Robot, Look>(); private scene: THREE.Scene; private kin: Likenesses; private drawn = new Map<Robot, Drawn>(); private dust: Puffs; private was = { x: 0, z: 0 }; private pictures = 0;
  constructor(scene: THREE.Scene) { this.scene = scene; this.kin = new Likenesses(scene); this.dust = new Puffs(scene); this.dust.mesh.visible = false; }
  settle() { for (const l of this.looks.values()) l.settle(); }
  get weights() { return this.kin.weights; }
  /** What carries it there, in the world's own numbers: the land, or a bridge that is about as high as it is. */
  private floor(x: number, z: number, near: number) { const h = sample(x, z, 5, false); return land.span < 9.5 && Math.abs(land.deck - near) < 5 ? land.deck : h; }
  /** Where a likeness belongs. */
  private place(r: Robot, d: Drawn, now: number, dt: number, far: number) {
    const ago = clamp(now - r.stamp, -0.2, 0.4), x = r.x + r.vx * ago, z = r.z + r.vz * ago; d.beat--; if (d.beat <= 0 || d.seen === 0) {
      d.beat = far < 400 ? 4 : far < 800 ? 12 : 30; const L = 3.5, c = Math.cos(r.yaw), s = -Math.sin(r.yaw), f = this.floor(x + c * L, z + s * L, r.y), b = this.floor(x - c * L, z - s * L, r.y), l = this.floor(x + s * L, z - c * L, r.y), q = this.floor(x - s * L, z + c * L, r.y), pitch = clamp(Math.atan2(f - b, 2 * L), -0.6, 0.6), roll = clamp(Math.atan2(l - q, 2 * L), -0.5, 0.5), flat = r.high > 1;
      d.aim.setFromAxisAngle(UP, r.yaw); if (!flat) d.aim.multiply(Q1.setFromAxisAngle(P.set(0, 0, 1), pitch)).multiply(Q1.setFromAxisAngle(P.set(1, 0, 0), -roll)); else d.aim.multiply(Q1.setFromAxisAngle(P.set(0, 0, 1), -0.012 * Math.hypot(r.vx, r.vz))); d.y = (f + b + l + q) / 4;
    }
    const k = d.seen === 0 ? 1 : 1 - Math.exp(-dt * 9), to = P.set(short(x - frame.x), d.y + r.stand + r.high + 0.06, short(z - frame.z)); if (d.seen === 0 || Math.hypot(d.p.x - to.x, d.p.z - to.z) > 40) d.p.copy(to); else { d.p.x = to.x; d.p.z = to.z; d.p.y += (to.y - d.p.y) * k; } d.q.slerp(d.aim, k);
  }
  /** `smokes` is told where a beaten one lies. `me`: what the player is looking at. */
  update(robots: Robots | null, alpha: number, clock: number, smokes: (r: Robot, at: [number, number, number]) => void, dt = 0, me = P, dim = 1) {
    const live = new Set(robots?.list ?? []); for (const [r, l] of this.looks) if (!r.sim.m && r.state !== 'waking' || !live.has(r)) { l.free(); this.looks.delete(r); } for (const r of this.drawn.keys()) if (!live.has(r)) this.drawn.delete(r); this.kin.clear(); if (!robots) { this.kin.done(); this.dust.clear(); this.dust.update(0, 1); this.pictures = 0; return; }
    const sx = short(this.was.x - frame.x), sz = short(this.was.z - frame.z); if (sx || sz) { this.dust.shift(sx, sz); for (const d of this.drawn.values()) { d.p.x += sx; d.p.z += sz; } this.was = { x: frame.x, z: frame.z }; }
    const now = robots.clock + (alpha - 1) / 120; this.dust.focus.copy(me); let busy = false; for (const r of robots.list) {
      if (!r.here) { continue; } let d = this.drawn.get(r); if (!d) this.drawn.set(r, d = new Drawn()); const far = apart(me.x + frame.x, me.z + frame.z, r.x, r.z); if (far > ENDS && !r.sim.m) { d.seen = 0; d.grown = 0; continue; }
      if (r.parts.length && (r.state === 'waking' || r.sim.m)) { let l = this.looks.get(r); if (!l && !busy) this.looks.set(r, l = new Look(this.scene, r)); if (l && !l.grow(busy ? 0 : 2.5)) busy = true; else if (l && r.sim.m) { l.update(alpha, clock, me); if (r.state === 'beaten') smokes(r, l.heart); } } // while it waits for the ground there is time to make it, a little in every picture
      const fast = Math.hypot(r.vx, r.vz), kind = r.state === 'beaten' || r.awake ? 'real' : 'round'; if (d.was !== kind) { if (d.was) { d.since = 0; d.off.copy(d.p); } d.was = kind; }
      if (r.sim.m) { const i = r.sim.m.main, b = r.sim.pose(i), a = r.sim.prev[i] ?? b; d.p.set(...a.p).lerp(P.set(...b.p), alpha); d.q.set(...a.q).slerp(Q1.set(...b.q), alpha); d.aim.copy(d.q); d.y = d.p.y - r.stand - r.high; d.since = 9; d.grown = 1; }
      else { this.place(r, d, now, dt, far); if (d.since < 0.8) { if (d.since === 0) d.off.sub(d.p); if (d.off.length() > 6) d.off.set(0, 0, 0); d.since += dt; d.p.addScaledVector(d.off, Math.max(0, 1 - d.since / 0.8) ** 2); } }
      d.seen = this.pictures; d.went += fast * dt; d.whirls += dt * (r.plan.kind === 'whirligig' ? 1.1 : r.kind.flies && r.high > 0.5 ? 19 : 0); d.grown = Math.min(1, d.grown + (this.pictures < 90 || far > 1000 ? dt / 1.5 : 1));
      if (!(this.looks.get(r)?.ready && r.sim.m) && this.kin.has(r.plan)) { const s = d.grown * clamp((ENDS - far) / (ENDS - FADES), 0, 1); if (s > 0.02) this.kin.put(r.plan, M.compose(d.p, d.q, P.copy(ONE).multiplyScalar(s)), d.went, d.whirls, far); }
      if (dt && far < DUSTY && r.state !== 'beaten') this.trail(r, d, fast, dt, far);
    }
    this.kin.done(); this.kin.work(3); this.pictures++; this.dust.update(dt, dim);
  }
  /** Dust behind whoever is on the move, and what comes out of chimneys: from afar that is what gives them away. */
  private trail(r: Robot, d: Drawn, fast: number, dt: number, far: number) {
    const k = clamp(fast / 22, 0, 1.3), big = r.parts.length > 40 ? 1.35 : 1; if (r.high < 1 && fast > 5 && far > 25) { d.dust -= dt * (2.2 + 5 * k) * (far > 600 ? 0.6 : 1); if (d.dust < 0) { d.dust += 1; P.set(-4, 0, (Math.random() - 0.5) * 4).applyQuaternion(d.q).add(d.p); this.dust.put('dust', P.x, d.y + 0.5, P.z, r.vx * 0.12 + Math.random() - 0.5, 0.7 + Math.random() * 0.8, r.vz * 0.12 + Math.random() - 0.5, sandy(r) ? '#e6cf9e' : '#d6c7ab', (0.9 + 1.1 * k) * big * (1 + far / 900), 2.1 + Math.random(), 0.3 + 0.35 * k, d.y); } }
    const { pipes } = formOf(r.plan); if (pipes && far < 800) { d.smoke -= dt * (r.plan.kind === 'bruiser' ? 3.4 : 1.6) * (0.5 + k); if (d.smoke < 0) { d.smoke += 1; const p = pipes[d.next++ % pipes.length]; P.set(...p).applyQuaternion(d.q).add(d.p); this.dust.put('dust', P.x, P.y, P.z, r.vx * 0.35, 2.6, r.vz * 0.35, r.plan.kind === 'bruiser' ? '#5d5a57' : '#8d8983', r.plan.kind === 'bruiser' ? 0.8 : 0.4, 2.4, r.plan.kind === 'bruiser' ? 0.75 : 0.4, -1e4); } }
  }
}
const sandy = (r: Robot) => { sample(r.x, r.z, 5, false); return land.sand > 0.4; };
