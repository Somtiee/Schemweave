import ExcelJS from "exceljs";
import type { RawCell } from "./analyse";
import { MAX_CELLS_TOTAL, MAX_ROWS_PER_TABLE } from "./limits";

/**
 * XLSX adapter. Reads cell values, formula text and cached results with ExcelJS. It never loads the VBA
 * project (macros), never evaluates a formula, and never follows an external link. Only the first
 * workbook part is read through the library; the archive was already checked by zip.ts.
 */

export interface RawSheetModel {
  name: string;
  hidden: boolean;
  rows: Array<Array<RawCell | null>>;
}

export interface WorkbookRead {
  sheets: RawSheetModel[];
  truncated: boolean;
}

function isoDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const midnight = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0;
  const date = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return midnight ? date : `${date}T${d.toISOString().slice(11, 19)}`;
}

type Primitive = string | number | boolean | null;

function primitive(v: unknown): Primitive {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  if (v instanceof Date) return isoDate(v);
  return null;
}

/** Converts an ExcelJS cell value to a raw cell. Rich text and hyperlinks become their visible text. */
export function toRawCell(value: unknown): RawCell | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object" || value instanceof Date) {
    const p = primitive(value);
    return p === null ? null : { raw: p };
  }
  const obj = value as Record<string, unknown>;
  if ("formula" in obj || "sharedFormula" in obj) {
    const formula = typeof obj.formula === "string" ? obj.formula : typeof obj.sharedFormula === "string" ? obj.sharedFormula : "";
    const result = obj.result;
    const isErrorValue = typeof result === "object" && result !== null && "error" in (result as object);
    const cached = result !== undefined && result !== null && !isErrorValue;
    return { raw: cached ? primitive(result) : null, formula: formula || "(shared)", hasCached: cached };
  }
  if (Array.isArray(obj.richText)) {
    const text = (obj.richText as Array<{ text?: unknown }>).map((r) => (typeof r.text === "string" ? r.text : "")).join("");
    return text === "" ? null : { raw: text };
  }
  if (typeof obj.text === "string") return obj.text === "" ? null : { raw: obj.text };
  if ("error" in obj) return null;
  return null;
}

/**
 * Reads every worksheet. Stops early at the cell limit and says so. The caller turns each sheet into a table.
 */
export async function readWorkbook(bytes: Uint8Array, shouldStop: () => boolean): Promise<WorkbookRead> {
  const workbook = new ExcelJS.Workbook();
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);

  const sheets: RawSheetModel[] = [];
  let cells = 0;
  let truncated = false;
  for (const ws of workbook.worksheets) {
    if (shouldStop()) throw new Error("cancelled");
    const rows: Array<Array<RawCell | null>> = [];
    const lastRow = Math.min(ws.rowCount, MAX_ROWS_PER_TABLE + 50);
    if (ws.rowCount > lastRow) truncated = true;
    for (let r = 1; r <= lastRow; r++) {
      const row = ws.getRow(r);
      const cellsOut: Array<RawCell | null> = [];
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cells++;
        cellsOut[colNumber - 1] = toRawCell(cell.value);
      });
      for (let c = 0; c < cellsOut.length; c++) if (cellsOut[c] === undefined) cellsOut[c] = null;
      rows.push(cellsOut);
      if (cells > MAX_CELLS_TOTAL) {
        truncated = true;
        break;
      }
    }
    sheets.push({ name: ws.name, hidden: ws.state !== "visible", rows });
    if (cells > MAX_CELLS_TOTAL) break;
  }
  return { sheets, truncated };
}
