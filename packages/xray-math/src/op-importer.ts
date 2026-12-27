import type { MosOpParams } from "@siliconkit/spice-worker";

export type OpTableSource = "spectre" | "hspice" | "ltspice" | "ngspice";

export interface ImportedOpTable {
  source: OpTableSource;
  mosfets: MosOpParams[];
  warnings: string[];
}

export function importExternalOpTable(_rawText: string): ImportedOpTable {
  throw new Error("Implemented in Phase 0 Step 2");
}
