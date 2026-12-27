import type { MnaSystem } from "./mna.js";

export interface DeflatedStateSpace {
  dimension: number;
  A: Float64Array;
  basisMap: number[];
}

export function deflateMatrixPencil(_mna: MnaSystem): DeflatedStateSpace {
  throw new Error("Implemented in Phase 0 Step 2");
}
