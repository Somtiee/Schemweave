import type { Value } from "../expression/evaluator";
import { CODES } from "../registry/codes";
import type { Entity, WeaveSpecDocument } from "../weavespec/schema";
import { stableId } from "./ids";
import type { EditIssue, EditResult } from "./edit";

/**
 * Composite unique constraints: a combination of fields whose values together must be unique. Pure.
 *
 * The tuple key is the JSON text of the canonical values in field order. JSON escapes every string, so two different
 * tuples can never produce the same key, whatever characters the values contain (["a|b","c"] and ["a","b|c"] differ).
 */

export type UniqueConstraint = NonNullable<Entity["uniqueConstraints"]>[number];

export const MAX_UNIQUE_CONSTRAINTS = 20;
export const MAX_FIELDS_PER_CONSTRAINT = 8;

function text(v: Value | undefined): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "object") return v.iso;
  const s = String(v);
  return s.trim() === "" ? null : s;
}

/** The key of one record for a constraint, or null when the record cannot collide (an empty field under "distinct"). */
export function tupleKey(entity: Entity, constraint: UniqueConstraint, fields: Readonly<Record<string, Value>>): string | null {
  const parts: Array<string | null> = [];
  for (const id of constraint.fieldIds) {
    const field = entity.fields.find((f) => f.id === id);
    if (!field) return null;
    const value = text(fields[field.name]);
    if (value === null && constraint.nulls === "distinct") return null;
    parts.push(value);
  }
  return JSON.stringify(parts);
}

export const constraintLabel = (entity: Entity, c: UniqueConstraint): string =>
  c.name ?? c.fieldIds.map((id) => entity.fields.find((f) => f.id === id)?.name ?? id).join(" + ");

export interface CompositeViolation {
  constraintId: string;
  label: string;
  /** The values of the combination, in field order. */
  values: Array<string | null>;
  /** Ids of the records that share the combination, at least two. */
  recordIds: string[];
}

/** Groups of existing records that share a combination. Used before a constraint is added, and to check data in bulk. */
export function findDuplicates(entity: Entity, constraint: UniqueConstraint, rows: ReadonlyArray<{ id: string; fields: Readonly<Record<string, Value>> }>): CompositeViolation[] {
  const groups = new Map<string, string[]>();
  for (const r of rows) {
    const key = tupleKey(entity, constraint, r.fields);
    if (key === null) continue;
    groups.set(key, [...(groups.get(key) ?? []), r.id]);
  }
  return [...groups.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([key, ids]) => ({ constraintId: constraint.id, label: constraintLabel(entity, constraint), values: JSON.parse(key) as Array<string | null>, recordIds: ids }));
}

/** Problems for one record about to be stored: a combination another record already has. */
export function compositeProblems(entity: Entity, fields: Readonly<Record<string, Value>>, others: ReadonlyArray<{ id: string; fields: Readonly<Record<string, Value>> }>, selfId?: string): Array<{ field: string; message: string }> {
  const out: Array<{ field: string; message: string }> = [];
  for (const c of entity.uniqueConstraints ?? []) {
    const key = tupleKey(entity, c, fields);
    if (key === null) continue;
    if (others.some((r) => r.id !== selfId && tupleKey(entity, c, r.fields) === key)) {
      const first = entity.fields.find((f) => f.id === c.fieldIds[0])?.name ?? "";
      const shown = (JSON.parse(key) as Array<string | null>).map((v) => (v === null ? "(empty)" : `"${v.slice(0, 40)}"`)).join(", ");
      out.push({ field: first, message: `The combination ${constraintLabel(entity, c)} (${shown}) is already used by another ${entity.name} record.` });
    }
  }
  return out;
}

// ---------- edits ----------

const fail = (code: string, message: string): EditResult => ({ ok: false, issues: [{ code, message } as EditIssue] });

