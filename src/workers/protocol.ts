import type { ImportOutcome, ProgressEvent } from "@/core/fusion/types";

/**
 * Messages between the page and the WeaveFusion worker. One worker handles one file. Every message is plain
 * data, so it can be copied with structured clone. The file bytes travel as a transferred ArrayBuffer.
 */

export interface FusionRequest {
  type: "import";
  fileName: string;
  bytes: ArrayBuffer;
}

export type FusionResponse =
  | { type: "progress"; event: ProgressEvent }
  | { type: "result"; outcome: ImportOutcome };
