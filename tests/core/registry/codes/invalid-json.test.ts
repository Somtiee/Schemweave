import { describe, expect, it } from "vitest";
import { parseWeaveSpec } from "../../../../src/core/weavespec/parse";
import { expectCoverage } from "../../../support/coverage";

expectCoverage("INVALID_JSON", "validation");

describe("INVALID_JSON", () => {
  it("rejects empty text with exactly one issue at path $", () => {
    const r = parseWeaveSpec("");
    expect(r.document).toBeNull();
    expect(r.issues).toHaveLength(1);
    expect(r.issues[0]).toMatchObject({ code: "INVALID_JSON", severity: "error", path: "$" });
    expect(r.issues[0]!.message).toMatch(/line 1, column 1/);
  });

  it("states the line and column of the first syntax error", () => {
    const r = parseWeaveSpec('{\n  "a": 1,\n  oops\n}');
    expect(r.document).toBeNull();
    expect(r.issues).toHaveLength(1);
    expect(r.issues[0]!.code).toBe("INVALID_JSON");
    expect(r.issues[0]!.message).toMatch(/line 3, column \d+/);
  });

  it("treats whitespace-only text as invalid", () => {
    expect(parseWeaveSpec("   \n").issues[0]!.code).toBe("INVALID_JSON");
  });
});
