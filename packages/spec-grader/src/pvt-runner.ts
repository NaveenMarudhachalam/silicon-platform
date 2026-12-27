import type { ChallengeSpec } from "./schema.js";

export interface CornerGradeResult {
  cornerId: string;
  passed: boolean;
  failures: string[];
  dcGainDb: number;
  ugbwHz: number | null;
  phaseMarginDeg: number | null;
  supplyCurrentUa: number;
}

export interface GradeResult {
  passed: boolean;
  corners: CornerGradeResult[];
  paretoFom: number | null;
  totalAreaUm2: number;
}

export function runPvtGrading(_spec: ChallengeSpec, _netlist: string): Promise<GradeResult> {
  return Promise.reject(new Error("Implemented in Phase 1"));
}
