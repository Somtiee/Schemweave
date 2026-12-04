import type { Expr } from "../expression/ast";
import { parseExpression } from "../expression/parser";
import * as D from "../numeric/decimal";
import { executableRules, fieldIdentifier, referencedFields } from "../rules/compile";
import { stableId } from "../schema/ids";
import { driveRequest } from "../sync/crossSim";
import type { BusinessRule, Entity, Field, SimulationScenario, WeaveSpecDocument } from "../weavespec/schema";

/**
 * Scenario generation for WeaveLab. Pure and deterministic: the same model, records and options give the same
 * scenarios in the same order. Every scenario is a hypothetical request driven through the real workflow by the same
 * walker the cross-version comparison uses; nothing here writes a record.
 *
 * Kinds:
 *   record     one per chosen source record, approved at every step
 *   boundary   just below, at and just above each threshold of an approved rule on the workflow's record
 *   missing    each required field left empty
 *   invalid    each typed field given a value of the wrong kind
 *   budget     a linked limit (amount <= budget.remaining) exceeded by the smallest step
 *   decision   the same request approved and rejected
 */

export type GeneratedKind = "record" | "boundary" | "missing" | "invalid" | "budget" | "decision";

export interface SourceRow {
  /** A stable id for the row: the record id, or the document row. */
  id: string;
  /** What the person reads: "record PR-9001" or "PurchaseRequestForm.docx row 3". */
  label: string;
  values: Record<string, unknown>;
}

export interface GeneratedScenario {
  kind: GeneratedKind;
  scenario: SimulationScenario;
  /** Why this scenario exists, in one sentence. */
  rationale: string;
  /** The source record or row it was built from, when there is one. */
  source?: { id: string; label: string };
  /** The rule a boundary or budget scenario tests. */
  ruleId?: string;
  /** The values the request carries, for editing before a rerun. */
  values: Record<string, unknown>;
  decision: "approve" | "reject";
}

export interface GenerateOptions {
  workflowId: string;
  /** The dataset to read from, in its stored order. */
  rows: readonly SourceRow[];
  /** Use these rows only. Empty or absent: a deterministic sample. */
  selectedIds?: readonly string[];
  /** Size of the deterministic sample when nothing is selected. */
  sample?: number;
  /** Records of linked entities, by entity id, as plain values. */
  linked?: Record<string, Array<Record<string, unknown>>>;
  kinds?: readonly GeneratedKind[];
  now?: string;
  /** Changes the sample, never the scenarios built from one record. */
  seed?: string;
}

export const MAX_GENERATED = 60;
export const MAX_SAMPLE = 10;
const ALL: GeneratedKind[] = ["record", "boundary", "missing", "invalid", "budget", "decision"];
const NUMERIC = new Set(["integer", "decimal", "currency"]);

/** A sample that does not depend on the order of the rows: each row's place is the hash of the seed and its id. */
export function sampleRows(rows: readonly SourceRow[], size: number, seed = "lab"): SourceRow[] {
  return [...rows]
    .map((r) => ({ r, k: stableId("smp", seed, r.id) }))
    .sort((a, b) => a.k.localeCompare(b.k) || a.r.id.localeCompare(b.r.id))
    .slice(0, Math.max(0, Math.min(size, MAX_SAMPLE)))
    .map((x) => x.r);
}

const stepOf = (f: Field): D.Decimal => (D.parseDecimal(f.fieldType === "integer" ? "1" : "0.01") as D.Decimal);

interface Threshold {
  rule: BusinessRule;
  field: Field;
  op: string;
  value: D.Decimal;
}

function comparisons(e: Expr): Array<{ name: string; op: string; value: D.Decimal }> {
  if (e.kind === "binary" && (e.op === "and" || e.op === "or")) return [...comparisons(e.left), ...comparisons(e.right)];
  if (e.kind === "unary" && e.op === "not") return comparisons(e.operand);
  if (e.kind === "binary" && ["<", "<=", ">", ">=", "=="].includes(e.op) && e.left.kind === "field" && !e.left.qualifier && e.right.kind === "number") {
    const v = D.fromNumber(e.right.value);
    return v ? [{ name: e.left.name, op: e.op, value: v }] : [];
  }
  return [];
}

