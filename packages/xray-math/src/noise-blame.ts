import type { MosOpParams } from "@siliconkit/spice-worker";

export interface NoiseBlameEntry {
  device: string;
  thermalContributionPct: number;
  flickerContributionPct: number;
  totalContributionPct: number;
}

export function computeNoiseBlame(_mosfets: MosOpParams[]): NoiseBlameEntry[] {
  throw new Error("Implemented in Phase 0 Step 2");
}
