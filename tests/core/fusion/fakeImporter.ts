import type { ImportResult, Importer } from "../../../src/core/fusion/importer";

export const FAILING_INPUT_NAME = "broken.csv";

/** Test-only importer: returns a fixed deterministic result, and an error issue for the designated failing input. */
export const fakeImporter: Importer = {
  fileType: "csv",
  parse(bytes: Uint8Array, fileName: string): ImportResult {
    if (fileName === FAILING_INPUT_NAME) {
      return {
        fileType: "csv",
        items: [],
        issues: [{ code: "FILE_UNPARSABLE", severity: "error", path: "$", message: "the file could not be parsed" }],
      };
    }
    return {
      fileType: "csv",
      items: [{ kind: "text", location: "row 1", text: `size:${bytes.byteLength}` }],
      issues: [],
    };
  },
};
