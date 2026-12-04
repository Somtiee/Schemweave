import type { ValidationIssue } from "../weavespec/validate";

export type SupportedFileType = "xlsx" | "pdf" | "docx" | "csv" | "json" | "txt" | "md";

/** One extracted unit of content with its Source_Reference location string. */
export interface ExtractedItem {
  kind: "table" | "text" | "field";
  location: string;
  text: string;
}

export interface ImportResult {
  fileType: SupportedFileType;
  items: ExtractedItem[];
  issues: ValidationIssue[];
}

/**
 * WeaveFusion importer contract. `parse` is deterministic and never throws:
 * failures are reported as `error` issues. Concrete importers arrive in a later phase.
 */
export interface Importer {
  fileType: SupportedFileType;
  parse(bytes: Uint8Array, fileName: string): ImportResult | Promise<ImportResult>;
}
