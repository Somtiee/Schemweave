import type { Value } from "../expression/evaluator";
import { parseExpression } from "../expression/parser";
import { normalizeValue } from "../flow/engine";
import { contextForRecord, evaluateRule, executableRules, explainRule, fieldIdentifier, referencedFields } from "../rules/compile";
import { compositeProblems } from "../schema/composite";
import { validateFieldValue } from "../schema/validateValue";
import type { Entity, Field, WeaveSpecDocument } from "../weavespec/schema";
import { labelField } from "./resolve";

/**
 * Record rules for generated applications. Every create and update runs through `prepareRecord`, which uses the same
 * canonical field validator as the rest of the product, the model's foreign keys and unique flags, and the approved
 * rules that apply to the entity. Candidate and rejected rules never run.
 */

export interface RecordRow {
  id: string;
  entityId: string;
  fields: Record<string, Value>;
  createdAt: string;
  updatedAt?: string;
}

export type AllRecords = Readonly<Record<string, readonly RecordRow[]>>;

export interface FieldProblem {
  /** The field name, or null for a problem with the whole record. */
  field: string | null;
  message: string;
}

export function valueToText(v: Value | undefined): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "object") return v.iso;
  return String(v);
}

const isBlank = (v: unknown): boolean => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

/** A record's value for a field as the text a form shows. */
export const textOf = (row: RecordRow | undefined, field: Field): string => valueToText(row?.fields[field.name]);

export function targetFieldOf(doc: WeaveSpecDocument, field: Field): { entity: Entity; field: Field } | null {
  if (!field.foreignKey) return null;
  const entity = doc.entities.find((e) => e.id === field.foreignKey?.entityId);
  if (!entity) return null;
  const target = (field.foreignKey.fieldId ? entity.fields.find((f) => f.id === field.foreignKey?.fieldId) : undefined) ?? entity.fields.find((f) => f.isPrimaryKey);
  return target ? { entity, field: target } : null;
}

/** The name of a record to a person: its label field, else its key. */
export function displayName(entity: Entity, row: RecordRow): string {
  const f = labelField(entity);
  const text = f ? valueToText(row.fields[f.name]) : "";
  return text !== "" ? text : row.id;
}

/** The next free key: the highest whole number plus one for an integer key, else a readable code such as BOO-0003. */
export function autoKey(entity: Entity, rows: readonly RecordRow[]): string {
  const pk = entity.fields.find((f) => f.isPrimaryKey);
  if (!pk) return "";
  const used = new Set(rows.map((r) => valueToText(r.fields[pk.name])));
  if (pk.fieldType === "integer") {
    let max = 0;
    for (const u of used) if (/^\d+$/.test(u)) max = Math.max(max, Number(u));
    return String(max + 1);
  }
  const prefix = (entity.name.replace(/[^A-Za-z0-9]/g, "").slice(0, 3) || "REC").toUpperCase();
  for (let n = rows.length + 1; ; n++) {
    const code = `${prefix}-${String(n).padStart(4, "0")}`;
    if (!used.has(code)) return code;
  }
}

export interface Reference {
  entityId: string;
  entityName: string;
  fieldName: string;
  count: number;
}

/** Records of any entity that point at this record through a foreign key. */
export function referencesTo(doc: WeaveSpecDocument, entity: Entity, row: RecordRow, all: AllRecords): Reference[] {
  const out: Reference[] = [];
  for (const e2 of doc.entities) {
    for (const f2 of e2.fields) {
      const target = targetFieldOf(doc, f2);
      if (!target || target.entity.id !== entity.id) continue;
      const key = valueToText(row.fields[target.field.name]);
      if (key === "") continue;
      const count = (all[e2.id] ?? []).filter((r) => r.id !== row.id && valueToText(r.fields[f2.name]) === key).length;
      if (count > 0) out.push({ entityId: e2.id, entityName: e2.name, fieldName: f2.name, count });
    }
  }
  return out;
}

export function describeReferences(refs: Reference[]): string {
  return refs.map((r) => `${r.count} ${r.entityName} record${r.count === 1 ? "" : "s"} (through ${r.fieldName})`).join(", ");
}

/** Approved constraint rules that can be checked on one record alone: they read only that entity's own fields. */
export function applicableRules(doc: WeaveSpecDocument, entity: Entity) {
  const own = new Set(entity.fields.map((f) => fieldIdentifier(f.name)));
  return executableRules(doc).flatMap((rule) => {
    if (rule.details?.entityId !== entity.id || rule.details.mode !== "constraint") return [];
    const parsed = parseExpression(rule.expression);
    if (!parsed.ok) return [];
    const refs = referencedFields(parsed.ast);
    if (refs.some((r) => r.qualifier !== undefined || !(r.name === "now" || own.has(r.name)))) return [];
    return [{ rule, refs: refs.filter((r) => r.name !== "now").map((r) => r.name) }];
  });
}

export type PrepareResult = { ok: true; fields: Record<string, Value> } | { ok: false; code: "RECORD_INVALID" | "REFERENCE_VIOLATION"; problems: FieldProblem[] };

