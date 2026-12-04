import type { Expr } from "../expression/ast";
import { MAX_AST_DEPTH, MAX_EXPRESSION_LENGTH, astDepth } from "../expression/ast";
import { parseExpression } from "../expression/parser";
import type { Entity, Field } from "../weavespec/schema";
import { fieldIdentifier } from "./compile";

/**
 * Multi-comparison conditions for the rule builder. A condition tree prints to the existing safe expression language
 * and nothing else: the builder never evaluates anything itself, so WeaveFlow, WeaveLab and generated applications
 * run the result with the one bounded evaluator they already use. Pure.
 *
 * Evaluation semantics are those of the approved expression language (Requirement 6): `not` binds tightest, then `and`,
 * then `or`; both operands of `and` and `or` are evaluated, left before right, so the first error in left-to-right,
 * depth-first order is the one returned (6.1). There is no short-circuit.
 */

export type CompareOp = "==" | "!=" | "<" | "<=" | ">" | ">=" | "empty" | "notEmpty";

export type Operand =
  | { kind: "number"; value: string }
  | { kind: "string"; value: string }
  | { kind: "boolean"; value: boolean }
  | { kind: "date"; value: string }
  | { kind: "field"; name: string; qualifier?: string };

export interface Comparison {
  kind: "compare";
  /** Expression identifier of the field, with an optional qualifier such as `departmentBudget` or `approvals`. */
  field: string;
  qualifier?: string;
  op: CompareOp;
  /** Absent for `empty` and `notEmpty`. */
  value?: Operand;
}

export interface Group {
  kind: "group";
  op: "and" | "or";
  negate?: boolean;
  items: Condition[];
}

export type Condition = Comparison | Group;

export const MAX_CONDITIONS = 30;
export const MAX_GROUP_DEPTH = 6;

const OPS: Record<Exclude<CompareOp, "empty" | "notEmpty">, string> = { "==": "==", "!=": "!=", "<": "<", "<=": "<=", ">": ">", ">=": ">=" };

const quote = (s: string): string => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
const ref = (field: string, qualifier?: string): string => (qualifier ? `${qualifier}.${field}` : field);

function operand(o: Operand): string {
  switch (o.kind) {
    case "number":
      return o.value.trim();
    case "string":
      return quote(o.value);
    case "boolean":
      return o.value ? "true" : "false";
    case "date":
      return o.value.trim();
    case "field":
      return ref(o.name, o.qualifier);
  }
}

/** The expression text for a tree. Every nested group is parenthesised, so the text reads the way the tree is drawn. */
export function toExpression(c: Condition, stringFields: ReadonlySet<string> = new Set()): string {
  if (c.kind === "compare") {
    const subject = ref(c.field, c.qualifier);
    if (c.op === "empty") return stringFields.has(subject) ? `isEmpty(coalesce(${subject}, ""))` : `${subject} == null`;
    if (c.op === "notEmpty") return stringFields.has(subject) ? `not isEmpty(coalesce(${subject}, ""))` : `${subject} != null`;
    return `${subject} ${OPS[c.op]} ${c.value ? operand(c.value) : "null"}`;
  }
  // A negated group already prints as `not (...)`, and `not` binds tightest, so it needs no second pair of parentheses.
  const parts = c.items.map((i) => (i.kind === "group" && !i.negate ? `(${toExpression(i, stringFields)})` : toExpression(i, stringFields)));
  const body = parts.length === 0 ? "true" : parts.join(` ${c.op} `);
  return c.negate ? `not (${body})` : body;
}

// ---------- reading an expression back into a tree, where it has this shape ----------

function operandOf(e: Expr): Operand | null {
  if (e.kind === "number") return { kind: "number", value: String(e.value) };
  if (e.kind === "unary" && e.op === "-" && e.operand.kind === "number") return { kind: "number", value: String(-e.operand.value) };
  if (e.kind === "string") return { kind: "string", value: e.value };
  if (e.kind === "boolean") return { kind: "boolean", value: e.value };
  if (e.kind === "date") return { kind: "date", value: e.iso };
  if (e.kind === "field") return { kind: "field", name: e.name, ...(e.qualifier ? { qualifier: e.qualifier } : {}) };
  return null;
}

