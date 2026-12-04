import { stableId } from "./ids";
import { dropFieldFromConstraints } from "./composite";
import { validateFieldValue } from "./validateValue";
import { CODES } from "../registry/codes";
import * as D from "../numeric/decimal";
import type { Entity, Field, SourceReference, WeaveSpecDocument } from "../weavespec/schema";

/**
 * Pure edit operations for the schema designer. Each takes a document and returns a new document, or the reasons
 * it refused. Removing something removes every reference to it too, so an edit never leaves a dangling reference.
 * Nothing here saves anything: the caller validates the whole document before it is stored.
 */

export interface EditIssue {
  code: string;
  message: string;
}
export type EditResult = { ok: true; doc: WeaveSpecDocument; notes: string[] } | { ok: false; issues: EditIssue[] };

export const MAX_NAME = 64;
const fail = (code: string, message: string): EditResult => ({ ok: false, issues: [{ code, message }] });
const done = (doc: WeaveSpecDocument, notes: string[] = []): EditResult => ({ ok: true, doc, notes });
const clone = (doc: WeaveSpecDocument): WeaveSpecDocument => structuredClone(doc);

/** Requirement 15.9, plus a case-insensitive comparison so that "item" and "Item" cannot coexist. */
export function nameProblem(name: string, others: readonly string[]): EditIssue | null {
  const trimmed = name.trim();
  if (trimmed.length === 0) return { code: CODES.SCHEMA_VIOLATION, message: "The name is empty." };
  if (trimmed.length > MAX_NAME) return { code: CODES.SCHEMA_VIOLATION, message: `The name is longer than ${MAX_NAME} characters.` };
  if (others.some((o) => o.toLowerCase() === trimmed.toLowerCase())) return { code: CODES.DUPLICATE_NAME, message: "Another element already has this name." };
  return null;
}

const findEntity = (doc: WeaveSpecDocument, id: string): Entity | undefined => doc.entities.find((e) => e.id === id);

/** Ids that are free in the document, derived from a seed so that the same edit gives the same ids. */
function freshId(doc: WeaveSpecDocument, prefix: string, seed: string): string {
  const used = new Set<string>();
  const add = (id: string) => used.add(id);
  add(doc.workspaceMeta.id);
  doc.importedDocuments.forEach((x) => add(x.id));
  doc.documentRevisions.forEach((x) => add(x.id));
  doc.entities.forEach((e) => {
    add(e.id);
    e.fields.forEach((f) => add(f.id));
  });
  doc.relationships.forEach((x) => add(x.id));
  doc.businessRules.forEach((x) => add(x.id));
  doc.roles.forEach((x) => add(x.id));
  doc.workflows.forEach((w) => {
    add(w.id);
    w.states.forEach((s) => add(s.id));
    w.transitions.forEach((t) => add(t.id));
  });
  doc.formDefinitions.forEach((x) => add(x.id));
  doc.tableDefinitions.forEach((x) => add(x.id));
  doc.dashboardDefinitions.forEach((d) => {
    add(d.id);
    d.widgets.forEach((w) => add(w.id));
  });
  doc.applicationVersions.forEach((x) => add(x.id));
  doc.simulationScenarios.forEach((s) => {
    add(s.id);
    s.assertions.forEach((a) => add(a.id));
  });
  doc.auditEvents.forEach((x) => add(x.id));
  doc.appConfig?.pages.forEach((x) => {
    add(x.id);
    x.blocks?.forEach((b) => {
      add(b.id);
      if (b.kind === "metric") add(b.widget.id);
    });
  });
  let n = 0;
  let id = stableId(prefix, seed);
  while (used.has(id)) id = stableId(prefix, seed, ++n);
  return id;
}

export const newIdIn = freshId;

type Block = NonNullable<NonNullable<WeaveSpecDocument["appConfig"]>["pages"][number]["blocks"]>[number];

/** Removes the page layout blocks that match, in place. A page left with no block goes back to its built-in view. Returns how many were removed. */
function pruneBlocks(doc: WeaveSpecDocument, drop: (b: Block) => boolean): number {
  let removed = 0;
  for (const p of doc.appConfig?.pages ?? []) {
    if (!p.blocks) continue;
    const kept = p.blocks.filter((b) => !drop(b));
    removed += p.blocks.length - kept.length;
    if (kept.length === 0) delete p.blocks;
    else p.blocks = kept;
  }
  return removed;
}

