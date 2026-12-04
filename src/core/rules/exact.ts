import { MAX_EVALUATION_STEPS, type BuiltinName, type Expr } from "../expression/ast";
import { callBuiltin, isDateValue, type DateValue, type Value } from "../expression/builtins";
import * as D from "../numeric/decimal";
import type { Decimal } from "../numeric/decimal";

/**
 * Exact evaluator for business rules. It reads the same AST as the Foundation evaluator, visits nodes in the same
 * order and counts steps the same way, but numbers are exact decimals instead of binary floating point, so
 * `0.1 + 0.2 == 0.3` is true and a threshold of 500000.00 is compared exactly. Pure, deterministic, bounded by the
 * Foundation step limit and the decimal digit limits, and it never runs imported text as code.
 */

export type { Decimal };
export type ExactValue = string | boolean | null | DateValue | Decimal;

export interface ExactContext {
  now?: ExactValue;
  [name: string]: ExactValue | Record<string, ExactValue> | undefined;
}

export type ExactErrorCode = "STEP_LIMIT_EXCEEDED" | "TYPE_MISMATCH" | "UNKNOWN_FIELD" | "DIVISION_BY_ZERO" | "PRECISION_LIMIT_EXCEEDED";

export type ExactOutcome =
  | { ok: true; value: ExactValue }
  | { ok: false; code: ExactErrorCode; message: string; path: string };

export function isDecimal(v: unknown): v is Decimal {
  return v !== null && typeof v === "object" && typeof (v as Decimal).units === "bigint" && typeof (v as Decimal).scale === "number";
}

/** A decimal value from text such as "500000.00". Returns null when the text is not a plain decimal. */
export function dec(text: string): Decimal | null {
  try {
    return D.parseDecimal(text);
  } catch {
    return null;
  }
}

export const decimalToString = D.toString;

type Kind = "number" | "string" | "boolean" | "null" | "date";
function kindOf(v: ExactValue): Kind {
  if (v === null) return "null";
  if (isDecimal(v)) return "number";
  if (isDateValue(v)) return "date";
  return typeof v as "string" | "boolean";
}

class Abort {
  constructor(
    readonly code: ExactErrorCode,
    readonly message: string,
    readonly path: string,
  ) {}
}

const hasOwn = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

function equal(a: ExactValue, b: ExactValue): boolean {
  if (isDecimal(a) && isDecimal(b)) return D.cmp(a, b) === 0;
  if (isDateValue(a) && isDateValue(b)) return a.iso === b.iso;
  if (isDecimal(a) || isDecimal(b)) return false;
  return a === b;
}

const NUMERIC_ONLY: ReadonlySet<BuiltinName> = new Set<BuiltinName>(["abs", "round", "floor", "ceil", "min", "max"]);

function toFoundation(v: ExactValue): Value {
  if (isDecimal(v)) return D.toNumber(v);
  return v;
}

class Run {
  private steps = 0;
  constructor(private readonly ctx: ExactContext) {}

  private tick(path: string): void {
    this.steps++;
    if (this.steps > MAX_EVALUATION_STEPS) throw new Abort("STEP_LIMIT_EXCEEDED", `evaluation exceeded ${MAX_EVALUATION_STEPS} steps`, path);
  }

  private mismatch(message: string, path: string): never {
    throw new Abort("TYPE_MISMATCH", message, path);
  }

  /** Decimal operations signal a limit with a thrown error. It becomes one coded outcome at the node that caused it. */
  private guarded<T>(path: string, fn: () => T): T {
    try {
      return fn();
    } catch (e) {
      if (e instanceof D.DecimalRangeError) throw new Abort("PRECISION_LIMIT_EXCEEDED", "the result has too many digits", path);
      throw e;
    }
  }

