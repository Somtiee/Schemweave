import { locate } from "./source";
import { FUSION_SCHEMA, type FusionBlock, type FusionDocument, type FusionTable, type SourceRef } from "./types";

/**
 * The downloadable extraction summary. It describes structure and counts: file identity, limits hit, issues,
 * table headers with their column types, and the locations of statements. It deliberately contains no cell
 * values and no paragraph text, so exporting it does not export document content.
 */

export interface ExtractionSummary {
  schema: string;
  kind: "schemweave.extraction-summary";
  fileName: string;
  fileType: string;
  byteSize: number;
  contentHash: string;
  structureFingerprint: string;
  truncated: boolean;
  stats: FusionDocument["stats"];
  issues: Array<{ code: string; severity: string; message: string; count?: number }>;
  tables: Array<{
    id: string;
    title: string;
    location: string;
    rowCount: number;
    skippedEmptyRows: number;
    duplicateRows: number;
    columns: Array<{ name: string; type: string; currency?: string; missing: number; mixed: number; ambiguous: number }>;
  }>;
  statements: Array<{ location: string; reasons: string[] }>;
  fields: Array<{ location: string; kind: string; filled: boolean }>;
}

/**
 * A location with no document text in it. The full WeaveSpec location (locate) quotes a PDF excerpt and
 * names a DOCX section, and both are document content, so the summary uses the page or paragraph number only.
 * Sheet, row, JSON path and line references are structural and are kept as they are.
 */
function structuralLocation(ref: SourceRef): string {
  switch (ref.kind) {
    case "pdf":
      return `pdf:p${ref.page}`;
    case "docx":
      return `docx:paragraph ${ref.paragraph}`;
    case "doc":
      return `doc:paragraph ${ref.paragraph}`;
    default:
      return locate(ref);
  }
}

/** Sheet and file names identify the source. DOCX and PDF table titles can quote headings, so they are replaced. */
function structuralTitle(table: FusionTable): string {
  return table.source.kind === "sheet" || table.source.kind === "csv" ? table.title : `table ${table.id}`;
}

export function extractionSummary(doc: FusionDocument): ExtractionSummary {
  const tables: ExtractionSummary["tables"] = [];
  const statements: ExtractionSummary["statements"] = [];
  const fields: ExtractionSummary["fields"] = [];
  for (const b of doc.blocks as FusionBlock[]) {
    if (b.kind === "table") {
      tables.push({
        id: b.table.id,
        title: structuralTitle(b.table),
        location: structuralLocation(b.table.source),
        rowCount: b.table.rows.length,
        skippedEmptyRows: b.table.skippedEmptyRows,
        duplicateRows: b.table.duplicateRows.length,
        columns: b.table.columns.map((c) => ({
          name: c.name,
          type: c.type,
          ...(c.currency ? { currency: c.currency } : {}),
          missing: c.missing,
          mixed: c.mixed,
          ambiguous: c.ambiguous,
        })),
      });
    } else if (b.kind === "statement") {
      statements.push({ location: structuralLocation(b.source), reasons: b.reasons });
    } else if (b.kind === "field") {
      fields.push({ location: structuralLocation(b.source), kind: b.fieldKind, filled: b.value !== null });
    }
  }
  return {
    schema: FUSION_SCHEMA,
    kind: "schemweave.extraction-summary",
    fileName: doc.fileName,
    fileType: doc.fileType,
    byteSize: doc.byteSize,
    contentHash: doc.contentHash,
    structureFingerprint: doc.structureFingerprint,
    truncated: doc.truncated,
    stats: doc.stats,
    issues: doc.issues.map((i) => ({ code: i.code, severity: i.severity, message: i.message, ...(i.count !== undefined ? { count: i.count } : {}) })),
    tables,
    statements,
    fields,
  };
}
