import { SpiceEngine } from "./engine.js";
import type {
  AcSweepConfig,
  SimOptions,
  TianProbeConfig,
  WorkerRequest,
  WorkerResponse,
} from "./types.js";

const engine = new SpiceEngine();

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, type, payload } = event.data;

  try {
    let data: unknown;
    switch (type) {
      case "init":
        await engine.init();
        data = { ready: true };
        break;
      case "reset":
        engine.reset();
        data = { reset: true };
        break;
      case "op": {
        const p = payload as { netlist: string; opts?: SimOptions };
        data = await engine.runOp(p.netlist, p.opts);
        break;
      }
      case "ac": {
        const p = payload as {
          netlist: string;
          acConfig?: AcSweepConfig;
          opts?: SimOptions;
        };
        data = await engine.runAc(p.netlist, p.acConfig, p.opts);
        break;
      }
      case "stb": {
        const p = payload as {
          netlist: string;
          probe: TianProbeConfig;
          opts?: SimOptions;
        };
        data = await engine.runStb(p.netlist, p.probe, p.opts);
        break;
      }
      case "tran": {
        const p = payload as {
          netlist: string;
          tranCard: string;
          opts?: SimOptions;
        };
        data = await engine.runTran(p.netlist, p.tranCard, p.opts);
        break;
      }
      case "noise": {
        const p = payload as {
          netlist: string;
          noiseCard: string;
          opts?: SimOptions;
        };
        data = await engine.runNoise(p.netlist, p.noiseCard, p.opts);
        break;
      }
      default:
        throw new Error(`Unknown worker request type: ${String(type)}`);
    }

    const reply: WorkerResponse = { id, ok: true, data };
    self.postMessage(reply);
  } catch (err) {
    const reply: WorkerResponse = {
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(reply);
  }
};
