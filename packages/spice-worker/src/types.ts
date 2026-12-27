export type ProcessCorner = "tt" | "ss" | "ff" | "sf" | "fs";

export interface Complex {
  real: number;
  imag: number;
}

export interface SimOptions {
  corner?: ProcessCorner;
  tempC?: number;
  includeSky130?: boolean;
  timeoutMs?: number;
}

export type MosOperatingRegion =
  | "cutoff"
  | "subthreshold"
  | "triode"
  | "saturation"
  | "unknown";

export interface MosOpParams {
  name: string;
  rawName: string;
  model: string;
  type: "nmos" | "pmos";
  id: number;
  absId: number;
  vgs: number;
  vds: number;
  vbs: number;
  vth: number;
  vdsat: number;
  vov: number;
  vdsMargin: number;
  region: MosOperatingRegion;
  gm: number;
  gds: number;
  gmbs: number;
  gmOverId: number;
  ro: number;
  intrinsicGain: number;
  cgs: number;
  cgd: number;
  cgb: number;
  cdb: number;
  csb: number;
  cgg: number;
  capbd: number;
  capbs: number;
  rawParams: Record<string, number>;
}

export interface OpResult {
  nodeVoltages: Record<string, number>;
  branchCurrents: Record<string, number>;
  mosfets: MosOpParams[];
  rawLog: string;
  errors: string[];
  elapsedMs: number;
}

export interface AcSweepConfig {
  pointsPerDecade?: number;
  fStart?: number;
  fStop?: number;
}

export interface AcResult {
  frequency: number[];
  signals: Record<string, Complex[]>;
  rawLog: string;
  errors: string[];
  elapsedMs: number;
}

export interface TianProbeConfig {
  nodeA: string;
  nodeB: string;
  pointsPerDecade?: number;
  fStart?: number;
  fStop?: number;
}

export interface BodeMetrics {
  magDb: number[];
  phaseDeg: number[];
  dcGainDb: number;
  ugbwHz: number | null;
  phaseMarginDeg: number | null;
  gainMarginDb: number | null;
  f180Hz: number | null;
}

export interface StbResult extends BodeMetrics {
  frequency: number[];
  loopGain: Complex[];
  isStable: boolean;
  rawLog: string;
  errors: string[];
  elapsedMs: number;
}

export interface TranResult {
  time: number[];
  signals: Record<string, number[]>;
  rawLog: string;
  errors: string[];
  elapsedMs: number;
}

export interface NoiseResult {
  frequency: number[];
  onoiseSpectrum: number[];
  inoiseSpectrum: number[];
  signals: Record<string, number[]>;
  rawLog: string;
  errors: string[];
  elapsedMs: number;
}

export class SpiceTimeoutError extends Error {
  public readonly timeoutMs: number;

  constructor(timeoutMs: number) {
    super(`SPICE simulation exceeded watchdog timeout of ${timeoutMs} ms`);
    this.name = "SpiceTimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

export type WorkerRequestType =
  | "init"
  | "op"
  | "ac"
  | "stb"
  | "tran"
  | "noise"
  | "reset";

export interface WorkerRequest {
  id: number;
  type: WorkerRequestType;
  payload?: unknown;
}

export interface WorkerResponse {
  id: number;
  ok: boolean;
  data?: unknown;
  error?: string;
}
