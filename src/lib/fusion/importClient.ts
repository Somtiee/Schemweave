import { FILE_TIMEOUT_MS, MAX_FILE_BYTES } from "@/core/fusion/limits";
import type { FusionIssue, ImportOutcome, ProgressEvent } from "@/core/fusion/types";
import type { FusionRequest, FusionResponse } from "@/workers/protocol";

/**
 * Runs one file through its own Web Worker. A worker per file means cancellation and the 60-second timeout
 * are both enforced by terminating the worker, which stops any work in progress immediately.
 */

/** Minimal worker surface the client needs. A test can supply a fake without a browser. */
export interface FusionWorkerLike {
  postMessage(message: FusionRequest, transfer: Transferable[]): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<FusionResponse>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

export type WorkerFactory = () => FusionWorkerLike;

export const createFusionWorker: WorkerFactory = () =>
  new Worker(new URL("../../workers/fusion.worker.ts", import.meta.url), { type: "module" }) as unknown as FusionWorkerLike;

export interface ImportRunOptions {
  factory?: WorkerFactory;
  signal?: AbortSignal;
  onProgress?: (event: ProgressEvent) => void;
  timeoutMs?: number;
}

function failure(code: string, severity: FusionIssue["severity"], path: string, message: string): ImportOutcome {
  return { ok: false, issues: [{ code, severity, path, message }] };
}

/** Imports one file in a worker. Always resolves: errors, timeouts and cancellation become issues. */
export function importInWorker(fileName: string, bytes: Uint8Array, options: ImportRunOptions = {}): Promise<ImportOutcome> {
  if (bytes.byteLength > MAX_FILE_BYTES) {
    return Promise.resolve(failure("FILE_TOO_LARGE", "error", fileName, "the file is larger than 25 MB"));
  }
  return new Promise<ImportOutcome>((resolve) => {
    const worker = (options.factory ?? createFusionWorker)();
    let settled = false;

    const finish = (outcome: ImportOutcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      worker.terminate();
      resolve(outcome);
    };
    const onAbort = () => finish(failure("IMPORT_CANCELLED", "info", fileName, "processing was cancelled; nothing was stored"));

    const timer = setTimeout(
      () => finish(failure("IMPORT_TIMEOUT", "error", fileName, `processing took longer than ${Math.round((options.timeoutMs ?? FILE_TIMEOUT_MS) / 1000)} seconds and was stopped`)),
      options.timeoutMs ?? FILE_TIMEOUT_MS,
    );
    worker.onmessage = (event: MessageEvent<unknown>) => {
      // Only the two shapes the worker sends count. pdf.js posts its own "ready" message when its worker code
      // loads inside this worker, and that message must not be taken for the result.
      const message = event.data as Partial<FusionResponse> | null;
      if (message?.type === "progress" && message.event) options.onProgress?.(message.event);
      else if (message?.type === "result" && message.outcome) finish(message.outcome);
    };
    // The worker reports a fixed sentence, never the browser's error text, which can quote the file.
    worker.onerror = () => finish(failure("CORRUPTED_DOCUMENT", "error", fileName, "the file could not be read; it may be damaged"));

    if (options.signal?.aborted) {
      onAbort();
      return;
    }
    options.signal?.addEventListener("abort", onAbort, { once: true });

    // Copy the bytes so the caller's array stays usable, then transfer the copy to the worker.
    const buffer = bytes.slice().buffer;
    const request: FusionRequest = { type: "import", fileName, bytes: buffer };
    worker.postMessage(request, [buffer]);
  });
}
