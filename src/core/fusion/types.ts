/**
 * Normalized document model produced by every WeaveFusion importer. Plain JSON-serializable data:
 * it is stored in IndexedDB and downloaded as a summary, so it holds no functions, Dates or class instances.
 */

export const FUSION_SCHEMA = "schemweave.fusion/1" as const;

export const FUSION_FILE_TYPES = ["xlsx", "csv", "pdf", "docx", "json", "txt", "md", "xls", "doc"] as const;
export type FusionFileType = (typeof FUSION_FILE_TYPES)[number];

export type Severity = "error" | "warning" | "info";

/** An issue is about structure or limits. It never contains extracted document content. */
export interface FusionIssue {
  code: string;
  severity: Severity;
  path: string;
  message: string;
  count?: number;
}

/**
 * Where a piece of content came from. Each variant is serialized into a WeaveSpec SourceReference
 * location string by `locate()` in source.ts, so provenance survives normalization and serialization.
 */
export type SourceRef =
  | { kind: "sheet"; sheet: string; range: string }
  | { kind: "csv"; row: number; column: number }
  | {
      kind: "pdf";
      page: number;
      excerpt: string;
      /**
       * Phase 08A: set only for text recognized by OCR. `bbox` is the line's box as the OCR engine reported it, in
       * pixels of the rendered page image of `imageWidth` by `imageHeight`; `confidence` is the engine's own 0-100
       * figure. `corrected` is true when a person changed the recognized text before it was kept.
       */
      ocr?: { bbox: [number, number, number, number]; imageWidth: number; imageHeight: number; confidence: number; corrected?: boolean };
    }
  | { kind: "docx"; paragraph: number; section: string }
  /** Phase 08A: a paragraph of a Word 97-2003 document, numbered like a DOCX paragraph. */
  | { kind: "doc"; paragraph: number; section: string }
  | { kind: "json"; path: string }
  | { kind: "lines"; start: number; end: number };

export type ColumnType = "string" | "integer" | "decimal" | "currency" | "date" | "boolean";

export interface FusionColumn {
  name: string;
  type: ColumnType;
  /** ISO 4217-style code (or the symbol as written) for currency columns with one currency. */
  currency?: string;
  missing: number;
  /** Cells whose type differs from the column type. Only counted; their text is kept as raw. */
  mixed: number;
  ambiguous: number;
}

export interface FusionCell {
  /** The text as read from the file. Null when the cell was empty. */
  raw: string | null;
  /** The typed, normalized value. Null when missing, unparsable or formula-without-result. Never invented. */
  value: string | number | boolean | null;
  /** A1 notation for sheets, R1C1 for CSV, JSON path for JSON. */
  ref: string;
  formula?: boolean;
  cached?: boolean;
}

export interface FusionTable {
  id: string;
  title: string;
  source: SourceRef;
  headerRow: number | null;
  columns: FusionColumn[];
  rows: FusionCell[][];
  /** 1-based source row number of each data row, for provenance. */
  sourceRows: number[];
  skippedEmptyRows: number;
  duplicateRows: Array<[number, number]>;
  truncated: boolean;
}

export type FieldKind = "text" | "checkbox" | "choice" | "blank";

export type FusionBlock =
  | { kind: "heading"; id: string; level: number; text: string; source: SourceRef }
  | { kind: "paragraph"; id: string; text: string; source: SourceRef }
  | { kind: "procedure"; id: string; steps: Array<{ number: number; text: string }>; source: SourceRef }
  | { kind: "field"; id: string; label: string; value: string | null; fieldKind: FieldKind; source: SourceRef }
  | { kind: "statement"; id: string; text: string; reasons: string[]; source: SourceRef }
  | { kind: "table"; id: string; table: FusionTable; source: SourceRef };

export interface FusionStats {
  blocks: number;
  tables: number;
  rows: number;
  statements: number;
  fields: number;
  procedures: number;
  pages?: number;
  sheets?: number;
  lines?: number;
}

export interface FusionDocument {
  schema: typeof FUSION_SCHEMA;
  fileName: string;
  fileType: FusionFileType;
  byteSize: number;
  contentHash: string;
  /** Hash of the document's shape (block kinds, table headers). Two revisions with equal shape need no review of structure. */
  structureFingerprint: string;
  blocks: FusionBlock[];
  issues: FusionIssue[];
  stats: FusionStats;
  truncated: boolean;
  /**
   * Phase 08A: PDF pages that paint images and have no text layer, so they need recognition (OCR) to be read.
   * Absent for other formats and for documents stored before this field existed.
   */
  scannedPages?: number[];
  /** Phase 08A: pages whose text came from OCR, with the engine that recognized them. */
  ocr?: { engine: string; language: string; pages: Array<{ page: number; meanConfidence: number; words: number; corrected: number }> };
}

export type ImportOutcome = { ok: true; document: FusionDocument } | { ok: false; issues: FusionIssue[] };

export interface ProgressEvent {
  stage: "detect" | "archive" | "parse" | "normalize" | "done";
  fraction: number;
}

export interface EngineOptions {
  signal?: AbortSignal;
  onProgress?: (event: ProgressEvent) => void;
}