function emptyTest(e: Expr): { field: Expr & { kind: "field" }; negate: boolean } | null {
  // isEmpty(coalesce(x, "")) and not isEmpty(coalesce(x, ""))
  if (e.kind === "unary" && e.op === "not") {
    const inner = emptyTest(e.operand);
    return inner && !inner.negate ? { field: inner.field, negate: true } : null;
  }
  if (e.kind === "call" && e.name === "isEmpty" && e.args.length === 1) {
    const a = e.args[0];
    if (a?.kind === "call" && a.name === "coalesce" && a.args[0]?.kind === "field" && a.args[1]?.kind === "string" && a.args[1].value === "") return { field: a.args[0], negate: false };
  }
  return null;
}

function flatten(e: Expr, op: "and" | "or"): Expr[] {
  return e.kind === "binary" && e.op === op ? [...flatten(e.left, op), ...flatten(e.right, op)] : [e];
}

function fromAst(e: Expr, depth: number): Condition | null {
  if (depth > MAX_GROUP_DEPTH) return null;
  const empty = emptyTest(e);
  if (empty) return { kind: "compare", field: empty.field.name, ...(empty.field.qualifier ? { qualifier: empty.field.qualifier } : {}), op: empty.negate ? "notEmpty" : "empty" };
  if (e.kind === "unary" && e.op === "not") {
    const inner = fromAst(e.operand, depth + 1);
    if (!inner) return null;
    return inner.kind === "group" && !inner.negate ? { ...inner, negate: true } : { kind: "group", op: "and", negate: true, items: [inner] };
  }
  if (e.kind === "binary" && (e.op === "and" || e.op === "or")) {
    const items = flatten(e, e.op).map((x) => fromAst(x, depth + 1));
    if (items.some((x) => x === null)) return null;
    return { kind: "group", op: e.op, items: items as Condition[] };
  }
  if (e.kind === "binary" && e.op in OPS && e.left.kind === "field") {
    if (e.right.kind === "null" && (e.op === "==" || e.op === "!=")) return { kind: "compare", field: e.left.name, ...(e.left.qualifier ? { qualifier: e.left.qualifier } : {}), op: e.op === "==" ? "empty" : "notEmpty" };
    const value = operandOf(e.right);
    if (!value) return null;
    return { kind: "compare", field: e.left.name, ...(e.left.qualifier ? { qualifier: e.left.qualifier } : {}), op: e.op as CompareOp, value };
  }
  return null;
}

/** The tree for an expression, always as a top-level group. Null when the expression uses something the builder cannot show. */
export function fromExpression(text: string): Group | null {
  const parsed = parseExpression(text);
  if (!parsed.ok) return null;
  const tree = fromAst(parsed.ast, 0);
  if (!tree) return null;
  return tree.kind === "group" ? tree : { kind: "group", op: "and", items: [tree] };
}

// ---------- checks ----------

export interface ConditionField {
  /** Expression identifier, qualified when it belongs to a linked record (`departmentBudget.remaining`). */
  key: string;
  label: string;
  fieldType: Field["fieldType"] | "boolean-namespace";
  enumValues?: string[];
}

/** The fields a builder can offer for an entity: its own, then those of records it links to through a foreign key. */
export function conditionFields(entity: Entity, entities: readonly Entity[]): ConditionField[] {
  const own: ConditionField[] = entity.fields.map((f) => ({ key: fieldIdentifier(f.name), label: f.name, fieldType: f.fieldType, ...(f.enumValues ? { enumValues: f.enumValues } : {}) }));
  const linked: ConditionField[] = [];
  for (const f of entity.fields) {
    if (!f.foreignKey) continue;
    const target = entities.find((e) => e.id === f.foreignKey?.entityId);
    if (!target) continue;
    const q = fieldIdentifier(target.name);
    for (const g of target.fields) linked.push({ key: `${q}.${fieldIdentifier(g.name)}`, label: `${target.name}.${g.name}`, fieldType: g.fieldType, ...(g.enumValues ? { enumValues: g.enumValues } : {}) });
  }
  return [...own, ...linked];
}

const NUMERIC = new Set(["integer", "decimal", "currency"]);
const kindOf = (t: ConditionField["fieldType"]): "number" | "string" | "boolean" | "date" =>
  NUMERIC.has(t) ? "number" : t === "boolean" || t === "boolean-namespace" ? "boolean" : t === "date" || t === "datetime" ? "date" : "string";

