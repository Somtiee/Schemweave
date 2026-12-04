import { columnLocation } from "../fusion/weavespec";
import { locate } from "../fusion/source";
import type { FusionDocument, FusionTable } from "../fusion/types";
import type { FieldFormat, WeaveSpecDocument } from "../weavespec/schema";
import { camel, normalizeName, singular, stableId, titleCase, words } from "./ids";
import { inferType, isNumericType, numericKey, type InferredType } from "./typeInference";

/**
 * WeaveSchema inference. Turns extracted tables into candidate entities, fields and relationships. It is pure and
 * deterministic: the same documents give the same proposals in the same order with the same identifiers, and it
 * never changes a Draft_Configuration. Thresholds follow Requirement 15 and are recommendations only: a person can
 * define any relationship or type by hand (Requirement 15.10).
 */

/** Requirement 15.3: share of distinct values that must match, and the smallest sample that counts. */
export const OVERLAP_THRESHOLD = 0.9;
export const MIN_DISTINCT_FOR_RELATIONSHIP = 5;
/** Smallest row count for which `unique` and `required` are proposed for a non-key column. */
export const MIN_ROWS_FOR_CONSTRAINTS = 5;

export interface SchemaSource {
  revisionId: string;
  fileName: string;
  document: FusionDocument;
}

export interface FieldProposal {
  key: string;
  name: string;
  columnIndex: number;
  fieldType: InferredType;
  enumValues?: string[];
  format?: FieldFormat;
  isPrimaryKey: boolean;
  required: boolean;
  unique: boolean;
  suggestedDefault?: string;
  suggestedMin?: string;
  rowCount: number;
  missingCount: number;
  distinctCount: number;
  sampleValues: string[];
  evidence: string[];
  sourceLocation: string;
}

export interface EntityProposal {
  key: string;
  name: string;
  revisionId: string;
  fileName: string;
  tableId: string;
  tableTitle: string;
  /** `data` for spreadsheet, CSV and JSON tables; `document` for tables found inside prose documents. */
  origin: "data" | "document";
  sourceLocation: string;
  rowCount: number;
  fields: FieldProposal[];
  primaryKeyFieldKey: string | null;
  issues: Array<{ code: string; severity: "error" | "warning" | "info"; message: string }>;
  status: "candidate";
}

export interface RelationshipEvidence {
  referencingEntity: string;
  referencingField: string;
  keyEntity: string;
  keyField: string;
  overlapPercent: number;
  matchingDistinct: number;
  distinctReferencing: number;
  orphanCount: number;
  samples: string[];
  nameLink: boolean;
}

export interface RelationshipProposal {
  key: string;
  /** The entity that owns the primary key. */
  fromEntityKey: string;
  /** The entity that holds the referencing field. */
  toEntityKey: string;
  referencingFieldKey: string;
  keyFieldKey: string;
  cardinality: "one-to-many";
  evidence: RelationshipEvidence;
  ambiguous: boolean;
  ambiguityReasons: string[];
  status: "candidate";
}

export interface SchemaProposals {
  entities: EntityProposal[];
  relationships: RelationshipProposal[];
}

const cellText = (raw: string | null): string => (raw ?? "").trim();

function entityBaseName(table: FusionTable, fileName: string): string {
  const section = /^Table in section "(.*)"$/.exec(table.title);
  let source = table.title;
  if (section) source = section[1] || fileName;
  source = source.replace(/\.[A-Za-z0-9]{1,8}$/, "").replace(/\s*\(hidden\)$/, "");
  const w = words(source);
  if (w.length === 0) return "Table";
  const last = singular(w[w.length - 1] as string);
  return [...w.slice(0, -1), last].map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join("").slice(0, 64);
}

const isDataOrigin = (table: FusionTable) => table.source.kind === "sheet" || table.source.kind === "csv" || table.source.kind === "json";

