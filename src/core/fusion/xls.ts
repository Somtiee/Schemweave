import * as XLSX from "@e965/xlsx";
import type { RawCell } from "./analyse";
import { MAX_CELLS_TOTAL, MAX_ROWS_PER_TABLE } from "./limits";
import type { WorkbookRead, RawSheetModel } from "./xlsx";

/**
 * Excel 97-2003 (.xls, BIFF8) adapter, built on SheetJS Community Edition 0.20.3 (Apache-2.0). XLSX files keep the
 * ExcelJS adapter; this one is used only for the binary format.
 *
 * Options turn off everything that is not cell data: no VBA project, no HTML, no formatted text. Formulas are never
 * evaluated; a formula cell keeps its formula text and the result Excel cached when it last saved the file. Dates are
 * read from the serial number and the cell's number format, without the local time zone.
 */

function dateText(serial: number): string | null {
  const d = XLSX.SSF.parse_date_code(serial);
  if (!d || d.y < 1900 || d.y > 9999) return null;
  const date = `${String(d.y).padStart(4, "0")}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;
  const hasTime = d.H !== 0 || d.M !== 0 || Math.floor(d.S) !== 0;
  return hasTime ? `${date}T${String(d.H).padStart(2, "0")}:${String(d.M).padStart(2, "0")}:${String(Math.floor(d.S)).padStart(2, "0")}` : date;
}

function toRaw(cell: XLSX.CellObject | undefined): RawCell | null {
  if (!cell) return null;
  let value: string | number | boolean | null;
  if (cell.t === "n" && typeof cell.v === "number") value = typeof cell.z === "string" && XLSX.SSF.is_date(cell.z) ? (dateText(cell.v) ?? cell.v) : cell.v;
  else if (cell.t === "s" && typeof cell.v === "string") value = cell.v === "" ? null : cell.v;
  else if (cell.t === "b" && typeof cell.v === "boolean") value = cell.v;
  else value = null; // error values and stubs carry no value
  if (typeof cell.f === "string" && cell.f !== "") return { raw: value, formula: cell.f, hasCached: value !== null };
  return value === null ? null : { raw: value };
}

export function readLegacyWorkbook(bytes: Uint8Array, shouldStop: () => boolean): WorkbookRead {
  const workbook = XLSX.read(bytes, { type: "array", cellFormula: true, cellNF: true, cellDates: false, cellHTML: false, cellText: false, bookVBA: false, sheetStubs: false, WTF: false });
  const sheets: RawSheetModel[] = [];
  let cells = 0;
  let truncated = false;
  for (const name of workbook.SheetNames) {
    if (shouldStop()) throw new Error("cancelled");
    const ws = workbook.Sheets[name];
    const ref = ws?.["!ref"];
    const hidden = (workbook.Workbook?.Sheets ?? []).find((s) => s.name === name)?.Hidden ? true : false;
    if (!ws || !ref) {
      sheets.push({ name, hidden, rows: [] });
      continue;
    }
    const range = XLSX.utils.decode_range(ref);
    const lastRow = Math.min(range.e.r, range.s.r + MAX_ROWS_PER_TABLE + 50);
    if (range.e.r > lastRow) truncated = true;
    const rows: Array<Array<RawCell | null>> = [];
    // Rows and columns keep their positions from A1, as the XLSX adapter does, so cell references are comparable.
    for (let r = 0; r <= lastRow; r++) {
      const out: Array<RawCell | null> = [];
      for (let c = 0; c <= range.e.c; c++) {
        cells++;
        out.push(r < range.s.r || c < range.s.c ? null : toRaw(ws[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined));
      }
      while (out.length > 0 && out[out.length - 1] === null) out.pop();
      rows.push(out);
      if (cells > MAX_CELLS_TOTAL) {
        truncated = true;
        break;
      }
    }
    sheets.push({ name, hidden, rows });
    if (cells > MAX_CELLS_TOTAL) break;
  }
  return { sheets, truncated };
}
