import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { landAt } from './land.ts';
import type { Quat } from './math.ts';
import { GORGE, POSTS, RIDGE, STONE, fromRidge, onRidge, ridgeSite, ridgeYaw, toRidge } from './ridge.ts';
import type { Sim } from './sim.ts';
import { frame } from './world.ts';
import { short } from './round.ts';

/**
 * What moves on Cogbreaker Ridge: the planks of the old bridge and the big stone, real bodies that are only there while a machine is near.
 * A plank hangs on its ropes like on a spring and leans on its neighbours. It sags under whatever lies, rolls or falls on it, and when it hangs
 * too low its ropes part. Nothing asks for the weight of the machine, so a long one that spreads it, or one that is light, gets across.
 */
export const PLANK = { /** how long one is along the bridge, half as much as it is thick, and its mass */ step: 2.5, half: 0.3, mass: 7, /** push for every stud that it sags, and what it passes on to the next ones */ stiff: 620, share: 900, damp: 40, /** it lets go when it hangs this low */ most: 0.5 };
export const PLANKS = Math.round((GORGE.v1 - GORGE.v0) / PLANK.step);
export interface Hung { body: RAPIER_NS.RigidBody; /** how high it hangs when nothing lies on it */ y: number; sag: number; broken: boolean }
const W = (1 << 16) | 0xffff, NEAR = 150, LEAVE = 240, turn = (yaw: number) => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
export class RidgeWorks {
  planks: Hung[] = []; stone: RAPIER_NS.RigidBody | null = null; /** planks that came down since somebody last looked */ news = 0; /** a machine is on the ridge or close by */ near = false; private sim: Sim; private beat = 0; private at = [0, 0];
  constructor(sim: Sim) { this.sim = sim; }
  /** What a rope or a grabber says it holds. */
  nameOf(b: RAPIER_NS.RigidBody): string | null { return this.stone?.handle === b.handle ? 'big stone' : this.planks.some(p => p.body.handle === b.handle) ? 'plank' : null; }
  /** Is this one of the iron posts that a rope goes round? */
  isPost(c: RAPIER_NS.Collider): boolean { if (!this.near) return false; const t = c.translation(), [u, v] = toRidge(t.x + frame.x, t.z + frame.z); return POSTS.some(p => Math.abs(p[0] - u) < 0.2 && Math.abs(p[1] - v) < 0.2); }
  /** Once a step, before the physics engine takes its own. */
  tick(h: number, g: number) {
    if (this.stone && (this.at[0] !== frame.x || this.at[1] !== frame.z)) this.follow();
    if (this.beat++ % 20 === 0) { const t = this.sim.bodies[this.sim.m!.main].translation(), x = t.x + frame.x, z = t.z + frame.z; this.near = onRidge(x, z, this.near ? LEAVE : NEAR); if (this.near !== !!this.stone) if (this.near) this.raise(); else this.fold(); }
    const { stiff, share, damp, most, mass } = PLANK, { planks } = this; if (!planks.length || planks.every(p => p.broken || p.body.isSleeping())) return;
    for (const p of planks) if (!p.broken) p.sag = p.y - p.body.translation().y;
    planks.forEach((p, i) => {
      if (p.broken) return; if (p.sag > most) { this.part(p); return; } let f = mass * g + stiff * p.sag - damp * p.body.linvel().y;
      for (const k of [i - 1, i + 1]) { const q = planks[k]; if (!q) f += share * p.sag; else if (!q.broken) f += share * (p.sag - q.sag); } // the ends are tied to the rock
      if (!p.body.isSleeping()) p.body.applyImpulse({ x: 0, y: f * h, z: 0 }, false);
    });
  }
  /** Everything is counted from another point now. What lies near the machine was moved along already, the rest is moved here. */
  private follow() {
    const x = short(this.at[0] - frame.x), z = short(this.at[1] - frame.z); this.at = [frame.x, frame.z];
    for (const b of [...this.planks.map(p => p.body), this.stone!]) { const t = b.translation(), [u, v] = toRidge(t.x + frame.x, t.z + frame.z); if (Math.abs(u - RIDGE.wide / 2) > 400 || Math.abs(v - RIDGE.deep / 2) > 400) b.setTranslation({ x: t.x + x, y: t.y, z: t.z + z }, false); }
  }
  /** Has anything been moved or broken here? */
  get touched(): { bridge: boolean; stone: boolean } { const t = this.stoneAt, [u, v] = t ? toRidge(t.x, t.z) : [STONE.u, STONE.v]; return { bridge: this.planks.some(p => p.broken), stone: Math.hypot(u - STONE.u, v - STONE.v) > 2 }; }
  private part(p: Hung) { p.broken = true; p.sag = 0; p.body.setEnabledTranslations(true, true, true, true); p.body.setEnabledRotations(true, true, true, true); this.news++; }
  /** Everything whole and in its place again. */
  again() { if (!this.stone) return; this.fold(); this.raise(); }
  private fold() { const { world } = this.sim; for (const p of this.planks) world.removeRigidBody(p.body); if (this.stone) world.removeRigidBody(this.stone); this.planks = []; this.stone = null; this.news = 0; }
  private raise() {
    this.at = [frame.x, frame.z]; const { R, world } = this.sim, s = ridgeSite()!, y = s.y + GORGE.h - PLANK.half;
    for (let i = 0; i < PLANKS; i++) {
      const [x, z] = fromRidge(GORGE.u, GORGE.v0 + (i + 0.5) * PLANK.step), body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x - frame.x, y, z - frame.z).setRotation(turn(ridgeYaw(0, 1))).enabledTranslations(false, true, false).lockRotations().setLinearDamping(0.2).setAngularDamping(0.5).setSleeping(true));
      world.createCollider(R.ColliderDesc.cuboid(PLANK.step / 2 - 0.05, PLANK.half, GORGE.half).setMass(PLANK.mass).setFriction(0.7).setCollisionGroups(W), body); this.planks.push({ body, y, sag: 0, broken: false });
    }
    const [x, z] = fromRidge(STONE.u, STONE.v), [a, h, b] = STONE.size; this.stone = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x - frame.x, landAt(x, z) + h + 0.15, z - frame.z).setRotation(turn(ridgeYaw(0, 1))).setAngularDamping(0.4).setLinearDamping(0.05).setSleeping(true));
    world.createCollider(R.ColliderDesc.roundCuboid(a - 0.3, h - 0.3, b - 0.3, 0.3).setMass(STONE.mass).setFriction(0.4).setCollisionGroups(W), this.stone);
  }
  /** Where the stone is, in the world's own numbers. */
  get stoneAt(): { x: number; y: number; z: number } | null { const t = this.stone?.translation(); return t ? { x: t.x + frame.x, y: t.y, z: t.z + frame.z } : null; }
}
export const quatOf = (b: RAPIER_NS.RigidBody): Quat => { const q = b.rotation(); return [q.x, q.y, q.z, q.w]; };
