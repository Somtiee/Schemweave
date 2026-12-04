import { acceptEntityProposal } from "../schema/accept";
import { newIdIn, nameProblem, removeField, updateField } from "../schema/edit";
import { proposeEntities, type EntityProposal, type FieldProposal, type SchemaSource } from "../schema/infer";
import { stableId } from "../schema/ids";
import type { Entity, Field, WeaveSpecDocument } from "../weavespec/schema";

/**
 * Schema changes caused by a revised data file, as WeaveSync reads them. Each table of the old and the new revision is read
 * the same way the first import read it, the two readings are compared column by column, and the differences are
 * mapped onto the entities of the draft. A column the person already customised is left alone, and a table that
 * vanished never removes an entity: that is shown so a person can decide.
 */

export type SchemaChangeKind = "addField" | "removeField" | "retypeField" | "enumValues" | "addEntity" | "entityOrphaned";

export interface SchemaChange {
  id: string;
  kind: SchemaChangeKind;
  entityId: string;
  entityName: string;
  fieldId?: string;
  fieldName?: string;
  from?: string;
  to?: string;
  addedValues?: string[];
  removedValues?: string[];
  fieldProposal?: FieldProposal;
  entityProposal?: EntityProposal;
  summary: string;
  /** Shown for information: it cannot be applied here. */
  informational: boolean;
}

export interface SchemaRebase {
  entityId: string;
  /** Absent for the entity itself. */
  fieldId?: string;
  location: string;
}

export interface SchemaChangeSet {
  changes: SchemaChange[];
  /** Source references that move to the new revision whatever else is decided. */
  rebase: SchemaRebase[];
  /** Columns the person changed by hand, which the revision did not overwrite. */
  keptCustomisations: string[];
}

const lower = (s: string) => s.trim().toLowerCase();

