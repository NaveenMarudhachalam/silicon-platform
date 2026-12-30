import type { Complex } from "@siliconkit/spice-worker";

/**
 * Pure TypeScript Float64Array dense linear algebra core for small-signal
 * analog MNA matrices (typical N = 2..40, sub-millisecond solve time).
 * Row-major storage throughout: entry (r, c) is at index r * cols + c.
 */

export function zeros(rows: number, cols = rows): Float64Array {
  return new Float64Array(rows * cols);
}

export function identity(n: number): Float64Array {
  const I = new Float64Array(n * n);
  for (let i = 0; i < n; i++) I[i * n + i] = 1;
  return I;
}

export function matMul(
  A: Float64Array,
  B: Float64Array,
  m: number,
  k: number,
  n: number
): Float64Array {
  const C = new Float64Array(m * n);
  for (let i = 0; i < m; i++) {
    const iOff = i * k;
    const cOff = i * n;
    for (let p = 0; p < k; p++) {
      const a = A[iOff + p];
      if (a === 0) continue;
      const bOff = p * n;
      for (let j = 0; j < n; j++) {
        C[cOff + j] += a * B[bOff + j];
      }
    }
  }
  return C;
}

export function transpose(A: Float64Array, m: number, n: number): Float64Array {
  const T = new Float64Array(n * m);
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      T[j * m + i] = A[i * n + j];
    }
  }
  return T;
}

export function frobeniusNorm(A: Float64Array): number {
  let s = 0;
  for (let i = 0; i < A.length; i++) s += A[i] * A[i];
  return Math.sqrt(s);
}

/**
 * Partial-pivoting real LU factorization (in-place on copy).
 */
export interface RealLU {
  lu: Float64Array;
  piv: Int32Array;
  n: number;
  singular: boolean;
}

export function factorRealLU(A: Float64Array, n: number): RealLU {
  const lu = new Float64Array(A);
  const piv = new Int32Array(n);
  for (let i = 0; i < n; i++) piv[i] = i;

  let maxEntry = 0;
  for (let i = 0; i < lu.length; i++) {
    const v = Math.abs(lu[i]);
    if (v > maxEntry) maxEntry = v;
  }
  const eps = Math.max(maxEntry * 1e-15, 1e-30);
  let singular = false;

  for (let k = 0; k < n; k++) {
    let maxRow = k;
    let maxVal = Math.abs(lu[k * n + k]);
    for (let i = k + 1; i < n; i++) {
      const v = Math.abs(lu[i * n + k]);
      if (v > maxVal) {
        maxVal = v;
        maxRow = i;
      }
    }
    if (maxVal <= eps) {
      singular = true;
      continue;
    }
    if (maxRow !== k) {
      const tmpP = piv[k];
      piv[k] = piv[maxRow];
      piv[maxRow] = tmpP;
      for (let j = 0; j < n; j++) {
        const idx1 = k * n + j;
        const idx2 = maxRow * n + j;
        const tmp = lu[idx1];
        lu[idx1] = lu[idx2];
        lu[idx2] = tmp;
      }
    }
    const diag = lu[k * n + k];
    for (let i = k + 1; i < n; i++) {
      const mult = (lu[i * n + k] /= diag);
      if (mult === 0) continue;
      for (let j = k + 1; j < n; j++) {
        lu[i * n + j] -= mult * lu[k * n + j];
      }
    }
  }
  return { lu, piv, n, singular };
}

export function solveFactoredRealLU(fac: RealLU, b: Float64Array): Float64Array {
  const { lu, piv, n } = fac;
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = b[piv[i]];

  for (let i = 0; i < n; i++) {
    let sum = x[i];
    const rowOff = i * n;
    for (let j = 0; j < i; j++) sum -= lu[rowOff + j] * x[j];
    x[i] = sum;
  }
  for (let i = n - 1; i >= 0; i--) {
    let sum = x[i];
    const rowOff = i * n;
    for (let j = i + 1; j < n; j++) sum -= lu[rowOff + j] * x[j];
    const diag = lu[rowOff + i];
    x[i] = Math.abs(diag) > 1e-30 ? sum / diag : 0;
  }
  return x;
}

export function solveLinearReal(
  A: Float64Array,
  b: Float64Array,
  n: number
): Float64Array {
  return solveFactoredRealLU(factorRealLU(A, n), b);
}

