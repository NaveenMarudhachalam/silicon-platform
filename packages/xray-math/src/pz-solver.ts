import type { BodeMetrics, Complex } from "@siliconkit/spice-worker";
import { computeBodeFromComplex, computeTianLoopGain } from "@siliconkit/spice-worker";
import { deflateMatrixPencil } from "./deflate.js";
import {
  computeEigenPair,
  factorComplexLU,
  realSchurEigenvalues,
  solveFactoredComplexLU,
} from "./linalg.js";
import type { MnaElementSensitivity, MnaSystem } from "./mna.js";

export interface CulpritFactor {
  elementId: string;
  device: string;
  parameter: string;
  percent: number;
  sensitivity: Complex;
}

export interface PoleZeroRoot {
  id: string;
  kind: "pole" | "zero";
  /** Complex root in rad/s (s = sigma + j*omega). */
  value: Complex;
  /** Real part converted to Hz: Re(s) / (2*pi). */
  realHz: number;
  /** Imaginary part converted to Hz: Im(s) / (2*pi). */
  imagHz: number;
  /** Natural frequency |s| / (2*pi) in Hz. */
  freqHz: number;
  /** Quality factor Q = |s| / (2*|Re(s)|) for complex pairs, else null. */
  qFactor: number | null;
  /** True when Re(s) > 0 (RHP zero or unstable pole). */
  isRhp: boolean;
  culprits: CulpritFactor[];
  /** Aggregated blame % keyed by lowercase device name for SchematicSVG glow. */
  deviceBlamePct: Record<string, number>;
  /** Human-readable one-line culprit summary. */
  summary: string;
}

export interface PoleZeroResult {
  poles: PoleZeroRoot[];
  zeros: PoleZeroRoot[];
  solveMs: number;
}

export interface XrayBodeResult extends BodeMetrics {
  frequency: number[];
  transfer: Complex[];
  solveMs: number;
}

export interface SolveOptions {
  /** Max displayed |s|/(2*pi) frequency in Hz (default 5e9). */
  maxFreqHz?: number;
  /** Min displayed |s|/(2*pi) frequency in Hz (default 1e-2). */
  minFreqHz?: number;
}

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/**
 * Extract the voltage-driven open-loop sub-system by removing `inputIdx`
 * (ideal AC voltage source node) and mapping remaining indices cleanly.
 */
function buildDrivenSystem(mna: MnaSystem): {
  n: number;
  G: Float64Array;
  C: Float64Array;
  bG: Float64Array;
  bC: Float64Array;
  outIdx: number;
  origToSub: Int32Array;
} {
  const N = mna.dimension;
  const inIdx = mna.inputIdx;
  const fbIdx = mna.feedbackIdx;
  const origToSub = new Int32Array(N).fill(-1);

  let k = 0;
  for (let i = 0; i < N; i++) {
    if (i === inIdx || i === fbIdx) continue;
    origToSub[i] = k++;
  }
  const n = k;
  const G = new Float64Array(n * n);
  const C = new Float64Array(n * n);
  const bG = new Float64Array(n);
  const bC = new Float64Array(n);

  // For differential input pair OTAs (where feedbackIdx is the inverting input),
  // excite inputIdx = +1 and AC-ground feedbackIdx = 0.
  const exciteIdx = inIdx >= 0 ? inIdx : fbIdx;

  for (let i = 0; i < N; i++) {
    const ri = origToSub[i];
    if (ri < 0) continue;
    if (exciteIdx >= 0) {
      // Moving V_in = 1 column to RHS: (G_sub + s C_sub) x = -(G[:,in] + s C[:,in])
      bG[ri] = -mna.G[i * N + exciteIdx];
      bC[ri] = -mna.C[i * N + exciteIdx];
    }
    for (let j = 0; j < N; j++) {
      const cj = origToSub[j];
      if (cj < 0) continue;
      G[ri * n + cj] = mna.G[i * N + j];
      C[ri * n + cj] = mna.C[i * N + j];
    }
  }

  return {
    n,
    G,
    C,
    bG,
    bC,
    outIdx: mna.outputIdx >= 0 ? origToSub[mna.outputIdx] : -1,
    origToSub,
  };
}

/**
 * Filter & sort eigenvalues, collapsing conjugate pairs to the positive-imag representative.
 */
