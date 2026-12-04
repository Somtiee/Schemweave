import { describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { arbitraryBoolExpr, arbitraryExpr, arbitraryNumericContext } from "../../support/arbitraries/expr";
import { evaluate, type DataContext } from "../../../src/core/expression/evaluator";
import type { Expr } from "../../../src/core/expression/ast";

const generalContext = fc.record({
  now: fc.constant({ kind: "date" as const, iso: "2026-01-15" }),
  a: fc.integer({ min: -5, max: 50 }),
  b: fc.integer({ min: -5, max: 50 }),
  amount: fc.oneof(fc.integer({ min: 0, max: 500 }), fc.constant(null)),
  status: fc.constantFrom("open", "closed", ""),
  x1: fc.boolean(),
  event: fc.record({ amount: fc.integer({ min: 0, max: 99 }), name: fc.constantFrom("submit", "approve") }),
  rec: fc.record({ total: fc.integer({ min: 0, max: 99 }) }),
  state: fc.constantFrom("draft", "submitted"),
});

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const v of Object.values(value as object)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

// Feature: schemweave-platform, Property 11: Expression evaluation is deterministic
describe("Property 11: evaluation is deterministic", () => {
  it("returns equal results, including error codes, for equal inputs", () => {
    fc.assert(
      fc.property(arbitraryExpr(6), generalContext, (ast, ctx) => {
        expect(evaluate(ast, ctx as DataContext)).toEqual(evaluate(structuredClone(ast), structuredClone(ctx) as DataContext));
      }),
    );
  });
});

// Feature: schemweave-platform, Property 12: Double negation is metamorphic
describe("Property 12: double negation is metamorphic", () => {
  it("evaluates not (not e) like e", () => {
    fc.assert(
      fc.property(arbitraryBoolExpr(), arbitraryNumericContext(), (e, ctx) => {
        const plain = evaluate(e, ctx);
        const doubled = evaluate({ kind: "unary", op: "not", operand: { kind: "unary", op: "not", operand: e } }, ctx);
        const limit = (r: typeof plain) => !r.ok && r.code === "STEP_LIMIT_EXCEEDED";
        fc.pre(!limit(plain) && !limit(doubled));
        if (plain.ok) {
          expect(doubled.ok).toBe(true);
          if (doubled.ok) expect(doubled.value).toBe(plain.value);
        } else {
          expect(doubled.ok).toBe(false);
          if (!doubled.ok) expect(doubled.code).toBe(plain.code);
        }
      }),
    );
  });
});

// Feature: schemweave-platform, Property 13: Evaluation never mutates its data context
describe("Property 13: evaluation never mutates its data context", () => {
  it("leaves the context deeply equal and gives the same outcome on a frozen context", () => {
    fc.assert(
      fc.property(arbitraryExpr(6), generalContext, (ast, ctx) => {
        const before = structuredClone(ctx);
        const open = evaluate(ast, ctx as DataContext);
        expect(ctx).toEqual(before);
        const frozen = evaluate(ast, deepFreeze(structuredClone(ctx)) as DataContext);
        expect(frozen).toEqual(open);
      }),
    );
  });
});

const operandAny: fc.Arbitrary<Expr> = fc.oneof(
  fc.string({ maxLength: 4 }).map((value): Expr => ({ kind: "string", value })),
  fc.double({ min: 0, max: 100, noNaN: true }).map((value): Expr => ({ kind: "number", value: value === 0 ? 0 : value })),
  fc.boolean().map((value): Expr => ({ kind: "boolean", value })),
  fc.constant<Expr>({ kind: "null" }),
  fc.constant<Expr>({ kind: "date", iso: "2026-01-01" }),
);

const isNumber = (e: Expr) => e.kind === "number";
const isBoolean = (e: Expr) => e.kind === "boolean";

// Feature: schemweave-platform, Property 14: Type mismatches are never silently coerced
describe("Property 14: type mismatches are never coerced", () => {
  it("returns TYPE_MISMATCH for arithmetic on non-numbers", () => {
    fc.assert(
      fc.property(fc.constantFrom("+", "-", "*", "/", "%" as const), operandAny, operandAny, (op, left, right) => {
        fc.pre(!(isNumber(left) && isNumber(right)));
        const r = evaluate({ kind: "binary", op: op as "+", left, right }, {});
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.code).toBe("TYPE_MISMATCH");
      }),
    );
  });

  it("returns TYPE_MISMATCH for and/or on non-booleans", () => {
    fc.assert(
      fc.property(fc.constantFrom("and", "or" as const), operandAny, operandAny, (op, left, right) => {
        fc.pre(!(isBoolean(left) && isBoolean(right)));
        const r = evaluate({ kind: "binary", op: op as "and", left, right }, {});
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.code).toBe("TYPE_MISMATCH");
      }),
    );
  });

  it("returns TYPE_MISMATCH for ordering across unlike or unordered types", () => {
    fc.assert(
      fc.property(fc.constantFrom("<", "<=", ">", ">=" as const), operandAny, operandAny, (op, left, right) => {
        const same = left.kind === right.kind && ["number", "string", "date"].includes(left.kind);
        fc.pre(!same);
        const r = evaluate({ kind: "binary", op: op as "<", left, right }, {});
        expect(r.ok).toBe(false);
        if (!r.ok) expect(r.code).toBe("TYPE_MISMATCH");
      }),
    );
  });
});