export function invertMatrixReal(A: Float64Array, n: number): Float64Array {
  const fac = factorRealLU(A, n);
  const inv = new Float64Array(n * n);
  const e = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    e[j] = 1;
    const col = solveFactoredRealLU(fac, e);
    for (let i = 0; i < n; i++) inv[i * n + j] = col[i];
    e[j] = 0;
  }
  return inv;
}

/**
 * Partial-pivoting complex LU factorization for (G + j*w*C) x = b.
 */
export interface ComplexLU {
  lr: Float64Array;
  li: Float64Array;
  piv: Int32Array;
  n: number;
  singular: boolean;
}

export function factorComplexLU(
  Ar: Float64Array,
  Ai: Float64Array,
  n: number
): ComplexLU {
  const lr = new Float64Array(Ar);
  const li = new Float64Array(Ai);
  const piv = new Int32Array(n);
  for (let i = 0; i < n; i++) piv[i] = i;

  let maxEntry = 0;
  for (let i = 0; i < n * n; i++) {
    const v = Math.hypot(lr[i], li[i]);
    if (v > maxEntry) maxEntry = v;
  }
  const eps = Math.max(maxEntry * 1e-15, 1e-35);
  let singular = false;

  for (let k = 0; k < n; k++) {
    let maxRow = k;
    let maxMag2 = lr[k * n + k] ** 2 + li[k * n + k] ** 2;
    for (let i = k + 1; i < n; i++) {
      const idx = i * n + k;
      const m2 = lr[idx] ** 2 + li[idx] ** 2;
      if (m2 > maxMag2) {
        maxMag2 = m2;
        maxRow = i;
      }
    }
    if (Math.sqrt(maxMag2) <= eps) {
      singular = true;
      continue;
    }
    if (maxRow !== k) {
      const tmpP = piv[k];
      piv[k] = piv[maxRow];
      piv[maxRow] = tmpP;
      for (let j = 0; j < n; j++) {
        const i1 = k * n + j;
        const i2 = maxRow * n + j;
        const tr = lr[i1];
        const ti = li[i1];
        lr[i1] = lr[i2];
        li[i1] = li[i2];
        lr[i2] = tr;
        li[i2] = ti;
      }
    }
    const dr = lr[k * n + k];
    const di = li[k * n + k];
    const dDenom = dr * dr + di * di;

    for (let i = k + 1; i < n; i++) {
      const ik = i * n + k;
      const ar = lr[ik];
      const ai = li[ik];
      const mr = (ar * dr + ai * di) / dDenom;
      const mi = (ai * dr - ar * di) / dDenom;
      lr[ik] = mr;
      li[ik] = mi;
      if (mr === 0 && mi === 0) continue;
      for (let j = k + 1; j < n; j++) {
        const kj = k * n + j;
        const ij = i * n + j;
        const br = lr[kj];
        const bi = li[kj];
        lr[ij] -= mr * br - mi * bi;
        li[ij] -= mr * bi + mi * br;
      }
    }
  }
  return { lr, li, piv, n, singular };
}

export function solveFactoredComplexLU(
  fac: ComplexLU,
  br: Float64Array,
  bi: Float64Array
): { xr: Float64Array; xi: Float64Array } {
  const { lr, li, piv, n } = fac;
  const xr = new Float64Array(n);
  const xi = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    xr[i] = br[piv[i]];
    xi[i] = bi[piv[i]];
  }

  for (let i = 0; i < n; i++) {
    let sr = xr[i];
    let si = xi[i];
    const rowOff = i * n;
    for (let j = 0; j < i; j++) {
      const idx = rowOff + j;
      sr -= lr[idx] * xr[j] - li[idx] * xi[j];
      si -= lr[idx] * xi[j] + li[idx] * xr[j];
    }
    xr[i] = sr;
    xi[i] = si;
  }

  for (let i = n - 1; i >= 0; i--) {
    let sr = xr[i];
    let si = xi[i];
    const rowOff = i * n;
    for (let j = i + 1; j < n; j++) {
      const idx = rowOff + j;
      sr -= lr[idx] * xr[j] - li[idx] * xi[j];
      si -= lr[idx] * xi[j] + li[idx] * xr[j];
    }
    const dr = lr[rowOff + i];
    const di = li[rowOff + i];
    const denom = dr * dr + di * di;
    if (denom > 1e-60) {
      xr[i] = (sr * dr + si * di) / denom;
      xi[i] = (si * dr - sr * di) / denom;
    } else {
      xr[i] = 0;
      xi[i] = 0;
    }
  }
  return { xr, xi };
}

