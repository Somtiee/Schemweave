import { CODES } from "../registry/codes";
import type { Entity, Field, SourceReference, WeaveSpecDocument } from "../weavespec/schema";
import { nameProblem, type EditIssue } from "./edit";
import type { EntityProposal, FieldProposal, RelationshipProposal } from "./infer";
import { stableId } from "./ids";

/**
 * Applying an accepted proposal to a WeaveSpec. Nothing here runs unless a person chose Accept (Requirement 15.6).
 * Identifiers derive from the proposal keys, so the same proposal always yields the same element ids.
 */

export const entityIdFor = (entityKey: string): string => stableId("ent", entityKey);
export const fieldIdFor = (entityKey: string, fieldKey: string): string => stableId("fld", entityKey, fieldKey);
/** The id an accepted relationship proposal gets, so the designer can tell which proposals are already in the draft. */
export const relationshipIdFor = (fromEntityKey: string, toEntityKey: string, referencingFieldKey: string): string =>
  stableId("rel", entityIdFor(fromEntityKey), entityIdFor(toEntityKey), referencingFieldKey);

export interface AcceptEntityOptions {
  /** Replaces the proposed name. */
  name?: string;
  /** Field keys to leave out. */
  excludedFieldKeys?: string[];
  /** Field keys that should be the primary key. Required when no key was proposed. */
  primaryKeyFieldKeys?: string[];
  /** Per-field type overrides (retype to any Field_Type). */
  typeOverrides?: Record<string, Field["fieldType"]>;
  /** Also apply suggested defaults and minimum values. Off by default: suggestions are never applied silently. */
  applySuggestions?: boolean;
}

export type AcceptResult = { ok: true; doc: WeaveSpecDocument; entityId: string } | { ok: false; issues: EditIssue[] };

const ref = (revisionId: string, location: string): SourceReference => ({ documentRevisionId: revisionId, location });

function toField(entityKey: string, revisionId: string, p: FieldProposal, options: AcceptEntityOptions, isKey: boolean): Field {
  const type = options.typeOverrides?.[p.key] ?? p.fieldType;
  const field: Field = {
    id: fieldIdFor(entityKey, p.key),
    name: p.name,
    fieldType: type,
    isPrimaryKey: isKey,
    sourceReferences: [ref(revisionId, p.sourceLocation)],
  };
  if (type === "enum" && p.enumValues) field.enumValues = p.enumValues.slice(0, 50);
  if (type === "enum" && !field.enumValues) field.fieldType = "string";
  if (p.format && type === "string") field.format = p.format;
  if (isKey || p.required) field.required = true;
  if (isKey || p.unique) field.unique = true;
  if (options.applySuggestions) {
    if (p.suggestedDefault !== undefined && !isKey) field.defaultValue = p.suggestedDefault;
    if (p.suggestedMin !== undefined) field.validation = { min: p.suggestedMin };
  }
  return field;
}

export function acceptEntityProposal(doc: WeaveSpecDocument, proposal: EntityProposal, options: AcceptEntityOptions = {}): AcceptResult {
  const id = entityIdFor(proposal.key);
  if (doc.entities.some((e) => e.id === id)) return { ok: false, issues: [{ code: CODES.DUPLICATE_ID, message: "This proposal was already accepted." }] };
  const name = (options.name ?? proposal.name).trim();
  const problem = nameProblem(name, doc.entities.map((e) => e.name));
  if (problem) return { ok: false, issues: [problem] };

  const excluded = new Set(options.excludedFieldKeys ?? []);
  const keys = new Set(options.primaryKeyFieldKeys ?? (proposal.primaryKeyFieldKey ? [proposal.primaryKeyFieldKey] : []));
  const kept = proposal.fields.filter((f) => !excluded.has(f.key));
  if (kept.length === 0) return { ok: false, issues: [{ code: CODES.SCHEMA_VIOLATION, message: "An entity needs at least one field." }] };
  if (![...keys].some((k) => kept.some((f) => f.key === k))) {
    return { ok: false, issues: [{ code: CODES.MISSING_PRIMARY_KEY, message: "Designate at least one field as the primary key before accepting." }] };
  }
  const entity: Entity = {
    id,
    name,
    fields: kept.map((f) => toField(proposal.key, proposal.revisionId, f, options, keys.has(f.key))),
    sourceReferences: [ref(proposal.revisionId, proposal.sourceLocation)],
  };
  return { ok: true, doc: { ...doc, entities: [...doc.entities, entity] }, entityId: id };
}

export interface AcceptRelationshipOptions {
  /** Required for a proposal marked ambiguous: the person confirms they read the reasons. */
  confirmAmbiguous?: boolean;
}

/**
 * Accepts a relationship: adds it, and turns the referencing field into a foreign key that names the key field.
 * Both entities must already be in the draft.
 */
export function acceptRelationshipProposal(
  doc: WeaveSpecDocument,
  proposal: RelationshipProposal,
  entities: { from: EntityProposal; to: EntityProposal },
  options: AcceptRelationshipOptions = {},
): AcceptResult {
  if (proposal.ambiguous && options.confirmAmbiguous !== true) {
    return { ok: false, issues: [{ code: CODES.AMBIGUOUS_RELATIONSHIP, message: `This relationship is ambiguous and needs explicit confirmation: ${proposal.ambiguityReasons.join("; ")}.` }] };
  }
  const fromId = entityIdFor(entities.from.key);
  const toId = entityIdFor(entities.to.key);
  const relId = stableId("rel", fromId, toId, proposal.referencingFieldKey);
  if (doc.relationships.some((r) => r.id === relId)) return { ok: false, issues: [{ code: CODES.DUPLICATE_ID, message: "This relationship was already accepted." }] };
  const from = doc.entities.find((e) => e.id === fromId);
  const to = doc.entities.find((e) => e.id === toId);
  if (!from || !to) return { ok: false, issues: [{ code: CODES.DANGLING_REFERENCE, message: `Accept the entities ${entities.from.name} and ${entities.to.name} first.` }] };
  const keyFieldId = fieldIdFor(entities.from.key, proposal.keyFieldKey);
  const refFieldId = fieldIdFor(entities.to.key, proposal.referencingFieldKey);
  if (!from.fields.some((f) => f.id === keyFieldId) || !to.fields.some((f) => f.id === refFieldId)) {
    return { ok: false, issues: [{ code: CODES.DANGLING_REFERENCE, message: "A field of this relationship was left out of its entity." }] };
  }
  const next = structuredClone(doc);
  const refField = (next.entities.find((e) => e.id === toId) as Entity).fields.find((f) => f.id === refFieldId) as Field;
  refField.fieldType = "reference";
  delete refField.enumValues;
  refField.foreignKey = { entityId: fromId, fieldId: keyFieldId };
  next.relationships.push({
    id: relId,
    fromEntityId: fromId,
    toEntityId: toId,
    cardinality: proposal.cardinality,
    sourceReferences: [ref(entities.to.revisionId, to.fields.find((f) => f.id === refFieldId)?.sourceReferences[0]?.location ?? entities.to.sourceLocation), ref(entities.from.revisionId, from.fields.find((f) => f.id === keyFieldId)?.sourceReferences[0]?.location ?? entities.from.sourceLocation)],
  });
  return { ok: true, doc: next, entityId: fromId };
}
