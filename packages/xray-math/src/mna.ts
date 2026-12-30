import type { MosOpParams } from "@siliconkit/spice-worker";

export interface MosTopology {
  name: string;
  d: string;
  g: string;
  s: string;
  b: string;
}

export interface PassiveElement {
  id: string;
  kind: "r" | "c";
  nodeA: string;
  nodeB: string;
  value: number;
}

export interface CircuitTopology {
  mosfets: MosTopology[];
  passives: PassiveElement[];
  /** Supply or fixed AC-grounded nodes (omitted from MNA). "0" and "gnd" are always grounded. */
  acGroundNodes: string[];
  /** AC excitation node (e.g. "vinp" in Miller OTA, "vin" in Common-Source). */
  inputNode: string;
  /** Output node (e.g. "vout"). */
  outputNode: string;
  /** Optional inverting feedback node for closed-loop Tian .stb (e.g. "vinn"). */
  feedbackNode?: string;
}

export interface StampEntry {
  row: number;
  col: number;
  weight: number;
}

export interface MnaElementSensitivity {
  elementId: string;
  device: string;
  parameter: string;
  kind: "g" | "c";
  /** For resistors, stored as resistance in Ohms; derivative uses -1/R^2. */
  isResistance?: boolean;
  value: number;
  entries: StampEntry[];
}

export interface MnaSystem {
  dimension: number;
  nodeNames: string[];
  nodeIndex: Record<string, number>;
  G: Float64Array;
  C: Float64Array;
  elements: MnaElementSensitivity[];
  inputIdx: number;
  outputIdx: number;
  feedbackIdx: number;
}