export interface ConditionProblem {
  /** Path in the tree, such as `0.2` for the third item of the first group. */
  at: string;
  message: string;
}

/** Type and shape problems in a tree, before anything is saved. Empty means the tree prints to a well-typed expression. */
export function checkConditions(tree: Group, fields: readonly ConditionField[]): ConditionProblem[] {
  const out: ConditionProblem[] = [];
  const byKey = new Map(fields.map((f) => [f.key, f]));
  let count = 0;
  const walk = (c: Condition, at: string, depth: number) => {
    if (c.kind === "group") {
      if (depth > MAX_GROUP_DEPTH) out.push({ at, message: `Groups can be nested at most ${MAX_GROUP_DEPTH} deep.` });
      if (c.items.length === 0) out.push({ at, message: "This group has no condition." });
      c.items.forEach((x, i) => walk(x, at === "" ? String(i) : `${at}.${i}`, depth + 1));
      return;
    }
    count++;
    const subject = byKey.get(c.qualifier ? `${c.qualifier}.${c.field}` : c.field);
    if (!subject) return void out.push({ at, message: `"${c.qualifier ? `${c.qualifier}.` : ""}${c.field}" is not a field this rule can read.` });
    if (c.op === "empty" || c.op === "notEmpty") return;
    if (!c.value) return void out.push({ at, message: `Enter a value to compare ${subject.label} with.` });
    const want = kindOf(subject.fieldType);
    if (c.value.kind === "field") {
      const other = byKey.get(c.value.qualifier ? `${c.value.qualifier}.${c.value.name}` : c.value.name);
      if (!other) return void out.push({ at, message: `"${c.value.name}" is not a field this rule can read.` });
      if (kindOf(other.fieldType) !== want) out.push({ at, message: `${subject.label} (${want}) cannot be compared with ${other.label} (${kindOf(other.fieldType)}).` });
      return;
    }
    if (c.value.kind !== want) return void out.push({ at, message: `${subject.label} holds a ${want}; the value is a ${c.value.kind}.` });
    if (c.value.kind === "number" && !/^-?\d+(\.\d+)?$/.test(c.value.value.trim())) out.push({ at, message: `"${c.value.value}" is not a number. Use digits and a point, such as 500000 or 12.5.` });
    if (c.value.kind === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(c.value.value.trim())) out.push({ at, message: `"${c.value.value}" is not a date in the form 2026-01-31.` });
    if (want === "boolean" && c.op !== "==" && c.op !== "!=") out.push({ at, message: `${subject.label} is yes or no, so it can only be equal or not equal.` });
    if (want === "string" && subject.enumValues && c.value.kind === "string" && !subject.enumValues.includes(c.value.value)) out.push({ at, message: `"${c.value.value}" is not one of the values of ${subject.label}: ${subject.enumValues.slice(0, 8).join(", ")}.` });
  };
  walk(tree, "", 0);
  if (count > MAX_CONDITIONS) out.push({ at: "", message: `A rule can have at most ${MAX_CONDITIONS} conditions.` });
  if (count === 0) out.push({ at: "", message: "Add at least one condition." });
  const stringFields = new Set(fields.filter((f) => kindOf(f.fieldType) === "string").map((f) => f.key));
  const text = toExpression(tree, stringFields);
  if (text.length > MAX_EXPRESSION_LENGTH) out.push({ at: "", message: `The expression is longer than ${MAX_EXPRESSION_LENGTH} characters.` });
  const parsed = parseExpression(text);
  if (!parsed.ok) out.push({ at: "", message: `${parsed.error.code}: ${parsed.error.message}` });
  else if (astDepth(parsed.ast) > MAX_AST_DEPTH) out.push({ at: "", message: `The expression nests deeper than ${MAX_AST_DEPTH} levels.` });
  return out;
}

/** Fields of a tree whose values are text, for `toExpression`'s handling of "is empty". */
export function stringFieldKeys(fields: readonly ConditionField[]): Set<string> {
  return new Set(fields.filter((f) => kindOf(f.fieldType) === "string").map((f) => f.key));
}
