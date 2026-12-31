import RAPIER from '@dimforge/rapier3d-compat';
import { Build, liftNeeded } from '../src/build.ts';
import { compile } from '../src/drivetrain.ts';
import { EXAMPLES } from '../src/examples.ts';
import type { Input } from '../src/sim.ts';
import { H, Sim, idle } from '../src/sim.ts';
await RAPIER.init();
export const start = (name: string, change?: (b: Build) => void) => {
  const b = new Build(); b.load(EXAMPLES.find(e => e.name === name)!.json()); change?.(b);
  const sim = new Sim(RAPIER), m = compile(b.parts);
  sim.spawn(m, [0, liftNeeded(b.parts) + 0.02, 0]);
  const main = () => sim.pose(m.main);
  const run = (sec: number, input: Partial<Input> = {}, each?: () => void) => {
    for (let i = 0; i < sec / H; i++) { sim.step({ ...idle(), ...input }); each?.(); }
    return main();
  };
  const speed = () => { const v = sim.bodies[m.main].linvel(); return Math.hypot(v.x, v.z); };
  return { b, m, sim, run, main, speed };
};
export { RAPIER };
