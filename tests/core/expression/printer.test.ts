import { describe, expect, it } from "vitest";
import { parseExpression } from "../../../src/core/expression/parser";
import { formatNumber, printExpression } from "../../../src/core/expression/printer";

function roundTrip(text: string): string {
  const r = parseExpression(text);
  if (!r.ok) throw new Error(r.error.message);
  return printExpression(r.ast);
}

describe("printer", () => {
  it("prints canonical text: one space around binary operators and after not", () => {
    expect(roundTrip("a+b*c")).toBe("a + b * c");
    expect(roundTrip("not   a and b")).toBe("not a and b");
    expect(roundTrip("  ( a + b ) * c ")).toBe("(a + b) * c");
  });

  it("adds parentheses only where precedence requires them", () => {
    expect(roundTrip("(a * b) + c")).toBe("a * b + c");
    expect(roundTrip("a - (b - c)")).toBe("a - (b - c)");
    expect(roundTrip("(a - b) - c")).toBe("a - b - c");
    expect(roundTrip("(a == b) == c")).toBe("(a == b) == c");
    expect(roundTrip("a == (b == c)")).toBe("a == (b == c)");
    expect(roundTrip("(not a) == b")).toBe("(not a) == b");
    expect(roundTrip("not (a and b)")).toBe("not (a and b)");
  });

  it("escapes quotes, backslashes and control characters, and re-parses them", () => {
    const text = 'lower("say \\"hi\\" \\\\ \\n \\t \\u0001")';
    const printed = roundTrip(text);
    expect(printed).toBe(text);
    const again = parseExpression(printed);
    expect(again.ok).toBe(true);
  });

  it("prints numbers in plain decimal notation", () => {
    expect(formatNumber(1e21)).toBe("1000000000000000000000");
    expect(formatNumber(1e-7)).toBe("0.0000001");
    expect(formatNumber(1.5e-7)).toBe("0.00000015");
    expect(formatNumber(123.456)).toBe("123.456");
    expect(roundTrip("0.0000001")).toBe("0.0000001");
  });

  it("prints equal ASTs to identical text", () => {
    expect(roundTrip("a+b")).toBe(roundTrip("a + b"));
  });
});