export function addEntity(doc: WeaveSpecDocument, name: string): EditResult {
  const problem = nameProblem(name, doc.entities.map((e) => e.name));
  if (problem) return { ok: false, issues: [problem] };
  const next = clone(doc);
  const id = freshId(next, "ent", name.trim());
  next.entities.push({
    id,
    name: name.trim(),
    fields: [{ id: freshId(next, "fld", `${id}:id`), name: "id", fieldType: "string", isPrimaryKey: true, required: true, unique: true, sourceReferences: [] }],
    sourceReferences: [],
  });
  return done(next, ["A primary key field named id was added; rename or replace it."]);
}

export function renameEntity(doc: WeaveSpecDocument, entityId: string, name: string): EditResult {
  const entity = findEntity(doc, entityId);
  if (!entity) return fail(CODES.DANGLING_REFERENCE, "The entity does not exist.");
  const problem = nameProblem(name, doc.entities.filter((e) => e.id !== entityId).map((e) => e.name));
  if (problem) return { ok: false, issues: [problem] };
  const next = clone(doc);
  (findEntity(next, entityId) as Entity).name = name.trim();
  return done(next);
}

/** Removes an entity and everything that points at it. The notes list what else was removed. */
export function removeEntity(doc: WeaveSpecDocument, entityId: string): EditResult {
  const entity = findEntity(doc, entityId);
  if (!entity) return fail(CODES.DANGLING_REFERENCE, "The entity does not exist.");
  const next = clone(doc);
  const notes: string[] = [];
  const removedFieldIds = new Set(entity.fields.map((f) => f.id));
  next.entities = next.entities.filter((e) => e.id !== entityId);
  const relCount = next.relationships.length;
  next.relationships = next.relationships.filter((r) => r.fromEntityId !== entityId && r.toEntityId !== entityId);
  if (relCount !== next.relationships.length) notes.push(`${relCount - next.relationships.length} relationship(s) removed`);
  for (const e of next.entities) {
    for (const f of e.fields) {
      if (f.foreignKey?.entityId === entityId) {
        delete f.foreignKey;
        if (f.fieldType === "reference") f.fieldType = "string";
        notes.push(`${e.name}.${f.name} is no longer a foreign key`);
      }
    }
  }
  const defs = next.formDefinitions.length + next.tableDefinitions.length + next.dashboardDefinitions.length;
  next.formDefinitions = next.formDefinitions.filter((x) => x.entityId !== entityId);
  next.tableDefinitions = next.tableDefinitions.filter((x) => x.entityId !== entityId);
  next.dashboardDefinitions = next.dashboardDefinitions
    .filter((x) => x.entityId !== entityId)
    .map((d) => ({ ...d, widgets: d.widgets.filter((w) => w.entityId !== entityId) }));
  const defsAfter = next.formDefinitions.length + next.tableDefinitions.length + next.dashboardDefinitions.length;
  if (defs !== defsAfter) notes.push(`${defs - defsAfter} form, table or dashboard definition(s) removed`);
  for (const s of next.simulationScenarios) delete s.initialRecords[entityId];
  const blocks = pruneBlocks(next, (b) => (b.kind === "records" ? b.entityId === entityId : b.kind === "metric" && b.widget.entityId === entityId));
  if (blocks > 0) notes.push(`${blocks} page layout block(s) removed`);
  void removedFieldIds;
  return done(next, notes);
}

export function addField(doc: WeaveSpecDocument, entityId: string, name: string): EditResult {
  const entity = findEntity(doc, entityId);
  if (!entity) return fail(CODES.DANGLING_REFERENCE, "The entity does not exist.");
  const problem = nameProblem(name, entity.fields.map((f) => f.name));
  if (problem) return { ok: false, issues: [problem] };
  const next = clone(doc);
  const target = findEntity(next, entityId) as Entity;
  target.fields.push({ id: freshId(next, "fld", `${entityId}:${name.trim()}`), name: name.trim(), fieldType: "string", isPrimaryKey: false, sourceReferences: [] });
  return done(next);
}