  visit(node: Expr, path: string): ExactValue {
    this.tick(path);
    switch (node.kind) {
      case "string":
        return node.value;
      case "number": {
        const d = D.fromNumber(node.value);
        // A literal with more than 15 significant digits was not exact in the parser, so it is refused here.
        if (d === null) throw new Abort("PRECISION_LIMIT_EXCEEDED", "a number literal has more than 15 significant digits", path);
        return d;
      }
      case "boolean":
        return node.value;
      case "null":
        return null;
      case "date":
        return { kind: "date", iso: node.iso };
      case "field":
        return this.lookup(node.name, node.qualifier, path);
      case "list":
        for (let i = 0; i < node.items.length; i++) this.visit(node.items[i] as Expr, `${path}.items[${i}]`);
        return this.mismatch("a list is only valid as the right operand of `in`", path);
      case "call": {
        const args: ExactValue[] = [];
        for (let i = 0; i < node.args.length; i++) args.push(this.visit(node.args[i] as Expr, `${path}.args[${i}]`));
        return this.guarded(path, () => this.call(node.name, args, path));
      }
      case "unary": {
        const v = this.visit(node.operand, `${path}.operand`);
        if (node.op === "not") {
          if (typeof v !== "boolean") return this.mismatch("`not` requires a boolean operand", path);
          return !v;
        }
        if (!isDecimal(v)) return this.mismatch("unary `-` requires a number operand", path);
        return this.guarded(path, () => D.neg(v));
      }
      case "binary":
        return this.binary(node, path);
    }
  }

  private lookup(name: string, qualifier: string | undefined, path: string): ExactValue {
    const ctx = this.ctx as Record<string, unknown>;
    const label = qualifier === undefined ? name : `${qualifier}.${name}`;
    let v: unknown;
    if (qualifier === undefined) {
      if (!hasOwn(ctx, name) || ctx[name] === undefined) throw new Abort("UNKNOWN_FIELD", `field "${label}" is not present in the data context`, path);
      v = ctx[name];
    } else {
      const holder = ctx[qualifier];
      if (!hasOwn(ctx, qualifier) || holder === null || typeof holder !== "object" || isDateValue(holder) || isDecimal(holder) || !hasOwn(holder, name)) {
        throw new Abort("UNKNOWN_FIELD", `field "${label}" is not present in the data context`, path);
      }
      v = (holder as Record<string, unknown>)[name];
      if (v === undefined) throw new Abort("UNKNOWN_FIELD", `field "${label}" is not present in the data context`, path);
    }
    if (v !== null && typeof v === "object" && !isDateValue(v) && !isDecimal(v)) return this.mismatch(`"${label}" is a record, not a value`, path);
    if (typeof v === "number") return this.mismatch(`"${label}" is a binary number; supply an exact decimal`, path);
    return v as ExactValue;
  }

  private call(name: BuiltinName, args: ExactValue[], path: string): ExactValue {
    if (NUMERIC_ONLY.has(name)) {
      const need = name === "min" || name === "max" ? 2 : 1;
      if (args.length !== need) return this.mismatch(`${name} expects ${need} argument(s) but received ${args.length}`, path);
      for (let i = 0; i < args.length; i++) {
        if (!isDecimal(args[i])) return this.mismatch(`${name} argument ${i + 1} must be a number but received a ${kindOf(args[i] as ExactValue)}`, path);
      }
      const a = args[0] as Decimal;
      const b = args[1] as Decimal | undefined;
      switch (name) {
        case "abs":
          return D.abs(a);
        case "round":
          return D.round(a);
        case "floor":
          return D.floor(a);
        case "ceil":
          return D.ceil(a);
        case "min":
          return D.cmp(a, b as Decimal) <= 0 ? a : (b as Decimal);
        default:
          return D.cmp(a, b as Decimal) >= 0 ? a : (b as Decimal);
      }
    }
    if (name === "coalesce") {
      if (args.length !== 2) return this.mismatch(`coalesce expects 2 argument(s) but received ${args.length}`, path);
      const [x, y] = args as [ExactValue, ExactValue];
      if (x === null) return y;
      if (y !== null && kindOf(x) !== kindOf(y)) return this.mismatch("coalesce arguments must share one type or be null", path);
      return x;
    }
    // String and date built-ins have no decimal inputs except addDays' day count, so the Foundation implementation is reused.
    const result = callBuiltin(name, args.map(toFoundation));
    if (!result.ok) return this.mismatch(result.message, path);
    if (typeof result.value === "number") {
      const d = D.fromNumber(result.value);
      if (d === null) throw new Abort("PRECISION_LIMIT_EXCEEDED", "the result has too many digits", path);
      return d;
    }
    return result.value;
  }

