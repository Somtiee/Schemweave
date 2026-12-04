import { analyseTable, type RawCell } from "./analyse";
import { classifyLines, type SourceLine } from "./lines";
import type { FieldKind, FusionBlock, FusionIssue, FusionTable } from "./types";

/**
 * Turns positioned text from PDF pages into blocks. Pure: the PDF library call happens in pdf.ts, so this
 * module is tested with plain data. It never invents text. A page with images and no text layer is reported
 * as scanned; OCR is deferred.
 */

export interface PdfItem {
  str: string;
  x: number;
  y: number;
  size: number;
  bold: boolean;
  width: number;
}

export interface PdfAnnotation {
  kind: FieldKind;
  name: string;
  value: string | null;
}

export interface PdfPageInput {
  page: number;
  items: PdfItem[];
  images: number;
  annotations: PdfAnnotation[];
}

interface Line {
  y: number;
  text: string;
  cells: string[];
  size: number;
  bold: boolean;
  items: PdfItem[];
}

const CELL_GAP = 18;

function groupLines(items: PdfItem[]): Line[] {
  const sorted = items.filter((i) => i.str.trim() !== "").sort((a, b) => b.y - a.y || a.x - b.x);
  const groups: PdfItem[][] = [];
  for (const item of sorted) {
    const group = groups[groups.length - 1];
    const tolerance = Math.max(2, item.size * 0.5);
    if (group && Math.abs((group[0]?.y ?? 0) - item.y) <= tolerance) group.push(item);
    else groups.push([item]);
  }
  return groups.map((group) => {
    const row = group.sort((a, b) => a.x - b.x);
    const cells: string[] = [];
    let current = "";
    let previous: PdfItem | null = null;
    for (const item of row) {
      if (previous && item.x - (previous.x + previous.width) > CELL_GAP) {
        cells.push(current.trim());
        current = "";
      } else if (previous && item.x - (previous.x + previous.width) > 1) {
        current += " ";
      }
      current += item.str;
      previous = item;
    }
    if (current.trim() !== "") cells.push(current.trim());
    const size = row.reduce((m, i) => Math.max(m, i.size), 0);
    return {
      y: row[0]?.y ?? 0,
      text: cells.join(" ").replace(/\s+/g, " ").trim(),
      cells: cells.map((c) => c.replace(/\s+/g, " ").trim()).filter((c) => c !== ""),
      size,
      bold: row.every((i) => i.bold),
      items: row,
    };
  }).filter((l) => l.text !== "");
}

function bodySize(items: PdfItem[]): number {
  const weight = new Map<number, number>();
  for (const i of items) {
    const key = Math.round(i.size * 2) / 2;
    weight.set(key, (weight.get(key) ?? 0) + i.str.length);
  }
  let best = 10;
  let bestWeight = -1;
  for (const [size, w] of weight) if (w > bestWeight) { best = size; bestWeight = w; }
  return best || 10;
}

export interface PdfBuild {
  blocks: FusionBlock[];
  tables: FusionTable[];
  issues: FusionIssue[];
  textItems: number;
  images: number;
  scannedPages: number[];
}

export function buildPdf(pages: PdfPageInput[], fileName: string, makeId: () => string, tableId: () => string): PdfBuild {
  const blocks: FusionBlock[] = [];
  const tables: FusionTable[] = [];
  const issues: FusionIssue[] = [];
  const allItems = pages.flatMap((p) => p.items);
  const textItems = allItems.filter((i) => i.str.trim() !== "").length;
  const images = pages.reduce((n, p) => n + p.images, 0);
  const body = bodySize(allItems);

  for (const page of pages) {
    const lines = groupLines(page.items);
    const pending: SourceLine[] = [];
    const flush = () => {
      if (pending.length > 0) blocks.push(...classifyLines(pending.splice(0, pending.length), makeId));
    };

    const isTableRow = (l: Line) => l.cells.length >= 2 && l.size < body * 1.15;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const excerpt = line.text.slice(0, 80);
      const source = { kind: "pdf" as const, page: page.page, excerpt };
      // A run of at least two rows with the same number of cells is a table.
      if (isTableRow(line)) {
        let j = i + 1;
        while (j < lines.length && isTableRow(lines[j]!) && lines[j]!.cells.length === line.cells.length) j++;
        if (j - i >= 2) {
          flush();
          const rows: Array<Array<RawCell | null>> = lines.slice(i, j).map((l) => l.cells.map((c) => ({ raw: c })));
          const built = analyseTable({ rows, title: `Table on page ${page.page}`, kind: "csv", idPrefix: tableId(), issuePath: `pdf page ${page.page}` });
          built.table.source = source;
          tables.push(built.table);
          blocks.push({ kind: "table", id: makeId(), table: built.table, source });
          issues.push(...built.issues);
          i = j - 1;
          continue;
        }
      }
      // Headings come from size and weight relative to the body text. A bold short line counts as a heading too.
      const single = line.cells.length <= 1;
      let heading: number | undefined;
      if (single && line.text.length <= 90) {
        if (line.size >= body * 1.5) heading = 1;
        else if (line.size >= body * 1.2) heading = 2;
        else if (line.bold && line.text.length <= 60 && line.size >= body * 0.95) heading = 3;
      }
      pending.push({ text: line.text, source, ...(heading !== undefined ? { heading } : {}) });
    }
    flush();

    for (const a of page.annotations) {
      blocks.push({
        kind: "field",
        id: makeId(),
        label: a.name,
        value: a.value,
        fieldKind: a.kind,
        source: { kind: "pdf", page: page.page, excerpt: a.name.slice(0, 80) },
      });
    }
  }

  // A page that paints an image and has no text of its own needs OCR. Mixed documents list only those pages.
  const scannedPages = pages.filter((p) => p.images > 0 && p.items.every((i) => i.str.trim() === "")).map((p) => p.page);
  if (textItems === 0) {
    if (images > 0) {
      issues.push({
        code: "SCANNED_PDF",
        severity: "warning",
        path: fileName,
        message: `${images} image(s) and no text layer: this looks like a scanned document. Nothing was extracted yet; open the document and run text recognition (OCR) to read it.`,
        count: images,
      });
    } else if (blocks.length === 0) {
      issues.push({ code: "EMPTY_DOCUMENT", severity: "warning", path: fileName, message: "the PDF has no text, images or form fields" });
    }
  } else if (scannedPages.length > 0) {
    issues.push({ code: "SCANNED_PDF", severity: "warning", path: fileName, message: `page${scannedPages.length === 1 ? "" : "s"} ${scannedPages.join(", ")} ${scannedPages.length === 1 ? "has" : "have"} no text layer and ${scannedPages.length === 1 ? "was" : "were"} not read; run text recognition (OCR) to read ${scannedPages.length === 1 ? "it" : "them"}`, count: scannedPages.length });
  }
  return { blocks, tables, issues, textItems, images, scannedPages };
}
