import type { Complex } from "@siliconkit/spice-worker";
import type { MnaSystem } from "./mna.js";

export interface CulpritFactor {
  elementId: string;
  device: string;
  parameter: string;
  percent: number;
  sensitivity: Complex;
}

export interface PoleZeroRoot {
  id: string;
  kind: "pole" | "zero";
  value: Complex;
  freqHz: number;
  qFactor: number | null;
  isRhp: boolean;
  culprits: CulpritFactor[];
}

export interface PoleZeroResult {
  poles: PoleZeroRoot[];
  zeros: PoleZeroRoot[];
  solveMs: number;
}

export function solvePolesAndZeros(_mna: MnaSystem): PoleZeroResult {
  throw new Error("Implemented in Phase 0 Step 2");
}
