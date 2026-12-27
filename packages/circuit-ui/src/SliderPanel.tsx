import React from "react";
import type { ProcessCorner } from "@siliconkit/spice-worker";

export interface SliderConfig {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  hint?: string;
  format?: (val: number) => string;
}

export interface SliderPanelProps {
  sliders: SliderConfig[];
  onChange: (id: string, value: number) => void;
  corner: ProcessCorner;
  onCornerChange: (corner: ProcessCorner) => void;
  tempC: number;
  onTempChange: (tempC: number) => void;
  className?: string;
}

const CORNERS: ProcessCorner[] = ["tt", "ss", "ff", "sf", "fs"];
const TEMPS = [-40, 27, 125];

export const SliderPanel: React.FC<SliderPanelProps> = ({
  sliders,
  onChange,
  corner,
  onCornerChange,
  tempC,
  onTempChange,
  className,
}) => {
  return (
    <div className={className}>
      <div className="space-y-3">
        {sliders.map((s) => (
          <div key={s.id} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-200">{s.label}</span>
              <span className="font-mono text-cyan-300">
                {s.format ? s.format(s.value) : `${s.value} ${s.unit}`}
              </span>
            </div>
            <input
              type="range"
              min={s.min}
              max={s.max}
              step={s.step}
              value={s.value}
              onChange={(e) => onChange(s.id, Number(e.target.value))}
              className="w-full accent-cyan-400 cursor-pointer h-1.5 bg-slate-800 rounded-lg"
            />
            {s.hint && (
              <p className="text-[11px] text-slate-400 leading-tight">{s.hint}</p>
            )}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 pt-4 mt-4 border-t border-slate-800/80">
        <div>
          <div className="text-[11px] font-medium text-slate-400 mb-1.5">
            SKY130 Corner
          </div>
          <div className="flex flex-wrap gap-1">
            {CORNERS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => onCornerChange(c)}
                className={`px-2 py-1 text-[11px] font-mono uppercase rounded border transition cursor-pointer ${
                  corner === c
                    ? "bg-cyan-500/20 border-cyan-400 text-cyan-200"
                    : "bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-500"
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="text-[11px] font-medium text-slate-400 mb-1.5">
            Temperature
          </div>
          <div className="flex flex-wrap gap-1">
            {TEMPS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => onTempChange(t)}
                className={`px-2 py-1 text-[11px] font-mono rounded border transition cursor-pointer ${
                  tempC === t
                    ? "bg-amber-500/20 border-amber-400 text-amber-200"
                    : "bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-500"
                }`}
              >
                {t}°C
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
