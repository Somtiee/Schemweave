import type { SourceRef } from "./types";

/**
 * Serializes provenance into the WeaveSpec SourceReference `location` string, and back into a readable label.
 * The structured SourceRef is also kept in the normalized document, so nothing depends on parsing this string.
 */

const clip = (text: string, n: number) => text.replace(/[\r\n\t]+/g, " ").slice(0, n);

export function locate(ref: SourceRef): string {
  switch (ref.kind) {
    case "sheet":
      return `sheet:${ref.sheet}!${ref.range}`;
    case "csv":
      return `csv:R${ref.row}C${ref.column}`;
    case "pdf":
      return `pdf:p${ref.page} "${clip(ref.excerpt, 80)}"`;
    case "docx":
      return `docx:paragraph ${ref.paragraph} in section "${clip(ref.section || "(none)", 80)}"`;
    case "doc":
      return `doc:paragraph ${ref.paragraph} in section "${clip(ref.section || "(none)", 80)}"`;
    case "json":
      return `json:${ref.path}`;
    case "lines":
      return `lines:${ref.start}-${ref.end}`;
  }
}

export function describe(ref: SourceRef): string {
  switch (ref.kind) {
    case "sheet":
      return `${ref.sheet} ${ref.range}`;
    case "csv":
      return `row ${ref.row}, column ${ref.column}`;
    case "pdf":
      return `page ${ref.page}`;
    case "docx":
    case "doc":
      return `paragraph ${ref.paragraph}${ref.section ? `, section "${clip(ref.section, 60)}"` : ""}`;
    case "json":
      return ref.path;
    case "lines":
      return ref.start === ref.end ? `line ${ref.start}` : `lines ${ref.start}-${ref.end}`;
  }
}
