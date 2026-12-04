import { analyseTable, type RawCell } from "./analyse";
import { MAX_TEXT_LINES } from "./limits";
import { classifyLines, looksLikeCapsHeading, type SourceLine } from "./lines";
import type { FusionBlock, FusionIssue, FusionTable } from "./types";

/**
 * Plain text and Markdown. Every block keeps the line range it came from.
 */

interface Built {
  blocks: FusionBlock[];
  tables: FusionTable[];
  issues: FusionIssue[];
  lines: number;
  truncated: boolean;
}

const PIPE_ROW = /^\s*\|.*\|\s*$/;
const SEPARATOR = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

function splitPipes(line: string): string[] {
  const t = line.trim();
  const inner = t.startsWith("|") ? t.slice(1) : t;
  const body = inner.endsWith("|") ? inner.slice(0, -1) : inner;
  return body.split("|").map((c) => c.trim());
}

export function buildText(text: string, kind: "txt" | "md", fileName: string, makeId: () => string): Built {
  const all = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const truncated = all.length > MAX_TEXT_LINES;
  const rawLines = truncated ? all.slice(0, MAX_TEXT_LINES) : all;
  const blocks: FusionBlock[] = [];
  const tables: FusionTable[] = [];
  const issues: FusionIssue[] = [];
  let lines: SourceLine[] = [];
  const flush = () => {
    if (lines.length > 0) blocks.push(...classifyLines(lines, makeId));
    lines = [];
  };
  let tableCount = 0;
  let fence = false;

  for (let i = 0; i < rawLines.length; i++) {
    const lineNo = i + 1;
    const line = rawLines[i] ?? "";
    if (kind === "md" && /^\s*(```|~~~)/.test(line)) {
      fence = !fence;
      continue;
    }
    if (fence) {
      lines.push({ text: line, source: { kind: "lines", start: lineNo, end: lineNo } });
      continue;
    }
    // Markdown pipe table: a header row, a separator row, then data rows.
    if (kind === "md" && PIPE_ROW.test(line) && i + 1 < rawLines.length && SEPARATOR.test(rawLines[i + 1] ?? "")) {
      const start = i;
      let end = i + 1;
      while (end + 1 < rawLines.length && PIPE_ROW.test(rawLines[end + 1] ?? "")) end++;
      // Pad with empty rows so the table's row numbers equal the file's line numbers.
      const rows: Array<Array<RawCell | null>> = [];
      for (let k = 0; k < start; k++) rows.push([]);
      for (let k = start; k <= end; k++) {
        if (k === start + 1) {
          rows.push([]);
          continue;
        }
        rows.push(splitPipes(rawLines[k] ?? "").map((c) => ({ raw: c === "" ? null : c })));
      }
      if (tableCount < 200) {
        tableCount++;
        const built = analyseTable({
          rows,
          title: `Markdown table (lines ${start + 1}-${end + 1})`,
          kind: "csv",
          idPrefix: `t${tableCount}`,
          issuePath: `lines:${start + 1}-${end + 1}`,
        });
        built.table.source = { kind: "lines", start: start + 1, end: end + 1 };
        flush();
        tables.push(built.table);
        blocks.push({ kind: "table", id: makeId(), table: built.table, source: built.table.source });
        issues.push(...built.issues);
      } else {
        issues.push({ code: "IMPORT_LIMIT_EXCEEDED", severity: "warning", path: "document", message: "more than 200 tables; the rest are kept as text" });
        for (let k = start; k <= end; k++) lines.push({ text: rawLines[k] ?? "", source: { kind: "lines", start: k + 1, end: k + 1 } });
      }
      i = end;
      continue;
    }
    const isHeading = kind === "md" ? /^\s{0,3}#{1,6}\s+/.test(line) : looksLikeCapsHeading(line);
    if (isHeading) {
      const level = kind === "md" ? (/^\s{0,3}(#{1,6})/.exec(line)?.[1]?.length ?? 1) : 2;
      const cleaned = kind === "md" ? line.replace(/^\s{0,3}#{1,6}\s+/, "").replace(/\s+#+\s*$/, "") : line;
      lines.push({ text: cleaned, heading: level, source: { kind: "lines", start: lineNo, end: lineNo } });
      continue;
    }
    lines.push({ text: line, source: { kind: "lines", start: lineNo, end: lineNo } });
  }

  if (truncated) {
    issues.push({ code: "IMPORT_LIMIT_EXCEEDED", severity: "warning", path: fileName, message: `only the first ${MAX_TEXT_LINES} lines were read` });
  }
  flush();
  return { blocks, tables, issues, lines: rawLines.length, truncated };
}