function normNode(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Helper to record an additive stamp on a matrix and return its weight entry
 * (ignoring grounded nodes mapped to index -1).
 */
function pushStamp(
  mat: Float64Array,
  n: number,
  entries: StampEntry[],
  row: number,
  col: number,
  weight: number,
  value: number
): void {
  if (row < 0 || col < 0 || weight === 0) return;
  mat[row * n + col] += weight * value;
  entries.push({ row, col, weight });
}

function stampTwoTerminal(
  mat: Float64Array,
  n: number,
  entries: StampEntry[],
  a: number,
  b: number,
  value: number
): void {
  pushStamp(mat, n, entries, a, a, 1, value);
  pushStamp(mat, n, entries, a, b, -1, value);
  pushStamp(mat, n, entries, b, a, -1, value);
  pushStamp(mat, n, entries, b, b, 1, value);
}

function stampVccs(
  mat: Float64Array,
  n: number,
  entries: StampEntry[],
  outPos: number,
  outNeg: number,
  ctrlPos: number,
  ctrlNeg: number,
  gm: number
): void {
  pushStamp(mat, n, entries, outPos, ctrlPos, 1, gm);
  pushStamp(mat, n, entries, outPos, ctrlNeg, -1, gm);
  pushStamp(mat, n, entries, outNeg, ctrlPos, -1, gm);
  pushStamp(mat, n, entries, outNeg, ctrlNeg, 1, gm);
}

/**
 * Stamp exact BSIM4 linearized operating-point conductances (gm, gmbs, gds)
 * and capacitances (4x4 intrinsic charge-derivative matrix + overlap/junction caps)
 * plus explicit passives (R, C) into Modified Nodal Analysis matrices (G + sC).
 */
export function stampSmallSignalMna(
  topology: CircuitTopology,
  mosfets: MosOpParams[]
): MnaSystem {
  const groundSet = new Set<string>(["0", "gnd"]);
  for (const g of topology.acGroundNodes) {
    groundSet.add(normNode(g));
  }

  const nodeSet = new Set<string>();
  const touch = (raw: string) => {
    const k = normNode(raw);
    if (!groundSet.has(k)) nodeSet.add(k);
  };

  for (const m of topology.mosfets) {
    touch(m.d);
    touch(m.g);
    touch(m.s);
    touch(m.b);
  }
  for (const p of topology.passives) {
    touch(p.nodeA);
    touch(p.nodeB);
  }
  touch(topology.inputNode);
  touch(topology.outputNode);
  if (topology.feedbackNode) touch(topology.feedbackNode);

  const nodeNames = Array.from(nodeSet).sort();
  const nodeIndex: Record<string, number> = {};
  nodeNames.forEach((name, idx) => {
    nodeIndex[name] = idx;
  });

  const idxOf = (raw: string): number => {
    const k = normNode(raw);
    if (groundSet.has(k)) return -1;
    return nodeIndex[k] ?? -1;
  };

  const n = nodeNames.length;
  const G = new Float64Array(n * n);
  const C = new Float64Array(n * n);
  const elements: MnaElementSensitivity[] = [];

  const mosMap = new Map<string, MosOpParams>();
  for (const m of mosfets) {
    mosMap.set(m.name.toLowerCase(), m);
  }

  for (const topo of topology.mosfets) {
    const devKey = topo.name.toLowerCase();
    const op = mosMap.get(devKey);
    if (!op) continue;

    const d = idxOf(topo.d);
    const g = idxOf(topo.g);
    const s = idxOf(topo.s);
    const b = idxOf(topo.b);
    const devLabel = topo.name.toUpperCase();

    // 1. gds (drain-source output conductance)
    if (op.gds > 0) {
      const ent: StampEntry[] = [];
      stampTwoTerminal(G, n, ent, d, s, op.gds);
      if (ent.length > 0) {
        elements.push({
          elementId: `${devKey}.gds`,
          device: devKey,
          parameter: `${devLabel}.gds`,
          kind: "g",
          value: op.gds,
          entries: ent,
        });
      }
    }

    // 2. gm (gate-source transconductance VCCS — same sign for NMOS & PMOS)
    if (op.gm > 0) {
      const ent: StampEntry[] = [];
      stampVccs(G, n, ent, d, s, g, s, op.gm);
      if (ent.length > 0) {
        elements.push({
          elementId: `${devKey}.gm`,
          device: devKey,
          parameter: `${devLabel}.gm`,
          kind: "g",
          value: op.gm,
          entries: ent,
        });
      }
    }

    // 3. gmbs (bulk-source body-effect transconductance VCCS)
    if (op.gmbs > 0) {
      const ent: StampEntry[] = [];
      stampVccs(G, n, ent, d, s, b, s, op.gmbs);
      if (ent.length > 0) {
        elements.push({
          elementId: `${devKey}.gmbs`,
          device: devKey,
          parameter: `${devLabel}.gmbs`,
          kind: "g",
          value: op.gmbs,
          entries: ent,
        });
      }
    }

    // 4. BSIM4 junction diode small-signal conductances (gbd, gbs) if present
    const p = op.rawParams ?? {};
    const gbd = p.gbd ?? 0;
    const gbs = p.gbs ?? 0;
    if (gbd > 0) {
      const dummy: StampEntry[] = [];
      stampTwoTerminal(G, n, dummy, b, d, gbd);
    }
    if (gbs > 0) {
      const dummy: StampEntry[] = [];
      stampTwoTerminal(G, n, dummy, b, s, gbs);
    }

    // 5. Capacitances: prefer exact BSIM4 charge-derivative matrix + overlap/junction caps
    const hasMatrix =
      "cgg" in p && "cgs" in p && "cgd" in p && "cdg" in p && "csg" in p;

    if (hasMatrix) {
      // Symmetrized physical two-terminal effective capacitances + non-reciprocal transcap delta
      // First stamp exact BSIM4 4x4 intrinsic capacitance matrix directly:
      // I_i = sum_j s * C_ij * V_j  for terminals [d, g, s, b].
      const terms = [d, g, s, b];
      const mat4 = [
        [p.cdd ?? 0, p.cdg ?? 0, p.cds ?? 0, p.cdb ?? 0],
        [p.cgd ?? 0, p.cgg ?? 0, p.cgs ?? 0, p.cgb ?? 0],
        [p.csd ?? 0, p.csg ?? 0, p.css ?? 0, p.csb ?? 0],
        [p.cbd ?? 0, p.cbg ?? 0, p.cbs ?? 0, p.cbb ?? 0],
      ];

      // Balance each row subtly so KCL holds to machine precision even from 6-digit printed log
      for (let i = 0; i < 4; i++) {
        let sum = 0;
        for (let j = 0; j < 4; j++) sum += mat4[i][j];
        mat4[i][i] -= sum;
      }

      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 4; j++) {
          if (terms[i] >= 0 && terms[j] >= 0) {
            C[terms[i] * n + terms[j]] += mat4[i][j];
          }
        }
      }

      // Stamp extrinsic overlap & junction capacitances (symmetric 2-terminal)
      const cgso = Math.abs(p.cgso ?? 0);
      const cgdo = Math.abs(p.cgdo ?? 0);
      const cgbo = Math.abs(p.cgbo ?? 0);
      const capbd = Math.abs(p.capbd ?? 0);
      const capbs = Math.abs(p.capbs ?? 0);

      if (cgso > 0) {
        stampTwoTerminal(C, n, [], g, s, cgso);
      }
      if (cgdo > 0) {
        stampTwoTerminal(C, n, [], g, d, cgdo);
      }
      if (cgbo > 0) {
        stampTwoTerminal(C, n, [], g, b, cgbo);
      }
      if (capbd > 0) {
        stampTwoTerminal(C, n, [], b, d, capbd);
      }
      if (capbs > 0) {
        stampTwoTerminal(C, n, [], b, s, capbs);
      }

      // Record grouped sensitivity descriptors for culprit participation factors
      // (Using positive effective values so d(lambda)/d(C_eff) stays clean & intuitive)
      const pushCapSens = (
        suffix: string,
        tA: number,
        tB: number,
        val: number
      ) => {
        if (val <= 1e-18 || (tA < 0 && tB < 0)) return;
        const ent: StampEntry[] = [];
        if (tA >= 0) ent.push({ row: tA, col: tA, weight: 1 });
        if (tA >= 0 && tB >= 0) ent.push({ row: tA, col: tB, weight: -1 });
        if (tB >= 0 && tA >= 0) ent.push({ row: tB, col: tA, weight: -1 });
        if (tB >= 0) ent.push({ row: tB, col: tB, weight: 1 });
        if (ent.length > 0) {
          elements.push({
            elementId: `${devKey}.${suffix}`,
            device: devKey,
            parameter: `${devLabel}.${suffix}`,
            kind: "c",
            value: val,
            entries: ent,
          });
        }
      };

      pushCapSens("cgs", g, s, op.cgs);
      pushCapSens("cgd", g, d, op.cgd);
      pushCapSens("cgb", g, b, op.cgb);
      pushCapSens("cdb", d, b, op.cdb);
      pushCapSens("csb", s, b, op.csb);
    } else {
      // Fallback lumped symmetric 2-terminal capacitances
      const addLumped = (
        suffix: string,
        tA: number,
        tB: number,
        val: number
      ) => {
        if (val <= 0) return;
        const ent: StampEntry[] = [];
        stampTwoTerminal(C, n, ent, tA, tB, val);
        if (ent.length > 0) {
          elements.push({
            elementId: `${devKey}.${suffix}`,
            device: devKey,
            parameter: `${devLabel}.${suffix}`,
            kind: "c",
            value: val,
            entries: ent,
          });
        }
      };
      addLumped("cgs", g, s, op.cgs);
      addLumped("cgd", g, d, op.cgd);
      addLumped("cgb", g, b, op.cgb);
      addLumped("cdb", d, b, op.cdb);
      addLumped("csb", s, b, op.csb);
    }
  }

  // Stamp explicit passive resistors & capacitors
  for (const elem of topology.passives) {
    const a = idxOf(elem.nodeA);
    const b = idxOf(elem.nodeB);
    const key = elem.id.toLowerCase();

    if (elem.kind === "r") {
      const rVal = Math.max(elem.value, 1e-3);
      const gVal = 1 / rVal;
      const ent: StampEntry[] = [];
      stampTwoTerminal(G, n, ent, a, b, gVal);
      if (ent.length > 0) {
        elements.push({
          elementId: key,
          device: key,
          parameter: elem.id,
          kind: "g",
          isResistance: true,
          value: rVal,
          entries: ent,
        });
      }
    } else {
      if (elem.value <= 0) continue;
      const ent: StampEntry[] = [];
      stampTwoTerminal(C, n, ent, a, b, elem.value);
      if (ent.length > 0) {
        elements.push({
          elementId: key,
          device: key,
          parameter: elem.id,
          kind: "c",
          value: elem.value,
          entries: ent,
        });
      }
    }
  }

  return {
    dimension: n,
    nodeNames,
    nodeIndex,
    G,
    C,
    elements,
    inputIdx: idxOf(topology.inputNode),
    outputIdx: idxOf(topology.outputNode),
    feedbackIdx: topology.feedbackNode ? idxOf(topology.feedbackNode) : -1,
  };
}