export function removeField(doc: WeaveSpecDocument, entityId: string, fieldId: string): EditResult {
  const entity = findEntity(doc, entityId);
  const field = entity?.fields.find((f) => f.id === fieldId);
  if (!entity || !field) return fail(CODES.DANGLING_REFERENCE, "The field does not exist.");
  if (field.isPrimaryKey && entity.fields.filter((f) => f.isPrimaryKey).length === 1) {
    return fail(CODES.MISSING_PRIMARY_KEY, "This is the only primary key field. Make another field the primary key first.");
  }
  const next = clone(doc);
  const notes: string[] = [];
  const target = findEntity(next, entityId) as Entity;
  target.fields = target.fields.filter((f) => f.id !== fieldId);
  notes.push(...dropFieldFromConstraints(target, fieldId));
  for (const form of next.formDefinitions) form.inputs = form.inputs.filter((i) => i.fieldId !== fieldId);
  for (const t of next.tableDefinitions) t.columns = t.columns.filter((c) => c.fieldId !== fieldId);
  const blocks = pruneBlocks(next, (b) => b.kind === "metric" && [b.widget.fieldId, b.widget.groupFieldId, b.widget.dateFieldId].includes(fieldId));
  if (blocks > 0) notes.push(`${blocks} page layout metric(s) that used the field removed`);
  for (const e of next.entities) {
    for (const f of e.fields) {
      if (f.foreignKey?.fieldId === fieldId) {
        delete f.foreignKey.fieldId;
        notes.push(`${e.name}.${f.name} now points at the whole entity`);
      }
    }
  }
  return done(next, notes);
}

export function renameField(doc: WeaveSpecDocument, entityId: string, fieldId: string, name: string): EditResult {
  const entity = findEntity(doc, entityId);
  if (!entity?.fields.some((f) => f.id === fieldId)) return fail(CODES.DANGLING_REFERENCE, "The field does not exist.");
  const problem = nameProblem(name, entity.fields.filter((f) => f.id !== fieldId).map((f) => f.name));
  if (problem) return { ok: false, issues: [problem] };
  const next = clone(doc);
  const f = (findEntity(next, entityId) as Entity).fields.find((x) => x.id === fieldId) as Field;
  f.name = name.trim();
  return done(next, ["Rules that mention the old field name are not rewritten; check them in the rule review."]);
}

export interface FieldPatch {
  fieldType?: Field["fieldType"];
  isPrimaryKey?: boolean;
  required?: boolean;
  unique?: boolean;
  defaultValue?: string | null;
  format?: Field["format"] | null;
  enumValues?: string[] | null;
  validation?: { min?: string | null; max?: string | null; maxLength?: number | null };
  foreignKey?: { entityId: string; fieldId?: string } | null;
}