function filterAndSortRoots(
  rawEigs: Complex[],
  minFreqHz: number,
  maxFreqHz: number
): Complex[] {
  const twoPi = 2 * Math.PI;
  const kept: Complex[] = [];
  for (const e of rawEigs) {
    if (!Number.isFinite(e.real) || !Number.isFinite(e.imag)) continue;
    const f = Math.hypot(e.real, e.imag) / twoPi;
    if (f < minFreqHz || f > maxFreqHz) continue;
    // Keep only non-negative imaginary representative of complex-conjugate pairs
    if (e.imag < -Math.max(Math.abs(e.real) * 1e-6, 1e-3)) continue;
    const cleanedImag = Math.abs(e.imag) < Math.abs(e.real) * 1e-6 ? 0 : e.imag;
    kept.push({ real: e.real, imag: cleanedImag });
  }
  kept.sort((a, b) => Math.hypot(a.real, a.imag) - Math.hypot(b.real, b.imag));
  return kept;
}

/**
 * Exact logarithmic generalized-eigenvalue sensitivity of root lambda_k
 * with respect to element theta_e:
 *   S_theta = -(theta / lambda) * (w^H (dG/dtheta + lambda * dC/dtheta) v) / (w^H C v)
 */
function computeElementSensitivities(
  elements: MnaElementSensitivity[],
  origToSub: Int32Array,
  inOrigIdx: number,
  isZeroPencil: boolean,
  lambda: Complex,
  wR: Float64Array,
  wI: Float64Array,
  vR: Float64Array,
  vI: Float64Array,
  C_pencil: Float64Array,
  pencilDim: number
): { culprits: CulpritFactor[]; deviceBlamePct: Record<string, number> } {
  // Compute denominator = w^H * C_pencil * v (complex)
  let denR = 0;
  let denI = 0;
  for (let i = 0; i < pencilDim; i++) {
    let cvR = 0;
    let cvI = 0;
    const off = i * pencilDim;
    for (let j = 0; j < pencilDim; j++) {
      const cij = C_pencil[off + j];
      if (cij === 0) continue;
      cvR += cij * vR[j];
      cvI += cij * vI[j];
    }
    // conj(w[i]) * cv
    denR += wR[i] * cvR + wI[i] * cvI;
    denI += wR[i] * cvI - wI[i] * cvR;
  }

  const denMag2 = denR * denR + denI * denI;
  if (denMag2 < 1e-60) {
    return { culprits: [], deviceBlamePct: {} };
  }

  const lamMag2 = lambda.real * lambda.real + lambda.imag * lambda.imag;
  const raw: { el: MnaElementSensitivity; s: Complex; mag: number }[] = [];
  let totalMag = 0;

  // Map original MNA node index -> pencil coordinate index (handles Rosenbrock last col = inIdx)
  const mapCol = (origCol: number): number => {
    if (origCol === inOrigIdx && isZeroPencil) return pencilDim - 1;
    return origToSub[origCol];
  };

  for (const el of elements) {
    // Evaluate w^H (dM/dval) v
    let numR = 0;
    let numI = 0;
    for (const ent of el.entries) {
      const pr = origToSub[ent.row];
      const pc = mapCol(ent.col);
      if (pr < 0 || pc < 0) continue;

      // In Rosenbrock zero pencil, column pc === inIdx enters with sign -1 on the RHS
      // because we stamped (G_sub * x + bG * u = 0) with bG = -G[:, in].
      // Wait: moving bG = -G[:,in] to LHS keeps +G[:,in] sign! Check below:
      //   G_sub * x - G[:,in] * u = 0 => b = -G[:,in] has SAME sign as +G[:,in] when moving
      //   to LHS of G_sub x + b u = 0? No! G_sub x + G[:,in] * V_in = 0 => u = V_in, so column is +G[:,in]!
      const wgt = ent.weight * (el.isResistance ? -1 / (el.value * el.value) : 1);

      // w_conj[pr] * v[pc]
      const prodR = wR[pr] * vR[pc] + wI[pr] * vI[pc];
      const prodI = wR[pr] * vI[pc] - wI[pr] * vR[pc];

      if (el.kind === "c") {
        // multiply by lambda * wgt
        numR += wgt * (lambda.real * prodR - lambda.imag * prodI);
        numI += wgt * (lambda.real * prodI + lambda.imag * prodR);
      } else {
        numR += wgt * prodR;
        numI += wgt * prodI;
      }
    }

    // ratio = (num / den)
    const rR = (numR * denR + numI * denI) / denMag2;
    const rI = (numI * denR - numR * denI) / denMag2;

    // d(lambda)/d(theta) = -r  =>  S = -(theta / lambda) * r
    let sR = 0;
    let sI = 0;
    if (lamMag2 > 1e-30) {
      const invLamR = -el.value * lambda.real / lamMag2;
      const invLamI = el.value * lambda.imag / lamMag2;
      sR = invLamR * rR - invLamI * rI;
      sI = invLamR * rI + invLamI * rR;
    }

    const mag = Math.hypot(sR, sI);
    if (Number.isFinite(mag) && mag > 1e-12) {
      raw.push({ el, s: { real: sR, imag: sI }, mag });
      totalMag += mag;
    }
  }

  if (totalMag <= 0) {
    return { culprits: [], deviceBlamePct: {} };
  }

  raw.sort((a, b) => b.mag - a.mag);
  // Keep top contributors >= 0.5% and renormalize cleanly to 100%
  const kept = raw.filter((item) => (item.mag / totalMag) * 100 >= 0.5).slice(0, 8);
  const keptSum = kept.reduce((acc, item) => acc + item.mag, 0) || totalMag;

  const culprits: CulpritFactor[] = kept.map((item) => ({
    elementId: item.el.elementId,
    device: item.el.device,
    parameter: item.el.parameter,
    percent: (item.mag / keptSum) * 100,
    sensitivity: item.s,
  }));

  const deviceBlamePct: Record<string, number> = {};
  for (const c of culprits) {
    deviceBlamePct[c.device] = (deviceBlamePct[c.device] ?? 0) + c.percent;
  }

  return { culprits, deviceBlamePct };
}

