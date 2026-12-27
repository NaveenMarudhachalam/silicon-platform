export interface MillerOtaParams {
  ccPf: number;
  rzOhm: number;
  cloadPf: number;
  ibiasUa: number;
}

export const MILLER_OTA_PRESETS = {
  compensated: {
    label: "Compensated (PM ≥ 65°)",
    params: { ccPf: 1.5, rzOhm: 1500, cloadPf: 2.0, ibiasUa: 20 },
  },
  uncompensated: {
    label: "Uncompensated (Low PM)",
    params: { ccPf: 0.25, rzOhm: 0, cloadPf: 5.0, ibiasUa: 20 },
  },
} as const;

/**
 * SKY130 2-Stage Miller OTA with PMOS input diff pair (negative feedback verified).
 * Vcm = 0.40 V ensures all 8 MOSFETs stay cleanly in saturation across 1.8 V VDD.
 * Explicit AD/AS/PD/PS yield physically realistic SKY130 junction capacitances.
 */
export function buildMillerOtaNetlist(
  params: MillerOtaParams,
  mode: "stb" | "closed-loop-ac"
): string {
  // Never emit a 0-ohm resistor in ngspice
  const rz = params.rzOhm <= 0 ? 1e-3 : params.rzOhm;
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
M1 n1 vinn tail vdd sky130_pfet_01v8 W=40u L=0.5u ad=20p as=20p pd=81u ps=81u
M2 n2 vinp tail vdd sky130_pfet_01v8 W=40u L=0.5u ad=20p as=20p pd=81u ps=81u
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
