// Registers the pdf.js worker handler in this worker. pdf.js then runs here directly (its fake-worker path),
// so no nested worker or extra script URL is needed, and the worker script stays a single same-origin file.
import "pdfjs-dist/legacy/build/pdf.worker.mjs";
import { importFile } from "@/core/fusion/engine";
import type { FusionRequest, FusionResponse } from "./protocol";

// Typed locally: the project's DOM lib already declares `self`, and the webworker lib would conflict with it.
interface WorkerScope {
  postMessage(message: FusionResponse): void;
  onmessage: ((event: MessageEvent<FusionRequest>) => void) | null;
}
const scope = self as unknown as WorkerScope;

function post(message: FusionResponse): void {
  scope.postMessage(message);
}

scope.onmessage = async (event: MessageEvent<FusionRequest>) => {
  const request = event.data;
  if (request.type !== "import") return;
  try {
    const outcome = await importFile(request.fileName, new Uint8Array(request.bytes), {
      onProgress: (e) => post({ type: "progress", event: e }),
    });
    post({ type: "result", outcome });
  } catch {
    // The engine never throws. This is a last line of defence, and it reports a fixed sentence, never the error text.
    post({
      type: "result",
      outcome: {
        ok: false,
        issues: [{ code: "CORRUPTED_DOCUMENT", severity: "error", path: request.fileName, message: "the file could not be read; it may be damaged" }],
      },
    });
  }
};