function check(entity: Entity, fieldIds: string[], others: UniqueConstraint[]): EditResult | null {
  const ids = [...new Set(fieldIds)];
  if (ids.length < 2) return fail(CODES.SCHEMA_VIOLATION, "Choose at least two different fields. A single field is made unique on the field itself.");
  if (ids.length > MAX_FIELDS_PER_CONSTRAINT) return fail(CODES.LIMIT_EXCEEDED, `A combination can have at most ${MAX_FIELDS_PER_CONSTRAINT} fields.`);
  if (ids.some((id) => !entity.fields.some((f) => f.id === id))) return fail(CODES.DANGLING_REFERENCE, "A chosen field is not in the entity.");
  const sorted = [...ids].sort().join(",");
  if (others.some((o) => [...o.fieldIds].sort().join(",") === sorted)) return fail(CODES.DUPLICATE_NAME, "This combination of fields is already unique.");
  return null;
}

function withEntity(doc: WeaveSpecDocument, entityId: string, change: (e: Entity) => EditResult | null): EditResult {
  const next = structuredClone(doc);
  const entity = next.entities.find((e) => e.id === entityId);
  if (!entity) return fail(CODES.DANGLING_REFERENCE, "The entity does not exist.");
  const refused = change(entity);
  if (refused) return refused;
  if (entity.uniqueConstraints && entity.uniqueConstraints.length === 0) delete entity.uniqueConstraints;
  return { ok: true, doc: next, notes: [] };
}

export function addUniqueConstraint(doc: WeaveSpecDocument, entityId: string, input: { fieldIds: string[]; nulls: UniqueConstraint["nulls"]; name?: string }): EditResult & { constraintId?: string } {
  let id = "";
  const out = withEntity(doc, entityId, (e) => {
    const list = e.uniqueConstraints ?? [];
    if (list.length >= MAX_UNIQUE_CONSTRAINTS) return fail(CODES.LIMIT_EXCEEDED, `An entity can have at most ${MAX_UNIQUE_CONSTRAINTS} unique combinations.`);
    const refused = check(e, input.fieldIds, list);
    if (refused) return refused;
    const fieldIds = [...new Set(input.fieldIds)];
    id = stableId("uq", e.id, ...fieldIds);
    const name = input.name?.trim();
    e.uniqueConstraints = [...list, { id, fieldIds, nulls: input.nulls, ...(name ? { name: name.slice(0, 64) } : {}) }];
    return null;
  });
  return out.ok ? { ...out, constraintId: id } : out;
}

export function updateUniqueConstraint(doc: WeaveSpecDocument, entityId: string, constraintId: string, input: { fieldIds: string[]; nulls: UniqueConstraint["nulls"]; name?: string }): EditResult {
  return withEntity(doc, entityId, (e) => {
    const list = e.uniqueConstraints ?? [];
    const at = list.findIndex((c) => c.id === constraintId);
    if (at < 0) return fail(CODES.DANGLING_REFERENCE, "The unique combination does not exist.");
    const refused = check(e, input.fieldIds, list.filter((c) => c.id !== constraintId));
    if (refused) return refused;
    const name = input.name?.trim();
    // The id stays, so anything that names the constraint keeps pointing at it.
    list[at] = { id: constraintId, fieldIds: [...new Set(input.fieldIds)], nulls: input.nulls, ...(name ? { name: name.slice(0, 64) } : {}) };
    e.uniqueConstraints = list;
    return null;
  });
}

export function removeUniqueConstraint(doc: WeaveSpecDocument, entityId: string, constraintId: string): EditResult {
  return withEntity(doc, entityId, (e) => {
    const list = e.uniqueConstraints ?? [];
    if (!list.some((c) => c.id === constraintId)) return fail(CODES.DANGLING_REFERENCE, "The unique combination does not exist.");
    e.uniqueConstraints = list.filter((c) => c.id !== constraintId);
    return null;
  });
}

/** A field that is part of a combination cannot be removed silently: the edit that removes it drops it from each combination. */
export function dropFieldFromConstraints(entity: Entity, fieldId: string): string[] {
  const notes: string[] = [];
  if (!entity.uniqueConstraints) return notes;
  const kept: UniqueConstraint[] = [];
  for (const c of entity.uniqueConstraints) {
    if (!c.fieldIds.includes(fieldId)) kept.push(c);
    else notes.push(`the unique combination ${constraintLabel(entity, c)} was removed, because it used the removed field`);
  }
  if (kept.length === 0) delete entity.uniqueConstraints;
  else entity.uniqueConstraints = kept;
  return notes;
}
