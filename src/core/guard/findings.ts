import { parseExpression } from "../expression/parser";
import type { Expr } from "../expression/ast";
import * as D from "../numeric/decimal";
import { CODES } from "../registry/codes";
import { CONTEXT_QUALIFIERS, fieldIdentifier, referencedFields } from "../rules/compile";
import { workflowFindings } from "../flow/analyze";
import { normalizeName } from "../schema/ids";
import { validateFieldValue } from "../schema/validateValue";
import type { BusinessRule, Entity, Field, WeaveSpecDocument } from "../weavespec/schema";
import { sortIssues, type ValidationIssue } from "../weavespec/validate";

/**
 * WeaveGuard findings: the shared Validation_Issue plus the identifiers it concerns and a suggested resolution.
 * Analyzers return only the issues (Requirement 24.1); the findings carry the extra information the Guard page uses.
 * Everything here is pure and deterministic: the same document gives the same findings in the same order.
 */

export type GuardFix =
  | { kind: "addRole"; name: string }
  | { kind: "open"; page: "rules" | "schema" | "trace" | "workflow"; id: string };

export interface GuardFinding {
  issue: ValidationIssue;
  /** Identifiers of the rules, entities or fields this finding is about. */
  subjectIds: string[];
  suggestion: string;
  fix?: GuardFix;
}

const MAX_PAIR_RULES = 300;

const finding = (code: string, severity: ValidationIssue["severity"], path: string, message: string, subjectIds: string[], suggestion: string, fix?: GuardFix): GuardFinding => ({
  issue: { code, severity, path, message },
  subjectIds,
  suggestion,
  ...(fix ? { fix } : {}),
});

