import { Simulation } from "eecircuit-engine";
import type { ResultType } from "eecircuit-engine";
import { getSky130CornerModels } from "./pdk/index.js";
import {
  computeBodeFromComplex,
  extractComplexVector,
  extractFrequencyVector,
  extractRealVector,
  parseShowAllMosfets,
} from "./parser.js";
import { buildTianNetlists, computeTianLoopGain, formatFreqHz } from "./tian.js";
import type {
  AcResult,
  AcSweepConfig,
  Complex,
  NoiseResult,
  OpResult,
  SimOptions,
  StbResult,
  TianProbeConfig,
  TranResult,
} from "./types.js";

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function stripTrailingEnd(netlist: string): { title: string; body: string } {
  const lines = netlist.split(/\r?\n/);
  const title = lines[0]?.trim() || "SiliconKit Circuit";
  const rest = lines
    .slice(1)
    .filter((line) => line.trim().toLowerCase() !== ".end");
  return { title, body: rest.join("\n") };
}

function assembleNetlist(
  rawNetlist: string,
  opts: SimOptions,
  extraCards: string
): string {
  const { title, body } = stripTrailingEnd(rawNetlist);
  const corner = opts.corner ?? "tt";
  const tempC = opts.tempC ?? 27;
  const includeSky130 = opts.includeSky130 ?? true;

  const parts = [title];
  if (includeSky130) {
    parts.push(getSky130CornerModels(corner));
  }
  parts.push(`.temp ${tempC}`);
  parts.push(".option gmin=1e-12");
  parts.push(body);
  if (extraCards.trim()) {
    parts.push(extraCards.trim());
  }
  parts.push(".end");
  return parts.join("\n") + "\n";
}

function isFatalError(errors: string[]): boolean {
  return errors.some((e) =>
    /fatal|segmentation|abort|out of memory|run simulation\(s\) aborted/i.test(e)
  );
}

/**
 * Direct wrapper around eecircuit-engine (ngspice-WASM).
 * Intended to live inside a dedicated Web Worker (see `worker.ts`).
 * Can also be used directly in Node/Vitest integration tests.
 */
export class SpiceEngine {
  private sim: Simulation | null = null;
  private startPromise: Promise<void> | null = null;

  public async init(): Promise<void> {
    if (this.sim?.isInitialized()) return;
    if (this.startPromise) return this.startPromise;

    const sim = new Simulation();
    this.sim = sim;
    this.startPromise = sim.start().catch((err) => {
      this.sim = null;
      this.startPromise = null;
      throw err;
    });
    await this.startPromise;
  }

  /** Discard the WASM simulation instance so the next run boots cleanly. */
  public reset(): void {
    this.sim = null;
    this.startPromise = null;
  }

  private async execute(netlist: string): Promise<{
    result: ResultType;
    log: string;
    errors: string[];
  }> {
    await this.init();
    const sim = this.sim!;
    try {
      sim.setNetList(netlist);
      const result = await sim.runSim();
      const log = sim.getInfo();
      const errors = sim.getError().slice();

      if (isFatalError(errors)) {
        this.reset();
      }
      return { result, log, errors };
    } catch (err) {
      this.reset();
      throw err;
    }
  }

  public async runOp(netlist: string, opts: SimOptions = {}): Promise<OpResult> {
    const t0 = nowMs();
    const full = assembleNetlist(
      netlist,
      opts,
      [
        ".op",
        ".control",
        "set nomoremode",
        "set width=200",
        "op",
        "show all",
        ".endc",
      ].join("\n")
    );

    const { result, log, errors } = await this.execute(full);
    const nodeVoltages: Record<string, number> = {};
    const branchCurrents: Record<string, number> = {};

    if (result && result.data) {
      for (const entry of result.data) {
        const val = (entry.values as number[])?.[0];
        if (typeof val !== "number" || !Number.isFinite(val)) continue;
        const lower = entry.name.toLowerCase();
        if (entry.type === "current" || lower.includes("#branch") || lower.startsWith("i(")) {
          branchCurrents[lower] = val;
        } else {
          nodeVoltages[lower] = val;
        }
      }
    }

    const mosfets = parseShowAllMosfets(log);
    return {
      nodeVoltages,
      branchCurrents,
      mosfets,
      rawLog: log,
      errors,
      elapsedMs: nowMs() - t0,
    };
  }

