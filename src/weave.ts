import { ROUND } from './round.ts';
import { rng } from './world.ts';

/**
 * Noise that comes round by itself after one trip round the world, for the land of plan.ts and terrain.ts. Every size it is asked for is 150 studs doubled or halved some times,
 * so that a power of two of them goes once round, and nothing has to be stretched. Only + - * / and square roots, so that it is the same on every computer.
 */
const MANY = 1024, A = 0.7071067811865476, B1 = 0.9238795325112867, B2 = 0.3826834323650898;
const GX = new Float64Array([1, B1, A, B2, 0, -B2, -A, -B1, -1, -B1, -A, -B2, 0, B2, A, B1]), GZ = new Float64Array([0, B2, A, B1, 1, B1, A, B2, 0, -B2, -A, -B1, -1, -B1, -A, -B2]);
export interface Weave {
  /** Smooth hills and hollows between about -1 and 1, `size` studs from one to the next. `s` picks one of many. */ noise(x: number, z: number, size: number, s: number): number;
  /** Several of them on top of each other, each half as wide and half as high as the one before. */ heap(x: number, z: number, size: number, s: number, many: number): number;
  /** A number from 0 up to 1 for each whole place. */ luck(i: number, j: number, s: number): number;
  /** Ribs that run along (`u`, `v`), a direction of length one, `size` studs apart: -1 in the grooves, 1 on the ribs. `ribs.slope` is how steeply that rises sideways, for each stud. */ ribs(x: number, z: number, u: number, v: number, size: number, s: number): number;
}
export const ribs = { slope: 0 };
export function weave(seed: number): Weave {
  const R = rng(seed), p = new Uint16Array(MANY), sx = new Uint16Array(64), sz = new Uint16Array(64); for (let i = 0; i < MANY; i++) p[i] = i; for (let i = MANY - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)), t = p[i]; p[i] = p[j]; p[j] = t; } for (let i = 0; i < 64; i++) { sx[i] = Math.floor(R() * MANY); sz[i] = Math.floor(R() * MANY); }
  const noise = (x: number, z: number, size: number, s: number) => {
    const q0 = 1 / size, e = x * q0, f = z * q0, ix = Math.floor(e), iz = Math.floor(f), a = e - ix, b = f - iz, m = (ROUND * q0 - 0.5) & (MANY - 1), u = a * a * a * (a * (a * 6 - 15) + 10), v = b * b * b * (b * (b * 6 - 15) + 10);
    const c = p[(ix & m) ^ sx[s]], d = p[((ix + 1) & m) ^ sx[s]], g = (iz & m) ^ sz[s], h = ((iz + 1) & m) ^ sz[s], k0 = p[(c + g) & 1023] & 15, k1 = p[(d + g) & 1023] & 15, k2 = p[(c + h) & 1023] & 15, k3 = p[(d + h) & 1023] & 15;
    const n0 = GX[k0] * a + GZ[k0] * b, n1 = GX[k1] * (a - 1) + GZ[k1] * b, n2 = GX[k2] * a + GZ[k2] * (b - 1), n3 = GX[k3] * (a - 1) + GZ[k3] * (b - 1), q = n0 + (n1 - n0) * u, r = n2 + (n3 - n2) * u; return (q + (r - q) * v) * 1.55;
  };
  const luck = (i: number, j: number, s: number) => (p[(p[(p[(i & 1023) ^ sx[s & 63]] + (j & 1023)) & 1023] + sz[s & 63]) & 1023] * 1024 + p[(p[((j & 1023) ^ sz[s & 63])] + (i & 1023) + 511) & 1023]) / 1048576;
  return {
    noise, luck,
    heap(x, z, size, s, many) { let sum = 0, k = 1; for (let i = 0; i < many; i++, size /= 2, k /= 2) sum += k * noise(x, z, size, s + i); return sum; },
    ribs(x, z, u, v, size, s) {
      const e = x / size, f = z / size, ix = Math.floor(e), iz = Math.floor(f), m = (ROUND / size - 1) & (MANY - 1); let sum = 0, all = 0, rise = 0;
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
        const k = p[(p[((ix + i) & m) ^ sx[s]] + (((iz + j) & m) ^ sz[s])) & 1023], a = e - ix - i, b = f - iz - j, d = 1 - a * a - b * b; if (d <= 0) continue; const w = d * d;
        const t = a * v - b * u + k / 1024, g = t - Math.floor(t + 0.5), h = g < 0 ? -g : g; sum += w * (1 - 8 * h * h * (3 - 4 * h)); rise += w * (g < 0 ? 48 : -48) * h * (1 - 2 * h); all += w; // like a cosine, but of plain numbers
      }
      ribs.slope = rise / all / size; return sum / all;
    },
  };
}
