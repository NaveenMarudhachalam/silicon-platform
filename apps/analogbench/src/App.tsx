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
  computeNoiseBlame,
  computeXrayBode,
  makeLogFrequencies,
  scaleMosfetsForSliders,
  solvePolesAndZeros,
  stampSmallSignalMna,
} from "@siliconkit/xray-math";
import type {
  NoiseBlameResult,
  PoleZeroResult,
  PoleZeroRoot,
  XrayBodeResult,
} from "@siliconkit/xray-math";
import {
  SchematicSVG,
  SliderPanel,
  SPlanePlot,
  WaveformPlot,
} from "@siliconkit/circuit-ui";
import type {
  BodeTrace,
  RootTrailPoint,
  SliderConfig,
} from "@siliconkit/circuit-ui";
import {
  buildMillerOtaNetlist,
  buildMillerTopology,
  MILLER_OTA_PRESETS,
  millerParamsEqual,
} from "./circuits/millerOta.js";
import type { MillerOtaParams } from "./circuits/millerOta.js";
import {
  buildCommonSourceNetlist,
  buildCommonSourceTopology,
  csParamsEqual,
  DEFAULT_CS_PARAMS,
} from "./circuits/commonSource.js";
import type { CommonSourceParams } from "./circuits/commonSource.js";
import {
  describePhaseMargin,
  explainGlow,
  formatLinearGain,
} from "./utils/beginnerGuide.js";

type Topology = "miller-ota" | "common-source";
type PlotMode = "xray-vs-bsim4" | "stb" | "closed-loop-ac" | "overlay";
type BottomTab = "op-table" | "noise-blame" | "netlist-log";
type WorkerStatus = "booting" | "ready" | "simulating" | "respawned" | "error";

const XRAY_FREQS = makeLogFrequencies(1, 1e9, 14);
const NOISE_FREQS = [1e3, 1e4, 1e5, 1e7];
const REGION_ORDER = ["m1", "m2", "m3", "m4", "m5b", "m5", "m6", "m7", "mbias"];

