import { invertMatrixReal, matMul, svd, transpose } from "./linalg.js";

/**
 * Result of reducing a generalized matrix pencil (G + lambda * C) v = 0
 * into a standard non-singular state-space eigenvalue problem A u = lambda u.
 *
 * Right generalized eigenvector: v = liftRight * u        (size n x r)
 * Left generalized eigenvector:  w^H = y^H * liftLeft     (size r x n)
 * Satisfies: w^H (G + lambda C) v = 0 and A = -C_red^-1 G_red.
 */
export interface DeflatedStateSpace {
  /** Number of finite dynamic states (rank after algebraic elimination). */
  dimension: number;
  /** Original pencil dimension n. */
  origDimension: number;
  /** Reduced state matrix A (dimension x dimension, row-major). */
  A: Float64Array;
  /** Right eigenvector lifting map (origDimension x dimension, row-major). */
  liftRight: Float64Array;
  /** Left eigenvector lifting map (dimension x origDimension, row-major). */
  liftLeft: Float64Array;
  /** Number of deflation passes executed. */
  passes: number;
}

function sliceMat(
  M: Float64Array,
  cols: number,
  r0: number,
  r1: number,
  c0: number,
  c1: number
): Float64Array {
  const rows = r1 - r0;
  const outCols = c1 - c0;
  const out = new Float64Array(rows * outCols);
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < outCols; j++) {
      out[i * outCols + j] = M[(r0 + i) * cols + (c0 + j)];
    }
  }
  return out;
}

function identity(n: number): Float64Array {
  const I = new Float64Array(n * n);
  for (let i = 0; i < n; i++) I[i * n + i] = 1;
  return I;
}

/**
 * Recursive SVD staircase matrix-pencil deflation for (G + s * C) v = 0.
 *
 * Handles BOTH:
 * - Index-1 singular C pencils (standard nodal MNA with resistive/algebraic nodes)
 * - Index-2+ singular pencils (Rosenbrock augmented pencils for transmission zeros!)
 *
 * Eliminates all infinite/spurious eigenvalues cleanly without NaN or Inf.
 */
