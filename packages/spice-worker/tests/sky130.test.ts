import { describe, expect, it, afterAll } from "vitest";
import { SpiceEngine } from "../src/engine.js";
import { getSky130CornerModels, SKY130_PDK_META } from "../src/pdk/index.js";

function buildMillerOtaNetlist(params: {
  ccPf: number;
  rzOhm: number;
  cloadPf: number;
  ibiasUa: number;
  stbMode: boolean;
}) {
  const rz = params.rzOhm <= 0 ? 1e-3 : params.rzOhm;
  const feedback = params.stbMode
    ? "* @TIAN_PROBE\nVcm vinp 0 DC 0.40"
    : "Vfb vinn vout DC 0\nVin vinp 0 DC 0.40 AC 1";

  return `SKY130 2-Stage Miller OTA
VDD vdd 0 1.8
Ibias vb 0 ${params.ibiasUa}u
M5b vb vb vdd vdd sky130_pfet_01v8 W=20u L=1u ad=10p as=10p pd=41u ps=41u
M5 tail vb vdd vdd sky130_pfet_01v8 W=40u L=1u ad=20p as=20p pd=81u ps=81u
M7 vout vb vdd vdd sky130_pfet_01v8 W=80u L=1u ad=40p as=40p pd=161u ps=161u
M1 n1 vinn tail vdd sky130_pfet_01v8 W=40u L=0.5u ad=20p as=20p pd=81u ps=81u
M2 n2 vinp tail vdd sky130_pfet_01v8 W=40u L=0.5u ad=20p as=20p pd=81u ps=81u
M3 n1 n1 0 0 sky130_nfet_01v8 W=6u L=1u ad=3p as=3p pd=13u ps=13u
M4 n2 n1 0 0 sky130_nfet_01v8 W=6u L=1u ad=3p as=3p pd=13u ps=13u
M6 vout n2 0 0 sky130_nfet_01v8 W=24u L=1u ad=12p as=12p pd=49u ps=49u
Rz n2 nrz ${rz}
Cc nrz vout ${params.ccPf}p
Cload vout 0 ${params.cloadPf}p
${feedback}
`;
}

function buildCommonSourceNetlist(cloadPf = 1, ibiasUa = 20) {
  return `SKY130 Common-Source Stage
VDD vdd 0 1.8
Ibias vb 0 ${ibiasUa}u
Mbias vb vb vdd vdd sky130_pfet_01v8 W=10u L=1u ad=5p as=5p pd=21u ps=21u
M2 vout vb vdd vdd sky130_pfet_01v8 W=20u L=1u ad=10p as=10p pd=41u ps=41u
Vin vin 0 DC 0.72 AC 1
M1 vout vin 0 0 sky130_nfet_01v8 W=10u L=0.5u ad=5p as=5p pd=21u ps=21u
Cload vout 0 ${cloadPf}p
`;
}

