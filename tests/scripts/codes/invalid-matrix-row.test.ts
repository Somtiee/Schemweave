import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runMatrixCheck } from "../../../scripts/check-feature-matrix";
import { buildRegistry, checkMatrix, parseMatrix, renderRegistryModule } from "../../../scripts/lib/featureMatrix";
import { expectCoverage } from "../../support/coverage";
import { render, row } from "../matrix";

expectCoverage("INVALID_MATRIX_ROW", "validation");

describe("INVALID_MATRIX_ROW", () => {
  it.each([
    ["bad id", { requirementId: "SPEC-1" }],
    ["lowercase area", { requirementId: "SW-spec-001" }],
    ["number 000", { requirementId: "SW-SPEC-000" }],
    ["bad priority", { priority: "urgent" }],
    ["bad status", { status: "done" }],
    ["empty module", { module: "" }],
    ["long module", { module: "m".repeat(81) }],
    ["bad phase", { phase: "Soon" }],
    ["missing column", { cellCount: 6 }],
  ])("flags %s", (_label, overrides) => {
    const issues = checkMatrix([row(overrides)]);
    expect(issues.map((i) => i.code)).toContain("INVALID_MATRIX_ROW");
  });

  it("accepts boundary values", () => {
    expect(checkMatrix([row({ requirementId: "SW-AB-999", module: "m".repeat(80) }), row({ requirementId: "SW-ABCDEFGHIJ-001" })])).toEqual([]);
  });

  it("reports a stale generated Status_Registry and exits 1", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "sw-matrix-"));
    try {
      const matrix = path.join(dir, "matrix.md");
      const registry = path.join(dir, "registry.ts");
      writeFileSync(matrix, render([{}]));
      writeFileSync(registry, renderRegistryModule(buildRegistry(parseMatrix(render([{}])).rows)));
      expect(runMatrixCheck({ matrixPath: matrix, registryPath: registry })).toEqual({ exitCode: 0, issues: [] });
      writeFileSync(matrix, render([{ status: "in-progress" }]));
      const stale = runMatrixCheck({ matrixPath: matrix, registryPath: registry });
      expect(stale.exitCode).toBe(1);
      expect(stale.issues).toEqual([expect.objectContaining({ code: "INVALID_MATRIX_ROW", message: "generated Status_Registry is out of date" })]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