export interface PrepareOptions {
  all: AllRecords;
  /** The record being changed. Absent on create. */
  previous?: RecordRow;
  /** ISO timestamp; its date is the rules' `now`. */
  now: string;
}

/**
 * Validates and normalizes the values of one record. On success the returned fields are what is stored: exact decimal
 * text, date values, defaults and a generated key where the key was left blank.
 */
export function prepareRecord(doc: WeaveSpecDocument, entityId: string, input: Record<string, unknown>, options: PrepareOptions): PrepareResult {
  const entity = doc.entities.find((e) => e.id === entityId);
  if (!entity) return { ok: false, code: "RECORD_INVALID", problems: [{ field: null, message: "The entity does not exist." }] };
  const problems: FieldProblem[] = [];
  const names = new Set(entity.fields.map((f) => f.name));
  for (const k of Object.keys(input)) if (!names.has(k)) problems.push({ field: null, message: `"${k.slice(0, 64)}" is not a field of ${entity.name}.` });
  const isNew = options.previous === undefined;
  const mine = options.all[entity.id] ?? [];
  const raw: Record<string, unknown> = {};
  for (const f of entity.fields) {
    let v: unknown = Object.prototype.hasOwnProperty.call(input, f.name) ? input[f.name] : isNew ? undefined : textOf(options.previous, f);
    if (typeof v === "object" && v !== null && "iso" in v) v = (v as { iso: string }).iso;
    if (isBlank(v) && isNew && f.defaultValue !== undefined) v = f.defaultValue;
    if (isBlank(v) && isNew && f.isPrimaryKey) v = autoKey(entity, mine);
    raw[f.name] = isBlank(v) ? "" : v;
  }
  const fields: Record<string, Value> = {};
  for (const f of entity.fields) {
    const msg = validateFieldValue(f, raw[f.name]);
    if (msg) problems.push({ field: f.name, message: msg });
    fields[f.name] = normalizeValue(f, raw[f.name]);
  }
  for (const f of entity.fields) {
    const value = valueToText(fields[f.name]);
    if (value === "") continue;
    if (f.isPrimaryKey || f.unique === true) {
      if (mine.some((r) => r.id !== options.previous?.id && valueToText(r.fields[f.name]) === value)) problems.push({ field: f.name, message: `${f.name} "${value.slice(0, 64)}" is already used by another ${entity.name} record.` });
    }
  }
  // Composite unique combinations, checked against every other record of the entity (Phase 08A).
  problems.push(...compositeProblems(entity, fields, mine, options.previous?.id));
  let referenceProblem = false;
  for (const f of entity.fields) {
    const target = targetFieldOf(doc, f);
    const value = valueToText(fields[f.name]);
    if (!target || value === "") continue;
    if (!(options.all[target.entity.id] ?? []).some((r) => valueToText(r.fields[target.field.name]) === value)) {
      problems.push({ field: f.name, message: `${f.name} "${value.slice(0, 64)}" does not name an existing ${target.entity.name}.` });
      referenceProblem = true;
    }
  }
  if (options.previous) {
    // A key that other records point at cannot change underneath them.
    const before = options.previous;
    for (const r of referencesTo(doc, entity, before, options.all)) {
      for (const f2 of doc.entities.find((e) => e.id === r.entityId)?.fields ?? []) {
        const target = targetFieldOf(doc, f2);
        if (f2.name !== r.fieldName || !target || target.entity.id !== entity.id) continue;
        if (valueToText(before.fields[target.field.name]) !== valueToText(fields[target.field.name])) {
          problems.push({ field: target.field.name, message: `${target.field.name} cannot change: ${describeReferences([r])} use it.` });
          referenceProblem = true;
        }
      }
    }
  }
  if (problems.length === 0) {
    const now = options.now.slice(0, 10);
    for (const { rule, refs } of applicableRules(doc, entity)) {
      const names = refs.map((r) => entity.fields.find((f) => fieldIdentifier(f.name) === r)?.name).filter((n): n is string => n !== undefined);
      if (names.some((n) => valueToText(fields[n]) === "")) continue; // a blank value is the field validator's concern
      const out = evaluateRule(rule, contextForRecord(entity, fields, now));
      const what = rule.details?.sourceText?.trim() || explainRule(rule);
      if (!out.ok) problems.push({ field: names[0] ?? null, message: `An approved rule could not be checked (${out.code}), so nothing was saved: ${what.slice(0, 160)}` });
      else if (out.violated) problems.push({ field: names[0] ?? null, message: `This breaks an approved rule: ${what.slice(0, 200)}` });
    }
  }
  if (problems.length > 0) return { ok: false, code: referenceProblem && problems.every((p) => p.message.includes("existing") || p.message.includes("cannot change")) ? "REFERENCE_VIOLATION" : "RECORD_INVALID", problems };
  return { ok: true, fields };
}

/** Form values (text) of an existing record, for editing. */
export function formValues(entity: Entity, row: RecordRow | undefined): Record<string, string> {
  return Object.fromEntries(entity.fields.map((f) => [f.name, textOf(row, f)]));
}