export function solveLinearComplex(
  Ar: Float64Array,
  Ai: Float64Array,
  br: Float64Array,
  bi: Float64Array,
  n: number
): { xr: Float64Array; xi: Float64Array } {
  return solveFactoredComplexLU(factorComplexLU(Ar, Ai, n), br, bi);
}

/**
 * One-sided Jacobi SVD for rectangular or square m x n matrices.
 * Works robustly for m >= n; for m < n, computes SVD of A^T and transposes.
 * Returns { U (m x m), S (min(m,n)), Vt (n x n) } with S sorted descending.
 */
export interface SvdResult {
  U: Float64Array;
  S: Float64Array;
  Vt: Float64Array;
  m: number;
  n: number;
}

export function svd(A: Float64Array, m: number, n: number): SvdResult {
  if (m === 0 || n === 0) {
    return {
      U: identity(m),
      S: new Float64Array(0),
      Vt: identity(n),
      m,
      n,
    };
  }
  if (m < n) {
    const At = transpose(A, m, n);
    const res = svd(At, n, m);
    // A = (U_t S Vt_t)^T = Vt_t^T S U_t^T
    return {
      U: transpose(res.Vt, m, m),
      S: res.S,
      Vt: transpose(res.U, n, n),
      m,
      n,
    };
  }

  // Work on W = A (m x n), V = I_n (n x n)
  const W = new Float64Array(A);
  const V = identity(n);
  const scale = frobeniusNorm(W);
  const tol = 1e-14;

  if (scale > 0) {
    const maxSweeps = 40;
    for (let sweep = 0; sweep < maxSweeps; sweep++) {
      let converged = true;
      for (let p = 0; p < n - 1; p++) {
        for (let q = p + 1; q < n; q++) {
          let app = 0;
          let aqq = 0;
          let apq = 0;
          for (let i = 0; i < m; i++) {
            const wp = W[i * n + p];
            const wq = W[i * n + q];
            app += wp * wp;
            aqq += wq * wq;
            apq += wp * wq;
          }
          if (Math.abs(apq) <= tol * Math.sqrt(app * aqq) || Math.abs(apq) <= 1e-300) {
            continue;
          }
          converged = false;
          const tau = (aqq - app) / (2 * apq);
          const t =
            tau >= 0
              ? 1 / (tau + Math.hypot(1, tau))
              : -1 / (-tau + Math.hypot(1, tau));
          const c = 1 / Math.hypot(1, t);
          const s = t * c;

          for (let i = 0; i < m; i++) {
            const ip = i * n + p;
            const iq = i * n + q;
            const wp = W[ip];
            const wq = W[iq];
            W[ip] = c * wp - s * wq;
            W[iq] = s * wp + c * wq;
          }
          for (let i = 0; i < n; i++) {
            const ip = i * n + p;
            const iq = i * n + q;
            const vp = V[ip];
            const vq = V[iq];
            V[ip] = c * vp - s * vq;
            V[iq] = s * vp + c * vq;
          }
        }
      }
      if (converged) break;
    }
  }

  // Extract column norms as singular values and sort descending
  const rawS = new Float64Array(n);
  const order = Array.from({ length: n }, (_, i) => i);
  for (let j = 0; j < n; j++) {
    let s2 = 0;
    for (let i = 0; i < m; i++) {
      const v = W[i * n + j];
      s2 += v * v;
    }
    rawS[j] = Math.sqrt(s2);
  }
  order.sort((a, b) => rawS[b] - rawS[a]);

  const S = new Float64Array(n);
  const U = new Float64Array(m * m);
  const Vt = new Float64Array(n * n);
  const sTol = Math.max((rawS[order[0]] ?? 0) * 1e-13, 1e-30);

  let validCols = 0;
  for (let k = 0; k < n; k++) {
    const src = order[k];
    const sig = rawS[src];
    S[k] = sig;
    for (let i = 0; i < n; i++) {
      Vt[k * n + i] = V[i * n + src];
    }
    if (sig > sTol) {
      for (let i = 0; i < m; i++) {
        U[i * m + k] = W[i * n + src] / sig;
      }
      validCols++;
    }
  }

  // Complete U to a full m x m orthonormal basis via modified Gram-Schmidt
  for (let k = validCols; k < m; k++) {
    let bestE = 0;
    let bestResid = -1;
    const cand = new Float64Array(m);
    for (let eIdx = 0; eIdx < m; eIdx++) {
      cand.fill(0);
      cand[eIdx] = 1;
      for (let pass = 0; pass < 2; pass++) {
        for (let j = 0; j < k; j++) {
          let dot = 0;
          for (let i = 0; i < m; i++) dot += cand[i] * U[i * m + j];
          for (let i = 0; i < m; i++) cand[i] -= dot * U[i * m + j];
        }
      }
      let norm2 = 0;
      for (let i = 0; i < m; i++) norm2 += cand[i] * cand[i];
      if (norm2 > bestResid) {
        bestResid = norm2;
        bestE = eIdx;
      }
    }
    cand.fill(0);
    cand[bestE] = 1;
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < k; j++) {
        let dot = 0;
        for (let i = 0; i < m; i++) dot += cand[i] * U[i * m + j];
        for (let i = 0; i < m; i++) cand[i] -= dot * U[i * m + j];
      }
    }
    let norm = 0;
    for (let i = 0; i < m; i++) norm += cand[i] * cand[i];
    norm = Math.sqrt(norm) || 1;
    for (let i = 0; i < m; i++) U[i * m + k] = cand[i] / norm;
  }

  return { U, S, Vt, m, n };
}