function formatFreqBadge(hz: number): string {
  const a = Math.abs(hz);
  if (a >= 1e9) return `${(a / 1e9).toFixed(2)} GHz`;
  if (a >= 1e6) return `${(a / 1e6).toFixed(1)} MHz`;
  if (a >= 1e3) return `${(a / 1e3).toFixed(1)} kHz`;
  return `${a.toFixed(1)} Hz`;
}

function buildRootEntry(
  id: string,
  kind: "pole" | "zero",
  val: Complex,
  culprits: CulpritFactor[],
  deviceBlamePct: Record<string, number>
): PoleZeroRoot {
  const twoPi = 2 * Math.PI;
  const realHz = val.real / twoPi;
  const imagHz = val.imag / twoPi;
  const freqHz = Math.hypot(val.real, val.imag) / twoPi;
  const isRhp = val.real > Math.max(freqHz * twoPi * 1e-6, 1e-3);
  const qFactor =
    Math.abs(val.imag) > Math.abs(val.real) * 1e-3 && Math.abs(val.real) > 1e-12
      ? Math.hypot(val.real, val.imag) / (2 * Math.abs(val.real))
      : null;

  const topStr = culprits
    .slice(0, 3)
    .map((c) => `${c.percent.toFixed(0)}% ${c.parameter}`)
    .join(" · ");
  const tag = isRhp ? " RHP" : "";
  const prefix = `${kind === "pole" ? "Pole" : "Zero"} ${id} (${formatFreqBadge(freqHz)}${tag})`;

  return {
    id,
    kind,
    value: val,
    realHz,
    imagHz,
    freqHz,
    qFactor,
    isRhp,
    culprits,
    deviceBlamePct,
    summary: topStr ? `${prefix} = ${topStr}` : prefix,
  };
}

/**
 * Extract all finite poles, transmission zeros, and exact per-element culprit
 * participation factors (%) from a stamped small-signal MNA system.
 */
