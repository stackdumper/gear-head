import type { Machine } from './drivetrain.ts';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { short } from './round.ts';
import { Sim } from './sim.ts';
import { frame } from './world.ts';

/**
 * Another machine in the same world as the player's. It is a whole `Sim` of its own, with its own shafts, tyres, guns and joints, but it lives in the
 * physics world of its host: one step of the engine moves both, so whatever happens between them is no special case. The host goes first, and where it
 * would let the engine take its step, `advance` lets every guest work out its own forces before that.
 */
export class Guest extends Sim {
  private own = new Set<number>(); private at = { x: frame.x, z: frame.z };
  constructor(host: Sim) { super(host.R, host); this.breaks = host.breaks.beside(b => !this.mine(b)); this.rounds = 14; } // not as exact as the player's own, and a good deal cheaper
  mine(b: RAPIER_NS.RigidBody) { return this.own.has(b.handle); }

  override spawn(...a: Parameters<Sim['spawn']>) { super.spawn(...a); this.own = new Set(this.bodies.map(b => b.handle)); this.at = { x: frame.x, z: frame.z }; }
  /** Something came off. Ropes and jaws of the host stay on the part they hold. */
  override reform(m: Machine) { const again = this.host!.works.through(b => this.mine(b)); super.reform(m); again(uid => { const i = m.bodyOf.get(uid); return i === undefined ? undefined : this.bodies[i]; }); }
  /** The ground is looked after by the host. Its bodies were moved along already when places are counted from another point. */
  protected override travel() {
    const x = short(this.at.x - frame.x), z = short(this.at.z - frame.z); if (!x && !z) return; this.at = { x: frame.x, z: frame.z }; this.shiftLoads(x, z);
    for (const w of this.wheels) if (w.spot) w.spot = [w.spot[0] + x, w.spot[1], w.spot[2] + z]; this.works.shift(x, z); this.guns.recentred(x, z);
  }
  /** Takes everything of it out of the world. */
  leave() {
    this.grip.clear(); this.works.clear(); for (const s of [...this.guns.shells]) this.guns.drop(s); for (const b of this.bodies) this.world.removeRigidBody(b); // what it shot goes with it
    this.bodies = []; this.own.clear(); this.partOf.clear(); this.m = null; this.drive = null; this.wheels = []; this.engines = []; this.joints = []; this.shocks = []; this.links = [];
  }
}

/** Has these worked out along with the host from now on, in the same step. `drive` says what each is asked to do. */
export function invite(host: Sim, guests: Guest[], drive: (g: Guest) => Parameters<Sim['step']>[0]) {
  host.guests = guests; const theirs = (b: RAPIER_NS.RigidBody) => guests.some(g => g.mine(b)); host.breaks.not = guests.length ? theirs : null;
  const world = () => { host.world.step(); }; host.advance = guests.reduceRight((next, g) => () => { g.advance = next; g.step(drive(g)); }, world);
}