/** Changes the properties of a field. A retype to any field type is allowed; defaults and limits must still fit. */
export function updateField(doc: WeaveSpecDocument, entityId: string, fieldId: string, patch: FieldPatch): EditResult {
  const entity = findEntity(doc, entityId);
  if (!entity?.fields.some((f) => f.id === fieldId)) return fail(CODES.DANGLING_REFERENCE, "The field does not exist.");
  const next = clone(doc);
  const target = findEntity(next, entityId) as Entity;
  const f = target.fields.find((x) => x.id === fieldId) as Field;
  if (patch.fieldType !== undefined) {
    f.fieldType = patch.fieldType;
    if (patch.fieldType !== "enum") delete f.enumValues;
    if (patch.fieldType !== "reference" && patch.foreignKey === undefined && f.foreignKey) delete f.foreignKey;
  }
  if (patch.enumValues !== undefined) {
    if (patch.enumValues === null) delete f.enumValues;
    else f.enumValues = [...new Set(patch.enumValues.map((v) => v.trim()).filter(Boolean))].slice(0, 50);
  }
  if (patch.isPrimaryKey !== undefined) {
    f.isPrimaryKey = patch.isPrimaryKey;
    if (patch.isPrimaryKey) {
      f.required = true;
      f.unique = true;
    }
  }
  if (patch.required !== undefined) f.required = patch.required;
  if (patch.unique !== undefined) f.unique = patch.unique;
  if (patch.format !== undefined) {
    if (patch.format === null) delete f.format;
    else f.format = patch.format;
  }
  if (patch.validation) {
    const v = { ...(f.validation ?? {}) };
    for (const key of ["min", "max"] as const) {
      const value = patch.validation[key];
      if (value === undefined) continue;
      if (value === null || value.trim() === "") delete v[key];
      else if (D.parseDecimal(value.trim()) === null) return fail(CODES.INCOMPATIBLE_FIELD_TYPE, `${key === "min" ? "The minimum" : "The maximum"} must be a plain number.`);
      else v[key] = value.trim();
    }
    if (patch.validation.maxLength !== undefined) {
      if (patch.validation.maxLength === null) delete v.maxLength;
      else v.maxLength = patch.validation.maxLength;
    }
    if (v.min !== undefined && v.max !== undefined && D.cmp(D.parseDecimal(v.min) as D.Decimal, D.parseDecimal(v.max) as D.Decimal) > 0) {
      return fail(CODES.INCOMPATIBLE_FIELD_TYPE, "The minimum is larger than the maximum.");
    }
    if (Object.keys(v).length === 0) delete f.validation;
    else f.validation = v;
  }
  if (patch.foreignKey !== undefined) {
    if (patch.foreignKey === null) {
      delete f.foreignKey;
      if (f.fieldType === "reference") f.fieldType = "string";
    } else {
      const to = findEntity(next, patch.foreignKey.entityId);
      if (!to) return fail(CODES.DANGLING_REFERENCE, "The entity this field should point at does not exist.");
      if (patch.foreignKey.fieldId !== undefined && !to.fields.some((x) => x.id === patch.foreignKey?.fieldId)) {
        return fail(CODES.DANGLING_REFERENCE, "The field this foreign key should point at does not exist.");
      }
      f.foreignKey = patch.foreignKey.fieldId ? { entityId: patch.foreignKey.entityId, fieldId: patch.foreignKey.fieldId } : { entityId: patch.foreignKey.entityId };
      f.fieldType = "reference";
    }
  }
  if (patch.defaultValue !== undefined) {
    if (patch.defaultValue === null || patch.defaultValue === "") delete f.defaultValue;
    else f.defaultValue = patch.defaultValue;
  }
  if (f.defaultValue !== undefined) {
    const problem = validateFieldValue({ ...f, required: false }, f.defaultValue);
    if (problem) return fail(CODES.INCOMPATIBLE_FIELD_TYPE, `The default value does not fit the field: ${problem}.`);
  }
  if (f.fieldType === "enum" && (f.enumValues ?? []).length === 0) return fail(CODES.INCOMPATIBLE_FIELD_TYPE, "An enumeration field needs at least one value.");
  if (!f.isPrimaryKey && patch.isPrimaryKey === false && !target.fields.some((x) => x.isPrimaryKey)) {
    return fail(CODES.MISSING_PRIMARY_KEY, "An entity needs a primary key. Make another field the primary key first.");
  }
  return done(next);
}

export type Cardinality = "one-to-one" | "one-to-many" | "many-to-many";

/** Any relationship may be defined by hand. The overlap heuristics only suggest; they never refuse (Requirement 15.10). */
export function addRelationship(doc: WeaveSpecDocument, fromEntityId: string, toEntityId: string, cardinality: Cardinality, sourceReferences: SourceReference[] = []): EditResult {
  if (!findEntity(doc, fromEntityId) || !findEntity(doc, toEntityId)) return fail(CODES.DANGLING_REFERENCE, "Both entities must exist.");
  if (doc.relationships.some((r) => r.fromEntityId === fromEntityId && r.toEntityId === toEntityId)) {
    return fail(CODES.DUPLICATE_ID, "These entities already have a relationship in this direction.");
  }
  const next = clone(doc);
  next.relationships.push({ id: freshId(next, "rel", `${fromEntityId}:${toEntityId}`), fromEntityId, toEntityId, cardinality, sourceReferences: sourceReferences.slice(0, 20) });
  return done(next);
}

export function removeRelationship(doc: WeaveSpecDocument, relationshipId: string): EditResult {
  if (!doc.relationships.some((r) => r.id === relationshipId)) return fail(CODES.DANGLING_REFERENCE, "The relationship does not exist.");
  const next = clone(doc);
  next.relationships = next.relationships.filter((r) => r.id !== relationshipId);
  return done(next);
}

export function setCardinality(doc: WeaveSpecDocument, relationshipId: string, cardinality: Cardinality): EditResult {
  if (!doc.relationships.some((r) => r.id === relationshipId)) return fail(CODES.DANGLING_REFERENCE, "The relationship does not exist.");
  const next = clone(doc);
  (next.relationships.find((r) => r.id === relationshipId) as { cardinality: Cardinality }).cardinality = cardinality;
  return done(next);
}

function mergeRefs(a: SourceReference[], b: SourceReference[]): SourceReference[] {
  const seen = new Set(a.map((r) => `${r.documentRevisionId}|${r.location}`));
  const out = [...a];
  for (const r of b) if (!seen.has(`${r.documentRevisionId}|${r.location}`)) out.push(r);
  return out.slice(0, 20);
}

