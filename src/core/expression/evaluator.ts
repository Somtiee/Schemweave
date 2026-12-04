import { MAX_EVALUATION_STEPS, type Expr } from "./ast";
import { callBuiltin, isDateValue, num, typeOf, type DateValue, type Value } from "./builtins";

export type { Value, DateValue };

export interface DataContext {
  now?: Value;
  [field: string]: Value | Record<string, Value> | undefined;
}

export type EvaluationCode = "STEP_LIMIT_EXCEEDED" | "TYPE_MISMATCH" | "UNKNOWN_FIELD" | "DIVISION_BY_ZERO";

export type EvalOutcome =
  | { ok: true; value: Value }
  | { ok: false; code: EvaluationCode; message: string; path: string };

class EvalAbort {
  constructor(
    readonly code: EvaluationCode,
    readonly message: string,
    readonly path: string,
  ) {}
}

const hasOwn = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

function valuesEqual(a: Value, b: Value): boolean {
  if (isDateValue(a) && isDateValue(b)) return a.iso === b.iso;
  return a === b;
}

class Evaluator {
  private steps = 0;

  constructor(private readonly ctx: DataContext) {}

  private tick(path: string): void {
    this.steps++;
    if (this.steps > MAX_EVALUATION_STEPS) {
      throw new EvalAbort("STEP_LIMIT_EXCEEDED", `evaluation exceeded ${MAX_EVALUATION_STEPS} steps`, path);
    }
  }

  private mismatch(message: string, path: string): never {
    throw new EvalAbort("TYPE_MISMATCH", message, path);
  }

  visit(node: Expr, path: string): Value {
    this.tick(path);
    switch (node.kind) {
      case "string":
        return node.value;
      case "number":
        return node.value;
      case "boolean":
        return node.value;
      case "null":
        return null;
      case "date":
        return { kind: "date", iso: node.iso };
      case "field":
        return this.lookup(node.name, node.qualifier, path);
      case "list":
        // Lists are only values inside `in`; evaluating the items first keeps error order left to right.
        for (let i = 0; i < node.items.length; i++) this.visit(node.items[i] as Expr, `${path}.items[${i}]`);
        return this.mismatch("a list is only valid as the right operand of `in`", path);
      case "call": {
        const args: Value[] = [];
        for (let i = 0; i < node.args.length; i++) args.push(this.visit(node.args[i] as Expr, `${path}.args[${i}]`));
        const result = callBuiltin(node.name, args);
        if (!result.ok) return this.mismatch(result.message, path);
        return result.value;
      }
      case "unary": {
        const v = this.visit(node.operand, `${path}.operand`);
        if (node.op === "not") {
          if (typeof v !== "boolean") return this.mismatch("`not` requires a boolean operand", path);
          return !v;
        }
        if (typeof v !== "number") return this.mismatch("unary `-` requires a number operand", path);
        return num(-v);
      }
      case "binary":
        return this.binary(node, path);
    }
  }

  private lookup(name: string, qualifier: string | undefined, path: string): Value {
    const ctx = this.ctx as Record<string, unknown>;
    if (qualifier === undefined) {
      if (!hasOwn(ctx, name) || ctx[name] === undefined) {
        throw new EvalAbort("UNKNOWN_FIELD", `field "${name}" is not present in the data context`, path);
      }
      const v = ctx[name];
      if (v !== null && typeof v === "object" && !isDateValue(v)) {
        return this.mismatch(`"${name}" is a record, not a value`, path);
      }
      return v as Value;
    }
    if (!hasOwn(ctx, qualifier)) {
      throw new EvalAbort("UNKNOWN_FIELD", `field "${qualifier}.${name}" is not present in the data context`, path);
    }
    const holder = ctx[qualifier];
    if (holder === null || typeof holder !== "object" || isDateValue(holder) || !hasOwn(holder, name)) {
      throw new EvalAbort("UNKNOWN_FIELD", `field "${qualifier}.${name}" is not present in the data context`, path);
    }
    const v = (holder as Record<string, unknown>)[name];
    if (v === undefined) {
      throw new EvalAbort("UNKNOWN_FIELD", `field "${qualifier}.${name}" is not present in the data context`, path);
    }
    if (v !== null && typeof v === "object" && !isDateValue(v)) {
      return this.mismatch(`"${qualifier}.${name}" is a record, not a value`, path);
    }
    return v as Value;
  }

  private binary(node: Extract<Expr, { kind: "binary" }>, path: string): Value {
    const op = node.op;
    if (op === "in") {
      const left = this.visit(node.left, `${path}.left`);
      if (node.right.kind !== "list") {
        this.visit(node.right, `${path}.right`);
        return this.mismatch("the right operand of `in` must be a list", path);
      }
      this.tick(`${path}.right`);
      let found = false;
      for (let i = 0; i < node.right.items.length; i++) {
        const item = this.visit(node.right.items[i] as Expr, `${path}.right.items[${i}]`);
        if (valuesEqual(left, item)) found = true;
      }
      return found;
    }

    const left = this.visit(node.left, `${path}.left`);
    const right = this.visit(node.right, `${path}.right`);

    switch (op) {
      case "and":
      case "or": {
        if (typeof left !== "boolean" || typeof right !== "boolean") {
          return this.mismatch(`\`${op}\` requires boolean operands`, path);
        }
        return op === "and" ? left && right : left || right;
      }
      case "==":
        return valuesEqual(left, right);
      case "!=":
        return !valuesEqual(left, right);
      case "<":
      case "<=":
      case ">":
      case ">=": {
        const lt = typeOf(left);
        const rt = typeOf(right);
        if (lt !== rt || (lt !== "number" && lt !== "string" && lt !== "date")) {
          return this.mismatch(`\`${op}\` requires two numbers, two strings or two dates`, path);
        }
        const a = isDateValue(left) ? left.iso : (left as number | string);
        const b = isDateValue(right) ? right.iso : (right as number | string);
        if (op === "<") return a < b;
        if (op === "<=") return a <= b;
        if (op === ">") return a > b;
        return a >= b;
      }
      default: {
        if (typeof left !== "number" || typeof right !== "number") {
          return this.mismatch(`\`${op}\` requires number operands`, path);
        }
        if (op === "+") return num(left + right);
        if (op === "-") return num(left - right);
        if (op === "*") return num(left * right);
        if (right === 0) throw new EvalAbort("DIVISION_BY_ZERO", `division by zero in \`${op}\``, path);
        if (op === "/") return num(left / right);
        return num(left % right);
      }
    }
  }
}

/**
 * Evaluates an AST against a data context. Depth-first, left to right, with no short-circuiting,
 * so the first failing node in that order is the reported error. Never throws and never mutates `ctx`.
 */
export function evaluate(ast: Expr, ctx: DataContext): EvalOutcome {
  try {
    const value = new Evaluator(ctx).visit(ast, "$");
    return { ok: true, value };
  } catch (e) {
    if (e instanceof EvalAbort) return { ok: false, code: e.code, message: e.message, path: e.path };
    return { ok: false, code: "TYPE_MISMATCH", message: "evaluation failed unexpectedly", path: "$" };
  }
}