/**
 * Reduce real matrix A (n x n) in-place to upper Hessenberg form using Householder reflections.
 */
function hessenberg(H: Float64Array, n: number): void {
  const v = new Float64Array(n);
  for (let k = 0; k < n - 2; k++) {
    let norm2 = 0;
    for (let i = k + 1; i < n; i++) {
      const val = H[i * n + k];
      norm2 += val * val;
    }
    if (norm2 < 1e-30) continue;
    const norm = Math.sqrt(norm2);
    const x0 = H[(k + 1) * n + k];
    const alpha = x0 >= 0 ? -norm : norm;

    const len = n - k - 1;
    let vNorm2 = 0;
    for (let i = 0; i < len; i++) {
      v[i] = H[(k + 1 + i) * n + k];
    }
    v[0] -= alpha;
    for (let i = 0; i < len; i++) vNorm2 += v[i] * v[i];
    if (vNorm2 < 1e-30) continue;
    const beta = 2 / vNorm2;

    // Left multiply: H[k+1:, k:] -= beta * v * (v^T * H[k+1:, k:])
    for (let j = k; j < n; j++) {
      let dot = 0;
      for (let i = 0; i < len; i++) dot += v[i] * H[(k + 1 + i) * n + j];
      const s = beta * dot;
      for (let i = 0; i < len; i++) H[(k + 1 + i) * n + j] -= s * v[i];
    }
    // Right multiply: H[:, k+1:] -= beta * (H[:, k+1:] * v) * v^T
    for (let i = 0; i < n; i++) {
      let dot = 0;
      for (let j = 0; j < len; j++) dot += H[i * n + (k + 1 + j)] * v[j];
      const s = beta * dot;
      for (let j = 0; j < len; j++) H[i * n + (k + 1 + j)] -= s * v[j];
    }
    // Zero numerical dust below subdiagonal
    H[(k + 1) * n + k] = alpha;
    for (let i = k + 2; i < n; i++) H[i * n + k] = 0;
  }
}

/**
 * Compute all eigenvalues of a real n x n matrix via Hessenberg reduction
 * and the Francis implicit double-shift QR algorithm (EISPACK HQR port).
 */
