import type { Part } from './build.ts';
import { cells, defOf, dirOf } from './build.ts';
import { Drive, compile } from './drivetrain.ts';
import { reachOf, turning } from './direction.ts';
import type { V3 } from './math.ts';

/**
 * Engines have a setting, Full or Steady. Machines saved before there was one were built with engines that slowed down by
 * themselves for a crane, a winch, a mill or a balloon, so those get Steady filled in. Wheels, propellers and shafts that turn
 * freely, such as a gearbox built for speed, get Full.
 */
export function wantsSteady(parts: Part[]): Set<number> {
  const m = compile(parts), D = new Drive(m), seat = parts.find(p => p.id === 'seat'), all = m.bodies[m.main].flatMap(cells), mid = [0, 1, 2].map(i => all.reduce((s, c) => s + c[i], 0) / (all.length || 1)) as V3;
  const works = [...m.joints.map(j => j.node).filter(n => n >= 0), ...parts.filter(p => defOf(p).prop || defOf(p).wheel).map(p => m.shaft(p.uid, 0))];
  return new Set(turning(m, D, seat ? dirOf(seat) : [1, 0, 0], mid).filter(t => !t.travels && reachOf(m, D, t.node, works).some((x, n) => Math.abs(x) > 1e-9 && works.includes(n))).map(t => t.part.uid));
}
