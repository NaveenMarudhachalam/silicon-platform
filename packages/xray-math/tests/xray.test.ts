import { describe, expect, it, afterAll } from "vitest";
import { SpiceEngine } from "@siliconkit/spice-worker";
import type { MosOpParams } from "@siliconkit/spice-worker";
import {
  computeNoiseBlame,
  computeXrayBode,
  deflateMatrixPencil,
  makeLogFrequencies,
  realSchurEigenvalues,
  solvePolesAndZeros,
  stampSmallSignalMna,
} from "../src/index.js";
import type { CircuitTopology } from "../src/index.js";

function buildMillerOtaNetlist(ccPf: number, rzOhm: number, cloadPf: number) {
  const rz = rzOhm <= 0 ? 1e-3 : rzOhm;
  return `SKY130 2-Stage Miller OTA
VDD vdd 0 1.8
Ibias vb 0 20u
M5b vb vb vdd vdd sky130_pfet_01v8 W=20u L=1u ad=10p as=10p pd=41u ps=41u
M5 tail vb vdd vdd sky130_pfet_01v8 W=40u L=1u ad=20p as=20p pd=81u ps=81u
M7 vout vb vdd vdd sky130_pfet_01v8 W=80u L=1u ad=40p as=40p pd=161u ps=161u
M1 n1 vinn tail vdd sky130_pfet_01v8 W=40u L=0.5u ad=20p as=20p pd=81u ps=81u
M2 n2 vinp tail vdd sky130_pfet_01v8 W=40u L=0.5u ad=20p as=20p pd=81u ps=81u
M3 n1 n1 0 0 sky130_nfet_01v8 W=6u L=1u ad=3p as=3p pd=13u ps=13u
M4 n2 n1 0 0 sky130_nfet_01v8 W=6u L=1u ad=3p as=3p pd=13u ps=13u
M6 vout n2 0 0 sky130_nfet_01v8 W=24u L=1u ad=12p as=12p pd=49u ps=49u
Rz n2 nrz ${rz}
Cc nrz vout ${ccPf}p
Cload vout 0 ${cloadPf}p
* @TIAN_PROBE
Vcm vinp 0 DC 0.40
`;
}

function buildMillerTopology(ccPf: number, rzOhm: number, cloadPf: number): CircuitTopology {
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
      { id: "Rz", kind: "r", nodeA: "n2", nodeB: "nrz", value: Math.max(rzOhm, 1e-3) },
      { id: "Cc", kind: "c", nodeA: "nrz", nodeB: "vout", value: ccPf * 1e-12 },
      { id: "Cload", kind: "c", nodeA: "vout", nodeB: "0", value: cloadPf * 1e-12 },
    ],
    acGroundNodes: ["vdd", "vinp"],
    inputNode: "vinp",
    outputNode: "vout",
    feedbackNode: "vinn",
  };
}

function makeAnalyticMos(name: string, gm: number, gds: number): MosOpParams {
  return {
    name,
    rawName: name,
    model: "analytic",
    type: "nmos",
    id: 1e-4,
    absId: 1e-4,
    vgs: 0.8,
    vds: 0.8,
    vbs: 0,
    vth: 0.5,
    vdsat: 0.2,
    vov: 0.3,
    vdsMargin: 0.6,
    region: "saturation",
    gm,
    gds,
    gmbs: 0,
    gmOverId: gm / 1e-4,
    ro: 1 / gds,
    intrinsicGain: gm / gds,
    cgs: 0,
    cgd: 0,
    cgb: 0,
    cdb: 0,
    csb: 0,
    cgg: 0,
    capbd: 0,
    capbs: 0,
    rawParams: { gm, gds, gmbs: 0 },
  };
}