function pickDefault(type: InferredType, values: string[], distinct: Map<string, number>, isKey: boolean): string | undefined {
  if (isKey || values.length < MIN_ROWS_FOR_CONSTRAINTS) return undefined;
  if (type !== "boolean" && type !== "enum" && type !== "string") return undefined;
  if (distinct.size < 2 || distinct.size > 10) return undefined;
  let top = "";
  let topCount = 0;
  for (const [v, c] of [...distinct.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) {
    top = v;
    topCount = c;
    break;
  }
  return topCount / values.length >= 0.8 ? top : undefined;
}

const NON_NEGATIVE_NAME = /\b(quantity|qty|price|amount|cost|count|total|stock|limit|balance|days|units)\b/i;

function proposeFields(table: FusionTable, entityKey: string): FieldProposal[] {
  const fields: FieldProposal[] = [];
  const used = new Set<string>();
  table.columns.forEach((column, index) => {
    const raws = table.rows.map((row) => (row[index]?.raw ?? null));
    const nonEmpty = raws.map(cellText).filter((v) => v !== "");
    const inferred = inferType(raws, column.name);
    const counts = new Map<string, number>();
    for (const v of nonEmpty) counts.set(v, (counts.get(v) ?? 0) + 1);
    let name = (column.name.trim() || `Column ${index + 1}`).slice(0, 64);
    let n = 2;
    while (used.has(name.toLowerCase())) name = `${column.name.slice(0, 58)} ${n++}`;
    used.add(name.toLowerCase());
    const rowCount = raws.length;
    const missing = rowCount - nonEmpty.length;
    const evidence = [inferred.evidence];
    const allDistinct = nonEmpty.length === rowCount && counts.size === rowCount && rowCount > 0;
    // Money, dates and measurements can all differ by chance, so only text and whole numbers are proposed as unique.
    const uniqueCandidate = inferred.fieldType === "string" || inferred.fieldType === "integer";
    const field: FieldProposal = {
      key: stableId("fp", entityKey, index, name),
      name,
      columnIndex: index,
      fieldType: inferred.fieldType,
      isPrimaryKey: false,
      required: rowCount > 0 && missing === 0 && rowCount >= MIN_ROWS_FOR_CONSTRAINTS,
      unique: allDistinct && rowCount >= MIN_ROWS_FOR_CONSTRAINTS && uniqueCandidate,
      rowCount,
      missingCount: missing,
      distinctCount: counts.size,
      sampleValues: [...new Set(nonEmpty)].slice(0, 5),
      evidence,
      sourceLocation: columnLocation(table, index),
    };
    if (inferred.enumValues) field.enumValues = inferred.enumValues;
    if (inferred.format) field.format = inferred.format;
    const def = pickDefault(inferred.fieldType, nonEmpty, counts, allDistinct);
    if (def !== undefined) {
      field.suggestedDefault = def;
      evidence.push(`"${def}" is ${Math.round(((counts.get(def) ?? 0) / nonEmpty.length) * 100)}% of the values, so it is suggested as the default`);
    }
    if (isNumericType(inferred.fieldType) && NON_NEGATIVE_NAME.test(name) && nonEmpty.every((v) => !numericKey(v).startsWith("-"))) {
      field.suggestedMin = "0";
      evidence.push("no value is negative and the name suggests a quantity or amount, so a minimum of 0 is suggested");
    }
    if (missing === 0 && rowCount > 0 && rowCount < MIN_ROWS_FOR_CONSTRAINTS) evidence.push(`only ${rowCount} rows, so required and unique are not proposed`);
    fields.push(field);
  });
  return fields;
}

/** Requirement 15.2: the first column with at least one row whose values are all non-empty and pairwise distinct. */
function pickPrimaryKey(fields: FieldProposal[]): FieldProposal | null {
  for (const f of fields) {
    if (f.rowCount >= 1 && f.missingCount === 0 && f.distinctCount === f.rowCount) return f;
  }
  return null;
}

function uniqueEntityName(base: string, taken: Set<string>): string {
  let name = base;
  let n = 2;
  while (taken.has(name.toLowerCase())) name = `${base.slice(0, 60)}${n++}`;
  taken.add(name.toLowerCase());
  return name;
}

export function proposeEntities(sources: SchemaSource[], existing?: WeaveSpecDocument): EntityProposal[] {
  const taken = new Set((existing?.entities ?? []).map((e) => e.name.toLowerCase()));
  const out: EntityProposal[] = [];
  const ordered = [...sources].sort((a, b) => a.fileName.localeCompare(b.fileName) || a.revisionId.localeCompare(b.revisionId));
  for (const source of ordered) {
    for (const block of source.document.blocks) {
      if (block.kind !== "table") continue;
      const table = block.table;
      if (table.columns.length < 2 || table.rows.length === 0) continue;
      const key = stableId("ep", source.revisionId, table.id);
      const fields = proposeFields(table, key);
      const pk = pickPrimaryKey(fields);
      const issues: EntityProposal["issues"] = [];
      if (pk) {
        pk.isPrimaryKey = true;
        pk.required = true;
        pk.unique = true;
        pk.evidence.push(`first column whose ${pk.rowCount} values are all present and distinct, so it is proposed as the primary key`);
      } else {
        issues.push({ code: "MISSING_PRIMARY_KEY", severity: "error", message: "no column has only present, distinct values; designate a primary key before accepting" });
      }
      if (table.truncated) issues.push({ code: "IMPORT_LIMIT_EXCEEDED", severity: "warning", message: "the table was cut at an import limit, so inference saw only part of it" });
      out.push({
        key,
        name: uniqueEntityName(entityBaseName(table, source.fileName), taken),
        revisionId: source.revisionId,
        fileName: source.fileName,
        tableId: table.id,
        tableTitle: table.title,
        origin: isDataOrigin(table) ? "data" : "document",
        sourceLocation: locate(table.source),
        rowCount: table.rows.length,
        fields,
        primaryKeyFieldKey: pk?.key ?? null,
        issues,
        status: "candidate",
      });
    }
  }
  return out;
}

function keyOf(raw: string | null, type: InferredType): string {
  const t = cellText(raw);
  return isNumericType(type) ? numericKey(t) : t;
}

function sameKind(a: InferredType, b: InferredType): boolean {
  if (isNumericType(a) && isNumericType(b)) return true;
  return a === b || ((a === "string" || a === "enum") && (b === "string" || b === "enum"));
}

/** A name link is evidence, not a requirement: a field name that contains the entity name, or equals the key name. */
function hasNameLink(fieldName: string, entityName: string, keyName: string): boolean {
  const f = words(fieldName).map(singular);
  const e = words(entityName).map(singular);
  if (e.length > 0 && e.every((w) => f.includes(w))) return true;
  return normalizeName(fieldName) === normalizeName(keyName) && normalizeName(fieldName) !== "id";
}

export interface RelationshipOptions {
  /** Let a table found inside prose, and not a data table, hold the referencing column. Off by default; the demo factory turns it on. */
  referencingDocumentTables?: boolean;
}

export function proposeRelationships(entities: EntityProposal[], sources: SchemaSource[], options: RelationshipOptions = {}): RelationshipProposal[] {
  const tableOf = new Map<string, FusionTable>();
  for (const s of sources) for (const b of s.document.blocks) if (b.kind === "table") tableOf.set(stableId("ep", s.revisionId, b.table.id), b.table);

  interface Candidate {
    from: EntityProposal;
    to: EntityProposal;
    referencing: FieldProposal;
    key: FieldProposal;
    evidence: RelationshipEvidence;
    sameType: boolean;
  }
  const candidates: Candidate[] = [];

  const keyed = entities.filter((e) => e.primaryKeyFieldKey !== null && e.origin === "data");
  for (const from of keyed) {
    const keyField = from.fields.find((f) => f.key === from.primaryKeyFieldKey) as FieldProposal;
    const keyTable = tableOf.get(from.key);
    if (!keyTable) continue;
    const keySet = new Set(keyTable.rows.map((r) => keyOf(r[keyField.columnIndex]?.raw ?? null, keyField.fieldType)).filter((k) => k !== ""));
    for (const to of entities) {
      if (to.key === from.key || (to.origin !== "data" && options.referencingDocumentTables !== true)) continue;
      const table = tableOf.get(to.key);
      if (!table) continue;
      for (const f of to.fields) {
        // Requirement 15.3 asks for the same Field_Type. A column of the same value family but another type (a foreign
        // key with few distinct values is typed as an enumeration, for example) is still compared, but only as an
        // ambiguous proposal that needs an explicit decision.
        if (f.isPrimaryKey || !sameKind(f.fieldType, keyField.fieldType)) continue;
        const sameType = f.fieldType === keyField.fieldType;
        const values = table.rows.map((r) => keyOf(r[f.columnIndex]?.raw ?? null, f.fieldType)).filter((v) => v !== "");
        const distinct = [...new Set(values)];
        if (distinct.length < MIN_DISTINCT_FOR_RELATIONSHIP) continue;
        const matching = distinct.filter((v) => keySet.has(v));
        const overlap = matching.length / distinct.length;
        if (overlap < OVERLAP_THRESHOLD) continue;
        candidates.push({
          from,
          to,
          referencing: f,
          key: keyField,
          evidence: {
            referencingEntity: to.name,
            referencingField: f.name,
            keyEntity: from.name,
            keyField: keyField.name,
            overlapPercent: Math.round(overlap * 1000) / 10,
            matchingDistinct: matching.length,
            distinctReferencing: distinct.length,
            orphanCount: distinct.length - matching.length,
            samples: matching.slice(0, 5),
            nameLink: hasNameLink(f.name, from.name, keyField.name),
          },
          sameType,
        });
      }
    }
  }

  const byReferencing = new Map<string, Candidate[]>();
  for (const c of candidates) byReferencing.set(c.referencing.key, [...(byReferencing.get(c.referencing.key) ?? []), c]);

  return candidates
    .map((c): RelationshipProposal => {
      const reasons: string[] = [];
      if (!c.sameType) reasons.push(`the field types differ (${c.referencing.fieldType} and ${c.key.fieldType}), so the values are compared as one kind of value`);
      const rivals = (byReferencing.get(c.referencing.key) ?? []).filter((o) => o.from.key !== c.from.key);
      if (rivals.length > 0) reasons.push(`the same values also match the key of ${rivals.map((r) => r.from.name).sort().join(", ")}`);
      if (!c.evidence.nameLink && isNumericType(c.referencing.fieldType) && c.evidence.distinctReferencing <= 20) {
        reasons.push("small whole numbers overlap by chance easily and the field name does not mention the entity");
      }
      return {
        key: stableId("rp", c.from.key, c.to.key, c.referencing.key),
        fromEntityKey: c.from.key,
        toEntityKey: c.to.key,
        referencingFieldKey: c.referencing.key,
        keyFieldKey: c.key.key,
        cardinality: "one-to-many",
        evidence: c.evidence,
        ambiguous: reasons.length > 0,
        ambiguityReasons: reasons,
        status: "candidate",
      };
    })
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

export function inferSchema(sources: SchemaSource[], existing?: WeaveSpecDocument, options: RelationshipOptions = {}): SchemaProposals {
  const entities = proposeEntities(sources, existing);
  return { entities, relationships: proposeRelationships(entities, sources, options) };
}

/** The field name a generated reference would use, for display only. */
export const referenceName = (entityName: string): string => `${camel(entityName)}Id`;
export { titleCase };