/**
 * First-order square-law/BSIM scaling of a verified `.op` snapshot for
 * 60 FPS slider exploration (`W_m1`, `Ibias`). Clicking "Verify in Real BSIM4"
 * re-anchors exact nonlinear `ngspice` parameters.
 */
export function scaleMosfetsForSliders(
  baseOp: MosOpParams[],
  scaling: { wM1Ratio?: number; ibiasRatio?: number; inputPairNames?: string[] }
): MosOpParams[] {
  const wRatio = Math.max(0.1, scaling.wM1Ratio ?? 1);
  const iRatio = Math.max(0.1, scaling.ibiasRatio ?? 1);
  const pairSet = new Set(
    (scaling.inputPairNames ?? ["m1", "m2"]).map((s) => s.toLowerCase())
  );

  if (Math.abs(wRatio - 1) < 1e-6 && Math.abs(iRatio - 1) < 1e-6) {
    return baseOp;
  }

  const capKeys = [
    "cgg",
    "cgs",
    "cgd",
    "cgb",
    "cdg",
    "cdd",
    "cds",
    "cdb",
    "csg",
    "csd",
    "css",
    "csb",
    "cbg",
    "cbd",
    "cbs",
    "cbb",
    "cgso",
    "cgdo",
    "cgbo",
    "capbd",
    "capbs",
  ];

  return baseOp.map((m) => {
    const isPair = pairSet.has(m.name.toLowerCase());
    const gmScale = isPair ? Math.sqrt(wRatio * iRatio) : Math.sqrt(iRatio);
    const gdsScale = iRatio;
    const capScale = isPair ? wRatio : 1;

    const scaledRaw: Record<string, number> = { ...m.rawParams };
    scaledRaw.gm = (m.rawParams.gm ?? m.gm) * gmScale;
    scaledRaw.gmbs = (m.rawParams.gmbs ?? m.gmbs) * gmScale;
    scaledRaw.gds = (m.rawParams.gds ?? m.gds) * gdsScale;
    if ("gbd" in scaledRaw) scaledRaw.gbd *= iRatio;
    if ("gbs" in scaledRaw) scaledRaw.gbs *= iRatio;
    if (capScale !== 1) {
      for (const ck of capKeys) {
        if (ck in scaledRaw) scaledRaw[ck] *= capScale;
      }
    }

    const gm = m.gm * gmScale;
    const gmbs = m.gmbs * gmScale;
    const gds = m.gds * gdsScale;
    const absId = m.absId * iRatio;
    return {
      ...m,
      id: m.id * iRatio,
      absId,
      gm,
      gmbs,
      gds,
      gmOverId: absId > 1e-18 ? gm / absId : 0,
      ro: gds > 1e-18 ? 1 / gds : Infinity,
      intrinsicGain: gds > 1e-18 ? gm / gds : Infinity,
      cgs: m.cgs * capScale,
      cgd: m.cgd * capScale,
      cgb: m.cgb * capScale,
      cdb: m.cdb * capScale,
      csb: m.csb * capScale,
      cgg: m.cgg * capScale,
      capbd: m.capbd * capScale,
      capbs: m.capbs * capScale,
      rawParams: scaledRaw,
    };
  });
}
