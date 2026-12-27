import React from "react";
import type { MosOpParams } from "@siliconkit/spice-worker";

export type SchematicTopology = "miller-ota" | "common-source";

export interface SchematicSVGProps {
  topology: SchematicTopology;
  nodeVoltages?: Record<string, number>;
  mosfets?: MosOpParams[];
  selectedMos?: string | null;
  onSelectMos?: (name: string) => void;
  values?: {
    ccPf?: number;
    rzOhm?: number;
    cloadPf?: number;
    ibiasUa?: number;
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

interface MosGlyphProps {
  x: number;
  y: number;
  label: string;
  mos?: MosOpParams;
  isPmos?: boolean;
  flipX?: boolean;
  selected?: boolean;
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
  onClick,
  badgeSide = "right",
}) => {
  const color = getRegionColor(mos);
  const tag = getRegionTag(mos);
  const sx = flipX ? -1 : 1;
  const labelX = badgeSide === "left" ? x - 52 : x + 22;
  const anchor = badgeSide === "left" ? "end" : "start";

  return (
    <g
      onClick={onClick}
      style={{ cursor: onClick ? "pointer" : "default" }}
      className="select-none"
    >
      {selected && (
        <circle
          cx={x}
          cy={y}
          r={24}
          fill={color}
          fillOpacity={0.12}
          stroke={color}
          strokeWidth={1.5}
          strokeDasharray="3 2"
        />
      )}
      <g transform={`translate(${x},${y}) scale(${sx},1)`}>
        {/* Channel */}
        <line x1={-6} y1={-12} x2={-6} y2={12} stroke={color} strokeWidth={2.4} />
        {/* Gate oxide */}
        <line x1={-12} y1={-10} x2={-12} y2={10} stroke={color} strokeWidth={1.6} />
        {/* Gate lead */}
        <line x1={-24} y1={0} x2={isPmos ? -17 : -12} y2={0} stroke="#cbd5e1" strokeWidth={1.4} />
        {isPmos && (
          <circle cx={-14.5} cy={0} r={2.5} fill="#0b1220" stroke={color} strokeWidth={1.4} />
        )}
        {/* Drain / Source */}
        <polyline points="-6,-10 6,-10 6,-22" fill="none" stroke="#cbd5e1" strokeWidth={1.4} />
        <polyline points="-6,10 6,10 6,22" fill="none" stroke="#cbd5e1" strokeWidth={1.4} />
      </g>
      <text
        x={labelX}
        y={y - 4}
        fill="#f1f5f9"
        fontSize={11}
        fontWeight={600}
        fontFamily="ui-monospace, SFMono-Regular, monospace"
        textAnchor={anchor}
      >
        {label}
      </text>
      <text
        x={labelX}
        y={y + 9}
        fill={color}
        fontSize={9.5}
        fontWeight={600}
        fontFamily="ui-monospace, SFMono-Regular, monospace"
        textAnchor={anchor}
      >
        {tag}
      </text>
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
      x={x - 24}
      y={y - 9}
      width={48}
      height={17}
      rx={4}
      fill="#0f172a"
      stroke="#334155"
      strokeWidth={1}
    />
    <text
      x={x}
      y={y + 3}
      textAnchor="middle"
      fill="#38bdf8"
      fontSize={9.5}
      fontFamily="ui-monospace, SFMono-Regular, monospace"
    >
      {text}
    </text>
    {label && (
      <text
        x={x}
        y={y - 12}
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

export const SchematicSVG: React.FC<SchematicSVGProps> = ({
  topology,
  nodeVoltages,
  mosfets = [],
  selectedMos,
  onSelectMos,
  values,
  className,
}) => {
  const byName = new Map(mosfets.map((m) => [m.name.toLowerCase(), m]));

  if (topology === "common-source") {
    return (
      <svg
        viewBox="0 0 420 290"
        className={className}
        style={{ width: "100%", height: "auto", background: "#080f1d", borderRadius: 10 }}
      >
        {/* VDD rail */}
        <line x1={60} y1={30} x2={360} y2={30} stroke="#f59e0b" strokeWidth={2} />
        <text x={60} y={21} fill="#fbbf24" fontSize={10.5} fontWeight={600} fontFamily="monospace">
          VDD = {fmtV(nodeVoltages, "vdd")}
        </text>
        {/* GND rail */}
        <line x1={60} y1={255} x2={360} y2={255} stroke="#64748b" strokeWidth={2} />
        <text x={60} y={272} fill="#94a3b8" fontSize={10} fontFamily="monospace">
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
          selected={selectedMos === "mbias"}
          onClick={() => onSelectMos?.("mbias")}
          badgeSide="left"
        />
        {/* Diode connection */}
        <polyline points="120,106 120,120 88,120 88,84 90,84" fill="none" stroke="#cbd5e1" strokeWidth={1.3} />
        {/* Gate bus vb */}
        <line x1={120} y1={120} x2={215} y2={120} stroke="#38bdf8" strokeWidth={1.2} strokeDasharray="3 2" />
        <line x1={215} y1={120} x2={215} y2={84} stroke="#38bdf8" strokeWidth={1.2} strokeDasharray="3 2" />
        <VoltagePill x={165} y={136} text={fmtV(nodeVoltages, "vb")} label="vb" />

        {/* Ibias source */}
        <line x1={120} y1={120} x2={120} y2={168} stroke="#cbd5e1" strokeWidth={1.4} />
        <circle cx={120} cy={186} r={16} fill="#0b1220" stroke="#94a3b8" strokeWidth={1.5} />
        <line x1={120} y1={176} x2={120} y2={195} stroke="#94a3b8" strokeWidth={1.5} />
        <polygon points="116,192 124,192 120,199" fill="#94a3b8" />
        <text x={96} y={190} fill="#cbd5e1" fontSize={9.5} textAnchor="end" fontFamily="monospace">
          {values?.ibiasUa ?? 20}µA
        </text>
        <line x1={120} y1={202} x2={120} y2={255} stroke="#cbd5e1" strokeWidth={1.4} />

        {/* Gain leg */}
        <line x1={250} y1={30} x2={250} y2={62} stroke="#cbd5e1" strokeWidth={1.4} />
        <MosGlyph
          x={244}
          y={84}
          label="M2 (Load)"
          mos={byName.get("m2")}
          isPmos
          selected={selectedMos === "m2"}
          onClick={() => onSelectMos?.("m2")}
        />
        <line x1={250} y1={106} x2={250} y2={176} stroke="#cbd5e1" strokeWidth={1.4} />
        <MosGlyph
          x={244}
          y={198}
          label="M1 (CS)"
          mos={byName.get("m1")}
          selected={selectedMos === "m1"}
          onClick={() => onSelectMos?.("m1")}
        />
        <line x1={250} y1={220} x2={250} y2={255} stroke="#cbd5e1" strokeWidth={1.4} />

        {/* Vin */}
        <line x1={190} y1={198} x2={220} y2={198} stroke="#cbd5e1" strokeWidth={1.4} />
        <circle cx={190} cy={198} r={3} fill="#38bdf8" />
        <text x={182} y={202} fill="#e2e8f0" fontSize={10} textAnchor="end" fontFamily="monospace">
          Vin
        </text>

        {/* Vout + Cload */}
        <line x1={250} y1={146} x2={340} y2={146} stroke="#cbd5e1" strokeWidth={1.4} />
        <circle cx={250} cy={146} r={3} fill="#38bdf8" />
        <VoltagePill x={300} y={146} text={fmtV(nodeVoltages, "vout")} label="vout" />
        <line x1={340} y1={146} x2={340} y2={190} stroke="#cbd5e1" strokeWidth={1.4} />
        <line x1={328} y1={190} x2={352} y2={190} stroke="#38bdf8" strokeWidth={2} />
        <line x1={328} y1={198} x2={352} y2={198} stroke="#38bdf8" strokeWidth={2} />
        <line x1={340} y1={198} x2={340} y2={255} stroke="#cbd5e1" strokeWidth={1.4} />
        <text x={358} y={198} fill="#94a3b8" fontSize={9.5} fontFamily="monospace">
          {values?.cloadPf ?? 1}pF
        </text>
      </svg>
    );
  }

  // 2-Stage Miller OTA Schematic
  return (
    <svg
      viewBox="0 0 540 330"
      className={className}
      style={{ width: "100%", height: "auto", background: "#080f1d", borderRadius: 10 }}
    >
      {/* VDD rail */}
      <line x1={36} y1={28} x2={504} y2={28} stroke="#f59e0b" strokeWidth={2} />
      <text x={38} y={19} fill="#fbbf24" fontSize={10.5} fontWeight={600} fontFamily="monospace">
        VDD = {fmtV(nodeVoltages, "vdd")}
      </text>
      {/* GND rail */}
      <line x1={36} y1={296} x2={504} y2={296} stroke="#64748b" strokeWidth={2} />
      <text x={38} y={314} fill="#94a3b8" fontSize={10} fontFamily="monospace">
        GND (0V)
      </text>

      {/* Bias leg M5b */}
      <line x1={82} y1={28} x2={82} y2={48} stroke="#cbd5e1" strokeWidth={1.4} />
      <MosGlyph
        x={76}
        y={70}
        label="M5b"
        mos={byName.get("m5b")}
        isPmos
        selected={selectedMos === "m5b"}
        onClick={() => onSelectMos?.("m5b")}
        badgeSide="left"
      />
      <polyline points="82,92 82,102 52,102 52,70 54,70" fill="none" stroke="#cbd5e1" strokeWidth={1.2} />
      <line x1={82} y1={102} x2={82} y2={182} stroke="#cbd5e1" strokeWidth={1.4} />
      <circle cx={82} cy={198} r={14} fill="#0b1220" stroke="#94a3b8" strokeWidth={1.4} />
      <line x1={82} y1={190} x2={82} y2={206} stroke="#94a3b8" strokeWidth={1.4} />
      <polygon points="78,203 86,203 82,209" fill="#94a3b8" />
      <text x={63} y={202} fill="#cbd5e1" fontSize={9.2} textAnchor="end" fontFamily="monospace">
        {values?.ibiasUa ?? 20}µA
      </text>
      <line x1={82} y1={212} x2={82} y2={296} stroke="#cbd5e1" strokeWidth={1.4} />

      {/* vb bias bus */}
      <line x1={82} y1={102} x2={198} y2={102} stroke="#f59e0b" strokeWidth={1} strokeOpacity={0.6} strokeDasharray="3 2" />
      <line x1={198} y1={102} x2={198} y2={70} stroke="#f59e0b" strokeWidth={1} strokeOpacity={0.6} strokeDasharray="3 2" />
      <line x1={198} y1={70} x2={364} y2={70} stroke="#f59e0b" strokeWidth={1} strokeOpacity={0.5} strokeDasharray="3 2" />

      {/* Tail M5 */}
      <line x1={226} y1={28} x2={226} y2={48} stroke="#cbd5e1" strokeWidth={1.4} />
      <MosGlyph
        x={220}
        y={70}
        label="M5"
        mos={byName.get("m5")}
        isPmos
        selected={selectedMos === "m5"}
        onClick={() => onSelectMos?.("m5")}
      />
      <line x1={226} y1={92} x2={226} y2={116} stroke="#cbd5e1" strokeWidth={1.4} />
      <VoltagePill x={226} y={114} text={fmtV(nodeVoltages, "tail")} label="tail" />
      {/* Branch to M1 and M2 */}
      <polyline points="170,132 282,132" fill="none" stroke="#cbd5e1" strokeWidth={1.4} />
      <line x1={170} y1={132} x2={170} y2={140} stroke="#cbd5e1" strokeWidth={1.4} />
      <line x1={282} y1={132} x2={282} y2={140} stroke="#cbd5e1" strokeWidth={1.4} />

      {/* Input diff pair M1 & M2 */}
      <MosGlyph
        x={164}
        y={162}
        label="M1"
        mos={byName.get("m1")}
        isPmos
        selected={selectedMos === "m1"}
        onClick={() => onSelectMos?.("m1")}
        badgeSide="left"
      />
      <MosGlyph
        x={288}
        y={162}
        label="M2"
        mos={byName.get("m2")}
        isPmos
        flipX
        selected={selectedMos === "m2"}
        onClick={() => onSelectMos?.("m2")}
      />
      <text x={134} y={156} fill="#e2e8f0" fontSize={9} textAnchor="end" fontFamily="monospace">
        vinn (−)
      </text>
      <text x={316} y={156} fill="#e2e8f0" fontSize={9} fontFamily="monospace">
        vinp (+)
      </text>

      {/* Active load mirror M3 & M4 */}
      <line x1={170} y1={184} x2={170} y2={224} stroke="#cbd5e1" strokeWidth={1.4} />
      <line x1={282} y1={184} x2={282} y2={224} stroke="#cbd5e1" strokeWidth={1.4} />
      <MosGlyph
        x={164}
        y={246}
        label="M3"
        mos={byName.get("m3")}
        selected={selectedMos === "m3"}
        onClick={() => onSelectMos?.("m3")}
        badgeSide="left"
      />
      <MosGlyph
        x={288}
        y={246}
        label="M4"
        mos={byName.get("m4")}
        flipX
        selected={selectedMos === "m4"}
        onClick={() => onSelectMos?.("m4")}
      />
      {/* Diode connection on M3 + mirror gate bus */}
      <polyline points="170,214 140,214 140,246" fill="none" stroke="#cbd5e1" strokeWidth={1.3} />
      <line x1={140} y1={246} x2={264} y2={246} stroke="#38bdf8" strokeWidth={1.1} strokeOpacity={0.7} strokeDasharray="3 2" />
      <VoltagePill x={170} y={206} text={fmtV(nodeVoltages, "n1")} label="n1" />
      <VoltagePill x={282} y={206} text={fmtV(nodeVoltages, "n2")} label="n2" />

      <line x1={170} y1={268} x2={170} y2={296} stroke="#cbd5e1" strokeWidth={1.4} />
      <line x1={282} y1={268} x2={282} y2={296} stroke="#cbd5e1" strokeWidth={1.4} />

      {/* Stage 2: M7 (load) + M6 (CS driver) */}
      <line x1={392} y1={28} x2={392} y2={48} stroke="#cbd5e1" strokeWidth={1.4} />
      <MosGlyph
        x={386}
        y={70}
        label="M7"
        mos={byName.get("m7")}
        isPmos
        selected={selectedMos === "m7"}
        onClick={() => onSelectMos?.("m7")}
      />
      <line x1={392} y1={92} x2={392} y2={224} stroke="#cbd5e1" strokeWidth={1.4} />
      <MosGlyph
        x={386}
        y={246}
        label="M6"
        mos={byName.get("m6")}
        selected={selectedMos === "m6"}
        onClick={() => onSelectMos?.("m6")}
      />
      <line x1={392} y1={268} x2={392} y2={296} stroke="#cbd5e1" strokeWidth={1.4} />

      {/* Gate connection n2 -> M6 */}
      <polyline points="282,216 334,216 334,246 362,246" fill="none" stroke="#cbd5e1" strokeWidth={1.4} />

      {/* Miller Compensation network: Rz + Cc from n2 to vout */}
      <polyline points="306,206 306,172 316,172" fill="none" stroke="#a78bfa" strokeWidth={1.6} />
      <rect x={316} y={165} width={28} height={14} rx={2} fill="#0f172a" stroke="#a78bfa" strokeWidth={1.4} />
      <text x={330} y={158} fill="#c4b5fd" fontSize={9} textAnchor="middle" fontFamily="monospace">
        Rz {fmtR(values?.rzOhm)}
      </text>
      <line x1={344} y1={172} x2={358} y2={172} stroke="#a78bfa" strokeWidth={1.6} />
      <line x1={358} y1={162} x2={358} y2={182} stroke="#a78bfa" strokeWidth={2} />
      <line x1={365} y1={162} x2={365} y2={182} stroke="#a78bfa" strokeWidth={2} />
      <text x={362} y={158} fill="#c4b5fd" fontSize={9} textAnchor="middle" fontFamily="monospace">
        {values?.ccPf ?? 1.5}pF
      </text>
      <line x1={365} y1={172} x2={392} y2={172} stroke="#a78bfa" strokeWidth={1.6} />

      {/* vout & Cload */}
      <line x1={392} y1={172} x2={474} y2={172} stroke="#cbd5e1" strokeWidth={1.4} />
      <circle cx={392} cy={172} r={3} fill="#38bdf8" />
      <VoltagePill x={436} y={172} text={fmtV(nodeVoltages, "vout")} label="vout" />
      <line x1={474} y1={172} x2={474} y2={220} stroke="#cbd5e1" strokeWidth={1.4} />
      <line x1={462} y1={220} x2={486} y2={220} stroke="#38bdf8" strokeWidth={2} />
      <line x1={462} y1={228} x2={486} y2={228} stroke="#38bdf8" strokeWidth={2} />
      <line x1={474} y1={228} x2={474} y2={296} stroke="#cbd5e1" strokeWidth={1.4} />
      <text x={488} y={228} fill="#94a3b8" fontSize={9.2} fontFamily="monospace">
        {values?.cloadPf ?? 2}pF
      </text>

      {/* Unity-feedback loop with Tian .stb probe */}
      <polyline
        points="474,172 474,126 420,126 420,44 134,44 134,162 140,162"
        fill="none"
        stroke="#22d3ee"
        strokeWidth={1.3}
        strokeOpacity={0.7}
        strokeDasharray="4 3"
      />
      <rect x={282} y={35} width={88} height={18} rx={4} fill="#082f49" stroke="#06b6d4" strokeWidth={1} />
      <text x={326} y={47} fill="#67e8f9" fontSize={9} textAnchor="middle" fontWeight={600} fontFamily="monospace">
        Tian .stb Probe
      </text>
    </svg>
  );
};
