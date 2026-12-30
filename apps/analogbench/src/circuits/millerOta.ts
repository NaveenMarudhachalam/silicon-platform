import type { CircuitTopology } from "@siliconkit/xray-math";

export interface MillerOtaParams {
  ccPf: number;
  rzOhm: number;
  cloadPf: number;
  ibiasUa: number;
  wM1Um: number;
}

export const MILLER_OTA_PRESETS = {
  compensated: {
    label: "Compensated (PM ≥ 65°)",
    params: { ccPf: 1.5, rzOhm: 1500, cloadPf: 2.0, ibiasUa: 20, wM1Um: 40 },
  },
  uncompensated: {
    label: "Uncompensated (RHP Zero)",
    params: { ccPf: 0.25, rzOhm: 0, cloadPf: 5.0, ibiasUa: 20, wM1Um: 40 },
  },
  overNulled: {
    label: "Over-Nulled (LHP Zero)",
    params: { ccPf: 1.5, rzOhm: 3000, cloadPf: 2.0, ibiasUa: 20, wM1Um: 40 },
  },
} as const;

export function millerParamsEqual(a: MillerOtaParams, b: MillerOtaParams): boolean {
  return (
    Math.abs(a.ccPf - b.ccPf) < 1e-6 &&
    Math.abs(a.rzOhm - b.rzOhm) < 1e-3 &&
    Math.abs(a.cloadPf - b.cloadPf) < 1e-6 &&
    Math.abs(a.ibiasUa - b.ibiasUa) < 1e-6 &&
    Math.abs(a.wM1Um - b.wM1Um) < 1e-6
  );
}

/**
 * SKY130 2-Stage Miller OTA with PMOS input diff pair (negative feedback verified).
 * Vcm = 0.40 V ensures all 8 MOSFETs stay cleanly in saturation across 1.8 V VDD.
 * Explicit AD/AS/PD/PS yield physically realistic SKY130 junction capacitances.
 */
export function buildMillerOtaNetlist(
  params: MillerOtaParams,
  mode: "stb" | "closed-loop-ac"
): string {
  const rz = params.rzOhm <= 0 ? 1e-3 : params.rzOhm;
  const w1 = params.wM1Um;
  const ad1 = w1 * 0.5;
  const pd1 = 2 * (w1 + 0.5);
  const feedback =
    mode === "stb"
      ? "* @TIAN_PROBE\nVcm vinp 0 DC 0.40"
      : "Vfb vinn vout DC 0\nVin vinp 0 DC 0.40 AC 1";

  return `SKY130 2-Stage Miller OTA (VDD=1.8V, Vcm=0.40V)
VDD vdd 0 1.8
Ibias vb 0 ${params.ibiasUa}u
* Bias & tail current mirror (1:2:4 ratio)
M5b vb vb vdd vdd sky130_pfet_01v8 W=20u L=1u ad=10p as=10p pd=41u ps=41u
M5 tail vb vdd vdd sky130_pfet_01v8 W=40u L=1u ad=20p as=20p pd=81u ps=81u
M7 vout vb vdd vdd sky130_pfet_01v8 W=80u L=1u ad=40p as=40p pd=161u ps=161u
* Stage 1: PMOS differential input pair (M1 gate=vinn for negative feedback)
M1 n1 vinn tail vdd sky130_pfet_01v8 W=${w1}u L=0.5u ad=${ad1}p as=${ad1}p pd=${pd1}u ps=${pd1}u
M2 n2 vinp tail vdd sky130_pfet_01v8 W=${w1}u L=0.5u ad=${ad1}p as=${ad1}p pd=${pd1}u ps=${pd1}u
* Stage 1: NMOS active mirror load
M3 n1 n1 0 0 sky130_nfet_01v8 W=6u L=1u ad=3p as=3p pd=13u ps=13u
M4 n2 n1 0 0 sky130_nfet_01v8 W=6u L=1u ad=3p as=3p pd=13u ps=13u
* Stage 2: NMOS CS driver (4x M4 for zero systematic offset)
M6 vout n2 0 0 sky130_nfet_01v8 W=24u L=1u ad=12p as=12p pd=49u ps=49u
* Miller compensation network (Rz + Cc) and load cap
Rz n2 nrz ${rz}
Cc nrz vout ${params.ccPf}p
Cload vout 0 ${params.cloadPf}p
${feedback}
`;
}

export function buildMillerTopology(params: MillerOtaParams): CircuitTopology {
  return {
    mosfets: [
      { name: "m5b", d: "vb", g: "vb", s: "vdd", b: "vdd" },
      { name: "m5", d: "tail", g: "vb", s: "vdd", b: "vdd" },
      { name: "m7", d: "vout", g: "vb", s: "vdd", b: "vdd" },
      { name: "m1", d: "n1", g: "vinn", s: "tail", b: "vdd" },
      { name: "m2", d: "n2", g: "vinp", s: "tail", b: "vdd" },
      { name: "m3", d: "n1", g: "n1", s: "0", b: "0" },
      { name: "m4", d: "n2", g: "n1", s: "0", b: "0" },
      { name: "m6", d: "vout", g: "n2", s: "0", b: "0" },
    ],
    passives: [
      { id: "Rz", kind: "r", nodeA: "n2", nodeB: "nrz", value: Math.max(params.rzOhm, 1e-3) },
      { id: "Cc", kind: "c", nodeA: "nrz", nodeB: "vout", value: params.ccPf * 1e-12 },
      { id: "Cload", kind: "c", nodeA: "vout", nodeB: "0", value: params.cloadPf * 1e-12 },
    ],
    acGroundNodes: ["vdd", "vinp"],
    inputNode: "vinp",
    outputNode: "vout",
    feedbackNode: "vinn",
  };
}