export function proposeSchemaChanges(input: { base: WeaveSpecDocument; oldSource: SchemaSource; newSource: SchemaSource }): SchemaChangeSet {
  const { base, oldSource, newSource } = input;
  const oldProps = proposeEntities([oldSource]);
  const newProps = proposeEntities([newSource]);
  const changes: SchemaChange[] = [];
  const rebase: SchemaRebase[] = [];
  const kept: string[] = [];
  const usedNew = new Set<string>();

  const draftEntityFor = (op: EntityProposal): Entity | undefined =>
    base.entities.find((e) => e.sourceReferences.some((s) => s.documentRevisionId === oldSource.revisionId && s.location === op.sourceLocation)) ?? base.entities.find((e) => lower(e.name) === lower(op.name));

  for (const op of oldProps) {
    const np =
      newProps.find((n) => !usedNew.has(n.key) && n.tableTitle === op.tableTitle) ??
      newProps.find((n) => !usedNew.has(n.key) && lower(n.name) === lower(op.name)) ??
      newProps.find((n) => !usedNew.has(n.key) && n.fields.map((f) => lower(f.name)).join("|") === op.fields.map((f) => lower(f.name)).join("|"));
    const entity = draftEntityFor(op);
    if (!entity) continue; // the table was never accepted into the model
    if (!np) {
      changes.push({ id: stableId("sc", entity.id, "orphaned"), kind: "entityOrphaned", entityId: entity.id, entityName: entity.name, summary: `The table behind ${entity.name} is not in the revision. The entity and its records stay; remove it in the schema designer if it is no longer needed.`, informational: true });
      continue;
    }
    usedNew.add(np.key);
    rebase.push({ entityId: entity.id, location: np.sourceLocation });
    const oldBy = new Map(op.fields.map((f) => [lower(f.name), f]));
    const newBy = new Map(np.fields.map((f) => [lower(f.name), f]));
    const fieldOf = (name: string): Field | undefined => entity.fields.find((f) => lower(f.name) === lower(name));

    for (const nf of np.fields) {
      const oldF = oldBy.get(lower(nf.name));
      const df = fieldOf(nf.name);
      if (!oldF) {
        if (!df) changes.push({ id: stableId("sc", entity.id, "add", nf.name), kind: "addField", entityId: entity.id, entityName: entity.name, fieldName: nf.name, to: nf.fieldType, fieldProposal: nf, summary: `New column "${nf.name}" (${nf.fieldType}) would become an optional field of ${entity.name}.`, informational: false });
        continue;
      }
      if (!df) continue; // the person removed this field from the model
      rebase.push({ entityId: entity.id, fieldId: df.id, location: nf.sourceLocation });
      if (oldF.fieldType !== nf.fieldType) {
        if (df.fieldType !== oldF.fieldType) kept.push(`${entity.name}.${df.name}: the type was changed by hand to ${df.fieldType}, so the revision's ${nf.fieldType} is not proposed`);
        else if (nf.fieldType !== "enum") changes.push({ id: stableId("sc", df.id, "type"), kind: "retypeField", entityId: entity.id, entityName: entity.name, fieldId: df.id, fieldName: df.name, from: df.fieldType, to: nf.fieldType, summary: `${entity.name}.${df.name} changes from ${df.fieldType} to ${nf.fieldType}.`, informational: false });
        else if (nf.fieldType === "enum" && (nf.enumValues ?? []).length > 0) changes.push({ id: stableId("sc", df.id, "type"), kind: "retypeField", entityId: entity.id, entityName: entity.name, fieldId: df.id, fieldName: df.name, from: df.fieldType, to: "enum", fieldProposal: nf, summary: `${entity.name}.${df.name} changes from ${df.fieldType} to a list of ${nf.enumValues?.length} values.`, informational: false });
      }
      if (df.fieldType === "enum" && nf.fieldType === "enum") {
        const have = new Set(df.enumValues ?? []);
        const added = (nf.enumValues ?? []).filter((v) => !have.has(v));
        const removed = (oldF.enumValues ?? []).filter((v) => !(nf.enumValues ?? []).includes(v) && have.has(v));
        if (added.length > 0 || removed.length > 0) changes.push({ id: stableId("sc", df.id, "enum"), kind: "enumValues", entityId: entity.id, entityName: entity.name, fieldId: df.id, fieldName: df.name, addedValues: added, removedValues: removed, summary: `${entity.name}.${df.name} values: ${added.length > 0 ? `add ${added.join(", ")}` : ""}${added.length > 0 && removed.length > 0 ? "; " : ""}${removed.length > 0 ? `remove ${removed.join(", ")}` : ""}.`, informational: false });
      }
    }
    for (const oldField of op.fields) {
      if (newBy.has(lower(oldField.name))) continue;
      const df = fieldOf(oldField.name);
      if (!df) continue;
      changes.push({ id: stableId("sc", df.id, "remove"), kind: "removeField", entityId: entity.id, entityName: entity.name, fieldId: df.id, fieldName: df.name, from: df.fieldType, summary: `The column "${oldField.name}" is not in the revision, so ${entity.name}.${df.name} would be removed from the model. Existing records keep their values.`, informational: false });
    }
  }
  for (const np of newProps) {
    if (usedNew.has(np.key)) continue;
    if (base.entities.some((e) => lower(e.name) === lower(np.name))) continue;
    if (np.primaryKeyFieldKey === null) continue;
    changes.push({ id: stableId("sc", "entity", np.key), kind: "addEntity", entityId: stableId("ent", np.key), entityName: np.name, entityProposal: np, summary: `A new table "${np.tableTitle}" would add the entity ${np.name} with ${np.fields.length} fields.`, informational: false });
  }
  changes.sort((a, b) => a.entityName.localeCompare(b.entityName) || a.kind.localeCompare(b.kind) || (a.fieldName ?? "").localeCompare(b.fieldName ?? "") || (a.id < b.id ? -1 : 1));
  return { changes, rebase, keptCustomisations: kept };
}

export interface SchemaApplyResult {
  doc: WeaveSpecDocument;
  applied: boolean;
  note: string;
}

