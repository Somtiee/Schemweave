import { describe, expect, it } from "vitest";
import { parseExpression } from "../../../../src/core/expression/parser";
import { expectCoverage } from "../../../support/coverage";

expectCoverage("SYNTAX_ERROR", "syntax");

function err(text: string) {
  const r = parseExpression(text);
  expect(r.ok, `expected a syntax error for ${JSON.stringify(text)}`).toBe(false);
  if (r.ok) throw new Error("unreachable");
  return r.error;
}

describe("SYNTAX_ERROR positions (Req 5.4)", () => {
  it("rejects an unknown function name at the name token", () => {
    expect(err("1 + frobnicate(2)")).toMatchObject({ code: "SYNTAX_ERROR", line: 1, column: 5 });
  });

  it("rejects an assignment", () => {
    expect(err("a = 1")).toMatchObject({ code: "SYNTAX_ERROR", line: 1, column: 3 });
  });

  it("rejects statement separators", () => {
    expect(err("a; b")).toMatchObject({ code: "SYNTAX_ERROR", line: 1, column: 2 });
    expect(err("a, b")).toMatchObject({ code: "SYNTAX_ERROR", line: 1, column: 2 });
  });

  it("rejects property chains longer than two identifiers at the second dot", () => {
    expect(err("a.b.c")).toMatchObject({ code: "SYNTAX_ERROR", line: 1, column: 4 });
  });

  it.each(["globalThis", "window", "this", "document", "process"])("rejects the global %s", (name) => {
    expect(err(`${name} == 1`)).toMatchObject({ code: "SYNTAX_ERROR", line: 1, column: 1 });
  });

  it.each(["__proto__", "constructor", "prototype"])("rejects the name %s everywhere an identifier is expected", (name) => {
    expect(err(name)).toMatchObject({ code: "SYNTAX_ERROR", line: 1, column: 1 });
    expect(err(`a.${name}`)).toMatchObject({ code: "SYNTAX_ERROR", line: 1, column: 3 });
    expect(err(`${name}.a`)).toMatchObject({ code: "SYNTAX_ERROR", line: 1, column: 1 });
    expect(err(`${name}(1)`)).toMatchObject({ code: "SYNTAX_ERROR", line: 1, column: 1 });
  });

  it("rejects an unterminated string at its opening quote", () => {
    expect(err('a == "oops')).toMatchObject({ code: "SYNTAX_ERROR", line: 1, column: 6 });
  });

  it("rejects invalid date literals", () => {
    expect(err("@2026-02-30")).toMatchObject({ code: "SYNTAX_ERROR", line: 1, column: 1 });
    expect(err("@2026-13-01")).toMatchObject({ code: "SYNTAX_ERROR" });
    expect(err("@2026-1-1")).toMatchObject({ code: "SYNTAX_ERROR" });
    expect(parseExpression("@2024-02-29").ok).toBe(true);
    expect(err("@2023-02-29")).toMatchObject({ code: "SYNTAX_ERROR" });
  });

  it("rejects unconsumed trailing tokens", () => {
    expect(err("1 2")).toMatchObject({ code: "SYNTAX_ERROR", line: 1, column: 3 });
    expect(err("(1))")).toMatchObject({ code: "SYNTAX_ERROR", line: 1, column: 4 });
  });

  it("reports line and column across lines", () => {
    expect(err("a ==\n  b ==\n  ;")).toMatchObject({ code: "SYNTAX_ERROR", line: 3, column: 3 });
  });

  it("rejects empty and whitespace-only input at 1:1", () => {
    expect(err("")).toMatchObject({ code: "SYNTAX_ERROR", line: 1, column: 1 });
    expect(err("  \n\t ")).toMatchObject({ code: "SYNTAX_ERROR", line: 1, column: 1 });
  });

  it("rejects chained comparisons", () => {
    expect(err("1 < 2 < 3")).toMatchObject({ code: "SYNTAX_ERROR" });
    expect(err("a == b == c")).toMatchObject({ code: "SYNTAX_ERROR" });
  });

  it("returns no AST together with an error", () => {
    const r = parseExpression("1 +");
    expect(r.ok).toBe(false);
    expect("ast" in r).toBe(false);
  });
});

describe("precedence and associativity (Req 5.10)", () => {
  const shape = (text: string) => {
    const r = parseExpression(text);
    if (!r.ok) throw new Error(r.error.message);
    const show = (n: import("../../../../src/core/expression/ast").Expr): string => {
      switch (n.kind) {
        case "binary":
          return `(${show(n.left)} ${n.op} ${show(n.right)})`;
        case "unary":
          return `(${n.op} ${show(n.operand)})`;
        case "number":
          return String(n.value);
        case "field":
          return n.name;
        case "boolean":
          return String(n.value);
        default:
          return n.kind;
      }
    };
    return show(r.ast);
  };

  it("applies the documented precedence from highest to lowest", () => {
    expect(shape("-a * b")).toBe("((- a) * b)");
    expect(shape("a + b * c")).toBe("(a + (b * c))");
    expect(shape("a < b + c")).toBe("(a < (b + c))");
    expect(shape("a == b < c")).toBe("(a == (b < c))");
    expect(shape("not a == b")).toBe("(not (a == b))");
    expect(shape("a or b and not c")).toBe("(a or (b and (not c)))");
  });

  it("treats equal-precedence binary operators as left-associative", () => {
    expect(shape("a - b - c")).toBe("((a - b) - c)");
    expect(shape("a / b * c")).toBe("((a / b) * c)");
    expect(shape("a and b and c")).toBe("((a and b) and c)");
    expect(shape("a or b or c")).toBe("((a or b) or c)");
  });

  it("honors parentheses", () => {
    expect(shape("(a + b) * c")).toBe("((a + b) * c)");
  });
});
