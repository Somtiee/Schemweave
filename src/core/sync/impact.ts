import { applicableRules } from "../app/records";
import { preflight } from "../deploy/preflight";
import type { Value } from "../expression/evaluator";
import { normalizeValue } from "../flow/engine";
import { contextForRecord, evaluateRule, fieldIdentifier } from "../rules/compile";
import { constraintLabel, findDuplicates } from "../schema/composite";
import { stableId } from "../schema/ids";
import { validateFieldValue } from "../schema/validateValue";
import type { Entity, Field, WeaveSpecDocument } from "../weavespec/schema";
import type { ValidationIssue } from "../weavespec/validate";
import { diffSpecs } from "./specDiff";
import { isEmptyValue, type MigrationPlan, type MigrationStep } from "./migration";

/**
 * Impact analysis of a change to the configuration (WeaveSync). It compares two documents and the data that exists, and
 * sorts every difference into one of four classes:
 *
 * - additive: something new that no existing record or running request depends on;
 * - compatible: a change that every existing record and request survives as it is;
 * - potentiallyBreaking: a change that existing data or running work may not fit; a person must resolve it;
 * - unsupported: a change that cannot be migrated safely; it stays blocked until the change itself is revised.
 *
 * Nothing here changes data. Pure and deterministic.
 */

export type Classification = "none" | "additive" | "compatible" | "potentiallyBreaking" | "unsupported";
type ItemClass = Exclude<Classification, "none">;
const RANK: Record<Classification, number> = { none: 0, additive: 1, compatible: 2, potentiallyBreaking: 3, unsupported: 4 };

export interface ImpactRecord {
  id: string;
  entityId: string;
  fields: Record<string, unknown>;
}
export interface ImpactInstance {
  workflowId: string;
  status: string;
  state: string;
  versionId: string;
}
export interface ImpactData {
  records: readonly ImpactRecord[];
  instances: readonly ImpactInstance[];
  /** Today as YYYY-MM-DD, for rules that read `now`. Without it those rules are not evaluated. */
  today?: string;
}

export type ResolutionKind = "acknowledge" | "backfill" | "migrate";
export type Resolution = { kind: "acknowledge" } | { kind: "backfill"; value: string } | { kind: "migrate" };

export interface ImpactItem {
  id: string;
  classification: ItemClass;
  code: string;
  title: string;
  detail: string;
  entityId?: string;
  fieldId?: string;
  affectedRecords: number;
  affectedInstances: number;
  /** What the person may choose to resolve a potentially breaking item. Empty when nothing is needed or possible. */
  resolutions: ResolutionKind[];
  /** Suggested text for a backfill. */
  suggestedValue?: string;
}

export interface ImpactReport {
  classification: Classification;
  items: ImpactItem[];
  /** Items that stop the change: unsupported ones, and potentially breaking ones that have no resolution yet. */
  blocking: ImpactItem[];
  /** Errors the new document has that the old one did not (broken references, undefined roles, unexecutable rules). */
  newErrors: ValidationIssue[];
  /** Why a chosen resolution cannot be used, by item id. */
  resolutionProblems: Record<string, string>;
  migration: MigrationPlan;
  canApply: boolean;
}

const isNumeric = (t: Field["fieldType"]) => t === "integer" || t === "decimal" || t === "currency";
const WIDENING = new Set(["integer>decimal", "integer>currency", "decimal>currency", "currency>decimal", "date>datetime", "enum>string"]);

const plain = (v: unknown): unknown => (v !== null && typeof v === "object" && "iso" in (v as object) ? (v as { iso: string }).iso : v);
const valueCount = (records: readonly ImpactRecord[], name: string) => records.filter((r) => !isEmptyValue(r.fields[name])).length;

function violations(field: Field, records: readonly ImpactRecord[]): number {
  let n = 0;
  for (const r of records) {
    const v = plain(r.fields[field.name]);
    if (isEmptyValue(v)) continue;
    if (validateFieldValue({ ...field, required: false }, v) !== null) n++;
  }
  return n;
}

