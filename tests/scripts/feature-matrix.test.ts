import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runMatrixCheck } from "../../scripts/check-feature-matrix";
import { checkMatrix, parseMatrix } from "../../scripts/lib/featureMatrix";
import { ROUTES, PRIMARY_NAV, MODULE_NAMES } from "../../src/lib/routes";
import { isPlaceholderRoute, requirementIdsForRoute, resolveDisplayStatus } from "../../src/lib/status";
import { STATUS_REGISTRY } from "../../src/lib/status-registry.generated";

const root = path.resolve(__dirname, "..", "..");
const markdown = readFileSync(path.join(root, "docs", "FEATURE_MATRIX.md"), "utf8");

describe("the real docs/FEATURE_MATRIX.md", () => {
  const { rows } = parseMatrix(markdown);

  it("has 38 rows with unique, valid ids and no issues", () => {
    expect(rows).toHaveLength(38);
    expect(new Set(rows.map((r) => r.requirementId)).size).toBe(38);
    expect(checkMatrix(rows)).toEqual([]);
  });

  it("covers the 22 routes", () => {
    const mapped = new Set(rows.flatMap((r) => r.route.split(",").map((x) => x.trim()).filter(Boolean)));
    expect(ROUTES).toHaveLength(22);
    for (const route of ROUTES) expect(mapped.has(route.path), route.path).toBe(true);
    for (const route of ROUTES) expect(STATUS_REGISTRY.byRequirementId[route.primaryRequirementId], route.path).toBeDefined();
  });

  it("has the 11 primary navigation entries linking to routes", () => {
    expect(PRIMARY_NAV).toHaveLength(11);
    for (const entry of PRIMARY_NAV) expect(ROUTES.some((r) => r.path === entry.path)).toBe(true);
  });

  it("has exactly one row for each of the eight modules", () => {
    for (const name of MODULE_NAMES) expect(STATUS_REGISTRY.byModule[name], name).toHaveLength(1);
  });

  it("passes the real check and the committed registry is current", () => {
    expect(runMatrixCheck()).toEqual({ exitCode: 0, issues: [] });
  });

  it("references only test files that exist for every implemented or verified row", () => {
    for (const row of STATUS_REGISTRY.rows.filter((r) => r.status === "implemented" || r.status === "verified" || r.testReference !== "")) {
      for (const part of row.testReference.split(";")) {
        const file = part.trim().replace(/\s*\(.*\)\s*$/, "");
        expect(existsSync(path.join(root, file)), `${row.requirementId}: ${file}`).toBe(true);
      }
    }
  });

  // A Later row may be raised only after its phase delivered it, with recorded test files (checked above).
  const DELIVERED_LATER_ROWS = ["SW-SCHEMA-015", "SW-FLOW-017", "SW-STUDIO-018", "SW-LAB-019", "SW-SYNC-020", "SW-INSIGHTS-021", "SW-EXAMPLE-026"];
  it("never marks a Later-phase row verified or implemented unless a delivered phase recorded test evidence", () => {
    for (const row of STATUS_REGISTRY.rows.filter((r) => r.phase !== "Foundation")) {
      if (DELIVERED_LATER_ROWS.includes(row.requirementId)) {
        expect(row.testReference, row.requirementId).not.toBe("");
        continue;
      }
      expect(["planned", "in-progress"], row.requirementId).toContain(row.status);
    }
  });

  it("derives placeholder and requirement lists from the registry", () => {
    for (const route of ROUTES) {
      const primary = STATUS_REGISTRY.byRequirementId[route.primaryRequirementId]!;
      expect(isPlaceholderRoute(route.path)).toBe(primary.status === "planned");
      expect(requirementIdsForRoute(route.path)).toContain(route.primaryRequirementId);
    }
    expect(isPlaceholderRoute("/not-a-route")).toBe(false);
    expect(resolveDisplayStatus(STATUS_REGISTRY, "Nonexistent Module")).toBe("Status unavailable");
  });
});
