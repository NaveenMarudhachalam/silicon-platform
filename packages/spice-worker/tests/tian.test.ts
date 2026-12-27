import { describe, expect, it, afterAll } from "vitest";
import { SpiceEngine } from "../src/engine.js";

describe("Tian bidirectional .stb loop-gain analysis", () => {
  const engine = new SpiceEngine();

  afterAll(() => {
    engine.reset();
  });

  // Analytic 2-pole inverting amplifier in unity feedback:
  // A(s) = -1000 / ((1 + s / wp1) * (1 + s / wp2))
  // fp1 = 1 kHz, fp2 = 200 kHz, with finite Ro = 10k and Rin = 100k!
  // Exact loop gain (with loading factor Rin/(Rin+Ro)):
  // T0 = 1000 * (100k / 110k) = 909.0909 (59.172 dB)
  // f1 = 1 kHz, f2 = 200 kHz (actually pole 2 sees Ro||Rin = 9.09k? No, E1 buffers internal poles)
  // Let's make it exact analytically:
  // Stage 1: V(p1) = 1000 * V(in_err) via R1=1k, C1=1/(2*pi*1k*1k) = 159.15494nF -> fp1 = 1 kHz
  // Stage 2: V(p2) = -1 * V(p1) via R2=1k, C2=1/(2*pi*1k*200k) = 795.7747pF -> fp2 = 200 kHz
  // Output buffer with finite Ro = 10k driving feedback node `fb_a`, Tian probe bridges `fb_a` -> `fb_b`,
  // and `fb_b` connects straight to inverting input `in_err` with finite Rin = 100k.
  const makeTwoPoleNetlist = () => {
    const r1 = 1000;
    const c1 = 1 / (2 * Math.PI * r1 * 1e3); // 1 kHz
    const r2 = 1000;
    const c2 = 1 / (2 * Math.PI * r2 * 2e5); // 200 kHz
    return `Analytic 2-pole Tian test
Rin in_err 0 100k
E1 p1_raw 0 0 in_err 1000
R1 p1_raw p1 ${r1}
C1 p1 0 ${c1}
E2 p2_raw 0 p1 0 1
R2 p2_raw p2 ${r2}
C2 p2 0 ${c2}
Eout out_raw 0 p2 0 1
Ro out_raw fb_a 10k
* @TIAN_PROBE
Rlink fb_b in_err 1e-3
`;
  };

  const analyticT = (f: number) => {
    const t0 = 1000 * (100e3 / 110e3);
    // Complex T(jw) = t0 / ((1 + j*f/f1) * (1 + j*f/f2))
    const a1 = 1;
    const b1 = f / 1e3;
    const a2 = 1;
    const b2 = f / 2e5;
    const dr = a1 * a2 - b1 * b2;
    const di = a1 * b2 + a2 * b1;
    const denom = dr * dr + di * di;
    return {
      magDb: 20 * Math.log10(t0 / Math.sqrt(denom)),
      phaseDeg: (Math.atan2(-di, dr) * 180) / Math.PI,
    };
  };

  it("matches closed-form 2-pole analytic DC gain, UGBW, and phase margin with finite loading", async () => {
    const netlist = makeTwoPoleNetlist();
    const res = await engine.runStb(
      netlist,
      { nodeA: "fb_a", nodeB: "fb_b", pointsPerDecade: 60, fStart: 1, fStop: 1e8 },
      { includeSky130: false }
    );

    const exactDc = analyticT(1).magDb;
    expect(Math.abs(res.dcGainDb - exactDc)).toBeLessThan(0.1);
    expect(Math.abs(res.phaseDeg[0] - analyticT(1).phaseDeg)).toBeLessThan(0.3);

    // Analytic UGBW: solve (t0^2) = (1 + (f/1e3)^2) * (1 + (f/2e5)^2)
    const t0 = 1000 * (100e3 / 110e3);
    const u1 = 1e6;
    const u2 = 4e10;
    const f2 = (-(u1 + u2) + Math.sqrt((u1 + u2) ** 2 + 4 * u1 * u2 * (t0 ** 2 - 1))) / 2;
    const expectedUgbw = Math.sqrt(f2);
    const expectedPm = 180 + analyticT(expectedUgbw).phaseDeg;

    expect(res.ugbwHz).not.toBeNull();
    expect(res.phaseMarginDeg).not.toBeNull();
    expect(Math.abs(res.ugbwHz! - expectedUgbw) / expectedUgbw).toBeLessThan(0.01);
    expect(Math.abs(res.phaseMarginDeg! - expectedPm)).toBeLessThan(0.3);
    expect(res.isStable).toBe(true);
  });

  it("is direction-independent when nodeA and nodeB are reversed", async () => {
    const netlist = makeTwoPoleNetlist();
    const fwd = await engine.runStb(
      netlist,
      { nodeA: "fb_a", nodeB: "fb_b", pointsPerDecade: 30, fStart: 10, fStop: 1e7 },
      { includeSky130: false }
    );
    const rev = await engine.runStb(
      netlist,
      { nodeA: "fb_b", nodeB: "fb_a", pointsPerDecade: 30, fStart: 10, fStop: 1e7 },
      { includeSky130: false }
    );

    expect(Math.abs(fwd.dcGainDb - rev.dcGainDb)).toBeLessThan(0.01);
    expect(Math.abs(fwd.ugbwHz! - rev.ugbwHz!) / fwd.ugbwHz!).toBeLessThan(0.001);
    expect(Math.abs(fwd.phaseMarginDeg! - rev.phaseMarginDeg!)).toBeLessThan(0.05);
  });
});