function duplicates(name: string, records: readonly ImpactRecord[]): number {
  const seen = new Map<string, number>();
  for (const r of records) {
    const v = plain(r.fields[name]);
    if (isEmptyValue(v)) continue;
    const k = String(v);
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  let n = 0;
  for (const c of seen.values()) if (c > 1) n += c;
  return n;
}

function errorKey(i: ValidationIssue): string {
  return `${i.code}|${i.path}|${i.message}`;
}

function constraintViolations(doc: WeaveSpecDocument, data: ImpactData): Set<string> {
  const out = new Set<string>();
  for (const entity of doc.entities) {
    const rules = applicableRules(doc, entity);
    if (rules.length === 0) continue;
    for (const r of data.records) {
      if (r.entityId !== entity.id) continue;
      for (const { rule, refs } of rules) {
        if (refs.some((name) => entity.fields.some((f) => f.name && refName(f.name) === name && isEmptyValue(plain(r.fields[f.name]))))) continue;
        if (rule.expression.includes("now") && data.today === undefined) continue;
        const outcome = evaluateRule(rule, contextForRecord(entity, r.fields, data.today));
        if (outcome.ok && outcome.violated) out.add(`${r.id}|${rule.id}`);
      }
    }
  }
  return out;
}

const refName = (name: string): string => fieldIdentifier(name);

export function analyzeImpact(base: WeaveSpecDocument, next: WeaveSpecDocument, data: ImpactData, resolutions: Readonly<Record<string, Resolution>> = {}): ImpactReport {
  const items: ImpactItem[] = [];
  const recordsOf = (entityId: string) => data.records.filter((r) => r.entityId === entityId);
  const add = (i: Omit<ImpactItem, "id" | "affectedRecords" | "affectedInstances" | "resolutions"> & Partial<Pick<ImpactItem, "affectedRecords" | "affectedInstances" | "resolutions">>, ...subject: string[]) =>
    items.push({ affectedRecords: 0, affectedInstances: 0, resolutions: [], ...i, id: stableId("im", i.code, ...subject) });

  // ---- entities and fields ----
  const nextEntities = new Map(next.entities.map((e) => [e.id, e]));
  const baseEntities = new Map(base.entities.map((e) => [e.id, e]));
  for (const e of base.entities) {
    const n = nextEntities.get(e.id);
    const records = recordsOf(e.id);
    if (!n) {
      add(records.length > 0
        ? { classification: "unsupported", code: "ENTITY_REMOVED", title: `Entity ${e.name} would be removed`, detail: `${records.length} record${records.length === 1 ? "" : "s"} belong to it. Records are never deleted by a change, and there is no archive in this version, so the entity has to stay.`, entityId: e.id, affectedRecords: records.length }
        : { classification: "potentiallyBreaking", code: "ENTITY_REMOVED", title: `Entity ${e.name} would be removed`, detail: "No record exists yet. Forms, pages and workflows that use the entity go with it.", entityId: e.id, resolutions: ["acknowledge"] }, e.id);
      continue;
    }
    if (n.name !== e.name) add({ classification: "compatible", code: "ENTITY_RENAMED", title: `Entity ${e.name} is renamed ${n.name}`, detail: "Records belong to the entity by identifier, so they are not affected. Rules that name the entity in an expression may need a check.", entityId: e.id }, e.id);
    fieldImpacts(e, n, records);
    // A new or widened unique combination: existing records that already share it block the change, as for one field.
    const had = new Set((e.uniqueConstraints ?? []).map((c) => [...c.fieldIds].sort().join(",") + c.nulls));
    for (const c of n.uniqueConstraints ?? []) {
      if (had.has([...c.fieldIds].sort().join(",") + c.nulls)) continue;
      const label = `${n.name}: ${constraintLabel(n, c)}`;
      const groups = findDuplicates(n, c, records.map((r) => ({ id: r.id, fields: r.fields as Record<string, Value> })));
      const dup = groups.reduce((s, g) => s + g.recordIds.length, 0);
      if (dup > 0) add({ classification: "unsupported", code: "COMBINATION_NEWLY_UNIQUE", title: `${label} would have to be unique`, detail: `${dup} existing record${dup === 1 ? " shares" : "s share"} the combination with another (${groups.length} group${groups.length === 1 ? "" : "s"}). Values are not changed to make them unique.`, entityId: n.id, affectedRecords: dup }, n.id, c.id);
      else add({ classification: "compatible", code: "COMBINATION_NEWLY_UNIQUE", title: `${label} would have to be unique`, detail: "No two records share the combination.", entityId: n.id }, n.id, c.id);
    }
  }
  for (const e of next.entities) if (!baseEntities.has(e.id)) add({ classification: "additive", code: "ENTITY_ADDED", title: `New entity ${e.name}`, detail: `${e.fields.length} field${e.fields.length === 1 ? "" : "s"}. No existing record is affected.`, entityId: e.id }, e.id);

  function fieldImpacts(e: Entity, n: Entity, records: readonly ImpactRecord[]): void {
    const nextFields = new Map(n.fields.map((f) => [f.id, f]));
    for (const f of e.fields) {
      const g = nextFields.get(f.id);
      if (!g) {
        const count = valueCount(records, f.name);
        add(count > 0
          ? { classification: "potentiallyBreaking", code: "FIELD_REMOVED", title: `${e.name}.${f.name} would be removed`, detail: `${count} record${count === 1 ? " has" : "s have"} a value. The values stay in the stored records and are no longer shown, edited or checked.`, entityId: e.id, fieldId: f.id, affectedRecords: count, resolutions: ["acknowledge"] }
          : { classification: "compatible", code: "FIELD_REMOVED", title: `${e.name}.${f.name} would be removed`, detail: "No record has a value for it.", entityId: e.id, fieldId: f.id }, f.id);
        continue;
      }
      const name = `${e.name}.${g.name}`;
      if (g.name !== f.name) {
        const count = valueCount(records, f.name);
        add(count > 0
          ? { classification: "potentiallyBreaking", code: "FIELD_RENAMED", title: `${e.name}.${f.name} is renamed ${g.name}`, detail: `Records keep their values under the old name, so ${count} value${count === 1 ? "" : "s"} would not be shown under the new one. Move them with a migration, or leave them where they are.`, entityId: e.id, fieldId: f.id, affectedRecords: count, resolutions: ["migrate", "acknowledge"] }
          : { classification: "compatible", code: "FIELD_RENAMED", title: `${e.name}.${f.name} is renamed ${g.name}`, detail: "No record has a value for it.", entityId: e.id, fieldId: f.id }, f.id, "rename");
      }
      if (f.isPrimaryKey !== g.isPrimaryKey && records.length > 0) {
        add({ classification: "unsupported", code: "FIELD_KEY_CHANGED", title: `${name} would ${g.isPrimaryKey ? "become" : "stop being"} a primary key`, detail: `${records.length} record${records.length === 1 ? "" : "s"} are identified by the current key. Changing it under existing records is not supported.`, entityId: e.id, fieldId: f.id, affectedRecords: records.length }, f.id, "key");
      }
      const typeChanged = f.fieldType !== g.fieldType;
      const bad = typeChanged || !sameConstraints(f, g) ? violations(g, records) : 0;
      const had = typeChanged || !sameConstraints(f, g) ? violations(f, records) : 0;
      const withValue = valueCount(records, f.name);
      if (typeChanged) {
        if (bad > 0) add({ classification: "unsupported", code: "FIELD_TYPE_CHANGED", title: `${name} changes from ${f.fieldType} to ${g.fieldType}`, detail: `${bad} existing value${bad === 1 ? " does" : "s do"} not fit the new type. Values are never rewritten by a type change, so the change cannot be made while they exist.`, entityId: e.id, fieldId: f.id, affectedRecords: bad }, f.id, "type");
        else if (WIDENING.has(`${f.fieldType}>${g.fieldType}`) || withValue === 0) add({ classification: "compatible", code: "FIELD_TYPE_CHANGED", title: `${name} changes from ${f.fieldType} to ${g.fieldType}`, detail: withValue === 0 ? "No record has a value." : `All ${withValue} existing value${withValue === 1 ? " fits" : "s fit"} the wider type.`, entityId: e.id, fieldId: f.id, affectedRecords: withValue }, f.id, "type");
        else add({ classification: "potentiallyBreaking", code: "FIELD_TYPE_CHANGED", title: `${name} changes from ${f.fieldType} to ${g.fieldType}`, detail: `All ${withValue} existing value${withValue === 1 ? " fits" : "s fit"} the new type, but anything that read the old type, such as a chart or a rule, is read differently.`, entityId: e.id, fieldId: f.id, affectedRecords: withValue, resolutions: ["acknowledge"] }, f.id, "type");
      } else if (!sameConstraints(f, g)) {
        const added = Math.max(0, bad - had);
        if (added > 0) add({ classification: "potentiallyBreaking", code: "FIELD_VALIDATION_CHANGED", title: `${name} has stricter validation`, detail: `${added} existing value${added === 1 ? "" : "s"} would no longer pass. They stay stored; editing such a record needs a corrected value.`, entityId: e.id, fieldId: f.id, affectedRecords: added, resolutions: ["acknowledge"] }, f.id, "validation");
        else add({ classification: "compatible", code: "FIELD_VALIDATION_CHANGED", title: `${name} has changed validation`, detail: "Every existing value still passes.", entityId: e.id, fieldId: f.id }, f.id, "validation");
      }
      if (!f.required && g.required) {
        const empty = records.length - valueCount(records, g.name);
        const suggested = g.defaultValue;
        if (empty > 0) add({ classification: "potentiallyBreaking", code: "FIELD_NEWLY_REQUIRED", title: `${name} becomes required`, detail: `${empty} record${empty === 1 ? " has" : "s have"} no value. Fill them with a value you choose, or accept that those records cannot be edited until someone enters one.`, entityId: e.id, fieldId: f.id, affectedRecords: empty, resolutions: ["backfill", "acknowledge"], ...(suggested !== undefined ? { suggestedValue: suggested } : {}) }, f.id, "required");
        else add({ classification: "compatible", code: "FIELD_NEWLY_REQUIRED", title: `${name} becomes required`, detail: "Every record already has a value.", entityId: e.id, fieldId: f.id }, f.id, "required");
      }
      if (!f.unique && g.unique && !g.isPrimaryKey) {
        const dup = duplicates(g.name, records);
        if (dup > 0) add({ classification: "unsupported", code: "FIELD_NEWLY_UNIQUE", title: `${name} would have to be unique`, detail: `${dup} existing record${dup === 1 ? " shares" : "s share"} a value with another. Values are not changed to make them unique.`, entityId: e.id, fieldId: f.id, affectedRecords: dup }, f.id, "unique");
        else add({ classification: "compatible", code: "FIELD_NEWLY_UNIQUE", title: `${name} would have to be unique`, detail: "No two records share a value.", entityId: e.id, fieldId: f.id }, f.id, "unique");
      }
      if (JSON.stringify(f.foreignKey ?? null) !== JSON.stringify(g.foreignKey ?? null) && withValue > 0) {
        add({ classification: "potentiallyBreaking", code: "FIELD_REFERENCE_CHANGED", title: `${name} points somewhere else`, detail: `${withValue} record${withValue === 1 ? "" : "s"} hold a reference that was written for the old target.`, entityId: e.id, fieldId: f.id, affectedRecords: withValue, resolutions: ["acknowledge"] }, f.id, "fk");
      }
      if (f.defaultValue !== g.defaultValue && f.fieldType === g.fieldType && sameConstraints(f, g) && f.required === g.required) {
        add({ classification: "compatible", code: "FIELD_DEFAULT_CHANGED", title: `${name} has another default`, detail: "Only new records use a default.", entityId: e.id, fieldId: f.id }, f.id, "default");
      }
    }
    const baseFields = new Set(e.fields.map((f) => f.id));
    for (const g of n.fields) {
      if (baseFields.has(g.id)) continue;
      const name = `${e.name}.${g.name}`;
      if (g.isPrimaryKey && records.length > 0) add({ classification: "unsupported", code: "FIELD_ADDED", title: `${name} would be a new primary key`, detail: `${records.length} existing record${records.length === 1 ? " has" : "s have"} no value for it, and keys are not generated for existing records.`, entityId: e.id, fieldId: g.id, affectedRecords: records.length }, g.id);
      else if (g.required && g.defaultValue === undefined && records.length > 0) add({ classification: "potentiallyBreaking", code: "FIELD_ADDED", title: `${name} is a new required field`, detail: `${records.length} existing record${records.length === 1 ? " has" : "s have"} no value for it. Fill them with a value you choose, or make the field optional.`, entityId: e.id, fieldId: g.id, affectedRecords: records.length, resolutions: ["backfill", "acknowledge"] }, g.id);
      else add({ classification: "additive", code: "FIELD_ADDED", title: `New field ${name}`, detail: g.required ? "Required with a default value, so new records are valid. Existing records get no value unless you migrate." : "Optional. Existing records are not affected.", entityId: e.id, fieldId: g.id }, g.id);
    }
  }

  // ---- relationships ----
  const nextRel = new Map(next.relationships.map((r) => [r.id, r]));
  const baseRel = new Map(base.relationships.map((r) => [r.id, r]));
  const nameOf = (doc: WeaveSpecDocument, id: string) => doc.entities.find((e) => e.id === id)?.name ?? id;
  const refCount = (from: string, to: string) => {
    const owner = base.entities.find((e) => e.id === to);
    const names = (owner?.fields ?? []).filter((f) => f.foreignKey?.entityId === from).map((f) => f.name);
    return recordsOf(to).filter((r) => names.some((n) => !isEmptyValue(r.fields[n]))).length;
  };
  for (const r of base.relationships) {
    const n = nextRel.get(r.id);
    const label = `${nameOf(base, r.fromEntityId)} to ${nameOf(base, r.toEntityId)}`;
    if (!n) {
      const count = refCount(r.fromEntityId, r.toEntityId);
      add(count > 0
        ? { classification: "potentiallyBreaking", code: "RELATIONSHIP_REMOVED", title: `Relationship ${label} would be deleted`, detail: `${count} record${count === 1 ? " holds" : "s hold"} a reference that follows it. The references stay stored; nothing enforces or shows them.`, affectedRecords: count, resolutions: ["acknowledge"] }
        : { classification: "compatible", code: "RELATIONSHIP_REMOVED", title: `Relationship ${label} would be deleted`, detail: "No record uses it." }, r.id);
    } else if (n.cardinality !== r.cardinality || n.fromEntityId !== r.fromEntityId || n.toEntityId !== r.toEntityId) {
      const any = recordsOf(r.fromEntityId).length + recordsOf(r.toEntityId).length;
      add(any > 0
        ? { classification: "potentiallyBreaking", code: "RELATIONSHIP_CHANGED", title: `Relationship ${label} changes (${r.cardinality} to ${n.cardinality})`, detail: "Existing records were entered under the old cardinality and are not rechecked.", affectedRecords: any, resolutions: ["acknowledge"] }
        : { classification: "compatible", code: "RELATIONSHIP_CHANGED", title: `Relationship ${label} changes (${r.cardinality} to ${n.cardinality})`, detail: "No record exists yet." }, r.id);
    }
  }
  for (const r of next.relationships) if (!baseRel.has(r.id)) add({ classification: "additive", code: "RELATIONSHIP_ADDED", title: `New relationship ${nameOf(next, r.fromEntityId)} to ${nameOf(next, r.toEntityId)}`, detail: "Existing records are not affected." }, r.id);

  // ---- rules ----
  const nextRules = new Map(next.businessRules.map((r) => [r.id, r]));
  const baseRules = new Map(base.businessRules.map((r) => [r.id, r]));
  const workflowsUsing = (doc: WeaveSpecDocument, ruleId: string) => doc.workflows.filter((w) => w.transitions.some((t) => (t.ruleIds ?? []).includes(ruleId)));
  for (const r of base.businessRules) {
    const n = nextRules.get(r.id);
    const used = workflowsUsing(base, r.id);
    const users = used.length > 0 ? ` It decides routes in ${used.map((w) => w.name).join(", ")}.` : "";
    if (!n) add({ classification: "compatible", code: "RULE_REMOVED", title: `Rule removed: ${r.expression}`, detail: `Past decisions are not changed.${users}` }, r.id);
    else if (n.expression !== r.expression) add({ classification: "compatible", code: "RULE_CHANGED", title: `Rule changed: ${r.expression} becomes ${n.expression}`, detail: `New requests are decided by the new rule. Requests already running stay on the version they started with.${users}`, affectedInstances: used.reduce((s, w) => s + data.instances.filter((i) => i.workflowId === w.id && i.status === "active").length, 0) }, r.id, "expression");
    else if (n.status !== r.status) add({ classification: "compatible", code: "RULE_STATUS_CHANGED", title: `Rule ${r.status} becomes ${n.status}: ${r.expression}`, detail: n.status === "approved" ? `The rule is enforced from now on.${users}` : `The rule is no longer enforced.${users}` }, r.id, "status");
  }
  for (const r of next.businessRules) if (!baseRules.has(r.id)) add({ classification: "additive", code: "RULE_ADDED", title: `New rule (${r.status}): ${r.expression}`, detail: r.status === "approved" ? "It is enforced from now on." : "A candidate is not enforced until it is approved." }, r.id);
  const before = constraintViolations(base, data);
  const after = constraintViolations(next, data);
  const fresh = [...after].filter((k) => !before.has(k));
  if (fresh.length > 0) {
    const ruleIds = new Set(fresh.map((k) => k.split("|")[1] as string));
    for (const id of ruleIds) {
      const rule = nextRules.get(id);
      const count = fresh.filter((k) => k.endsWith(`|${id}`)).length;
      add({ classification: "potentiallyBreaking", code: "RULE_VIOLATIONS", title: `${count} existing record${count === 1 ? "" : "s"} would break the rule ${rule?.expression ?? id}`, detail: "The records stay stored. Editing one of them needs values that satisfy the rule.", affectedRecords: count, resolutions: ["acknowledge"] }, id);
    }
  }

  // ---- roles ----
  const nextRoles = new Map(next.roles.map((r) => [r.id, r]));
  const baseRoles = new Map(base.roles.map((r) => [r.id, r]));
  const roleUses = (doc: WeaveSpecDocument, name: string) => {
    const k = name.trim().toLowerCase();
    return doc.workflows.flatMap((w) => w.states.filter((s) => s.role?.trim().toLowerCase() === k).map((s) => `${w.name}: ${s.label}`));
  };
  for (const r of base.roles) {
    const n = nextRoles.get(r.id);
    const uses = roleUses(base, r.name);
    if (!n) add(uses.length > 0
      ? { classification: "potentiallyBreaking", code: "ROLE_REMOVED", title: `Role ${r.name} would be removed`, detail: `It acts at ${uses.slice(0, 3).join(", ")}${uses.length > 3 ? " and more" : ""}.`, resolutions: ["acknowledge"] }
      : { classification: "compatible", code: "ROLE_REMOVED", title: `Role ${r.name} would be removed`, detail: "No workflow node uses it." }, r.id);
    else if (n.name !== r.name) add(uses.length > 0
      ? { classification: "potentiallyBreaking", code: "ROLE_CHANGED", title: `Role ${r.name} is renamed ${n.name}`, detail: `Nodes name roles by text: ${uses.slice(0, 3).join(", ")} still say ${r.name}.`, resolutions: ["acknowledge"] }
      : { classification: "compatible", code: "ROLE_CHANGED", title: `Role ${r.name} is renamed ${n.name}`, detail: "No workflow node uses it." }, r.id, "name");
    else if (JSON.stringify(n.access ?? null) !== JSON.stringify(r.access ?? null)) add({ classification: "compatible", code: "ROLE_CHANGED", title: `Role ${r.name} has other permissions`, detail: "The application offers this role different actions. This is a local simulation of roles, not access control." }, r.id, "access");
  }
  for (const r of next.roles) if (!baseRoles.has(r.id)) add({ classification: "additive", code: "ROLE_ADDED", title: `New role ${r.name}`, detail: "Nothing existing uses it." }, r.id);

  // ---- workflows ----
  const nextWf = new Map(next.workflows.map((w) => [w.id, w]));
  const baseWf = new Map(base.workflows.map((w) => [w.id, w]));
  const running = (id: string, state?: string) => data.instances.filter((i) => i.workflowId === id && i.status === "active" && (state === undefined || i.state === state)).length;
  for (const w of base.workflows) {
    const n = nextWf.get(w.id);
    if (!n) {
      const count = running(w.id);
      add(count > 0
        ? { classification: "potentiallyBreaking", code: "WORKFLOW_REMOVED", title: `Workflow ${w.name} would be removed`, detail: `${count} request${count === 1 ? " is" : "s are"} still running. Each stays on the version it started with and finishes there.`, affectedInstances: count, resolutions: ["acknowledge"] }
        : { classification: "compatible", code: "WORKFLOW_REMOVED", title: `Workflow ${w.name} would be removed`, detail: "No request is running." }, w.id);
      continue;
    }
    const nextStates = new Map(n.states.map((s) => [s.id, s]));
    for (const s of w.states) {
      const t = nextStates.get(s.id);
      const count = running(w.id, s.id);
      if (!t) add(count > 0
        ? { classification: "potentiallyBreaking", code: "STATE_REMOVED", title: `${w.name}: ${s.label} would be removed`, detail: `${count} request${count === 1 ? " waits" : "s wait"} here. They stay on their version and finish there.`, affectedInstances: count, resolutions: ["acknowledge"] }
        : { classification: "compatible", code: "STATE_REMOVED", title: `${w.name}: ${s.label} would be removed`, detail: "No request waits here." }, w.id, s.id);
      else if (t.role !== s.role || t.kind !== s.kind) add(count > 0
        ? { classification: "potentiallyBreaking", code: "STATE_CHANGED", title: `${w.name}: ${s.label} changes role or kind`, detail: `${count} request${count === 1 ? " waits" : "s wait"} here. They stay on their version.`, affectedInstances: count, resolutions: ["acknowledge"] }
        : { classification: "compatible", code: "STATE_CHANGED", title: `${w.name}: ${s.label} changes role or kind`, detail: "No request waits here." }, w.id, s.id, "change");
    }
    const baseStates = new Set(w.states.map((s) => s.id));
    for (const s of n.states) if (!baseStates.has(s.id)) add({ classification: "additive", code: "STATE_ADDED", title: `${n.name}: new step ${s.label}`, detail: "Running requests are not affected." }, w.id, s.id);
    if (JSON.stringify(w.transitions) !== JSON.stringify(n.transitions)) add({ classification: "compatible", code: "WORKFLOW_CHANGED", title: `${n.name}: routes changed`, detail: "New requests follow the new routes. Requests already running stay on the version they started with." }, w.id, "transitions");
  }
  for (const w of next.workflows) if (!baseWf.has(w.id)) add({ classification: "additive", code: "WORKFLOW_ADDED", title: `New workflow ${w.name}`, detail: "Nothing existing uses it." }, w.id);

  // ---- application configuration ----
  const diff = diffSpecs(base, next);
  for (const area of ["form", "table", "dashboard", "page", "branding"] as const) {
    const list = diff.changes.filter((c) => c.area === area);
    const label = area === "branding" ? "branding" : `${area}s`;
    const added = list.filter((c) => c.op === "added").length;
    const other = list.length - added;
    if (other > 0) add({ classification: "compatible", code: "APPLICATION_CHANGED", title: `Application ${label}: ${other} changed or removed`, detail: "Presentation only. Records and running requests are not affected." }, area);
    if (added > 0) add({ classification: "additive", code: "APPLICATION_ADDED", title: `Application ${label}: ${added} added`, detail: "Presentation only." }, area);
  }

  // ---- new errors in the result ----
  const baseErrors = new Set(preflight(base).issues.filter((i) => i.severity === "error").map(errorKey));
  const newErrors = preflight(next).issues.filter((i) => i.severity === "error" && !baseErrors.has(errorKey(i)));

  // ---- resolutions and the migration ----
  const steps: MigrationStep[] = [];
  const problems: Record<string, string> = {};
  const resolved = (i: ImpactItem): boolean => {
    const r = resolutions[i.id];
    if (!r || !i.resolutions.includes(r.kind)) return false;
    if (r.kind === "backfill") {
      const entity = next.entities.find((e) => e.id === i.entityId);
      const field = entity?.fields.find((f) => f.id === i.fieldId);
      if (!entity || !field) {
        problems[i.id] = "The field no longer exists.";
        return false;
      }
      const problem = validateFieldValue({ ...field, required: false }, r.value);
      if (r.value.trim() === "" || problem) {
        problems[i.id] = r.value.trim() === "" ? "Enter the value to fill in." : `That value does not fit ${field.name}: ${problem}.`;
        return false;
      }
      steps.push({ kind: "backfill", entityId: entity.id, entityName: entity.name, fieldName: field.name, value: normalizeValue(field, r.value) as Value, count: i.affectedRecords });
    } else if (r.kind === "migrate") {
      const entity = next.entities.find((e) => e.id === i.entityId);
      const was = base.entities.find((e) => e.id === i.entityId)?.fields.find((f) => f.id === i.fieldId);
      const now = entity?.fields.find((f) => f.id === i.fieldId);
      if (!entity || !was || !now) {
        problems[i.id] = "The field no longer exists.";
        return false;
      }
      steps.push({ kind: "renameKey", entityId: entity.id, entityName: entity.name, from: was.name, to: now.name, count: i.affectedRecords });
    } else if (i.entityId) {
      const entity = next.entities.find((e) => e.id === i.entityId) ?? base.entities.find((e) => e.id === i.entityId);
      steps.push({ kind: "keep", entityId: i.entityId, entityName: entity?.name ?? i.entityId, fieldName: entity?.fields.find((f) => f.id === i.fieldId)?.name ?? "", note: i.title, count: i.affectedRecords });
    }
    return true;
  };
  const blocking: ImpactItem[] = [];
  for (const i of items) {
    if (i.classification === "unsupported") blocking.push(i);
    else if (i.classification === "potentiallyBreaking" && !resolved(i)) blocking.push(i);
  }
  const classification = items.reduce<Classification>((c, i) => (RANK[i.classification] > RANK[c] ? i.classification : c), "none");
  const touched = new Set<string>();
  for (const s of steps) if (s.kind !== "keep") for (const r of data.records) if (r.entityId === s.entityId) touched.add(r.id);
  const migration: MigrationPlan = { steps, recordsTouched: touched.size };
  return { classification, items: items.sort((a, b) => RANK[b.classification] - RANK[a.classification] || a.title.localeCompare(b.title) || (a.id < b.id ? -1 : 1)), blocking, newErrors, resolutionProblems: problems, migration, canApply: blocking.length === 0 && newErrors.length === 0 };
}

function sameConstraints(a: Field, b: Field): boolean {
  return (
    a.validation?.min === b.validation?.min &&
    a.validation?.max === b.validation?.max &&
    a.validation?.maxLength === b.validation?.maxLength &&
    a.format === b.format &&
    JSON.stringify(a.enumValues ?? null) === JSON.stringify(b.enumValues ?? null) &&
    isNumeric(a.fieldType) === isNumeric(b.fieldType)
  );
}

// ---------- what a change touches ----------

export interface AffectedConfiguration {
  /** The steps whose route is decided by a changed rule: the step a transition leads to, with the transition. */
  workflowNodes: Array<{ workflowId: string; workflowName: string; stateId: string; stateLabel: string; role?: string; via: string }>;
  forms: string[];
  tables: string[];
  dashboards: string[];
  pages: string[];
  records: number;
  runningRequests: number;
}

/** Where a set of rules and fields is used: workflow steps, forms, tables, dashboards and pages, and how much data is behind it. */
export function affectedConfiguration(doc: WeaveSpecDocument, subject: { ruleIds?: readonly string[]; fieldIds?: readonly string[]; entityIds?: readonly string[] }, data: ImpactData): AffectedConfiguration {
  const rules = new Set(subject.ruleIds ?? []);
  const fields = new Set(subject.fieldIds ?? []);
  const entityIds = new Set(subject.entityIds ?? []);
  for (const e of doc.entities) if (e.fields.some((f) => fields.has(f.id))) entityIds.add(e.id);
  const entityName = (id: string) => doc.entities.find((e) => e.id === id)?.name ?? id;
  const nodes: AffectedConfiguration["workflowNodes"] = [];
  const wfIds = new Set<string>();
  for (const w of doc.workflows) {
    for (const t of w.transitions) {
      if (!(t.ruleIds ?? []).some((id) => rules.has(id))) continue;
      const to = w.states.find((s) => s.id === t.to);
      if (to && !nodes.some((n) => n.workflowId === w.id && n.stateId === to.id)) nodes.push({ workflowId: w.id, workflowName: w.name, stateId: to.id, stateLabel: to.label, ...(to.role ? { role: to.role } : {}), via: t.label ?? t.event });
      wfIds.add(w.id);
    }
    if (w.entityId && entityIds.has(w.entityId)) wfIds.add(w.id);
  }
  const forms = doc.formDefinitions.filter((f) => entityIds.has(f.entityId) && (fields.size === 0 || f.inputs.some((i) => fields.has(i.fieldId)))).map((f) => `${entityName(f.entityId)} form`);
  const tables = doc.tableDefinitions.filter((t) => entityIds.has(t.entityId) && (fields.size === 0 || t.columns.some((c) => fields.has(c.fieldId)))).map((t) => `${entityName(t.entityId)} table`);
  const dashboards = doc.dashboardDefinitions.filter((d) => d.widgets.some((w) => (w.entityId !== undefined && entityIds.has(w.entityId)) || [w.fieldId, w.groupFieldId, w.dateFieldId].some((f) => f !== undefined && fields.has(f)) || (w.workflowId !== undefined && wfIds.has(w.workflowId)))).map((d) => d.title ?? `${entityName(d.entityId)} dashboard`);
  const pages = (doc.appConfig?.pages ?? []).filter((p) => (p.entityId !== undefined && entityIds.has(p.entityId)) || p.kind === "approvals" && wfIds.size > 0 || (p.kind === "dashboard" && dashboards.length > 0)).map((p) => p.title);
  return {
    workflowNodes: nodes,
    forms,
    tables,
    dashboards,
    pages,
    records: data.records.filter((r) => entityIds.has(r.entityId)).length,
    runningRequests: data.instances.filter((i) => wfIds.has(i.workflowId) && i.status === "active").length,
  };
}