describe("@siliconkit/xray-math — Exit Gate 0B", () => {
  const engine = new SpiceEngine();

  afterAll(() => {
    engine.reset();
  });

  it("deflates singular-C algebraic nodes cleanly with zero NaN/Inf poles", () => {
    // 3-node resistive divider + single RC capacitor on node `out`:
    //   n1 -- R1=1k -- n2 -- R2=1k -- out -- C1=1n -- GND, plus R3=2k to GND
    // Effective R at `out` = (R1 + R2) || R3 = 1k || 2k? No: n2 has R1 to gnd, R2 to out => R_th = 1k
    // Wait: node 0 is gnd: R1(0, n1)=1k, R2(n1, out)=1k, R3(out, 0)=2k, C1(out, 0)=1n
    // R_th at out = (1k + 1k) || 2k = 1k => f_p = 1 / (2*pi*1k*1n) = 159.15494 kHz
    const G = new Float64Array([
      1e-3 + 1e-3, -1e-3,
      -1e-3, 1e-3 + 0.5e-3,
    ]);
    const C = new Float64Array([
      0, 0,
      0, 1e-9,
    ]);
    const def = deflateMatrixPencil(G, C, 2);
    expect(def.dimension).toBe(1);
    const eigs = realSchurEigenvalues(def.A, def.dimension);
    expect(eigs.length).toBe(1);
    const fHz = Math.abs(eigs[0].real) / (2 * Math.PI);
    const expected = 1 / (2 * Math.PI * 1000 * 1e-9);
    expect(Math.abs(fHz - expected) / expected).toBeLessThan(1e-6);
    expect(eigs[0].real).toBeLessThan(0);
  });

  it("tracks analytic Miller RHP -> LHP zero accurately with culprit attribution", () => {
    const gm1 = 200e-6;
    const gds1 = 5e-6;
    const gm2 = 1e-3;
    const gds2 = 10e-6;
    const cc = 1e-12;
    const cload = 2e-12;

    const makeTopo = (rz: number): CircuitTopology => ({
      mosfets: [
        { name: "m1", d: "n1", g: "vin", s: "0", b: "0" },
        { name: "m2", d: "vout", g: "n1", s: "0", b: "0" },
      ],
      passives: [
        { id: "Rz", kind: "r", nodeA: "n1", nodeB: "nrz", value: rz },
        { id: "Cc", kind: "c", nodeA: "nrz", nodeB: "vout", value: cc },
        { id: "Cload", kind: "c", nodeA: "vout", nodeB: "0", value: cload },
      ],
      acGroundNodes: [],
      inputNode: "vin",
      outputNode: "vout",
    });

    const mos = [makeAnalyticMos("m1", gm1, gds1), makeAnalyticMos("m2", gm2, gds2)];

    // Case 1: Rz = 0 -> exact RHP zero at +gm2 / (2*pi*Cc)
    const mna0 = stampSmallSignalMna(makeTopo(1e-3), mos);
    const pz0 = solvePolesAndZeros(mna0);
    expect(pz0.zeros.length).toBeGreaterThanOrEqual(1);
    const zRhp = pz0.zeros[0];
    const expectedRhpHz = gm2 / (2 * Math.PI * cc);
    expect(zRhp.isRhp).toBe(true);
    expect(Math.abs(zRhp.realHz - expectedRhpHz) / expectedRhpHz).toBeLessThan(0.002);
    const topZeroDevs0 = zRhp.culprits.map((c) => c.device);
    expect(topZeroDevs0).toContain("cc");
    expect(topZeroDevs0).toContain("m2");

    // Case 2: Rz = 2 / gm2 = 2000 ohm -> exact LHP zero at -1 / (2*pi*Cc*(Rz - 1/gm2))
    const rzLhp = 2 / gm2;
    const mnaLhp = stampSmallSignalMna(makeTopo(rzLhp), mos);
    const pzLhp = solvePolesAndZeros(mnaLhp);
    expect(pzLhp.zeros.length).toBeGreaterThanOrEqual(1);
    const zLhp = pzLhp.zeros[0];
    const expectedLhpHz = -1 / (2 * Math.PI * cc * (rzLhp - 1 / gm2));
    expect(zLhp.isRhp).toBe(false);
    expect(Math.abs(zLhp.realHz - expectedLhpHz) / Math.abs(expectedLhpHz)).toBeLessThan(0.002);
    expect(zLhp.culprits.map((c) => c.device)).toContain("rz");
  });

  it("matches full nonlinear SKY130 BSIM4 ngspice Tian .stb within <3% across 3 compensation cases (Exit Gate 0B)", async () => {
    const cases = [
      { label: "Uncompensated", ccPf: 0.25, rzOhm: 0, cloadPf: 5.0, expectRhp: true },
      { label: "Compensated", ccPf: 1.5, rzOhm: 1500, cloadPf: 2.0, expectRhp: false },
      { label: "Over-nulled", ccPf: 1.5, rzOhm: 3000, cloadPf: 2.0, expectRhp: false },
    ];
    const freqs = makeLogFrequencies(1, 1e9, 25);

    for (const c of cases) {
      const netlist = buildMillerOtaNetlist(c.ccPf, c.rzOhm, c.cloadPf);
      const opNet = netlist
        .replace("* @TIAN_PROBE", "Vfb vinn vout DC 0")
        .replace("Vcm vinp 0 DC 0.40", "Vin vinp 0 DC 0.40");

      const op = await engine.runOp(opNet, { corner: "tt", tempC: 27 });
      const stb = await engine.runStb(
        netlist,
        { nodeA: "vout", nodeB: "vinn", pointsPerDecade: 30, fStart: 1, fStop: 1e9 },
        { corner: "tt", tempC: 27 }
      );

      const topo = buildMillerTopology(c.ccPf, c.rzOhm, c.cloadPf);
      const mna = stampSmallSignalMna(topo, op.mosfets);
      const bode = computeXrayBode(mna, freqs);
      const pz = solvePolesAndZeros(mna);

      const dcErrDb = Math.abs(bode.dcGainDb - stb.dcGainDb);
      const ugbwErrPct =
        (Math.abs((bode.ugbwHz ?? 0) - (stb.ugbwHz ?? 0)) / (stb.ugbwHz ?? 1)) * 100;
      const pmErrDeg = Math.abs((bode.phaseMarginDeg ?? 0) - (stb.phaseMarginDeg ?? 0));

      const rhpZero = pz.zeros.find((z) => z.isRhp && z.freqHz < 9e8);
      console.log(
        `[${c.label}] DCΔ=${dcErrDb.toFixed(3)}dB UGBWΔ=${ugbwErrPct.toFixed(2)}% PMΔ=${pmErrDeg.toFixed(2)}° ` +
          `(X-Ray: ${bode.dcGainDb.toFixed(2)}dB/${((bode.ugbwHz ?? 0) / 1e6).toFixed(2)}MHz/${bode.phaseMarginDeg?.toFixed(2)}°, ` +
          `BSIM4: ${stb.dcGainDb.toFixed(2)}dB/${((stb.ugbwHz ?? 0) / 1e6).toFixed(2)}MHz/${stb.phaseMarginDeg?.toFixed(2)}°) ` +
          `pzMs=${pz.solveMs.toFixed(2)}ms bodeMs=${bode.solveMs.toFixed(2)}ms`
      );
      console.log(`  Zeros:`, pz.zeros.slice(0, 3).map((z) => z.summary));
      console.log(`  Poles:`, pz.poles.slice(0, 3).map((p) => p.summary));

      expect(dcErrDb).toBeLessThan(1.0);
      expect(ugbwErrPct).toBeLessThan(3.0);
      expect(pmErrDeg).toBeLessThan(2.5);

      if (c.expectRhp) {
        expect(rhpZero, "expected RHP zero when Rz = 0").toBeDefined();
      } else {
        const millerZero = pz.zeros.find((z) => z.freqHz > 1e7 && z.freqHz < 1e9 && !z.isRhp);
        expect(millerZero, `expected LHP Miller zero when Rz = ${c.rzOhm}`).toBeDefined();
        expect(rhpZero, `expected no low-freq RHP zero when Rz = ${c.rzOhm}`).toBeUndefined();
      }
    }
  });

  it("solves 20 consecutive X-Ray MNA + Pole/Zero + 90-pt Bode frames in <5 ms average (60 FPS)", async () => {
    const netlist = buildMillerOtaNetlist(1.5, 1500, 2.0)
      .replace("* @TIAN_PROBE", "Vfb vinn vout DC 0")
      .replace("Vcm vinp 0 DC 0.40", "Vin vinp 0 DC 0.40");
    const op = await engine.runOp(netlist, { corner: "tt", tempC: 27 });
    const freqs = makeLogFrequencies(1, 1e9, 10);

    // Warm-up JIT
    const warmTopo = buildMillerTopology(1.5, 1500, 2.0);
    solvePolesAndZeros(stampSmallSignalMna(warmTopo, op.mosfets));
    computeXrayBode(stampSmallSignalMna(warmTopo, op.mosfets), freqs);

    const t0 = performance.now();
    for (let i = 0; i < 20; i++) {
      const rz = i * 200;
      const topo = buildMillerTopology(1.5, rz, 2.0);
      const mna = stampSmallSignalMna(topo, op.mosfets);
      solvePolesAndZeros(mna);
      computeXrayBode(mna, freqs);
    }
    const avgMs = (performance.now() - t0) / 20;
    console.log(`60 FPS X-Ray benchmark: ${avgMs.toFixed(2)} ms/frame avg over 20 frames`);
    expect(avgMs).toBeLessThan(5.0);
  });

  it("computes per-MOSFET noise blame summing to 100% with Stage 1 dominating", async () => {
    const netlist = buildMillerOtaNetlist(1.5, 1500, 2.0)
      .replace("* @TIAN_PROBE", "Vfb vinn vout DC 0")
      .replace("Vcm vinp 0 DC 0.40", "Vin vinp 0 DC 0.40");
    const op = await engine.runOp(netlist, { corner: "tt", tempC: 27 });
    const topo = buildMillerTopology(1.5, 1500, 2.0);
    const mna = stampSmallSignalMna(topo, op.mosfets);

    const nb = computeNoiseBlame(mna, topo, op.mosfets, 1e4, 27);
    const totalPct = nb.entries.reduce((acc, e) => acc + e.totalContributionPct, 0);
    expect(Math.abs(totalPct - 100)).toBeLessThan(0.1);
    expect(nb.inputReferredNoiseNvRtHz).toBeGreaterThan(0);

    const stage1Pct = nb.entries
      .filter((e) => ["m1", "m2", "m3", "m4"].includes(e.device))
      .reduce((acc, e) => acc + e.totalContributionPct, 0);
    console.log(
      `Noise @10kHz: in=${nb.inputReferredNoiseNvRtHz.toFixed(1)}nV/√Hz, Stage1=${stage1Pct.toFixed(1)}%`,
      nb.entries.map((e) => `${e.device}:${e.totalContributionPct.toFixed(1)}%`)
    );
    expect(stage1Pct).toBeGreaterThan(75);
  });
});
