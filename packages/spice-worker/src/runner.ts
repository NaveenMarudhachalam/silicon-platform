import { SpiceTimeoutError } from "./types.js";
import type {
  AcResult,
  AcSweepConfig,
  NoiseResult,
  OpResult,
  SimOptions,
  StbResult,
  TianProbeConfig,
  TranResult,
  WorkerRequest,
  WorkerRequestType,
  WorkerResponse,
} from "./types.js";

export interface WorkerLike {
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null;
  onmessageerror?: ((event: MessageEvent) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: WorkerRequest): void;
  terminate(): void;
}

export interface SpiceRunnerOptions {
  /** Hard watchdog timeout per simulation job in milliseconds. Defaults to 8000 ms. */
  timeoutMs?: number;
  /** Optional factory for custom/mock workers in tests or bundlers. */
  createWorker?: () => WorkerLike;
  /** Optional callback fired whenever the watchdog terminates and clears a hung worker. */
  onWatchdogRespawn?: (timeoutMs: number) => void;
}

interface PendingJob {
  id: number;
  type: WorkerRequestType;
  payload?: unknown;
  timeoutMs: number;
  resolve: (value: unknown) => void;
  reject: (err: unknown) => void;
}

/**
 * Main-thread async RPC client for the ngspice-WASM Web Worker.
 * Guarantees:
 * - Zero UI thread blocking (isolated Web Worker)
 * - Strict FIFO request serialization (no interleaved ngspice runs)
 * - Hard watchdog timeout (default 8000 ms) that terminates hung WASM workers
 *   and transparently respawns a fresh clean worker on the next request.
 */
export class SpiceRunner {
  private readonly defaultTimeoutMs: number;
  private readonly createWorker: () => WorkerLike;
  private readonly onWatchdogRespawn?: (timeoutMs: number) => void;

  private worker: WorkerLike | null = null;
  private nextId = 1;
  private queue: PendingJob[] = [];
  private activeJob: PendingJob | null = null;
  private activeTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  public watchdogRespawnCount = 0;

  constructor(options: SpiceRunnerOptions = {}) {
    this.defaultTimeoutMs = options.timeoutMs ?? 8000;
    this.onWatchdogRespawn = options.onWatchdogRespawn;
    this.createWorker =
      options.createWorker ??
      (() =>
        new Worker(new URL("./worker.ts", import.meta.url), {
          type: "module",
          credentials: "same-origin",
        }) as unknown as WorkerLike);
  }

  private ensureWorker(): WorkerLike {
    if (this.worker) return this.worker;

    const w = this.createWorker();
    w.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (!this.activeJob || msg.id !== this.activeJob.id) return;

      const job = this.activeJob;
      this.clearActive();

      if (msg.ok) {
        job.resolve(msg.data);
      } else {
        job.reject(new Error(msg.error ?? "SPICE worker error"));
      }
      this.pump();
    };

    w.onmessageerror = () => {
      const job = this.activeJob;
      this.killWorker();
      if (job) {
        this.clearActive();
        job.reject(new Error("SPICE worker message deserialization error"));
      }
      this.pump();
    };

    w.onerror = (event: ErrorEvent) => {
      const details: string[] = [];
      if (event?.message) details.push(event.message);
      if (event?.filename) {
        const loc =
          event.lineno != null
            ? `${event.filename}:${event.lineno}${event.colno != null ? `:${event.colno}` : ""}`
            : event.filename;
        details.push(loc);
      }
      const errMsg =
        details.length > 0
          ? details.join(" — ")
          : "SPICE worker failed to load (network/cache mismatch or browser worker error — try Retry or Hard Refresh)";
      const job = this.activeJob;
      this.killWorker();
      if (job) {
        this.clearActive();
        job.reject(new Error(errMsg));
      }
      this.pump();
    };

    this.worker = w;
    return w;
  }

  private clearActive(): void {
    if (this.activeTimer !== null) {
      clearTimeout(this.activeTimer);
      this.activeTimer = null;
    }
    this.activeJob = null;
  }

  private killWorker(): void {
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        // Ignore termination errors on already-dead workers
      }
      this.worker = null;
    }
  }

  private enqueue<T>(
    type: WorkerRequestType,
    payload?: unknown,
    timeoutMs?: number
  ): Promise<T> {
    if (this.disposed) {
      return Promise.reject(new Error("SpiceRunner has been disposed"));
    }

    return new Promise<T>((resolve, reject) => {
      this.queue.push({
        id: this.nextId++,
        type,
        payload,
        timeoutMs: timeoutMs ?? this.defaultTimeoutMs,
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      this.pump();
    });
  }

  private pump(): void {
    if (this.disposed || this.activeJob || this.queue.length === 0) return;

    const job = this.queue.shift()!;
    this.activeJob = job;

    let worker: WorkerLike;
    try {
      worker = this.ensureWorker();
    } catch (err) {
      this.clearActive();
      job.reject(err);
      this.pump();
      return;
    }

    this.activeTimer = setTimeout(() => {
      if (this.activeJob !== job) return;
      this.watchdogRespawnCount += 1;
      this.killWorker();
      this.clearActive();
      this.onWatchdogRespawn?.(job.timeoutMs);
      job.reject(new SpiceTimeoutError(job.timeoutMs));
      this.pump();
    }, job.timeoutMs);

    worker.postMessage({
      id: job.id,
      type: job.type,
      payload: job.payload,
    });
  }

  public init(timeoutMs?: number): Promise<{ ready: boolean }> {
    return this.enqueue<{ ready: boolean }>("init", undefined, timeoutMs);
  }

  public runOp(netlist: string, opts: SimOptions = {}): Promise<OpResult> {
    return this.enqueue<OpResult>("op", { netlist, opts }, opts.timeoutMs);
  }

  public runAc(
    netlist: string,
    acConfig: AcSweepConfig = {},
    opts: SimOptions = {}
  ): Promise<AcResult> {
    return this.enqueue<AcResult>(
      "ac",
      { netlist, acConfig, opts },
      opts.timeoutMs
    );
  }

  public runStb(
    netlist: string,
    probe: TianProbeConfig,
    opts: SimOptions = {}
  ): Promise<StbResult> {
    return this.enqueue<StbResult>(
      "stb",
      { netlist, probe, opts },
      opts.timeoutMs
    );
  }

  public runTran(
    netlist: string,
    tranCard: string,
    opts: SimOptions = {}
  ): Promise<TranResult> {
    return this.enqueue<TranResult>(
      "tran",
      { netlist, tranCard, opts },
      opts.timeoutMs
    );
  }

  public runNoise(
    netlist: string,
    noiseCard: string,
    opts: SimOptions = {}
  ): Promise<NoiseResult> {
    return this.enqueue<NoiseResult>(
      "noise",
      { netlist, noiseCard, opts },
      opts.timeoutMs
    );
  }

  public reset(): Promise<{ reset: boolean }> {
    return this.enqueue<{ reset: boolean }>("reset");
  }

  public dispose(): void {
    this.disposed = true;
    this.killWorker();
    const pending = [...this.queue];
    this.queue = [];
    if (this.activeJob) {
      pending.unshift(this.activeJob);
      this.clearActive();
    }
    for (const job of pending) {
      job.reject(new Error("SpiceRunner disposed"));
    }
  }
}