export function solvePolesAndZeros(
  mna: MnaSystem,
  options: SolveOptions = {}
): PoleZeroResult {
  const t0 = nowMs();
  const minFreqHz = options.minFreqHz ?? 1e-2;
  const maxFreqHz = options.maxFreqHz ?? 5e9;

  const driven = buildDrivenSystem(mna);
  const { n, G, C, bG, bC, outIdx, origToSub } = driven;

  // --- 1. POLES ---
  const poleDef = deflateMatrixPencil(G, C, n);
  const rawPoles = realSchurEigenvalues(poleDef.A, poleDef.dimension);
  const filtPoles = filterAndSortRoots(rawPoles, minFreqHz, maxFreqHz);

  const poles: PoleZeroRoot[] = filtPoles.map((lam, idx) => {
    const id = `p${idx + 1}`;
    const { rightR, rightI, leftR, leftI } = computeEigenPair(
      poleDef.A,
      lam,
      poleDef.dimension
    );
    // Lift eigenvectors back to n-dim MNA coordinates
    const vR = new Float64Array(n);
    const vI = new Float64Array(n);
    const wR = new Float64Array(n);
    const wI = new Float64Array(n);
    const r = poleDef.dimension;

    for (let i = 0; i < n; i++) {
      let vr = 0;
      let vi = 0;
      const off = i * r;
      for (let k = 0; k < r; k++) {
        const l = poleDef.liftRight[off + k];
        vr += l * rightR[k];
        vi += l * rightI[k];
      }
      vR[i] = vr;
      vI[i] = vi;
    }
    for (let j = 0; j < n; j++) {
      let wr = 0;
      let wi = 0;
      for (let k = 0; k < r; k++) {
        const l = poleDef.liftLeft[k * n + j];
        wr += l * leftR[k];
        wi += l * leftI[k];
      }
      wR[j] = wr;
      wI[j] = wi;
    }

    const { culprits, deviceBlamePct } = computeElementSensitivities(
      mna.elements,
      origToSub,
      mna.inputIdx,
      false,
      lam,
      wR,
      wI,
      vR,
      vI,
      C,
      n
    );
    return buildRootEntry(id, "pole", lam, culprits, deviceBlamePct);
  });

  // --- 2. TRANSMISSION ZEROS (Rosenbrock pencil) ---
  const exciteIdx = mna.inputIdx >= 0 ? mna.inputIdx : mna.feedbackIdx;
  let zeros: PoleZeroRoot[] = [];
  if (exciteIdx >= 0 && outIdx >= 0) {
    const nz = n + 1;
    const Gz = new Float64Array(nz * nz);
    const Cz = new Float64Array(nz * nz);

    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        Gz[i * nz + j] = G[i * n + j];
        Cz[i * nz + j] = C[i * n + j];
      }
      // Equation: (G + s C) x + (G[:,excite] + s C[:,excite]) * u = 0  (recall bG = -G[:,excite])
      Gz[i * nz + n] = -bG[i];
      Cz[i * nz + n] = -bC[i];
    }
    // Output constraint: e_out^T * x = 0
    Gz[n * nz + outIdx] = 1;

    const zeroDef = deflateMatrixPencil(Gz, Cz, nz);
    const rawZeros = realSchurEigenvalues(zeroDef.A, zeroDef.dimension);
    const filtZeros = filterAndSortRoots(rawZeros, minFreqHz, maxFreqHz);

    zeros = filtZeros.map((lam, idx) => {
      const id = `z${idx + 1}`;
      const { rightR, rightI, leftR, leftI } = computeEigenPair(
        zeroDef.A,
        lam,
        zeroDef.dimension
      );
      const r = zeroDef.dimension;
      const vR = new Float64Array(nz);
      const vI = new Float64Array(nz);
      const wR = new Float64Array(nz);
      const wI = new Float64Array(nz);

      for (let i = 0; i < nz; i++) {
        let vr = 0;
        let vi = 0;
        const off = i * r;
        for (let k = 0; k < r; k++) {
          const l = zeroDef.liftRight[off + k];
          vr += l * rightR[k];
          vi += l * rightI[k];
        }
        vR[i] = vr;
        vI[i] = vi;
      }
      for (let j = 0; j < nz; j++) {
        let wr = 0;
        let wi = 0;
        for (let k = 0; k < r; k++) {
          const l = zeroDef.liftLeft[k * nz + j];
          wr += l * leftR[k];
          wi += l * leftI[k];
        }
        wR[j] = wr;
        wI[j] = wi;
      }

      const { culprits, deviceBlamePct } = computeElementSensitivities(
        mna.elements,
        origToSub,
        exciteIdx,
        true,
        lam,
        wR,
        wI,
        vR,
        vI,
        Cz,
        nz
      );
      return buildRootEntry(id, "zero", lam, culprits, deviceBlamePct);
    });
  }

  return {
    poles,
    zeros,
    solveMs: nowMs() - t0,
  };
}

/** Generate log-spaced frequency points from fStart to fStop. */
export function makeLogFrequencies(
  fStart = 1,
  fStop = 1e9,
  pointsPerDecade = 12
): number[] {
  const decs = Math.log10(fStop / fStart);
  const count = Math.max(2, Math.round(decs * pointsPerDecade) + 1);
  const out: number[] = new Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = fStart * Math.pow(10, (decs * i) / (count - 1));
  }
  return out;
}

/**
 * Ultra-fast small-signal Bode frequency sweep (< 1.5 ms for 100 pts on 8-FET OTA):
 * - When `mna.feedbackIdx >= 0` (closed-loop topology), computes exact Tian
 *   bidirectional loop gain T(jw) with ONE complex LU factorization per frequency!
 * - Otherwise computes open-loop voltage transfer H(jw) = V(out) / V(in).
 */
