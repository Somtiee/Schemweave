import { describe, expect, it } from "vitest";
import { importInWorker, type FusionWorkerLike } from "../../../src/lib/fusion/importClient";
import { importFile } from "../../../src/core/fusion/engine";
import { MAX_FILE_BYTES } from "../../../src/core/fusion/limits";
import type { FusionRequest, FusionResponse } from "../../../src/workers/protocol";
import { fixture } from "./support";
import { expectCoverage } from "../../support/coverage";

/** Behaves like the real worker: runs the same engine, posts progress, and can be made silent. */
class FakeWorker implements FusionWorkerLike {
  onmessage: ((event: MessageEvent<FusionResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;
  constructor(private readonly silent = false) {}
  postMessage(request: FusionRequest): void {
    if (this.silent) return;
    void (async () => {
      const outcome = await importFile(request.fileName, new Uint8Array(request.bytes), {
        onProgress: (event) => this.reply({ type: "progress", event }),
      });
      this.reply({ type: "result", outcome });
    })();
  }
  terminate(): void {
    this.terminated = true;
  }
  private reply(message: FusionResponse): void {
    if (!this.terminated) this.onmessage?.({ data: message } as MessageEvent<FusionResponse>);
  }
}

describe("worker client", () => {
  it("returns the engine's outcome and forwards progress", async () => {
    const events: string[] = [];
    const workers: FakeWorker[] = [];
    const outcome = await importInWorker("config.json", fixture("config.json"), {
      factory: () => {
        const w = new FakeWorker();
        workers.push(w);
        return w;
      },
      onProgress: (e) => events.push(e.stage),
    });
    expect(outcome.ok).toBe(true);
    expect(events).toContain("parse");
    expect(events.at(-1)).toBe("done");
    expect(workers[0]?.terminated).toBe(true);
  });

  it("stops a worker that does not answer within the time limit and reports IMPORT_TIMEOUT", async () => {
    expectCoverage("IMPORT_TIMEOUT", "validation");
    const worker = new FakeWorker(true);
    const outcome = await importInWorker("config.json", fixture("config.json"), { factory: () => worker, timeoutMs: 15 });
    expect(outcome).toMatchObject({ ok: false, issues: [{ code: "IMPORT_TIMEOUT" }] });
    expect(worker.terminated).toBe(true);
  });

  it("terminates the worker when the user cancels and reports IMPORT_CANCELLED", async () => {
    expectCoverage("IMPORT_CANCELLED", "validation");
    const worker = new FakeWorker(true);
    const controller = new AbortController();
    const pending = importInWorker("config.json", fixture("config.json"), { factory: () => worker, signal: controller.signal, timeoutMs: 60_000 });
    controller.abort();
    const outcome = await pending;
    expect(outcome).toMatchObject({ ok: false, issues: [{ code: "IMPORT_CANCELLED" }] });
    expect(worker.terminated).toBe(true);
  });

  it("ignores a message that is not an importer message, such as pdf.js's ready announcement", async () => {
    class ReadyFirstWorker extends FakeWorker {
      override postMessage(request: FusionRequest): void {
        // pdf.js posts this when its worker module loads inside the worker, before any reply.
        this.onmessage?.({ data: { sourceName: "worker", targetName: "main", action: "ready" } } as unknown as MessageEvent<FusionResponse>);
        super.postMessage(request);
      }
    }
    const outcome = await importInWorker("config.json", fixture("config.json"), { factory: () => new ReadyFirstWorker(), timeoutMs: 60_000 });
    expect(outcome.ok).toBe(true);
  });

  it("refuses a file over 25 MB without starting a worker", async () => {
    let started = false;
    const outcome = await importInWorker("big.csv", new Uint8Array(MAX_FILE_BYTES + 1), {
      factory: () => {
        started = true;
        return new FakeWorker(true);
      },
    });
    expect(outcome).toMatchObject({ ok: false, issues: [{ code: "FILE_TOO_LARGE" }] });
    expect(started).toBe(false);
  });

  it("reports a worker error with a fixed sentence", async () => {
    const worker = new FakeWorker(true);
    const pending = importInWorker("config.json", fixture("config.json"), { factory: () => worker, timeoutMs: 60_000 });
    worker.onerror?.({ message: "secret document text" } as ErrorEvent);
    const outcome = await pending;
    expect(outcome).toMatchObject({ ok: false, issues: [{ code: "CORRUPTED_DOCUMENT", message: "the file could not be read; it may be damaged" }] });
    expect(JSON.stringify(outcome)).not.toContain("secret document text");
  });
});
