import { describe, expect, it } from "vitest";
import { SpiceRunner } from "../src/runner.js";
import type { WorkerLike } from "../src/runner.js";
import { SpiceTimeoutError } from "../src/types.js";
import type { WorkerRequest, WorkerResponse } from "../src/types.js";

class MockWorker implements WorkerLike {
  public onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null = null;
  public onerror: ((event: ErrorEvent) => void) | null = null;
  public terminated = false;
  public readonly id: number;
  private readonly behavior: (msg: WorkerRequest, w: MockWorker) => void;

  constructor(id: number, behavior: (msg: WorkerRequest, w: MockWorker) => void) {
    this.id = id;
    this.behavior = behavior;
  }

  postMessage(message: WorkerRequest): void {
    this.behavior(message, this);
  }

  terminate(): void {
    this.terminated = true;
  }

  reply(res: WorkerResponse): void {
    if (this.terminated) return;
    this.onmessage?.({ data: res } as MessageEvent<WorkerResponse>);
  }
}

describe("SpiceRunner FIFO queue & watchdog respawn", () => {
  it("terminates hung worker on timeout and transparently respawns a fresh worker", async () => {
    const workers: MockWorker[] = [];
    const respawnEvents: number[] = [];

    const runner = new SpiceRunner({
      timeoutMs: 120,
      onWatchdogRespawn: (ms) => respawnEvents.push(ms),
      createWorker: () => {
        const id = workers.length + 1;
        const w = new MockWorker(id, (msg, selfW) => {
          if (id === 1 && msg.type === "op") {
            // Simulate hung ngspice-WASM call: never replies
            return;
          }
          setTimeout(() => {
            selfW.reply({
              id: msg.id,
              ok: true,
              data: { workerId: id, type: msg.type },
            });
          }, 15);
        });
        workers.push(w);
        return w;
      },
    });

    // Queue a hanging request followed by a healthy request
    const p1 = runner.runOp("hung netlist");
    const p2 = runner.runOp("healthy netlist");

    await expect(p1).rejects.toBeInstanceOf(SpiceTimeoutError);
    expect(workers[0].terminated).toBe(true);
    expect(runner.watchdogRespawnCount).toBe(1);
    expect(respawnEvents).toEqual([120]);

    const res2 = (await p2) as unknown as { workerId: number; type: string };
    expect(res2.workerId).toBe(2);
    expect(workers.length).toBe(2);
    expect(workers[1].terminated).toBe(false);

    runner.dispose();
  });

  it("serializes concurrent calls strictly in FIFO order", async () => {
    const order: string[] = [];
    const runner = new SpiceRunner({
      timeoutMs: 1000,
      createWorker: () =>
        new MockWorker(1, (msg, selfW) => {
          const delay = msg.id === 1 ? 40 : 5;
          order.push(`start:${msg.id}`);
          setTimeout(() => {
            order.push(`end:${msg.id}`);
            selfW.reply({ id: msg.id, ok: true, data: msg.id });
          }, delay);
        }),
    });

    const [r1, r2, r3] = await Promise.all([
      runner.runOp("a"),
      runner.runOp("b"),
      runner.runOp("c"),
    ]);

    expect([r1, r2, r3]).toEqual([1, 2, 3]);
    expect(order).toEqual([
      "start:1",
      "end:1",
      "start:2",
      "end:2",
      "start:3",
      "end:3",
    ]);

    runner.dispose();
  });
});
