import React from "react";
import type { MosOpParams } from "@siliconkit/spice-worker";

export type SchematicTopology = "miller-ota" | "common-source";

export interface SchematicSVGProps {
  topology: SchematicTopology;
  nodeVoltages?: Record<string, number>;
  mosfets?: MosOpParams[];
  selectedMos?: string | null;
  onSelectMos?: (name: string) => void;
  /** Map of lowercase device name (e.g. "m6", "cc", "rz", "cload") -> culprit blame % (0..100). */
  culpritBlame?: Record<string, number>;
  values?: {
    ccPf?: number;
    rzOhm?: number;
    cloadPf?: number;
    ibiasUa?: number;
    wM1Um?: number;
  };
  className?: string;
}

function getRegionColor(m?: MosOpParams): string {
  if (!m) return "#64748b";
  if (m.region === "saturation") {
    return m.vdsMargin < 0.05 ? "#fbbf24" : "#34d399";
  }
  return "#f87171";
}

function getCulpritColor(blamePct: number): string | null {
  if (blamePct >= 25) return "#f87171";
  if (blamePct >= 8) return "#fbbf24";
  return null;
}

function getRegionTag(m?: MosOpParams): string {
  if (!m) return "—";
  if (m.region === "saturation") {
    return m.vdsMargin < 0.05 ? "LOW" : "SAT";
  }
  if (m.region === "triode") return "TRI";
  if (m.region === "subthreshold") return "SUB";
  if (m.region === "cutoff") return "OFF";
  return "?";
}

function fmtV(nodeVoltages: Record<string, number> | undefined, key: string): string {
  if (!nodeVoltages) return "—";
  const v = nodeVoltages[`v(${key})`] ?? nodeVoltages[key];
  if (typeof v !== "number" || !Number.isFinite(v)) return "—";
  return `${v.toFixed(2)}V`;
}

function fmtR(ohm?: number): string {
  if (ohm == null) return "—";
  if (ohm <= 0) return "0Ω";
  if (ohm >= 1e3) return `${(ohm / 1e3).toFixed(ohm >= 10e3 ? 1 : 2)}kΩ`;
  return `${ohm.toFixed(0)}Ω`;
}

const BlameBadge: React.FC<{ x: number; y: number; pct: number }> = ({ x, y, pct }) => {
  if (pct < 5) return null;
  const color = pct >= 25 ? "#f87171" : "#fbbf24";
  const bg = pct >= 25 ? "#450a0a" : "#451a03";
  return (
    <g>
      <rect
        x={x - 16}
        y={y - 7.5}
        width={32}
        height={14}
        rx={4}
        fill={bg}
        stroke={color}
        strokeWidth={1}
      />
      <text
        x={x}
        y={y + 3}
        textAnchor="middle"
        fill={color}
        fontSize={8.5}
        fontWeight={700}
        fontFamily="ui-monospace, SFMono-Regular, monospace"
      >
        {Math.round(pct)}%
      </text>
    </g>
  );
};

interface MosGlyphProps {
  x: number;
  y: number;
  label: string;
  mos?: MosOpParams;
  isPmos?: boolean;
  flipX?: boolean;
  selected?: boolean;
  blamePct?: number;
  onClick?: () => void;
  badgeSide?: "left" | "right";
}