/**
 * Merges two or more entities into the first one (Requirement 15.4). The result holds the union of the fields and
 * source references. A field with the same name and type is kept once, with both sources. A field with the same name
 * and another type is kept and renamed with a numbered suffix. Everything that pointed at a merged entity now points
 * at the first one. Only the first entity's primary key fields stay primary.
 */
export function mergeEntities(doc: WeaveSpecDocument, entityIds: string[], name?: string): EditResult {
  const ids = [...new Set(entityIds)];
  if (ids.length < 2) return fail(CODES.SCHEMA_VIOLATION, "Choose at least two entities to merge.");
  const entities = ids.map((id) => findEntity(doc, id));
  if (entities.some((e) => !e)) return fail(CODES.DANGLING_REFERENCE, "A chosen entity does not exist.");
  const keepId = ids[0] as string;
  const mergedName = (name ?? (entities[0] as Entity).name).trim();
  const problem = nameProblem(mergedName, doc.entities.filter((e) => !ids.includes(e.id)).map((e) => e.name));
  if (problem) return { ok: false, issues: [problem] };

  const next = clone(doc);
  const keep = findEntity(next, keepId) as Entity;
  keep.name = mergedName;
  const fieldIdMap = new Map<string, string>();
  const notes: string[] = [];
  for (const id of ids.slice(1)) {
    const other = findEntity(next, id) as Entity;
    keep.sourceReferences = mergeRefs(keep.sourceReferences, other.sourceReferences);
    for (const f of other.fields) {
      const same = keep.fields.find((k) => k.name.toLowerCase() === f.name.toLowerCase());
      if (same && same.fieldType === f.fieldType) {
        same.sourceReferences = mergeRefs(same.sourceReferences, f.sourceReferences);
        fieldIdMap.set(f.id, same.id);
        continue;
      }
      let fieldName = f.name;
      let n = 2;
      while (keep.fields.some((k) => k.name.toLowerCase() === fieldName.toLowerCase())) fieldName = `${f.name.slice(0, 58)} ${n++}`;
      if (fieldName !== f.name) notes.push(`${f.name} was renamed ${fieldName} because ${keep.name} already has a ${same ? "different-type " : ""}field with that name`);
      keep.fields.push({ ...f, name: fieldName, isPrimaryKey: false });
    }
  }
  const drop = new Set(ids.slice(1));
  next.entities = next.entities.filter((e) => !drop.has(e.id));
  const repoint = (id: string) => (drop.has(id) ? keepId : id);
  next.relationships = next.relationships
    .map((r) => ({ ...r, fromEntityId: repoint(r.fromEntityId), toEntityId: repoint(r.toEntityId) }))
    .filter((r) => r.fromEntityId !== r.toEntityId);
  const seenRel = new Set<string>();
  next.relationships = next.relationships.filter((r) => {
    const k = `${r.fromEntityId}|${r.toEntityId}`;
    if (seenRel.has(k)) return false;
    seenRel.add(k);
    return true;
  });
  for (const e of next.entities) {
    for (const f of e.fields) {
      if (f.foreignKey) {
        const mapped = f.foreignKey.fieldId ? (fieldIdMap.get(f.foreignKey.fieldId) ?? f.foreignKey.fieldId) : undefined;
        f.foreignKey = { entityId: repoint(f.foreignKey.entityId), ...(mapped ? { fieldId: mapped } : {}) };
      }
    }
  }
  const remapFields = <T extends { fieldId: string }>(items: T[]): T[] => {
    const seen = new Set<string>();
    return items.map((i) => ({ ...i, fieldId: fieldIdMap.get(i.fieldId) ?? i.fieldId })).filter((i) => (seen.has(i.fieldId) ? false : (seen.add(i.fieldId), true)));
  };
  for (const form of next.formDefinitions) {
    if (drop.has(form.entityId)) form.entityId = keepId;
    form.inputs = remapFields(form.inputs);
  }
  for (const t of next.tableDefinitions) {
    if (drop.has(t.entityId)) t.entityId = keepId;
    t.columns = remapFields(t.columns);
  }
  next.formDefinitions = dedupeByEntity(next.formDefinitions);
  next.tableDefinitions = dedupeByEntity(next.tableDefinitions);
  for (const d of next.dashboardDefinitions) {
    if (drop.has(d.entityId)) d.entityId = keepId;
    for (const w of d.widgets) if (drop.has(w.entityId)) w.entityId = keepId;
  }
  next.dashboardDefinitions = dedupeByEntity(next.dashboardDefinitions);
  for (const p of next.appConfig?.pages ?? []) {
    for (const b of p.blocks ?? []) {
      if (b.kind === "records" && drop.has(b.entityId)) b.entityId = keepId;
      if (b.kind !== "metric") continue;
      const w = b.widget;
      if (drop.has(w.entityId)) w.entityId = keepId;
      for (const k of ["fieldId", "groupFieldId", "dateFieldId"] as const) {
        const v = w[k];
        if (v !== undefined && fieldIdMap.has(v)) w[k] = fieldIdMap.get(v);
      }
    }
  }
  for (const s of next.simulationScenarios) {
    for (const id of drop) {
      const rows = s.initialRecords[id];
      if (rows) s.initialRecords[keepId] = [...(s.initialRecords[keepId] ?? []), ...rows];
      delete s.initialRecords[id];
    }
  }
  return done(next, notes);
}

