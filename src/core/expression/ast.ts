export const BUILTIN_NAMES = [
  "abs",
  "round",
  "floor",
  "ceil",
  "min",
  "max",
  "len",
  "lower",
  "upper",
  "trim",
  "contains",
  "startsWith",
  "endsWith",
  "isEmpty",
  "coalesce",
  "daysBetween",
  "addDays",
  "year",
  "month",
  "day",
] as const;

export type BuiltinName = (typeof BUILTIN_NAMES)[number];

export type BinOp =
  | "=="
  | "!="
  | "<"
  | "<="
  | ">"
  | ">="
  | "and"
  | "or"
  | "+"
  | "-"
  | "*"
  | "/"
  | "%"
  | "in";

export type Expr =
  | { kind: "string"; value: string }
  | { kind: "number"; value: number }
  | { kind: "boolean"; value: boolean }
  | { kind: "null" }
  | { kind: "date"; iso: string }
  | { kind: "field"; name: string; qualifier?: string }
  | { kind: "unary"; op: "-" | "not"; operand: Expr }
  | { kind: "binary"; op: BinOp; left: Expr; right: Expr }
  | { kind: "list"; items: Expr[] }
  | { kind: "call"; name: BuiltinName; args: Expr[] };

export const MAX_EXPRESSION_LENGTH = 2000;
export const MAX_STRING_LITERAL_LENGTH = 1000;
export const MAX_AST_DEPTH = 32;
export const MAX_IDENTIFIER_LENGTH = 64;
export const MAX_EVALUATION_STEPS = 10000;

/** Depth of an AST. A leaf has depth 1; a node has depth 1 + max(child depths). */
export function astDepth(node: Expr): number {
  switch (node.kind) {
    case "unary":
      return 1 + astDepth(node.operand);
    case "binary":
      return 1 + Math.max(astDepth(node.left), astDepth(node.right));
    case "list":
      return 1 + node.items.reduce((m, item) => Math.max(m, astDepth(item)), 0);
    case "call":
      return 1 + node.args.reduce((m, item) => Math.max(m, astDepth(item)), 0);
    default:
      return 1;
  }
}

/** Validates a calendar date in YYYY-MM-DD form. */
export function isValidIsoDate(iso: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= (dim[month - 1] ?? 0);
}