  public async runAc(
    netlist: string,
    acConfig: AcSweepConfig = {},
    opts: SimOptions = {}
  ): Promise<AcResult> {
    const t0 = nowMs();
    const pts = acConfig.pointsPerDecade ?? 40;
    const fStart = formatFreqHz(acConfig.fStart ?? 1);
    const fStop = formatFreqHz(acConfig.fStop ?? 1e9);

    const full = assembleNetlist(
      netlist,
      opts,
      `.ac dec ${pts} ${fStart} ${fStop}`
    );

    const { result, log, errors } = await this.execute(full);
    const frequency = extractFrequencyVector(result);
    const signals: Record<string, Complex[]> = {};

    if (result && result.data && result.dataType === "complex") {
      for (const entry of result.data) {
        const lower = entry.name.toLowerCase();
        if (lower === "frequency") continue;
        const vec = extractComplexVector(result, entry.name);
        if (vec) signals[lower] = vec;
      }
    }

    return {
      frequency,
      signals,
      rawLog: log,
      errors,
      elapsedMs: nowMs() - t0,
    };
  }

  /**
   * Closed-loop bidirectional Tian stability analysis (.stb equivalent).
   * Runs voltage-injection and current-injection AC sweeps back-to-back
   * without breaking the DC feedback path.
   */
  public async runStb(
    netlist: string,
    probe: TianProbeConfig,
    opts: SimOptions = {}
  ): Promise<StbResult> {
    const t0 = nowMs();
    const { voltageInjection, currentInjection } = buildTianNetlists(
      netlist,
      probe
    );

    const vDeck = assembleNetlist(voltageInjection, opts, "");
    const iDeck = assembleNetlist(currentInjection, opts, "");

    const run1 = await this.execute(vDeck);
    const run2 = await this.execute(iDeck);

    const frequency = extractFrequencyVector(run1.result);
    const v1 = extractComplexVector(run1.result, `v(${probe.nodeB})`);
    const i1 = extractComplexVector(run1.result, "i(v_tian_v)");
    const v2 = extractComplexVector(run2.result, `v(${probe.nodeB})`);
    const i2 = extractComplexVector(run2.result, "i(v_tian_v)");

    if (!v1 || !i1 || !v2 || !i2 || frequency.length === 0) {
      const combinedErrors = [...run1.errors, ...run2.errors];
      throw new Error(
        `Tian .stb missing probe vectors for (${probe.nodeA}, ${probe.nodeB}). Errors: ${combinedErrors.join("; ")}`
      );
    }

    const loopGain = computeTianLoopGain(v1, i1, v2, i2);
    const bode = computeBodeFromComplex(frequency, loopGain);
    const isStable =
      bode.phaseMarginDeg !== null
        ? bode.phaseMarginDeg > 0 &&
          (bode.gainMarginDb === null || bode.gainMarginDb > 0)
        : bode.dcGainDb < 0;

    return {
      frequency,
      loopGain,
      ...bode,
      isStable,
      rawLog: `=== RUN 1 (V-inj) ===\n${run1.log}\n=== RUN 2 (I-inj) ===\n${run2.log}`,
      errors: [...run1.errors, ...run2.errors],
      elapsedMs: nowMs() - t0,
    };
  }

  public async runTran(
    netlist: string,
    tranCard: string,
    opts: SimOptions = {}
  ): Promise<TranResult> {
    const t0 = nowMs();
    const full = assembleNetlist(netlist, opts, tranCard);
    const { result, log, errors } = await this.execute(full);
    const time = extractRealVector(result, "time") ?? [];
    const signals: Record<string, number[]> = {};

    if (result && result.data && result.dataType === "real") {
      for (const entry of result.data) {
        const lower = entry.name.toLowerCase();
        if (lower === "time") continue;
        signals[lower] = (entry.values as number[]).slice();
      }
    }

    return {
      time,
      signals,
      rawLog: log,
      errors,
      elapsedMs: nowMs() - t0,
    };
  }

  public async runNoise(
    netlist: string,
    noiseCard: string,
    opts: SimOptions = {}
  ): Promise<NoiseResult> {
    const t0 = nowMs();
    const full = assembleNetlist(netlist, opts, noiseCard);
    const { result, log, errors } = await this.execute(full);
    const frequency = extractFrequencyVector(result);
    const signals: Record<string, number[]> = {};

    if (result && result.data && result.dataType === "real") {
      for (const entry of result.data) {
        const lower = entry.name.toLowerCase();
        if (lower === "frequency") continue;
        signals[lower] = (entry.values as number[]).slice();
      }
    }

    return {
      frequency,
      onoiseSpectrum: signals["onoise_spectrum"] ?? [],
      inoiseSpectrum: signals["inoise_spectrum"] ?? [],
      signals,
      rawLog: log,
      errors,
      elapsedMs: nowMs() - t0,
    };
  }
}
