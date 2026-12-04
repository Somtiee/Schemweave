import { describe, expect, it } from "vitest";
import { parseWeaveSpec } from "../../../../src/core/weavespec/parse";
import { migrate } from "../../../../src/core/weavespec/migrate";
import { expectCoverage } from "../../../support/coverage";

expectCoverage("INVALID_SPEC_VERSION", "validation");

describe("INVALID_SPEC_VERSION", () => {
  it.each(["1.0", "01.0.0", "1.0.0-beta", "abc", ""])("rejects specVersion %j in the load pipeline", (v) => {
    const r = parseWeaveSpec(JSON.stringify({ specVersion: v }));
    expect(r.document).toBeNull();
    expect(r.issues).toEqual([expect.objectContaining({ code: "INVALID_SPEC_VERSION", severity: "error", path: "specVersion" })]);
  });

  it("rejects a non-string specVersion", () => {
    expect(parseWeaveSpec('{"specVersion": 1}').issues[0]!.code).toBe("INVALID_SPEC_VERSION");
  });

  it("makes the migrator apply no step and return no document when specVersion is missing or malformed", () => {
    for (const input of [{}, { specVersion: "1" }, null, "x"]) {
      const r = migrate(input, { now: "2026-01-01T00:00:00.000Z" });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.issues[0]).toMatchObject({ code: "INVALID_SPEC_VERSION", path: "specVersion" });
    }
  });
});