function dedupeByEntity<T extends { entityId: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((i) => (seen.has(i.entityId) ? false : (seen.add(i.entityId), true)));
}

/**
 * Splits one entity into two (Requirement 15.4). The first keeps the original id and the fields assigned to "a";
 * the second is new and holds the fields assigned to "b". Every field goes to exactly one side.
 * The first entity must keep a primary key. The second gets a generated `id` key when none of its fields is one.
 */
export function splitEntity(doc: WeaveSpecDocument, entityId: string, assignment: Record<string, "a" | "b">, nameA: string, nameB: string): EditResult {
  const entity = findEntity(doc, entityId);
  if (!entity) return fail(CODES.DANGLING_REFERENCE, "The entity does not exist.");
  const missing = entity.fields.filter((f) => assignment[f.id] !== "a" && assignment[f.id] !== "b");
  if (missing.length > 0) return fail(CODES.SCHEMA_VIOLATION, `Assign every field to one side. Not assigned: ${missing.map((f) => f.name).join(", ")}.`);
  const sideA = entity.fields.filter((f) => assignment[f.id] === "a");
  const sideB = entity.fields.filter((f) => assignment[f.id] === "b");
  if (sideA.length === 0 || sideB.length === 0) return fail(CODES.SCHEMA_VIOLATION, "Each new entity needs at least one field.");
  if (!sideA.some((f) => f.isPrimaryKey)) return fail(CODES.MISSING_PRIMARY_KEY, `${nameA.trim() || "The first entity"} keeps the original entity, so it must keep a primary key field.`);
  const others = doc.entities.filter((e) => e.id !== entityId).map((e) => e.name);
  const pa = nameProblem(nameA, others);
  if (pa) return { ok: false, issues: [pa] };
  const pb = nameProblem(nameB, [...others, nameA.trim()]);
  if (pb) return { ok: false, issues: [pb] };

  const next = clone(doc);
  const a = findEntity(next, entityId) as Entity;
  const bId = freshId(next, "ent", `${entityId}:split:${nameB.trim()}`);
  const bFields = a.fields.filter((f) => assignment[f.id] === "b");
  a.name = nameA.trim();
  a.fields = a.fields.filter((f) => assignment[f.id] === "a");
  const notes: string[] = [];
  if (!bFields.some((f) => f.isPrimaryKey)) {
    bFields.unshift({ id: freshId(next, "fld", `${bId}:id`), name: bFields.some((f) => f.name.toLowerCase() === "id") ? "key" : "id", fieldType: "string", isPrimaryKey: true, required: true, unique: true, sourceReferences: [] });
    notes.push(`${nameB.trim()} had no primary key field, so a generated key field was added.`);
  }
  next.entities.push({ id: bId, name: nameB.trim(), fields: bFields, sourceReferences: a.sourceReferences.slice(0, 20) });
  const moved = new Set(bFields.map((f) => f.id));
  for (const form of next.formDefinitions) {
    if (form.entityId === entityId) form.inputs = form.inputs.filter((i) => !moved.has(i.fieldId));
  }
  for (const t of next.tableDefinitions) {
    if (t.entityId === entityId) t.columns = t.columns.filter((c) => !moved.has(c.fieldId));
  }
  for (const e of next.entities) {
    for (const f of e.fields) {
      if (f.foreignKey?.fieldId && moved.has(f.foreignKey.fieldId)) f.foreignKey = { entityId: bId, fieldId: f.foreignKey.fieldId };
    }
  }
  return done(next, notes);
}
