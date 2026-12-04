import { describe, expect, it } from "vitest";
import { fc } from "../support/fc-config";
import { checkMatrix, type RawRow } from "../../scripts/lib/featureMatrix";

const goodId = fc.tuple(fc.stringMatching(/^[A-Z]{2,10}$/), fc.integer({ min: 1, max: 999 })).map(([a, n]) => `SW-${a}-${String(n).padStart(3, "0")}`);
const badId = fc.constantFrom("SW-X-001", "sw-spec-001", "SW-SPEC-0", "SW-SPEC-0001", "SPEC-001", "", "SW-SPEC-000", "SW-ABCDEFGHIJK-001");
const anyId = fc.oneof({ weight: 4, arbitrary: goodId.map((id) => id) }, { weight: 1, arbitrary: badId });
const priority = fc.oneof({ weight: 4, arbitrary: fc.constantFrom("must", "should", "could") }, { weight: 1, arbitrary: fc.constantFrom("urgent", "", "MUST") });
const status = fc.oneof({ weight: 4, arbitrary: fc.constantFrom("planned", "in-progress", "implemented", "verified") }, { weight: 1, arbitrary: fc.constantFrom("done", "", "Verified") });
const ref = fc.constantFrom("", "tests/core/a.test.ts");

const rawRow = fc
  .record({ requirementId: anyId, priority, status, testReference: ref, module: fc.constantFrom("A", "WeaveX"), phase: fc.constantFrom("Foundation", "Later", "Mixed") })
  .map((r): RawRow => ({ ...r, route: "", line: 0, cellCount: 7 }));

const ID = /^SW-[A-Z]{2,10}-(00[1-9]|0[1-9][0-9]|[1-9][0-9]{2})$/;

// Feature: schemweave-platform, Property 34: The Feature_Matrix checker flags exactly the malformed rows
describe("Property 34: the matrix checker flags exactly the malformed rows", () => {
  it("reports each code if and only if its condition holds", () => {
    fc.assert(
      fc.property(fc.array(rawRow, { maxLength: 12 }), (rows) => {
        const codes = new Set(checkMatrix(rows).map((i) => i.code));
        const ids = rows.map((r) => r.requirementId);
        const expectDup = new Set(ids).size !== ids.length;
        const expectMissing = rows.some((r) => (r.status === "verified" || r.status === "implemented") && r.testReference === "");
        const expectInvalid = rows.some(
          (r) => !ID.test(r.requirementId) || !["must", "should", "could"].includes(r.priority) || !["planned", "in-progress", "implemented", "verified"].includes(r.status),
        );
        expect(codes.has("DUPLICATE_REQUIREMENT_ID")).toBe(expectDup);
        expect(codes.has("MISSING_TEST_REFERENCE")).toBe(expectMissing);
        expect(codes.has("INVALID_MATRIX_ROW")).toBe(expectInvalid);
      }),
    );
  });
});
