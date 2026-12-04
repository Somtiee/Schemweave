import { describe, expect, it } from "vitest";
import { expectCoverage } from "../../../support/coverage";
import { code, value, NOW } from "../../../support/expr";

expectCoverage("UNKNOWN_FIELD", "evaluation");

describe("UNKNOWN_FIELD", () => {
  it("reports an absent field", () => {
    expect(code("missing > 1")).toBe("UNKNOWN_FIELD");
    expect(code("rec.total > 1", { now: NOW })).toBe("UNKNOWN_FIELD");
    expect(code("rec.total > 1", { now: NOW, rec: { other: 1 } })).toBe("UNKNOWN_FIELD");
  });

  it("does not treat a present null as absent", () => {
    expect(value("x == null", { now: NOW, x: null })).toBe(true);
    expect(value("rec.total == null", { now: NOW, rec: { total: null } })).toBe(true);
  });

  it("reads now only from the context and reports it when absent", () => {
    expect(value("now", { now: NOW })).toEqual(NOW);
    expect(value("year(now)", { now: { kind: "date", iso: "2031-05-05" } })).toBe(2031);
    expect(code("now == now", {})).toBe("UNKNOWN_FIELD");
  });

  it("does not resolve inherited properties", () => {
    expect(code("toString == 1")).toBe("UNKNOWN_FIELD");
    expect(code("rec.toString == 1", { now: NOW, rec: {} })).toBe("UNKNOWN_FIELD");
  });
});
