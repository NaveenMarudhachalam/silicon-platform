import React from "react";

export interface SPlaneRootItem {
  id: string;
  kind: "pole" | "zero";
  realHz: number;
  imagHz: number;
  freqHz: number;
  isRhp: boolean;
}

export interface RootTrailPoint {
  realHz: number;
  imagHz: number;
  isRhp: boolean;
}

export interface SPlanePlotProps {
  poles: SPlaneRootItem[];
  zeros: SPlaneRootItem[];
  selectedRootId?: string | null;
  onSelectRoot?: (id: string) => void;
  /** Optional breadcrumb trajectory trails keyed by root id (e.g. "z2" or "miller-zero"). */
  trails?: Record<string, RootTrailPoint[]>;
  className?: string;
}

const F_LIN = 1e3; // 1 kHz linear core for symmetric symlog mapping
const MAX_DEC = Math.log10(1 + 2e9 / F_LIN); // ~6.3

function symlog(hz: number): number {
  return Math.sign(hz) * Math.log10(1 + Math.abs(hz) / F_LIN);
}

function fmtHzShort(hz: number): string {
  const a = Math.abs(hz);
  if (a === 0) return "0";
  const sign = hz < 0 ? "−" : "+";
  if (a >= 1e9) return `${sign}${(a / 1e9).toFixed(0)}G`;
  if (a >= 1e6) return `${sign}${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e3) return `${sign}${(a / 1e3).toFixed(0)}k`;
  return `${sign}${a.toFixed(0)}`;
}

const X_TICKS = [-1e9, -1e8, -1e7, -1e6, -1e5, -1e4, 0, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9];
const Y_TICKS = [-1e8, -1e7, -1e6, 0, 1e6, 1e7, 1e8];

/**
 * Interactive 60 FPS s-plane Pole-Zero root-locus plot (symlog Hz scale).
 * Poles render as `×`, zeros as `○`. Right-Half-Plane roots pulse crimson
 * with an `RHP!` warning tag so dragging `Rz` visibly slides the Miller zero
 * across the imaginary `jω` axis into the stable green LHP.
 */
export const SPlanePlot: React.FC<SPlanePlotProps> = ({
  poles,
  zeros,
  selectedRootId,
  onSelectRoot,
  trails = {},
  className,
}) => {
  const W = 440;
  const H = 228;
  const padL = 36;
  const padR = 14;
  const padT = 22;
  const padB = 30;
  const pw = W - padL - padR;
  const ph = H - padT - padB;

  const mapX = (hz: number) => {
    const s = Math.max(-MAX_DEC, Math.min(MAX_DEC, symlog(hz)));
    return padL + ((s + MAX_DEC) / (2 * MAX_DEC)) * pw;
  };
  const mapY = (hz: number) => {
    const yMax = Math.log10(1 + 5e8 / F_LIN);
    const s = Math.max(-yMax, Math.min(yMax, symlog(hz)));
    return padT + ((yMax - s) / (2 * yMax)) * ph;
  };

  const xZero = mapX(0);

  // Mirror complex-conjugate roots for symmetric visual completeness
  const allRoots: Array<SPlaneRootItem & { isMirror?: boolean }> = [];
  for (const p of poles) {
    allRoots.push(p);
    if (Math.abs(p.imagHz) > 1) allRoots.push({ ...p, imagHz: -p.imagHz, isMirror: true });
  }
  for (const z of zeros) {
    allRoots.push(z);
    if (Math.abs(z.imagHz) > 1) allRoots.push({ ...z, imagHz: -z.imagHz, isMirror: true });
  }

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className={className}
      style={{ width: "100%", height: "auto", background: "#080f1d", borderRadius: 8 }}
    >
      {/* LHP (Stable) and RHP (Unstable / RHP Zero) background tints */}
      <rect x={padL} y={padT} width={xZero - padL} height={ph} fill="rgba(16, 185, 129, 0.06)" />
      <rect x={xZero} y={padT} width={padL + pw - xZero} height={ph} fill="rgba(244, 63, 94, 0.08)" />

      {/* Header labels */}
      <text x={padL + 6} y={14} fill="#34d399" fontSize={9.5} fontWeight={600} fontFamily="monospace">
        LHP (Stable)
      </text>
      <text x={padL + pw - 6} y={14} textAnchor="end" fill="#fb7185" fontSize={9.5} fontWeight={600} fontFamily="monospace">
        RHP (Danger / Phase Lag)
      </text>

      {/* Grid lines */}
      {X_TICKS.map((tx) => {
        const x = mapX(tx);
        const major = tx === 0 || Math.abs(tx) === 1e6 || Math.abs(tx) === 1e8;
        return (
          <g key={`x-${tx}`}>
            <line
              x1={x}
              y1={padT}
              x2={x}
              y2={padT + ph}
              stroke={tx === 0 ? "rgba(248,250,252,0.55)" : "rgba(148,163,184,0.12)"}
              strokeWidth={tx === 0 ? 1.4 : 1}
              strokeDasharray={tx === 0 ? "4 3" : undefined}
            />
            {major && (
              <text
                x={x}
                y={padT + ph + 13}
                textAnchor="middle"
                fill={tx === 0 ? "#e2e8f0" : "#64748b"}
                fontSize={8.5}
                fontFamily="monospace"
              >
                {fmtHzShort(tx)}
              </text>
            )}
          </g>
        );
      })}
      {Y_TICKS.map((ty) => {
        const y = mapY(ty);
        return (
          <g key={`y-${ty}`}>
            <line
              x1={padL}
              y1={y}
              x2={padL + pw}
              y2={y}
              stroke={ty === 0 ? "rgba(148,163,184,0.35)" : "rgba(148,163,184,0.09)"}
              strokeWidth={1}
            />
            {(ty === 0 || Math.abs(ty) === 1e7) && (
              <text
                x={padL - 5}
                y={y + 3}
                textAnchor="end"
                fill="#64748b"
                fontSize={8}
                fontFamily="monospace"
              >
                {ty === 0 ? "0" : `${ty > 0 ? "+" : "−"}j10M`}
              </text>
            )}
          </g>
        );
      })}

      <text x={xZero} y={H - 4} textAnchor="middle" fill="#94a3b8" fontSize={9} fontFamily="monospace">
        Re(s) / 2π (symlog Hz)
      </text>
      <text x={xZero + 4} y={padT + 10} fill="#cbd5e1" fontSize={8.5} fontFamily="monospace">
        jω
      </text>

      {/* Live trajectory trails */}
      {Object.entries(trails).map(([key, pts]) => {
        if (pts.length < 2) return null;
        return (
          <g key={`trail-${key}`}>
            {pts.map((pt, i) => {
              const frac = (i + 1) / pts.length;
              return (
                <circle
                  key={i}
                  cx={mapX(pt.realHz)}
                  cy={mapY(pt.imagHz)}
                  r={1.6 + frac * 1.4}
                  fill={pt.isRhp ? "#fb7185" : "#34d399"}
                  fillOpacity={0.12 + frac * 0.42}
                />
              );
            })}
          </g>
        );
      })}

      {/* Poles (×) and Zeros (○) */}
      {allRoots.map((r, i) => {
        const cx = mapX(r.realHz);
        const cy = mapY(r.imagHz);
        const isSel = selectedRootId === r.id && !r.isMirror;
        const stroke = r.isRhp ? "#f87171" : r.kind === "pole" ? "#22d3ee" : "#34d399";
        const sz = isSel ? 6.5 : 5;

        const fText =
          r.freqHz >= 1e9
            ? `${(r.freqHz / 1e9).toFixed(2)} GHz`
            : r.freqHz >= 1e6
            ? `${(r.freqHz / 1e6).toFixed(1)} MHz`
            : r.freqHz >= 1e3
            ? `${(r.freqHz / 1e3).toFixed(1)} kHz`
            : `${r.freqHz.toFixed(1)} Hz`;
        const tooltip =
          r.kind === "pole"
            ? r.isRhp
              ? `Pole ${r.id} @ ${fText} (RED RHP — Unstable! Causes runaway/oscillation). Click to glow the parts causing it.`
              : `Pole ${r.id} @ ${fText} — Speed limit (adds phase delay). Click to glow the parts causing it.`
            : r.isRhp
            ? `Zero ${r.id} @ ${fText} (RED RHP — Danger! Wrong-way shortcut steals phase margin and causes ringing). Click to see which parts cause it.`
            : `Zero ${r.id} @ ${fText} (Green LHP — Helpful! Boosts phase margin and stabilizes the amp). Click to see which parts control it.`;

        return (
          <g
            key={`${r.id}-${i}`}
            onClick={() => !r.isMirror && onSelectRoot?.(r.id)}
            style={{ cursor: r.isMirror ? "default" : "pointer" }}
          >
            {!r.isMirror && <title>{tooltip}</title>}
            {isSel && (
              <circle
                cx={cx}
                cy={cy}
                r={12}
                fill={stroke}
                fillOpacity={0.18}
                stroke={stroke}
                strokeWidth={1.2}
                strokeDasharray="2 2"
              />
            )}
            {r.isRhp && !r.isMirror && (
              <circle cx={cx} cy={cy} r={10} fill="#f87171" fillOpacity={0.18} />
            )}
            {r.kind === "pole" ? (
              <g>
                <line x1={cx - sz} y1={cy - sz} x2={cx + sz} y2={cy + sz} stroke={stroke} strokeWidth={2.1} />
                <line x1={cx - sz} y1={cy + sz} x2={cx + sz} y2={cy - sz} stroke={stroke} strokeWidth={2.1} />
              </g>
            ) : (
              <circle cx={cx} cy={cy} r={sz} fill="#080f1d" stroke={stroke} strokeWidth={2.1} />
            )}
            {!r.isMirror && (
              <text
                x={cx}
                y={cy - (r.kind === "pole" ? 10 : 11)}
                textAnchor="middle"
                fill={isSel ? "#f8fafc" : stroke}
                fontSize={isSel ? 9 : 8}
                fontWeight={isSel || r.isRhp ? 700 : 500}
                fontFamily="monospace"
              >
                {r.id}
                {r.isRhp ? "!" : ""}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
};
