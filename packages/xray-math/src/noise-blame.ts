import type { MosOpParams } from "@siliconkit/spice-worker";
import { factorComplexLU, solveFactoredComplexLU } from "./linalg.js";
import type { CircuitTopology, MnaSystem } from "./mna.js";

const K_BOLTZMANN = 1.380649e-23;
const COX_SKY130 = 8.3e-3; // approx F/m^2 for 4.15 nm SiO2
const KF_NMOS = 1.5e-24;
const KF_PMOS = 5.0e-25;

export interface NoiseBlameEntry {
  device: string;
  type: "nmos" | "pmos";
  thermalContributionPct: number;
  flickerContributionPct: number;
  totalContributionPct: number;
  outputNoiseNvRtHz: number;
}

export interface NoiseBlameResult {
  spotFreqHz: number;
  totalOutputNoiseNvRtHz: number;
  inputReferredNoiseNvRtHz: number;
  entries: NoiseBlameEntry[];
}

/**
 * Compute exact per-MOSFET output & input-referred noise blame (%) using
 * a single adjoint solve of (G + j*2*pi*f*C)^T z = e_out.
 *
 * Each MOSFET's channel noise current flows between drain and source, so its
 * output noise transfer impedance is Z_m(jw) = z[d] - z[s].
 */
export function computeNoiseBlame(
  mna: MnaSystem,
  topology: CircuitTopology,
  mosfets: MosOpParams[],
  spotFreqHz = 1e4,
  tempC = 27
): NoiseBlameResult {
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
  const outSub = mna.outputIdx >= 0 ? origToSub[mna.outputIdx] : -1;

  if (n === 0 || outSub < 0) {
    return {
      spotFreqHz,
      totalOutputNoiseNvRtHz: 0,
      inputReferredNoiseNvRtHz: 0,
      entries: [],
    };
  }

  const w = 2 * Math.PI * Math.max(spotFreqHz, 1);
  const Atr = new Float64Array(n * n);
  const Ati = new Float64Array(n * n);
  const br = new Float64Array(n);
  const bi = new Float64Array(n);
  br[outSub] = 1;

  for (let i = 0; i < N; i++) {
    const ri = origToSub[i];
    if (ri < 0) continue;
    for (let j = 0; j < N; j++) {
      const cj = origToSub[j];
      if (cj < 0) continue;
      // Transpose: Atr[cj, ri] = G[i, j]
      Atr[cj * n + ri] = mna.G[i * N + j];
      Ati[cj * n + ri] = w * mna.C[i * N + j];
    }
  }

  // Adjoint solve for transfer impedance from every node to output
  const fac = factorComplexLU(Atr, Ati, n);
  const zSol = solveFactoredComplexLU(fac, br, bi);

  // Also estimate voltage gain magnitude |H(jw)| at spotFreqHz for input-referred noise
  const exciteIdx = inIdx >= 0 ? inIdx : fbIdx;
  let gainMag = 1;
  if (exciteIdx >= 0) {
    const bInR = new Float64Array(n);
    const bInI = new Float64Array(n);
    for (let i = 0; i < N; i++) {
      const ri = origToSub[i];
      if (ri < 0) continue;
      bInR[ri] = -mna.G[i * N + exciteIdx];
      bInI[ri] = -w * mna.C[i * N + exciteIdx];
    }
    let hr = 0;
    let hi = 0;
    for (let i = 0; i < n; i++) {
      hr += zSol.xr[i] * bInR[i] - zSol.xi[i] * bInI[i];
      hi += zSol.xr[i] * bInI[i] + zSol.xi[i] * bInR[i];
    }
    gainMag = Math.max(Math.hypot(hr, hi), 1e-6);
  }

  const T = tempC + 273.15;
  const gamma = 2 / 3;
  const mosMap = new Map(mosfets.map((m) => [m.name.toLowerCase(), m]));

  const idxOfSub = (node: string): number => {
    const orig = mna.nodeIndex[node.trim().toLowerCase()];
    if (orig == null || orig < 0) return -1;
    return origToSub[orig];
  };

  let totalPsd = 0;
  const raw: Array<{
    device: string;
    type: "nmos" | "pmos";
    thPsd: number;
    flPsd: number;
    totPsd: number;
  }> = [];

  for (const topo of topology.mosfets) {
    const key = topo.name.toLowerCase();
    const op = mosMap.get(key);
    if (!op || op.gm <= 0) continue;

    const dSub = idxOfSub(topo.d);
    const sSub = idxOfSub(topo.s);
    const zdR = dSub >= 0 ? zSol.xr[dSub] : 0;
    const zdI = dSub >= 0 ? zSol.xi[dSub] : 0;
    const zsR = sSub >= 0 ? zSol.xr[sSub] : 0;
    const zsI = sSub >= 0 ? zSol.xi[sSub] : 0;
    const zMag2 = (zdR - zsR) ** 2 + (zdI - zsI) ** 2;

    const weff = Math.max(op.rawParams.weff ?? op.rawParams.w ?? 10e-6, 1e-7);
    const leff = Math.max(op.rawParams.leff ?? op.rawParams.l ?? 0.5e-6, 1e-7);
    const kf = op.type === "pmos" ? KF_PMOS : KF_NMOS;

    const iThPsd = 4 * K_BOLTZMANN * T * gamma * op.gm;
    const iFlPsd = (kf * op.gm * op.gm) / (COX_SKY130 * weff * leff * Math.max(spotFreqHz, 1));

    const thPsd = iThPsd * zMag2;
    const flPsd = iFlPsd * zMag2;
    const totPsd = thPsd + flPsd;

    totalPsd += totPsd;
    raw.push({ device: key, type: op.type, thPsd, flPsd, totPsd });
  }

  raw.sort((a, b) => b.totPsd - a.totPsd);

  const totalOutV = Math.sqrt(Math.max(totalPsd, 0));
  const entries: NoiseBlameEntry[] = raw.map((r) => ({
    device: r.device,
    type: r.type,
    thermalContributionPct: totalPsd > 0 ? (r.thPsd / totalPsd) * 100 : 0,
    flickerContributionPct: totalPsd > 0 ? (r.flPsd / totalPsd) * 100 : 0,
    totalContributionPct: totalPsd > 0 ? (r.totPsd / totalPsd) * 100 : 0,
    outputNoiseNvRtHz: Math.sqrt(Math.max(r.totPsd, 0)) * 1e9,
  }));

  return {
    spotFreqHz,
    totalOutputNoiseNvRtHz: totalOutV * 1e9,
    inputReferredNoiseNvRtHz: (totalOutV / gainMag) * 1e9,
    entries,
  };
}
