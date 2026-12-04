import { describe, expect, it } from "vitest";
import { evaluate } from "../../../../src/core/expression/evaluator";
import type { Expr } from "../../../../src/core/expression/ast";
import { expectCoverage } from "../../../support/coverage";
import { NOW } from "../../../support/expr";

expectCoverage("STEP_LIMIT_EXCEEDED", "evaluation");

/** A left-deep chain of n numeric nodes: 1 + 1 + ... has 2k-1 nodes for k leaves. */
function chain(nodeCount: number): Expr {
  // Balanced tree (shallow recursion). nodeCount must be odd: k leaves and k-1 binary nodes.
  const build = (leaves: number): Expr => {
    if (leaves === 1) return { kind: "number", value: 1 };
    const left = Math.floor(leaves / 2);
    return { kind: "binary", op: "+", left: build(left), right: build(leaves - left) };
  };
  return build((nodeCount + 1) / 2);
}

describe("STEP_LIMIT_EXCEEDED", () => {
  it("succeeds at exactly 10,000 steps", () => {
    const r = evaluate(chain(9999), { now: NOW });
    expect(r.ok).toBe(true);
    // one more unary node makes it exactly 10,000
    const exact = evaluate({ kind: "unary", op: "-", operand: chain(9999) }, { now: NOW });
    expect(exact.ok).toBe(true);
  });

  it("fails at 10,001 steps with no value", () => {
    const r = evaluate({ kind: "unary", op: "-", operand: { kind: "unary", op: "-", operand: chain(9999) } }, { now: NOW });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("STEP_LIMIT_EXCEEDED");
      expect("value" in r).toBe(false);
    }
  });
});