export function applySchemaChange(doc: WeaveSpecDocument, change: SchemaChange, ctx: { newRevisionId: string }): SchemaApplyResult {
  const refuse = (note: string): SchemaApplyResult => ({ doc, applied: false, note });
  if (change.informational) return refuse("information only");
  const entity = doc.entities.find((e) => e.id === change.entityId);
  switch (change.kind) {
    case "addEntity": {
      if (!change.entityProposal) return refuse("no proposal");
      const out = acceptEntityProposal(doc, change.entityProposal, {});
      return out.ok ? { doc: out.doc, applied: true, note: "entity added" } : refuse(out.issues[0]?.message ?? "the entity could not be added");
    }
    case "addField": {
      const p = change.fieldProposal;
      if (!entity || !p) return refuse("the entity no longer exists");
      const problem = nameProblem(p.name, entity.fields.map((f) => f.name));
      if (problem) return refuse(problem.message);
      const field: Field = { id: newIdIn(doc, "fld", `${entity.id}:${p.name}`), name: p.name, fieldType: p.fieldType, isPrimaryKey: false, sourceReferences: [{ documentRevisionId: ctx.newRevisionId, location: p.sourceLocation }] };
      if (p.fieldType === "enum") {
        if ((p.enumValues ?? []).length === 0) field.fieldType = "string";
        else field.enumValues = p.enumValues?.slice(0, 50) ?? [];
      }
      if (p.format && field.fieldType === "string") field.format = p.format;
      return { doc: { ...doc, entities: doc.entities.map((e) => (e.id === entity.id ? { ...e, fields: [...e.fields, field] } : e)) }, applied: true, note: "optional field added" };
    }
    case "removeField": {
      if (!entity || !change.fieldId) return refuse("the field no longer exists");
      const out = removeField(doc, entity.id, change.fieldId);
      return out.ok ? { doc: out.doc, applied: true, note: "field removed from the model; existing values stay in the records" } : refuse(out.issues[0]?.message ?? "the field could not be removed");
    }
    case "retypeField": {
      if (!entity || !change.fieldId || !change.to) return refuse("the field no longer exists");
      const patch = change.to === "enum" ? { fieldType: "enum" as const, enumValues: change.fieldProposal?.enumValues ?? [] } : { fieldType: change.to as Field["fieldType"] };
      const out = updateField(doc, entity.id, change.fieldId, patch);
      return out.ok ? { doc: out.doc, applied: true, note: "field type changed" } : refuse(out.issues[0]?.message ?? "the type could not be changed");
    }
    case "enumValues": {
      const field = entity?.fields.find((f) => f.id === change.fieldId);
      if (!entity || !field || !change.fieldId) return refuse("the field no longer exists");
      const values = [...(field.enumValues ?? []).filter((v) => !(change.removedValues ?? []).includes(v)), ...(change.addedValues ?? [])];
      const out = updateField(doc, entity.id, change.fieldId, { enumValues: values });
      return out.ok ? { doc: out.doc, applied: true, note: "values updated" } : refuse(out.issues[0]?.message ?? "the values could not be changed");
    }
    case "entityOrphaned":
      return refuse("information only");
  }
}

/** Moves the source references of the fields and entities that are still in the revision to the new revision. */
export function applySchemaRebase(doc: WeaveSpecDocument, rebase: readonly SchemaRebase[], ctx: { oldRevisionId: string; newRevisionId: string }): WeaveSpecDocument {
  const move = (refs: Field["sourceReferences"], location: string): Field["sourceReferences"] => [...refs.filter((s) => s.documentRevisionId !== ctx.oldRevisionId), { documentRevisionId: ctx.newRevisionId, location }];
  return {
    ...doc,
    entities: doc.entities.map((e) => {
      const own = rebase.find((r) => r.entityId === e.id && r.fieldId === undefined);
      const fields = e.fields.map((f) => {
        const r = rebase.find((x) => x.entityId === e.id && x.fieldId === f.id);
        return r && f.sourceReferences.some((s) => s.documentRevisionId === ctx.oldRevisionId) ? { ...f, sourceReferences: move(f.sourceReferences, r.location) } : f;
      });
      return { ...e, fields, sourceReferences: own && e.sourceReferences.some((s) => s.documentRevisionId === ctx.oldRevisionId) ? move(e.sourceReferences, own.location) : e.sourceReferences };
    }),
  };
}
