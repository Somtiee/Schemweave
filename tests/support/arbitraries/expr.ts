import fc from "fast-check";
import { BUILTIN_NAMES, astDepth, type BinOp, type Expr } from "../../../src/core/expression/ast";

const FIELD_NAMES = ["a", "b", "amount", "status", "x1", "_tmp", "now", "state"];
const QUALIFIED = [
  ["event", "amount"],
  ["event", "name"],
  ["rec", "total"],
] as const;
const BIN_OPS: BinOp[] = ["==", "!=", "<", "<=", ">", ">=", "and", "or", "+", "-", "*", "/", "%", "in"];

const safeString = fc.stringMatching(/^[a-zA-Z0-9 _.,:;!?-]{0,12}$/);
const numberLit = fc.oneof(
  fc.nat(1000),
  fc.double({ min: 0, max: 1e9, noNaN: true, noDefaultInfinity: true }).map((n) => (n === 0 ? 0 : n)),
  fc.constantFrom(0.1, 1e-7, 1e21, 123456.789, 5e-324),
);
const dateLit = fc
  .record({ y: fc.integer({ min: 1990, max: 2040 }), m: fc.integer({ min: 1, max: 12 }), d: fc.integer({ min: 1, max: 28 }) })
  .map(({ y, m, d }) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`);

const leaf: fc.Arbitrary<Expr> = fc.oneof(
  safeString.map((value): Expr => ({ kind: "string", value })),
  numberLit.map((value): Expr => ({ kind: "number", value })),
  fc.boolean().map((value): Expr => ({ kind: "boolean", value })),
  fc.constant<Expr>({ kind: "null" }),
  dateLit.map((iso): Expr => ({ kind: "date", iso })),
  fc.constantFrom(...FIELD_NAMES).map((name): Expr => ({ kind: "field", name })),
  fc.constantFrom(...QUALIFIED).map(([qualifier, name]): Expr => ({ kind: "field", qualifier, name })),
);

/** ASTs that the parser can produce. Depth is capped at `maxDepth` (and never above 32). */
export function arbitraryExpr(maxDepth = 6): fc.Arbitrary<Expr> {
  const cap = Math.min(maxDepth, 31);
  const { expr } = fc.letrec<{ expr: Expr; unary: Expr; binary: Expr; list: Expr; call: Expr }>((tie) => ({
    expr: fc.oneof({ maxDepth: cap, depthSize: "small", withCrossShrink: true }, leaf, tie("unary"), tie("binary"), tie("list"), tie("call")),
    unary: fc.record({ op: fc.constantFrom<"-" | "not">("-", "not"), operand: tie("expr") }).map(({ op, operand }): Expr => ({ kind: "unary", op, operand })),
    binary: fc
      .record({ op: fc.constantFrom(...BIN_OPS), left: tie("expr"), right: tie("expr") })
      .map(({ op, left, right }): Expr => ({ kind: "binary", op, left, right })),
    list: fc.array(tie("expr"), { maxLength: 3 }).map((items): Expr => ({ kind: "list", items })),
    call: fc
      .record({ name: fc.constantFrom(...BUILTIN_NAMES), args: fc.array(tie("expr"), { maxLength: 3 }) })
      .map(({ name, args }): Expr => ({ kind: "call", name, args })),
  }));
  return expr.filter((e) => astDepth(e) <= 32);
}

// ---- Evaluable boolean expressions over numeric fields `a` and `b` (plus an occasional unknown field `zz`). ----

const numLeaf: fc.Arbitrary<Expr> = fc.oneof(
  fc.integer({ min: 0, max: 50 }).map((value): Expr => ({ kind: "number", value })),
  fc.constantFrom("a", "b", "a", "b", "zz").map((name): Expr => ({ kind: "field", name })),
);

function numExpr(depth: number): fc.Arbitrary<Expr> {
  if (depth <= 0) return numLeaf;
  const sub = numExpr(depth - 1);
  return fc.oneof(
    numLeaf,
    fc
      .record({ op: fc.constantFrom<BinOp>("+", "-", "*", "/", "%"), left: sub, right: sub })
      .map(({ op, left, right }): Expr => ({ kind: "binary", op, left, right })),
  );
}

export function arbitraryBoolExpr(): fc.Arbitrary<Expr> {
  const cmp = fc
    .record({ op: fc.constantFrom<BinOp>("==", "!=", "<", "<=", ">", ">="), left: numExpr(2), right: numExpr(2) })
    .map(({ op, left, right }): Expr => ({ kind: "binary", op, left, right }));
  const bool = fc.letrec<{ b: Expr; not: Expr; and: Expr }>((tie) => ({
    b: fc.oneof(
      { maxDepth: 4, depthSize: "small" },
      cmp,
      fc.boolean().map((value): Expr => ({ kind: "boolean", value })),
      tie("not"),
      tie("and"),
    ),
    not: tie("b").map((operand): Expr => ({ kind: "unary", op: "not", operand })),
    and: fc
      .record({ op: fc.constantFrom<BinOp>("and", "or"), left: tie("b"), right: tie("b") })
      .map(({ op, left, right }): Expr => ({ kind: "binary", op, left, right })),
  }));
  return bool.b;
}

export function arbitraryNumericContext() {
  return fc.record({
    a: fc.integer({ min: -20, max: 60 }),
    b: fc.integer({ min: -20, max: 60 }),
    now: fc.constant({ kind: "date" as const, iso: "2026-01-15" }),
  });
}
