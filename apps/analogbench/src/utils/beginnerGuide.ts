import type { NoiseBlameResult, PoleZeroRoot } from "@siliconkit/xray-math";

export interface GlowExplanation {
  tone: "danger" | "safe" | "info";
  headline: string;
  body: string;
  tip?: string;
}

/**
 * Convert dB voltage gain into plain multiplication factor (e.g. 75.9 dB -> "~6,245×").
 */
export function formatLinearGain(db: number): string {
  if (!Number.isFinite(db)) return "—";
  const mult = Math.pow(10, db / 20);
  if (mult >= 1000) return `~${Math.round(mult).toLocaleString()}×`;
  if (mult >= 10) return `~${mult.toFixed(0)}×`;
  return `~${mult.toFixed(1)}×`;
}

/**
 * Describe Phase Margin in everyday engineering language.
 */
export function describePhaseMargin(pmDeg: number | null | undefined): string {
  if (pmDeg == null || !Number.isFinite(pmDeg)) return "Not applicable (open-loop)";
  if (pmDeg >= 60) return "Safe buffer — clean, no ringing";
  if (pmDeg >= 30) return "Borderline — some overshoot/ringing";
  return "Danger! Likely to ring / oscillate";
}

function fmtHzSimple(hz: number): string {
  const a = Math.abs(hz);
  if (a >= 1e9) return `${(a / 1e9).toFixed(2)} GHz`;
  if (a >= 1e6) return `${(a / 1e6).toFixed(1)} MHz`;
  if (a >= 1e3) return `${(a / 1e3).toFixed(1)} kHz`;
  return `${a.toFixed(0)} Hz`;
}

/**
 * Generates a live plain-English explanation of WHY parts are glowing
 * on the schematic right now — written for a first-time analog reader.
 */
export function explainGlow(opts: {
  topology: "miller-ota" | "common-source";
  bottomTab: "op-table" | "noise-blame" | "netlist-log";
  activeRoot: PoleZeroRoot | null;
  rhpZeroPresent: boolean;
  rzOhm: number;
  phaseMarginDeg: number | null | undefined;
  noiseResult: NoiseBlameResult | null;
}): GlowExplanation {
  const { topology, bottomTab, activeRoot, rzOhm, phaseMarginDeg, noiseResult } = opts;

  if (bottomTab === "noise-blame" && noiseResult && noiseResult.entries.length > 0) {
    const top = noiseResult.entries
      .slice(0, 2)
      .map((e) => `${e.device.toUpperCase()} (${e.totalContributionPct.toFixed(0)}%)`)
      .join(" and ");
    return {
      tone: "info",
      headline: `Why are ${top} glowing? (Noise Mode)`,
      body: `You are viewing the Noise Blame tab, so glow shows which transistors add the most random hiss. Parts near the input (M1–M4) glow hottest because any tiny hiss they make gets magnified by the entire amplifier — hiss from the output stage (M6–M7) barely shows up.`,
      tip: `In the bars below: Cyan (Th) = heat hiss from electron motion, Rose (1/f) = slow silicon surface flicker. Bigger transistor area lowers 1/f noise.`,
    };
  }

  if (!activeRoot) {
    return {
      tone: "info",
      headline: "How the glow works",
      body: "Click any × (pole) or ○ (zero) on the S-Plane plot to light up the exact transistors, resistors, or capacitors causing it.",
    };
  }

  const topTwo = activeRoot.culprits
    .slice(0, 2)
    .map((c) => `${c.parameter} (${c.percent.toFixed(0)}%)`)
    .join(" and ");

  // 1. Dangerous Right-Half-Plane Zero
  if (activeRoot.kind === "zero" && activeRoot.isRhp) {
    return {
      tone: "danger",
      headline: `Danger! Why are ${topTwo || "these parts"} glowing red?`,
      body:
        topology === "miller-ota"
          ? `Zero ${activeRoot.id} (@ ${fmtHzSimple(activeRoot.freqHz)}) is on the RED right side (RHP). At high speed, capacitor Cc accidentally acts like a wrong-way shortcut sending signal straight to the output before M6 finishes amplifying it — stealing Phase Margin and pushing the amp toward ringing/oscillation.`
          : `Zero ${activeRoot.id} (@ ${fmtHzSimple(activeRoot.freqHz)}) is on the RED right side (RHP). Signal is leaking straight forward through a transistor capacitor to the output, adding unwanted phase delay.`,
      tip:
        topology === "miller-ota"
          ? `Try dragging "Nulling Resistor Rz" above ~1.1 kΩ (currently ${Math.round(rzOhm)} Ω). That blocks the wrong-way shortcut and flips this red circle onto the safe green side!`
          : `Lowering load capacitance or adjusting transistor sizing shifts this high-frequency zero.`,
    };
  }

  // 2. Helpful Left-Half-Plane Zero
  if (activeRoot.kind === "zero" && !activeRoot.isRhp) {
    const usesMiller = activeRoot.culprits.some(
      (c) => c.device === "rz" || c.device === "cc"
    );
    if (topology === "miller-ota" && usesMiller) {
      return {
        tone: "safe",
        headline: `Good! Why are ${topTwo || "Rz and Cc"} glowing?`,
        body: `Zero ${activeRoot.id} (@ ${fmtHzSimple(activeRoot.freqHz)}) is on the GREEN left side (LHP). Adding resistor Rz (${Math.round(rzOhm)} Ω) blocked the wrong-way shortcut through Cc and turned it into a stability helper that boosts Phase Margin${
          phaseMarginDeg != null ? ` (now ${phaseMarginDeg.toFixed(1)}°)` : ""
        }.`,
        tip: "Click any × (pole) on the S-Plane to see which parts set the amplifier's speed limits.",
      };
    }
    return {
      tone: "info",
      headline: `Why are ${topTwo || "these parts"} glowing?`,
      body: `Zero ${activeRoot.id} (@ ${fmtHzSimple(activeRoot.freqHz)}) is a helpful green zero on the left side (LHP). It changes how fast high-frequency signals pass through and adds phase boost instead of delay.`,
      tip: "Brighter red/amber glow simply means a bigger % share of what controls this circle.",
    };
  }

  // 3. Pole (speed limit)
  return {
    tone: "info",
    headline: `Why are ${topTwo || "these parts"} glowing?`,
    body: `Pole ${activeRoot.id} (@ ${fmtHzSimple(activeRoot.freqHz)}) is a speed limit — like filling a bucket (capacitor) through a hose (transistor). The glowing parts contribute the largest share of that bucket-and-hose delay.`,
    tip: "Bigger % = stronger control. Click the ○ (zeros) on the S-Plane to check for red RHP oscillation shortcuts!",
  };
}