function fmtFreq(hz: number | null | undefined): string {
  if (hz == null || !Number.isFinite(hz) || hz === 0) return "—";
  const a = Math.abs(hz);
  if (a >= 1e9) return `${(a / 1e9).toFixed(2)} GHz`;
  if (a >= 1e6) return `${(a / 1e6).toFixed(2)} MHz`;
  if (a >= 1e3) return `${(a / 1e3).toFixed(1)} kHz`;
  return `${a.toFixed(1)} Hz`;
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

function pickDefaultRoot(pz: PoleZeroResult): string | null {
  const rhpZero = pz.zeros.find((z) => z.isRhp && z.freqHz < 9e8);
  if (rhpZero) return rhpZero.id;
  // Prefer Miller zero if present
  const millerZ = pz.zeros.find((z) =>
    z.culprits.some((c) => c.device === "cc" || c.device === "rz")
  );
  if (millerZ) return millerZ.id;
  if (pz.poles.length >= 2) return pz.poles[1].id;
  return pz.poles[0]?.id ?? pz.zeros[0]?.id ?? null;
}

export const App: React.FC = () => {
  const runnerRef = useRef<SpiceRunner | null>(null);
  const runCounterRef = useRef(0);

  const [topology, setTopology] = useState<Topology>("miller-ota");
  const [plotMode, setPlotMode] = useState<PlotMode>("xray-vs-bsim4");
  const [bottomTab, setBottomTab] = useState<BottomTab>("op-table");
  const [noiseSpotHz, setNoiseSpotHz] = useState<number>(1e4);
  const [beginnerMode, setBeginnerMode] = useState<boolean>(true);
  const [guideDismissed, setGuideDismissed] = useState<boolean>(false);
  const [bootNonce, setBootNonce] = useState<number>(0);

  const [otaParams, setOtaParams] = useState<MillerOtaParams>({
    ...MILLER_OTA_PRESETS.compensated.params,
  });
  const [csParams, setCsParams] = useState<CommonSourceParams>({
    ...DEFAULT_CS_PARAMS,
  });
  const [corner, setCorner] = useState<ProcessCorner>("tt");
  const [tempC, setTempC] = useState<number>(27);

  // Anchor snapshots from the last full nonlinear ngspice BSIM4 verification run
  const [verifiedOtaParams, setVerifiedOtaParams] = useState<MillerOtaParams | null>(null);
  const [verifiedCsParams, setVerifiedCsParams] = useState<CommonSourceParams | null>(null);
  const [verifiedCorner, setVerifiedCorner] = useState<ProcessCorner>("tt");
  const [verifiedTempC, setVerifiedTempC] = useState<number>(27);

  const [status, setStatus] = useState<WorkerStatus>("booting");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [respawnCount, setRespawnCount] = useState(0);
  const [selectedMos, setSelectedMos] = useState<string | null>("m6");
  const [selectedRootId, setSelectedRootId] = useState<string | null>(null);

  const [opResult, setOpResult] = useState<OpResult | null>(null);
  const [acResult, setAcResult] = useState<AcResult | null>(null);
  const [acBode, setAcBode] = useState<BodeMetrics | null>(null);
  const [stbResult, setStbResult] = useState<StbResult | null>(null);
  const [bsimElapsedMs, setBsimElapsedMs] = useState<number | null>(null);
  const [hasWarmedUp, setHasWarmedUp] = useState(false);

  // Breadcrumb trajectory trails for moving Miller zero / non-dominant pole
  const [zeroTrail, setZeroTrail] = useState<RootTrailPoint[]>([]);

  const activeNetlist = useMemo(() => {
    if (topology === "miller-ota") {
      return buildMillerOtaNetlist(
        otaParams,
        plotMode === "closed-loop-ac" ? "closed-loop-ac" : "stb"
      );
    }
    return buildCommonSourceNetlist(csParams);
  }, [topology, otaParams, csParams, plotMode]);

  // Boot isolated ngspice-WASM Web Worker (and re-boot cleanly on retry)
  useEffect(() => {
    setErrorMsg(null);
    setStatus("booting");
    setHasWarmedUp(false);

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
      .init(30000)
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
  }, [bootNonce]);

  const verifyInBsim4 = useCallback(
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
          setOpResult(op);
          setAcResult(ac);
          setAcBode(
            vout && ac.frequency.length > 0
              ? computeBodeFromComplex(ac.frequency, vout)
              : null
          );
          setStbResult(stb);
          setVerifiedOtaParams({ ...ota });
          setVerifiedCorner(c);
          setVerifiedTempC(tC);
          setBsimElapsedMs(performance.now() - tStart);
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
          setOpResult(op);
          setAcResult(ac);
          setAcBode(
            vout && ac.frequency.length > 0
              ? computeBodeFromComplex(ac.frequency, vout)
              : null
          );
          setStbResult(null);
          setVerifiedCsParams({ ...cs });
          setVerifiedCorner(c);
          setVerifiedTempC(tC);
          setBsimElapsedMs(performance.now() - tStart);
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

  // Initial BSIM4 anchor run once WASM boots (and when corner/temp/topology changes)
  useEffect(() => {
    if (!hasWarmedUp) return;
    setZeroTrail([]);
    void verifyInBsim4(topology, otaParams, csParams, corner, tempC);
    // Intentionally only auto-trigger on topology / corner / temp / boot;
    // slider drags run synchronously at 60 FPS in X-Ray until user clicks "Verify in Real BSIM4"!
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasWarmedUp, topology, corner, tempC]);

  const bsimNeedsVerify = useMemo(() => {
    if (!opResult) return false;
    if (corner !== verifiedCorner || tempC !== verifiedTempC) return true;
    if (topology === "miller-ota") {
      return !verifiedOtaParams || !millerParamsEqual(otaParams, verifiedOtaParams);
    }
    return !verifiedCsParams || !csParamsEqual(csParams, verifiedCsParams);
  }, [
    opResult,
    topology,
    otaParams,
    csParams,
    verifiedOtaParams,
    verifiedCsParams,
    corner,
    verifiedCorner,
    tempC,
    verifiedTempC,
  ]);

  // Synchronous 60 FPS Analog X-Ray computation (< 4 ms per frame!)
  const xray = useMemo<{
    pz: PoleZeroResult;
    bode: XrayBodeResult;
    noise: NoiseBlameResult;
    totalMs: number;
  } | null>(() => {
    if (!opResult || opResult.mosfets.length === 0) return null;
    const t0 = performance.now();

    if (topology === "miller-ota") {
      const base = verifiedOtaParams ?? otaParams;
      const scaledMos = scaleMosfetsForSliders(opResult.mosfets, {
        wM1Ratio: base.wM1Um > 0 ? otaParams.wM1Um / base.wM1Um : 1,
        ibiasRatio: base.ibiasUa > 0 ? otaParams.ibiasUa / base.ibiasUa : 1,
        inputPairNames: ["m1", "m2"],
      });
      const topo = buildMillerTopology(otaParams);
      const mna = stampSmallSignalMna(topo, scaledMos);
      const pz = solvePolesAndZeros(mna);
      const bode = computeXrayBode(mna, XRAY_FREQS);
      const noise = computeNoiseBlame(mna, topo, scaledMos, noiseSpotHz, tempC);
      return { pz, bode, noise, totalMs: performance.now() - t0 };
    } else {
      const base = verifiedCsParams ?? csParams;
      const scaledMos = scaleMosfetsForSliders(opResult.mosfets, {
        ibiasRatio: base.ibiasUa > 0 ? csParams.ibiasUa / base.ibiasUa : 1,
        inputPairNames: [],
      });
      const topo = buildCommonSourceTopology(csParams);
      const mna = stampSmallSignalMna(topo, scaledMos);
      const pz = solvePolesAndZeros(mna);
      const bode = computeXrayBode(mna, XRAY_FREQS);
      const noise = computeNoiseBlame(mna, topo, scaledMos, noiseSpotHz, tempC);
      return { pz, bode, noise, totalMs: performance.now() - t0 };
    }
  }, [
    opResult,
    topology,
    otaParams,
    csParams,
    verifiedOtaParams,
    verifiedCsParams,
    noiseSpotHz,
    tempC,
  ]);

  // Select a sensible default root whenever topology/anchor refreshes
  const allRoots = useMemo<PoleZeroRoot[]>(() => {
    if (!xray) return [];
    return [...xray.pz.poles, ...xray.pz.zeros];
  }, [xray]);

  const activeRoot = useMemo<PoleZeroRoot | null>(() => {
    if (!xray || allRoots.length === 0) return null;
    const found = selectedRootId ? allRoots.find((r) => r.id === selectedRootId) : null;
    if (found) return found;
    const defId = pickDefaultRoot(xray.pz);
    return allRoots.find((r) => r.id === defId) ?? allRoots[0];
  }, [xray, allRoots, selectedRootId]);

  // Append moving Miller zero position to breadcrumb trail (shows RHP -> LHP jump!)
  useEffect(() => {
    if (!xray || topology !== "miller-ota") return;
    const trackedZero =
      xray.pz.zeros.find((z) => z.isRhp && z.freqHz < 9e8) ??
      xray.pz.zeros.find((z) =>
        z.culprits.some((c) => c.device === "rz" || c.device === "cc")
      );
    if (!trackedZero) return;

    setZeroTrail((prev) => {
      const last = prev[prev.length - 1];
      if (
        last &&
        Math.abs(last.realHz - trackedZero.realHz) < 1e4 &&
        Math.abs(last.imagHz - trackedZero.imagHz) < 1e4
      ) {
        return prev;
      }
      return [
        ...prev.slice(-17),
        {
          realHz: trackedZero.realHz,
          imagHz: trackedZero.imagHz,
          isRhp: trackedZero.isRhp,
        },
      ];
    });
  }, [xray, topology]);

  const culpritBlameMap = useMemo<Record<string, number>>(() => {
    if (bottomTab === "noise-blame" && xray) {
      const map: Record<string, number> = {};
      for (const e of xray.noise.entries) {
        map[e.device] = e.totalContributionPct;
      }
      return map;
    }
    return activeRoot?.deviceBlamePct ?? {};
  }, [bottomTab, xray, activeRoot]);

  // Agreement readout between X-Ray and last verified nonlinear BSIM4 .stb
  const agreement = useMemo(() => {
    if (bsimNeedsVerify || !xray) return null;
    if (topology === "miller-ota" && stbResult) {
      const dcErr = Math.abs(xray.bode.dcGainDb - stbResult.dcGainDb);
      const ugbwErrPct =
        stbResult.ugbwHz && xray.bode.ugbwHz
          ? (Math.abs(xray.bode.ugbwHz - stbResult.ugbwHz) / stbResult.ugbwHz) * 100
          : null;
      const pmErr =
        stbResult.phaseMarginDeg != null && xray.bode.phaseMarginDeg != null
          ? Math.abs(xray.bode.phaseMarginDeg - stbResult.phaseMarginDeg)
          : null;
      return { dcErr, ugbwErrPct, pmErr };
    }
    if (topology === "common-source" && acBode) {
      const dcErr = Math.abs(xray.bode.dcGainDb - acBode.dcGainDb);
      const ugbwErrPct =
        acBode.ugbwHz && xray.bode.ugbwHz
          ? (Math.abs(xray.bode.ugbwHz - acBode.ugbwHz) / acBode.ugbwHz) * 100
          : null;
      return { dcErr, ugbwErrPct, pmErr: null };
    }
    return null;
  }, [bsimNeedsVerify, xray, topology, stbResult, acBode]);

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
    const baseRatio =
      topology === "miller-ota" && verifiedOtaParams && verifiedOtaParams.ibiasUa > 0
        ? otaParams.ibiasUa / verifiedOtaParams.ibiasUa
        : topology === "common-source" && verifiedCsParams && verifiedCsParams.ibiasUa > 0
        ? csParams.ibiasUa / verifiedCsParams.ibiasUa
        : 1;
    return Math.abs(iVdd) * 1e6 * baseRatio;
  }, [opResult, topology, otaParams, csParams, verifiedOtaParams, verifiedCsParams]);

  const bodeTraces = useMemo<BodeTrace[]>(() => {
    const list: BodeTrace[] = [];
    if (topology === "common-source") {
      if (xray) {
        list.push({
          label: "X-Ray Small-Signal (60 FPS)",
          color: "#f59e0b",
          frequency: xray.bode.frequency,
          magDb: xray.bode.magDb,
          phaseDeg: xray.bode.phaseDeg,
        });
      }
      if (acResult && acBode) {
        list.push({
          label: "BSIM4 .ac (ngspice)",
          color: "#38bdf8",
          dash: [6, 4],
          frequency: acResult.frequency,
          magDb: acBode.magDb,
          phaseDeg: acBode.phaseDeg,
        });
      }
      return list;
    }

    if (plotMode === "xray-vs-bsim4") {
      if (xray) {
        list.push({
          label: "X-Ray (G+sC) Live",
          color: "#f59e0b",
          frequency: xray.bode.frequency,
          magDb: xray.bode.magDb,
          phaseDeg: xray.bode.phaseDeg,
        });
      }
      if (stbResult) {
        list.push({
          label: bsimNeedsVerify ? "BSIM4 .stb (stale)" : "BSIM4 .stb (verified)",
          color: "#22d3ee",
          dash: [6, 4],
          frequency: stbResult.frequency,
          magDb: stbResult.magDb,
          phaseDeg: stbResult.phaseDeg,
        });
      }
    } else if (plotMode === "stb" && stbResult) {
      list.push({
        label: "Loop Gain T(jω) (Tian .stb)",
        color: "#22d3ee",
        frequency: stbResult.frequency,
        magDb: stbResult.magDb,
        phaseDeg: stbResult.phaseDeg,
      });
    } else if (plotMode === "closed-loop-ac" && acResult && acBode) {
      list.push({
        label: "Closed-Loop Vout/Vin (.ac)",
        color: "#a78bfa",
        frequency: acResult.frequency,
        magDb: acBode.magDb,
        phaseDeg: acBode.phaseDeg,
      });
    } else if (plotMode === "overlay") {
      if (stbResult) {
        list.push({
          label: "Loop Gain T(jω) (Tian .stb)",
          color: "#22d3ee",
          frequency: stbResult.frequency,
          magDb: stbResult.magDb,
          phaseDeg: stbResult.phaseDeg,
        });
      }
      if (acResult && acBode) {
        list.push({
          label: "Closed-Loop Vout/Vin (.ac)",
          color: "#a78bfa",
          dash: [6, 4],
          frequency: acResult.frequency,
          magDb: acBode.magDb,
          phaseDeg: acBode.phaseDeg,
        });
      }
    }
    return list;
  }, [topology, plotMode, xray, stbResult, acResult, acBode, bsimNeedsVerify]);

  const bodeMarkers = useMemo(() => {
    if (topology === "miller-ota" && plotMode !== "closed-loop-ac") {
      const src = plotMode === "xray-vs-bsim4" && xray ? xray.bode : stbResult;
      if (src) {
        return {
          ugbwHz: src.ugbwHz,
          phaseMarginDeg: src.phaseMarginDeg,
          f180Hz: src.f180Hz,
          gainMarginDb: src.gainMarginDb,
        };
      }
    }
    return undefined;
  }, [topology, plotMode, xray, stbResult]);

  const sliders: SliderConfig[] =
    topology === "miller-ota"
      ? [
          {
            id: "rzOhm",
            label: "Nulling Resistor Rz",
            value: otaParams.rzOhm,
            min: 0,
            max: 5000,
            step: 50,
            unit: "Ω",
            hint: "Slide past ~1/gm6 (≈ 1.06 kΩ) to jump z2/z3 from RED RHP → GREEN LHP!",
            format: (v) =>
              v >= 1000 ? `${(v / 1000).toFixed(2)} kΩ` : `${v.toFixed(0)} Ω`,
          },
          {
            id: "ccPf",
            label: "Miller Cap Cc",
            value: otaParams.ccPf,
            min: 0.15,
            max: 4.5,
            step: 0.05,
            unit: "pF",
            hint: "Splits dominant pole p1 & non-dominant pole p2",
            format: (v) => `${v.toFixed(2)} pF`,
          },
          {
            id: "cloadPf",
            label: "Load Cap Cload",
            value: otaParams.cloadPf,
            min: 0.5,
            max: 10.0,
            step: 0.25,
            unit: "pF",
            format: (v) => `${v.toFixed(2)} pF`,
          },
          {
            id: "wM1Um",
            label: "Input Pair Width W(M1/M2)",
            value: otaParams.wM1Um,
            min: 10,
            max: 100,
            step: 2,
            unit: "µm",
            hint: "Scales gm1 ≈ √W (click Verify in BSIM4 for exact short-channel check)",
            format: (v) => `${v.toFixed(0)} µm`,
          },
          {
            id: "ibiasUa",
            label: "Bias Current Ibias",
            value: otaParams.ibiasUa,
            min: 8,
            max: 45,
            step: 1,
            unit: "µA",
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

  const applyMillerPreset = (preset: MillerOtaParams) => {
    setZeroTrail([]);
    setSelectedRootId(null);
    setOtaParams({ ...preset });
    void verifyInBsim4("miller-ota", preset, csParams, corner, tempC);
  };

  const liveMetrics = xray?.bode ?? (topology === "miller-ota" ? stbResult : acBode);
  const rhpZeroPresent = useMemo(
    () => xray?.pz.zeros.some((z) => z.isRhp && z.freqHz < 9e8) ?? false,
    [xray]
  );

  const glowExplanation = useMemo(
    () =>
      explainGlow({
        topology,
        bottomTab,
        activeRoot,
        rhpZeroPresent,
        rzOhm: otaParams.rzOhm,
        phaseMarginDeg: liveMetrics?.phaseMarginDeg,
        noiseResult: xray?.noise ?? null,
      }),
    [
      topology,
      bottomTab,
      activeRoot,
      rhpZeroPresent,
      otaParams.rzOhm,
      liveMetrics?.phaseMarginDeg,
      xray?.noise,
    ]
  );

  const statusMeta: Record<WorkerStatus, { label: string; dot: string; text: string }> = {
    booting: { label: "Booting WASM…", dot: "bg-amber-400 animate-pulse", text: "text-amber-300" },
    ready: { label: "BSIM4 Synced", dot: "bg-emerald-400", text: "text-emerald-300" },
    simulating: { label: "Verifying BSIM4…", dot: "bg-cyan-400 animate-pulse", text: "text-cyan-300" },
    respawned: { label: "Watchdog Respawned", dot: "bg-rose-400", text: "text-rose-300" },
    error: { label: "Error", dot: "bg-rose-500", text: "text-rose-300" },
  };
  const sm = statusMeta[status];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-slate-800/80 bg-slate-950/95 backdrop-blur sticky top-0 z-20">
        <div className="max-w-[1480px] mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center font-mono font-bold text-slate-950 text-sm">
              AB
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base font-semibold tracking-tight text-slate-100">
                  AnalogBench
                </h1>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-300">
                  Phase 0 / Step 2: 60 FPS Analog X-Ray
                </span>
              </div>
              <p className="text-[11px] text-slate-400 font-mono">
                (G + sC) Matrix-Pencil Deflation · Culprit Glow · {SKY130_PDK_META.name} ({(SKY130_PDK_META.totalBytes / 1024).toFixed(0)} KB)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex rounded-lg border border-slate-800 bg-slate-900 p-0.5">
              <button
                type="button"
                onClick={() => {
                  setTopology("miller-ota");
                  setPlotMode("xray-vs-bsim4");
                  setSelectedMos("m6");
                  setSelectedRootId(null);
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
                  setPlotMode("xray-vs-bsim4");
                  setSelectedMos("m1");
                  setSelectedRootId(null);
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

            {xray && (
              <div
                data-testid="xray-latency"
                className="px-2.5 py-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs font-mono text-amber-300"
              >
                X-Ray {xray.totalMs.toFixed(1)} ms
              </div>
            )}

            <button
              type="button"
              data-testid="beginner-toggle"
              onClick={() => setBeginnerMode((v) => !v)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition cursor-pointer ${
                beginnerMode
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                  : "border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200 hover:border-slate-500"
              }`}
              title="Toggle plain-English explanations, color legends, and beginner tips"
            >
              Beginner Guide: {beginnerMode ? "ON" : "OFF"}
            </button>

            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-800 bg-slate-900 text-xs font-mono">
              <span className={`w-2 h-2 rounded-full ${sm.dot}`} />
              <span className={sm.text}>{sm.label}</span>
              {respawnCount > 0 && (
                <span className="text-[10px] text-rose-400">({respawnCount})</span>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-[1480px] w-full mx-auto px-4 py-3.5 flex-1 flex flex-col gap-3.5">
        {beginnerMode && !guideDismissed && (
          <div
            data-testid="beginner-banner"
            className="rounded-xl border border-cyan-500/30 bg-gradient-to-r from-cyan-950/50 via-slate-900/90 to-emerald-950/40 px-4 py-3 flex items-start justify-between gap-3"
          >
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-cyan-200 flex items-center gap-2">
                <span>New to analog design? Try this 30-second experiment:</span>
              </div>
              <ol className="text-xs text-slate-300 flex flex-wrap gap-x-5 gap-y-1 leading-relaxed list-decimal list-inside">
                <li>
                  Click <strong className="text-rose-300">Uncompensated (RHP Zero)</strong> below to spot the red danger circle <span className="font-mono text-rose-300">z3!</span> and glowing parts.
                </li>
                <li>
                  Slowly drag <strong className="text-amber-300">Nulling Resistor Rz</strong> (<span className="font-mono">0 Ω → 2.0 kΩ</span>) — watch the red circle jump to the green side at 60 FPS and Phase Margin climb above <span className="font-mono text-emerald-300">60°</span>.
                </li>
                <li>
                  Click <strong className="text-cyan-300">Verify in Real BSIM4</strong> to confirm against real silicon physics.
                </li>
              </ol>
            </div>
            <button
              type="button"
              onClick={() => setGuideDismissed(true)}
              className="text-slate-400 hover:text-slate-100 text-sm leading-none px-1.5 py-0.5 rounded hover:bg-slate-800 cursor-pointer shrink-0"
              aria-label="Dismiss beginner experiment banner"
              title="Dismiss tip"
            >
              ×
            </button>
          </div>
        )}

        {/* Preset Bar + Verify in Real BSIM4 CTA */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {topology === "miller-ota" ? (
              <>
                <span className="text-xs text-slate-400 font-medium">Presets:</span>
                <button
                  type="button"
                  onClick={() => applyMillerPreset(MILLER_OTA_PRESETS.compensated.params)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 transition cursor-pointer"
                >
                  Compensated (PM ≥ 65°)
                </button>
                <button
                  type="button"
                  onClick={() => applyMillerPreset(MILLER_OTA_PRESETS.uncompensated.params)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 transition cursor-pointer"
                >
                  Uncompensated (RHP Zero)
                </button>
                <button
                  type="button"
                  onClick={() => applyMillerPreset(MILLER_OTA_PRESETS.overNulled.params)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-cyan-500/40 bg-cyan-500/10 text-cyan-300 hover:bg-cyan-500/20 transition cursor-pointer"
                >
                  Over-Nulled (LHP Zero)
                </button>
              </>
            ) : (
              <span className="text-xs text-slate-400 font-mono">
                Active-loaded NMOS Common-Source Stage — SKY130 1.8V BSIM4
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            {agreement && (
              <div
                data-testid="bsim4-agreement"
                className="px-2.5 py-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-[11px] font-mono text-emerald-300"
              >
                BSIM4 vs X-Ray: DC Δ{agreement.dcErr.toFixed(2)}dB
                {agreement.ugbwErrPct != null && ` · UGBW Δ${agreement.ugbwErrPct.toFixed(2)}%`}
                {agreement.pmErr != null && ` · PM Δ${agreement.pmErr.toFixed(2)}°`}
              </div>
            )}

            <button
              type="button"
              data-testid="verify-bsim4-btn"
              onClick={() =>
                void verifyInBsim4(topology, otaParams, csParams, corner, tempC)
              }
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition cursor-pointer ${
                bsimNeedsVerify
                  ? "bg-amber-400 text-slate-950 hover:bg-amber-300 shadow-md shadow-amber-500/20"
                  : "bg-cyan-500 text-slate-950 hover:bg-cyan-400"
              }`}
            >
              {bsimNeedsVerify
                ? "Verify in Real BSIM4 ●"
                : "Verify in Real BSIM4"}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div
            data-testid="error-banner"
            className="rounded-lg border border-rose-500/40 bg-rose-950/50 px-4 py-2.5 text-xs text-rose-200 font-mono flex flex-wrap items-center justify-between gap-2.5"
          >
            <span className="break-words min-w-0 flex-1">{errorMsg}</span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="retry-engine-btn"
                onClick={() => setBootNonce((n) => n + 1)}
                className="px-2.5 py-1 rounded border border-amber-400/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25 font-sans font-medium transition cursor-pointer"
              >
                Retry SPICE Engine
              </button>
              <button
                type="button"
                data-testid="reload-page-btn"
                onClick={() => window.location.reload()}
                className="px-2.5 py-1 rounded border border-rose-400/40 bg-rose-500/15 text-rose-100 hover:bg-rose-500/25 font-sans font-medium transition cursor-pointer"
              >
                Reload Page
              </button>
            </div>
          </div>
        )}

        {/* Key Metrics Strip */}
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <div className="rounded-xl border border-slate-800/80 bg-slate-900/70 px-3.5 py-2">
            <div className="text-[11px] text-slate-400">DC Gain</div>
            <div data-testid="metric-dc-gain" className="text-lg font-mono font-semibold text-slate-100">
              {liveMetrics?.dcGainDb != null && Number.isFinite(liveMetrics.dcGainDb)
                ? `${liveMetrics.dcGainDb.toFixed(2)} dB`
                : "—"}
            </div>
            {beginnerMode && (
              <div className="text-[10px] text-slate-400 mt-0.5 leading-tight">
                {liveMetrics?.dcGainDb != null && Number.isFinite(liveMetrics.dcGainDb)
                  ? `Magnifies slow signals (${formatLinearGain(liveMetrics.dcGainDb)})`
                  : "Slow-signal magnification"}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-900/70 px-3.5 py-2">
            <div className="text-[11px] text-slate-400">UGBW (0 dB)</div>
            <div data-testid="metric-ugbw" className="text-lg font-mono font-semibold text-cyan-300">
              {fmtFreq(liveMetrics?.ugbwHz)}
            </div>
            {beginnerMode && (
              <div className="text-[10px] text-slate-400 mt-0.5 leading-tight">
                Top speed where gain drops to 1×
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-900/70 px-3.5 py-2">
            <div className="text-[11px] text-slate-400">Phase Margin</div>
            <div
              data-testid="metric-pm"
              className={`text-lg font-mono font-semibold ${pmBadgeClass(
                topology === "miller-ota" ? liveMetrics?.phaseMarginDeg : null
              )}`}
            >
              {topology === "miller-ota" && liveMetrics?.phaseMarginDeg != null
                ? `${liveMetrics.phaseMarginDeg.toFixed(1)}°`
                : "N/A"}
            </div>
            {beginnerMode && (
              <div className="text-[10px] text-slate-400 mt-0.5 leading-tight">
                {describePhaseMargin(
                  topology === "miller-ota" ? liveMetrics?.phaseMarginDeg : null
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-900/70 px-3.5 py-2">
            <div className="text-[11px] text-slate-400">RHP Zero Status</div>
            <div
              data-testid="metric-rhp"
              className={`text-sm font-mono font-semibold mt-1 ${
                topology === "miller-ota"
                  ? rhpZeroPresent
                    ? "text-rose-400"
                    : "text-emerald-400"
                  : "text-slate-400"
              }`}
            >
              {topology === "miller-ota"
                ? rhpZeroPresent
                  ? "⚠ RHP Zero Active"
                  : "✓ All LHP (<900M)"
                : "N/A"}
            </div>
            {beginnerMode && (
              <div className="text-[10px] text-slate-400 mt-0.5 leading-tight">
                {topology === "miller-ota"
                  ? rhpZeroPresent
                    ? "Danger: wrong-way shortcut"
                    : "Safe: all zeros on green side"
                  : "Open-loop stage"}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-900/70 px-3.5 py-2">
            <div className="text-[11px] text-slate-400">Supply Idd</div>
            <div className="text-lg font-mono font-semibold text-amber-300">
              {supplyCurrentUa != null ? `${supplyCurrentUa.toFixed(1)} µA` : "—"}
            </div>
            {beginnerMode && (
              <div className="text-[10px] text-slate-400 mt-0.5 leading-tight">
                Total battery current (
                {supplyCurrentUa != null
                  ? `${((supplyCurrentUa * 1.8) / 1000).toFixed(2)} mW`
                  : "—"}
                )
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-slate-900/70 px-3.5 py-2">
            <div className="text-[11px] text-slate-400">BSIM4 Anchor</div>
            <div data-testid="sim-latency" className="text-lg font-mono font-semibold text-emerald-300">
              {bsimElapsedMs != null ? `${bsimElapsedMs.toFixed(0)} ms` : "—"}
            </div>
            {beginnerMode && (
              <div className="text-[10px] text-slate-400 mt-0.5 leading-tight">
                Full ngspice silicon verify time
              </div>
            )}
          </div>
        </section>

        {/* Main 2-column EDA Grid */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
          {/* Left: Glowing Schematic + 60 FPS Sliders */}
          <div className="lg:col-span-5 flex flex-col gap-3.5">
            <div className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-3">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
                  Live Schematic & Culprit Glow
                </h2>
                <span className="text-[10px] font-mono text-amber-300">
                  {bottomTab === "noise-blame"
                    ? "Heat = Noise %"
                    : activeRoot
                    ? `Heat = ${activeRoot.id} blame %`
                    : "Click root or FET"}
                </span>
              </div>
              <SchematicSVG
                topology={topology}
                nodeVoltages={opResult?.nodeVoltages}
                mosfets={sortedMosfets}
                selectedMos={selectedMos}
                culpritBlame={culpritBlameMap}
                onSelectMos={(name) => setSelectedMos(name)}
                values={
                  topology === "miller-ota"
                    ? otaParams
                    : { cloadPf: csParams.cloadPf, ibiasUa: csParams.ibiasUa }
                }
              />

              {beginnerMode && (
                <div className="mt-2.5 space-y-2">
                  <div
                    data-testid="schematic-legend"
                    className="flex flex-wrap gap-1.5 text-[10px] font-mono"
                  >
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/40 text-rose-200">
                      <span className="w-2 h-2 rounded-full bg-rose-500 shadow-[0_0_6px_#f43f5e]" />
                      Red glow (≥25%): Top culprit
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-200">
                      <span className="w-2 h-2 rounded-full bg-amber-400 shadow-[0_0_6px_#fbbf24]" />
                      Amber (8–24%): Helper culprit
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
                      SAT: Healthy amp
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/10 border border-amber-400/40 text-amber-300">
                      LOW: Tight headroom
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/15 border border-sky-400/40 text-sky-300">
                      0.40V: Wire voltage
                    </span>
                  </div>

                  <div
                    data-testid="glow-explainer"
                    className={`rounded-lg px-3 py-2.5 text-xs space-y-1 border border-l-4 ${
                      glowExplanation.tone === "danger"
                        ? "border-rose-500/25 border-l-rose-400 bg-rose-950/35"
                        : glowExplanation.tone === "safe"
                        ? "border-emerald-500/25 border-l-emerald-400 bg-emerald-950/30"
                        : "border-cyan-500/25 border-l-cyan-400 bg-cyan-950/25"
                    }`}
                  >
                    <div
                      className={`font-semibold ${
                        glowExplanation.tone === "danger"
                          ? "text-rose-200"
                          : glowExplanation.tone === "safe"
                          ? "text-emerald-200"
                          : "text-cyan-200"
                      }`}
                    >
                      {glowExplanation.headline}
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      {glowExplanation.body}
                    </p>
                    {glowExplanation.tip && (
                      <p className="text-[10.5px] text-slate-400 leading-snug pt-0.5">
                        <strong className="text-slate-200">Tip:</strong> {glowExplanation.tip}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-3.5">
              <div className="flex items-center justify-between mb-2.5">
                <h2 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
                  60 FPS X-Ray Sliders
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

          {/* Right: S-Plane Root Locus + Culprit Breakdown + uPlot Bode */}
          <div className="lg:col-span-7 flex flex-col gap-3.5">
            {/* Top: S-Plane + Culprit Participation */}
            <div className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-3 grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-7">
                <div className="flex items-center justify-between mb-1.5 px-0.5">
                  <h2 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
                    S-Plane Root Locus (Click × / ○)
                  </h2>
                  <span className="text-[10px] font-mono text-slate-400">
                    {xray ? `${xray.pz.poles.length} poles · ${xray.pz.zeros.length} zeros` : "—"}
                  </span>
                </div>
                <SPlanePlot
                  poles={xray?.pz.poles ?? []}
                  zeros={xray?.pz.zeros ?? []}
                  selectedRootId={activeRoot?.id ?? null}
                  onSelectRoot={(id) => setSelectedRootId(id)}
                  trails={zeroTrail.length >= 2 ? { zero: zeroTrail } : {}}
                />
                {beginnerMode && (
                  <div
                    data-testid="splane-legend"
                    className="mt-2 flex flex-wrap gap-x-3 gap-y-1 px-1 text-[10px] text-slate-300 leading-snug"
                  >
                    <span>
                      <strong className="font-mono text-cyan-300">×</strong> Pole = Speed limit (adds delay)
                    </span>
                    <span>
                      <strong className="font-mono text-emerald-300">○</strong> Green Zero (Left) = Stability helper
                    </span>
                    <span>
                      <strong className="font-mono text-rose-400">○ !</strong> Red Zero (Right) = Oscillation danger
                    </span>
                    <span>
                      <strong className="font-mono text-slate-400">•••</strong> Trail = Path as you drag sliders
                    </span>
                  </div>
                )}
              </div>

              <div className="md:col-span-5 flex flex-col gap-2">
                <div className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
                  Culprit Participation (%)
                </div>
                {/* Quick root pills */}
                <div className="flex flex-wrap gap-1 max-h-16 overflow-y-auto">
                  {allRoots.slice(0, 8).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setSelectedRootId(r.id)}
                      className={`px-2 py-0.5 text-[10px] font-mono rounded border transition cursor-pointer ${
                        activeRoot?.id === r.id
                          ? r.isRhp
                            ? "bg-rose-500/25 border-rose-400 text-rose-200"
                            : "bg-cyan-500/25 border-cyan-400 text-cyan-200"
                          : r.isRhp
                          ? "bg-rose-950/40 border-rose-500/40 text-rose-300"
                          : "bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-500"
                      }`}
                    >
                      {r.id} {fmtFreq(r.freqHz)}
                      {r.isRhp ? " !" : ""}
                    </button>
                  ))}
                </div>

                {activeRoot ? (
                  <div className="flex-1 bg-slate-950/70 border border-slate-800/80 rounded-lg p-2.5 space-y-2">
                    <div className="text-[11px] font-mono text-slate-200 leading-snug">
                      <span
                        className={
                          activeRoot.isRhp
                            ? "text-rose-400 font-bold"
                            : activeRoot.kind === "pole"
                            ? "text-cyan-300 font-bold"
                            : "text-emerald-300 font-bold"
                        }
                      >
                        {activeRoot.kind.toUpperCase()} {activeRoot.id}
                      </span>{" "}
                      @ {fmtFreq(activeRoot.freqHz)}
                      {activeRoot.isRhp && (
                        <span className="ml-1.5 px-1.5 py-0.5 text-[9px] bg-rose-500/20 text-rose-300 rounded font-bold">
                          RHP
                        </span>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      {activeRoot.culprits.slice(0, 5).map((c) => (
                        <div key={c.elementId} className="space-y-0.5">
                          <div className="flex justify-between text-[10.5px] font-mono">
                            <span className="text-slate-300">{c.parameter}</span>
                            <span className="text-amber-300 font-semibold">
                              {c.percent.toFixed(1)}%
                            </span>
                          </div>
                          <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                c.percent >= 25
                                  ? "bg-rose-500"
                                  : c.percent >= 10
                                  ? "bg-amber-400"
                                  : "bg-cyan-400"
                              }`}
                              style={{ width: `${Math.min(100, c.percent)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="flex-1 bg-slate-950/70 border border-slate-800/80 rounded-lg p-3 text-xs text-slate-500 font-mono">
                    Waiting for X-Ray solve…
                  </div>
                )}
              </div>
            </div>

            {/* Bottom: 60 FPS uPlot Bode Viewer */}
            <div className="rounded-xl border border-slate-800/80 bg-slate-900/60 p-3 flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2 px-1">
                <h2 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
                  60 FPS uPlot Bode Response
                </h2>
                {topology === "miller-ota" && (
                  <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-[11px]">
                    {(
                      [
                        ["xray-vs-bsim4", "X-Ray + BSIM4 .stb"],
                        ["stb", "Tian .stb"],
                        ["closed-loop-ac", "Closed-Loop .ac"],
                        ["overlay", "Overlay Both"],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setPlotMode(id)}
                        className={`px-2 py-1 rounded-md font-medium transition cursor-pointer ${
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

              <div className="rounded-lg bg-[#080f1d] border border-slate-800/70 p-2 min-h-[360px] flex items-center">
                <WaveformPlot
                  traces={bodeTraces}
                  markers={bodeMarkers}
                  height={360}
                />
              </div>

              {beginnerMode && (
                <div
                  data-testid="bode-legend"
                  className="mt-2 flex flex-wrap gap-x-4 gap-y-1 px-1 text-[10px] text-slate-300 leading-snug"
                >
                  <span>
                    <strong className="inline-block w-3 h-0.5 bg-amber-400 align-middle mr-1" />
                    Orange solid = Live 60 FPS X-Ray
                  </span>
                  <span>
                    <strong className="inline-block w-3 border-t-2 border-dashed border-cyan-400 align-middle mr-1" />
                    Cyan dashed = Verified BSIM4 silicon
                  </span>
                  <span>
                    <strong className="font-mono text-slate-100">0 dB</strong> = Gain = 1× (<span className="font-mono text-cyan-300">UGBW</span>)
                  </span>
                  <span>
                    <strong className="font-mono text-rose-400">−180°</strong> = Instability line (height above it at UGBW = Phase Margin)
                  </span>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Bottom Tabbed Panel */}
        <section className="rounded-xl border border-slate-800/80 bg-slate-900/60 overflow-hidden">
          <div className="flex items-center justify-between px-4 border-b border-slate-800/80 bg-slate-950/60 flex-wrap gap-2">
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
                BSIM4 Operating Point · {sortedMosfets.length} FETs
              </button>
              <button
                type="button"
                onClick={() => setBottomTab("noise-blame")}
                className={`px-4 py-2.5 text-xs font-medium border-b-2 transition cursor-pointer ${
                  bottomTab === "noise-blame"
                    ? "border-amber-400 text-amber-300"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                Noise Blame Ranking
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
                SPICE Netlist & Log
              </button>
            </div>
            <span className="text-[10px] font-mono text-slate-500 hidden sm:inline">
              Phase 0 Step 3 adds offline Spectre / HSPICE / LTspice `.op` importer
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
                      <td className="px-3 py-2 text-slate-400 uppercase">{m.type}</td>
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
                        {Number.isFinite(m.intrinsicGain) ? m.intrinsicGain.toFixed(1) : "∞"}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-400">
                        {fmtCap(m.cgs)}
                      </td>
                      <td className="px-3.5 py-2 text-right text-slate-400">
                        {fmtCap(m.cgd)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : bottomTab === "noise-blame" ? (
            <div className="p-4 space-y-3">
              {beginnerMode && (
                <div
                  data-testid="noise-legend"
                  className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-[11px] text-slate-300 leading-relaxed"
                >
                  <strong className="text-cyan-300">Cyan (Th)</strong> = random thermal heat hiss from electron motion ·{" "}
                  <strong className="text-rose-300">Rose (1/f)</strong> = slow flicker noise from silicon surface traps (larger transistors reduce 1/f).
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-mono">
                  <span className="text-slate-400">Spot Frequency:</span>
                  {NOISE_FREQS.map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setNoiseSpotHz(f)}
                      className={`px-2 py-0.5 rounded border transition cursor-pointer ${
                        noiseSpotHz === f
                          ? "bg-amber-500/20 border-amber-400 text-amber-200"
                          : "bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-500"
                      }`}
                    >
                      {fmtFreq(f)}
                    </button>
                  ))}
                </div>
                {xray && (
                  <div className="text-xs font-mono text-amber-300">
                    Input-referred: <strong>{xray.noise.inputReferredNoiseNvRtHz.toFixed(1)} nV/√Hz</strong>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {xray?.noise.entries.map((e) => (
                  <div
                    key={e.device}
                    className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between font-mono text-xs">
                      <span className="font-semibold text-slate-100 uppercase">
                        {e.device} ({e.type})
                      </span>
                      <span className="text-amber-300 font-semibold">
                        {e.totalContributionPct.toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-2 bg-slate-800 rounded-full overflow-hidden flex">
                      <div
                        className="bg-cyan-400 h-full"
                        style={{ width: `${e.thermalContributionPct}%` }}
                        title={`Thermal ${e.thermalContributionPct.toFixed(1)}%`}
                      />
                      <div
                        className="bg-rose-400 h-full"
                        style={{ width: `${e.flickerContributionPct}%` }}
                        title={`1/f Flicker ${e.flickerContributionPct.toFixed(1)}%`}
                      />
                    </div>
                    <div className="flex justify-between text-[10px] font-mono text-slate-400">
                      <span className="text-cyan-300">Th {e.thermalContributionPct.toFixed(1)}%</span>
                      <span className="text-rose-300">1/f {e.flickerContributionPct.toFixed(1)}%</span>
                    </div>
                  </div>
                ))}
              </div>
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
