import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  SpiceRunner,
  computeBodeFromComplex,
  SKY130_PDK_META,
} from "@siliconkit/spice-worker";
import type {
  AcResult,
  BodeMetrics,
  OpResult,
  ProcessCorner,
  StbResult,
} from "@siliconkit/spice-worker";
import {
  SchematicSVG,
  SliderPanel,
  WaveformPlot,
} from "@siliconkit/circuit-ui";
import type { BodeTrace, SliderConfig } from "@siliconkit/circuit-ui";
import {
  buildMillerOtaNetlist,
  MILLER_OTA_PRESETS,
} from "./circuits/millerOta.js";
import type { MillerOtaParams } from "./circuits/millerOta.js";
import {
  buildCommonSourceNetlist,
  DEFAULT_CS_PARAMS,
} from "./circuits/commonSource.js";
import type { CommonSourceParams } from "./circuits/commonSource.js";

type Topology = "miller-ota" | "common-source";
type PlotMode = "stb" | "closed-loop-ac" | "overlay";
type BottomTab = "op-table" | "netlist-log";
type WorkerStatus = "booting" | "ready" | "simulating" | "respawned" | "error";

function fmtFreq(hz: number | null | undefined): string {
  if (hz == null || !Number.isFinite(hz) || hz <= 0) return "—";
  if (hz >= 1e9) return `${(hz / 1e9).toFixed(2)} GHz`;
  if (hz >= 1e6) return `${(hz / 1e6).toFixed(2)} MHz`;
  if (hz >= 1e3) return `${(hz / 1e3).toFixed(2)} kHz`;
  return `${hz.toFixed(1)} Hz`;
}

function fmtCap(farads: number): string {
  const ff = farads * 1e15;
  if (!Number.isFinite(ff)) return "—";
  return `${ff.toFixed(1)} fF`;
}

function fmtCurrent(amps: number): string {
  const ua = Math.abs(amps) * 1e6;
  if (!Number.isFinite(ua)) return "—";
  return `${ua.toFixed(1)} µA`;
}

function pmBadgeClass(pm: number | null | undefined): string {
  if (pm == null || !Number.isFinite(pm)) return "text-slate-300";
  if (pm >= 60) return "text-emerald-400";
  if (pm >= 30) return "text-amber-400";
  return "text-rose-400";
}

function regionPillClass(region: string, vdsMargin: number): string {
  if (region === "saturation") {
    return vdsMargin < 0.05
      ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
      : "bg-emerald-500/15 text-emerald-300 border-emerald-500/40";
  }
  return "bg-rose-500/15 text-rose-300 border-rose-500/40";
}

const REGION_ORDER = ["m1", "m2", "m3", "m4", "m5b", "m5", "m6", "m7", "mbias"];

