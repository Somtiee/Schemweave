import { BUILTIN_NAMES, type BinOp, type Expr, MAX_AST_DEPTH, MAX_EXPRESSION_LENGTH, astDepth } from "../expression/ast";
import { parseExpression } from "../expression/parser";
import { printExpression } from "../expression/printer";
import * as D from "../numeric/decimal";
import { camel } from "../schema/ids";
import type { BusinessRule, Entity, Field, RuleDetails, WeaveSpecDocument } from "../weavespec/schema";
import { evaluateExact, isDecimal, toExactContext, type ExactContext, type ExactOutcome } from "./exact";

/**
 * Turning typed rule details into a safe expression, and an expression into a sentence a person can read.
 * An expression is only ever produced by building an AST and printing it, then re-parsing the printed text with the
 * safe parser. Nothing here evaluates text as code.
 */

const RESERVED = new Set<string>(["and", "or", "not", "in", "true", "false", "null", "now", "__proto__", "constructor", "prototype", ...BUILTIN_NAMES]);

/** The name a field has inside an expression: camelCase of its words, always a valid identifier. */
export function fieldIdentifier(name: string): string {
  let id = camel(name).replace(/[^A-Za-z0-9_]/g, "");
  if (id === "") id = "field";
  if (/^[0-9]/.test(id)) id = `_${id}`;
  if (RESERVED.has(id)) id = `${id}_`;
  return id.slice(0, 64);
}

/** Qualifiers that name a context namespace instead of an entity field. */
export const CONTEXT_QUALIFIERS: ReadonlySet<string> = new Set(["event", "rec", "approvals", "documents", "steps", "actor"]);

export interface BuildInput {
  kind: RuleDetails["kind"];
  /** The expression identifier of the target field (or, for namespaced kinds, the key). */
  field: string;
  operator?: RuleDetails["operator"];
  value?: string;
  role?: string;
  actionValue?: string;
  fieldType?: Field["fieldType"];
}

export type BuildResult = { ok: true; expression: string; ast: Expr } | { ok: false; message: string };

const fieldNode = (name: string, qualifier?: string): Expr => (qualifier ? { kind: "field", name, qualifier } : { kind: "field", name });
const bin = (op: BinOp, left: Expr, right: Expr): Expr => ({ kind: "binary", op, left, right });
const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/;

function numberNode(text: string): Expr | null {
  const d = D.parseDecimal(text.trim());
  if (!d) return null;
  const negative = d.units < 0n;
  const abs = D.toString(D.abs(d));
  const n = Number(abs);
  const back = D.fromNumber(n);
  // The literal must survive the trip through a JS number without changing, or it is not exact.
  if (!back || D.cmp(back, D.abs(d)) !== 0) return null;
  const node: Expr = { kind: "number", value: n };
  return negative ? { kind: "unary", op: "-", operand: node } : node;
}

function finish(ast: Expr): BuildResult {
  if (astDepth(ast) > MAX_AST_DEPTH) return { ok: false, message: "the expression is nested too deeply" };
  const expression = printExpression(ast);
  if (expression.length > MAX_EXPRESSION_LENGTH) return { ok: false, message: "the expression is longer than 2,000 characters" };
  const parsed = parseExpression(expression);
  if (!parsed.ok) return { ok: false, message: `the generated expression does not parse: ${parsed.error.message}` };
  if (printExpression(parsed.ast) !== expression) return { ok: false, message: "the generated expression does not round-trip" };
  return { ok: true, expression, ast: parsed.ast };
}

export const roleKey = (role: string): string => camel(role);