export function computeXrayBode(
  mna: MnaSystem,
  frequenciesHz: number[]
): XrayBodeResult {
  const t0 = nowMs();
  const N = mna.dimension;
  const twoPi = 2 * Math.PI;
  const transfer: Complex[] = new Array(frequenciesHz.length);

  if (mna.feedbackIdx >= 0 && mna.outputIdx >= 0) {
    // Exact Tian dual-injection directly on small-signal MNA matrix!
    // Add extra branch current variable i_probe at index N:
    //   Probe: V(fb) - V(out) = V_inj  (V_inj = 1 for run 1, 0 for run 2)
    //   Current injection: I_inj into node fb (I_inj = 0 for run 1, 1 for run 2)
    const M = N + 1;
    const outIdx = mna.outputIdx;
    const fbIdx = mna.feedbackIdx;
    const Ar = new Float64Array(M * M);
    const Ai = new Float64Array(M * M);

    const b1r = new Float64Array(M);
    const b1i = new Float64Array(M);
    b1r[N] = 1; // V(fb) - V(out) = 1

    const b2r = new Float64Array(M);
    const b2i = new Float64Array(M);
    b2r[fbIdx] = 1; // I_inj = 1 A into fb node

    const v1: Complex[] = new Array(frequenciesHz.length);
    const i1: Complex[] = new Array(frequenciesHz.length);
    const v2: Complex[] = new Array(frequenciesHz.length);
    const i2: Complex[] = new Array(frequenciesHz.length);

    for (let k = 0; k < frequenciesHz.length; k++) {
      const w = twoPi * frequenciesHz[k];
      Ar.fill(0);
      Ai.fill(0);
      for (let i = 0; i < N; i++) {
        for (let j = 0; j < N; j++) {
          Ar[i * M + j] = mna.G[i * N + j];
          Ai[i * M + j] = w * mna.C[i * N + j];
        }
      }
      // Stamp voltage source V_tian_v (positive=fb, negative=out):
      //   +i_probe exits fb (+1 at [fb, N]), enters out (-1 at [out, N])
      //   constraint row N: V(fb) - V(out) = V_inj
      Ar[fbIdx * M + N] = 1;
      Ar[outIdx * M + N] = -1;
      Ar[N * M + fbIdx] = 1;
      Ar[N * M + outIdx] = -1;

      const fac = factorComplexLU(Ar, Ai, M);
      const s1 = solveFactoredComplexLU(fac, b1r, b1i);
      const s2 = solveFactoredComplexLU(fac, b2r, b2i);

      v1[k] = { real: s1.xr[fbIdx], imag: s1.xi[fbIdx] };
      i1[k] = { real: s1.xr[N], imag: s1.xi[N] };
      v2[k] = { real: s2.xr[fbIdx], imag: s2.xi[fbIdx] };
      i2[k] = { real: s2.xr[N], imag: s2.xi[N] };
    }

    const T = computeTianLoopGain(v1, i1, v2, i2);
    for (let k = 0; k < T.length; k++) transfer[k] = T[k];
  } else {
    // Open-loop voltage transfer V(out) / V(in)
    const driven = buildDrivenSystem(mna);
    const n = driven.n;
    const Ar = new Float64Array(n * n);
    const Ai = new Float64Array(n * n);
    const br = new Float64Array(n);
    const bi = new Float64Array(n);

    for (let k = 0; k < frequenciesHz.length; k++) {
      const w = twoPi * frequenciesHz[k];
      for (let i = 0; i < n; i++) {
        br[i] = driven.bG[i];
        bi[i] = w * driven.bC[i];
        for (let j = 0; j < n; j++) {
          Ar[i * n + j] = driven.G[i * n + j];
          Ai[i * n + j] = w * driven.C[i * n + j];
        }
      }
      const fac = factorComplexLU(Ar, Ai, n);
      const sol = solveFactoredComplexLU(fac, br, bi);
      transfer[k] =
        driven.outIdx >= 0
          ? { real: sol.xr[driven.outIdx], imag: sol.xi[driven.outIdx] }
          : { real: 0, imag: 0 };
    }
  }

  const bode = computeBodeFromComplex(frequenciesHz, transfer);
  return {
    frequency: frequenciesHz,
    transfer,
    ...bode,
    solveMs: nowMs() - t0,
  };
}