export function deflateMatrixPencil(
  G_in: Float64Array,
  C_in: Float64Array,
  n: number
): DeflatedStateSpace {
  if (n === 0) {
    return {
      dimension: 0,
      origDimension: 0,
      A: new Float64Array(0),
      liftRight: new Float64Array(0),
      liftLeft: new Float64Array(0),
      passes: 0,
    };
  }

  let curN = n;
  let G: Float64Array = new Float64Array(G_in);
  let C: Float64Array = new Float64Array(C_in);

  // Track cumulative linear maps back to original coordinates:
  //   v_orig = R_acc * v_cur      (n x curN)
  //   w_orig^H = w_cur^H * L_acc  (curN x n)
  let R_acc: Float64Array = identity(n);
  let L_acc: Float64Array = identity(n);

  let passes = 0;
  const maxPasses = n + 4;

  // Estimate overall scale of C and G for relative rank tolerances
  let cMaxScale = 0;
  let gMaxScale = 0;
  for (let i = 0; i < G.length; i++) {
    const gc = Math.abs(G[i]);
    const cc = Math.abs(C[i]);
    if (gc > gMaxScale) gMaxScale = gc;
    if (cc > cMaxScale) cMaxScale = cc;
  }

  // Frequency balancing factor: scale C by omega_s ~ gMaxScale / cMaxScale so
  // dimensionless pencil (G + mu * (omega_s * C)) stays superbly conditioned
  // across femtofarad caps and millimho conductances!
  const omegaScale =
    cMaxScale > 0 && gMaxScale > 0 ? gMaxScale / cMaxScale : 1;
  if (omegaScale !== 1) {
    for (let i = 0; i < C.length; i++) C[i] *= omegaScale;
  }

  while (curN > 0 && passes < maxPasses) {
    passes += 1;

    // 1. SVD of current C: C = U * diag(S) * Vt
    const { U, S, Vt } = svd(C, curN, curN);
    const sMax = S[0] ?? 0;
    if (sMax <= 1e-22) {
      return {
        dimension: 0,
        origDimension: n,
        A: new Float64Array(0),
        liftRight: new Float64Array(0),
        liftLeft: new Float64Array(0),
        passes,
      };
    }

    const cTol = Math.max(sMax * 1e-10, 1e-22);
    let r = 0;
    while (r < curN && S[r] > cTol) r++;

    // Transform pencil into C-SVD coordinates:
    //   G_t = U^T * G * V,  C_t = diag(S_1..S_r, 0..0)
    const Ut = transpose(U, curN, curN);
    const V = transpose(Vt, curN, curN);
    const Gt = matMul(matMul(Ut, G, curN, curN, curN), V, curN, curN, curN);

    // Update cumulative coordinate maps:
    //   v_cur = V * v_t   => R_acc <- R_acc * V
    //   w_t^H = w_cur^H U => w_orig^H = w_t^H (U^T * L_acc)
    R_acc = matMul(R_acc, V, n, curN, curN);
    L_acc = matMul(Ut, L_acc, curN, curN, n);

    if (r === curN) {
      // Full-rank C! Build A = -omegaScale * S^-1 * Gt
      const A = new Float64Array(r * r);
      const liftLeft = new Float64Array(r * n);
      for (let i = 0; i < r; i++) {
        const invSi = 1 / S[i];
        const rowFactor = -omegaScale * invSi;
        for (let j = 0; j < r; j++) {
          A[i * r + j] = rowFactor * Gt[i * r + j];
        }
        // w^H (G + s C) v = 0 => y^H (L_acc) corresponds to scaled left map
        for (let j = 0; j < n; j++) {
          liftLeft[i * n + j] = L_acc[i * n + j] * invSi;
        }
      }
      return {
        dimension: r,
        origDimension: n,
        A,
        liftRight: R_acc,
        liftLeft,
        passes,
      };
    }

    // Partition algebraic block (bottom-right m x m, where m = curN - r)
    const m = curN - r;
    const G11 = sliceMat(Gt, curN, 0, r, 0, r);
    const G12 = sliceMat(Gt, curN, 0, r, r, curN);
    const G21 = sliceMat(Gt, curN, r, curN, 0, r);
    const G22 = sliceMat(Gt, curN, r, curN, r, curN);

    const g22Svd = svd(G22, m, m);
    const gNorm = Math.max(gMaxScale, 1e-22);
    const gTol = Math.max((g22Svd.S[0] ?? 0) * 1e-10, gNorm * 1e-11);
    let q = 0;
    while (q < m && g22Svd.S[q] > gTol) q++;

    if (q === m) {
      // Index-1 Schur complement elimination!
      // Algebraic constraint: G21 x1 + G22 x2 = 0 => x2 = -G22^-1 G21 x1
      const G22Inv = invertMatrixReal(G22, m);
      const negG22InvG21 = matMul(G22Inv, G21, m, m, r);
      for (let i = 0; i < negG22InvG21.length; i++) negG22InvG21[i] = -negG22InvG21[i];

      // G_red = G11 + G12 * (-G22^-1 G21)
      const G12X = matMul(G12, negG22InvG21, r, m, r);
      const Gred = new Float64Array(r * r);
      for (let i = 0; i < r * r; i++) Gred[i] = G11[i] + G12X[i];

      // A = -omegaScale * S_1^-1 * Gred
      const A = new Float64Array(r * r);
      for (let i = 0; i < r; i++) {
        const factor = -omegaScale / S[i];
        for (let j = 0; j < r; j++) {
          A[i * r + j] = factor * Gred[i * r + j];
        }
      }

      // Lift right: v_t = [I_r; -G22^-1 G21] u  => L_R = R_acc[:,0:r] + R_acc[:,r:curN]*(-G22^-1 G21)
      const R1 = sliceMat(R_acc, curN, 0, n, 0, r);
      const R2 = sliceMat(R_acc, curN, 0, n, r, curN);
      const R2X = matMul(R2, negG22InvG21, n, m, r);
      const liftRight = new Float64Array(n * r);
      for (let i = 0; i < n * r; i++) liftRight[i] = R1[i] + R2X[i];

      // Lift left: w_t^H = y^H S_1^-1 [I_r, -G12 G22^-1]
      const negG12G22Inv = matMul(G12, G22Inv, r, m, m);
      for (let i = 0; i < negG12G22Inv.length; i++) {
        negG12G22Inv[i] = -negG12G22Inv[i];
      }
      const L1 = sliceMat(L_acc, n, 0, r, 0, n);
      const L2 = sliceMat(L_acc, n, r, curN, 0, n);
      const L2X = matMul(negG12G22Inv, L2, r, m, n);
      const liftLeft = new Float64Array(r * n);
      for (let i = 0; i < r; i++) {
        const invSi = 1 / S[i];
        for (let j = 0; j < n; j++) {
          liftLeft[i * n + j] = invSi * (L1[i * n + j] + L2X[i * n + j]);
        }
      }

      return {
        dimension: r,
        origDimension: n,
        A,
        liftRight,
        liftLeft,
        passes,
      };
    }

    // Index-2+ deflation (classic Van Dooren / Rosenbrock staircase step)!
    // G22 is rank-deficient with rank q < m.
    // Apply P^T from left and Q from right to bottom block so G22 = diag(Sig_q, 0).
    const Pt = transpose(g22Svd.U, m, m);
    const Q = transpose(g22Svd.Vt, m, m);

    const G12Q = matMul(G12, Q, r, m, m);
    const PtG21 = matMul(Pt, G21, m, m, r);

    // Update R_acc[:, r:curN] and L_acc[r:curN, :] with Q and P^T
    const R1 = sliceMat(R_acc, curN, 0, n, 0, r);
    const R2 = matMul(sliceMat(R_acc, curN, 0, n, r, curN), Q, n, m, m);
    const L1 = sliceMat(L_acc, n, 0, r, 0, n);
    const L2 = matMul(Pt, sliceMat(L_acc, n, r, curN, 0, n), m, m, n);

    // Step 2a: Eliminate the invertible q x q sub-block first (if q > 0)
    //   x_{2a} = -Sig_q^-1 * (PtG21[0:q, :] * x1)
    let rWork = r;
    let mNull = m - q;

    const G21_null = sliceMat(PtG21, r, q, m, 0, r); // mNull x r
    const G12_null = sliceMat(G12Q, m, 0, r, q, m); // r x mNull

    let G11_elim = new Float64Array(G11);
    let R1_elim = new Float64Array(R1);
    let L1_elim = new Float64Array(L1);

    if (q > 0) {
      const G12_q = sliceMat(G12Q, m, 0, r, 0, q);
      const G21_q = sliceMat(PtG21, r, 0, q, 0, r);
      const R2_q = sliceMat(R2, m, 0, n, 0, q);
      const L2_q = sliceMat(L2, n, 0, q, 0, n);

      for (let i = 0; i < r; i++) {
        for (let j = 0; j < r; j++) {
          let sum = 0;
          for (let k = 0; k < q; k++) {
            sum += (G12_q[i * q + k] * G21_q[k * r + j]) / g22Svd.S[k];
          }
          G11_elim[i * r + j] -= sum;
        }
      }
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < r; j++) {
          let sum = 0;
          for (let k = 0; k < q; k++) {
            sum += (R2_q[i * q + k] * G21_q[k * r + j]) / g22Svd.S[k];
          }
          R1_elim[i * r + j] -= sum;
        }
      }
      for (let i = 0; i < r; i++) {
        for (let j = 0; j < n; j++) {
          let sum = 0;
          for (let k = 0; k < q; k++) {
            sum += (G12_q[i * q + k] * L2_q[k * n + j]) / g22Svd.S[k];
          }
          L1_elim[i * r + j] -= sum;
        }
      }
    }

    // Step 2b: Deflate algebraic constraints G21_null * x1 = 0 (dimension reduction!)
    //   x1 lies in nullspace of G21_null (size r_next = r - rank(G21_null))
    const svdRow = svd(G21_null, mNull, rWork);
    const rTol = Math.max((svdRow.S[0] ?? 0) * 1e-10, gNorm * 1e-11);
    let rankRow = 0;
    while (rankRow < svdRow.S.length && svdRow.S[rankRow] > rTol) rankRow++;

    // Also project out left constraints G12_null * x_{2b} = 0
    const svdCol = svd(G12_null, rWork, mNull);
    const cNullTol = Math.max((svdCol.S[0] ?? 0) * 1e-10, gNorm * 1e-11);
    let rankCol = 0;
    while (rankCol < svdCol.S.length && svdCol.S[rankCol] > cNullTol) rankCol++;

    if (rankRow === 0 && rankCol === 0) {
      // Zero algebraic coupling remains — drop decoupled singular block cleanly
      const nextG = G11_elim;
      const nextC = new Float64Array(rWork * rWork);
      for (let i = 0; i < rWork; i++) nextC[i * rWork + i] = S[i];
      G = nextG;
      C = nextC;
      R_acc = R1_elim;
      L_acc = L1_elim;
      curN = rWork;
      continue;
    }

    const rNext = rWork - rankRow;
    const lNext = rWork - rankCol;
    if (rNext <= 0 || lNext <= 0) {
      return {
        dimension: 0,
        origDimension: n,
        A: new Float64Array(0),
        liftRight: new Float64Array(0),
        liftLeft: new Float64Array(0),
        passes,
      };
    }

    // Keep square reduced pencil size = min(rNext, lNext)
    // Right basis = last rNext rows of svdRow.Vt (transposed => rWork x rNext)
    // Left basis  = last lNext cols of svdCol.U  (transposed => lNext x rWork)
    const Vnull = transpose(sliceMat(svdRow.Vt, rWork, rankRow, rWork, 0, rWork), rNext, rWork);
    const UnullT = transpose(sliceMat(svdCol.U, rWork, 0, rWork, rankCol, rWork), rWork, lNext);

    const kNext = Math.min(rNext, lNext);
    const Vkeep = sliceMat(Vnull, rNext, 0, rWork, 0, kNext);
    const UkeepT = sliceMat(UnullT, rWork, 0, kNext, 0, rWork);

    const C1 = new Float64Array(rWork * rWork);
    for (let i = 0; i < rWork; i++) C1[i * rWork + i] = S[i];

    G = matMul(matMul(UkeepT, G11_elim, kNext, rWork, rWork), Vkeep, kNext, rWork, kNext);
    C = matMul(matMul(UkeepT, C1, kNext, rWork, rWork), Vkeep, kNext, rWork, kNext);
    R_acc = matMul(R1_elim, Vkeep, n, rWork, kNext);
    L_acc = matMul(UkeepT, L1_elim, kNext, rWork, n);
    curN = kNext;
  }

  return {
    dimension: 0,
    origDimension: n,
    A: new Float64Array(0),
    liftRight: new Float64Array(0),
    liftLeft: new Float64Array(0),
    passes,
  };
}