const MosGlyph: React.FC<MosGlyphProps> = ({
  x,
  y,
  label,
  mos,
  isPmos = false,
  flipX = false,
  selected = false,
  blamePct = 0,
  onClick,
  badgeSide = "right",
}) => {
  const culpritColor = getCulpritColor(blamePct);
  const color = culpritColor ?? getRegionColor(mos);
  const tag = getRegionTag(mos);
  const sx = flipX ? -1 : 1;

  // Position label cleanly outside the MOSFET symbol body depending on flipX and badgeSide
  const labelX = badgeSide === "left" ? (flipX ? x - 20 : x - 30) : flipX ? x + 30 : x + 16;
  const anchor = badgeSide === "left" ? "end" : "start";
  const badgeX = badgeSide === "left" ? labelX - 18 : labelX + 18;
  const glowOpacity = Math.min(0.65, 0.14 + (blamePct / 100) * 0.65);

  const regionMeaning =
    mos?.region === "saturation"
      ? mos.vdsMargin < 0.05
        ? "LOW margin (tight headroom — almost leaving saturation)"
        : "SATURATION (healthy amplifying state)"
      : mos?.region === "triode"
      ? "TRIODE (acts like a resistor, poor amplification)"
      : mos?.region === "subthreshold"
      ? "SUBTHRESHOLD (very low current)"
      : mos?.region === "cutoff"
      ? "CUTOFF (turned OFF)"
      : "operating region";
  const blameLine =
    blamePct >= 5
      ? ` Glow blame: ${blamePct.toFixed(1)}% (${
          blamePct >= 25 ? "main culprit" : "secondary culprit"
        } causing the selected pole/zero or noise).`
      : " Not glowing because it barely affects the currently selected item.";

  return (
    <g
      onClick={onClick}
      style={{ cursor: onClick ? "pointer" : "default" }}
      className="select-none"
    >
      <title>{`${label}${mos ? ` (${mos.type.toUpperCase()})` : ""} — ${regionMeaning}.${blameLine}`}</title>
      {blamePct >= 5 && (
        <circle
          cx={x}
          cy={y}
          r={26}
          fill={culpritColor ?? "#fbbf24"}
          fillOpacity={glowOpacity * 0.55}
          filter="url(#culprit-glow)"
        />
      )}
      {selected && (
        <circle
          cx={x}
          cy={y}
          r={24}
          fill={color}
          fillOpacity={0.12}
          stroke={color}
          strokeWidth={1.4}
          strokeDasharray="3 2"
        />
      )}
      <g transform={`translate(${x},${y}) scale(${sx},1)`}>
        <line x1={-6} y1={-12} x2={-6} y2={12} stroke={color} strokeWidth={blamePct >= 5 ? 2.8 : 2.4} />
        <line x1={-12} y1={-10} x2={-12} y2={10} stroke={color} strokeWidth={1.6} />
        <line x1={-24} y1={0} x2={isPmos ? -17 : -12} y2={0} stroke="#cbd5e1" strokeWidth={1.4} />
        {isPmos && (
          <circle cx={-14.5} cy={0} r={2.5} fill="#0b1220" stroke={color} strokeWidth={1.4} />
        )}
        <polyline points="-6,-10 6,-10 6,-22" fill="none" stroke="#cbd5e1" strokeWidth={1.4} />
        <polyline points="-6,10 6,10 6,22" fill="none" stroke="#cbd5e1" strokeWidth={1.4} />
      </g>
      <text
        x={labelX}
        y={blamePct >= 5 ? y - 10 : y - 3}
        fill="#f1f5f9"
        fontSize={10.5}
        fontWeight={600}
        fontFamily="ui-monospace, SFMono-Regular, monospace"
        textAnchor={anchor}
      >
        {label}
      </text>
      <text
        x={labelX}
        y={blamePct >= 5 ? y + 2 : y + 10}
        fill={color}
        fontSize={9}
        fontWeight={600}
        fontFamily="ui-monospace, SFMono-Regular, monospace"
        textAnchor={anchor}
      >
        {tag}
      </text>
      {blamePct >= 5 && <BlameBadge x={badgeX} y={y + 15} pct={blamePct} />}
    </g>
  );
};

const VoltagePill: React.FC<{ x: number; y: number; text: string; label?: string }> = ({
  x,
  y,
  text,
  label,
}) => (
  <g>
    <rect
      x={x - 23}
      y={y - 8.5}
      width={46}
      height={16}
      rx={4}
      fill="#0f172a"
      stroke="#334155"
      strokeWidth={1}
    />
    <text
      x={x}
      y={y + 2.5}
      textAnchor="middle"
      fill="#38bdf8"
      fontSize={9.2}
      fontFamily="ui-monospace, SFMono-Regular, monospace"
    >
      {text}
    </text>
    {label && (
      <text
        x={x}
        y={y - 11.5}
        textAnchor="middle"
        fill="#94a3b8"
        fontSize={8.5}
        fontFamily="ui-monospace, SFMono-Regular, monospace"
      >
        {label}
      </text>
    )}
  </g>
);

