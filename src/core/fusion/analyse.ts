import {
  MAX_CELLS_TOTAL,
  MAX_CELL_CHARS,
  MAX_COLUMNS_PER_TABLE,
  MAX_ROWS_PER_TABLE,
} from "./limits";
import { inferColumnType, normalizeValue, type NormalizedValue } from "./values";
import type { FusionCell, FusionColumn, FusionIssue, FusionTable, SourceRef } from "./types";

/**
 * Turns a grid of raw cells (from a spreadsheet or a CSV file) into a typed table with provenance.
 * Both formats share this code, so their behavior cannot drift apart.
 */

export interface RawCell {
  raw: string | number | boolean | null;
  /** The cell's formula text, when the file stored one. The formula is never evaluated. */
  formula?: string;
  /** True when the file stored a cached result for the formula. */
  hasCached?: boolean;
}

export interface AnalyseInput {
  /** Row i of this array is source row i + 1. A null entry is an empty cell. */
  rows: Array<Array<RawCell | null>>;
  title: string;
  kind: "sheet" | "csv";
  sheetName?: string;
  idPrefix: string;
  issuePath: string;
  /** Use the first content row as the header without the usual detection (for generated tables). */
  forceHeader?: boolean;
}

const LETTERS = (n: number): string => {
  let s = "";
  let x = n + 1;
  while (x > 0) {
    const r = (x - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
};

// Dynamic functions and external workbook references ([1]Sheet!A1). Same-workbook references (Items!C4) are normal.
const UNSUPPORTED_FORMULA = /\b(INDIRECT|WEBSERVICE|HYPERLINK|CALL|EXEC|REGISTER|DDE|OFFSET)\s*\(|\[\d*\]/i;

function cellText(cell: RawCell | null): string | null {
  if (!cell || cell.raw === null || cell.raw === undefined) return null;
  const text = typeof cell.raw === "string" ? cell.raw.trim() : String(cell.raw);
  return text === "" ? null : text;
}

function hasContent(cell: RawCell | null): boolean {
  return cellText(cell) !== null || (cell?.formula !== undefined);
}

function isTextual(cell: RawCell): boolean {
  if (typeof cell.raw !== "string") return false;
  const n = normalizeValue(cell.raw);
  return n.type === "string" || n.type === null;
}

function ref(style: "sheet" | "csv", row: number, col: number): string {
  return style === "sheet" ? `${LETTERS(col)}${row}` : `R${row}C${col + 1}`;
}

export function analyseTable(input: AnalyseInput): { table: FusionTable; issues: FusionIssue[]; cells: number } {
  const issues: FusionIssue[] = [];
  const style = input.kind === "sheet" ? "sheet" : "csv";
  const warn = (code: string, severity: FusionIssue["severity"], message: string, count?: number) =>
    issues.push({ code, severity, path: input.issuePath, message, ...(count !== undefined ? { count } : {}) });

  // Rows that hold at least one cell with content. Source row numbers are 1-based.
  const contentRows: number[] = [];
  let width = 0;
  input.rows.forEach((row, i) => {
    if (row.some((c) => hasContent(c))) {
      contentRows.push(i + 1);
      width = Math.max(width, row.length);
    }
  });

  let truncated = false;
  let usableRows = contentRows;
  if (usableRows.length > MAX_ROWS_PER_TABLE + 50) {
    usableRows = usableRows.slice(0, MAX_ROWS_PER_TABLE + 50);
    truncated = true;
  }
  if (width > MAX_COLUMNS_PER_TABLE) {
    width = MAX_COLUMNS_PER_TABLE;
    truncated = true;
  }
  if (usableRows.length * width > MAX_CELLS_TOTAL) {
    usableRows = usableRows.slice(0, Math.max(1, Math.floor(MAX_CELLS_TOTAL / Math.max(width, 1))));
    truncated = true;
  }

  // Header: the first of the first ten content rows that has at least two cells, mostly text, and a data row after it.
  let headerRow: number | null = null;
  if (input.forceHeader && usableRows.length > 0) headerRow = usableRows[0] ?? null;
  for (const rowNo of input.forceHeader ? [] : usableRows.slice(0, 10)) {
    const row = input.rows[rowNo - 1] ?? [];
    const filled = row.filter((c) => hasContent(c));
    const textual = filled.filter((c) => c !== null && isTextual(c));
    const hasDataAfter = usableRows.indexOf(rowNo) < usableRows.length - 1 || usableRows.length === 1;
    if (filled.length >= 2 && textual.length / filled.length >= 0.6 && hasDataAfter) {
      headerRow = rowNo;
      break;
    }
  }

  const headerIndex = headerRow === null ? -1 : usableRows.indexOf(headerRow);
  const dataRowNos = headerRow === null ? usableRows : usableRows.slice(headerIndex + 1);
  if (dataRowNos.length > MAX_ROWS_PER_TABLE) {
    dataRowNos.length = MAX_ROWS_PER_TABLE;
    truncated = true;
  }

  // Column names. Blank headers get a generic name; duplicates get a numbered suffix.
  const names: string[] = [];
  const seen = new Map<string, number>();
  const duplicates: string[] = [];
  for (let c = 0; c < width; c++) {
    const headerText = headerRow === null ? null : cellText(input.rows[headerRow - 1]?.[c] ?? null);
    let name = headerText ?? `Column ${LETTERS(c)}`;
    if (name.length > 128) name = name.slice(0, 128);
    const count = seen.get(name) ?? 0;
    seen.set(name, count + 1);
    if (count > 0) {
      duplicates.push(name);
      name = `${name} (${count + 1})`;
    }
    names.push(name);
  }
  if (duplicates.length > 0) {
    warn("DUPLICATE_HEADER", "warning", `${duplicates.length} header name(s) repeat: ${[...new Set(duplicates)].join(", ")}`, duplicates.length);
  }
  if (headerRow === null && usableRows.length > 0) warn("HEADER_NOT_DETECTED", "info", "no header row was recognised; generic column names are used");

  // Normalize every cell once.
  const columnNormals: NormalizedValue[][] = names.map(() => []);
  const cellRows: FusionCell[][] = [];
  const sourceRows: number[] = [];
  let missing = 0;
  let formulaUnsupported = 0;
  let formulaCached = 0;
  const ambiguousByColumn: number[] = names.map(() => 0);
  const normalsByRow: NormalizedValue[][] = [];

  for (const rowNo of dataRowNos) {
    const row = input.rows[rowNo - 1] ?? [];
    const normals: NormalizedValue[] = [];
    for (let c = 0; c < width; c++) {
      const cell = row[c] ?? null;
      const text = cellText(cell);
      const isFormula = cell?.formula !== undefined;
      if (text !== null && text.length > MAX_CELL_CHARS) {
        warn("IMPORT_LIMIT_EXCEEDED", "warning", `a cell exceeds ${MAX_CELL_CHARS} characters and was shortened`);
      }
      let normal: NormalizedValue;
      if (isFormula && !cell?.hasCached) {
        normal = { type: null, value: null };
        formulaUnsupported++;
      } else if (isFormula) {
        normal = normalizeValue(text === null ? null : text.slice(0, MAX_CELL_CHARS));
        formulaCached++;
        if (cell?.formula && UNSUPPORTED_FORMULA.test(cell.formula)) formulaUnsupported++;
      } else {
        normal = normalizeValue(text === null ? null : text.slice(0, MAX_CELL_CHARS));
      }
      if (normal.ambiguous) ambiguousByColumn[c] = (ambiguousByColumn[c] ?? 0) + 1;
      if (text === null && !isFormula) missing++;
      columnNormals[c]?.push(normal);
      normals.push(normal);
    }
    normalsByRow.push(normals);
    sourceRows.push(rowNo);
  }

  // Column types. A string column keeps the file's text for every cell, so nothing is reinterpreted.
  const columns: FusionColumn[] = names.map((name, c) => {
    const types = (columnNormals[c] ?? []).map((n) => n.type);
    const { type, mixed } = inferColumnType(types);
    const currencies = new Set((columnNormals[c] ?? []).filter((n) => n.type === "currency").map((n) => n.currency ?? ""));
    const col: FusionColumn = {
      name,
      type,
      missing: types.filter((t) => t === null).length,
      mixed,
      ambiguous: ambiguousByColumn[c] ?? 0,
    };
    if (type === "currency" && currencies.size === 1 && [...currencies][0]) col.currency = [...currencies][0];
    return col;
  });

  // Build cells: typed value for typed columns, raw text for text columns.
  dataRowNos.forEach((rowNo, r) => {
    const row = input.rows[rowNo - 1] ?? [];
    const out: FusionCell[] = [];
    for (let c = 0; c < width; c++) {
      const cell = row[c] ?? null;
      const text = cellText(cell);
      const normal = normalsByRow[r]?.[c] ?? { type: null, value: null };
      const column = columns[c];
      const isFormula = cell?.formula !== undefined;
      let value: FusionCell["value"];
      if (isFormula && !cell?.hasCached) value = null;
      else if (text === null) value = null;
      else if (column?.type === "string") value = text.slice(0, MAX_CELL_CHARS);
      else value = normal.value;
      out.push({
        raw: text === null ? null : text.slice(0, MAX_CELL_CHARS),
        value,
        ref: ref(style, rowNo, c),
        ...(isFormula ? { formula: true, cached: cell?.hasCached === true } : {}),
      });
    }
    cellRows.push(out);
  });

  // Duplicate rows: identical trimmed text in every column.
  const signatures = new Map<string, number>();
  const duplicateRows: Array<[number, number]> = [];
  cellRows.forEach((row, r) => {
    const key = JSON.stringify(row.map((c) => c.raw));
    const first = signatures.get(key);
    if (first === undefined) signatures.set(key, sourceRows[r] ?? 0);
    else duplicateRows.push([first, sourceRows[r] ?? 0]);
  });

  const lastRow = dataRowNos[dataRowNos.length - 1] ?? headerRow ?? 1;
  const firstRow = headerRow ?? dataRowNos[0] ?? 1;
  let skippedEmptyRows = 0;
  for (let rowNo = firstRow; rowNo <= lastRow; rowNo++) {
    if (!(input.rows[rowNo - 1] ?? []).some((c) => hasContent(c))) skippedEmptyRows++;
  }

  if (missing > 0) warn("MISSING_VALUE", "info", `${missing} empty cell(s) were kept as missing`, missing);
  for (const col of columns) {
    if (col.mixed > 0) warn("MIXED_TYPES", "warning", `column "${col.name}" has ${col.mixed} value(s) of another type; it is typed as text`, col.mixed);
  }
  columns.forEach((col, c) => {
    const n = ambiguousByColumn[c] ?? 0;
    if (n > 0) warn("AMBIGUOUS_DATE", "warning", `column "${col.name}" has ${n} date(s) that could be read two ways; kept as text`, n);
  });
  if (duplicateRows.length > 0) warn("DUPLICATE_ROW", "warning", `${duplicateRows.length} row(s) repeat an earlier row exactly`, duplicateRows.length);
  if (formulaUnsupported > 0) {
    warn("UNSUPPORTED_FORMULA", "warning", `${formulaUnsupported} formula cell(s) had no usable cached result or use a dynamic function; their value is left empty`, formulaUnsupported);
  }
  if (formulaCached > 0) warn("FORMULA_CACHED_RESULT_USED", "info", `${formulaCached} formula cell(s) use the result stored in the file`, formulaCached);
  if (truncated) warn("IMPORT_LIMIT_EXCEEDED", "warning", "a row, column or cell limit was reached; the table is incomplete");

  const lastCol = Math.max(0, width - 1);
  const range = `${LETTERS(0)}${firstRow}:${LETTERS(lastCol)}${lastRow}`;
  const source: SourceRef =
    input.kind === "sheet"
      ? { kind: "sheet", sheet: input.sheetName ?? input.title, range }
      : { kind: "csv", row: firstRow, column: 1 };

  const table: FusionTable = {
    id: input.idPrefix,
    title: input.title,
    source,
    headerRow,
    columns,
    rows: cellRows,
    sourceRows,
    skippedEmptyRows,
    duplicateRows,
    truncated,
  };
  return { table, issues, cells: cellRows.length * width };
}