/** Thresholds of approved rules that read the workflow record's own numeric fields. */
function thresholds(doc: WeaveSpecDocument, entity: Entity): Threshold[] {
  const byId = new Map(entity.fields.map((f) => [fieldIdentifier(f.name), f]));
  const out: Threshold[] = [];
  for (const rule of executableRules(doc)) {
    if (rule.details?.entityId && rule.details.entityId !== entity.id) continue;
    const parsed = parseExpression(rule.expression);
    if (!parsed.ok) continue;
    for (const c of comparisons(parsed.ast)) {
      const f = byId.get(c.name);
      if (f && NUMERIC.has(f.fieldType)) out.push({ rule, field: f, op: c.op, value: c.value });
    }
  }
  const seen = new Set<string>();
  return out.filter((t) => {
    const k = `${t.field.id}|${D.toString(t.value)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Rules that compare a record field with a field of a linked record: `amount <= departmentBudget.remaining`. */
function linkedLimits(doc: WeaveSpecDocument, entity: Entity): Array<{ rule: BusinessRule; field: Field; target: Entity; targetField: Field; via: Field }> {
  const out: Array<{ rule: BusinessRule; field: Field; target: Entity; targetField: Field; via: Field }> = [];
  for (const rule of executableRules(doc)) {
    const parsed = parseExpression(rule.expression);
    if (!parsed.ok) continue;
    const e = parsed.ast;
    if (e.kind !== "binary" || (e.op !== "<=" && e.op !== "<") || e.left.kind !== "field" || e.left.qualifier || e.right.kind !== "field" || !e.right.qualifier) continue;
    const field = entity.fields.find((f) => fieldIdentifier(f.name) === (e.left as { name: string }).name);
    const via = entity.fields.find((f) => f.foreignKey && fieldIdentifier(doc.entities.find((x) => x.id === f.foreignKey?.entityId)?.name ?? "") === (e.right as { qualifier: string }).qualifier);
    const target = via ? doc.entities.find((x) => x.id === via.foreignKey?.entityId) : undefined;
    const targetField = target?.fields.find((f) => fieldIdentifier(f.name) === (e.right as { name: string }).name);
    if (field && via && target && targetField && NUMERIC.has(field.fieldType)) out.push({ rule, field, target, targetField, via });
  }
  return out;
}

const text = (v: unknown): string => (v === null || v === undefined ? "" : typeof v === "object" && "iso" in (v as object) ? String((v as { iso: string }).iso) : String(v));

/** A value of the wrong kind for a field, or null when every string is valid for it. */
function invalidFor(f: Field): string | null {
  if (NUMERIC.has(f.fieldType)) return "not a number";
  if (f.fieldType === "date" || f.fieldType === "datetime") return "2026-13-45";
  if (f.fieldType === "boolean") return "maybe";
  if (f.fieldType === "enum" && f.enumValues && f.enumValues.length > 0) return `${f.enumValues[0]} (not a listed value)`;
  return null;
}

/** Only the entity's own fields, so a source row with extra columns still makes a valid submission. */
function ownValues(entity: Entity, values: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of entity.fields) if (Object.prototype.hasOwnProperty.call(values, f.name)) out[f.name] = text(values[f.name]);
  return out;
}

export interface GenerateResult {
  scenarios: GeneratedScenario[];
  /** Kinds that produced nothing, and why. */
  notes: string[];
  truncated: boolean;
}

export function generateScenarios(doc: WeaveSpecDocument, options: GenerateOptions): GenerateResult {
  const workflow = doc.workflows.find((w) => w.id === options.workflowId);
  const entity = workflow?.entityId ? doc.entities.find((e) => e.id === workflow.entityId) : undefined;
  const notes: string[] = [];
  if (!workflow || !entity) return { scenarios: [], notes: ["The workflow has no record to carry, so there is nothing to generate."], truncated: false };
  const kinds = new Set(options.kinds && options.kinds.length > 0 ? options.kinds : ALL);
  const chosen = options.selectedIds && options.selectedIds.length > 0 ? options.rows.filter((r) => options.selectedIds?.includes(r.id)).slice(0, MAX_SAMPLE) : sampleRows(options.rows, options.sample ?? 3, options.seed);
  const base: SourceRow = chosen[0] ?? { id: "blank", label: "an empty request", values: {} };
  const linked = options.linked ?? {};
  const out: GeneratedScenario[] = [];
  let truncated = false;

  const add = (kind: GeneratedKind, name: string, values: Record<string, unknown>, rationale: string, extra: { source?: SourceRow; ruleId?: string; decision?: "approve" | "reject"; linked?: Record<string, Array<Record<string, unknown>>> } = {}) => {
    if (out.length >= MAX_GENERATED) {
      truncated = true;
      return;
    }
    const decision = extra.decision ?? "approve";
    const clean = ownValues(entity, values);
    const driven = driveRequest(doc, { workflowId: workflow.id, values: clean, linked: extra.linked ?? linked, now: options.now ?? "2026-01-01", decision });
    const id = stableId("gen", workflow.id, kind, name, JSON.stringify(clean), decision);
    out.push({
      kind,
      scenario: { ...driven.scenario, id, name: name.slice(0, 100), assertions: [] },
      rationale,
      values: clean,
      decision,
      ...(extra.source ? { source: { id: extra.source.id, label: extra.source.label } } : {}),
      ...(extra.ruleId ? { ruleId: extra.ruleId } : {}),
    });
  };

  if (kinds.has("record")) {
    if (chosen.length === 0) notes.push("No record or row was available to build a scenario from.");
    for (const r of chosen) add("record", `From ${r.label}`, r.values, `The values of ${r.label}, sent through the workflow and approved at every step.`, { source: r });
  }

  if (kinds.has("boundary")) {
    const list = thresholds(doc, entity);
    if (list.length === 0) notes.push("No approved rule compares a number field of this record with a fixed value, so there is no threshold to test.");
    for (const t of list) {
      const step = stepOf(t.field);
      for (const [label, v] of [["just below", D.sub(t.value, step)], ["at", t.value], ["just above", D.add(t.value, step)]] as const) {
        add("boundary", `${t.field.name} ${label} ${D.toString(t.value)}`, { ...base.values, [t.field.name]: D.toString(v) }, `Tests the rule "${t.rule.expression.slice(0, 80)}" with ${t.field.name} = ${D.toString(v)}, ${label} its threshold.`, { ...(chosen[0] ? { source: base } : {}), ruleId: t.rule.id });
      }
    }
  }

  if (kinds.has("missing")) {
    const required = entity.fields.filter((f) => f.required && !f.isPrimaryKey);
    if (required.length === 0) notes.push("No field other than the key is required, so there is no missing-field case.");
    for (const f of required) add("missing", `${f.name} missing`, { ...base.values, [f.name]: "" }, `${f.name} is required; the request should be refused before it starts.`, chosen[0] ? { source: base } : {});
  }

  if (kinds.has("invalid")) {
    let any = false;
    for (const f of entity.fields) {
      if (f.isPrimaryKey) continue;
      const bad = invalidFor(f);
      if (bad === null) continue;
      any = true;
      add("invalid", `${f.name} invalid`, { ...base.values, [f.name]: bad }, `${f.name} holds a ${f.fieldType}; "${bad}" should be refused with the field named.`, chosen[0] ? { source: base } : {});
    }
    if (!any) notes.push("Every field is free text, so there is no invalid-value case.");
  }

  if (kinds.has("budget")) {
    const limits = linkedLimits(doc, entity);
    if (limits.length === 0) notes.push("No approved rule compares a field with a linked record, so there is no insufficient-budget case.");
    for (const l of limits) {
      const rows = linked[l.target.id] ?? [];
      const key = l.target.fields.find((f) => f.id === l.via.foreignKey?.fieldId) ?? l.target.fields.find((f) => f.isPrimaryKey);
      const chosenKey = text(base.values[l.via.name]);
      const row = rows.find((r) => key && text(r[key.name]) === chosenKey) ?? rows[0];
      const limit = row ? D.parseDecimal(text(row[l.targetField.name])) : null;
      if (!row || !key || !limit) {
        notes.push(`The rule "${l.rule.expression}" needs a ${l.target.name} record with a ${l.targetField.name}, and none was available.`);
        continue;
      }
      const over = D.add(limit, stepOf(l.field));
      add("budget", `${l.field.name} over ${l.target.name} ${text(row[key.name])}`, { ...base.values, [l.via.name]: text(row[key.name]), [l.field.name]: D.toString(over) }, `${l.field.name} = ${D.toString(over)} is one step above the ${l.targetField.name} of ${l.target.name} ${text(row[key.name])} (${D.toString(limit)}); the rule "${l.rule.expression.slice(0, 80)}" should refuse it.`, { ...(chosen[0] ? { source: base } : {}), ruleId: l.rule.id });
    }
  }

  if (kinds.has("decision")) {
    add("decision", `Approved: ${base.label}`, base.values, "Every approver approves.", { ...(chosen[0] ? { source: base } : {}), decision: "approve" });
    add("decision", `Rejected: ${base.label}`, base.values, "The first approver rejects; the request should end rejected.", { ...(chosen[0] ? { source: base } : {}), decision: "reject" });
  }

  // Two kinds can produce the same request (a record and its approval case); keep the first of each id.
  const seen = new Set<string>();
  const unique = out.filter((g) => !seen.has(g.scenario.id) && (seen.add(g.scenario.id), true));
  return { scenarios: unique, notes, truncated };
}

/** Rebuilds a generated scenario after its values or decision were edited, with the same walker. */
export function regenerate(doc: WeaveSpecDocument, g: GeneratedScenario, values: Record<string, unknown>, decision: "approve" | "reject", linked: Record<string, Array<Record<string, unknown>>>, now = "2026-01-01"): GeneratedScenario {
  const driven = driveRequest(doc, { workflowId: g.scenario.workflowId, values, linked, now, decision });
  const id = stableId("gen", g.scenario.workflowId, g.kind, g.scenario.name ?? "", JSON.stringify(values), decision, "edited");
  return { ...g, values, decision, scenario: { ...driven.scenario, id, name: (g.scenario.name ?? "Generated").slice(0, 92) + " (edited)", assertions: [] } };
}

export { referencedFields };