export const App: React.FC = () => {
  const runnerRef = useRef<SpiceRunner | null>(null);
  const runCounterRef = useRef(0);

  const [topology, setTopology] = useState<Topology>("miller-ota");
  const [plotMode, setPlotMode] = useState<PlotMode>("stb");
  const [bottomTab, setBottomTab] = useState<BottomTab>("op-table");

  const [otaParams, setOtaParams] = useState<MillerOtaParams>({
    ...MILLER_OTA_PRESETS.compensated.params,
  });
  const [csParams, setCsParams] = useState<CommonSourceParams>({
    ...DEFAULT_CS_PARAMS,
  });
  const [corner, setCorner] = useState<ProcessCorner>("tt");
  const [tempC, setTempC] = useState<number>(27);

  const [status, setStatus] = useState<WorkerStatus>("booting");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [respawnCount, setRespawnCount] = useState(0);
  const [selectedMos, setSelectedMos] = useState<string | null>("m6");

  const [opResult, setOpResult] = useState<OpResult | null>(null);
  const [acResult, setAcResult] = useState<AcResult | null>(null);
  const [acBode, setAcBode] = useState<BodeMetrics | null>(null);
  const [stbResult, setStbResult] = useState<StbResult | null>(null);
  const [warmTotalMs, setWarmTotalMs] = useState<number | null>(null);
  const [hasWarmedUp, setHasWarmedUp] = useState(false);

  const activeNetlist = useMemo(() => {
    if (topology === "miller-ota") {
      return buildMillerOtaNetlist(
        otaParams,
        plotMode === "closed-loop-ac" ? "closed-loop-ac" : "stb"
      );
    }
    return buildCommonSourceNetlist(csParams);
  }, [topology, otaParams, csParams, plotMode]);

  // Create dedicated SpiceRunner Web Worker once
  useEffect(() => {
    const runner = new SpiceRunner({
      timeoutMs: 8000,
      onWatchdogRespawn: () => {
        setRespawnCount(runner.watchdogRespawnCount);
        setStatus("respawned");
      },
    });
    runnerRef.current = runner;

    let cancelled = false;
    runner
      .init(15000)
      .then(() => {
        if (cancelled) return;
        setHasWarmedUp(true);
        setStatus("ready");
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(err instanceof Error ? err.message : String(err));
        setStatus("error");
      });

    return () => {
      cancelled = true;
      runner.dispose();
      runnerRef.current = null;
    };
  }, []);

  const runSimulation = useCallback(
    async (
      topo: Topology,
      ota: MillerOtaParams,
      cs: CommonSourceParams,
      c: ProcessCorner,
      tC: number
    ) => {
      const runner = runnerRef.current;
      if (!runner) return;

      const myRun = ++runCounterRef.current;
      setStatus("simulating");
      setErrorMsg(null);
      const tStart = performance.now();

      try {
        if (topo === "miller-ota") {
          const acDeck = buildMillerOtaNetlist(ota, "closed-loop-ac");
          const stbDeck = buildMillerOtaNetlist(ota, "stb");

          const [op, ac, stb] = await Promise.all([
            runner.runOp(acDeck, { corner: c, tempC: tC }),
            runner.runAc(
              acDeck,
              { pointsPerDecade: 30, fStart: 1, fStop: 1e9 },
              { corner: c, tempC: tC }
            ),
            runner.runStb(
              stbDeck,
              {
                nodeA: "vout",
                nodeB: "vinn",
                pointsPerDecade: 30,
                fStart: 1,
                fStop: 1e9,
              },
              { corner: c, tempC: tC }
            ),
          ]);

          if (myRun !== runCounterRef.current) return;
          const vout = ac.signals["v(vout)"];
          const computedAcBode =
            vout && ac.frequency.length > 0
              ? computeBodeFromComplex(ac.frequency, vout)
              : null;

          setOpResult(op);
          setAcResult(ac);
          setAcBode(computedAcBode);
          setStbResult(stb);
          setWarmTotalMs(performance.now() - tStart);
          setHasWarmedUp(true);
          setStatus("ready");
        } else {
          const csDeck = buildCommonSourceNetlist(cs);
          const [op, ac] = await Promise.all([
            runner.runOp(csDeck, { corner: c, tempC: tC }),
            runner.runAc(
              csDeck,
              { pointsPerDecade: 35, fStart: 10, fStop: 1e9 },
              { corner: c, tempC: tC }
            ),
          ]);

          if (myRun !== runCounterRef.current) return;
          const vout = ac.signals["v(vout)"];
          const computedAcBode =
            vout && ac.frequency.length > 0
              ? computeBodeFromComplex(ac.frequency, vout)
              : null;

          setOpResult(op);
          setAcResult(ac);
          setAcBode(computedAcBode);
          setStbResult(null);
          setWarmTotalMs(performance.now() - tStart);
          setHasWarmedUp(true);
          setStatus("ready");
        }
      } catch (err) {
        if (myRun !== runCounterRef.current) return;
        setErrorMsg(err instanceof Error ? err.message : String(err));
        setStatus("error");
      }
    },
    []
  );

  // Debounced auto-run once WASM worker is ready whenever parameters, topology, corner, or temperature change
  useEffect(() => {
    if (!hasWarmedUp) return;
    const id = window.setTimeout(() => {
      void runSimulation(topology, otaParams, csParams, corner, tempC);
    }, 80);
    return () => window.clearTimeout(id);
  }, [topology, otaParams, csParams, corner, tempC, hasWarmedUp, runSimulation]);

  const sortedMosfets = useMemo(() => {
    const list = opResult?.mosfets ?? [];
    return [...list].sort((a, b) => {
      const ia = REGION_ORDER.indexOf(a.name);
      const ib = REGION_ORDER.indexOf(b.name);
      if (ia >= 0 && ib >= 0) return ia - ib;
      if (ia >= 0) return -1;
      if (ib >= 0) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [opResult]);

  const supplyCurrentUa = useMemo(() => {
    const iVdd = opResult?.branchCurrents["i(vdd)"];
    if (typeof iVdd !== "number" || !Number.isFinite(iVdd)) return null;
    return Math.abs(iVdd) * 1e6;
  }, [opResult]);

  const bodeTraces = useMemo<BodeTrace[]>(() => {
    const list: BodeTrace[] = [];
    if (topology === "common-source") {
      if (acResult && acBode) {
        list.push({
          label: "V(vout)/V(vin) (.ac)",
          color: "#38bdf8",
          frequency: acResult.frequency,
          magDb: acBode.magDb,
          phaseDeg: acBode.phaseDeg,
        });
      }
      return list;
    }

    if ((plotMode === "stb" || plotMode === "overlay") && stbResult) {
      list.push({
        label: "Loop Gain T(jω) (Tian .stb)",
        color: "#22d3ee",
        frequency: stbResult.frequency,
        magDb: stbResult.magDb,
        phaseDeg: stbResult.phaseDeg,
      });
    }
    if ((plotMode === "closed-loop-ac" || plotMode === "overlay") && acResult && acBode) {
      list.push({
        label: "Closed-Loop Vout/Vin (.ac)",
        color: "#a78bfa",
        dash: plotMode === "overlay" ? [6, 4] : undefined,
        frequency: acResult.frequency,
        magDb: acBode.magDb,
        phaseDeg: acBode.phaseDeg,
      });
    }
    return list;
  }, [topology, plotMode, stbResult, acResult, acBode]);

  const bodeMarkers = useMemo(() => {
    if (topology === "miller-ota" && (plotMode === "stb" || plotMode === "overlay") && stbResult) {
      return {
        ugbwHz: stbResult.ugbwHz,
        phaseMarginDeg: stbResult.phaseMarginDeg,
        f180Hz: stbResult.f180Hz,
        gainMarginDb: stbResult.gainMarginDb,
      };
    }
    return undefined;
  }, [topology, plotMode, stbResult]);

  const sliders: SliderConfig[] =
    topology === "miller-ota"
      ? [
          {
            id: "ccPf",
            label: "Miller Cap Cc",
            value: otaParams.ccPf,
            min: 0.1,
            max: 5.0,
            step: 0.05,
            unit: "pF",
            hint: "Splits dominant pole p1 and non-dominant pole p2",
            format: (v) => `${v.toFixed(2)} pF`,
          },
          {
            id: "rzOhm",
            label: "Nulling Resistor Rz",
            value: otaParams.rzOhm,
            min: 0,
            max: 6000,
            step: 100,
            unit: "Ω",
            hint: "Pushes RHP zero into LHP (≈ 1/gm6 cancels pole p2)",
            format: (v) => (v >= 1000 ? `${(v / 1000).toFixed(2)} kΩ` : `${v.toFixed(0)} Ω`),
          },
          {
            id: "cloadPf",
            label: "Load Cap Cload",
            value: otaParams.cloadPf,
            min: 0.5,
            max: 10.0,
            step: 0.25,
            unit: "pF",
            hint: "Sets non-dominant output pole p2 ≈ gm6 / Cload",
            format: (v) => `${v.toFixed(2)} pF`,
          },
          {
            id: "ibiasUa",
            label: "Bias Current Ibias",
            value: otaParams.ibiasUa,
            min: 5,
            max: 50,
            step: 1,
            unit: "µA",
            hint: "Tail = 2× Ibias, Output Stage = 4× Ibias",
            format: (v) => `${v.toFixed(0)} µA`,
          },
        ]
      : [
          {
            id: "cloadPf",
            label: "Load Cap Cload",
            value: csParams.cloadPf,
            min: 0.2,
            max: 10.0,
            step: 0.2,
            unit: "pF",
            format: (v) => `${v.toFixed(1)} pF`,
          },
          {
            id: "ibiasUa",
            label: "Bias Current Ibias",
            value: csParams.ibiasUa,
            min: 5,
            max: 50,
            step: 1,
            unit: "µA",
            format: (v) => `${v.toFixed(0)} µA`,
          },
          {
            id: "vgsV",
            label: "Gate Bias Vgs (M1)",
            value: csParams.vgsV,
            min: 0.55,
            max: 1.0,
            step: 0.01,
            unit: "V",
            format: (v) => `${v.toFixed(2)} V`,
          },
        ];

  const handleSliderChange = (id: string, value: number) => {
    if (topology === "miller-ota") {
      setOtaParams((prev) => ({ ...prev, [id]: value }));
    } else {
      setCsParams((prev) => ({ ...prev, [id]: value }));
    }
  };

  const activeDcGain =
    topology === "miller-ota" ? stbResult?.dcGainDb : acBode?.dcGainDb;

  const statusMeta: Record<WorkerStatus, { label: string; dot: string; text: string }> = {
    booting: { label: "Booting WASM…", dot: "bg-amber-400 animate-pulse", text: "text-amber-300" },
    ready: { label: "Worker Ready", dot: "bg-emerald-400", text: "text-emerald-300" },
    simulating: { label: "Simulating…", dot: "bg-cyan-400 animate-pulse", text: "text-cyan-300" },
    respawned: { label: "Watchdog Respawned", dot: "bg-rose-400", text: "text-rose-300" },
    error: { label: "Error", dot: "bg-rose-500", text: "text-rose-300" },
  };

  const sm = statusMeta[status];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-slate-800/80 bg-slate-950/95 backdrop-blur sticky top-0 z-20">
        <div className="max-w-[1440px] mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center font-mono font-bold text-slate-950 text-sm">
              AB
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold tracking-tight text-slate-100">
                  AnalogBench
                </h1>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-300">
                  Phase 0 / Step 1: Browser BSIM4 Foundation
                </span>
              </div>
              <p className="text-[11px] text-slate-400 font-mono">
                ngspice-WASM Web Worker (8s watchdog) · Stripped {SKY130_PDK_META.name} ({(SKY130_PDK_META.totalBytes / 1024).toFixed(0)} KB) · $0 Compute
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Circuit Switcher */}
            <div className="inline-flex rounded-lg border border-slate-800 bg-slate-900 p-0.5">
              <button
                type="button"
                onClick={() => {
                  setTopology("miller-ota");
                  setPlotMode("stb");
                  setSelectedMos("m6");
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition cursor-pointer ${
                  topology === "miller-ota"
                    ? "bg-slate-800 text-cyan-300 shadow-sm"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                2-Stage Miller OTA
              </button>
              <button
                type="button"
                onClick={() => {
                  setTopology("common-source");
                  setPlotMode("closed-loop-ac");
                  setSelectedMos("m1");
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition cursor-pointer ${
                  topology === "common-source"
                    ? "bg-slate-800 text-cyan-300 shadow-sm"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Common-Source Stage
              </button>
            </div>

            {/* Worker status pill */}
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-800 bg-slate-900 text-xs font-mono">
              <span className={`w-2 h-2 rounded-full ${sm.dot}`} />
              <span className={sm.text}>{sm.label}</span>
              {respawnCount > 0 && (
                <span className="text-[10px] text-rose-400">
                  ({respawnCount})
                </span>
              )}
            </div>

            {warmTotalMs !== null && (
              <div
                data-testid="sim-latency"
                className="px-2.5 py-1.5 rounded-lg border border-slate-800 bg-slate-900 text-xs font-mono text-slate-300"
              >
                {warmTotalMs.toFixed(0)} ms
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-[1440px] w-full mx-auto px-4 py-4 flex-1 flex flex-col gap-4">
        {/* Preset bar + Manual Run */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {topology === "miller-ota" ? (
              <>
                <span className="text-xs text-slate-400 font-medium mr-1">
                  Presets:
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setOtaParams({ ...MILLER_OTA_PRESETS.compensated.params })
                  }
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 transition cursor-pointer"
                >
                  Compensated (PM ≥ 65°)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setOtaParams({ ...MILLER_OTA_PRESETS.uncompensated.params })
                  }
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 transition cursor-pointer"
                >
                  Uncompensated (Low PM)
                </button>
              </>
            ) : (
              <span className="text-xs text-slate-400 font-mono">
                Active-loaded NMOS Common-Source Stage — SKY130 1.8V BSIM4
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() =>
              void runSimulation(topology, otaParams, csParams, corner, tempC)
            }
            className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 transition cursor-pointer"
          >
            Run Simulation
          </button>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-950/50 px-4 py-2.5 text-xs text-rose-200 font-mono">
            {errorMsg}
          </div>
        )}

        {/* Key Metrics Strip */}
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <div className="rounded-xl border border-slate-800/80 bg-slate-900/70 px-3.5 py-2.5">
            <div className="text-[11px] text-slate-400">DC Gain</div>
            <div
              data-testid="metric-dc-gain"
              className="text-lg font-mono font-semibold text-slate-100 mt-0.5"
            >
              {activeDcGain != null && Number.isFinite(activeDcGain)
                ? `${activeDcGain.toFixed(2)} dB`
                : "—"}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-900/70 px-3.5 py-2.5">
            <div className="text-[11px] text-slate-400">
              {topology === "miller-ota" ? "UGBW (0 dB)" : "Unity Gain"}
            </div>
            <div
              data-testid="metric-ugbw"
              className="text-lg font-mono font-semibold text-cyan-300 mt-0.5"
            >
              {topology === "miller-ota"
                ? fmtFreq(stbResult?.ugbwHz)
                : fmtFreq(acBode?.ugbwHz)}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-900/70 px-3.5 py-2.5">
            <div className="text-[11px] text-slate-400">Phase Margin</div>
            <div
              data-testid="metric-pm"
              className={`text-lg font-mono font-semibold mt-0.5 ${pmBadgeClass(
                topology === "miller-ota" ? stbResult?.phaseMarginDeg : null
              )}`}
            >
              {topology === "miller-ota" && stbResult?.phaseMarginDeg != null
                ? `${stbResult.phaseMarginDeg.toFixed(1)}°`
                : "N/A"}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-900/70 px-3.5 py-2.5">
            <div className="text-[11px] text-slate-400">Gain Margin</div>
            <div
              data-testid="metric-gm"
              className="text-lg font-mono font-semibold text-slate-200 mt-0.5"
            >
              {topology === "miller-ota" && stbResult?.gainMarginDb != null
                ? `${stbResult.gainMarginDb.toFixed(1)} dB`
                : "—"}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-900/70 px-3.5 py-2.5">
            <div className="text-[11px] text-slate-400">Supply Idd</div>
            <div className="text-lg font-mono font-semibold text-amber-300 mt-0.5">
              {supplyCurrentUa != null ? `${supplyCurrentUa.toFixed(1)} µA` : "—"}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-900/70 px-3.5 py-2.5">
            <div className="text-[11px] text-slate-400">
              {topology === "miller-ota" ? ".op + .ac + .stb" : ".op + .ac"}
            </div>
            <div className="text-lg font-mono font-semibold text-emerald-300 mt-0.5">
              {warmTotalMs != null ? `${warmTotalMs.toFixed(0)} ms` : "—"}
            </div>
          </div>
        </section>

        {/* Main 2-column EDA Grid */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Schematic + Sliders */}
          <div className="lg:col-span-5 flex flex-col gap-4">
            <div className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-3">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
                  Live Schematic & DC Bias
                </h2>
                <span className="text-[10px] font-mono text-slate-400">
                  Click FET to highlight row
                </span>
              </div>
              <SchematicSVG
                topology={topology}
                nodeVoltages={opResult?.nodeVoltages}
                mosfets={sortedMosfets}
                selectedMos={selectedMos}
                onSelectMos={(name) => setSelectedMos(name)}
                values={
                  topology === "miller-ota"
                    ? otaParams
                    : { cloadPf: csParams.cloadPf, ibiasUa: csParams.ibiasUa }
                }
              />
            </div>

            <div className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-4">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
                  Parameters & PVT Corner
                </h2>
                <span className="text-[11px] font-mono text-cyan-300 uppercase">
                  {corner} · {tempC}°C
                </span>
              </div>
              <SliderPanel
                sliders={sliders}
                onChange={handleSliderChange}
                corner={corner}
                onCornerChange={setCorner}
                tempC={tempC}
                onTempChange={setTempC}
              />
            </div>
          </div>

          {/* Right: 60 FPS uPlot Bode Viewer */}
          <div className="lg:col-span-7 rounded-xl border border-slate-800/80 bg-slate-900/60 p-3 flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2 px-1">
              <h2 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
                60 FPS uPlot Bode Response
              </h2>
              {topology === "miller-ota" && (
                <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-[11px]">
                  {(
                    [
                      ["stb", "Tian .stb Loop Gain"],
                      ["closed-loop-ac", "Closed-Loop .ac"],
                      ["overlay", "Overlay Both"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPlotMode(id)}
                      className={`px-2.5 py-1 rounded-md font-medium transition cursor-pointer ${
                        plotMode === id
                          ? "bg-cyan-500/20 text-cyan-300"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex-1 rounded-lg bg-[#080f1d] border border-slate-800/70 p-2 min-h-[470px] flex items-center">
              <WaveformPlot
                traces={bodeTraces}
                markers={bodeMarkers}
                height={470}
              />
            </div>

            {topology === "miller-ota" && stbResult && (
              <div className="mt-2.5 px-1 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
                <span>
                  Closed-loop Tian dual-injection (.stb) preserves exact DC bias & loading.
                </span>
                <span
                  className={
                    stbResult.isStable ? "text-emerald-400" : "text-rose-400"
                  }
                >
                  {stbResult.isStable ? "STABLE" : "UNSTABLE"} · f₋₁₈₀ ={" "}
                  {fmtFreq(stbResult.f180Hz)}
                </span>
              </div>
            )}
          </div>
        </section>

        {/* Bottom Tabbed Panel */}
        <section className="rounded-xl border border-slate-800/80 bg-slate-900/60 overflow-hidden">
          <div className="flex items-center justify-between px-4 border-b border-slate-800/80 bg-slate-950/60">
            <div className="flex">
              <button
                type="button"
                onClick={() => setBottomTab("op-table")}
                className={`px-4 py-2.5 text-xs font-medium border-b-2 transition cursor-pointer ${
                  bottomTab === "op-table"
                    ? "border-cyan-400 text-cyan-300"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                BSIM4 Operating Point (`show all`) · {sortedMosfets.length} FETs
              </button>
              <button
                type="button"
                onClick={() => setBottomTab("netlist-log")}
                className={`px-4 py-2.5 text-xs font-medium border-b-2 transition cursor-pointer ${
                  bottomTab === "netlist-log"
                    ? "border-cyan-400 text-cyan-300"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                SPICE Netlist & ngspice Log
              </button>
            </div>
            <span className="text-[10px] font-mono text-slate-500 hidden sm:inline">
              Phase 0 Step 2 adds real-time (G + sC) Pole-Zero X-Ray & culprit glow
            </span>
          </div>

          {bottomTab === "op-table" ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-xs">
                <thead className="bg-slate-950/50 text-slate-400 text-[11px]">
                  <tr>
                    <th className="px-3.5 py-2">Device</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">Region</th>
                    <th className="px-3 py-2 text-right">Id</th>
                    <th className="px-3 py-2 text-right">|Vgs|</th>
                    <th className="px-3 py-2 text-right">|Vds|</th>
                    <th className="px-3 py-2 text-right">|Vth|</th>
                    <th className="px-3 py-2 text-right">|Vdsat|</th>
                    <th className="px-3 py-2 text-right">Vds−Vdsat</th>
                    <th className="px-3 py-2 text-right">gm</th>
                    <th className="px-3 py-2 text-right">gm/Id</th>
                    <th className="px-3 py-2 text-right">gm·ro</th>
                    <th className="px-3 py-2 text-right">Cgs</th>
                    <th className="px-3.5 py-2 text-right">Cgd</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {sortedMosfets.map((m) => (
                    <tr
                      key={m.name}
                      onClick={() => setSelectedMos(m.name)}
                      className={`cursor-pointer transition ${
                        selectedMos === m.name
                          ? "bg-cyan-500/10"
                          : "hover:bg-slate-800/40"
                      }`}
                    >
                      <td className="px-3.5 py-2 font-semibold text-slate-100 uppercase">
                        {m.name}
                      </td>
                      <td className="px-3 py-2 text-slate-400 uppercase">
                        {m.type}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`inline-block px-2 py-0.5 text-[10px] rounded border uppercase ${regionPillClass(
                            m.region,
                            m.vdsMargin
                          )}`}
                        >
                          {m.region}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right text-slate-200">
                        {fmtCurrent(m.absId)}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-300">
                        {Math.abs(m.vgs).toFixed(3)} V
                      </td>
                      <td className="px-3 py-2 text-right text-slate-300">
                        {Math.abs(m.vds).toFixed(3)} V
                      </td>
                      <td className="px-3 py-2 text-right text-slate-300">
                        {Math.abs(m.vth).toFixed(3)} V
                      </td>
                      <td className="px-3 py-2 text-right text-slate-300">
                        {Math.abs(m.vdsat).toFixed(3)} V
                      </td>
                      <td
                        className={`px-3 py-2 text-right ${
                          m.vdsMargin >= 0.05
                            ? "text-emerald-400"
                            : m.vdsMargin >= 0
                            ? "text-amber-400"
                            : "text-rose-400"
                        }`}
                      >
                        {(m.vdsMargin * 1000).toFixed(0)} mV
                      </td>
                      <td className="px-3 py-2 text-right text-cyan-300">
                        {(m.gm * 1e6).toFixed(1)} µS
                      </td>
                      <td className="px-3 py-2 text-right text-slate-300">
                        {m.gmOverId.toFixed(1)} V⁻¹
                      </td>
                      <td className="px-3 py-2 text-right text-slate-200">
                        {Number.isFinite(m.intrinsicGain)
                          ? m.intrinsicGain.toFixed(1)
                          : "∞"}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-400">
                        {fmtCap(m.cgs)}
                      </td>
                      <td className="px-3.5 py-2 text-right text-slate-400">
                        {fmtCap(m.cgd)}
                      </td>
                    </tr>
                  ))}
                  {sortedMosfets.length === 0 && (
                    <tr>
                      <td
                        colSpan={14}
                        className="px-4 py-6 text-center text-slate-500"
                      >
                        Waiting for ngspice-WASM `.op` + `show all` results…
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-800/80">
              <div className="p-3">
                <div className="text-[11px] font-semibold text-slate-400 mb-2 uppercase">
                  Active SPICE Netlist
                </div>
                <pre className="text-[11px] font-mono text-cyan-200/90 bg-slate-950 p-3 rounded-lg border border-slate-800 overflow-auto max-h-72 whitespace-pre-wrap">
                  {activeNetlist}
                </pre>
              </div>
              <div className="p-3">
                <div className="text-[11px] font-semibold text-slate-400 mb-2 uppercase">
                  ngspice `show all` Raw Log
                </div>
                <pre className="text-[11px] font-mono text-slate-300 bg-slate-950 p-3 rounded-lg border border-slate-800 overflow-auto max-h-72 whitespace-pre">
                  {opResult?.rawLog || "No log yet."}
                </pre>
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
