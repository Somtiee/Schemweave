import { locate } from "./source";
import type { DocumentRevision, Entity, ImportedDocument, WeaveSpecDocument } from "../weavespec/schema";
import type { FusionColumn, FusionDocument, FusionIssue, FusionTable } from "./types";

/**
 * Maps normalized tables into the WeaveSpec model. A table becomes an Entity only when the user confirms a
 * column mapping and a primary key. Source references carry the provenance location string.
 */

export interface ColumnChoice {
  column: number;
  fieldName: string;
  primaryKey: boolean;
}

const FIELD_TYPE: Record<FusionColumn["type"], Entity["fields"][number]["fieldType"]> = {
  string: "string",
  integer: "integer",
  decimal: "decimal",
  currency: "currency",
  date: "date",
  boolean: "boolean",
};

export function columnLocation(table: FusionTable, column: number): string {
  const source = table.source;
  if (source.kind === "sheet") {
    const letters = columnLetters(column);
    const first = table.sourceRows[0] ?? 1;
    const last = table.sourceRows[table.sourceRows.length - 1] ?? first;
    return `sheet:${source.sheet}!${letters}${first}:${letters}${last}`;
  }
  if (source.kind === "csv") {
    const first = table.sourceRows[0] ?? 1;
    const last = table.sourceRows[table.sourceRows.length - 1] ?? first;
    return `csv:R${first}C${column + 1}:R${last}C${column + 1}`;
  }
  return `${locate(source)} column ${column + 1}`;
}

export function columnLetters(index: number): string {
  let s = "";
  let x = index + 1;
  while (x > 0) {
    const r = (x - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}

export type MappingResult =
  | { ok: true; entity: Entity; issues: FusionIssue[] }
  | { ok: false; issues: FusionIssue[] };

export function tableToEntity(
  table: FusionTable,
  options: { entityId: string; entityName: string; documentRevisionId: string; newId: () => string; choices: ColumnChoice[] },
): MappingResult {
  const issues: FusionIssue[] = [];
  const choices = options.choices.filter((c) => c.column >= 0 && c.column < table.columns.length);
  if (choices.length === 0) {
    return { ok: false, issues: [{ code: "MISSING_PRIMARY_KEY", severity: "error", path: "entity", message: "choose at least one column" }] };
  }
  const keys = choices.filter((c) => c.primaryKey);
  if (keys.length === 0) {
    return { ok: false, issues: [{ code: "MISSING_PRIMARY_KEY", severity: "error", path: "entity", message: "choose a primary key column" }] };
  }

  const fields: Entity["fields"] = choices.map((c) => {
    const column = table.columns[c.column]!;
    const field: Entity["fields"][number] = {
      id: options.newId(),
      name: (c.fieldName.trim() || column.name).slice(0, 64) || `Column ${columnLetters(c.column)}`,
      fieldType: FIELD_TYPE[column.type],
      isPrimaryKey: c.primaryKey,
      sourceReferences: [{ documentRevisionId: options.documentRevisionId, location: columnLocation(table, c.column) }],
    };
    return field;
  });

  for (const c of keys) {
    const values = table.rows.map((row) => row[c.column]?.raw ?? null);
    const missing = values.filter((v) => v === null).length;
    if (missing > 0) issues.push({ code: "MISSING_VALUE", severity: "info", path: `column ${c.fieldName}`, message: `${missing} key value(s) are empty`, count: missing });
    const seen = new Set<string>();
    let dup = 0;
    for (const v of values) {
      if (v === null) continue;
      if (seen.has(v)) dup++;
      else seen.add(v);
    }
    if (dup > 0) issues.push({ code: "DUPLICATE_KEY", severity: "warning", path: `column ${c.fieldName}`, message: `${dup} primary key value(s) repeat`, count: dup });
  }

  const entity: Entity = {
    id: options.entityId,
    name: options.entityName.slice(0, 64) || "Table",
    fields,
    sourceReferences: [{ documentRevisionId: options.documentRevisionId, location: locate(table.source) }],
  };
  return { ok: true, entity, issues };
}

export interface ImportRecords {
  importedDocument: ImportedDocument | null;
  revision: DocumentRevision;
}

/** Imported-document and revision rows for WeaveSpec. A revision of a known document reuses its id. */
export function importRecords(
  doc: FusionDocument,
  ids: { importedDocumentId: string; revisionId: string; newDocument: boolean },
  importedAt: string,
): ImportRecords {
  const revision: DocumentRevision = {
    id: ids.revisionId,
    importedDocumentId: ids.importedDocumentId,
    contentHash: doc.contentHash,
    importedAt,
  };
  if (!ids.newDocument) return { importedDocument: null, revision };
  return {
    importedDocument: {
      id: ids.importedDocumentId,
      fileName: doc.fileName.slice(0, 256),
      fileType: doc.fileType,
      byteSize: doc.byteSize,
      contentHash: doc.contentHash,
    },
    revision,
  };
}

/** Adds an import to a WeaveSpec draft. The caller validates the result before saving it. */
export function addImportToDraft(draft: WeaveSpecDocument, records: ImportRecords, entities: Entity[]): WeaveSpecDocument {
  return {
    ...draft,
    importedDocuments: records.importedDocument ? [...draft.importedDocuments, records.importedDocument] : draft.importedDocuments,
    documentRevisions: [...draft.documentRevisions, records.revision],
    entities: [...draft.entities, ...entities],
  };
}
