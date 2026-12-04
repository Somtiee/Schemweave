import { describe, expect, it } from "vitest";
import { expectCoverage } from "../../../support/coverage";
import { code, value, NOW } from "../../../support/expr";

expectCoverage("TYPE_MISMATCH", "evaluation");

describe("TYPE_MISMATCH", () => {
  it("never coerces arithmetic operands", () => {
    for (const t of ['1 + "2"', 'true * 3', 'null - 1', '"a" + "b"', '@2026-01-01 + 1', "-true", '"x" % 2']) {
      expect(code(t), t).toBe("TYPE_MISMATCH");
    }
  });

  it("requires boolean operands for and, or, not", () => {
    for (const t of ["1 and true", "true or 0", "not 1", 'not "x"', "null and false"]) expect(code(t), t).toBe("TYPE_MISMATCH");
  });

  it("requires like-typed number, string or date operands for ordering", () => {
    for (const t of ['1 < "2"', "true < false", "null >= null", "@2026-01-01 < 3", "[1] < [2]"]) expect(code(t), t).toBe("TYPE_MISMATCH");
    expect(value("1 < 2")).toBe(true);
    expect(value('"a" < "b"')).toBe(true);
    expect(value("@2026-01-01 < @2026-01-02")).toBe(true);
  });

  it("allows equality across any types without coercion", () => {
    expect(value('1 == "1"')).toBe(false);
    expect(value("null == null")).toBe(true);
    expect(value("@2026-01-01 == @2026-01-01")).toBe(true);
    expect(value("1 != true")).toBe(true);
  });

  it("requires a list on the right of in", () => {
    expect(code("1 in 2")).toBe("TYPE_MISMATCH");
    expect(value("2 in [1, 2, 3]")).toBe(true);
    expect(value('"z" in ["a", "b"]')).toBe(false);
  });

  it("rejects a list used as a value and rejects a record as a value", () => {
    expect(code("[1, 2]")).toBe("TYPE_MISMATCH");
    expect(code("event", { now: NOW, event: { name: "x" } })).toBe("TYPE_MISMATCH");
  });

  it("checks built-in arity and argument types", () => {
    expect(code("abs()")).toBe("TYPE_MISMATCH");
    expect(code("abs(1, 2)")).toBe("TYPE_MISMATCH");
    expect(code('abs("x")')).toBe("TYPE_MISMATCH");
    expect(code("len(1)")).toBe("TYPE_MISMATCH");
    expect(code('coalesce(1, "a")')).toBe("TYPE_MISMATCH");
    expect(code("addDays(@2026-01-01, 1.5)")).toBe("TYPE_MISMATCH");
    expect(code("year(5)")).toBe("TYPE_MISMATCH");
  });

  it("reports the first failing node in left-to-right depth-first order", () => {
    // Both operands fail; the left one (an unknown field) must win over the right one (a type mismatch).
    expect(code("missing + (1 + true)")).toBe("UNKNOWN_FIELD");
    expect(code("(1 + true) + missing")).toBe("TYPE_MISMATCH");
    expect(code("(1 / 0) + (1 + true)")).toBe("DIVISION_BY_ZERO");
  });

  it("evaluates every built-in on its happy path", () => {
    expect(value("abs(-3)")).toBe(3);
    expect(value("round(2.5)")).toBe(3);
    expect(value("round(-2.5)")).toBe(-3);
    expect(value("round(0.4)")).toBe(0);
    expect(value("floor(2.9)")).toBe(2);
    expect(value("ceil(2.1)")).toBe(3);
    expect(value("min(3, 4)")).toBe(3);
    expect(value("max(3, 4)")).toBe(4);
    expect(value('len("héllo")')).toBe(5);
    expect(value('lower("AbC")')).toBe("abc");
    expect(value('upper("AbC")')).toBe("ABC");
    expect(value('trim("  x ")')).toBe("x");
    expect(value('contains("hello", "ell")')).toBe(true);
    expect(value('startsWith("hello", "he")')).toBe(true);
    expect(value('endsWith("hello", "lo")')).toBe(true);
    expect(value('isEmpty("")')).toBe(true);
    expect(value("coalesce(null, 5)")).toBe(5);
    expect(value("coalesce(4, 5)")).toBe(4);
    expect(value("daysBetween(@2026-01-01, @2026-03-01)")).toBe(59);
    expect(value("daysBetween(@2026-03-01, @2026-01-01)")).toBe(-59);
    expect(value("addDays(@2026-02-27, 3)")).toEqual({ kind: "date", iso: "2026-03-02" });
    expect(value("addDays(@2024-02-28, 1)")).toEqual({ kind: "date", iso: "2024-02-29" });
    expect(value("addDays(@2026-01-01, -1)")).toEqual({ kind: "date", iso: "2025-12-31" });
    expect(value("year(@2026-07-09)")).toBe(2026);
    expect(value("month(@2026-07-09)")).toBe(7);
    expect(value("day(@2026-07-09)")).toBe(9);
  });
});
