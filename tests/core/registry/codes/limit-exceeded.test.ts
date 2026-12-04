import { describe, expect, it } from "vitest";
import { parseExpression } from "../../../../src/core/expression/parser";
import { expectCoverage } from "../../../support/coverage";

expectCoverage("LIMIT_EXCEEDED", "syntax");

/** `-` repeated n times applied to a literal gives an AST of depth n + 1. */
const depthN = (n: number) => `${"-".repeat(n - 1)}1`;

describe("LIMIT_EXCEEDED", () => {
  it("accepts 2,000 characters and rejects 2,001, naming the length limit", () => {
    const ok = `"${"a".repeat(990)}"` + " == " + `"${"b".repeat(990)}"`;
    expect(ok.length).toBeLessThanOrEqual(2000);
    expect(parseExpression(ok).ok).toBe(true);
    const exact = `1${" ".repeat(1998)}2`;
    expect(exact.length).toBe(2000);
    // 2000 chars is within the length limit (this one fails for a syntax reason, not a limit)
    const at = parseExpression(exact);
    expect(at.ok === false && at.error.code === "SYNTAX_ERROR").toBe(true);
    const over = parseExpression(`${"1 + ".repeat(500)}1`);
    expect(over.ok).toBe(false);
    if (!over.ok) {
      expect(over.error.code).toBe("LIMIT_EXCEEDED");
      expect(over.error.limit).toBe("length");
      expect(over.error.message).toMatch(/length/);
    }
    const tooLong = parseExpression("1".repeat(2001));
    expect(tooLong.ok === false && tooLong.error.code === "LIMIT_EXCEEDED" && tooLong.error.limit === "length").toBe(true);
  });

  it("accepts a 1,000-character string literal and rejects 1,001", () => {
    expect(parseExpression(`"${"x".repeat(1000)}"`).ok).toBe(true);
    const r = parseExpression(`"${"x".repeat(1001)}"`);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("LIMIT_EXCEEDED");
      expect(r.error.limit).toBe("stringLength");
    }
  });

  it("accepts AST depth 32 and rejects 33, naming the depth limit", () => {
    expect(parseExpression(depthN(32)).ok).toBe(true);
    const r = parseExpression(depthN(33));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("LIMIT_EXCEEDED");
      expect(r.error.limit).toBe("depth");
      expect(r.error.message).toMatch(/depth/);
    }
  });

  it("reports a syntax error in preference to a depth error", () => {
    const r = parseExpression(`${depthN(40)} +`);
    expect(r.ok === false && r.error.code === "SYNTAX_ERROR").toBe(true);
  });

  it("bounds parser recursion for deeply parenthesized input without throwing", () => {
    const text = `${"(".repeat(900)}1${")".repeat(900)}`;
    const r = parseExpression(text);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("LIMIT_EXCEEDED");
  });
});