/** Builds the canonical expression for typed details. The reverse of explaining it. */
export function buildExpression(input: BuildInput): BuildResult {
  const { kind } = input;
  switch (kind) {
    case "threshold-approval":
    case "limit":
    case "inventory-limit":
    case "budget-limit": {
      if (!input.operator || !["<", "<=", ">", ">=", "==", "!="].includes(input.operator)) return { ok: false, message: "a comparison operator is needed" };
      const n = numberNode(input.value ?? "");
      if (!n) return { ok: false, message: "the value is not an exact number with at most 15 significant digits" };
      return finish(bin(input.operator as BinOp, fieldNode(input.field), n));
    }
    case "approval":
      return finish(bin("==", fieldNode(roleKey(input.role ?? input.field), "approvals"), { kind: "boolean", value: true }));
    case "required-document":
      if (input.operator && input.operator !== "required") {
        const n = numberNode(input.value ?? "");
        if (!n) return { ok: false, message: "the value is not an exact number with at most 15 significant digits" };
        return finish(bin(input.operator as BinOp, fieldNode(input.field), n));
      }
      return finish(bin("==", fieldNode(input.field, "documents"), { kind: "boolean", value: true }));
    case "role-responsibility":
      return finish(bin("==", fieldNode("role", "actor"), { kind: "string", value: (input.role ?? "").slice(0, 64) }));
    case "date-window": {
      const n = numberNode(input.value ?? "");
      if (!n || n.kind !== "number" || !Number.isInteger(n.value)) return { ok: false, message: "the number of days must be a whole number" };
      return finish(bin(input.operator === "<" ? "<" : "<=", { kind: "call", name: "daysBetween", args: [fieldNode(input.field), fieldNode("now")] }, n));
    }
    case "date-bound": {
      const m = isoDate.exec(input.value ?? "");
      if (!m || !input.operator || !["<", "<=", ">", ">="].includes(input.operator)) return { ok: false, message: "a date written YYYY-MM-DD and a comparison are needed" };
      const parsed = parseExpression(`@${input.value}`);
      if (!parsed.ok) return { ok: false, message: "the date is not a valid calendar date" };
      return finish(bin(input.operator as BinOp, fieldNode(input.field), parsed.ast));
    }
    case "enumeration": {
      const items = (input.value ?? "").split("|").filter((v) => v !== "");
      if (items.length < 2) return { ok: false, message: "an enumeration needs at least two values" };
      if (items.some((v) => v.length > 200)) return { ok: false, message: "a value is too long" };
      return finish(bin("in", fieldNode(input.field), { kind: "list", items: items.map((v): Expr => ({ kind: "string", value: v })) }));
    }
    case "required-field": {
      const present = bin("!=", fieldNode(input.field), { kind: "null" });
      if (input.fieldType === undefined || input.fieldType === "string" || input.fieldType === "enum") {
        return finish(bin("and", present, bin("!=", fieldNode(input.field), { kind: "string", value: "" })));
      }
      return finish(present);
    }
    case "status-change":
      return finish(bin("==", fieldNode(input.field), { kind: "string", value: (input.value ?? "").slice(0, 100) }));
    case "sequence":
      return finish(bin("==", fieldNode(input.field, "steps"), { kind: "boolean", value: true }));
    default:
      return { ok: false, message: "this kind of rule is written by hand" };
  }
}

const OP_WORDS: Record<string, string> = {
  "==": "equals",
  "!=": "does not equal",
  "<": "is less than",
  "<=": "is at most",
  ">": "is greater than",
  ">=": "is at least",
  in: "is one of",
  and: "and",
  or: "or",
  "+": "plus",
  "-": "minus",
  "*": "times",
  "/": "divided by",
  "%": "modulo",
};

function literal(e: Expr): string {
  switch (e.kind) {
    case "string":
      return `"${e.value}"`;
    case "number":
      return String(e.value);
    case "boolean":
      return e.value ? "true" : "false";
    case "null":
      return "empty";
    case "date":
      return e.iso;
    case "field":
      return e.qualifier ? `${e.qualifier}.${e.name}` : e.name;
    case "list":
      return `[${e.items.map(literal).join(", ")}]`;
    default:
      return clauseOf(e);
  }
}

function clauseOf(e: Expr): string {
  switch (e.kind) {
    case "unary":
      return e.op === "not" ? `not (${clauseOf(e.operand)})` : `-${literal(e.operand)}`;
    case "binary": {
      if (e.op === "==" && e.right.kind === "boolean" && e.right.value) return `${literal(e.left)} is true`;
      if (e.op === "!=" && e.right.kind === "null") return `${literal(e.left)} is present`;
      if (e.op === "!=" && e.right.kind === "string" && e.right.value === "") return `${literal(e.left)} is not blank`;
      const word = OP_WORDS[e.op] ?? e.op;
      const sub = (x: Expr) => (x.kind === "binary" && (x.op === "and" || x.op === "or") ? `(${clauseOf(x)})` : x.kind === "binary" ? clauseOf(x) : literal(x));
      return `${sub(e.left)} ${word} ${sub(e.right)}`;
    }
    case "call": {
      if (e.name === "daysBetween" && e.args.length === 2) return `the number of days from ${literal(e.args[0] as Expr)} to ${literal(e.args[1] as Expr)}`;
      return `${e.name}(${e.args.map(literal).join(", ")})`;
    }
    default:
      return literal(e);
  }
}

/** One sentence generated from the expression: every field, comparison and literal it uses appears in it (Requirement 16.2). */
export function explainExpression(ast: Expr): string {
  return `${clauseOf(ast)}.`.replace(/^./, (c) => c.toUpperCase());
}

export function referencedFields(ast: Expr): Array<{ name: string; qualifier?: string }> {
  const out: Array<{ name: string; qualifier?: string }> = [];
  const walk = (e: Expr) => {
    switch (e.kind) {
      case "field":
        out.push(e.qualifier ? { name: e.name, qualifier: e.qualifier } : { name: e.name });
        break;
      case "unary":
        walk(e.operand);
        break;
      case "binary":
        walk(e.left);
        walk(e.right);
        break;
      case "list":
        e.items.forEach(walk);
        break;
      case "call":
        e.args.forEach(walk);
        break;
      default:
        break;
    }
  };
  walk(ast);
  return out;
}

