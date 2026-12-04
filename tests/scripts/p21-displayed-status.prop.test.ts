import { describe, expect, it } from "vitest";
import { fc } from "../support/fc-config";
import { buildRegistry, type RawRow } from "../../scripts/lib/featureMatrix";
import { resolveDisplayStatus } from "../../src/lib/status";
import { statusRank } from "../../src/lib/status-types";

const MODULES = ["WeaveFusion", "WeaveSchema", "WeaveFlow", "WeaveStudio", "Other"];

const rows = fc.uniqueArray(fc.integer({ min: 1, max: 99 }), { maxLength: 8 }).chain((nums) =>
  fc
    .tuple(...nums.map(() => fc.record({ status: fc.constantFrom("planned", "in-progress", "implemented", "verified"), module: fc.constantFrom(...MODULES) })))
    .map((items) =>
      items.map(
        (it, i): RawRow => ({
          requirementId: `SW-TEST-${String(nums[i]).padStart(3, "0")}`,
          module: `${it.module}${i}`,
          priority: "must",
          status: it.status,
          route: "",
          testReference: it.status === "planned" ? "" : "t",
          phase: "Foundation",
          line: 0,
          cellCount: 7,
        }),
      ),
    ),
);

// Feature: schemweave-platform, Property 21: Displayed status never outpaces the Feature_Matrix, and absence means "Status unavailable"
describe("Property 21: displayed status never outpaces the matrix", () => {
  it("shows the matching row's status and 'Status unavailable' only when no row matches", () => {
    fc.assert(
      fc.property(rows, fc.constantFrom(...MODULES), fc.nat(9), (list, name, index) => {
        const registry = buildRegistry(list);
        for (const row of registry.rows) {
          const shown = resolveDisplayStatus(registry, row.module);
          expect(shown).not.toBe("Status unavailable");
          if (shown !== "Status unavailable") expect(statusRank(shown)).toBeLessThanOrEqual(statusRank(row.status));
          expect(shown).toBe(row.status);
        }
        const query = `${name}${index + 100}`;
        expect(resolveDisplayStatus(registry, query)).toBe("Status unavailable");
        expect(resolveDisplayStatus(buildRegistry([]), row0(list))).toBe("Status unavailable");
      }),
    );
  });
});

function row0(list: RawRow[]): string {
  return list[0]?.module ?? "anything";
}
