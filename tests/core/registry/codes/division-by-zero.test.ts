import { describe, expect, it } from "vitest";
import { expectCoverage } from "../../../support/coverage";
import { code, value } from "../../../support/expr";

expectCoverage("DIVISION_BY_ZERO", "evaluation");

describe("DIVISION_BY_ZERO", () => {
  it("rejects a zero divisor for / and %", () => {
    expect(code("1 / 0")).toBe("DIVISION_BY_ZERO");
    expect(code("1 % 0")).toBe("DIVISION_BY_ZERO");
    expect(code("5 / (3 - 3)")).toBe("DIVISION_BY_ZERO");
    expect(code("0 / 0")).toBe("DIVISION_BY_ZERO");
  });

  it("divides normally otherwise", () => {
    expect(value("7 / 2")).toBe(3.5);
    expect(value("7 % 4")).toBe(3);
    expect(value("0 / 5")).toBe(0);
  });
});
