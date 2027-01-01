/**
 * Small exact solver for symmetric positive definite systems (Cholesky).
 * Suspension arms are light things between a heavy car and the ground. Going round such joints one row at
 * a time converges slowly and feels like rubber, so machines with hinges solve all their joints at once.
 */
export class Spd {
  n: number; private L: Float64Array; /** the same turned over, so that both ways run straight through memory */ private U: Float64Array; /** the first and the last place in each row that is not zero: most joints have nothing to do with most others */ private from: Int32Array; private to: Int32Array;
  /** `A` is row-major n*n; only its lower half is read. */
  constructor(A: Float64Array, n: number) {
    this.n = n; const L = this.L = A, from = this.from = new Int32Array(n), to = this.to = new Int32Array(n), U = this.U = new Float64Array(n * n);
    for (let i = 0; i < n; i++) {
      const I = i * n; let first = 0; while (first < i && L[I + first] === 0) first++; from[i] = first;
      for (let j = first; j <= i; j++) {
        const J = j * n; let s = L[I + j];
        for (let k = Math.max(first, from[j]); k < j; k++) s -= L[I + k] * L[J + k];
        L[I + j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[J + j];
      }
      for (let j = first; j <= i; j++) if (L[I + j] !== 0) { U[j * n + i] = L[I + j]; to[j] = i; }
    }
  }
  /** Solves in place. */
  solve(b: Float64Array) {
    const { n, L, U, from, to } = this;
    for (let i = 0; i < n; i++) { const I = i * n; let s = b[i]; for (let k = from[i]; k < i; k++) s -= L[I + k] * b[k]; b[i] = s / L[I + i]; }
    for (let i = n - 1; i >= 0; i--) { const I = i * n, end = to[i]; let s = b[i]; for (let k = i + 1; k <= end; k++) s -= U[I + k] * b[k]; b[i] = s / L[I + i]; }
    return b;
  }
}
