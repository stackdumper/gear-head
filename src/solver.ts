/**
 * Small exact solver for symmetric positive definite systems (Cholesky).
 * Suspension arms are light things between a heavy car and the ground. Going round such joints one row at
 * a time converges slowly and feels like rubber, so machines with hinges solve all their joints at once.
 */
export class Spd {
  n: number; private L: Float64Array;
  /** `A` is row-major n*n; only its lower half is read. */
  constructor(A: Float64Array, n: number) {
    this.n = n; const L = this.L = A;
    for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
      let s = L[i * n + j];
      for (let k = 0; k < j; k++) s -= L[i * n + k] * L[j * n + k];
      L[i * n + j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j * n + j];
    }
  }
  /** Solves in place. */
  solve(b: Float64Array) {
    const { n, L } = this;
    for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i * n + k] * b[k]; b[i] = s / L[i * n + i]; }
    for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let k = i + 1; k < n; k++) s -= L[k * n + i] * b[k]; b[i] = s / L[i * n + i]; }
    return b;
  }
}
