import type { ResultType, ComplexNumber } from "eecircuit-engine";
import type {
  BodeMetrics,
  Complex,
  MosOperatingRegion,
  MosOpParams,
} from "./types.js";

/** Normalize a SPICE signal name (lowercase, trimmed). */
function normName(name: string): string {
  return name.trim().toLowerCase();
}

/** Find a variable index in eecircuit-engine ResultType, handling v(x)/x and i(v)/v#branch. */
export function findVariableIndex(
  result: ResultType,
  target: string
): number {
  const names = (result.variableNames ?? []).map(normName);
  const t = normName(target);
  const candidates = [t];

  const vMatch = t.match(/^v\((.+)\)$/);
  if (vMatch) {
    candidates.push(vMatch[1]);
  } else if (!t.startsWith("i(") && !t.endsWith("#branch")) {
    candidates.push(`v(${t})`);
  }

  const iMatch = t.match(/^i\((.+)\)$/);
  if (iMatch) {
    candidates.push(`${iMatch[1]}#branch`);
    candidates.push(iMatch[1]);
  } else if (t.endsWith("#branch")) {
    candidates.push(`i(${t.slice(0, -7)})`);
  }

  for (const c of candidates) {
    const idx = names.indexOf(c);
    if (idx >= 0) return idx;
  }
  return -1;
}

export function extractRealVector(
  result: ResultType,
  target: string
): number[] | null {
  if (!result || result.dataType !== "real") return null;
  const idx = findVariableIndex(result, target);
  if (idx < 0 || !result.data[idx]) return null;
  return (result.data[idx].values as number[]).slice();
}

export function extractComplexVector(
  result: ResultType,
  target: string
): Complex[] | null {
  if (!result || result.dataType !== "complex") return null;
  const idx = findVariableIndex(result, target);
  if (idx < 0 || !result.data[idx]) return null;
  const raw = result.data[idx].values as ComplexNumber[];
  return raw.map((c) => ({ real: c.real, imag: c.img }));
}

export function extractFrequencyVector(result: ResultType): number[] {
  if (!result || !result.data) return [];
  const idx = findVariableIndex(result, "frequency");
  if (idx < 0 || !result.data[idx]) return [];
  if (result.dataType === "complex") {
    return (result.data[idx].values as ComplexNumber[]).map((c) => c.real);
  }
  return (result.data[idx].values as number[]).slice();
}

/**
 * Parse ngspice `show all` stdout text into structured BSIM4 MOSFET parameters.
 * Handles multi-column tables (4-6 devices per block) and multiple repeated blocks.
 */
