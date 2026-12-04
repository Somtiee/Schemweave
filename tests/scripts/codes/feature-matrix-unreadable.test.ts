import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runMatrixCheck } from "../../../scripts/check-feature-matrix";
import { expectCoverage } from "../../support/coverage";

expectCoverage("FEATURE_MATRIX_UNREADABLE", "validation");

describe("FEATURE_MATRIX_UNREADABLE", () => {
  it("exits 1 with the issue first when the matrix file is missing", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "sw-matrix-"));
    try {
      const outcome = runMatrixCheck({ matrixPath: path.join(dir, "missing.md"), registryPath: path.join(dir, "registry.ts") });
      expect(outcome.exitCode).toBe(1);
      expect(outcome.issues).toHaveLength(1);
      expect(outcome.issues[0]).toMatchObject({ code: "FEATURE_MATRIX_UNREADABLE", severity: "error" });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("never modifies the matrix file it checks", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "sw-matrix-"));
    try {
      const file = path.join(dir, "matrix.md");
      writeFileSync(file, "not a matrix\n");
      const before = readFileSync(file, "utf8");
      const outcome = runMatrixCheck({ matrixPath: file, registryPath: path.join(dir, "registry.ts") });
      expect(outcome.exitCode).toBe(1);
      expect(readFileSync(file, "utf8")).toBe(before);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