const GlowDefs: React.FC = () => (
  <defs>
    <filter id="culprit-glow" x="-60%" y="-60%" width="220%" height="220%">
      <feGaussianBlur stdDeviation="7" result="blur" />
      <feMerge>
        <feMergeNode in="blur" />
        <feMergeNode in="SourceGraphic" />
      </feMerge>
    </filter>
  </defs>
);

export const SchematicSVG: React.FC<SchematicSVGProps> = ({
  topology,
  nodeVoltages,
  mosfets = [],
  selectedMos,
  onSelectMos,
  culpritBlame = {},
  values,
  className,
}) => {
  const byName = new Map(mosfets.map((m) => [m.name.toLowerCase(), m]));
  const blameOf = (k: string) => culpritBlame[k.toLowerCase()] ?? 0;

  if (topology === "common-source") {
    const cloadBlame = blameOf("cload");
    const cloadColor = getCulpritColor(cloadBlame) ?? "#38bdf8";

    return (
      <svg
        viewBox="0 0 430 295"
        className={className}
        style={{ width: "100%", height: "auto", background: "#080f1d", borderRadius: 10 }}
      >
        <GlowDefs />
        <line x1={50} y1={30} x2={380} y2={30} stroke="#f59e0b" strokeWidth={2} />
        <text x={50} y={20} fill="#fbbf24" fontSize={10.5} fontWeight={600} fontFamily="monospace">
          VDD = {fmtV(nodeVoltages, "vdd")}
        </text>
        <line x1={50} y1={258} x2={380} y2={258} stroke="#64748b" strokeWidth={2} />
        <text x={50} y={276} fill="#94a3b8" fontSize={10} fontFamily="monospace">
          GND (0V)
        </text>

        {/* Bias leg */}
        <line x1={120} y1={30} x2={120} y2={62} stroke="#cbd5e1" strokeWidth={1.4} />
        <MosGlyph
          x={114}
          y={84}
          label="Mbias"
          mos={byName.get("mbias")}
          isPmos
          blamePct={blameOf("mbias")}
          selected={selectedMos === "mbias"}
          onClick={() => onSelectMos?.("mbias")}
          badgeSide="left"
        />
        <polyline points="120,106 120,120 88,120 88,84 90,84" fill="none" stroke="#cbd5e1" strokeWidth={1.3} />
        <line x1={120} y1={120} x2={218} y2={120} stroke="#38bdf8" strokeWidth={1.2} strokeDasharray="3 2" />
        <line x1={218} y1={120} x2={218} y2={84} stroke="#38bdf8" strokeWidth={1.2} strokeDasharray="3 2" />
        <VoltagePill x={166} y={136} text={fmtV(nodeVoltages, "vb")} label="vb" />

        <line x1={120} y1={120} x2={120} y2={170} stroke="#cbd5e1" strokeWidth={1.4} />
        <circle cx={120} cy={188} r={16} fill="#0b1220" stroke="#94a3b8" strokeWidth={1.5} />
        <line x1={120} y1={178} x2={120} y2={197} stroke="#94a3b8" strokeWidth={1.5} />
        <polygon points="116,194 124,194 120,201" fill="#94a3b8" />
        <text x={96} y={192} fill="#cbd5e1" fontSize={9.5} textAnchor="end" fontFamily="monospace">
          {values?.ibiasUa ?? 20}µA
        </text>
        <line x1={120} y1={204} x2={120} y2={258} stroke="#cbd5e1" strokeWidth={1.4} />

        {/* Gain leg */}
        <line x1={250} y1={30} x2={250} y2={62} stroke="#cbd5e1" strokeWidth={1.4} />
        <MosGlyph
          x={244}
          y={84}
          label="M2"
          mos={byName.get("m2")}
          isPmos
          blamePct={blameOf("m2")}
          selected={selectedMos === "m2"}
          onClick={() => onSelectMos?.("m2")}
        />
        <line x1={250} y1={106} x2={250} y2={178} stroke="#cbd5e1" strokeWidth={1.4} />
        <MosGlyph
          x={244}
          y={200}
          label="M1"
          mos={byName.get("m1")}
          blamePct={blameOf("m1")}
          selected={selectedMos === "m1"}
          onClick={() => onSelectMos?.("m1")}
        />
        <line x1={250} y1={222} x2={250} y2={258} stroke="#cbd5e1" strokeWidth={1.4} />

        <line x1={188} y1={200} x2={220} y2={200} stroke="#cbd5e1" strokeWidth={1.4} />
        <circle cx={188} cy={200} r={3} fill="#38bdf8" />
        <text x={180} y={204} fill="#e2e8f0" fontSize={10} textAnchor="end" fontFamily="monospace">
          Vin
        </text>

        {/* Vout + Cload */}
        <line x1={250} y1={148} x2={346} y2={148} stroke="#cbd5e1" strokeWidth={1.4} />
        <circle cx={250} cy={148} r={3} fill="#38bdf8" />
        <VoltagePill x={302} y={148} text={fmtV(nodeVoltages, "vout")} label="vout" />
        <line x1={346} y1={148} x2={346} y2={192} stroke="#cbd5e1" strokeWidth={1.4} />
        <g>
          <title>{`Cload (${values?.cloadPf ?? 1} pF) — Output load capacitor that stores charge. Larger Cload slows the amplifier down.${
            cloadBlame >= 5 ? ` Glow blame: ${cloadBlame.toFixed(1)}% of selected item.` : ""
          }`}</title>
          {cloadBlame >= 5 && (
            <circle cx={346} cy={196} r={20} fill={cloadColor} fillOpacity={0.35} filter="url(#culprit-glow)" />
          )}
          <line x1={334} y1={192} x2={358} y2={192} stroke={cloadColor} strokeWidth={2.2} />
          <line x1={334} y1={200} x2={358} y2={200} stroke={cloadColor} strokeWidth={2.2} />
        </g>
        <line x1={346} y1={200} x2={346} y2={258} stroke="#cbd5e1" strokeWidth={1.4} />
        <text x={364} y={199} fill="#cbd5e1" fontSize={9.5} fontFamily="monospace">
          {values?.cloadPf ?? 1}pF
        </text>
        <BlameBadge x={378} y={214} pct={cloadBlame} />
      </svg>
    );
  }

  // Spacious 4-column 2-Stage Miller OTA Schematic (zero label overlaps!)
  const rzBlame = blameOf("rz");
  const ccBlame = blameOf("cc");
  const cloadBlame = blameOf("cload");
  const rzColor = getCulpritColor(rzBlame) ?? "#a78bfa";
  const ccColor = getCulpritColor(ccBlame) ?? "#a78bfa";
  const cloadColor = getCulpritColor(cloadBlame) ?? "#38bdf8";

  return (
    <svg
      viewBox="0 0 600 350"
      className={className}
      style={{ width: "100%", height: "auto", background: "#080f1d", borderRadius: 10 }}
    >
      <GlowDefs />

      {/* VDD rail */}
      <line x1={28} y1={30} x2={574} y2={30} stroke="#f59e0b" strokeWidth={2} />
      <text x={30} y={20} fill="#fbbf24" fontSize={10.5} fontWeight={600} fontFamily="monospace">
        VDD = {fmtV(nodeVoltages, "vdd")}
      </text>
      {/* GND rail */}
      <line x1={28} y1={314} x2={574} y2={314} stroke="#64748b" strokeWidth={2} />
      <text x={30} y={332} fill="#94a3b8" fontSize={10} fontFamily="monospace">
        GND (0V)
      </text>

      {/* Column 1: Bias leg (x=76) */}
      <line x1={76} y1={30} x2={76} y2={54} stroke="#cbd5e1" strokeWidth={1.4} />
      <MosGlyph
        x={70}
        y={76}
        label="M5b"
        mos={byName.get("m5b")}
        isPmos
        blamePct={blameOf("m5b")}
        selected={selectedMos === "m5b"}
        onClick={() => onSelectMos?.("m5b")}
        badgeSide="left"
      />
      <polyline points="76,98 76,108 44,108 44,76 46,76" fill="none" stroke="#cbd5e1" strokeWidth={1.2} />
      <line x1={76} y1={108} x2={76} y2={204} stroke="#cbd5e1" strokeWidth={1.4} />
      <circle cx={76} cy={220} r={14} fill="#0b1220" stroke="#94a3b8" strokeWidth={1.4} />
      <line x1={76} y1={212} x2={76} y2={228} stroke="#94a3b8" strokeWidth={1.4} />
      <polygon points="72,225 80,225 76,231" fill="#94a3b8" />
      <text x={58} y={224} fill="#cbd5e1" fontSize={9.2} textAnchor="end" fontFamily="monospace">
        {values?.ibiasUa ?? 20}µA
      </text>
      <line x1={76} y1={234} x2={76} y2={314} stroke="#cbd5e1" strokeWidth={1.4} />

      {/* vb bias bus */}
      <line x1={76} y1={108} x2={210} y2={108} stroke="#f59e0b" strokeWidth={1} strokeOpacity={0.55} strokeDasharray="3 2" />
      <line x1={210} y1={108} x2={210} y2={76} stroke="#f59e0b" strokeWidth={1} strokeOpacity={0.55} strokeDasharray="3 2" />
      <line x1={210} y1={76} x2={438} y2={76} stroke="#f59e0b" strokeWidth={1} strokeOpacity={0.45} strokeDasharray="3 2" />

      {/* Tail M5 (x=238) */}
      <line x1={238} y1={30} x2={238} y2={54} stroke="#cbd5e1" strokeWidth={1.4} />
      <MosGlyph
        x={232}
        y={76}
        label="M5"
        mos={byName.get("m5")}
        isPmos
        blamePct={blameOf("m5")}
        selected={selectedMos === "m5"}
        onClick={() => onSelectMos?.("m5")}
      />
      <line x1={238} y1={98} x2={238} y2={116} stroke="#cbd5e1" strokeWidth={1.4} />
      <VoltagePill x={238} y={118} text={fmtV(nodeVoltages, "tail")} label="tail" />
      <line x1={238} y1={127} x2={238} y2={136} stroke="#cbd5e1" strokeWidth={1.4} />
      <line x1={178} y1={136} x2={298} y2={136} stroke="#cbd5e1" strokeWidth={1.4} />
      <line x1={178} y1={136} x2={178} y2={144} stroke="#cbd5e1" strokeWidth={1.4} />
      <line x1={298} y1={136} x2={298} y2={144} stroke="#cbd5e1" strokeWidth={1.4} />

      {/* Column 2 & 3: Input Diff Pair M1 (x=178) & M2 (x=298) */}
      <MosGlyph
        x={172}
        y={166}
        label="M1"
        mos={byName.get("m1")}
        isPmos
        blamePct={blameOf("m1")}
        selected={selectedMos === "m1"}
        onClick={() => onSelectMos?.("m1")}
        badgeSide="right"
      />
      <MosGlyph
        x={304}
        y={166}
        label="M2"
        mos={byName.get("m2")}
        isPmos
        flipX
        blamePct={blameOf("m2")}
        selected={selectedMos === "m2"}
        onClick={() => onSelectMos?.("m2")}
        badgeSide="left"
      />
      {/* vinn (-) cleanly to the left of M1 gate */}
      <text x={142} y={177} fill="#67e8f9" fontSize={8.8} textAnchor="end" fontFamily="monospace">
        vinn(−)
      </text>
      {/* vinp (+) cleanly to the right of M2 gate, above Miller corridor */}
      <line x1={328} y1={166} x2={342} y2={166} stroke="#cbd5e1" strokeWidth={1.3} />
      <circle cx={342} cy={166} r={2.5} fill="#38bdf8" />
      <text x={348} y={169} fill="#e2e8f0" fontSize={8.8} fontFamily="monospace">
        vinp(+)
      </text>

      {/* Active Load Mirror M3 (x=178) & M4 (x=298) */}
      <line x1={178} y1={188} x2={178} y2={240} stroke="#cbd5e1" strokeWidth={1.4} />
      <line x1={298} y1={188} x2={298} y2={240} stroke="#cbd5e1" strokeWidth={1.4} />
      <MosGlyph
        x={172}
        y={262}
        label="M3"
        mos={byName.get("m3")}
        blamePct={blameOf("m3")}
        selected={selectedMos === "m3"}
        onClick={() => onSelectMos?.("m3")}
        badgeSide="right"
      />
      <MosGlyph
        x={304}
        y={262}
        label="M4"
        mos={byName.get("m4")}
        flipX
        blamePct={blameOf("m4")}
        selected={selectedMos === "m4"}
        onClick={() => onSelectMos?.("m4")}
        badgeSide="left"
      />
      {/* Diode connection on M3 + mirror gate bus */}
      <polyline points="178,228 144,228 144,262 148,262" fill="none" stroke="#cbd5e1" strokeWidth={1.3} />
      <line x1={144} y1={262} x2={280} y2={262} stroke="#38bdf8" strokeWidth={1.1} strokeOpacity={0.65} strokeDasharray="3 2" />
      <VoltagePill x={178} y={214} text={fmtV(nodeVoltages, "n1")} label="n1" />
      <VoltagePill x={298} y={214} text={fmtV(nodeVoltages, "n2")} label="n2" />

      <line x1={178} y1={284} x2={178} y2={314} stroke="#cbd5e1" strokeWidth={1.4} />
      <line x1={298} y1={284} x2={298} y2={314} stroke="#cbd5e1" strokeWidth={1.4} />

      {/* Gate connection n2 -> M6 */}
      <polyline points="321,214 396,214 396,262 438,262" fill="none" stroke="#cbd5e1" strokeWidth={1.4} />

      {/* Dedicated Miller Compensation Corridor (y=194, between x=324 and x=468) */}
      <polyline points="321,208 326,208 326,194 344,194" fill="none" stroke={rzColor} strokeWidth={1.7} />
      <g>
        <title>{`Rz (${fmtR(values?.rzOhm)}) — Nulling resistor! Blocks Cc's wrong-way high-speed shortcut. Sliding Rz past ~1.1 kΩ turns the red RHP zero into a helpful green LHP zero.${
          rzBlame >= 5 ? ` Glow blame: ${rzBlame.toFixed(1)}% of selected item.` : ""
        }`}</title>
        {rzBlame >= 5 && (
          <rect x={340} y={182} width={38} height={24} rx={5} fill={rzColor} fillOpacity={0.35} filter="url(#culprit-glow)" />
        )}
        <rect x={344} y={187} width={30} height={14} rx={2} fill="#0f172a" stroke={rzColor} strokeWidth={1.6} />
        <text x={359} y={182} fill={rzBlame >= 5 ? rzColor : "#c4b5fd"} fontSize={8.8} textAnchor="middle" fontWeight={600} fontFamily="monospace">
          Rz {fmtR(values?.rzOhm)}
        </text>
        <BlameBadge x={359} y={213} pct={rzBlame} />
      </g>

      <line x1={374} y1={194} x2={402} y2={194} stroke={ccColor} strokeWidth={1.7} />
      <g>
        <title>{`Cc (${(values?.ccPf ?? 1.5).toFixed(2)} pF) — Miller compensation capacitor. Keeps the amplifier stable by separating pole speeds, but without Rz it creates a wrong-way shortcut (RHP zero).${
          ccBlame >= 5 ? ` Glow blame: ${ccBlame.toFixed(1)}% of selected item.` : ""
        }`}</title>
        {ccBlame >= 5 && (
          <circle cx={406} cy={194} r={18} fill={ccColor} fillOpacity={0.4} filter="url(#culprit-glow)" />
        )}
        <line x1={402} y1={183} x2={402} y2={205} stroke={ccColor} strokeWidth={2.2} />
        <line x1={410} y1={183} x2={410} y2={205} stroke={ccColor} strokeWidth={2.2} />
        <text x={406} y={178} fill={ccBlame >= 5 ? ccColor : "#c4b5fd"} fontSize={8.8} textAnchor="middle" fontWeight={600} fontFamily="monospace">
          Cc {(values?.ccPf ?? 1.5).toFixed(2)}p
        </text>
        <BlameBadge x={406} y={218} pct={ccBlame} />
      </g>
      <line x1={410} y1={194} x2={468} y2={194} stroke={ccColor} strokeWidth={1.7} />

      {/* Column 4: Stage 2 (M7, M6 at x=468) + Cload (x=554) */}
      <line x1={468} y1={30} x2={468} y2={54} stroke="#cbd5e1" strokeWidth={1.4} />
      <MosGlyph
        x={462}
        y={76}
        label="M7"
        mos={byName.get("m7")}
        isPmos
        blamePct={blameOf("m7")}
        selected={selectedMos === "m7"}
        onClick={() => onSelectMos?.("m7")}
      />
      <line x1={468} y1={98} x2={468} y2={240} stroke="#cbd5e1" strokeWidth={1.4} />
      <MosGlyph
        x={462}
        y={262}
        label="M6"
        mos={byName.get("m6")}
        blamePct={blameOf("m6")}
        selected={selectedMos === "m6"}
        onClick={() => onSelectMos?.("m6")}
      />
      <line x1={468} y1={284} x2={468} y2={314} stroke="#cbd5e1" strokeWidth={1.4} />

      {/* vout & Cload */}
      <line x1={468} y1={194} x2={554} y2={194} stroke="#cbd5e1" strokeWidth={1.4} />
      <circle cx={468} cy={194} r={3} fill="#38bdf8" />
      <VoltagePill x={512} y={194} text={fmtV(nodeVoltages, "vout")} label="vout" />
      <line x1={554} y1={194} x2={554} y2={236} stroke="#cbd5e1" strokeWidth={1.4} />
      <g>
        <title>{`Cload (${(values?.cloadPf ?? 2).toFixed(1)} pF) — Output load capacitor that stores charge at vout. Bigger Cload lowers the output pole speed and reduces phase margin.${
          cloadBlame >= 5 ? ` Glow blame: ${cloadBlame.toFixed(1)}% of selected item.` : ""
        }`}</title>
        {cloadBlame >= 5 && (
          <circle cx={554} cy={240} r={20} fill={cloadColor} fillOpacity={0.35} filter="url(#culprit-glow)" />
        )}
        <line x1={542} y1={236} x2={566} y2={236} stroke={cloadColor} strokeWidth={2.2} />
        <line x1={542} y1={244} x2={566} y2={244} stroke={cloadColor} strokeWidth={2.2} />
      </g>
      <line x1={554} y1={244} x2={554} y2={314} stroke="#cbd5e1" strokeWidth={1.4} />
      <text x={554} y={261} textAnchor="middle" fill={cloadBlame >= 5 ? cloadColor : "#94a3b8"} fontSize={9} fontFamily="monospace">
        {(values?.cloadPf ?? 2).toFixed(1)}pF
      </text>
      <BlameBadge x={554} y={276} pct={cloadBlame} />

      {/* Unity-feedback loop with Tian .stb probe */}
      <polyline
        points="554,194 554,132 512,132 512,46 146,46 146,166 148,166"
        fill="none"
        stroke="#22d3ee"
        strokeWidth={1.3}
        strokeOpacity={0.68}
        strokeDasharray="4 3"
      />
      <rect x={316} y={37} width={96} height={18} rx={4} fill="#082f49" stroke="#06b6d4" strokeWidth={1} />
      <text x={364} y={49} fill="#67e8f9" fontSize={9} textAnchor="middle" fontWeight={600} fontFamily="monospace">
        Tian .stb Probe
      </text>
    </svg>
  );
};
