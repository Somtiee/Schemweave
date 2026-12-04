import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CODE_REGISTRY } from "../../../src/core/registry/codes";

const testsDir = path.resolve(__dirname, "..", "..");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(full)) out.push(full);
  }
  return out;
}

/** Static scan: Vitest isolates modules per file, so a runtime coverage set cannot be shared. */
function coveredPairs(): Set<string> {
  const covered = new Set<string>();
  for (const file of walk(testsDir)) {
    if (file.endsWith("coverage.test.ts") || file.endsWith(`support${path.sep}coverage.ts`)) continue;
    for (const m of readFileSync(file, "utf8").matchAll(/expectCoverage\(\s*["']([A-Z_]+)["']\s*,\s*["']([A-Za-z]+)["']\s*\)/g)) {
      covered.add(`${m[1]}|${m[2]}`);
    }
  }
  return covered;
}

describe("Code_Registry coverage", () => {
  it("references every Foundation code at least once through expectCoverage", () => {
    const covered = coveredPairs();
    const uncovered = CODE_REGISTRY.filter((e) => e.phase === "Foundation" && !covered.has(`${e.code}|${e.kind}`)).map((e) => `${e.code} (${e.kind})`);
    expect(uncovered).toEqual([]);
  });

  it("covers the audit code SPEC_MIGRATED and the workflowRejection UNKNOWN_ACTION", () => {
    const covered = coveredPairs();
    expect(covered.has("SPEC_MIGRATED|audit")).toBe(true);
    expect(covered.has("UNKNOWN_ACTION|workflowRejection")).toBe(true);
    expect(covered.has("UNKNOWN_ACTION|validation")).toBe(true);
  });

  it("only references registered (code, kind) pairs", () => {
    const known = new Set(CODE_REGISTRY.map((e) => `${e.code}|${e.kind}`));
    for (const pair of coveredPairs()) expect(known.has(pair), pair).toBe(true);
  });
});
