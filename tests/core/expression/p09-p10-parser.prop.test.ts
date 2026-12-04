import { describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { arbitraryExpr } from "../../support/arbitraries/expr";
import { parseExpression } from "../../../src/core/expression/parser";
import { printExpression } from "../../../src/core/expression/printer";
import { astDepth } from "../../../src/core/expression/ast";

const tokenSoup = fc
  .array(fc.constantFrom("a", "b1", "1", "2.5", '"s"', "(", ")", "[", "]", ",", ".", "+", "-", "*", "/", "%", "==", "!=", "<=", ">", "and", "or", "not", "in", "true", "null", "@2026-01-01", " ", "\n", "abs", "="), { maxLength: 25 })
  .map((parts) => parts.join(" "));

// Feature: schemweave-platform, Property 9: The expression parser returns exactly one of an AST or a syntax error
describe("Property 9: parser returns exactly one of an AST or an error", () => {
  it("never returns both and never returns neither", () => {
    fc.assert(
      fc.property(fc.oneof(fc.string({ maxLength: 60 }), tokenSoup, fc.string({ unit: "binary", maxLength: 30 })), (text) => {
        const r = parseExpression(text);
        if (r.ok) {
          expect("ast" in r).toBe(true);
          expect("error" in r).toBe(false);
          expect(astDepth(r.ast)).toBeLessThanOrEqual(32);
        } else {
          expect("error" in r).toBe(true);
          expect("ast" in r).toBe(false);
          expect(r.error.line).toBeGreaterThanOrEqual(1);
          expect(r.error.column).toBeGreaterThanOrEqual(1);
          expect(["SYNTAX_ERROR", "LIMIT_EXCEEDED"]).toContain(r.error.code);
        }
      }),
    );
  });
});

// Feature: schemweave-platform, Property 10: Expression print/parse round-trip
describe("Property 10: print/parse round-trip", () => {
  it("parses printed text back to an equal AST (depth up to 8)", () => {
    fc.assert(
      fc.property(arbitraryExpr(8), (ast) => {
        const text = printExpression(ast);
        const parsed = parseExpression(text);
        expect(parsed.ok, text).toBe(true);
        if (parsed.ok) expect(parsed.ast).toEqual(ast);
        expect(printExpression((parsed as { ast: typeof ast }).ast)).toBe(text);
      }),
    );
  });

  it("round-trips deeper ASTs as well (depth up to 20)", () => {
    fc.assert(
      fc.property(arbitraryExpr(20), (ast) => {
        const parsed = parseExpression(printExpression(ast));
        expect(parsed.ok).toBe(true);
        if (parsed.ok) expect(parsed.ast).toEqual(ast);
      }),
      { numRuns: 100 },
    );
  });
});
