import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runFixtureCheck } from "../../../scripts/check-fixtures";
import { expectCoverage } from "../../support/coverage";

expectCoverage("FIXTURE_UNREADABLE", "validation");

describe("FIXTURE_UNREADABLE", () => {
  it("reports the path of a file that cannot be read as text and exits 1", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "sw-fixtures-"));
    try {
      writeFileSync(path.join(dir, "synthetic-allowlist.json"), "[]");
      writeFileSync(path.join(dir, "binary.dat"), Buffer.from([0x00, 0xff, 0xfe, 0x00]));
      writeFileSync(path.join(dir, "fine.json"), "{}");
      const outcome = runFixtureCheck(dir);
      expect(outcome.exitCode).toBe(1);
      expect(outcome.issues).toEqual([expect.objectContaining({ code: "FIXTURE_UNREADABLE", severity: "error", path: path.join(dir, "binary.dat") })]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reports a missing fixtures directory", () => {
    const outcome = runFixtureCheck(path.join(tmpdir(), "sw-does-not-exist-fixtures"));
    expect(outcome.exitCode).toBe(1);
    expect(outcome.issues.some((i) => i.code === "FIXTURE_UNREADABLE")).toBe(true);
  });
});
