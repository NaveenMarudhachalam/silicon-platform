export interface CommonSourceParams {
  cloadPf: number;
  ibiasUa: number;
  vgsV: number;
}

export const DEFAULT_CS_PARAMS: CommonSourceParams = {
  cloadPf: 1.0,
  ibiasUa: 20,
  vgsV: 0.72,
};

/**
 * SKY130 Common-Source Stage with PMOS active current-source load.
 */
export function buildCommonSourceNetlist(params: CommonSourceParams): string {
  return `SKY130 Common-Source Amplifier (VDD=1.8V)
VDD vdd 0 1.8
Ibias vb 0 ${params.ibiasUa}u
Mbias vb vb vdd vdd sky130_pfet_01v8 W=10u L=1u ad=5p as=5p pd=21u ps=21u
M2 vout vb vdd vdd sky130_pfet_01v8 W=20u L=1u ad=10p as=10p pd=41u ps=41u
Vin vin 0 DC ${params.vgsV} AC 1
M1 vout vin 0 0 sky130_nfet_01v8 W=10u L=0.5u ad=5p as=5p pd=21u ps=21u
Cload vout 0 ${params.cloadPf}p
`;
}