export function realSchurEigenvalues(A: Float64Array, n: number): Complex[] {
  if (n === 0) return [];
  if (n === 1) return [{ real: A[0], imag: 0 }];

  // Apply simple diagonal balancing (Parlett-Reinsch) for wide frequency spans (Hz to GHz)
  const H = new Float64Array(A);
  const radix = 2;
  const sqrdx = radix * radix;
  for (let pass = 0; pass < 30; pass++) {
    let last = true;
    for (let i = 0; i < n; i++) {
      let r = 0;
      let c = 0;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        c += Math.abs(H[j * n + i]);
        r += Math.abs(H[i * n + j]);
      }
      if (c !== 0 && r !== 0) {
        let g = r / radix;
        let f = 1;
        const s = c + r;
        while (c < g) {
          f *= radix;
          c *= sqrdx;
        }
        g = r * radix;
        while (c > g) {
          f /= radix;
          c /= sqrdx;
        }
        if ((c + r) / f < 0.95 * s) {
          last = false;
          g = 1 / f;
          for (let j = 0; j < n; j++) H[i * n + j] *= g;
          for (let j = 0; j < n; j++) H[j * n + i] *= f;
        }
      }
    }
    if (last) break;
  }

  hessenberg(H, n);

  const eigs: Complex[] = [];
  let anorm = 0;
  for (let i = 0; i < n; i++) {
    for (let j = Math.max(0, i - 1); j < n; j++) {
      anorm += Math.abs(H[i * n + j]);
    }
  }
  const eps = 2.220446049250313e-16;
  let nn = n - 1;
  let t = 0;
  let totalIts = 0;

  while (nn >= 0) {
    let its = 0;
    let l: number;
    do {
      // Look for single small subdiagonal element
      for (l = nn; l >= 1; l--) {
        let s =
          Math.abs(H[(l - 1) * n + (l - 1)]) + Math.abs(H[l * n + l]);
        if (s === 0) s = anorm;
        if (Math.abs(H[l * n + (l - 1)]) <= eps * s) {
          H[l * n + (l - 1)] = 0;
          break;
        }
      }
      let x = H[nn * n + nn];
      if (l === nn) {
        // One real root found
        eigs.push({ real: x + t, imag: 0 });
        nn -= 1;
      } else {
        let y = H[(nn - 1) * n + (nn - 1)];
        let w = H[nn * n + (nn - 1)] * H[(nn - 1) * n + nn];
        if (l === nn - 1) {
          // Two roots found (real pair or complex conjugate pair)
          const p = 0.5 * (y - x);
          const q = p * p + w;
          const z = Math.sqrt(Math.abs(q));
          x += t;
          if (q >= 0) {
            const zSigned = p >= 0 ? p + z : p - z;
            eigs.push({ real: x + zSigned, imag: 0 });
            eigs.push({
              real: zSigned !== 0 ? x - w / zSigned : x + zSigned,
              imag: 0,
            });
          } else {
            eigs.push({ real: x + p, imag: z });
            eigs.push({ real: x + p, imag: -z });
          }
          nn -= 2;
        } else {
          if (its === 100 || totalIts > 60 * n) {
            // Emergency return of diagonal estimate if extreme ill-conditioning hits
            eigs.push({ real: x + t, imag: 0 });
            nn -= 1;
            break;
          }
          if (its === 10 || its === 20 || its === 40 || its === 60) {
            t += x;
            for (let i = 0; i <= nn; i++) H[i * n + i] -= x;
            const s =
              Math.abs(H[nn * n + (nn - 1)]) +
              Math.abs(H[(nn - 1) * n + (nn - 2)]);
            y = x = 0.75 * s;
            w = -0.4375 * s * s;
          }
          its += 1;
          totalIts += 1;

          // Form shift & start double-shift QR step
          let p = 0;
          let q = 0;
          let r = 0;
          let m: number;
          for (m = nn - 2; m >= l; m--) {
            const z = H[m * n + m];
            r = x - z;
            const s = y - z;
            p = (r * s - w) / H[(m + 1) * n + m] + H[m * n + (m + 1)];
            q = H[(m + 1) * n + (m + 1)] - z - r - s;
            r = H[(m + 2) * n + (m + 1)];
            const normS = Math.abs(p) + Math.abs(q) + Math.abs(r);
            p /= normS;
            q /= normS;
            r /= normS;
            if (m === l) break;
            const u =
              Math.abs(H[m * n + (m - 1)]) * (Math.abs(q) + Math.abs(r));
            const v =
              Math.abs(p) *
              (Math.abs(H[(m - 1) * n + (m - 1)]) +
                Math.abs(z) +
                Math.abs(H[(m + 1) * n + (m + 1)]));
            if (u <= eps * v) break;
          }

          for (let i = m; i <= nn - 2; i++) {
            H[(i + 2) * n + i] = 0;
            if (i !== m) H[(i + 2) * n + (i - 1)] = 0;
          }

          for (let k = m; k <= nn - 1; k++) {
            if (k !== m) {
              p = H[k * n + (k - 1)];
              q = H[(k + 1) * n + (k - 1)];
              r = k !== nn - 1 ? H[(k + 2) * n + (k - 1)] : 0;
              const xNorm = Math.abs(p) + Math.abs(q) + Math.abs(r);
              if (xNorm !== 0) {
                p /= xNorm;
                q /= xNorm;
                r /= xNorm;
              }
            }
            let s = Math.sqrt(p * p + q * q + r * r);
            if (p < 0) s = -s;
            if (s !== 0) {
              if (k === m) {
                if (l !== m) H[k * n + (k - 1)] = -H[k * n + (k - 1)];
              } else {
                const xScale =
                  Math.abs(H[k * n + (k - 1)]) +
                  Math.abs(H[(k + 1) * n + (k - 1)]) +
                  (k !== nn - 1 ? Math.abs(H[(k + 2) * n + (k - 1)]) : 0);
                H[k * n + (k - 1)] = -s * xScale;
              }
              p += s;
              const xDiv = p / s;
              const yDiv = q / s;
              const zDiv = r / s;
              q /= p;
              r /= p;

              // Row modification
              for (let j = k; j <= nn; j++) {
                let pTmp = H[k * n + j] + q * H[(k + 1) * n + j];
                if (k !== nn - 1) {
                  pTmp += r * H[(k + 2) * n + j];
                  H[(k + 2) * n + j] -= pTmp * zDiv;
                }
                H[(k + 1) * n + j] -= pTmp * yDiv;
                H[k * n + j] -= pTmp * xDiv;
              }
              // Column modification
              const mmin = Math.min(nn, k + 3);
              for (let i = l; i <= mmin; i++) {
                let pTmp = xDiv * H[i * n + k] + yDiv * H[i * n + (k + 1)];
                if (k !== nn - 1) {
                  pTmp += zDiv * H[i * n + (k + 2)];
                  H[i * n + (k + 2)] -= pTmp * r;
                }
                H[i * n + (k + 1)] -= pTmp * q;
                H[i * n + k] -= pTmp;
              }
            }
          }
        }
      }
    } while (l < nn - 1 && nn >= 0);
  }

  return eigs;
}

