import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkKiroUsage } from "../../../scripts/lib/kiroUsage";
import { expectCoverage } from "../../support/coverage";

expectCoverage("KIRO_USAGE_UNVERIFIED_ENTRY", "validation");

function repo(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "sw-kiro-"));
  mkdirSync(path.join(dir, ".kiro", "steering"), { recursive: true });
  writeFileSync(path.join(dir, ".kiro", "steering", "a.md"), "x");
  writeFileSync(path.join(dir, "b.md"), "y");
  return dir;
}

describe("KIRO_USAGE_UNVERIFIED_ENTRY", () => {
  it("accepts entries with a valid date and existing paths", () => {
    const dir = repo();
    try {
      const md = "# Usage\n\nIntro text.\n\n- **Steering** | 2026-11-30 | .kiro/steering/a.md, b.md\n";
      expect(checkKiroUsage(md, dir)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reports the line number for a missing path, a bad date and a missing artifact field", () => {
    const dir = repo();
    try {
      const md = [
        "- **Specs** | 2026-11-30 | nope/missing.md",
        "- **Hooks** | 2026-02-30 | b.md",
        "- **Steering** | 2026-11-30",
        "- **Escape** | 2026-11-30 | ../outside.md",
      ].join("\n");
      const issues = checkKiroUsage(md, dir);
      expect(issues.map((i) => [i.code, i.path])).toEqual([
        ["KIRO_USAGE_UNVERIFIED_ENTRY", "docs/KIRO_USAGE.md:1"],
        ["KIRO_USAGE_UNVERIFIED_ENTRY", "docs/KIRO_USAGE.md:2"],
        ["KIRO_USAGE_UNVERIFIED_ENTRY", "docs/KIRO_USAGE.md:3"],
        ["KIRO_USAGE_UNVERIFIED_ENTRY", "docs/KIRO_USAGE.md:4"],
      ]);
      expect(issues.every((i) => i.severity === "error")).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("is read-only: checking never modifies the text it is given", () => {
    const dir = repo();
    try {
      const file = path.join(dir, "KIRO_USAGE.md");
      const md = "- **X** | 2026-13-01 | b.md\n";
      writeFileSync(file, md);
      checkKiroUsage(readFileSync(file, "utf8"), dir);
      expect(readFileSync(file, "utf8")).toBe(md);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