describe("SKY130 BSIM4 PDK & circuit simulations", () => {
  const engine = new SpiceEngine();

  afterAll(() => {
    engine.reset();
  });

  it("bundles compact SKY130 corner cards with zero unresolved expressions", () => {
    expect(SKY130_PDK_META.totalBytes).toBeGreaterThan(100_000);
    expect(SKY130_PDK_META.totalBytes).toBeLessThan(260_000);
    for (const c of ["tt", "ss", "ff", "sf", "fs"] as const) {
      const text = getSky130CornerModels(c);
      // Subcircuit wrappers have {w}/{l}/{_ad}, model cards themselves must have zero braces
      const modelSection = text.slice(0, text.indexOf(".subckt sky130_fd_pr__nfet_01v8"));
      expect(modelSection).not.toContain("{");
      expect(modelSection).not.toContain("}");
      expect(modelSection).toContain(".model sky130_nfet_01v8.0 nmos");
      expect(modelSection).toContain(".model sky130_pfet_01v8.9 pmos");
    }
  });

  it("parses all 8 BSIM4 MOSFETs in the SKY130 2-Stage Miller OTA .op + show all", async () => {
    const netlist = buildMillerOtaNetlist({
      ccPf: 2.0,
      rzOhm: 4500,
      cloadPf: 2.0,
      ibiasUa: 20,
      stbMode: false,
    });
    const op = await engine.runOp(netlist, { corner: "tt", tempC: 27 });
    console.log("Miller OTA OP elapsedMs:", op.elapsedMs.toFixed(1), "mosfets:", op.mosfets.map((m) => `${m.name}:${m.region}:gm=${(m.gm*1e6).toFixed(1)}uS:vds=${Math.abs(m.vds).toFixed(3)}:vdsat=${Math.abs(m.vdsat).toFixed(3)}`));
    expect(op.errors).toEqual([]);
    expect(op.mosfets.length).toBe(8);

    const byName = new Map(op.mosfets.map((m) => [m.name, m]));
    for (const name of ["m1", "m2", "m3", "m4", "m5", "m5b", "m6", "m7"]) {
      const m = byName.get(name);
      expect(m, `missing MOSFET ${name}`).toBeDefined();
      expect(m!.gm).toBeGreaterThan(0);
      expect(m!.gds).toBeGreaterThan(0);
      expect(m!.cgs).toBeGreaterThan(0);
      expect(m!.cgd).toBeGreaterThan(0);
      expect(Math.abs(m!.vth)).toBeGreaterThan(0.3);
      expect(Math.abs(m!.vdsat)).toBeGreaterThan(0.01);
      expect(m!.region).toBe("saturation");
    }
  });

  it("separates Uncompensated (low PM) vs Compensated (PM >= 65 deg) Miller OTA via Tian .stb", async () => {
    const uncomp = await engine.runStb(
      buildMillerOtaNetlist({
        ccPf: 0.25,
        rzOhm: 0,
        cloadPf: 5.0,
        ibiasUa: 20,
        stbMode: true,
      }),
      { nodeA: "vout", nodeB: "vinn", pointsPerDecade: 40, fStart: 1, fStop: 1e9 },
      { corner: "tt", tempC: 27 }
    );
    const comp = await engine.runStb(
      buildMillerOtaNetlist({
        ccPf: 1.5,
        rzOhm: 1500,
        cloadPf: 2.0,
        ibiasUa: 20,
        stbMode: true,
      }),
      { nodeA: "vout", nodeB: "vinn", pointsPerDecade: 40, fStart: 1, fStop: 1e9 },
      { corner: "tt", tempC: 27 }
    );
    console.log("UNCOMP:", {
      dcGainDb: uncomp.dcGainDb.toFixed(2),
      ugbwMHz: ((uncomp.ugbwHz ?? 0) / 1e6).toFixed(2),
      pm: uncomp.phaseMarginDeg?.toFixed(2),
      gm: uncomp.gainMarginDb?.toFixed(2),
      ms: uncomp.elapsedMs.toFixed(1),
    });
    console.log("COMP:", {
      dcGainDb: comp.dcGainDb.toFixed(2),
      ugbwMHz: ((comp.ugbwHz ?? 0) / 1e6).toFixed(2),
      pm: comp.phaseMarginDeg?.toFixed(2),
      gm: comp.gainMarginDb?.toFixed(2),
      ms: comp.elapsedMs.toFixed(1),
    });

    expect(uncomp.dcGainDb).toBeGreaterThan(50);
    expect(uncomp.phaseMarginDeg).not.toBeNull();
    expect(uncomp.phaseMarginDeg!).toBeLessThan(35);

    expect(comp.dcGainDb).toBeGreaterThan(50);
    expect(comp.phaseMarginDeg).not.toBeNull();
    expect(comp.phaseMarginDeg!).toBeGreaterThanOrEqual(65);
  });

  it("shows expected physical shift across TT / SS / FF corners", async () => {
    const netlist = buildMillerOtaNetlist({
      ccPf: 2.0,
      rzOhm: 4500,
      cloadPf: 2.0,
      ibiasUa: 20,
      stbMode: true,
    });
    const opSs = await engine.runOp(netlist.replace("* @TIAN_PROBE", "Vfb vinn vout DC 0").replace("Vcm vinp 0 DC 0.40", "Vin vinp 0 DC 0.40"), { corner: "ss", tempC: 27 });
    const opFf = await engine.runOp(netlist.replace("* @TIAN_PROBE", "Vfb vinn vout DC 0").replace("Vcm vinp 0 DC 0.40", "Vin vinp 0 DC 0.40"), { corner: "ff", tempC: 27 });

    const m1Ss = opSs.mosfets.find((m) => m.name === "m1")!;
    const m1Ff = opFf.mosfets.find((m) => m.name === "m1")!;
    expect(Math.abs(m1Ss.vth)).not.toBe(Math.abs(m1Ff.vth));

    const stbSs = await engine.runStb(netlist, { nodeA: "vout", nodeB: "vinn", fStart: 1, fStop: 1e9 }, { corner: "ss", tempC: 125 });
    const stbFf = await engine.runStb(netlist, { nodeA: "vout", nodeB: "vinn", fStart: 1, fStop: 1e9 }, { corner: "ff", tempC: -40 });
    expect(stbSs.ugbwHz!).toBeLessThan(stbFf.ugbwHz!);
    console.log("Corners: SS/125C UGBW=", (stbSs.ugbwHz! / 1e6).toFixed(2), "MHz, FF/-40C UGBW=", (stbFf.ugbwHz! / 1e6).toFixed(2), "MHz");
  });

  it("simulates SKY130 Common-Source Stage with >20 dB gain and finite -3dB bandwidth", async () => {
    const cs = buildCommonSourceNetlist();
    const ac = await engine.runAc(cs, { pointsPerDecade: 30, fStart: 10, fStop: 1e9 });
    const vout = ac.signals["v(vout)"];
    expect(vout).toBeDefined();
    const dcMagDb = 20 * Math.log10(Math.hypot(vout[0].real, vout[0].imag));
    const endMagDb = 20 * Math.log10(Math.hypot(vout[vout.length - 1].real, vout[vout.length - 1].imag));
    console.log("CS DC Gain dB:", dcMagDb.toFixed(2), "High-freq dB:", endMagDb.toFixed(2));
    expect(dcMagDb).toBeGreaterThan(20);
    expect(endMagDb).toBeLessThan(dcMagDb - 10);
  });

  it("produces deterministic identical results across 10 consecutive runs (clean state reset)", async () => {
    const netlist = buildMillerOtaNetlist({
      ccPf: 2.0,
      rzOhm: 4500,
      cloadPf: 2.0,
      ibiasUa: 20,
      stbMode: true,
    });
    const dcGains: number[] = [];
    const pms: number[] = [];
    for (let i = 0; i < 10; i++) {
      const r = await engine.runStb(netlist, { nodeA: "vout", nodeB: "vinn", pointsPerDecade: 20, fStart: 10, fStop: 1e9 });
      dcGains.push(r.dcGainDb);
      pms.push(r.phaseMarginDeg ?? NaN);
    }
    for (let i = 1; i < 10; i++) {
      expect(Math.abs(dcGains[i] - dcGains[0])).toBeLessThan(1e-6);
      expect(Math.abs(pms[i] - pms[0])).toBeLessThan(1e-6);
    }
  });
});
