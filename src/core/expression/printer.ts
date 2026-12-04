import type { BinOp, Expr } from "./ast";

const PREC = {
  or: 1,
  and: 2,
  not: 3,
  eq: 4,
  rel: 5,
  add: 6,
  mul: 7,
  neg: 8,
  primary: 9,
} as const;

function binaryPrec(op: BinOp): number {
  switch (op) {
    case "or":
      return PREC.or;
    case "and":
      return PREC.and;
    case "==":
    case "!=":
      return PREC.eq;
    case "<":
    case "<=":
    case ">":
    case ">=":
    case "in":
      return PREC.rel;
    case "+":
    case "-":
      return PREC.add;
    default:
      return PREC.mul;
  }
}

/** Comparison operators do not chain, so an equal-precedence operand needs parentheses on both sides. */
function isNonChaining(op: BinOp): boolean {
  return binaryPrec(op) === PREC.eq || binaryPrec(op) === PREC.rel;
}

/** Plain decimal text for a finite non-negative number, never exponent notation, so the lexer can read it back. */
export function formatNumber(n: number): string {
  const s = String(n);
  const m = /^(\d+)(?:\.(\d+))?e([+-]\d+)$/.exec(s);
  if (!m) return s;
  const intPart = m[1] as string;
  const frac = m[2] ?? "";
  const exp = Number(m[3]);
  const digits = intPart + frac;
  const pointIndex = intPart.length + exp;
  if (pointIndex <= 0) return `0.${"0".repeat(-pointIndex)}${digits}`;
  if (pointIndex >= digits.length) return digits + "0".repeat(pointIndex - digits.length);
  return `${digits.slice(0, pointIndex)}.${digits.slice(pointIndex)}`;
}

function quote(value: string): string {
  let out = '"';
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (code < 0x20) out += `\\u${code.toString(16).padStart(4, "0")}`;
    else out += ch;
  }
  return `${out}"`;
}

function print(node: Expr, minPrec: number): string {
  let text: string;
  let prec: number;
  switch (node.kind) {
    case "string":
      prec = PREC.primary;
      text = quote(node.value);
      break;
    case "number":
      prec = PREC.primary;
      text = formatNumber(node.value);
      break;
    case "boolean":
      prec = PREC.primary;
      text = node.value ? "true" : "false";
      break;
    case "null":
      prec = PREC.primary;
      text = "null";
      break;
    case "date":
      prec = PREC.primary;
      text = `@${node.iso}`;
      break;
    case "field":
      prec = PREC.primary;
      text = node.qualifier !== undefined ? `${node.qualifier}.${node.name}` : node.name;
      break;
    case "list":
      prec = PREC.primary;
      text = `[${node.items.map((item) => print(item, 0)).join(", ")}]`;
      break;
    case "call":
      prec = PREC.primary;
      text = `${node.name}(${node.args.map((arg) => print(arg, 0)).join(", ")})`;
      break;
    case "unary":
      if (node.op === "not") {
        prec = PREC.not;
        text = `not ${print(node.operand, PREC.not)}`;
      } else {
        prec = PREC.neg;
        text = `-${print(node.operand, PREC.neg)}`;
      }
      break;
    case "binary": {
      prec = binaryPrec(node.op);
      const leftMin = isNonChaining(node.op) ? prec + 1 : prec;
      const rightMin = prec + 1;
      text = `${print(node.left, leftMin)} ${node.op} ${print(node.right, rightMin)}`;
      break;
    }
  }
  return prec < minPrec ? `(${text})` : text;
}

/** Canonical expression text: single spaces around binary operators, parentheses only where required. */
export function printExpression(ast: Expr): string {
  return print(ast, 0);
}