const ACTION_WORDS: Record<RuleDetails["action"], string> = {
  "require-approval": "require approval",
  "require-document": "require a document",
  reject: "reject the record",
  validate: "check the value",
  "set-status": "set the status",
  perform: "assign the work",
  "complete-first": "finish the earlier step first",
};

/** The condition sentence, followed by what the rule does with it. Still one sentence. */
export function explainRule(rule: BusinessRule): string {
  const parsed = parseExpression(rule.expression);
  const body = parsed.ok ? clauseOf(parsed.ast) : `the expression "${rule.expression}" (it does not parse)`;
  const d = rule.details;
  const subject = body.charAt(0).toUpperCase() + body.slice(1);
  if (!d) return `${subject}.`;
  if (d.mode === "constraint") return `${subject} for a record to be valid.`;
  const role = d.requiredRole ? ` by ${d.requiredRole}` : "";
  const value = d.actionValue ? ` (${d.actionValue})` : "";
  return `When ${body}, ${ACTION_WORDS[d.action]}${role}${value}.`;
}

export interface CompiledRule {
  rule: BusinessRule;
  ast: Expr;
  references: Array<{ name: string; qualifier?: string }>;
}

export function compileRule(rule: BusinessRule): { ok: true; compiled: CompiledRule } | { ok: false; message: string } {
  const parsed = parseExpression(rule.expression);
  if (!parsed.ok) return { ok: false, message: `${parsed.error.code} at line ${parsed.error.line}, column ${parsed.error.column}: ${parsed.error.message}` };
  return { ok: true, compiled: { rule, ast: parsed.ast, references: referencedFields(parsed.ast) } };
}

export type RuleOutcome =
  | { ok: true; ruleId: string; mode: "constraint" | "trigger"; result: boolean; violated: boolean; triggered: boolean; action?: RuleDetails["action"]; requiredRole?: string }
  | { ok: false; ruleId: string; code: string; message: string };

const NUMERIC = new Set(["integer", "decimal", "currency"]);

/** The exact context for evaluating a rule against a record of an entity: fields under their expression identifiers. */
export function contextForRecord(entity: Entity, record: Record<string, unknown>, now?: string, extra: Record<string, Record<string, unknown>> = {}): ExactContext {
  const flat: Record<string, unknown> = {};
  const numeric = new Set<string>();
  for (const f of entity.fields) {
    const id = fieldIdentifier(f.name);
    if (Object.prototype.hasOwnProperty.call(record, f.name)) flat[id] = record[f.name];
    else if (Object.prototype.hasOwnProperty.call(record, id)) flat[id] = record[id];
    if (NUMERIC.has(f.fieldType)) numeric.add(id);
  }
  for (const [ns, values] of Object.entries(extra)) flat[ns] = values;
  return toExactContext(flat, numeric, now);
}

/** Rules that may run: approved, parseable, and (when critical) explicitly acknowledged. Candidates and rejected rules never run. */
export function executableRules(doc: WeaveSpecDocument): BusinessRule[] {
  return doc.businessRules.filter((r) => r.status === "approved" && (r.details?.critical !== true || r.details.approval?.criticalAcknowledged === true));
}

export function evaluateRule(rule: BusinessRule, ctx: ExactContext): RuleOutcome {
  const compiled = compileRule(rule);
  if (!compiled.ok) return { ok: false, ruleId: rule.id, code: "INVALID_EXPRESSION", message: compiled.message };
  const out: ExactOutcome = evaluateExact(compiled.compiled.ast, ctx);
  if (!out.ok) return { ok: false, ruleId: rule.id, code: out.code, message: out.message };
  if (typeof out.value !== "boolean") return { ok: false, ruleId: rule.id, code: "TYPE_MISMATCH", message: "a rule must evaluate to true or false" };
  const mode = rule.details?.mode ?? "constraint";
  const base = { ok: true as const, ruleId: rule.id, mode, result: out.value };
  if (mode === "trigger") {
    return { ...base, violated: false, triggered: out.value, ...(rule.details ? { action: rule.details.action } : {}), ...(rule.details?.requiredRole ? { requiredRole: rule.details.requiredRole } : {}) };
  }
  return { ...base, violated: !out.value, triggered: false };
}

/** Runs every executable rule. A rule that cannot be evaluated is reported, never skipped silently. */
export function evaluateApprovedRules(doc: WeaveSpecDocument, entity: Entity, record: Record<string, unknown>, now?: string, extra: Record<string, Record<string, unknown>> = {}): RuleOutcome[] {
  const ctx = contextForRecord(entity, record, now, extra);
  return executableRules(doc)
    .filter((r) => !r.details?.entityId || r.details.entityId === entity.id)
    .map((r) => evaluateRule(r, ctx));
}

export { isDecimal };
