import type { MosOpParams } from "@siliconkit/spice-worker";

export interface MnaStampElement {
  id: string;
  kind: "g" | "c" | "vccs";
  nodePos: number;
  nodeNeg: number;
  ctrlPos?: number;
  ctrlNeg?: number;
  value: number;
}

export interface MnaSystem {
  dimension: number;
  nodeNames: string[];
  G: Float64Array;
  C: Float64Array;
  elements: MnaStampElement[];
}

export function stampMnaSystem(_mosfets: MosOpParams[], _elements: MnaStampElement[]): MnaSystem {
  throw new Error("Implemented in Phase 0 Step 2");
}