/**
 * Compute right eigenvector u (A u = lam u) and left eigenvector y (y^H A = lam y^H,
 * i.e. A^T conj(y) = lam conj(y)) via shifted inverse iteration.
 */
export function computeEigenPair(
  A: Float64Array,
  lambda: Complex,
  n: number
): {
  rightR: Float64Array;
  rightI: Float64Array;
  leftR: Float64Array;
  leftI: Float64Array;
} {
  const aNorm = frobeniusNorm(A) || 1;
  const shiftMag = Math.max(Math.hypot(lambda.real, lambda.imag), aNorm * 1e-6);
  const delta = shiftMag * 1e-10;

  // Build M = A - (lambda + delta) I
  const Mr = new Float64Array(n * n);
  const Mi = new Float64Array(n * n);
  const Mtr = new Float64Array(n * n);
  const Mti = new Float64Array(n * n);

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const val = A[i * n + j];
      Mr[i * n + j] = val;
      Mtr[j * n + i] = val;
    }
    const idx = i * n + i;
    Mr[idx] -= lambda.real + delta;
    Mi[idx] -= lambda.imag;
    Mtr[idx] -= lambda.real + delta;
    Mti[idx] -= -lambda.imag; // conjugate transpose shift for y^H A = lam y^H => A^T y = conj(lam) y
  }

  const facR = factorComplexLU(Mr, Mi, n);
  const facL = factorComplexLU(Mtr, Mti, n);

  const initVec = (seed: number): { vr: Float64Array; vi: Float64Array } => {
    const vr = new Float64Array(n);
    const vi = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      vr[i] = Math.sin((i + 1) * (1.73 + seed)) + 0.37 * Math.cos((i + 2) * 0.91);
      vi[i] = Math.cos((i + 1) * (2.11 + seed)) * 0.25;
    }
    return { vr, vi };
  };

  const normalize = (vr: Float64Array, vi: Float64Array) => {
    let norm2 = 0;
    for (let i = 0; i < n; i++) norm2 += vr[i] * vr[i] + vi[i] * vi[i];
    const norm = Math.sqrt(norm2) || 1;
    for (let i = 0; i < n; i++) {
      vr[i] /= norm;
      vi[i] /= norm;
    }
  };

  let { vr: ur, vi: ui } = initVec(0.3);
  for (let iter = 0; iter < 5; iter++) {
    const sol = solveFactoredComplexLU(facR, ur, ui);
    ur = sol.xr;
    ui = sol.xi;
    normalize(ur, ui);
  }

  let { vr: yr, vi: yi } = initVec(1.1);
  for (let iter = 0; iter < 5; iter++) {
    const sol = solveFactoredComplexLU(facL, yr, yi);
    yr = sol.xr;
    yi = sol.xi;
    normalize(yr, yi);
  }

  return { rightR: ur, rightI: ui, leftR: yr, leftI: yi };
}