function distance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 4) return 99;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min((prev[j] as number) + 1, (cur[j - 1] as number) + 1, (prev[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n] as number;
}

/** The closest field names to a missing one, best first, at most three. */
export function closestFields(doc: WeaveSpecDocument, name: string): string[] {
  const target = name.toLowerCase();
  const all = doc.entities.flatMap((e) => e.fields.map((f) => ({ label: `${e.name}.${f.name}`, id: fieldIdentifier(f.name).toLowerCase() })));
  // Only a near spelling counts. Two names that merely share a common word ("order") are not the same field.
  const limit = Math.max(2, Math.floor(target.length / 4));
  const scored = all.map((f) => ({ f, d: distance(target, f.id) }));
  return scored
    .filter((s) => s.d <= limit)
    .sort((a, b) => a.d - b.d || a.f.label.localeCompare(b.f.label))
    .slice(0, 3)
    .map((s) => s.f.label);
}

// ---------- duplicates ----------

export function duplicateNameFindings(doc: WeaveSpecDocument): GuardFinding[] {
  const out: GuardFinding[] = [];
  const seen = new Map<string, number>();
  doc.entities.forEach((e, i) => {
    const key = e.name.trim().toLowerCase();
    if (seen.has(key)) out.push(finding(CODES.DUPLICATE_NAME, "error", `entities[${i}].name`, `entity name "${e.name}" is used by more than one entity`, [e.id], "Rename one of the entities so each name is different, or merge them if they describe the same thing.", { kind: "open", page: "schema", id: e.id }));
    else seen.set(key, i);
    const fields = new Map<string, number>();
    e.fields.forEach((f, j) => {
      const fk = f.name.trim().toLowerCase();
      if (fields.has(fk)) out.push(finding(CODES.DUPLICATE_NAME, "error", `entities[${i}].fields[${j}].name`, `field name "${f.name}" is used twice in entity "${e.name}"`, [e.id, f.id], "Rename one of the fields.", { kind: "open", page: "schema", id: e.id }));
      else fields.set(fk, j);
    });
  });
  const roles = new Map<string, number>();
  doc.roles.forEach((r, i) => {
    const key = r.name.trim().toLowerCase();
    if (roles.has(key)) out.push(finding(CODES.DUPLICATE_NAME, "error", `roles[${i}].name`, `role name "${r.name}" is used by more than one role`, [r.id], "Remove or rename the repeated role.", { kind: "open", page: "rules", id: r.id }));
    else roles.set(key, i);
  });
  return out;
}

// ---------- rule references and types ----------

interface FieldRef {
  entity?: Entity;
  field: Field;
}

function findFields(doc: WeaveSpecDocument, rule: BusinessRule, name: string, qualifier?: string): FieldRef[] {
  const wanted = name.toLowerCase();
  const scope = rule.details?.entityId ? doc.entities.filter((e) => e.id === rule.details?.entityId) : doc.entities;
  const out: FieldRef[] = [];
  for (const e of scope) {
    if (qualifier && fieldIdentifier(e.name).toLowerCase() !== qualifier.toLowerCase() && normalizeName(e.name) !== normalizeName(qualifier)) continue;
    for (const f of e.fields) if (fieldIdentifier(f.name).toLowerCase() === wanted || f.name.toLowerCase() === wanted) out.push({ entity: e, field: f });
  }
  return out;
}

type Lit = "number" | "string" | "boolean" | "date";
const FIELD_LIT: Record<Field["fieldType"], Lit | null> = { string: "string", enum: "string", integer: "number", decimal: "number", currency: "number", boolean: "boolean", date: "date", datetime: "date", reference: null };

function literalKind(e: Expr): Lit | null {
  if (e.kind === "number") return "number";
  if (e.kind === "string") return "string";
  if (e.kind === "boolean") return "boolean";
  if (e.kind === "date") return "date";
  if (e.kind === "unary" && e.op === "-" && e.operand.kind === "number") return "number";
  return null;
}

function typeFindings(doc: WeaveSpecDocument, rule: BusinessRule, ruleIndex: number, ast: Expr): GuardFinding[] {
  const out: GuardFinding[] = [];
  const path = `businessRules[${ruleIndex}].expression`;
  const check = (e: Expr) => {
    if (e.kind === "binary") {
      const cmp = ["==", "!=", "<", "<=", ">", ">="].includes(e.op);
      if (cmp) {
        for (const [a, b] of [[e.left, e.right], [e.right, e.left]] as Array<[Expr, Expr]>) {
          if (a.kind !== "field" || (a.qualifier && CONTEXT_QUALIFIERS.has(a.qualifier))) continue;
          const lit = literalKind(b);
          if (!lit) continue;
          const refs = findFields(doc, rule, a.name, a.qualifier);
          if (refs.length !== 1) continue;
          const expected = FIELD_LIT[(refs[0] as FieldRef).field.fieldType];
          if (expected && expected !== lit) {
            out.push(finding(CODES.INCOMPATIBLE_FIELD_TYPE, "error", path, `rule "${rule.id}" compares ${(refs[0] as FieldRef).field.name} (${(refs[0] as FieldRef).field.fieldType}) with a ${lit}`, [rule.id, (refs[0] as FieldRef).field.id], `Change the value to a ${expected}, or change the type of ${(refs[0] as FieldRef).field.name}.`, { kind: "open", page: "rules", id: rule.id }));
          }
        }
      }
      if (e.op === "in" && e.left.kind === "field" && e.right.kind === "list") {
        const refs = findFields(doc, rule, e.left.name, e.left.qualifier);
        const f = refs.length === 1 ? (refs[0] as FieldRef).field : null;
        if (f && f.fieldType === "enum" && f.enumValues) {
          const bad = e.right.items.filter((i) => i.kind === "string" && !f.enumValues?.includes(i.value));
          if (bad.length > 0) out.push(finding(CODES.INCOMPATIBLE_FIELD_TYPE, "error", path, `rule "${rule.id}" lists values that ${f.name} does not allow: ${bad.map((b) => (b.kind === "string" ? b.value : "")).join(", ")}`, [rule.id, f.id], `Use only the values ${f.enumValues.join(", ")}, or add the new values to ${f.name}.`, { kind: "open", page: "rules", id: rule.id }));
        }
      }
      check(e.left);
      check(e.right);
    } else if (e.kind === "unary") check(e.operand);
    else if (e.kind === "call") {
      if (e.name === "daysBetween") {
        for (const a of e.args) {
          if (a.kind !== "field" || a.name === "now") continue;
          const refs = findFields(doc, rule, a.name, a.qualifier);
          if (refs.length === 1 && FIELD_LIT[(refs[0] as FieldRef).field.fieldType] !== "date") {
            out.push(finding(CODES.INCOMPATIBLE_FIELD_TYPE, "error", path, `rule "${rule.id}" counts days from ${(refs[0] as FieldRef).field.name}, which is a ${(refs[0] as FieldRef).field.fieldType}, not a date`, [rule.id, (refs[0] as FieldRef).field.id], "Use a date field, or change the field type to date.", { kind: "open", page: "rules", id: rule.id }));
          }
        }
      }
      e.args.forEach(check);
    } else if (e.kind === "list") e.items.forEach(check);
  };
  check(ast);
  return out;
}

export function ruleReferenceFindings(doc: WeaveSpecDocument): GuardFinding[] {
  const out: GuardFinding[] = [];
  doc.businessRules.forEach((rule, i) => {
    if (rule.status === "rejected") return;
    const parsed = parseExpression(rule.expression);
    if (!parsed.ok) return;
    const path = `businessRules[${i}].expression`;
    const missing = new Set<string>();
    for (const ref of referencedFields(parsed.ast)) {
      if (ref.qualifier === undefined && (ref.name === "now" || ref.name === "state")) continue;
      if (ref.qualifier !== undefined && CONTEXT_QUALIFIERS.has(ref.qualifier)) continue;
      const hits = findFields(doc, rule, ref.name, ref.qualifier);
      if (hits.length === 0) missing.add(ref.qualifier ? `${ref.qualifier}.${ref.name}` : ref.name);
    }
    for (const name of [...missing].sort()) {
      const near = closestFields(doc, name.split(".").pop() ?? name);
      // The rule remembers the field it was linked to, so a rename can be named exactly instead of guessed.
      const linked = rule.details?.fieldId ? doc.entities.flatMap((e) => e.fields.map((f) => ({ e, f }))).find((x) => x.f.id === rule.details?.fieldId) : undefined;
      const hint = linked
        ? ` This rule was linked to ${linked.e.name}.${linked.f.name}, so that field was probably renamed. Correct the rule to read it.`
        : rule.details?.fieldId
          ? " The field this rule was linked to no longer exists."
          : near.length > 0
            ? ` Did you mean ${near.join(" or ")}?`
            : "";
      if (rule.status === "approved") {
        out.push(finding(CODES.INVALID_FIELD_REFERENCE, "error", path, `approved rule "${rule.id}" reads "${name}", which no entity defines`, [rule.id], `Correct the rule to read an existing field, or add the field.${hint}`, { kind: "open", page: "rules", id: rule.id }));
      } else {
        out.push(finding(CODES.UNRESOLVED_RULE_FIELD, "warning", path, `candidate rule "${rule.id}" reads "${name}", which no entity defines yet`, [rule.id], `Choose the field this rule is about before approving it.${hint}`, { kind: "open", page: "rules", id: rule.id }));
      }
    }
    out.push(...typeFindings(doc, rule, i, parsed.ast));
  });
  return out;
}

// ---------- relationships and keys ----------

export function relationshipFindings(doc: WeaveSpecDocument): GuardFinding[] {
  const out: GuardFinding[] = [];
  const byId = new Map(doc.entities.map((e) => [e.id, e]));
  doc.entities.forEach((e, i) =>
    e.fields.forEach((f, j) => {
      if (!f.foreignKey) return;
      const target = byId.get(f.foreignKey.entityId);
      if (!target) return;
      const path = `entities[${i}].fields[${j}]`;
      const keys = target.fields.filter((k) => k.isPrimaryKey);
      if (f.foreignKey.fieldId !== undefined) {
        const key = target.fields.find((k) => k.id === f.foreignKey?.fieldId);
        if (key && !key.isPrimaryKey && key.unique !== true) {
          out.push(finding(CODES.BROKEN_RELATIONSHIP, "warning", path, `${e.name}.${f.name} points at ${target.name}.${key.name}, which is neither a primary key nor unique`, [e.id, f.id], `Point the foreign key at ${keys.map((k) => k.name).join(" or ") || "a primary key"} of ${target.name}.`, { kind: "open", page: "schema", id: e.id }));
        }
        if (key && f.fieldType !== "reference" && f.fieldType !== key.fieldType) {
          out.push(finding(CODES.INCOMPATIBLE_FIELD_TYPE, "error", path, `${e.name}.${f.name} is a ${f.fieldType} but the key ${target.name}.${key.name} is a ${key.fieldType}`, [e.id, f.id, key.id], `Make ${f.name} a ${key.fieldType}, or mark it as a reference.`, { kind: "open", page: "schema", id: e.id }));
        }
      } else if (keys.length === 1 && f.fieldType !== "reference" && f.fieldType !== (keys[0] as Field).fieldType) {
        out.push(finding(CODES.INCOMPATIBLE_FIELD_TYPE, "error", path, `${e.name}.${f.name} is a ${f.fieldType} but the key of ${target.name} is a ${(keys[0] as Field).fieldType}`, [e.id, f.id], `Make ${f.name} a ${(keys[0] as Field).fieldType}, or mark it as a reference.`, { kind: "open", page: "schema", id: e.id }));
      }
    }),
  );
  doc.relationships.forEach((r, i) => {
    const from = byId.get(r.fromEntityId);
    const to = byId.get(r.toEntityId);
    if (!from || !to || r.cardinality === "many-to-many") return;
    const implemented = to.fields.some((f) => f.foreignKey?.entityId === from.id) || from.fields.some((f) => f.foreignKey?.entityId === to.id);
    if (!implemented) {
      out.push(finding(CODES.BROKEN_RELATIONSHIP, "warning", `relationships[${i}]`, `no field of ${to.name} (or ${from.name}) is a foreign key for the relationship ${from.name} to ${to.name}`, [r.id, from.id, to.id], `Mark a field of ${to.name} as a foreign key to ${from.name}, or remove the relationship.`, { kind: "open", page: "schema", id: to.id }));
    }
  });
  return out;
}

// ---------- roles ----------

export function roleFindings(doc: WeaveSpecDocument): GuardFinding[] {
  const known = new Set(doc.roles.map((r) => r.name.trim().toLowerCase()));
  const out: GuardFinding[] = [];
  doc.businessRules.forEach((rule, i) => {
    const role = rule.details?.requiredRole;
    if (!role || rule.status === "rejected" || known.has(role.trim().toLowerCase())) return;
    out.push(finding(CODES.MISSING_ROLE, "warning", `businessRules[${i}].details.requiredRole`, `rule "${rule.id}" names the role "${role}", which the project does not define`, [rule.id], `Add the role "${role}", or correct the rule.`, { kind: "open", page: "rules", id: rule.id }));
  });
  return out;
}

// ---------- critical acknowledgement ----------

export function criticalFindings(doc: WeaveSpecDocument): GuardFinding[] {
  const out: GuardFinding[] = [];
  doc.businessRules.forEach((rule, i) => {
    if (rule.status === "approved" && rule.details?.critical === true && rule.details.approval?.criticalAcknowledged !== true) {
      out.push(finding(CODES.CRITICAL_RULE_NOT_ACKNOWLEDGED, "error", `businessRules[${i}]`, `critical rule "${rule.id}" is marked approved without an explicit acknowledgement, so it is not executable`, [rule.id], "Return the rule to candidate and approve it again with the explicit confirmation.", { kind: "open", page: "rules", id: rule.id }));
    }
  });
  return out;
}

// ---------- conflicts ----------

interface Bound {
  value: D.Decimal;
  inclusive: boolean;
}
interface Constraint {
  rule: BusinessRule;
  index: number;
  key: string;
  label: string;
  lower?: Bound;
  upper?: Bound;
  equals?: D.Decimal;
}

const FLIP: Record<string, string> = { "<": ">", "<=": ">=", ">": "<", ">=": "<=", "==": "==", "!=": "!=" };

function numberOf(e: Expr): D.Decimal | null {
  if (e.kind === "number") return D.fromNumber(e.value);
  if (e.kind === "unary" && e.op === "-" && e.operand.kind === "number") {
    const d = D.fromNumber(e.operand.value);
    return d ? D.neg(d) : null;
  }
  return null;
}

/** Reads `field op number` (either way round). Anything more complex is not analyzed. */
function simpleComparison(ast: Expr): { name: string; qualifier?: string; op: string; value: D.Decimal } | null {
  if (ast.kind !== "binary" || !["<", "<=", ">", ">=", "=="].includes(ast.op)) return null;
  const n = numberOf(ast.right);
  if (ast.left.kind === "field" && n) return { name: ast.left.name, ...(ast.left.qualifier ? { qualifier: ast.left.qualifier } : {}), op: ast.op, value: n };
  const m = numberOf(ast.left);
  if (ast.right.kind === "field" && m) return { name: ast.right.name, ...(ast.right.qualifier ? { qualifier: ast.right.qualifier } : {}), op: FLIP[ast.op] as string, value: m };
  return null;
}

function boundOf(rule: BusinessRule, index: number, c: { name: string; qualifier?: string; op: string; value: D.Decimal }): Constraint {
  const key = `${c.qualifier ?? ""}.${c.name.toLowerCase()}`;
  const out: Constraint = { rule, index, key, label: c.qualifier ? `${c.qualifier}.${c.name}` : c.name };
  if (c.op === ">" || c.op === ">=") out.lower = { value: c.value, inclusive: c.op === ">=" };
  else if (c.op === "<" || c.op === "<=") out.upper = { value: c.value, inclusive: c.op === "<=" };
  else out.equals = c.value;
  return out;
}

/** The comparisons of a conjunction (`a and b and c`). Null when any part is not a `field op number` comparison. */
function conjuncts(ast: Expr): Array<{ name: string; qualifier?: string; op: string; value: D.Decimal }> | null {
  if (ast.kind === "binary" && ast.op === "and") {
    const l = conjuncts(ast.left);
    const r = conjuncts(ast.right);
    return l && r ? [...l, ...r] : null;
  }
  const c = simpleComparison(ast);
  return c ? [c] : null;
}

const isConstraintRule = (rule: BusinessRule): boolean => !rule.details || rule.details.mode === "constraint";

/**
 * The bounds a constraint rule puts on each field. A rule that is a conjunction of `field op number` comparisons gives
 * one bound per comparison. `analyzable` is false when the rule uses anything else (or, not, a function, two fields),
 * so the conflict analysis cannot decide it (Requirement 24.7).
 */
function constraintsOf(rule: BusinessRule, index: number): { analyzable: boolean; bounds: Constraint[]; fields: string[] } | null {
  if (!isConstraintRule(rule)) return null;
  const parsed = parseExpression(rule.expression);
  if (!parsed.ok) return null;
  const parts = conjuncts(parsed.ast);
  const fields = [...new Set(referencedFields(parsed.ast).filter((f) => f.name !== "now").map((f) => `${f.qualifier ?? ""}.${f.name.toLowerCase()}`))];
  return parts ? { analyzable: true, bounds: parts.map((c) => boundOf(rule, index, c)), fields } : { analyzable: false, bounds: [], fields };
}

function satisfiable(a: Constraint, b: Constraint): boolean {
  const lowers = [a.lower, b.lower].filter((x): x is Bound => !!x);
  const uppers = [a.upper, b.upper].filter((x): x is Bound => !!x);
  const eqs = [a.equals, b.equals].filter((x): x is D.Decimal => !!x);
  if (eqs.length === 2 && D.cmp(eqs[0] as D.Decimal, eqs[1] as D.Decimal) !== 0) return false;
  const lower = lowers.reduce<Bound | undefined>((best, x) => (!best || D.cmp(x.value, best.value) > 0 || (D.cmp(x.value, best.value) === 0 && !x.inclusive) ? x : best), undefined);
  const upper = uppers.reduce<Bound | undefined>((best, x) => (!best || D.cmp(x.value, best.value) < 0 || (D.cmp(x.value, best.value) === 0 && !x.inclusive) ? x : best), undefined);
  if (eqs.length > 0) {
    const e = eqs[0] as D.Decimal;
    if (lower && (D.cmp(e, lower.value) < 0 || (D.cmp(e, lower.value) === 0 && !lower.inclusive))) return false;
    if (upper && (D.cmp(e, upper.value) > 0 || (D.cmp(e, upper.value) === 0 && !upper.inclusive))) return false;
    return true;
  }
  if (lower && upper) {
    const c = D.cmp(lower.value, upper.value);
    if (c > 0) return false;
    if (c === 0 && !(lower.inclusive && upper.inclusive)) return false;
  }
  return true;
}

export function conflictFindings(doc: WeaveSpecDocument): GuardFinding[] {
  const out: GuardFinding[] = [];
  const rules = doc.businessRules.map((r, i) => ({ r, i })).filter((x) => x.r.status !== "rejected").slice(0, MAX_PAIR_RULES);
  const analyzed = rules.flatMap((x) => {
    const c = constraintsOf(x.r, x.i);
    return c ? [{ rule: x.r, index: x.i, ...c }] : [];
  });
  for (let a = 0; a < analyzed.length; a++) {
    for (let b = a + 1; b < analyzed.length; b++) {
      const p = analyzed[a] as (typeof analyzed)[number];
      const q = analyzed[b] as (typeof analyzed)[number];
      const shared = p.fields.filter((f) => q.fields.includes(f));
      if (shared.length === 0) continue;
      if (!p.analyzable || !q.analyzable) {
        // Requirement 24.7: the two rules read the same field, but one of them uses a construct this analysis cannot
        // compare. Say so instead of reporting "no conflict", and carry on with every other pair and analyzer.
        const undecided = !p.analyzable ? p.rule : q.rule;
        const label = shared[0]?.replace(/^\./, "") ?? "";
        out.push(finding(CODES.ANALYSIS_INCOMPLETE, "warning", `businessRules[${p.index}]`, `could not decide whether rules "${p.rule.id}" and "${q.rule.id}" conflict on ${label}: rule "${undecided.id}" (${undecided.expression.slice(0, 120)}) uses a construct the conflict analysis cannot compare`, [p.rule.id, q.rule.id], "Check the two rules together in WeaveLab with values at and around each threshold.", { kind: "open", page: "rules", id: undecided.id }));
        continue;
      }
      // Every pair of bounds on the same field must be satisfiable together; one failing field is a conflict.
      const clash = p.bounds.flatMap((x) => q.bounds.filter((y) => y.key === x.key).map((y) => [x, y] as const)).find(([x, y]) => {
        const merged = [...p.bounds.filter((c) => c.key === x.key), ...q.bounds.filter((c) => c.key === y.key)];
        return !merged.every((m, i) => merged.every((n, j) => j <= i || satisfiable(m, n)));
      });
      if (!clash) continue;
      const [x] = clash;
      const both = p.rule.status === "approved" && q.rule.status === "approved";
      const code = both ? CODES.POLICY_CONFLICT : CODES.CANDIDATE_POLICY_CONFLICT;
      out.push(finding(code, both ? "error" : "warning", `businessRules[${p.index}]`, `rules "${p.rule.id}" and "${q.rule.id}" constrain ${x.label} so that no value satisfies both (${p.rule.expression} and ${q.rule.expression})`, [p.rule.id, q.rule.id], `Reject or correct one of the two rules. ${both ? "Both are approved, so return one to candidate first." : "Decide which statement is current before approving either."}`, { kind: "open", page: "rules", id: q.rule.id }));
    }
  }

  // Trigger rules: the same field, action and role at different thresholds, or two roles at one threshold.
  interface Trigger {
    rule: BusinessRule;
    index: number;
    key: string;
    dir: "up" | "down" | "eq";
    value: D.Decimal;
    role: string;
    action: string;
  }
  const triggers: Trigger[] = [];
  for (const { r, i } of rules) {
    if (r.details?.mode !== "trigger") continue;
    const parsed = parseExpression(r.expression);
    if (!parsed.ok) continue;
    const c = simpleComparison(parsed.ast);
    if (!c) continue;
    triggers.push({ rule: r, index: i, key: `${c.qualifier ?? ""}.${c.name.toLowerCase()}`, dir: c.op === ">" || c.op === ">=" ? "up" : c.op === "==" ? "eq" : "down", value: c.value, role: (r.details.requiredRole ?? "").toLowerCase(), action: r.details.action });
  }
  for (let a = 0; a < triggers.length; a++) {
    for (let b = a + 1; b < triggers.length; b++) {
      const x = triggers[a] as Trigger;
      const y = triggers[b] as Trigger;
      if (x.key !== y.key || x.dir !== y.dir || x.action !== y.action) continue;
      const sameValue = D.cmp(x.value, y.value) === 0;
      if (x.role === y.role && sameValue) continue;
      if (x.role !== y.role && !sameValue) continue;
      const message = sameValue
        ? `rules "${x.rule.id}" and "${y.rule.id}" apply at the same threshold but require different roles (${x.rule.details?.requiredRole ?? "none"} and ${y.rule.details?.requiredRole ?? "none"})`
        : `rules "${x.rule.id}" and "${y.rule.id}" set different thresholds (${D.toString(x.value)} and ${D.toString(y.value)}) for the same action by ${x.rule.details?.requiredRole ?? "the same role"}`;
      out.push(finding(CODES.CONFLICTING_THRESHOLD, "warning", `businessRules[${x.index}]`, message, [x.rule.id, y.rule.id], "Keep the rule from the more recent or more authoritative document and reject the other, or correct the threshold.", { kind: "open", page: "rules", id: y.rule.id }));
    }
  }
  return out;
}

// ---------- entry points ----------

export function allFindings(doc: WeaveSpecDocument): GuardFinding[] {
  const list = [
    ...duplicateNameFindings(doc),
    ...ruleReferenceFindings(doc),
    ...relationshipFindings(doc),
    ...roleFindings(doc),
    ...criticalFindings(doc),
    ...conflictFindings(doc),
    ...workflowFindings(doc),
  ];
  const order = new Map(sortIssues(list.map((f) => f.issue)).map((issue, i) => [`${issue.path}|${issue.code}|${issue.message}`, i]));
  return list.sort((a, b) => (order.get(`${a.issue.path}|${a.issue.code}|${a.issue.message}`) ?? 0) - (order.get(`${b.issue.path}|${b.issue.code}|${b.issue.message}`) ?? 0));
}

/** Findings about one rule that would stop it being approved: errors that name the rule. */
export function blockingFindingsFor(doc: WeaveSpecDocument, ruleId: string): GuardFinding[] {
  return allFindings(doc).filter((f) => f.issue.severity === "error" && f.subjectIds.includes(ruleId));
}

export { validateFieldValue };
