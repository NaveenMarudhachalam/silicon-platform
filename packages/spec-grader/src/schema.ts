import type { ProcessCorner } from "@siliconkit/spice-worker";

export interface PvtCornerConfig {
  id: string;
  corner: ProcessCorner;
  tempC: number;
  vdd: number;
  hidden?: boolean;
}

export interface ChallengeSpec {
  id: string;
  title: string;
  tier: "free" | "paid";
  minDcGainDb?: number;
  minUgbwHz?: number;
  minPhaseMarginDeg?: number;
  maxSupplyCurrentUa?: number;
  maxSiliconAreaUm2?: number;
  minChannelLengthUm?: number;
  minSatMarginMv?: number;
  corners: PvtCornerConfig[];
}
