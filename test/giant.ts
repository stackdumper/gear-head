import type { PartSpec } from '../src/build.ts';
import { Build, mirrored, spec } from '../src/build.ts';
import { face } from '../src/examples.ts';

const x = face('x'), y = face('y'), z = face('z'), both = (p: PartSpec) => [p, mirrored(p)];
/** A carrier on five axles with four motors to every wheel, far too big for the old bench: `long` from the first axle to the last, and as wide as its wheels at `out` on both sides. */
export function giant({ long = 52, out = 18, tower = true } = {}): Build {
  const end = long / 2, list: PartSpec[] = [], row = (Y: number, from: number, to: number, first: number) => { for (let a = from, n = first; a <= to; a += n, n = 15) { n = Math.min(n, to - a + 1); for (const Z of [3, 8, 13]) list.push(...both(spec('beam', [a, Y, Z], x, { n }))); } };
  row(3, -end - 1, end + 1, 15); row(4, -end - 1, end + 1, 8);
  for (let i = 0; i < 5; i++) { const X = Math.round(-end + (long * i) / 4); // each axle: a beam right across, held by another between the two long ones
    list.push(spec('beam', [X, 2, -3], z, { n: 7 }), ...both(spec('beam', [X, 2, 4], z, { n: out - 8 })), spec('beam', [X, 5, -7], z, { n: 15 }), ...both(spec('beam', [X, 5, 8], z, { n: 6 })), ...both(spec('beam', [X, 1, out - 8], z, { n: 8 })), ...[1, 2, 3, 4].flatMap(k => both(spec('hubmotor', [X, 2, out - k], z))), ...both(spec('wheelL', [X, 2, out], z))); }
  for (const X of [-11, -9, 3, 5, 7, 9]) list.push(...both(spec('battery', [X, 5, 8], x)));
  list.push(spec('seat', [end, 3, 0], x)); if (tower) list.push(spec('beam', [0, 6, 1], y, { n: 15 }), spec('beam', [-1, 21, 1], x, { n: 3 }), spec('beam', [0, 22, 1], y, { n: 9 }));
  const b = new Build(); b.name = 'Giant'; for (const p of list) { const why = b.blocked(p); if (why) throw new Error(`${p.id} at ${p.pos}: ${why}`); b.place([p]); } return b;
}
