import { locate } from "../fusion/source";
import type { FusionBlock, FusionDocument } from "../fusion/types";

/**
 * Where a source location points inside a stored extraction, for highlighting. Pure.
 *
 * `exact` means the location string was produced for exactly this block, cell range or step, so the highlight is the
 * real source. `excerpt` means the location could not be found in this revision and the place was found by matching
 * its quoted text: the viewer labels it as an excerpt match and never presents it as the exact source. `missing`
 * means neither worked.
 */

export type Highlight =
  | { kind: "exact"; block: number; cells?: { columns: [number, number]; rows: [number, number] | null }; step?: number; row?: number; column?: number }
  | { kind: "excerpt"; block: number; text: string }
  | { kind: "missing" };

function lettersToIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** The quoted text inside a PDF location (`pdf:p3 "…"`), used only for an excerpt match. */
function quoted(location: string): string | null {
  const m = /"(.{8,})"\s*$/.exec(location);
  return m ? (m[1] as string) : null;
}

const textOf = (b: FusionBlock): string =>
  b.kind === "table" ? b.table.columns.map((c) => c.name).join(" ") : b.kind === "procedure" ? b.steps.map((s) => s.text).join(" ") : b.kind === "field" ? `${b.label} ${b.value ?? ""}` : b.text;

export function resolveHighlight(doc: FusionDocument, location: string): Highlight {
  const blocks = doc.blocks;
  const sheet = /^sheet:(.+)!([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(location);
  if (sheet) {
    const [, name, c1, r1, c2, r2] = sheet as unknown as [string, string, string, string, string, string];
    const cols: [number, number] = [lettersToIndex(c1), lettersToIndex(c2)];
    const rows: [number, number] = [Number(r1), Number(r2)];
    // The table whose own range is the location, else the table on that sheet whose rows hold the range.
    let i = blocks.findIndex((b) => b.kind === "table" && b.table.source.kind === "sheet" && b.table.source.sheet === name && b.table.source.range === `${c1}${r1}:${c2}${r2}`);
    if (i >= 0) return { kind: "exact", block: i };
    i = blocks.findIndex((b) => {
      if (b.kind !== "table" || b.table.source.kind !== "sheet" || b.table.source.sheet !== name) return false;
      // Rows from the header row (or the row before the first data row) to the last data row belong to this table.
      const first = b.table.headerRow ?? Math.max(1, (b.table.sourceRows[0] ?? 2) - 1);
      const last = b.table.sourceRows[b.table.sourceRows.length - 1] ?? first;
      return cols[1] < b.table.columns.length && rows[0] >= first && rows[1] <= last;
    });
    return i >= 0 ? { kind: "exact", block: i, cells: { columns: cols, rows } } : { kind: "missing" };
  }
  const csv = /^csv:R(\d+)C(\d+)(?::R(\d+)C(\d+))?$/.exec(location);
  if (csv) {
    const i = blocks.findIndex((b) => b.kind === "table" && b.table.source.kind === "csv");
    if (i < 0) return { kind: "missing" };
    if (csv[3] === undefined) return { kind: "exact", block: i };
    return { kind: "exact", block: i, cells: { columns: [Number(csv[2]) - 1, Number(csv[4]) - 1], rows: [Number(csv[1]), Number(csv[3])] } };
  }
  const suffix = /^(.*) (row|step|column) (\d+)$/.exec(location);
  const base = suffix ? (suffix[1] as string) : location;
  const n = suffix ? Number(suffix[3]) : 0;
  const i = blocks.findIndex((b) => locate(b.source) === base);
  if (i >= 0) {
    if (!suffix) return { kind: "exact", block: i };
    if (suffix[2] === "step") return { kind: "exact", block: i, step: n };
    if (suffix[2] === "row") return { kind: "exact", block: i, row: n };
    return { kind: "exact", block: i, column: n };
  }
  // Not in this revision. Try the quoted text, and say that this is what happened.
  const q = quoted(location);
  if (q) {
    const needle = q.toLowerCase().replace(/\s+/g, " ").trim();
    const j = blocks.findIndex((b) => textOf(b).toLowerCase().replace(/\s+/g, " ").includes(needle));
    if (j >= 0) return { kind: "excerpt", block: j, text: q };
  }
  return { kind: "missing" };
}
