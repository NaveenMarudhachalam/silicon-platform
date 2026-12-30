import React, { useEffect, useRef } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";

export interface BodeTrace {
  label: string;
  color: string;
  dash?: number[];
  frequency: number[];
  magDb: number[];
  phaseDeg: number[];
}

export interface BodeMarkers {
  ugbwHz?: number | null;
  phaseMarginDeg?: number | null;
  f180Hz?: number | null;
  gainMarginDb?: number | null;
}

export interface WaveformPlotProps {
  traces: BodeTrace[];
  markers?: BodeMarkers;
  height?: number;
  className?: string;
}

function formatFreqShort(hz: number): string {
  if (!Number.isFinite(hz) || hz <= 0) return "";
  if (hz >= 1e9) return `${(hz / 1e9).toFixed(hz >= 1e10 ? 0 : 1)}G`;
  if (hz >= 1e6) return `${(hz / 1e6).toFixed(hz >= 1e7 ? 0 : 1)}M`;
  if (hz >= 1e3) return `${(hz / 1e3).toFixed(hz >= 1e4 ? 0 : 1)}k`;
  return `${hz.toFixed(0)}`;
}

function pmColor(pm: number | null | undefined): string {
  if (pm == null || !Number.isFinite(pm)) return "#94a3b8";
  if (pm >= 60) return "#34d399";
  if (pm >= 30) return "#fbbf24";
  return "#f87171";
}

function buildAlignedData(traces: BodeTrace[]): {
  magData: uPlot.AlignedData;
  phaseData: uPlot.AlignedData;
} {
  if (traces.length === 0 || traces[0].frequency.length === 0) {
    return {
      magData: [[1, 1e9], [null, null]],
      phaseData: [[1, 1e9], [null, null]],
    };
  }
  const baseFreq = traces[0].frequency;
  const magSeries: (number | null)[][] = [];
  const phaseSeries: (number | null)[][] = [];

  for (const t of traces) {
    if (t.frequency.length === baseFreq.length) {
      magSeries.push(t.magDb.map((v) => (Number.isFinite(v) ? v : null)));
      phaseSeries.push(t.phaseDeg.map((v) => (Number.isFinite(v) ? v : null)));
    } else {
      // Nearest-neighbor align if trace lengths differ
      const mOut: (number | null)[] = [];
      const pOut: (number | null)[] = [];
      let j = 0;
      for (let i = 0; i < baseFreq.length; i++) {
        const f = baseFreq[i];
        while (
          j < t.frequency.length - 1 &&
          Math.abs(Math.log10(t.frequency[j + 1]) - Math.log10(f)) <
            Math.abs(Math.log10(t.frequency[j]) - Math.log10(f))
        ) {
          j++;
        }
        mOut.push(Number.isFinite(t.magDb[j]) ? t.magDb[j] : null);
        pOut.push(Number.isFinite(t.phaseDeg[j]) ? t.phaseDeg[j] : null);
      }
      magSeries.push(mOut);
      phaseSeries.push(pOut);
    }
  }

  return {
    magData: [baseFreq, ...magSeries],
    phaseData: [baseFreq, ...phaseSeries],
  };
}

/**
 * 60 FPS synchronized dual-pane uPlot Bode viewer (Magnitude dB + Phase deg).
 * Uses in-place `setData()` updates and `ResizeObserver` so dragging sliders
 * never tears down or recreates canvases.
 */
