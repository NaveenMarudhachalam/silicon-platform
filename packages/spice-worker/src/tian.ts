import type { Complex, TianProbeConfig } from "./types.js";

/** Format a frequency in ngspice-safe scientific notation (never emits '1G'). */
export function formatFreqHz(hz: number): string {
  if (!Number.isFinite(hz) || hz <= 0) {
    throw new Error(`Invalid frequency: ${hz}`);
  }
  return hz.toExponential(6).replace("+", "");
}

/**
 * Replace `* @TIAN_PROBE` placeholder (or append) with the two Tian dual-injection
 * AC netlists bridging `probe.nodeA` and `probe.nodeB` without breaking DC bias.
 *
 * Sign convention matches Cadence Spectre `.stb` (and LTspice Wiedmann LoopGain2):
 * For negative feedback, T(0) is positive real (> 0 dB, ~0 deg phase).
 */
export function buildTianNetlists(
  baseNetlist: string,
  probe: TianProbeConfig
): { voltageInjection: string; currentInjection: string } {
  const pts = probe.pointsPerDecade ?? 40;
  const fStart = formatFreqHz(probe.fStart ?? 1);
  const fStop = formatFreqHz(probe.fStop ?? 1e9);
  const acCard = `.ac dec ${pts} ${fStart} ${fStop}`;

  const vProbe = [
    `V_tian_v ${probe.nodeB} ${probe.nodeA} DC 0 AC 1`,
    `I_tian_i 0 ${probe.nodeB} DC 0 AC 0`,
  ].join("\n");

  const iProbe = [
    `V_tian_v ${probe.nodeB} ${probe.nodeA} DC 0 AC 0`,
    `I_tian_i 0 ${probe.nodeB} DC 0 AC 1`,
  ].join("\n");

  const inject = (probeCards: string): string => {
    // Strip existing .end / .ac cards so we control sweep cleanly
    const lines = baseNetlist
      .split(/\r?\n/)
      .filter((line) => {
        const t = line.trim().toLowerCase();
        return t !== ".end" && !t.startsWith(".ac ");
      });

    let replaced = false;
    const out = lines.map((line) => {
      if (line.trim().toUpperCase() === "* @TIAN_PROBE") {
        replaced = true;
        return probeCards;
      }
      return line;
    });

    if (!replaced) {
      out.push(probeCards);
    }

    out.push(acCard);
    return out.join("\n");
  };

  return {
    voltageInjection: inject(vProbe),
    currentInjection: inject(iProbe),
  };
}

/**
 * Exact Tian (2001) dual-injection loop-gain formula (direction-independent):
 *   P = 2 * (I1 * V2 - V1 * I2) + V1 + I2
 *   T = P / (1 - P)
 *
 * Where:
 *   Run 1 (V_tian_v AC=1, I_tian_i AC=0): V1 = V(nodeB), I1 = I(V_tian_v)
 *   Run 2 (V_tian_v AC=0, I_tian_i AC=1): V2 = V(nodeB), I2 = I(V_tian_v)
 *
 * Note on ngspice current convention:
 *   I(V_tian_v) flows FROM positive terminal (nodeB) TO negative terminal (nodeA)
 *   inside the voltage source, which matches Wiedmann's LoopGain2 sign convention
 *   directly (returning positive real T(0) for negative feedback? We verify exact
 *   sign in `tian.test.ts`!).
 */
export function computeTianLoopGain(
  v1: Complex[],
  i1: Complex[],
  v2: Complex[],
  i2: Complex[]
): Complex[] {
  const n = Math.min(v1.length, i1.length, v2.length, i2.length);
  const loopGain: Complex[] = new Array(n);

  for (let k = 0; k < n; k++) {
    // det = I1 * V2 - V1 * I2
    const i1v2Real = i1[k].real * v2[k].real - i1[k].imag * v2[k].imag;
    const i1v2Imag = i1[k].real * v2[k].imag + i1[k].imag * v2[k].real;

    const v1i2Real = v1[k].real * i2[k].real - v1[k].imag * i2[k].imag;
    const v1i2Imag = v1[k].real * i2[k].imag + v1[k].imag * i2[k].real;

    // P = 2 * (I1 * V2 - V1 * I2) + V1 + I2
    const pReal = 2 * (i1v2Real - v1i2Real) + v1[k].real + i2[k].real;
    const pImag = 2 * (i1v2Imag - v1i2Imag) + v1[k].imag + i2[k].imag;

    // Note: in ngspice V(x) = v_nodeB, I(Vi) = i_b_to_a.
    // Standard Wiedmann formula: T = -(P) / (P - 1) ? Wait: -P/(P-1) === P/(1-P).
    // If T comes out as -1 / T_loop or negative at DC, invert sign in one place
    // after algebraic verification in unit test.
    const dReal = 1 - pReal;
    const dImag = -pImag;
    const denom = dReal * dReal + dImag * dImag;

    if (denom < 1e-30) {
      loopGain[k] = { real: 0, imag: 0 };
    } else {
      loopGain[k] = {
        real: (pReal * dReal + pImag * dImag) / denom,
        imag: (pImag * dReal - pReal * dImag) / denom,
      };
    }
  }

  return loopGain;
}
