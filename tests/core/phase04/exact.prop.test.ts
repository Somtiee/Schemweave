import { describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { arbitraryExpr } from "../../support/arbitraries/expr";
import { evaluate, type DataContext } from "../../../src/core/expression/evaluator";
import { parseExpression } from "../../../src/core/expression/parser";
import type { Expr } from "../../../src/core/expression/ast";
import * as D from "../../../src/core/numeric/decimal";
import { dec, decimalToString, evaluateExact, toExactContext, type ExactContext } from "../../../src/core/rules/exact";
import { expectCoverage } from "../../support/coverage";

const parse = (text: string): Expr => {
  const r = parseExpression(text);
  if (!r.ok) throw new Error(`does not parse: ${text.slice(0, 60)}`);
  return r.ast;
};
const must = (text: string): D.Decimal => {
  const d = D.parseDecimal(text);
  if (!d) throw new Error(`not a decimal: ${text}`);
  return d;
};
const run = (text: string, ctx: ExactContext = {}) => evaluateExact(parse(text), ctx);
const money = (n: string): ExactContext => ({ amount: dec(n) as D.Decimal });

// Feature: phase-04, Property A: decimal text round trip and exact arithmetic
describe("exact decimals", () => {
  const decimalText = fc
    .tuple(fc.boolean(), fc.bigInt({ min: 0n, max: 10n ** 20n }), fc.integer({ min: 0, max: 12 }))
    .map(([neg, units, scale]) => {
      const digits = units.toString().padStart(scale + 1, "0");
      const body = scale === 0 ? digits : `${digits.slice(0, digits.length - scale)}.${digits.slice(digits.length - scale)}`;
      return (neg && units !== 0n ? "-" : "") + body;
    });

  it("prints what it parsed, without trailing zeros", () => {
    fc.assert(
      fc.property(decimalText, (text) => {
        const d = must(text);
        const printed = D.toString(d);
        expect(D.cmp(must(printed), d)).toBe(0);
        expect(D.toString(must(printed))).toBe(printed);
        if (printed.includes(".")) expect(printed.endsWith("0")).toBe(false);
      }),
    );
  });

  it("adds commutatively and subtracts back exactly", () => {
    fc.assert(
      fc.property(decimalText, decimalText, (a, b) => {
        const x = must(a);
        const y = must(b);
        expect(D.cmp(D.add(x, y), D.add(y, x))).toBe(0);
        expect(D.cmp(D.sub(D.add(x, y), y), x)).toBe(0);
      }),
    );
  });

  it("orders totally: cmp is antisymmetric and agrees with subtraction", () => {
    fc.assert(
      fc.property(decimalText, decimalText, (a, b) => {
        const x = must(a);
        const y = must(b);
        expect(D.cmp(x, y)).toBe(-D.cmp(y, x) === 0 ? 0 : (-D.cmp(y, x) as -1 | 0 | 1));
        const diff = D.sub(x, y);
        expect(D.cmp(x, y)).toBe(diff.units < 0n ? -1 : diff.units > 0n ? 1 : 0);
      }),
    );
  });

  it("multiplies distributively", () => {
    fc.assert(
      fc.property(decimalText, decimalText, decimalText, (a, b, c) => {
        const x = must(a);
        const y = must(b);
        const z = must(c);
        expect(D.cmp(D.mul(x, D.add(y, z)), D.add(D.mul(x, y), D.mul(x, z)))).toBe(0);
      }),
    );
  });

  it("gives exactly 0.3 for 0.1 + 0.2, where binary floating point does not", () => {
    expect(0.1 + 0.2 === 0.3).toBe(false);
    const out = run("0.1 + 0.2 == 0.3");
    expect(out).toEqual({ ok: true, value: true });
    expect(run("0.1 + 0.2")).toMatchObject({ ok: true });
    const sum = run("0.1 + 0.2");
    if (sum.ok && typeof sum.value === "object" && sum.value !== null && "units" in sum.value) expect(decimalToString(sum.value)).toBe("0.3");
  });

  it("keeps money exact through many additions", () => {
    let total = must("0");
    for (let i = 0; i < 1000; i++) total = D.add(total, must("0.01"));
    expect(D.toString(total)).toBe("10");
    let float = 0;
    for (let i = 0; i < 1000; i++) float += 0.01;
    expect(float === 10).toBe(false);
  });

  it("divides with half-away-from-zero rounding at 18 digits", () => {
    expect(D.toString(D.div(must("1"), must("3")))).toBe("0.333333333333333333");
    expect(D.toString(D.div(must("2"), must("3")))).toBe("0.666666666666666667");
    expect(D.toString(D.div(must("-2"), must("3")))).toBe("-0.666666666666666667");
    expect(D.toString(D.div(must("10"), must("4")))).toBe("2.5");
  });

  it("rounds, floors and ceils like the Foundation built-ins", () => {
    expect(D.toString(D.round(must("2.5")))).toBe("3");
    expect(D.toString(D.round(must("-2.5")))).toBe("-3");
    expect(D.toString(D.floor(must("-0.1")))).toBe("-1");
    expect(D.toString(D.ceil(must("0.1")))).toBe("1");
  });
});

// Feature: phase-04, Property B: the exact evaluator is deterministic and bounded
describe("exact evaluator", () => {
  const context: ExactContext = {
    now: { kind: "date", iso: "2026-01-15" },
    a: must("3"),
    b: must("7"),
    amount: must("250"),
    status: "open",
    x1: true,
    event: { amount: must("40"), name: "submit" },
    rec: { total: must("12") },
    state: "draft",
  };

  it("returns equal outcomes for equal inputs", () => {
    fc.assert(
      fc.property(arbitraryExpr(5), (ast) => {
        expect(evaluateExact(ast, context)).toEqual(evaluateExact(structuredClone(ast), structuredClone(context)));
      }),
    );
  });

  it("does not change its context", () => {
    fc.assert(
      fc.property(arbitraryExpr(5), (ast) => {
        const before = structuredClone(context);
        evaluateExact(ast, context);
        expect(context).toEqual(before);
      }),
    );
  });

  it("agrees with the Foundation evaluator on small whole numbers (differential property)", () => {
    const ints = fc.record({ a: fc.integer({ min: -50, max: 50 }), b: fc.integer({ min: -50, max: 50 }), amount: fc.integer({ min: 0, max: 500 }) });
    const sources = [
      "a + b > 10",
      "a * b - amount <= 3",
      "a - b == 0 or amount >= 100",
      "not (a < b) and amount != 7",
      "a in [1, 2, 3] or b in [4, 5]",
      "abs(a - b) > 20",
      "min(a, b) < max(a, b) or a == b",
      "round(amount / 4) > 10",
      "amount % 7 == 0",
      "a / b > 1",
      "floor(amount / 8) + ceil(amount / 9) >= 12",
    ].map(parse);
    fc.assert(
      fc.property(ints, fc.constantFrom(...sources), (values, ast) => {
        const foundation = evaluate(ast, values as DataContext);
        const exact = evaluateExact(ast, toExactContext(values, new Set(["a", "b", "amount"])));
        if (foundation.ok) {
          // Only boolean results are compared; a numeric result would be compared as a number below.
          expect(exact.ok).toBe(true);
          if (exact.ok && typeof foundation.value === "boolean") expect(exact.value).toBe(foundation.value);
        } else {
          expect(exact.ok).toBe(false);
          if (!exact.ok) expect(exact.code).toBe(foundation.code);
        }
      }),
    );
  });

  it("reports the same error code as the Foundation evaluator for mismatches, unknown fields and zero division", () => {
    expectCoverage("PRECISION_LIMIT_EXCEEDED", "evaluation");
    const cases: Array<[string, string]> = [
      ['a + "x"', "TYPE_MISMATCH"],
      ["a and b", "TYPE_MISMATCH"],
      ["a < status", "TYPE_MISMATCH"],
      ["missing > 1", "UNKNOWN_FIELD"],
      ["a / 0", "DIVISION_BY_ZERO"],
      ["a % (b - 7)", "DIVISION_BY_ZERO"],
    ];
    for (const [text, code] of cases) {
      const exact = run(text, context);
      const found = evaluate(parse(text), { a: 3, b: 7, status: "open" } as DataContext);
      expect(exact).toMatchObject({ ok: false, code });
      expect(found).toMatchObject({ ok: false, code });
    }
  });

  it("stops at the step limit and returns no partial value", () => {
    let text = "1";
    for (let i = 0; i < 31; i++) text = `(${text} + 1)`;
    // The parser caps expression text at 2,000 characters, so a wide list is built as an AST to reach the step limit.
    const items: Expr[] = Array.from({ length: 10_001 }, () => ({ kind: "number", value: 1 }) as Expr);
    const wide: Expr = { kind: "binary", op: "in", left: { kind: "number", value: 1 }, right: { kind: "list", items } };
    expect(evaluateExact(wide, {})).toMatchObject({ ok: false, code: "STEP_LIMIT_EXCEEDED" });
    expect(evaluate(wide, {})).toMatchObject({ ok: false, code: "STEP_LIMIT_EXCEEDED" });
    expect(parseExpression(`1 in [${Array.from({ length: 1200 }, () => "1").join(", ")}]`)).toMatchObject({ ok: false });
    expect(run(text)).toMatchObject({ ok: true });
  });

  it("refuses a result that needs too many digits instead of rounding it", () => {
    let text = "999999999999999";
    for (let i = 0; i < 6; i++) text = `(${text}) * 999999999999999`;
    expect(run(text)).toMatchObject({ ok: false, code: "PRECISION_LIMIT_EXCEEDED" });
    expect(run("1234567890123456789 > 1")).toMatchObject({ ok: false, code: "PRECISION_LIMIT_EXCEEDED" });
  });

  it("does not coerce: a binary number in the context is a type mismatch, not a guess", () => {
    const ast = parse("amount > 5");
    expect(evaluateExact(ast, { amount: 10 } as unknown as ExactContext)).toMatchObject({ ok: false, code: "TYPE_MISMATCH" });
  });
});

// Feature: phase-04, Property C: numeric boundary behavior of money thresholds
describe("monetary boundaries", () => {
  const threshold = "amount > 500000";
  it.each([
    ["499999.99", false],
    ["500000", false],
    ["500000.00", false],
    ["500000.01", true],
    ["500001", true],
    ["0", false],
    ["-1", false],
  ])("amount %s with `amount > 500000` is %s", (value, expected) => {
    expect(run(threshold, money(value))).toEqual({ ok: true, value: expected });
  });

  it.each([
    ["amount >= 500000", "500000", true],
    ["amount >= 500000", "499999.999999999", false],
    ["amount <= 500000", "500000.000000000001", false],
    ["amount <= 500000", "500000.0", true],
    ["amount == 500000", "500000.00", true],
    ["amount != 500000", "500000.01", true],
  ])("%s with amount %s is %s", (text, value, expected) => {
    expect(run(text, money(value))).toEqual({ ok: true, value: expected });
  });

  it("is monotone: if amount > t then any larger amount is also > t", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10_000_000 }), fc.integer({ min: 0, max: 10_000_000 }), fc.integer({ min: 0, max: 99 }), (t, delta, cents) => {
        const low = `${t}.${String(cents).padStart(2, "0")}`;
        const high = D.toString(D.add(must(low), must(String(delta))));
        const ast = parse(`amount > ${t}`);
        const a = evaluateExact(ast, money(low));
        const b = evaluateExact(ast, money(high));
        expect(a.ok && b.ok).toBe(true);
        if (a.ok && b.ok && a.value === true) expect(b.value).toBe(true);
      }),
    );
  });

  it("treats the boundary value as outside a strict inequality and inside a non-strict one, for any threshold", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1_000_000_000 }), (t) => {
        const at = money(String(t));
        expect(evaluateExact(parse(`amount > ${t}`), at)).toEqual({ ok: true, value: false });
        expect(evaluateExact(parse(`amount >= ${t}`), at)).toEqual({ ok: true, value: true });
        expect(evaluateExact(parse(`amount < ${t}`), at)).toEqual({ ok: true, value: false });
        expect(evaluateExact(parse(`amount <= ${t}`), at)).toEqual({ ok: true, value: true });
      }),
    );
  });
});