export function parseShowAllMosfets(logText: string): MosOpParams[] {
  const lines = logText.split(/\r?\n/);
  const devicesByName = new Map<
    string,
    { rawName: string; model: string; params: Record<string, number> }
  >();

  let inBsim4 = false;
  let currentDevices: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      continue;
    }

    // Detect start of a BSIM4 section header
    if (
      /^BSIM4\b/i.test(trimmed) ||
      /Berkeley Short Channel IGFET/i.test(trimmed)
    ) {
      inBsim4 = true;
      currentDevices = [];
      continue;
    }

    // Detect transition to a non-BSIM4 device section (e.g. "Capacitor:", "Resistor:", "Vsource:", "Isource:", ngspice prompt)
    if (
      inBsim4 &&
      (/^[A-Z][A-Za-z0-9_]*:\s+/.test(trimmed) || /^ngspice\s+\d+\s*->/.test(trimmed))
    ) {
      inBsim4 = false;
      currentDevices = [];
      continue;
    }

    if (!inBsim4) continue;

    // Split whitespace tokens on table rows
    const tokens = trimmed.split(/\s+/);
    if (tokens.length < 2) continue;

    const label = tokens[0].toLowerCase();
    const values = tokens.slice(1);

    if (label === "device") {
      currentDevices = values.map((d) => d.toLowerCase());
      for (const devName of currentDevices) {
        if (!devicesByName.has(devName)) {
          devicesByName.set(devName, {
            rawName: devName,
            model: "",
            params: {},
          });
        }
      }
      continue;
    }

    if (currentDevices.length === 0) continue;

    if (label === "model") {
      for (let c = 0; c < currentDevices.length && c < values.length; c++) {
        const entry = devicesByName.get(currentDevices[c]);
        if (entry) entry.model = values[c];
      }
      continue;
    }

    // Numeric parameter row
    for (let c = 0; c < currentDevices.length && c < values.length; c++) {
      const val = Number(values[c]);
      if (Number.isFinite(val)) {
        const entry = devicesByName.get(currentDevices[c]);
        if (entry) entry.params[label] = val;
      }
    }
  }

  const out: MosOpParams[] = [];
  for (const [key, entry] of devicesByName) {
    const p = entry.params;
    const modelLower = entry.model.toLowerCase();
    const isPmos =
      modelLower.includes("pfet") ||
      modelLower.includes("pmos") ||
      modelLower.includes("pch");
    const type: "nmos" | "pmos" = isPmos ? "pmos" : "nmos";

    const id = p.id ?? 0;
    const absId = Math.abs(id);
    const vgs = p.vgs ?? 0;
    const vds = p.vds ?? 0;
    const vbs = p.vbs ?? 0;
    const vth = p.vth ?? 0;
    const vdsat = p.vdsat ?? 0;

    // ngspice BSIM4v5 reports vgs/vds/vth/vdsat as magnitudes for both NMOS & PMOS
    const absVgs = Math.abs(vgs);
    const absVds = Math.abs(vds);
    const absVth = Math.abs(vth);
    const absVdsat = Math.abs(vdsat);

    const vov = absVgs - absVth;
    const vdsMargin = absVds - absVdsat;

    const gm = Math.abs(p.gm ?? 0);
    const gds = Math.abs(p.gds ?? 0);
    const gmbs = Math.abs(p.gmbs ?? 0);
    const gmOverId = absId > 1e-18 ? gm / absId : 0;
    const ro = gds > 1e-18 ? 1 / gds : Infinity;
    const intrinsicGain = gds > 1e-18 ? gm / gds : Infinity;

    let region: MosOperatingRegion = "unknown";
    if (absId < 1e-11) {
      region = "cutoff";
    } else if (vov < 0) {
      region = "subthreshold";
    } else if (vdsMargin < 0) {
      region = "triode";
    } else {
      region = "saturation";
    }

    // Total small-signal node capacitances (intrinsic magnitude + overlap / junction)
    const cgs = Math.abs(p.cgs ?? 0) + Math.abs(p.cgso ?? 0);
    const cgd = Math.abs(p.cgd ?? 0) + Math.abs(p.cgdo ?? 0);
    const cgb = Math.abs(p.cgb ?? 0) + Math.abs(p.cgbo ?? 0);
    const cdb = Math.abs(p.cdb ?? 0) + Math.abs(p.capbd ?? 0);
    const csb = Math.abs(p.csb ?? 0) + Math.abs(p.capbs ?? 0);
    const cgg = Math.abs(p.cgg ?? 0);
    const capbd = Math.abs(p.capbd ?? 0);
    const capbs = Math.abs(p.capbs ?? 0);

    // Friendly normalized name (strip subckt prefix if present, e.g. m.xm1.m1 -> xm1)
    const subMatch = key.match(/^m\.([^.]+)\.m\d+$/);
    const name = subMatch ? subMatch[1] : key;

    out.push({
      name,
      rawName: entry.rawName,
      model: entry.model,
      type,
      id,
      absId,
      vgs,
      vds,
      vbs,
      vth,
      vdsat,
      vov,
      vdsMargin,
      region,
      gm,
      gds,
      gmbs,
      gmOverId,
      ro,
      intrinsicGain,
      cgs,
      cgd,
      cgb,
      cdb,
      csb,
      cgg,
      capbd,
      capbs,
      rawParams: { ...p },
    });
  }

  return out;
}

/** Complex division a / b. */
export function cDiv(a: Complex, b: Complex): Complex {
  const denom = b.real * b.real + b.imag * b.imag;
  if (denom === 0) return { real: NaN, imag: NaN };
  return {
    real: (a.real * b.real + a.imag * b.imag) / denom,
    imag: (a.imag * b.real - a.real * b.imag) / denom,
  };
}