export const WaveformPlot: React.FC<WaveformPlotProps> = ({
  traces,
  markers,
  height = 460,
  className,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const magRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<HTMLDivElement | null>(null);
  const magPlotRef = useRef<uPlot | null>(null);
  const phasePlotRef = useRef<uPlot | null>(null);
  const markersRef = useRef<BodeMarkers | undefined>(markers);
  const tracesKeyRef = useRef<string>("");

  markersRef.current = markers;

  const traceSignature = traces
    .map((t) => `${t.label}:${t.color}:${(t.dash ?? []).join(",")}`)
    .join("|");

  const magHeight = Math.max(160, Math.round(height * 0.54));
  const phaseHeight = Math.max(140, Math.round(height * 0.46));

  // Recreate plots only when trace count/identity changes
  useEffect(() => {
    const magEl = magRef.current;
    const phaseEl = phaseRef.current;
    const rootEl = containerRef.current;
    if (!magEl || !phaseEl || !rootEl) return;

    magPlotRef.current?.destroy();
    phasePlotRef.current?.destroy();
    magPlotRef.current = null;
    phasePlotRef.current = null;

    const width = Math.max(320, Math.floor(rootEl.clientWidth));
    const sync = uPlot.sync("analogbench-bode");
    const activeTraces = traces.length > 0 ? traces : [{
      label: "Magnitude",
      color: "#38bdf8",
      frequency: [1, 1e9],
      magDb: [0, 0],
      phaseDeg: [0, 0],
    }];

    const magSeries: uPlot.Series[] = [
      {
        label: "Freq",
        value: (_u, v) => (v != null ? `${formatFreqShort(v)}Hz` : "--"),
      },
      ...activeTraces.map((t) => ({
        label: t.label,
        stroke: t.color,
        width: 2.2,
        dash: t.dash,
        points: { show: false },
        value: (_u: uPlot, v: number | null) =>
          v != null ? `${v.toFixed(2)} dB` : "--",
      })),
    ];

    const phaseSeries: uPlot.Series[] = [
      {
        label: "Freq",
        value: (_u, v) => (v != null ? `${formatFreqShort(v)}Hz` : "--"),
      },
      ...activeTraces.map((t) => ({
        label: t.label,
        stroke: t.color,
        width: 2.2,
        dash: t.dash,
        points: { show: false },
        value: (_u: uPlot, v: number | null) =>
          v != null ? `${v.toFixed(1)}°` : "--",
      })),
    ];

    const magOpts: uPlot.Options = {
      width,
      height: magHeight,
      padding: [12, 16, 4, 4],
      cursor: {
        sync: { key: sync.key },
        drag: { x: true, y: false },
      },
      legend: { show: true },
      scales: {
        x: { distr: 3, time: false },
        y: { auto: true, range: (_u, min, max) => [Math.min(-25, Math.floor((min - 8) / 10) * 10), Math.max(20, Math.ceil((max + 8) / 10) * 10)] },
      },
      axes: [
        {
          show: true,
          stroke: "#64748b",
          grid: { stroke: "rgba(148,163,184,0.08)", width: 1 },
          ticks: { stroke: "rgba(148,163,184,0.22)", width: 1 },
          values: (_u, splits) =>
            splits.map((s) =>
              s > 0 && Math.abs(Math.log10(s) - Math.round(Math.log10(s))) < 1e-4
                ? formatFreqShort(s)
                : ""
            ),
          font: "10.5px ui-monospace, SFMono-Regular, Menlo, monospace",
        },
        {
          label: "Magnitude (dB)",
          labelFont: "11px Inter, system-ui, sans-serif",
          labelSize: 16,
          size: 56,
          stroke: "#94a3b8",
          grid: { stroke: "rgba(148,163,184,0.12)", width: 1 },
          ticks: { stroke: "rgba(148,163,184,0.22)", width: 1 },
          font: "11px ui-monospace, SFMono-Regular, Menlo, monospace",
        },
      ],
      series: magSeries,
      hooks: {
        draw: [
          (u) => {
            const ctx = u.ctx;
            const { left, top, width: pw, height: ph } = u.bbox;
            ctx.save();

            // 0 dB reference line
            const y0 = Math.round(u.valToPos(0, "y", true));
            if (y0 >= top && y0 <= top + ph) {
              ctx.strokeStyle = "rgba(248, 250, 252, 0.45)";
              ctx.setLineDash([6, 4]);
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(left, y0);
              ctx.lineTo(left + pw, y0);
              ctx.stroke();
              ctx.setLineDash([]);
            }

            const m = markersRef.current;
            // UGBW vertical marker + badge
            if (m?.ugbwHz && m.ugbwHz > 0) {
              const xU = Math.round(u.valToPos(m.ugbwHz, "x", true));
              if (xU >= left && xU <= left + pw) {
                const c = pmColor(m.phaseMarginDeg);
                ctx.strokeStyle = c;
                ctx.setLineDash([4, 4]);
                ctx.lineWidth = 1.4;
                ctx.beginPath();
                ctx.moveTo(xU, top);
                ctx.lineTo(xU, top + ph);
                ctx.stroke();
                ctx.setLineDash([]);

                ctx.fillStyle = c;
                ctx.beginPath();
                ctx.arc(xU, y0, 4 * devicePixelRatio, 0, Math.PI * 2);
                ctx.fill();

                ctx.font = `${11 * devicePixelRatio}px ui-monospace, SFMono-Regular, monospace`;
                const label = `UGBW ${formatFreqShort(m.ugbwHz)}Hz`;
                const tw = ctx.measureText(label).width;
                const lx = Math.min(left + pw - tw - 8 * devicePixelRatio, xU + 6 * devicePixelRatio);
                ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
                ctx.fillRect(lx - 3 * devicePixelRatio, top + 4 * devicePixelRatio, tw + 6 * devicePixelRatio, 16 * devicePixelRatio);
                ctx.fillStyle = c;
                ctx.fillText(label, lx, top + 16 * devicePixelRatio);
              }
            }
            ctx.restore();
          },
        ],
      },
    };

    const phaseOpts: uPlot.Options = {
      width,
      height: phaseHeight,
      padding: [10, 16, 8, 4],
      cursor: {
        sync: { key: sync.key },
        drag: { x: true, y: false },
      },
      legend: { show: false },
      scales: {
        x: { distr: 3, time: false },
        y: {
          auto: true,
          range: (_u, min, max) => [
            Math.min(-210, Math.floor((min - 15) / 30) * 30),
            Math.max(15, Math.ceil((max + 15) / 30) * 30),
          ],
        },
      },
      axes: [
        {
          label: "Frequency (Hz)",
          labelFont: "11px Inter, system-ui, sans-serif",
          labelSize: 18,
          stroke: "#94a3b8",
          grid: { stroke: "rgba(148,163,184,0.08)", width: 1 },
          ticks: { stroke: "rgba(148,163,184,0.22)", width: 1 },
          values: (_u, splits) =>
            splits.map((s) =>
              s > 0 && Math.abs(Math.log10(s) - Math.round(Math.log10(s))) < 1e-4
                ? `${formatFreqShort(s)}Hz`
                : ""
            ),
          font: "10.5px ui-monospace, SFMono-Regular, Menlo, monospace",
        },
        {
          label: "Phase (deg)",
          labelFont: "11px Inter, system-ui, sans-serif",
          labelSize: 16,
          size: 56,
          stroke: "#94a3b8",
          splits: (_u, _axis, min, max) => {
            const out: number[] = [];
            const lo = Math.floor(min / 45) * 45;
            const hi = Math.ceil(max / 45) * 45;
            for (let v = lo; v <= hi; v += 45) out.push(v);
            return out;
          },
          grid: { stroke: "rgba(148,163,184,0.12)", width: 1 },
          ticks: { stroke: "rgba(148,163,184,0.22)", width: 1 },
          font: "11px ui-monospace, SFMono-Regular, Menlo, monospace",
        },
      ],
      series: phaseSeries,
      hooks: {
        draw: [
          (u) => {
            const ctx = u.ctx;
            const { left, top, width: pw, height: ph } = u.bbox;
            ctx.save();

            // -180 deg instability boundary
            const y180 = Math.round(u.valToPos(-180, "y", true));
            if (y180 >= top && y180 <= top + ph) {
              ctx.strokeStyle = "rgba(248, 113, 113, 0.65)";
              ctx.setLineDash([6, 4]);
              ctx.lineWidth = 1.2;
              ctx.beginPath();
              ctx.moveTo(left, y180);
              ctx.lineTo(left + pw, y180);
              ctx.stroke();
              ctx.setLineDash([]);

              ctx.font = `${10 * devicePixelRatio}px ui-monospace, SFMono-Regular, monospace`;
              ctx.fillStyle = "rgba(248, 113, 113, 0.9)";
              ctx.fillText("-180°", left + 6 * devicePixelRatio, y180 - 4 * devicePixelRatio);
            }

            // Phase Margin vertical span at UGBW
            const m = markersRef.current;
            if (m?.ugbwHz && m.phaseMarginDeg != null) {
              const xU = Math.round(u.valToPos(m.ugbwHz, "x", true));
              const phaseAtU = m.phaseMarginDeg - 180;
              const yP = Math.round(u.valToPos(phaseAtU, "y", true));
              if (xU >= left && xU <= left + pw) {
                const c = pmColor(m.phaseMarginDeg);
                ctx.strokeStyle = c;
                ctx.lineWidth = 2.6 * devicePixelRatio;
                ctx.beginPath();
                ctx.moveTo(xU, Math.max(top, Math.min(top + ph, y180)));
                ctx.lineTo(xU, Math.max(top, Math.min(top + ph, yP)));
                ctx.stroke();

                ctx.fillStyle = c;
                ctx.beginPath();
                ctx.arc(xU, yP, 4 * devicePixelRatio, 0, Math.PI * 2);
                ctx.fill();

                ctx.font = `bold ${11 * devicePixelRatio}px ui-monospace, SFMono-Regular, monospace`;
                const txt = `PM = ${m.phaseMarginDeg.toFixed(1)}°`;
                const tw = ctx.measureText(txt).width;
                const lx = Math.min(left + pw - tw - 8 * devicePixelRatio, xU + 8 * devicePixelRatio);
                const ly = Math.max(top + 14 * devicePixelRatio, Math.min(top + ph - 6 * devicePixelRatio, (yP + y180) / 2 + 4 * devicePixelRatio));
                ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
                ctx.fillRect(lx - 4 * devicePixelRatio, ly - 12 * devicePixelRatio, tw + 8 * devicePixelRatio, 16 * devicePixelRatio);
                ctx.fillStyle = c;
                ctx.fillText(txt, lx, ly);
              }
            }
            ctx.restore();
          },
        ],
      },
    };

    const { magData, phaseData } = buildAlignedData(traces);
    const mp = new uPlot(magOpts, magData, magEl);
    const pp = new uPlot(phaseOpts, phaseData, phaseEl);
    magPlotRef.current = mp;
    phasePlotRef.current = pp;
    tracesKeyRef.current = traceSignature;

    const ro = new ResizeObserver((entries) => {
      const w = Math.max(320, Math.floor(entries[0].contentRect.width));
      mp.setSize({ width: w, height: magHeight });
      pp.setSize({ width: w, height: phaseHeight });
    });
    ro.observe(rootEl);

    return () => {
      ro.disconnect();
      mp.destroy();
      pp.destroy();
      magPlotRef.current = null;
      phasePlotRef.current = null;
    };
  }, [traceSignature, magHeight, phaseHeight]);

  // In-place 60 FPS data update when traces change values without changing identity
  useEffect(() => {
    const mp = magPlotRef.current;
    const pp = phasePlotRef.current;
    if (!mp || !pp || traces.length === 0) return;
    if (tracesKeyRef.current !== traceSignature) return;

    const { magData, phaseData } = buildAlignedData(traces);
    mp.setData(magData);
    pp.setData(phaseData);
  }, [traces, markers, traceSignature]);

  return (
    <div ref={containerRef} className={className} style={{ width: "100%" }}>
      <div ref={magRef} className="w-full" />
      <div ref={phaseRef} className="w-full border-t border-slate-800/80" />
    </div>
  );
};
