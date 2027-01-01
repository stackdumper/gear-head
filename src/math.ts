export type V3 = [number, number, number];
/** 3x3 integer rotation, stored as the images of the local X, Y and Z axes. */
export type Rot = [V3, V3, V3];

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const eq = (a: V3, b: V3) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
export const key = (a: V3) => `${a[0] + 0},${a[1] + 0},${a[2] + 0}`;
export const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);
/** The remainder, never below zero. */
export const mod = (a: number, n: number) => ((a % n) + n) % n;
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => { const t = (x - a) / (b - a); return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t); };

export const DIRS: V3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

/** The 24 ways to orient a part on the grid. */
export const ROTS: Rot[] = [];
for (const x of DIRS) for (const y of DIRS) if (dot(x, y) === 0) ROTS.push([x, y, cross(x, y)]);

export const apply = (r: Rot, v: V3): V3 => {
  const o: V3 = [0, 0, 0];
  for (let i = 0; i < 3; i++) o[i] = r[0][i] * v[0] + r[1][i] * v[1] + r[2][i] * v[2] + 0;
  return o;
};
export const axisOf = (d: V3): 0 | 1 | 2 => (d[0] !== 0 ? 0 : d[1] !== 0 ? 1 : 2);
/** +1 or -1: which way along its own axis a grid direction points. */
export const signOf = (d: V3) => d[0] + d[1] + d[2];
/** Closest grid direction to an arbitrary vector. */
export function dominant(v: V3): V3 {
  let b = 0;
  for (let i = 1; i < 3; i++) if (Math.abs(v[i]) > Math.abs(v[b])) b = i;
  const o: V3 = [0, 0, 0];
  o[b] = v[b] < 0 ? -1 : 1;
  return o;
}

export type Quat = [number, number, number, number];
export const qrot = (q: Quat, v: V3): V3 => { // asked for more often than anything else here, so without any lists in between
  const a = q[0], b = q[1], c = q[2], w = q[3], x = v[0], y = v[1], z = v[2], t = (b * z - c * y) * 2, u = (c * x - a * z) * 2, s = (a * y - b * x) * 2;
  return [x + t * w + (b * s - c * u), y + u * w + (c * t - a * s), z + s * w + (a * u - b * t)];
};
export const qinv = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];
export const qmul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