export function cMag(a: Complex): number {
  return Math.hypot(a.real, a.imag);
}

/** Log-frequency interpolation for exact crossing discovery. */
function interpCrossing(
  f1: number,
  y1: number,
  f2: number,
  y2: number,
  targetY: number
): number {
  const t = (targetY - y1) / (y2 - y1);
  if (f1 > 0 && f2 > 0) {
    return Math.pow(10, Math.log10(f1) + t * (Math.log10(f2) - Math.log10(f1)));
  }
  return f1 + t * (f2 - f1);
}

function interpAtFreq(
  frequency: number[],
  values: number[],
  targetFreq: number
): number {
  if (frequency.length === 0) return NaN;
  if (targetFreq <= frequency[0]) return values[0];
  if (targetFreq >= frequency[frequency.length - 1]) {
    return values[values.length - 1];
  }
  for (let i = 0; i < frequency.length - 1; i++) {
    const f1 = frequency[i];
    const f2 = frequency[i + 1];
    if (targetFreq >= f1 && targetFreq <= f2) {
      const logF = Math.log10(targetFreq);
      const logF1 = Math.log10(f1);
      const logF2 = Math.log10(f2);
      const t = logF2 === logF1 ? 0 : (logF - logF1) / (logF2 - logF1);
      return values[i] + t * (values[i + 1] - values[i]);
    }
  }
  return values[values.length - 1];
}

/**
 * Compute Bode magnitude (dB), continuously unwrapped phase (deg),
 * DC gain, UGBW (0 dB crossing), Phase Margin, and Gain Margin.
 */
export function computeBodeFromComplex(
  frequency: number[],
  H: Complex[]
): BodeMetrics {
  const n = Math.min(frequency.length, H.length);
  const magDb: number[] = new Array(n);
  const phaseDeg: number[] = new Array(n);

  let prevPhase = 0;
  for (let i = 0; i < n; i++) {
    const mag = Math.hypot(H[i].real, H[i].imag);
    magDb[i] = mag > 1e-30 ? 20 * Math.log10(mag) : -600;

    let deg = (Math.atan2(H[i].imag, H[i].real) * 180) / Math.PI;
    if (i === 0) {
      // Keep initial phase inside (-180, 180]
      phaseDeg[i] = deg;
      prevPhase = deg;
    } else {
      let delta = deg - prevPhase;
      while (delta > 180) {
        deg -= 360;
        delta -= 360;
      }
      while (delta < -180) {
        deg += 360;
        delta += 360;
      }
      phaseDeg[i] = deg;
      prevPhase = deg;
    }
  }

  const dcGainDb = n > 0 ? magDb[0] : -Infinity;

  // Find first downward 0 dB crossing for UGBW
  let ugbwHz: number | null = null;
  let phaseMarginDeg: number | null = null;
  for (let i = 0; i < n - 1; i++) {
    if (magDb[i] >= 0 && magDb[i + 1] < 0) {
      ugbwHz = interpCrossing(
        frequency[i],
        magDb[i],
        frequency[i + 1],
        magDb[i + 1],
        0
      );
      const phaseAtUgbw = interpAtFreq(frequency, phaseDeg, ugbwHz);
      phaseMarginDeg = 180 + phaseAtUgbw;
      break;
    }
  }

  // Find first downward -180 deg crossing for Gain Margin
  let f180Hz: number | null = null;
  let gainMarginDb: number | null = null;
  for (let i = 0; i < n - 1; i++) {
    if (phaseDeg[i] >= -180 && phaseDeg[i + 1] < -180) {
      f180Hz = interpCrossing(
        frequency[i],
        phaseDeg[i],
        frequency[i + 1],
        phaseDeg[i + 1],
        -180
      );
      const magAt180 = interpAtFreq(frequency, magDb, f180Hz);
      gainMarginDb = -magAt180;
      break;
    }
  }

  return {
    magDb,
    phaseDeg,
    dcGainDb,
    ugbwHz,
    phaseMarginDeg,
    gainMarginDb,
    f180Hz,
  };
}