  private binary(node: Extract<Expr, { kind: "binary" }>, path: string): ExactValue {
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
        if (equal(left, item)) found = true;
      }
      return found;
    }
    const left = this.visit(node.left, `${path}.left`);
    const right = this.visit(node.right, `${path}.right`);
    switch (op) {
      case "and":
      case "or":
        if (typeof left !== "boolean" || typeof right !== "boolean") return this.mismatch(`\`${op}\` requires boolean operands`, path);
        return op === "and" ? left && right : left || right;
      case "==":
        return equal(left, right);
      case "!=":
        return !equal(left, right);
      case "<":
      case "<=":
      case ">":
      case ">=": {
        const lk = kindOf(left);
        const rk = kindOf(right);
        if (lk !== rk || (lk !== "number" && lk !== "string" && lk !== "date")) {
          return this.mismatch(`\`${op}\` requires two numbers, two strings or two dates`, path);
        }
        let c: number;
        if (isDecimal(left) && isDecimal(right)) c = D.cmp(left, right);
        else {
          const a = isDateValue(left) ? left.iso : (left as string);
          const b = isDateValue(right) ? right.iso : (right as string);
          c = a < b ? -1 : a > b ? 1 : 0;
        }
        return op === "<" ? c < 0 : op === "<=" ? c <= 0 : op === ">" ? c > 0 : c >= 0;
      }
      default: {
        if (!isDecimal(left) || !isDecimal(right)) return this.mismatch(`\`${op}\` requires number operands`, path);
        return this.guarded(path, () => {
          if (op === "+") return D.add(left, right);
          if (op === "-") return D.sub(left, right);
          if (op === "*") return D.mul(left, right);
          if (D.isZero(right)) throw new Abort("DIVISION_BY_ZERO", `division by zero in \`${op}\``, path);
          return op === "/" ? D.div(left, right) : D.rem(left, right);
        });
      }
    }
  }
}

/** Evaluates an AST exactly. Never throws and never changes `ctx`. */
export function evaluateExact(ast: Expr, ctx: ExactContext): ExactOutcome {
  try {
    return { ok: true, value: new Run(ctx).visit(ast, "$") };
  } catch (e) {
    if (e instanceof Abort) return { ok: false, code: e.code, message: e.message, path: e.path };
    return { ok: false, code: "TYPE_MISMATCH", message: "evaluation failed unexpectedly", path: "$" };
  }
}

/**
 * Builds an exact context from a plain record. `numericFields` names the fields whose values are numbers or
 * decimal text (integer, decimal and currency fields). Those are converted to exact decimals; a value that is not
 * a decimal stays a string, so a rule over it reports TYPE_MISMATCH instead of guessing. Other values pass through.
 */
export function toExactContext(record: Record<string, unknown>, numericFields: ReadonlySet<string>, now?: string): ExactContext {
  const out: ExactContext = {};
  const convert = (key: string, v: unknown): ExactValue | undefined => {
    if (v === null) return null;
    if (typeof v === "boolean") return v;
    if (typeof v === "number") return D.fromNumber(v) ?? undefined;
    if (typeof v === "string") {
      if (numericFields.has(key)) return D.parseDecimal(v.trim().replace(/^\+/, "")) ?? v;
      return v;
    }
    if (isDateValue(v)) return v;
    if (isDecimal(v)) return v;
    return undefined;
  };
  for (const [key, v] of Object.entries(record)) {
    if (v !== null && typeof v === "object" && !isDateValue(v) && !isDecimal(v)) {
      const inner: Record<string, ExactValue> = {};
      for (const [k2, v2] of Object.entries(v as Record<string, unknown>)) {
        const c = convert(k2, v2);
        if (c !== undefined) inner[k2] = c;
      }
      out[key] = inner;
    } else {
      const c = convert(key, v);
      if (c !== undefined) out[key] = c;
    }
  }
  if (now) out.now = { kind: "date", iso: now };
  return out;
}
