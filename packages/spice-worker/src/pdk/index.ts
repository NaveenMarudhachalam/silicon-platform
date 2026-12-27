import type { ProcessCorner } from "../types.js";
import { SKY130_NMOS_TT, SKY130_PMOS_TT } from "./sky130_tt.js";
import { SKY130_NMOS_SS, SKY130_PMOS_SS } from "./sky130_ss.js";
import { SKY130_NMOS_FF, SKY130_PMOS_FF } from "./sky130_ff.js";

export {
  SKY130_NMOS_TT,
  SKY130_PMOS_TT,
  SKY130_NMOS_SS,
  SKY130_PMOS_SS,
  SKY130_NMOS_FF,
  SKY130_PMOS_FF,
};

/**
 * Compatibility subcircuit wrappers so both direct M-cards (sky130_nfet_01v8)
 * and official SKY130 X-cards (sky130_fd_pr__nfet_01v8) work seamlessly.
 * Units are standard SI meters (no .option scale=1u required).
 */
export const SKY130_SUBCKTS = `
* SKY130 compatibility subcircuits (SI meter units)
.subckt sky130_fd_pr__nfet_01v8 d g s b w=1u l=0.5u nf=1 m=1 ad=0 as=0 pd=0 ps=0
.param _ad={ad>0 ? ad : w*0.5u}
.param _as={as>0 ? as : w*0.5u}
.param _pd={pd>0 ? pd : 2*(w+0.5u)}
.param _ps={ps>0 ? ps : 2*(w+0.5u)}
M1 d g s b sky130_nfet_01v8 w={w} l={l} nf={nf} m={m} ad={_ad} as={_as} pd={_pd} ps={_ps}
.ends sky130_fd_pr__nfet_01v8

.subckt sky130_fd_pr__pfet_01v8 d g s b w=1u l=0.5u nf=1 m=1 ad=0 as=0 pd=0 ps=0
.param _ad={ad>0 ? ad : w*0.5u}
.param _as={as>0 ? as : w*0.5u}
.param _pd={pd>0 ? pd : 2*(w+0.5u)}
.param _ps={ps>0 ? ps : 2*(w+0.5u)}
M1 d g s b sky130_pfet_01v8 w={w} l={l} nf={nf} m={m} ad={_ad} as={_as} pd={_pd} ps={_ps}
.ends sky130_fd_pr__pfet_01v8
`;

/**
 * Returns the stripped SKY130 BSIM4 corner model cards (NMOS + PMOS + subckt wrappers).
 * Standard semiconductor corner convention:
 * - sf = Slow NMOS / Fast PMOS
 * - fs = Fast NMOS / Slow PMOS
 */
export function getSky130CornerModels(corner: ProcessCorner = "tt"): string {
  switch (corner) {
    case "tt":
      return `${SKY130_NMOS_TT}\n${SKY130_PMOS_TT}\n${SKY130_SUBCKTS}`;
    case "ss":
      return `${SKY130_NMOS_SS}\n${SKY130_PMOS_SS}\n${SKY130_SUBCKTS}`;
    case "ff":
      return `${SKY130_NMOS_FF}\n${SKY130_PMOS_FF}\n${SKY130_SUBCKTS}`;
    case "sf":
      return `${SKY130_NMOS_SS}\n${SKY130_PMOS_FF}\n${SKY130_SUBCKTS}`;
    case "fs":
      return `${SKY130_NMOS_FF}\n${SKY130_PMOS_SS}\n${SKY130_SUBCKTS}`;
  }
}

export const SKY130_PDK_META = {
  name: "SKY130 (stripped 1.8V BSIM4.5)",
  license: "Apache-2.0",
  wRangeMeters: [3.5e-7, 1.0e-3] as const,
  lRangeMeters: [1.45e-7, 1.0e-4] as const,
  binsPerDevice: 10,
  totalBytes:
    SKY130_NMOS_TT.length +
    SKY130_PMOS_TT.length +
    SKY130_NMOS_SS.length +
    SKY130_PMOS_SS.length +
    SKY130_NMOS_FF.length +
    SKY130_PMOS_FF.length,
};
