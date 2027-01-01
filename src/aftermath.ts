import type { Fallen } from './breaks.ts';
import type { Effects } from './effects.ts';
import type { Bang } from './guns.ts';
import { BLAST } from './guns.ts';
import type { V3 } from './math.ts';
import { clamp, qrot } from './math.ts';

/** What gunfire does to the ground, the water and to metal around it. Flames and smoke are drawn in gunview.ts. */
export function react(fx: Effects, b: Bang) {
  if (b.kind === 'blast') fx.blast(b.at, BLAST.reach * (b.size ?? 1));
  else if (b.kind === 'shot') { if (b.of !== 'machinegun' && b.of !== 'autocannon') fx.muzzle(b.at, b.dir, clamp(0.45 + b.power / 300, 0, 1)); }
  else if (b.on !== 'thing' && (!b.light || Math.random() < 0.5)) fx.impact(b.at, b.dir, clamp(b.power / (b.light ? 90 : 220), 0.05, 1), b.on === 'machine' ? 'metal' : 'ground');
}

const down = new WeakSet<Fallen>();
/** Trees and poles that have just come down flat. */
export function landed(fx: Effects, list: Fallen[]) {
  for (const f of list) {
    if (f.s.kind !== 'tree' && f.s.kind !== 'pole' || down.has(f)) continue; const up = qrot(f.q, [0, 1, 0]); if (up[1] > 0.3) continue; down.add(f);
    const flat = Math.hypot(up[0], up[2]) || 1, dir: V3 = [up[0] / flat, 0, up[2] / flat]; fx.crash(f.p, dir, f.s.kind === 'pole' ? f.s.half[1] * 2 : 8 * f.s.size, f.s.kind === 'pole' ? null : '#6d8a4a');
  }
}
